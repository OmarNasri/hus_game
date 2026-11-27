/**
 * PixiRenderer: isometric renderer skeleton (T-005).
 * Scene graph:  stage > world (camera target) > [floor, walls, depth (DepthLayer), overlay]
 * Colour/AA: Pixi v8 defaults (sRGB canvas, no tone mapping; flat 2D art uses palette colours as-is).
 * Static content (floor tiles, walls, labels) is baked once per tier; per-frame work only diffs markers by id.
 */
import { Application, Container, Graphics, Text } from 'pixi.js';
import type { GameConfig, LayoutConfig, RenderConfig } from '../engine/contracts/config';
import type { IEventBus, SimEvent } from '../engine/contracts/events';
import type { WorldSnapshot } from '../engine/contracts/snapshot';
import type { EntityId, Translate } from '../engine/contracts/types';
import type { IRenderer, Selection } from '../engine/contracts/view';
import { createCamera, type IdentityCamera, type ICameraController } from './camera';
import { createPatientMarker, createStaffMarker, MARKER_HEIGHT_PX, MARKER_RADIUS_PX } from './dev/markers';
import { isRoomUnlocked, planBoundsAtTier } from './floor/planBounds';
import { parseHex, roomTint, shade, WALL_SIDE_SHADE } from './floor/style';
import { DepthLayer } from './iso/DepthLayer';
import { buildSlotPositions, patientPosition, staffPosition, type SlotPositions } from './iso/entityPosition';
import { fitTransform, planScreenRect } from './iso/fit';
import { pickTopmost, type PickBox } from './iso/picking';
import { depthKey, screenToWorld, tileAtScreen, worldToScreen, type PlanBounds, type Vec2 } from './iso/projection';

/** Per-entity render state, mutated in place each frame. */
interface Ent {
  g: Graphics;
  sel: Selection;
  /** current (tweened) world position, metres */
  x: number; y: number;
  fromX: number; fromY: number;
  toX: number; toY: number;
  /** tween progress 0..1 */
  t: number;
  seen: number;
  key: number;
}

class Bus<E> implements IEventBus<E> {
  private hs: ((e: E) => void)[] = [];
  on(h: (e: E) => void): () => void {
    this.hs.push(h);
    return () => { const i = this.hs.indexOf(h); if (i >= 0) this.hs.splice(i, 1); };
  }
  emit(e: E): void { for (const h of this.hs.slice()) h(e); }
  clear(): void { this.hs.length = 0; }
}

const LABEL_FONT_PX = 14;
const LABEL_ALPHA = 0.75;
const SELECTION_RING_RX_PX = 16;

export class PixiRenderer implements IRenderer {
  readonly onPick: Bus<Selection | null> = new Bus();

  private app: Application | null = null;
  private cfg!: RenderConfig;
  private layout!: LayoutConfig;
  private t!: Translate;
  private slots!: SlotPositions;
  private readonly camera: IdentityCamera = createCamera();

  private world!: Container;
  private floor!: Graphics;
  private walls!: Graphics;
  private depthContainer!: Container<Graphics>;
  private overlay!: Container;
  private labelLayer!: Container;
  private ring!: Graphics;
  private depth!: DepthLayer<Graphics>;
  private labels: { text: Text; labelKey: string; roomId: string }[] = [];

  private builtTier = -1;
  private bounds: PlanBounds = { w: 0, h: 0 };
  private hostW = 1;
  private hostH = 1;
  private selection: Selection | null = null;
  private frame = 0;

  private readonly patients = new Map<EntityId, Ent>();
  private readonly staff = new Map<EntityId, Ent>();
  // scratch objects reused every frame (no per-frame allocation)
  private readonly sPos: Vec2 = { x: 0, y: 0 };
  private readonly sScreen: Vec2 = { x: 0, y: 0 };
  private readonly sPick: Vec2 = { x: 0, y: 0 };
  private readonly lookupPatient = (id: EntityId, out: Vec2): Vec2 | null => {
    const e = this.patients.get(id);
    if (!e) return null;
    out.x = e.toX; out.y = e.toY;
    return out;
  };
  private readonly onPointerTap = (ev: { global: { x: number; y: number } }): void => this.handleTap(ev.global.x, ev.global.y);

  /** Camera controller (stub until T-026). */
  get cameraController(): ICameraController { return this.camera; }

  async init(host: HTMLElement, config: GameConfig, t: Translate): Promise<void> {
    this.cfg = config.render;
    this.layout = config.layout;
    this.t = t;
    this.slots = buildSlotPositions(this.layout);
    this.hostW = Math.max(1, host.clientWidth);
    this.hostH = Math.max(1, host.clientHeight);

    const app = new Application();
    await app.init({
      width: this.hostW, height: this.hostH,
      background: parseHex(this.cfg.palette['background']),
      antialias: true, resolution: window.devicePixelRatio || 1, autoDensity: true,
      autoStart: false, // we render on demand from render()/resize()
    });
    this.app = app;
    host.appendChild(app.canvas);

    // Layers, bottom to top (ARCHITECTURE.md 6c)
    this.world = new Container({ label: 'world' });
    this.floor = new Graphics();
    this.walls = new Graphics();
    this.depthContainer = new Container<Graphics>({ label: 'depth' });
    this.overlay = new Container({ label: 'overlay' });
    this.labelLayer = new Container();
    this.ring = new Graphics();
    this.ring.visible = false;
    this.overlay.addChild(this.labelLayer, this.ring);
    this.world.addChild(this.floor, this.walls, this.depthContainer, this.overlay);
    app.stage.addChild(this.world);
    this.depth = new DepthLayer<Graphics>(this.depthContainer);

    this.drawRing();
    app.stage.eventMode = 'static';
    app.stage.hitArea = app.screen;
    app.stage.on('pointertap', this.onPointerTap);

    this.camera.setFitProvider(() => this.computeFit());
    this.buildStatic(1);
    this.refit();
    app.render();
  }

  setTranslator(t: Translate): void {
    this.t = t;
    for (const l of this.labels) l.text.text = t(l.labelKey);
    this.app?.render();
  }

  render(snapshot: WorldSnapshot, _alpha: number, frameDtSec: number): void {
    const app = this.app;
    if (!app) return;
    if (snapshot.tier !== this.builtTier) { this.buildStatic(snapshot.tier); this.refit(); }
    this.frame++;
    const k = this.cfg.kindOrder.agent;
    const tween = this.cfg.moveTweenSec;

    for (const p of snapshot.patients) {
      let e = this.patients.get(p.id);
      if (!e) {
        e = this.makeEnt(createPatientMarker(p.acuity, this.cfg.palette), { kind: 'patient', id: p.id });
        this.patients.set(p.id, e);
        patientPosition(p, this.slots, this.layout, this.sPos);
        this.snapTo(e, this.sPos.x, this.sPos.y);
        this.depth.add(e.g, 0);
      } else {
        patientPosition(p, this.slots, this.layout, this.sPos);
        this.retarget(e, this.sPos.x, this.sPos.y);
      }
      e.seen = this.frame;
    }
    for (const s of snapshot.staff) {
      let e = this.staff.get(s.id);
      staffPosition(s, this.lookupPatient, this.layout, this.sPos);
      if (!e) {
        e = this.makeEnt(createStaffMarker(s.role, this.cfg.palette), { kind: 'staff', id: s.id });
        this.staff.set(s.id, e);
        this.snapTo(e, this.sPos.x, this.sPos.y);
        this.depth.add(e.g, 0);
      } else {
        this.retarget(e, this.sPos.x, this.sPos.y);
      }
      e.seen = this.frame;
    }
    this.sweep(this.patients);
    this.sweep(this.staff);

    for (const e of this.patients.values()) this.advance(e, frameDtSec, tween, k);
    for (const e of this.staff.values()) this.advance(e, frameDtSec, tween, k);
    this.depth.sort();
    this.updateRing();

    this.world.position.set(this.camera.transform.x, this.camera.transform.y);
    this.world.scale.set(this.camera.transform.scale);
    app.render();
  }

  setSelection(sel: Selection | null): void { this.selection = sel; this.updateRing(); }

  handleEvent(_e: SimEvent): void {
    // TODO(T-020): VFX hooks (floating text, flashes).
  }

  resetCamera(): void { this.refit(); this.app?.render(); }

  resize(w: number, h: number): void {
    if (!this.app) return;
    this.hostW = Math.max(1, w);
    this.hostH = Math.max(1, h);
    this.app.renderer.resize(this.hostW, this.hostH);
    this.app.stage.hitArea = this.app.screen;
    this.refit();
    this.app.render();
  }

  dispose(): void {
    const app = this.app;
    if (!app) return;
    app.stage.off('pointertap', this.onPointerTap);
    this.depth.clear();
    for (const e of this.patients.values()) e.g.destroy();
    for (const e of this.staff.values()) e.g.destroy();
    this.patients.clear();
    this.staff.clear();
    this.labels.length = 0;
    this.onPick.clear();
    const canvas = app.canvas;
    app.destroy(true, { children: true });
    canvas.remove();
    this.app = null;
  }

  // ---- internals --------------------------------------------------------------------------------------------

  private makeEnt(g: Graphics, sel: Selection): Ent {
    return { g, sel, x: 0, y: 0, fromX: 0, fromY: 0, toX: 0, toY: 0, t: 1, seen: 0, key: 0 };
  }

  private snapTo(e: Ent, x: number, y: number): void {
    e.x = e.fromX = e.toX = x;
    e.y = e.fromY = e.toY = y;
    e.t = 1;
  }

  /** Start a new tween only when the target changed. */
  private retarget(e: Ent, x: number, y: number): void {
    if (x === e.toX && y === e.toY) return;
    e.fromX = e.x; e.fromY = e.y;
    e.toX = x; e.toY = y;
    e.t = 0;
  }

  private advance(e: Ent, dt: number, tween: number, kind: number): void {
    if (e.t < 1) {
      e.t = tween > 0 ? Math.min(1, e.t + dt / tween) : 1;
      e.x = e.fromX + (e.toX - e.fromX) * e.t;
      e.y = e.fromY + (e.toY - e.fromY) * e.t;
    }
    // world-space lerp, then project and round to whole pixels (no shimmer)
    worldToScreen(e, this.cfg, this.sScreen);
    const sx = Math.round(this.sScreen.x);
    const sy = Math.round(this.sScreen.y);
    if (e.g.x !== sx || e.g.y !== sy) e.g.position.set(sx, sy);
    const key = depthKey(e, kind, e.sel.kind === 'slot' ? 0 : e.sel.id);
    this.depth.setKey(e.g, key);
    e.key = key;
  }

  private sweep(m: Map<EntityId, Ent>): void {
    for (const [id, e] of m) {
      if (e.seen === this.frame) continue;
      this.depth.remove(e.g);
      e.g.destroy();
      m.delete(id);
    }
  }

  private computeFit() {
    const r = planScreenRect(this.bounds, this.cfg, this.cfg.wallHeightMeters);
    return fitTransform(r, this.hostW, this.hostH, this.cfg.fitPaddingPx, this.cfg.zoomMin, this.cfg.zoomMax);
  }

  private refit(): void {
    this.camera.fitToView();
    this.world.position.set(this.camera.transform.x, this.camera.transform.y);
    this.world.scale.set(this.camera.transform.scale);
  }

  /** Bake floor, walls and labels for the rooms unlocked at `tier`. */
  private buildStatic(tier: number): void {
    this.builtTier = tier;
    this.bounds = planBoundsAtTier(this.layout, tier);
    const cfg = this.cfg;
    const f = this.floor.clear();
    const w = this.walls.clear();
    const pal = cfg.palette;
    const pt = { x: 0, y: 0 };
    const wallColor = parseHex(pal['wall']);
    const wallH = cfg.wallHeightMeters;

    for (const room of this.layout.rooms) {
      if (!isRoomUnlocked(room, tier)) continue;
      for (let ty = room.y; ty < room.y + room.h; ty++) {
        for (let tx = room.x; tx < room.x + room.w; tx++) {
          const pts: number[] = [0, 0, 0, 0, 0, 0, 0, 0]; // fresh per tile: Pixi keeps the reference
          const corners = [[tx, ty], [tx + 1, ty], [tx + 1, ty + 1], [tx, ty + 1]] as const;
          for (let c = 0; c < 4; c++) {
            const [cx, cy] = corners[c] as readonly [number, number];
            worldToScreen({ x: cx, y: cy }, cfg, pt);
            pts[c * 2] = pt.x; pts[c * 2 + 1] = pt.y;
          }
          f.poly(pts).fill(roomTint(room.id, pal[`room.${room.id}`] ?? pal['floor'] ?? '', ((tx + ty) & 1) === 1));
        }
      }
    }
    for (const room of this.layout.rooms) {
      if (!isRoomUnlocked(room, tier)) continue;
      // N edge (y = room.y, x from room.x to room.x+w) and W edge (x = room.x): only the back walls.
      this.wallQuad(w, room.x, room.y, room.x + room.w, room.y, wallH, wallColor);
      this.wallQuad(w, room.x, room.y, room.x, room.y + room.h, wallH, shade(wallColor, WALL_SIDE_SHADE));
    }
    this.buildLabels(tier);
  }

  private wallQuad(g: Graphics, x0: number, y0: number, x1: number, y1: number, hM: number, color: number): void {
    const a = worldToScreen({ x: x0, y: y0 }, this.cfg);
    const b = worldToScreen({ x: x1, y: y1 }, this.cfg);
    const up = hM * this.cfg.elevationPxPerMeter;
    g.poly([a.x, a.y, b.x, b.y, b.x, b.y - up, a.x, a.y - up]).fill(color);
  }

  private buildLabels(tier: number): void {
    for (const l of this.labels) l.text.destroy();
    this.labels.length = 0;
    this.labelLayer.removeChildren();
    const fill = parseHex(this.cfg.palette['label']);
    const pt = { x: 0, y: 0 };
    for (const room of this.layout.rooms) {
      if (!isRoomUnlocked(room, tier)) continue; // locked rooms hidden
      const text = new Text({ text: this.t(room.labelKey), style: { fontFamily: 'sans-serif', fontSize: LABEL_FONT_PX, fill } });
      text.anchor.set(0.5);
      text.alpha = LABEL_ALPHA;
      worldToScreen({ x: room.x + room.w / 2, y: room.y + room.h / 2 }, this.cfg, pt);
      text.position.set(Math.round(pt.x), Math.round(pt.y));
      this.labelLayer.addChild(text);
      this.labels.push({ text, labelKey: room.labelKey, roomId: room.id });
    }
  }

  private drawRing(): void {
    const c = parseHex(this.cfg.palette['selection']);
    this.ring.ellipse(0, 0, SELECTION_RING_RX_PX, SELECTION_RING_RX_PX / 2).stroke({ width: 2, color: c });
  }

  private updateRing(): void {
    const s = this.selection;
    let x = 0, y = 0, found = false;
    if (s) {
      if (s.kind === 'slot') {
        const p = this.slots.get(s.id);
        if (p) { x = p.x; y = p.y; found = true; }
      } else {
        const e = (s.kind === 'patient' ? this.patients : this.staff).get(s.id);
        if (e) { x = e.x; y = e.y; found = true; }
      }
    }
    this.ring.visible = found;
    if (found) {
      this.sPos.x = x; this.sPos.y = y;
      worldToScreen(this.sPos, this.cfg, this.sScreen);
      this.ring.position.set(Math.round(this.sScreen.x), Math.round(this.sScreen.y));
    }
  }

  /** Click: topmost marker by depth key, else the slot on the tile under the cursor, else null. */
  private handleTap(gx: number, gy: number): void {
    const cam = this.camera.transform;
    this.sPick.x = (gx - cam.x) / cam.scale;
    this.sPick.y = (gy - cam.y) / cam.scale;
    const boxes: PickBox<Selection>[] = [];
    const add = (m: Map<EntityId, Ent>): void => {
      for (const e of m.values()) {
        boxes.push({
          cx: e.g.x, bottom: e.g.y, halfWidth: MARKER_RADIUS_PX, height: MARKER_HEIGHT_PX, key: e.key, payload: e.sel,
        });
      }
    };
    add(this.patients);
    add(this.staff);
    let hit = pickTopmost(this.sPick, boxes) ?? null;
    if (!hit) {
      const tile = tileAtScreen(this.sPick, this.cfg, this.bounds);
      if (tile) {
        for (const s of this.layout.slots) {
          if (Math.floor(s.x) === tile.tx && Math.floor(s.y) === tile.ty) { hit = { kind: 'slot', id: s.id }; break; }
        }
      }
    }
    this.onPick.emit(hit);
  }

  /** Test/dev helper: world position under a (container-space) screen point. */
  screenToWorldPoint(p: Vec2): Vec2 { return screenToWorld(p, this.cfg); }
}
