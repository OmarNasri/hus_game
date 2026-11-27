/**
 * Selection and hover outlines (T-020). Agents get an ellipse ring at their feet (follows them each frame, one cheap
 * position write); slots get a diamond outline of their full footprint. Redraws only when the target changes.
 */
import { Container, Graphics } from 'pixi.js';
import type { EntityId } from '../../engine/contracts/types';
import type { RenderConfig } from '../../engine/contracts/config';
import type { Selection } from '../../engine/contracts/view';
import { worldToScreen, type Vec2 } from '../iso/projection';
import { parseHex } from '../floor/style';
import type { Picker } from './picker';
import { sameSelection } from './picker';

const RING_RX_PX = 16;
const HOVER_ALPHA = 0.9;
const FALLBACK_SELECT = '#f2e15a';
const FALLBACK_HOVER = '#3a7ca5'; // muted blue: reads on the light floors, distinct from the yellow selection

export type AgentPosFn = (kind: 'patient' | 'staff', id: EntityId, out: Vec2) => Vec2 | null;

class Outline {
  readonly g = new Graphics();
  private target: Selection | null = null;
  private readonly scr: Vec2 = { x: 0, y: 0 };
  private readonly w: Vec2 = { x: 0, y: 0 };
  constructor(private readonly cfg: RenderConfig, private readonly picker: Picker, private readonly color: number, private readonly alpha: number, private readonly width: number) {
    this.g.visible = false;
    this.g.eventMode = 'none';
  }
  set(sel: Selection | null): void {
    if (sameSelection(sel, this.target)) return;
    this.target = sel;
    this.g.clear();
    if (!sel) { this.g.visible = false; return; }
    const style = { width: this.width, color: this.color, alpha: this.alpha };
    if (sel.kind === 'slot') {
      const s = this.picker.slot(sel.id);
      if (!s) { this.target = null; this.g.visible = false; return; }
      const c = this.cfg;
      const pts: number[] = [];
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
      for (const [cx, cy] of corners) {
        worldToScreen({ x: cx * s.w / 2, y: cy * s.d / 2 }, c, this.scr);
        pts.push(this.scr.x, this.scr.y);
      }
      this.g.poly(pts, true).stroke(style);
    } else {
      this.g.ellipse(0, 0, RING_RX_PX, RING_RX_PX / 2).stroke(style);
    }
  }
  /** Reposition at the target; hides when the target is gone. */
  place(getPos: AgentPosFn): void {
    const t = this.target;
    if (!t) return;
    let ok = true;
    if (t.kind === 'slot') {
      const s = this.picker.slot(t.id);
      if (!s) ok = false; else { this.w.x = s.x; this.w.y = s.y; }
    } else ok = getPos(t.kind, t.id, this.w) !== null;
    if (this.g.visible !== ok) this.g.visible = ok;
    if (!ok) return;
    worldToScreen(this.w, this.cfg, this.scr);
    const x = Math.round(this.scr.x), y = Math.round(this.scr.y);
    if (this.g.x !== x || this.g.y !== y) this.g.position.set(x, y);
  }
}

export interface Highlights {
  setSelection(sel: Selection | null): void;
  setHover(sel: Selection | null): void;
  /** Per frame: follow moving agents. No allocation. */
  update(getPos: AgentPosFn): void;
  dispose(): void;
}

/** `layer` should sit above the depth container (the renderer's overlay). */
export function createHighlights(layer: Container, cfg: RenderConfig, picker: Picker): Highlights {
  const sel = new Outline(cfg, picker, parseHex(cfg.palette['selection'] ?? FALLBACK_SELECT), 1, 2);
  const hov = new Outline(cfg, picker, parseHex(cfg.palette['hover'] ?? FALLBACK_HOVER), HOVER_ALPHA, 1.5);
  layer.addChild(hov.g, sel.g);
  return {
    setSelection: (s) => sel.set(s),
    setHover: (s) => hov.set(s),
    update(getPos) { hov.place(getPos); sel.place(getPos); },
    dispose() { hov.g.destroy(); sel.g.destroy(); },
  };
}
