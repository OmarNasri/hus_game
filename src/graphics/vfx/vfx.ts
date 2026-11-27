/**
 * Calm, subtle VFX (T-020), driven by SimEvents. Pooled: a fixed number of ring and text nodes are created up front and
 * recycled (oldest first when the pool is exhausted), so event volume never grows memory. `update` does nothing and
 * allocates nothing while no effect is active.
 *  - patientArrived (acuity 1): soft expanding pulse at the patient
 *  - patientDischarged: gentle green glow and a rising "+income" text
 *  - patientDied: non-graphic: a slow, muted red ring that fades
 * alertRaised carries no location, so it is not drawn here (the HUD alert strip handles it).
 * Reduced motion: no scaling or rising, just a short fade in place.
 */
import { Container, Graphics, Text } from 'pixi.js';
import type { RenderConfig } from '../../engine/contracts/config';
import type { SimEvent } from '../../engine/contracts/events';
import type { EntityId } from '../../engine/contracts/types';
import { parseHex } from '../floor/style';
import { worldToScreen, type Vec2 } from '../iso/projection';

/** Minimal display-node surface the effects drive (Pixi Graphics/Text satisfy it; tests pass fakes). */
export interface FxNode {
  visible: boolean;
  alpha: number;
  x: number;
  y: number;
  scale: { set(v: number): void };
  destroy(): void;
}
export interface FxTextNode extends FxNode { text: string }

export interface VfxFactory {
  /** A unit ring (radius 1 px before scaling), tinted by `tint`. */
  ring(color: number): FxNode;
  text(color: number): FxTextNode;
  /** Adds a node to the host layer. */
  attach(n: FxNode): void;
}

export interface VfxOptions {
  cfg: Pick<RenderConfig, 'tileWidthPx' | 'tileHeightPx' | 'elevationPxPerMeter' | 'palette'>;
  /** World position of a live patient (metres), or null. Typically `ward.agentPosition.bind(ward, 'patient')`. */
  patientPosition: (id: EntityId, out: Vec2) => Vec2 | null;
  /** Fallback anchor (e.g. the entrance) for arrivals whose marker does not exist yet. */
  entrance: Vec2;
  /** Formats the income text, e.g. money formatter; the sim never provides display text. */
  formatIncome: (eur: number) => string;
  reducedMotion?: () => boolean;
  /** Pool sizes (default 16 rings, 8 texts). */
  rings?: number;
  texts?: number;
  factory?: VfxFactory;
}

export interface Vfx {
  handleEvent(e: SimEvent): void;
  /** dt in real seconds. Cheap no-op when idle. */
  update(dt: number): void;
  readonly activeCount: number;
  dispose(): void;
}

const PULSE_SEC = 1.1;
const GLOW_SEC = 1.4;
const DEATH_SEC = 2.2;
const TEXT_SEC = 1.8;
const REDUCED_SEC = 0.6;
const RISE_PX = 28;
const ELEV_LIFT_M = 0.8; // anchor above the feet
const COL_PULSE = '#f2e15a';
const COL_GLOW = '#8fd4a0';
const COL_DEATH = '#b04a4a';
const COL_TEXT = '#d6f0dc';

type Kind = 'pulse' | 'glow' | 'death' | 'text';
interface Slot { node: FxNode; text: FxTextNode | null; kind: Kind; age: number; life: number; x: number; y: number; active: boolean; order: number }

export function pixiFactory(layer: Container): VfxFactory {
  return {
    ring(color) {
      const g = new Graphics();
      g.ellipse(0, 0, 1, 0.5).stroke({ width: 0.08, color });
      g.ellipse(0, 0, 0.9, 0.45).fill({ color, alpha: 0.18 });
      g.eventMode = 'none';
      return g as unknown as FxNode;
    },
    text(color) {
      const t = new Text({ text: '', style: { fontFamily: 'sans-serif', fontSize: 14, fontWeight: '600', fill: color, stroke: { color: 0x1c2a30, width: 3 } } });
      t.anchor.set(0.5, 1);
      t.eventMode = 'none';
      return t as unknown as FxTextNode;
    },
    attach: (n) => { layer.addChild(n as unknown as Container); },
  };
}

export function createVfx(layer: Container | null, o: VfxOptions): Vfx {
  const f = o.factory ?? pixiFactory(layer as Container);
  const pal = o.cfg.palette;
  const cPulse = parseHex(pal['vfxPulse'] ?? COL_PULSE);
  const cGlow = parseHex(pal['vfxGlow'] ?? COL_GLOW);
  const cDeath = parseHex(pal['vfxDeath'] ?? COL_DEATH);
  const cText = parseHex(pal['vfxText'] ?? COL_TEXT);
  const mk = (node: FxNode, text: FxTextNode | null): Slot => {
    node.visible = false;
    f.attach(node);
    return { node, text, kind: 'pulse', age: 0, life: 1, x: 0, y: 0, active: false, order: 0 };
  };
  const rings: Slot[] = [];
  const texts: Slot[] = [];
  const colorOf = { pulse: cPulse, glow: cGlow, death: cDeath, text: cText };
  // one ring node per colour kind would break pooling; rings are tinted by rebuilding is avoided: use per-colour pools.
  const ringPools: Record<'pulse' | 'glow' | 'death', Slot[]> = { pulse: [], glow: [], death: [] };
  const nRing = Math.max(1, Math.floor((o.rings ?? 16) / 3));
  for (const k of ['pulse', 'glow', 'death'] as const) {
    for (let i = 0; i < nRing; i++) { const s = mk(f.ring(colorOf[k]), null); s.kind = k; ringPools[k].push(s); rings.push(s); }
  }
  for (let i = 0; i < (o.texts ?? 8); i++) { const t = f.text(cText); const s = mk(t, t); s.kind = 'text'; texts.push(s); }

  const pos: Vec2 = { x: 0, y: 0 };
  const scr: Vec2 = { x: 0, y: 0 };
  let active = 0;
  let seq = 0;
  const reduced = (): boolean => o.reducedMotion?.() === true;

  /** Take a free slot, or recycle the oldest active one. */
  const acquire = (pool: Slot[]): Slot => {
    let oldest = pool[0] as Slot;
    for (const s of pool) {
      if (!s.active) { active++; return s; }
      if (s.order < oldest.order) oldest = s;
    }
    return oldest;
  };
  const spawn = (pool: Slot[], kind: Kind, life: number, at: Vec2, liftM: number): Slot => {
    const s = acquire(pool);
    worldToScreen(at, o.cfg, scr);
    s.kind = kind; s.age = 0; s.life = reduced() ? Math.min(life, REDUCED_SEC) : life;
    s.x = Math.round(scr.x); s.y = Math.round(scr.y - liftM * o.cfg.elevationPxPerMeter);
    s.active = true; s.order = ++seq;
    s.node.visible = true; s.node.x = s.x; s.node.y = s.y; s.node.alpha = 0;
    return s;
  };
  const anchor = (id: EntityId, fallback: boolean): Vec2 | null => {
    if (o.patientPosition(id, pos)) return pos;
    if (!fallback) return null;
    pos.x = o.entrance.x; pos.y = o.entrance.y;
    return pos;
  };
  const retire = (s: Slot): void => { s.active = false; s.node.visible = false; active--; };

  return {
    get activeCount() { return active; },
    handleEvent(e) {
      switch (e.type) {
        case 'patientArrived': {
          if (e.acuity !== 1) return;
          const a = anchor(e.patientId, true) as Vec2;
          spawn(ringPools.pulse, 'pulse', PULSE_SEC, a, 0);
          return;
        }
        case 'patientDischarged': {
          const a = anchor(e.patientId, false);
          if (!a) return;
          spawn(ringPools.glow, 'glow', GLOW_SEC, a, 0);
          const t = spawn(texts, 'text', TEXT_SEC, a, ELEV_LIFT_M);
          if (t.text) t.text.text = `+${o.formatIncome(e.income)}`;
          return;
        }
        case 'patientDied': {
          const a = anchor(e.patientId, false);
          if (a) spawn(ringPools.death, 'death', DEATH_SEC, a, 0);
          return;
        }
        default:
      }
    },
    update(dt) {
      if (active === 0) return;
      const red = reduced();
      const step = (s: Slot, maxScale: number): void => {
        if (!s.active) return;
        s.age += dt;
        const t = s.age / s.life;
        if (t >= 1) { retire(s); return; }
        const fadeIn = Math.min(1, t * 6);
        if (s.kind === 'text') {
          s.node.alpha = fadeIn * (1 - t * t);
          s.node.y = red ? s.y : s.y - RISE_PX * t;
        } else {
          const peak = s.kind === 'death' ? 0.55 : s.kind === 'glow' ? 0.7 : 0.8;
          s.node.alpha = peak * fadeIn * (1 - t);
          s.node.scale.set(red ? maxScale * 0.6 : maxScale * (0.4 + 0.6 * Math.sqrt(t)));
        }
      };
      for (const s of rings) step(s, s.kind === 'death' ? 22 : s.kind === 'glow' ? 26 : 34);
      for (const s of texts) step(s, 1);
    },
    dispose() {
      for (const s of rings) s.node.destroy();
      for (const s of texts) s.node.destroy();
      rings.length = 0; texts.length = 0;
      active = 0;
    },
  };
}
