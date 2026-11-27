/** Minimal placeholder markers (T-005). T-019 replaces these with extruded boxes/capsules in src/graphics/ward. */
import { Graphics } from 'pixi.js';
import type { Acuity, Role } from '../../engine/contracts/types';
import { acuityStyle, parseHex } from '../floor/style';

/** Marker footprint in px (placeholder look). */
export const MARKER_RADIUS_PX = 7;
export const MARKER_HEIGHT_PX = 18;
const OUTLINE = 0x1b1f24;

/** A patient marker whose shape/colour encode acuity. Origin = feet. */
export function createPatientMarker(acuity: Acuity, palette: Readonly<Record<string, string>>): Graphics {
  const { shape, color } = acuityStyle(acuity, palette);
  const g = new Graphics();
  const r = MARKER_RADIUS_PX;
  const cy = -MARKER_HEIGHT_PX / 2;
  if (shape === 'triangle') g.poly([0, cy - r, r, cy + r, -r, cy + r]);
  else if (shape === 'diamond') g.poly([0, cy - r, r, cy, 0, cy + r, -r, cy]);
  else g.circle(0, cy, r);
  g.fill(color).stroke({ width: 1, color: OUTLINE });
  return g;
}

/** A staff marker (capsule) coloured by role (palette `doctor` / `nurse`). Origin = feet. */
export function createStaffMarker(role: Role, palette: Readonly<Record<string, string>>): Graphics {
  const g = new Graphics();
  const w = MARKER_RADIUS_PX * 1.6;
  g.roundRect(-w / 2, -MARKER_HEIGHT_PX, w, MARKER_HEIGHT_PX, w / 2);
  g.fill(parseHex(palette[role] ?? palette['nurse'])).stroke({ width: 1, color: OUTLINE });
  return g;
}
