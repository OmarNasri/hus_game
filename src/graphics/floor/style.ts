/** Pure colour/shape helpers for placeholder visuals. Base colours come from RenderConfig.palette. */
import type { Acuity } from '../../engine/contracts/types';

export type MarkerShape = 'triangle' | 'diamond' | 'circle';
export interface AcuityStyle { shape: MarkerShape; color: number }

/** Presentation constants (placeholder look; T-019 may move them to config). */
export const ROOM_HUE_SPREAD = 0.12; //   max +-lightness variation per room (fraction)
export const CHECKER_DELTA = 0.035; //     lightness delta between alternate tiles (fraction)
export const WALL_SIDE_SHADE = 0.8; //     multiplier for the west wall face
const FALLBACK_COLOR = 0x888888;

/** '#rrggbb' to 0xrrggbb. Falls back to mid grey on malformed input. */
export function parseHex(hex: string | undefined): number {
  if (!hex) return FALLBACK_COLOR;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex);
  return m ? parseInt(m[1] as string, 16) : FALLBACK_COLOR;
}

/** Multiply RGB channels by f (clamped). f<1 darkens, f>1 lightens. */
export function shade(color: number, f: number): number {
  const r = clamp8(((color >> 16) & 255) * f);
  const g = clamp8(((color >> 8) & 255) * f);
  const b = clamp8((color & 255) * f);
  return (r << 16) | (g << 8) | b;
}

function clamp8(v: number): number { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }

/** Deterministic string hash in [0,1). */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10007) / 10007;
}

/**
 * Lightness factor of the alternate (checker) tile: palette.floorAlt relative to palette.floor, so the config colour
 * drives the checker. Falls back to 1 + CHECKER_DELTA when either key is missing.
 */
export function altFactor(palette: Readonly<Record<string, string>>): number {
  const a = palette['floorAlt'];
  const b = palette['floor'];
  if (!a || !b) return 1 + CHECKER_DELTA;
  const sum = (c: number): number => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
  const base = sum(parseHex(b));
  return base > 0 ? sum(parseHex(a)) / base : 1 + CHECKER_DELTA;
}

/**
 * Floor tint of a room: the palette floor colour shifted per room (stable per id); `alt` is the checker parity and
 * `altF` the multiplier for alternate tiles (see altFactor).
 */
export function roomTint(roomId: string, baseHex: string, alt: boolean, altF: number = 1 + CHECKER_DELTA): number {
  const f = (1 + (hash01(roomId) * 2 - 1) * ROOM_HUE_SPREAD) * (alt ? altF : 1);
  return shade(parseHex(baseHex), f);
}

/** Acuity 1 = immediate (triangle), 2 = urgent (diamond), 3 = standard (circle); colour from palette acuity1..3. */
export function acuityStyle(acuity: Acuity, palette: Readonly<Record<string, string>>): AcuityStyle {
  const shape: MarkerShape = acuity === 1 ? 'triangle' : acuity === 2 ? 'diamond' : 'circle';
  return { shape, color: parseHex(palette[`acuity${acuity}`]) };
}
