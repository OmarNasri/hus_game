/**
 * Isometric picking (T-020). `pickAt` is pure and allocation-free; `createPicker` binds it to the layout and camera.
 * Candidates: agent marker boxes (from WardView.collectPickBoxes) and slot footprints (full furniture w x d, centred on
 * the slot, plus the raised top face so the extruded silhouette is clickable). The topmost by depthKey wins; an agent
 * wins ties. Otherwise the tile under the cursor maps to the slot standing on it, else null.
 */
import type { LayoutConfig, RenderConfig } from '../../engine/contracts/config';
import type { Selection } from '../../engine/contracts/view';
import { depthKey, screenToWorld, tileAtScreen, type IsoParams, type PlanBounds, type Vec2 } from '../iso/projection';
import type { PickBox } from '../iso/picking';
import { furnitureSpec } from '../ward/furniture';

/** A pickable slot. x,y = footprint centre (m), w/d = footprint size (m), topPx = furniture height in px, key = depthKey. */
export interface SlotPick { id: string; x: number; y: number; w: number; d: number; topPx: number; key: number }

/** Camera transform of the world container. */
export interface CamTransform { x: number; y: number; scale: number }

const EPS = 1e-9;
const sW: Vec2 = { x: 0, y: 0 };
const sP: Vec2 = { x: 0, y: 0 };

function inFootprint(g: Vec2, s: SlotPick): boolean {
  return Math.abs(g.x - s.x) <= s.w / 2 + EPS && Math.abs(g.y - s.y) <= s.d / 2 + EPS;
}

/**
 * Topmost entity under `p` (world-container pixel space), or null. `bounds` enables the tile fallback (omit to disable).
 * Agents beat furniture at equal key.
 */
export function pickAt(
  p: Vec2, agents: readonly PickBox<Selection>[], slots: readonly SlotPick[], iso: IsoParams, bounds?: PlanBounds,
): Selection | null {
  let best: Selection | null = null;
  let bestKey = -1;
  for (let i = 0; i < agents.length; i++) {
    const b = agents[i] as PickBox<Selection>;
    if (p.x < b.cx - b.halfWidth || p.x > b.cx + b.halfWidth || p.y > b.bottom || p.y < b.bottom - b.height) continue;
    if (b.key > bestKey) { best = b.payload; bestKey = b.key; }
  }
  screenToWorld(p, iso, sW);
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i] as SlotPick;
    if (s.key <= bestKey) continue; // strictly greater: an agent wins ties
    let hit = inFootprint(sW, s);
    if (!hit && s.topPx > 0) { // top face: the same ground point seen through the furniture height
      sP.x = p.x; sP.y = p.y + s.topPx;
      screenToWorld(sP, iso, sW);
      hit = inFootprint(sW, s);
      screenToWorld(p, iso, sW);
    }
    if (hit) { best = { kind: 'slot', id: s.id }; bestKey = s.key; }
  }
  if (best || !bounds) return best;
  const tile = tileAtScreen(p, iso, bounds);
  if (!tile) return null;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i] as SlotPick;
    if (Math.floor(s.x) === tile.tx && Math.floor(s.y) === tile.ty) return { kind: 'slot', id: s.id };
  }
  return null;
}

export interface Picker {
  /** Active tier: locked slots are not pickable. */
  setTier(tier: number): void;
  /** Plan bounds at the current tier (enables the tile fallback and the outside-plan rejection). */
  setBounds(b: PlanBounds): void;
  /** Pick at a pointer position in canvas pixels; the camera transform is inverted here so any pan/zoom works. */
  pickAt(gx: number, gy: number, cam: CamTransform, agents: readonly PickBox<Selection>[]): Selection | null;
  /** Footprint of a slot (for the highlight ring), or undefined. */
  slot(id: string): SlotPick | undefined;
}

export function createPicker(layout: LayoutConfig, cfg: RenderConfig): Picker {
  const all: SlotPick[] = [];
  const unlock: number[] = [];
  layout.slots.forEach((s, i) => {
    const spec = furnitureSpec(s.kind, cfg);
    all.push({
      id: s.id, x: s.x, y: s.y, w: spec.w, d: spec.d, topPx: spec.topM * cfg.elevationPxPerMeter,
      key: depthKey(s, cfg.kindOrder.furniture, i + 1),
    });
    unlock.push(s.unlockTier);
  });
  const byId = new Map(all.map((s) => [s.id, s] as const));
  let active: SlotPick[] = all.slice();
  let bounds: PlanBounds | undefined;
  const p: Vec2 = { x: 0, y: 0 };
  return {
    setTier(tier) { active = all.filter((_, i) => (unlock[i] as number) <= tier); },
    setBounds(b) { bounds = b; },
    pickAt(gx, gy, cam, agents) {
      p.x = (gx - cam.x) / cam.scale;
      p.y = (gy - cam.y) / cam.scale;
      return pickAt(p, agents, active, cfg, bounds);
    },
    slot: (id) => byId.get(id),
  };
}

/** Structural equality of selections (hover change detection). */
export function sameSelection(a: Selection | null, b: Selection | null): boolean {
  return a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);
}
