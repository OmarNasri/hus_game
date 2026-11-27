/** Pure picking helper (ARCHITECTURE.md 6c): the topmost candidate (highest depth key) containing the point wins. */
import type { Vec2 } from './projection';

/** A pickable screen-space box (marker bounds). `key` is its depthKey. */
export interface PickBox<T> {
  /** centre x, px (world-container space) */
  cx: number;
  /** bottom y, px */
  bottom: number;
  halfWidth: number;
  height: number;
  key: number;
  payload: T;
}

/** Returns the payload of the topmost box containing p, or undefined. No allocation. */
export function pickTopmost<T>(p: Vec2, boxes: readonly PickBox<T>[]): T | undefined {
  let best: PickBox<T> | undefined;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i] as PickBox<T>;
    if (p.x < b.cx - b.halfWidth || p.x > b.cx + b.halfWidth || p.y > b.bottom || p.y < b.bottom - b.height) continue;
    if (!best || b.key > best.key) best = b;
  }
  return best?.payload;
}
