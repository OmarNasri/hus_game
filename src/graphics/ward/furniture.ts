/**
 * Slot furniture as extruded box primitives (T-019). `furnitureSpec` is pure (testable); `drawFurniture` bakes the
 * parts into one Graphics per slot (static, drawn once). Dimensions are presentation values in metres; heights are
 * fractions of RenderConfig.furnitureHeightMeters. Unknown slot kinds (content packs) get a 1x1 box with a stable
 * kind colour, or the palette key `slot.<kind>`.
 */
import type { Graphics } from 'pixi.js';
import type { RenderConfig } from '../../engine/contracts/config';
import type { SlotKind } from '../../engine/contracts/types';
import { hash01 } from '../floor/style';
import { worldToScreen, type IsoParams, type Vec2 } from '../iso/projection';
import { hslToRgb, leftShade, parseHex, rightShade, shade, topShade } from './style';

/** One axis-aligned box relative to the slot centre, metres. */
export interface BoxPart { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; color: number }
export interface FurnitureSpec {
  parts: BoxPart[];
  /** height (m) an occupant is lifted to (lying on the bed, sitting on the seat) */
  liftM: number;
  /** footprint size, m */
  w: number;
  d: number;
  /** top of the tallest part, m */
  topM: number;
}

const MATTRESS = 0xe8ecf0;
const PAD_FRAC = 0.06;

function box(w: number, d: number, z0: number, z1: number, color: number, ox = 0, oy = 0): BoxPart {
  return { x0: ox - w / 2, x1: ox + w / 2, y0: oy - d / 2, y1: oy + d / 2, z0, z1, color };
}

/** Base colour of a kind: palette `slot.<kind>`, else the `furniture` colour (known kinds) or a stable hue (unknown kinds). */
export function kindColor(kind: SlotKind | string, palette: Readonly<Record<string, string>>): number {
  const own = palette[`slot.${kind}`];
  if (own) return parseHex(own);
  const known = kind === 'bed' || kind === 'bay' || kind === 'seat' || kind === 'triageDesk';
  if (known) return parseHex(palette['furniture']);
  return hslToRgb(hash01(String(kind)), 0.28, 0.62);
}

export function furnitureSpec(kind: SlotKind | string, r: Pick<RenderConfig, 'furnitureHeightMeters' | 'palette'>): FurnitureSpec {
  const H = r.furnitureHeightMeters;
  const c = kindColor(kind, r.palette);
  switch (kind) {
    case 'bed': {
      // 1 x 2 tiles (long axis along y): frame, mattress, pillow
      const parts = [
        box(1, 2, 0, H * 0.45, shade(c, 0.9)),
        box(0.88, 1.88, H * 0.45, H * 0.6, MATTRESS),
        box(0.6, 0.4, H * 0.6, H * 0.68, 0xffffff, 0, -0.65),
      ];
      return { parts, liftM: H * 0.6, w: 1, d: 2, topM: H * 0.68 };
    }
    case 'bay': {
      // 2 x 2 tiles: floor pad, low partitions on the back (N and W) edges only so agents are never hidden
      const parts = [
        box(2, 2, 0, H * PAD_FRAC, shade(c, 1.12)),
        box(2, 0.1, 0, H * 0.6, shade(c, 0.95), 0, -0.95),
        box(0.1, 2, 0, H * 0.6, shade(c, 0.85), -0.95, 0),
        box(0.7, 0.4, H * PAD_FRAC, H * 0.4, shade(c, 0.8), 0.45, -0.5), // supply trolley
      ];
      return { parts, liftM: H * PAD_FRAC, w: 2, d: 2, topM: H * 0.6 };
    }
    case 'seat': {
      const parts = [box(0.6, 0.6, 0, H * 0.5, shade(c, 0.95)), box(0.6, 0.12, H * 0.5, H * 0.95, shade(c, 0.85), 0, -0.24)];
      return { parts, liftM: H * 0.5, w: 0.6, d: 0.6, topM: H * 0.95 };
    }
    case 'triageDesk': {
      const parts = [box(1.6, 0.8, 0, H * 1.1, shade(c, 0.8)), box(1.6, 0.8, H * 1.1, H * 1.18, shade(c, 1.15))];
      return { parts, liftM: 0, w: 1.6, d: 0.8, topM: H * 1.18 };
    }
    default: {
      const parts = [box(1, 1, 0, H * 0.9, c)];
      return { parts, liftM: 0, w: 1, d: 1, topM: H * 0.9 };
    }
  }
}

const A: Vec2 = { x: 0, y: 0 };

/** Draw the parts as three-face prisms (top, south face, east face) into `g`, origin = slot centre on the floor. */
export function drawFurniture(g: Graphics, spec: FurnitureSpec, iso: IsoParams): void {
  g.clear();
  const pt = (x: number, y: number, z: number, out: number[], i: number): void => {
    worldToScreen({ x, y, z }, iso, A);
    out[i] = A.x; out[i + 1] = A.y;
  };
  for (const p of spec.parts) {
    const top = new Array<number>(8);
    pt(p.x0, p.y0, p.z1, top, 0); pt(p.x1, p.y0, p.z1, top, 2); pt(p.x1, p.y1, p.z1, top, 4); pt(p.x0, p.y1, p.z1, top, 6);
    const south = new Array<number>(8);
    pt(p.x0, p.y1, p.z0, south, 0); pt(p.x1, p.y1, p.z0, south, 2); pt(p.x1, p.y1, p.z1, south, 4); pt(p.x0, p.y1, p.z1, south, 6);
    const east = new Array<number>(8);
    pt(p.x1, p.y0, p.z0, east, 0); pt(p.x1, p.y1, p.z0, east, 2); pt(p.x1, p.y1, p.z1, east, 4); pt(p.x1, p.y0, p.z1, east, 6);
    g.poly(south).fill(leftShade(p.color));
    g.poly(east).fill(rightShade(p.color));
    g.poly(top).fill(topShade(p.color));
  }
}
