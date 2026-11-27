/**
 * Where an entity stands in world space (metres).
 * TODO(T-019): PatientView/StaffView carry no x/y. Patients use their slot; corridor patients, idle and in-transit
 * staff have no defined position yet. Until the contract/sim supplies one, T-005 uses the placeholder rules below.
 * T-019 should replace these two functions (single extension point) without touching the renderer.
 */
import type { LayoutConfig } from '../../engine/contracts/config';
import type { PatientView, StaffView } from '../../engine/contracts/snapshot';
import type { Vec2 } from './projection';

export type SlotPositions = ReadonlyMap<string, Vec2>;

/** Slot id -> position from the layout. */
export function buildSlotPositions(layout: LayoutConfig): Map<string, Vec2> {
  const m = new Map<string, Vec2>();
  for (const s of layout.slots) m.set(s.id, { x: s.x, y: s.y });
  return m;
}

/** Offset (m) so an agent stands beside the slot it works at rather than inside it. */
const BESIDE_SLOT_M = 0.6;
/** Spread (m) of placeholder corridor positions around the entrance. */
const CORRIDOR_SPREAD_M = 0.8;
const CORRIDOR_COLUMNS = 4;

export function patientPosition(p: PatientView, slots: SlotPositions, layout: LayoutConfig, out: Vec2): Vec2 {
  const s = p.slotId === null ? undefined : slots.get(p.slotId);
  if (s) { out.x = s.x; out.y = s.y; return out; }
  // placeholder: queue near the entrance, spread by id
  const i = p.id % (CORRIDOR_COLUMNS * 2);
  out.x = layout.entrance.x + (i % CORRIDOR_COLUMNS) * CORRIDOR_SPREAD_M;
  out.y = layout.entrance.y + Math.floor(i / CORRIDOR_COLUMNS) * CORRIDOR_SPREAD_M;
  return out;
}

export function staffPosition(
  s: StaffView, patientPos: (patientId: number, out: Vec2) => Vec2 | null, layout: LayoutConfig, out: Vec2,
): Vec2 {
  if (s.patientId !== null && patientPos(s.patientId, out)) {
    out.x += BESIDE_SLOT_M;
    out.y += BESIDE_SLOT_M;
    return out;
  }
  // placeholder: idle staff wait at a walkway point chosen by id
  const wps = layout.waypoints;
  const wp = wps.length > 0 ? wps[s.id % wps.length] : undefined;
  out.x = wp ? wp.x : layout.entrance.x;
  out.y = wp ? wp.y : layout.entrance.y;
  return out;
}
