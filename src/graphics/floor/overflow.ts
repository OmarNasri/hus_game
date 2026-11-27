/**
 * Corridor overflow area (T-019): the strip along `corridorWaypoints` where unadmitted patients queue. Pure geometry
 * (no Pixi): one world-space quad per corridor segment, offset sideways from the queue line.
 */
import type { LayoutConfig } from '../../engine/contracts/config';

/**
 * Sideways extent (m) of the strip around the queue line. Queue rows are offset along the travel normal
 * n = (-dy, dx)/len (south for an east-going corridor), so the strip reaches `FRONT` along n and `BACK` against it.
 */
export const OVERFLOW_BACK_M = 0.6;
export const OVERFLOW_FRONT_M = 1.5;

/** Flat waypoint coordinates [x0,y0,x1,y1,...] for the ids that exist in the layout (unknown ids skipped). */
export function corridorLine(layout: LayoutConfig, ids: readonly string[]): number[] {
  const out: number[] = [];
  for (const id of ids) {
    const w = layout.waypoints.find((p) => p.id === id);
    if (w) out.push(w.x, w.y);
  }
  return out;
}

/** World-space quads (8 numbers each: x,y of 4 corners) covering the strip, one per segment. */
export function overflowQuads(line: readonly number[], back = OVERFLOW_BACK_M, front = OVERFLOW_FRONT_M): number[][] {
  const quads: number[][] = [];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const x0 = line[i] as number, y0 = line[i + 1] as number, x1 = line[i + 2] as number, y1 = line[i + 3] as number;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len === 0) continue;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len; // normal used by the queue rows
    quads.push([
      x0 - nx * back, y0 - ny * back, x1 - nx * back, y1 - ny * back,
      x1 + nx * front, y1 + ny * front, x0 + nx * front, y0 + ny * front,
    ]);
  }
  return quads;
}
