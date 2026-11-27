/**
 * Isometric (2:1 dimetric) projection helpers. The ONLY place where world<->screen maths lives.
 * World space: metres, +x east, +y south, optional height z (render only). Screen space: px, +x right, +y down,
 * origin = the plan's NW corner (world 0,0). Camera pan/zoom is applied by the Pixi world container, not here.
 *   screenX = (wx - wy) * TW / 2
 *   screenY = (wx + wy) * TH / 2 - wz * EH
 */

/** Projection parameters; a structural subset of RenderConfig so the config object can be passed directly. */
export interface IsoParams {
  /** diamond tile width, px */
  readonly tileWidthPx: number;
  /** diamond tile height, px */
  readonly tileHeightPx: number;
  /** screen px per metre of height */
  readonly elevationPxPerMeter: number;
}

export interface Vec2 { x: number; y: number }
export interface WorldPoint { x: number; y: number; z?: number }
/** Plan extent in tiles, origin at world (0,0). */
export interface PlanBounds { w: number; h: number }
export interface TileCoord { tx: number; ty: number }

/** World (x, y, optional z) to screen. Pass `out` in hot paths to avoid allocation. */
export function worldToScreen(p: WorldPoint, r: IsoParams, out: Vec2 = { x: 0, y: 0 }): Vec2 {
  out.x = (p.x - p.y) * r.tileWidthPx * 0.5;
  out.y = (p.x + p.y) * r.tileHeightPx * 0.5 - (p.z ?? 0) * r.elevationPxPerMeter;
  return out;
}

/** Screen to world on the ground plane (z = 0). Exact inverse of worldToScreen for z = 0. */
export function screenToWorld(p: Vec2, r: IsoParams, out: Vec2 = { x: 0, y: 0 }): Vec2 {
  const a = p.x / r.tileWidthPx;
  const b = p.y / r.tileHeightPx;
  out.x = a + b;
  out.y = b - a;
  return out;
}

/** Tile under a screen point (ground plane), or null outside [0,w) x [0,h). */
export function tileAtScreen(p: Vec2, r: IsoParams, bounds: PlanBounds): TileCoord | null {
  const a = p.x / r.tileWidthPx;
  const b = p.y / r.tileHeightPx;
  const tx = Math.floor(a + b);
  const ty = Math.floor(b - a);
  if (tx < 0 || ty < 0 || tx >= bounds.w || ty >= bounds.h) return null;
  return { tx, ty };
}

// ---- depth key ------------------------------------------------------------------------------------------------
// Packs (wx+wy, wz, kindOrder, id) into one monotonic number, compared lexicographically in that order.
// Layout (all integers, total < 2^53): [depth 15 bits][z 7 bits][kind 3 bits][id 20 bits] = 45 bits.
// These are encoding widths, not tuning values.
const DEPTH_STEPS_PER_M = 256; // quantisation of wx+wy (1/256 m)
const Z_STEPS_PER_M = 8; //        quantisation of wz (1/8 m)
const DEPTH_MAX = 2 ** 15 - 1;
const Z_MAX = 2 ** 7 - 1;
const KIND_MAX = 2 ** 3 - 1;
const ID_SPAN = 2 ** 20;
const KIND_SPAN = 2 ** 3;
const Z_SPAN = 2 ** 7;

/**
 * Sort key: larger draws later (in front). Order: wx+wy, then wz, then kind order, then id.
 * `kindOrder` comes from RenderConfig.kindOrder (floor < furniture < agent < overlay).
 */
export function depthKey(p: WorldPoint, kindOrder: number, id: number): number {
  const d = clampInt(Math.round((p.x + p.y) * DEPTH_STEPS_PER_M), DEPTH_MAX);
  const z = clampInt(Math.round((p.z ?? 0) * Z_STEPS_PER_M), Z_MAX);
  const k = clampInt(kindOrder, KIND_MAX);
  const i = ((id % ID_SPAN) + ID_SPAN) % ID_SPAN;
  return ((d * Z_SPAN + z) * KIND_SPAN + k) * ID_SPAN + i;
}

function clampInt(v: number, max: number): number {
  return v < 0 ? 0 : v > max ? max : v;
}
