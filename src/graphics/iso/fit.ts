/** Pure "fit plan to host" maths. Screen bounds of the plan come from the projection of its four corners. */
import { worldToScreen, type IsoParams, type PlanBounds } from './projection';

export interface ScreenRect { minX: number; minY: number; maxX: number; maxY: number }
export interface CameraTransform { x: number; y: number; scale: number }

/** Screen-space bounds of the plan, including `topMeters` of height above its NW/N edges (back walls). */
export function planScreenRect(b: PlanBounds, r: IsoParams, topMeters: number): ScreenRect {
  const s = { x: 0, y: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const pts = [[0, 0], [b.w, 0], [0, b.h], [b.w, b.h]] as const;
  for (const [x, y] of pts) {
    worldToScreen({ x, y }, r, s);
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }
  return { minX, minY: minY - topMeters * r.elevationPxPerMeter, maxX, maxY };
}

/** Transform (world container position + uniform scale) that centres `rect` in a w x h host with padding. */
export function fitTransform(
  rect: ScreenRect, hostW: number, hostH: number, paddingPx: number, zoomMin: number, zoomMax: number,
): CameraTransform {
  const rw = Math.max(1, rect.maxX - rect.minX);
  const rh = Math.max(1, rect.maxY - rect.minY);
  const raw = Math.min((hostW - 2 * paddingPx) / rw, (hostH - 2 * paddingPx) / rh);
  const scale = Math.min(zoomMax, Math.max(zoomMin, raw));
  return {
    scale,
    x: hostW / 2 - ((rect.minX + rect.maxX) / 2) * scale,
    y: hostH / 2 - ((rect.minY + rect.maxY) / 2) * scale,
  };
}
