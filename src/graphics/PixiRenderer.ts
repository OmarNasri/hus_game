/**
 * PixiRenderer: isometric renderer skeleton (T-005).
 * Scene graph:  stage > world (camera target) > [floor, walls, depth (DepthLayer), overlay]
 * Colour/AA: Pixi v8 defaults (sRGB canvas, no tone mapping; flat 2D art uses palette colours as-is).
 * Static content (floor tiles, walls, labels) is baked once per tier; per-frame work only diffs markers by id.
 */
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { GameConfig, LayoutConfig, RenderConfig } from '../engine/contracts/config';
import type { IEventBus, SimEvent } from '../engine/contracts/events';
import type { WorldSnapshot } from '../engine/contracts/snapshot';
import type { Translate } from '../engine/contracts/types';
import type { IRenderer, Selection } from '../engine/contracts/view';
import { createCamera, type IdentityCamera, type ICameraController } from './camera';
import { isRoomUnlocked, planBoundsAtTier } from './floor/planBounds';
import { corridorLine, overflowQuads } from './floor/overflow';
import { altFactor, parseHex, roomTint, shade, WALL_SIDE_SHADE } from './floor/style';
import { createHighlights, createPicker, sameSelection, type Highlights, type Picker } from './interaction';
import { createVfx, type Vfx } from './vfx';
import { DepthLayer } from './iso/DepthLayer';
import { planScreenRect, type ScreenRect } from './iso/fit';
import type { PickBox } from './iso/picking';
import { screenToWorld, worldToScreen, type PlanBounds, type Vec2 } from './iso/projection';
import { FrameStats, type RenderStats } from './ward/stats';
import { VIGNETTE_FALLBACK } from './ward/style';
import { vignetteAlpha } from './ward/vignette';
import { WardView } from './ward/WardView';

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
/** A tap whose pointer moved more than this (screen px) since pointerdown is a drag, not a pick. */
const TAP_SLOP_PX = 4;
const OVERFLOW_FILL_ALPHA = 0.35;
const OVERFLOW_STROKE_ALPHA = 0.55;
const OVERFLOW_FALLBACK = '#e5c07a';
/** Vignette texture edge (px); stretched over the canvas. Inner radius fraction where the red starts. */
const VIGNETTE_TEX_PX = 128;
const VIGNETTE_INNER = 0.45;

export class PixiRenderer implements IRenderer {
  readonly onPick: Bus<Selection | null> = new Bus();

  private app: Application | null = null;
  private cfg!: RenderConfig;
  private layout!: LayoutConfig;
  private t!: Translate;
  private readonly camera: IdentityCamera = createCamera();

  private world!: Container;
  private floor!: Graphics;
  private walls!: Graphics;
  private linkLayer!: Container;
  private depthContainer!: Container;
  private overlay!: Container;
  private labelLayer!: Container;
  private hudLayer!: Container;
  private picker!: Picker;
  private highlights!: Highlights;
  private vfx!: Vfx;
  private hover: Selection | null = null;
  private lang: 'fi' | 'en' = 'en';
  private readonly moneyFmt: Partial<Record<'fi' | 'en', Intl.NumberFormat>> = {};
  private depth!: DepthLayer<Container>;
  private ward!: WardView;
  private vignette: Sprite | null = null;
  private vignetteTex: Texture | null = null;
  private readonly stats = new FrameStats();
  private readonly pickBoxes: PickBox<Selection>[] = [];
  private downX = 0;
  private downY = 0;
  private planRect: ScreenRect = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private labels: { text: Text; labelKey: string; roomId: string }[] = [];

  private builtTier = -1;
  private bounds: PlanBounds = { w: 0, h: 0 };
  private hostW = 1;
  private hostH = 1;

  // scratch objects reused every frame (no per-frame allocation)
  private readonly onPointerDown = (ev: { global: { x: number; y: number } }): void => { this.downX = ev.global.x; this.downY = ev.global.y; };
  /** Only a primary-button tap that did not drag picks (right/middle drags pan the camera and must keep the selection). */
  private readonly onPointerMove = (ev: { global: { x: number; y: number } }): void => {
    this.pickBoxes.length = 0;
    this.ward.collectPickBoxes(this.pickBoxes);
    const h = this.picker.pickAt(ev.global.x, ev.global.y, this.camera.transform, this.pickBoxes);
    if (!sameSelection(h, this.hover)) { this.hover = h; this.highlights.setHover(h); }
  };
  private readonly agentPos = (k: 'patient' | 'staff', id: number, out: Vec2): Vec2 | null => this.ward.agentPosition(k, id, out);
  /** Money text for floating VFX: EUR, no decimals, locale by UI language (formatters cached per language). */
  private readonly formatIncome = (eur: number): string => {
    const lang = this.lang;
    const f = this.moneyFmt[lang] ?? (this.moneyFmt[lang] = new Intl.NumberFormat(lang === 'fi' ? 'fi-FI' : 'en-GB', {
      style: 'currency', currency: 'EUR', maximumFractionDigits: 0,
    }));
    return f.format(eur);
  };
  private readonly onPointerTap = (ev: { global: { x: number; y: number }; button: number }): void => {
    if (ev.button !== 0) return;
    if (Math.hypot(ev.global.x - this.downX, ev.global.y - this.downY) > TAP_SLOP_PX) return;
    this.handleTap(ev.global.x, ev.global.y);
  };

  /** Camera controller (stub until T-026). */
  get cameraController(): ICameraController { return this.camera; }

  async init(host: HTMLElement, config: GameConfig, t: Translate): Promise<void> {
    this.cfg = config.render;
    this.layout = config.layout;
    this.t = t;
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
    this.linkLayer = new Container({ label: 'links' });
    this.depthContainer = new Container({ label: 'depth' });
    this.overlay = new Container({ label: 'overlay' });
    this.labelLayer = new Container();
    this.hudLayer = new Container({ label: 'slot-huds' });
    this.overlay.addChild(this.labelLayer, this.hudLayer);
    this.world.addChild(this.floor, this.walls, this.linkLayer, this.depthContainer, this.overlay);
    app.stage.addChild(this.world);
    this.depth = new DepthLayer<Container>(this.depthContainer);
    this.ward = new WardView(this.depth, this.hudLayer, this.linkLayer, this.cfg, this.layout);
    this.picker = createPicker(this.layout, this.cfg);
    this.highlights = createHighlights(this.overlay, this.cfg, this.picker);
    this.vfx = createVfx(this.overlay, {
      cfg: this.cfg, patientPosition: (id, out) => this.ward.agentPosition('patient', id, out),
      entrance: this.layout.entrance, formatIncome: this.formatIncome,
    });
    this.createVignette(app);

    // draw-call counting needs the WebGL context (absent on other renderer types)
    const gl = (app.renderer as unknown as { gl?: WebGLRenderingContext | WebGL2RenderingContext }).gl;
    if (gl) this.stats.attach(gl);
    (globalThis as { __renderStats?: () => RenderStats }).__renderStats = () => this.getRenderStats();

    app.stage.eventMode = 'static';
    app.stage.hitArea = app.screen;
    app.stage.on('pointerdown', this.onPointerDown);
    app.stage.on('pointertap', this.onPointerTap);
    app.stage.on('pointermove', this.onPointerMove);
    app.stage.on('pointerleave', () => { this.hover = null; this.highlights.setHover(null); }); // cleared by app.destroy

    const c = this.cfg;
    this.camera.setLimits({
      zoomMin: c.zoomMin, zoomMax: c.zoomMax, wheelZoomStep: c.wheelZoomStep,
      fitPaddingPx: c.fitPaddingPx, panSpeedPxPerSec: c.panSpeedPxPerSec,
    });
    this.camera.setViewProvider(() => this.cameraView());
    this.camera.attach(app.canvas);
    this.buildStatic(1);
    this.refit();
    app.render();
  }

  setTranslator(t: Translate): void {
    this.t = t;
    this.lang = t('lang.fi') === 'Finnish' ? 'en' : 'fi'; // language-name key reads 'Finnish' only in English
    for (const l of this.labels) l.text.text = t(l.labelKey);
    this.app?.render();
  }

  render(snapshot: WorldSnapshot, _alpha: number, frameDtSec: number): void {
    const app = this.app;
    if (!app) return;
    if (snapshot.tier !== this.builtTier) { this.buildStatic(snapshot.tier); this.camera.clamp(); }
    this.ward.update(snapshot, frameDtSec);
    this.highlights.update(this.agentPos);
    this.vfx.update(frameDtSec);
    this.updateVignette(snapshot);

    this.camera.update(frameDtSec);
    this.world.position.set(this.camera.transform.x, this.camera.transform.y);
    this.world.scale.set(this.camera.transform.scale);
    this.stats.beginFrame();
    app.render();
    this.stats.endFrame(frameDtSec);
  }

  /** Dev/perf stats: draw calls of the last frame, rolling FPS average and display-object counts. Allocates (call rarely). */
  getRenderStats(): RenderStats {
    const c = this.ward ? this.ward.counts : { patients: 0, staff: 0, slots: 0 };
    return {
      drawCalls: this.stats.drawCalls, fps: this.stats.fps, displayObjects: this.world ? countObjects(this.world) : 0,
      patients: c.patients, staff: c.staff, slots: c.slots, depthSorts: this.depth ? this.depth.sortCount : 0,
    };
  }

  setSelection(sel: Selection | null): void { this.highlights.setSelection(sel); }

  handleEvent(e: SimEvent): void { this.vfx.handleEvent(e); }

  resetCamera(): void { this.refit(); this.app?.render(); }

  resize(w: number, h: number): void {
    if (!this.app) return;
    this.hostW = Math.max(1, w);
    this.hostH = Math.max(1, h);
    this.app.renderer.resize(this.hostW, this.hostH);
    this.app.stage.hitArea = this.app.screen;
    this.camera.clamp();
    this.world.position.set(this.camera.transform.x, this.camera.transform.y);
    this.world.scale.set(this.camera.transform.scale);
    this.layoutVignette();
    this.app.render();
  }

  dispose(): void {
    const app = this.app;
    if (!app) return;
    app.stage.off('pointertap', this.onPointerTap);
    app.stage.off('pointermove', this.onPointerMove);
    app.stage.off('pointerdown', this.onPointerDown);
    this.camera.dispose();
    this.stats.detach();
    delete (globalThis as { __renderStats?: unknown }).__renderStats;
    this.vfx.dispose();
    this.highlights.dispose();
    this.ward.dispose();
    this.depth.clear();
    this.vignette?.destroy();
    this.vignetteTex?.destroy(true);
    this.vignette = null;
    this.vignetteTex = null;
    this.labels.length = 0;
    this.onPick.clear();
    const canvas = app.canvas;
    app.destroy(true, { children: true });
    canvas.remove();
    this.app = null;
  }

  // ---- internals --------------------------------------------------------------------------------------------

  private readonly view = { rect: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, hostW: 1, hostH: 1 };
  /** Plan rect (cached in buildStatic) + host size for the camera (reused object, no allocation). */
  private cameraView() {
    this.view.rect = this.planRect;
    this.view.hostW = this.hostW;
    this.view.hostH = this.hostH;
    return this.view;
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
    this.planRect = planScreenRect(this.bounds, this.cfg, this.cfg.wallHeightMeters);
    const cfg = this.cfg;
    const f = this.floor.clear();
    const w = this.walls.clear();
    const pal = cfg.palette;
    const pt = { x: 0, y: 0 };
    const wallColor = parseHex(pal['wall']);
    const wallH = cfg.wallHeightMeters;
    const altF = altFactor(pal);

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
          f.poly(pts).fill(roomTint(room.id, pal[`room.${room.id}`] ?? pal['floor'] ?? '', ((tx + ty) & 1) === 1, altF));
        }
      }
    }
    this.drawOverflow(f, pal);
    for (const room of this.layout.rooms) {
      if (!isRoomUnlocked(room, tier)) continue;
      // N edge (y = room.y, x from room.x to room.x+w) and W edge (x = room.x): only the back walls.
      this.wallQuad(w, room.x, room.y, room.x + room.w, room.y, wallH, wallColor);
      this.wallQuad(w, room.x, room.y, room.x, room.y + room.h, wallH, shade(wallColor, WALL_SIDE_SHADE));
    }
    this.buildLabels(tier);
    this.picker.setTier(tier);
    this.picker.setBounds(this.bounds);
  }

  /** Corridor overflow strip: tinted band with an outline along the queue line (baked into the floor Graphics). */
  private drawOverflow(f: Graphics, pal: Readonly<Record<string, string>>): void {
    const color = parseHex(pal['overflow'] ?? OVERFLOW_FALLBACK);
    const quads = overflowQuads(corridorLine(this.layout, this.cfg.corridorWaypoints));
    const pt = { x: 0, y: 0 };
    for (const q of quads) {
      const pts: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
      for (let c = 0; c < 4; c++) {
        worldToScreen({ x: q[c * 2] as number, y: q[c * 2 + 1] as number }, this.cfg, pt);
        pts[c * 2] = pt.x; pts[c * 2 + 1] = pt.y;
      }
      f.poly(pts).fill({ color, alpha: OVERFLOW_FILL_ALPHA }).stroke({ width: 1.5, color, alpha: OVERFLOW_STROKE_ALPHA });
    }
  }

  /** Screen-space strain vignette: a radial-gradient sprite over the canvas, tinted red, alpha from the snapshot. */
  private createVignette(app: Application): void {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    c.width = c.height = VIGNETTE_TEX_PX;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const h = VIGNETTE_TEX_PX / 2;
    const grad = ctx.createRadialGradient(h, h, h * VIGNETTE_INNER, h, h, h * Math.SQRT2);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIGNETTE_TEX_PX, VIGNETTE_TEX_PX);
    this.vignetteTex = Texture.from(c);
    const sp = new Sprite(this.vignetteTex);
    sp.tint = parseHex(this.cfg.palette['strain'] ?? VIGNETTE_FALLBACK);
    sp.eventMode = 'none';
    sp.alpha = 0;
    sp.visible = false;
    this.vignette = sp;
    app.stage.addChild(sp);
    this.layoutVignette();
  }

  private layoutVignette(): void {
    if (this.vignette) { this.vignette.width = this.hostW; this.vignette.height = this.hostH; }
  }

  private updateVignette(snapshot: WorldSnapshot): void {
    const v = this.vignette;
    if (!v) return;
    const a = vignetteAlpha(snapshot.strainLevel ?? 'ok', snapshot.strain ?? 0);
    if (v.alpha !== a) v.alpha = a;
    const vis = a > 0;
    if (v.visible !== vis) v.visible = vis;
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

  /** Click: agents by depth, else slot footprint, else the tile's slot, else null (all in the picker). */
  private handleTap(gx: number, gy: number): void {
    this.pickBoxes.length = 0;
    this.ward.collectPickBoxes(this.pickBoxes);
    this.onPick.emit(this.picker.pickAt(gx, gy, this.camera.transform, this.pickBoxes));
  }

  /** Test/dev helper: world position under a (container-space) screen point. */
  screenToWorldPoint(p: Vec2): Vec2 { return screenToWorld(p, this.cfg); }
}

/** Count display objects below `root` (including it). Iterative: dev stats only. */
function countObjects(root: Container): number {
  let n = 0;
  const stack: Container[] = [root];
  while (stack.length > 0) {
    const c = stack.pop() as Container;
    n++;
    for (const ch of c.children) stack.push(ch as Container);
  }
  return n;
}
