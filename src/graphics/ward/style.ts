/**
 * Presentation constants and pure helpers for the ward view (T-019). No Pixi imports, so everything here is unit
 * testable. Colours that matter to the player come from RenderConfig.palette; these are only presentation tuning
 * (px / metres / fractions) and fallbacks for palette keys that content packs may not define.
 */
import type { Acuity, Role, Zone } from '../../engine/contracts/types';
import { parseHex, shade, hash01 } from '../floor/style';

// ---- agent marker geometry (screen px at zoom 1) ----
export const MARKER_RADIUS_PX = 7;
export const MARKER_HEIGHT_PX = 28; // visual height of an extruded patient marker incl. letter
export const PATIENT_EXTRUDE_PX = 11; //   height of the extruded patient body
export const STAFF_CAPSULE_W_PX = 11;
export const STAFF_CAPSULE_H_PX = 20;
export const RING_RX_PX = 11; //            stability ring radius on screen (ellipse 2:1)
export const BAR_W_PX = 16;
export const BAR_H_PX = 3;
export const BAR_GAP_PX = 5; //             gap between head and bar
export const LETTER_FONT_PX = 9;
export const OUTLINE = 0x1b1f24;
export const SHADOW_ALPHA = 0.22;

// ---- quantisation: Graphics are redrawn only when a bucket changes ----
export const RING_STEPS = 20; //   stability 0..100 in 5% steps
export const BAR_STEPS = 16; //    fatigue / progress in 1/16 steps

// ---- bands (0..100 gauges) ----
/** Stability at or above this is green; below `STABILITY_AMBER_AT` amber until `STABILITY_RED_BELOW`, then red. */
export const STABILITY_GREEN_AT = 60;
export const STABILITY_AMBER_AT = 30;
export const FATIGUE_AMBER_AT = 40;
export const FATIGUE_RED_AT = 70;
export const COLOR_GOOD = 0x4f9d69;
export const COLOR_WARN = 0xe5a23a;
export const COLOR_BAD = 0xd9453d;
export const COLOR_TRACK = 0x2a3038;

// ---- movement / fade ----
/** Seconds a finished patient (discharged, died, walked out) takes to fade out. Real seconds. */
export const FADE_OUT_SEC = 1.6;
/** Distance (m) at which an agent counts as arrived. */
export const ARRIVE_EPS_M = 0.01;

// ---- overlay colours / strain vignette ----
export const VIGNETTE_ALPHA_WARN: readonly [number, number] = [0.12, 0.28]; //     [at strain 0, at strain 100]
export const VIGNETTE_ALPHA_CRITICAL: readonly [number, number] = [0.3, 0.6];
export const VIGNETTE_FALLBACK = '#a8231c';

export type Band = 'good' | 'warn' | 'bad';

/** Stability: high is good. */
export function stabilityBand(stability: number): Band {
  return stability >= STABILITY_GREEN_AT ? 'good' : stability >= STABILITY_AMBER_AT ? 'warn' : 'bad';
}
/** Fatigue: high is bad. */
export function fatigueBand(fatigue: number): Band {
  return fatigue >= FATIGUE_RED_AT ? 'bad' : fatigue >= FATIGUE_AMBER_AT ? 'warn' : 'good';
}
export function bandColor(b: Band): number { return b === 'good' ? COLOR_GOOD : b === 'warn' ? COLOR_WARN : COLOR_BAD; }

/** Quantise 0..100 into 0..steps (rounded, clamped). */
export function bucket(value: number, steps: number): number {
  const v = Math.round((value / 100) * steps);
  return v < 0 ? 0 : v > steps ? steps : v;
}

const ROLE_LETTERS: Readonly<Record<Role, string>> = { doctor: 'D', nurse: 'N', specialist: 'S', technician: 'T' };
export function roleLetter(role: Role): string { return ROLE_LETTERS[role] ?? '?'; }

/** Condition letter: first character of the condition id, upper case ('?' when empty). */
export function conditionLetter(conditionId: string): string {
  const c = conditionId.charAt(0);
  return c ? c.toUpperCase() : '?';
}

/** Fallback post colours; the palette key `post.<zone>` overrides. */
const POST_FALLBACK: Readonly<Record<string, number>> = {
  emergency: 0xc4584e, ward: 0x4f8fc4, diagnostics: 0x8a6fc4, theatre: 0x4fa88a, clinic: 0xc4a14f,
};
export function postColor(zone: Zone | string, palette: Readonly<Record<string, string>>): number {
  const key = palette[`post.${zone}`];
  if (key) return parseHex(key);
  return POST_FALLBACK[zone] ?? hslToRgb(hash01(zone), 0.45, 0.55);
}

/** Staff body colour by role (palette `doctor` / `nurse`; palette `<role>` for later roles, else a stable hue). */
export function roleColor(role: Role, palette: Readonly<Record<string, string>>): number {
  const hex = palette[role];
  return hex ? parseHex(hex) : hslToRgb(hash01(role), 0.45, 0.5);
}

/** h, s, l in [0,1] to 0xrrggbb. */
export function hslToRgb(h: number, s: number, l: number): number {
  const f = (n: number): number => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const c = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return (c(f(0)) << 16) | (c(f(8)) << 8) | c(f(4));
}

/** Shape points of a patient marker body centred at (cx, cy) with radius r. Circle returns null (use ellipse). */
export function shapePoints(shape: 'triangle' | 'diamond' | 'circle', cx: number, cy: number, r: number): number[] | null {
  if (shape === 'triangle') return [cx, cy - r, cx + r, cy + r * 0.8, cx - r, cy + r * 0.8];
  if (shape === 'diamond') return [cx, cy - r * 1.1, cx + r, cy, cx, cy + r * 1.1, cx - r, cy];
  return null;
}

/** Three-tone side/top shades used for extruded primitives. */
export function topShade(c: number): number { return shade(c, 1.1); }
export function leftShade(c: number): number { return shade(c, 0.85); }
export function rightShade(c: number): number { return shade(c, 0.7); }

/** Re-export for ward code. */
export { parseHex, shade };

export type AcuityKey = Acuity;
