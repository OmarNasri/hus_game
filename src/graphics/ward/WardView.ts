/**
 * WardView (T-019): furniture, patients, staff, bars, links and slot HUDs of the isometric ward.
 * Owns every display object it creates (`dispose` destroys them). Agents and furniture live in the DepthLayer
 * (kindOrder furniture < agent); slot HUDs and the staff-patient link lines live in their own layers.
 * Per frame: no allocation (scratch vectors, reused Maps); Graphics are redrawn only when a quantised value changes;
 * the DepthLayer re-sorts only when a key changed.
 */
import { BitmapText, Container, Graphics, type TextStyleOptions } from 'pixi.js';
import type { LayoutConfig, RenderConfig } from '../../engine/contracts/config';
import type { PatientView, SlotView, StaffView, WorldSnapshot } from '../../engine/contracts/snapshot';
import type { EntityId } from '../../engine/contracts/types';
import type { Selection } from '../../engine/contracts/view';
import { acuityStyle } from '../floor/style';
import type { DepthLayer } from '../iso/DepthLayer';
import type { PickBox } from '../iso/picking';
import { depthKey, worldToScreen, type Vec2 } from '../iso/projection';
import { newTarget, stepToward, TargetContext, type AgentTarget } from './agentTarget';
import { drawFurniture, furnitureSpec, type FurnitureSpec } from './furniture';
import {
  BAR_GAP_PX, BAR_H_PX, BAR_STEPS, BAR_W_PX, bandColor, bucket, COLOR_TRACK, conditionLetter, fatigueBand, FADE_OUT_SEC,
  LETTER_FONT_PX, MARKER_HEIGHT_PX, MARKER_RADIUS_PX, OUTLINE, PATIENT_EXTRUDE_PX, postColor, RING_RX_PX, RING_STEPS,
  roleColor, roleLetter, SHADOW_ALPHA, shapePoints, shade, STAFF_CAPSULE_H_PX, STAFF_CAPSULE_W_PX, stabilityBand,
} from './style';

/** Longest real frame (s) used for walking, so a stalled tab does not teleport agents through walls. */
const MAX_FRAME_DT_SEC = 0.25;
const RING_SEGMENTS = 24;
const LINK_COLOR = 0xf4f1e6;
const LINK_ALPHA = 0.7;
const LINK_WIDTH_PX = 1.5;
const LINK_CHEST_PX = 10;
const HUD_BAR_W_PX = 26;
const HUD_BAR_H_PX = 4;
const HUD_GAP_PX = 12;
const HUD_FILL = 0x7fc4e8;

interface Agent {
  node: Container;
  art: Graphics;
  letter: BitmapText;
  sel: Selection;
  /** current world position, metres */
  pos: Vec2;
  seen: number;
  key: number;
  /** quantised draw state; the art is redrawn when it changes (-1 = never drawn) */
  artKey: number;
  post: string;
  lift: number;
  fade: number;
  moving: boolean;
  hidden: boolean;
  /** latest views (valid for the current update only) */
  p: PatientView | null;
  s: StaffView | null;
}

interface SlotEnt {
  g: Graphics;
  hud: Graphics;
  spec: FurnitureSpec;
  kind: string;
  x: number;
  y: number;
  hudKey: number;
  seen: number;
  key: number;
}

export interface WardCounts { patients: number; staff: number; slots: number }

export class WardView {
  private readonly patients = new Map<EntityId, Agent>();
  private readonly staff = new Map<EntityId, Agent>();
  private readonly slots = new Map<string, SlotEnt>();
  private readonly ctx = new TargetContext();
  private readonly tgt: AgentTarget = newTarget();
  private readonly scr: Vec2 = { x: 0, y: 0 };
  private readonly wp = { x: 0, y: 0, z: 0 };
  private readonly links: Graphics;
  private frame = 0;
  private lastTick = -1;
  private started = false;
  private slotIndex = 0;
  private linkSig = -1;
  private anyMoved = false;
  private readonly letterStyle: TextStyleOptions;

  constructor(
    private readonly depth: DepthLayer<Container>,
    private readonly hudLayer: Container,
    linkLayer: Container,
    private readonly cfg: RenderConfig,
    private readonly layout: LayoutConfig,
  ) {
    this.links = new Graphics();
    linkLayer.addChild(this.links);
    this.letterStyle = {
      fontFamily: 'sans-serif', fontSize: LETTER_FONT_PX, fontWeight: 'bold', fill: 0xffffff,
      stroke: { color: OUTLINE, width: 2 },
    };
  }

  get counts(): WardCounts { return { patients: this.patients.size, staff: this.staff.size, slots: this.slots.size }; }

  update(snap: WorldSnapshot, frameDtSec: number): void {
    if (snap.tick < this.lastTick) this.reset();
    this.lastTick = snap.tick;
    this.frame++;
    const dt = frameDtSec > MAX_FRAME_DT_SEC ? MAX_FRAME_DT_SEC : frameDtSec < 0 ? 0 : frameDtSec;
    const step = this.cfg.walkSpeedMps * (snap.speed ?? 1) * dt;
    this.ctx.prepare(snap, this.layout, this.cfg);
    this.anyMoved = false;

    for (const sv of snap.slots) this.updateSlot(sv);
    for (const p of snap.patients) this.updatePatient(p, step, dt);
    for (const s of snap.staff) this.updateStaff(s, step);
    this.sweep();
    this.drawHuds(snap);
    this.drawLinks(snap);
    this.started = true;
    this.depth.sort();
  }

  /** World position of an agent (metres), or null. */
  agentPosition(kind: 'patient' | 'staff', id: EntityId, out: Vec2): Vec2 | null {
    const a = (kind === 'patient' ? this.patients : this.staff).get(id);
    if (!a) return null;
    out.x = a.pos.x; out.y = a.pos.y;
    return out;
  }

  /** Pick boxes of the visible agents, in container-space px. Appends to `out`. */
  collectPickBoxes(out: PickBox<Selection>[]): void {
    for (const m of [this.patients, this.staff]) {
      for (const a of m.values()) {
        if (a.hidden || a.fade >= 1) continue;
        out.push({
          cx: a.node.x, bottom: a.node.y, halfWidth: MARKER_RADIUS_PX, height: MARKER_HEIGHT_PX, key: a.key, payload: a.sel,
        });
      }
    }
  }

  dispose(): void {
    for (const a of this.patients.values()) this.destroyAgent(a);
    for (const a of this.staff.values()) this.destroyAgent(a);
    for (const s of this.slots.values()) this.destroySlot(s);
    this.patients.clear();
    this.staff.clear();
    this.slots.clear();
    this.links.destroy();
  }

  // ---- slots ---------------------------------------------------------------------------------------------

  private updateSlot(sv: SlotView): void {
    let s = this.slots.get(sv.id);
    if (!s) {
      const spec = furnitureSpec(sv.kind, this.cfg);
      const g = new Graphics();
      drawFurniture(g, spec, this.cfg);
      worldToScreen(sv, this.cfg, this.scr);
      g.position.set(Math.round(this.scr.x), Math.round(this.scr.y));
      const hud = new Graphics();
      const topPx = spec.topM * this.cfg.elevationPxPerMeter + MARKER_HEIGHT_PX + HUD_GAP_PX;
      hud.position.set(g.x, g.y - Math.round(topPx));
      this.hudLayer.addChild(hud);
      const key = depthKey(sv, this.cfg.kindOrder.furniture, ++this.slotIndex);
      s = { g, hud, spec, kind: sv.kind, x: sv.x, y: sv.y, hudKey: -1, seen: 0, key };
      this.slots.set(sv.id, s);
      this.depth.add(g, key);
    }
    s.seen = this.frame;
    if (s.g.visible === sv.locked) { s.g.visible = !sv.locked; s.hud.visible = !sv.locked; }
  }

  private drawHuds(snap: WorldSnapshot): void {
    for (const sv of snap.slots) {
      const s = this.slots.get(sv.id);
      if (!s || sv.locked) continue;
      const occ = sv.occupantId === null ? undefined : this.patients.get(sv.occupantId);
      const prog = occ && occ.p && sv.kind !== 'seat' && occ.p.phase !== 'waiting' ? occ.p.stepProgress : -1;
      const uncovered = sv.kind === 'bed' && sv.occupantId !== null && !sv.covered;
      const q = prog < 0 ? 0 : 1 + bucket(prog * 100, BAR_STEPS);
      const key = q * 2 + (uncovered ? 1 : 0);
      if (key === s.hudKey) continue;
      s.hudKey = key;
      const h = s.hud.clear();
      if (q > 0) {
        h.rect(-HUD_BAR_W_PX / 2, 0, HUD_BAR_W_PX, HUD_BAR_H_PX).fill(COLOR_TRACK).stroke({ width: 1, color: OUTLINE });
        const fw = (HUD_BAR_W_PX * (q - 1)) / BAR_STEPS;
        if (fw > 0) h.rect(-HUD_BAR_W_PX / 2, 0, fw, HUD_BAR_H_PX).fill(HUD_FILL);
      }
      if (uncovered) {
        // warning triangle with an exclamation mark: shape cue, not only colour
        const y = -12;
        h.poly([0, y - 7, 7, y + 5, -7, y + 5]).fill(0xe5a23a).stroke({ width: 1, color: OUTLINE });
        h.rect(-0.75, y - 3, 1.5, 5).fill(OUTLINE);
        h.rect(-0.75, y + 3, 1.5, 1.5).fill(OUTLINE);
      }
    }
  }

  // ---- agents --------------------------------------------------------------------------------------------

  private makeAgent(sel: Selection, letter: string, x: number, y: number): Agent {
    const node = new Container();
    const art = new Graphics();
    const t = new BitmapText({ text: letter, style: this.letterStyle });
    t.anchor.set(0.5);
    node.addChild(art, t);
    return {
      node, art, letter: t, sel, pos: { x, y }, seen: 0, key: 0, artKey: -1, post: '', lift: 0, fade: 0, moving: false,
      hidden: false, p: null, s: null,
    };
  }

  private updatePatient(p: PatientView, step: number, dt: number): void {
    let a = this.patients.get(p.id);
    const t = this.ctx.resolvePatient(p, this.tgt);
    if (!a) {
      a = this.makeAgent({ kind: 'patient', id: p.id }, conditionLetter(p.conditionId), 0, 0);
      this.patients.set(p.id, a);
      this.spawn(a, t, false);
      this.depth.add(a.node, 0);
    }
    a.p = p;
    a.seen = this.frame;
    this.walk(a, t, step);
    if (t.leaving) a.fade = Math.min(1, a.fade + dt / FADE_OUT_SEC); else a.fade = 0;
    a.hidden = a.fade >= 1;
    const spec = !a.moving && p.slotId !== null ? this.slots.get(p.slotId)?.spec : undefined;
    this.place(a, spec ? spec.liftM : 0, p.id);
    // art: acuity shape + stability ring (redrawn only when the 5% bucket changes)
    const q = bucket(p.stability, RING_STEPS);
    const key = p.acuity * 1000 + q;
    if (key !== a.artKey) { a.artKey = key; this.drawPatient(a, p, q); }
  }

  private updateStaff(s: StaffView, step: number): void {
    let a = this.staff.get(s.id);
    const t = this.ctx.resolveStaff(s, this.tgt);
    if (!a) {
      a = this.makeAgent({ kind: 'staff', id: s.id }, roleLetter(s.role), 0, 0);
      this.staff.set(s.id, a);
      this.spawn(a, t, s.temporary);
      this.depth.add(a.node, 0);
    }
    a.s = s;
    a.seen = this.frame;
    this.walk(a, t, step);
    a.hidden = t.hidden;
    this.place(a, 0, s.id);
    const q = bucket(s.fatigue, BAR_STEPS);
    const key = q;
    if (key !== a.artKey || a.post !== s.post) { a.artKey = key; a.post = s.post; this.drawStaff(a, s, q); }
  }

  /** First position of a new agent: the target on the very first frame, else the entrance (arrivals walk in). */
  private spawn(a: Agent, t: AgentTarget, forceEntrance: boolean): void {
    if (t.hold || (this.started && (forceEntrance || a.sel.kind === 'patient'))) this.ctx.entrance(a.pos);
    else { a.pos.x = t.x; a.pos.y = t.y; }
    a.node.visible = true;
    this.anyMoved = true;
  }

  private walk(a: Agent, t: AgentTarget, step: number): void {
    if (t.hold) { a.moving = false; return; }
    if (a.pos.x === t.x && a.pos.y === t.y) { a.moving = false; return; }
    a.moving = stepToward(a.pos, t.x, t.y, step);
    this.anyMoved = true;
  }

  /** Project (world lerp first, then screen, rounded to whole px) and update the depth key. */
  private place(a: Agent, lift: number, id: number): void {
    const n = a.node;
    this.wp.x = a.pos.x; this.wp.y = a.pos.y; this.wp.z = lift; worldToScreen(this.wp, this.cfg, this.scr);
    const sx = Math.round(this.scr.x);
    const sy = Math.round(this.scr.y);
    if (n.x !== sx || n.y !== sy) n.position.set(sx, sy);
    a.lift = lift;
    const vis = !a.hidden;
    if (n.visible !== vis) n.visible = vis;
    const al = 1 - a.fade;
    if (n.alpha !== al) n.alpha = al;
    const key = depthKey(a.pos, this.cfg.kindOrder.agent, id);
    this.depth.setKey(n, key);
    a.key = key;
  }

  private drawPatient(a: Agent, p: PatientView, q: number): void {
    const { shape, color } = acuityStyle(p.acuity, this.cfg.palette);
    const g = a.art.clear();
    const rx = RING_RX_PX;
    const ry = rx / 2;
    g.ellipse(0, 0, rx, ry).fill({ color: 0x000000, alpha: SHADOW_ALPHA });
    // stability ring: dim track + coloured arc proportional to stability (starts at the top, clockwise)
    g.ellipse(0, 0, rx, ry).stroke({ width: 2, color: COLOR_TRACK, alpha: 0.8 });
    if (q > 0) {
      const col = bandColor(stabilityBand(p.stability));
      const end = (q / RING_STEPS) * Math.PI * 2;
      const n = Math.max(1, Math.ceil((RING_SEGMENTS * q) / RING_STEPS));
      for (let i = 0; i <= n; i++) {
        const ang = -Math.PI / 2 + (end * i) / n;
        const px = Math.cos(ang) * rx, py = Math.sin(ang) * ry;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.stroke({ width: 2.5, color: col });
    }
    // extruded body: three stacked copies of the acuity shape (dark base to light top)
    const r = MARKER_RADIUS_PX;
    const layers = 3;
    const base = -5;
    const stepY = PATIENT_EXTRUDE_PX / (layers - 1);
    for (let i = 0; i < layers; i++) {
      const cy = base - stepY * i - r * 0.6;
      const c = shade(color, 0.7 + 0.3 * (i / (layers - 1)));
      const pts = shapePoints(shape, 0, cy, r);
      if (pts) g.poly(pts).fill(c); else g.ellipse(0, cy, r, r * 0.9).fill(c);
      if (i === layers - 1) {
        if (pts) g.poly(pts).stroke({ width: 1, color: OUTLINE }); else g.ellipse(0, cy, r, r * 0.9).stroke({ width: 1, color: OUTLINE });
        a.letter.position.set(0, cy);
      }
    }
  }

  private drawStaff(a: Agent, s: StaffView, q: number): void {
    const g = a.art.clear();
    const rx = RING_RX_PX - 1;
    g.ellipse(0, 0, rx, rx / 2).fill({ color: 0x000000, alpha: SHADOW_ALPHA });
    // post disc (colour by post)
    g.ellipse(0, 0, rx, rx / 2).stroke({ width: 2.5, color: postColor(s.post, this.cfg.palette) });
    // capsule: dark body with a lighter inset to suggest a cylinder
    const w = STAFF_CAPSULE_W_PX;
    const h = STAFF_CAPSULE_H_PX;
    const c = roleColor(s.role, this.cfg.palette);
    g.roundRect(-w / 2, -h - 2, w, h, w / 2).fill(shade(c, 0.78)).stroke({ width: 1, color: OUTLINE });
    g.roundRect(-w / 2 + 1, -h - 1, w * 0.55, h - 2, w * 0.25).fill(c);
    a.letter.position.set(0, -h / 2 - 3);
    // fatigue bar above the head (high = tired)
    const by = -h - 2 - BAR_GAP_PX - BAR_H_PX;
    g.rect(-BAR_W_PX / 2, by, BAR_W_PX, BAR_H_PX).fill(COLOR_TRACK).stroke({ width: 1, color: OUTLINE });
    if (q > 0) g.rect(-BAR_W_PX / 2, by, (BAR_W_PX * q) / BAR_STEPS, BAR_H_PX).fill(bandColor(fatigueBand(s.fatigue)));
  }

  // ---- links ---------------------------------------------------------------------------------------------

  /** Line from each busy staff member to their patient; redrawn only when something moved or the pairing changed. */
  private drawLinks(snap: WorldSnapshot): void {
    let sig = 0;
    for (const s of snap.staff) if (s.state === 'busy' && s.patientId !== null) sig = (sig * 31 + s.id * 7 + s.patientId) % 1000003;
    if (sig === this.linkSig && !this.anyMoved) return;
    this.linkSig = sig;
    const g = this.links.clear();
    let any = false;
    for (const s of snap.staff) {
      if (s.state !== 'busy' || s.patientId === null) continue;
      const sa = this.staff.get(s.id);
      const pa = this.patients.get(s.patientId);
      if (!sa || !pa || sa.hidden || pa.hidden) continue;
      g.moveTo(sa.node.x, sa.node.y - LINK_CHEST_PX).lineTo(pa.node.x, pa.node.y - LINK_CHEST_PX);
      any = true;
    }
    if (any) g.stroke({ width: LINK_WIDTH_PX, color: LINK_COLOR, alpha: LINK_ALPHA });
  }

  // ---- lifetime ------------------------------------------------------------------------------------------

  private sweep(): void {
    this.sweepAgents(this.patients);
    this.sweepAgents(this.staff);
    this.slots.forEach((s, id) => {
      if (s.seen === this.frame) return;
      this.destroySlot(s);
      this.slots.delete(id);
    });
  }

  private sweepAgents(m: Map<EntityId, Agent>): void {
    m.forEach((a, id) => {
      if (a.seen === this.frame) return;
      this.destroyAgent(a);
      m.delete(id);
    });
  }

  private destroyAgent(a: Agent): void {
    this.depth.remove(a.node);
    a.node.destroy({ children: true });
    a.p = null; a.s = null;
  }

  private destroySlot(s: SlotEnt): void {
    this.depth.remove(s.g);
    s.g.destroy();
    s.hud.destroy();
  }

  private reset(): void {
    for (const a of this.patients.values()) this.destroyAgent(a);
    for (const a of this.staff.values()) this.destroyAgent(a);
    this.patients.clear();
    this.staff.clear();
    this.started = false;
    this.linkSig = -1;
  }
}
