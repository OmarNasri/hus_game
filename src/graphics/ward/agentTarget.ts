/**
 * Agent world targets (T-019), ARCHITECTURE.md 6c "Agent positions". Pure: no Pixi, no allocation in `resolve`.
 * The sim gives agents no coordinates; the renderer derives a target per agent from the snapshot + layout + render
 * config, then walks the drawn position toward it (`stepToward`) at RenderConfig.walkSpeedMps x game speed.
 *
 * Rules:
 *  - Patient with a slot: the slot position. Unadmitted slotless waiting patient (stepIndex -1): the corridor queue
 *    along `corridorWaypoints` in ascending id order. Other slotless patients (between steps, or admitted and queued):
 *    hold position. Discharged / walked out: walk to the entrance (and fade). Died: hold.
 *  - Staff busy with a patient: beside the patient's slot (fixed offset by staff index). Idle / moving: the post
 *    waypoint of their (new) post, spread on a small grid by id rank. Resting / training: the rest waypoint.
 *    Off shift: hidden. Temporary staff and new patients spawn at the entrance (`spawnAtEntrance`).
 */
import type { LayoutConfig, RenderConfig } from '../../engine/contracts/config';
import type { PatientView, StaffView, WorldSnapshot } from '../../engine/contracts/snapshot';
import type { EntityId } from '../../engine/contracts/types';
import type { Vec2 } from '../iso/projection';

/** Spacing (m) between queued corridor patients along the corridor line. */
export const QUEUE_SPACING_M = 0.9;
/** Distance (m) between corridor queue rows when the line is full (the row after the first is offset sideways). */
export const QUEUE_ROW_OFFSET_M = 0.9;
/** Spacing (m) and column count of the idle staff grid around an anchor waypoint. */
export const STAFF_GRID_SPACING_M = 0.9;
export const STAFF_GRID_COLUMNS = 3;
/** Offsets (m) from the patient's slot centre for the 1st, 2nd, 3rd... staff working on that patient. */
export const BESIDE_OFFSETS: readonly (readonly [number, number])[] = [[1, 0], [1, 0.8], [1, -0.8], [-1, 0.8], [-1, -0.8]];

export interface AgentTarget {
  x: number;
  y: number;
  /** keep the current position (no defined target) */
  hold: boolean;
  /** not drawn (off shift) */
  hidden: boolean;
  /** the patient is finished and leaving: fade out */
  leaving: boolean;
}
export function newTarget(): AgentTarget { return { x: 0, y: 0, hold: false, hidden: false, leaving: false }; }

/** Move `cur` toward (tx,ty) by at most `maxDist` metres. Returns true while still moving. */
export function stepToward(cur: Vec2, tx: number, ty: number, maxDist: number, out: Vec2 = cur): boolean {
  const dx = tx - cur.x;
  const dy = ty - cur.y;
  const d = Math.hypot(dx, dy);
  if (d <= maxDist || d < 1e-9) { out.x = tx; out.y = ty; return false; }
  const f = maxDist / d;
  out.x = cur.x + dx * f;
  out.y = cur.y + dy * f;
  return true;
}

/** Point `dist` metres along the polyline `pts` (flat x,y list), plus `side` metres to the left of travel. Clamped to the end. */
export function pointAlong(pts: readonly number[], dist: number, side: number, out: Vec2): Vec2 {
  const n = pts.length / 2;
  if (n === 0) { out.x = 0; out.y = 0; return out; }
  if (n === 1) { out.x = pts[0] as number; out.y = (pts[1] as number) + side; return out; }
  let rest = dist < 0 ? 0 : dist;
  for (let i = 0; i < n - 1; i++) {
    const x0 = pts[i * 2] as number, y0 = pts[i * 2 + 1] as number;
    const x1 = pts[i * 2 + 2] as number, y1 = pts[i * 2 + 3] as number;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (rest <= len || i === n - 2) {
      const t = len > 0 ? Math.min(1, rest / len) : 0;
      const nx = len > 0 ? -(y1 - y0) / len : 0;
      const ny = len > 0 ? (x1 - x0) / len : 0;
      out.x = x0 + (x1 - x0) * t + nx * side;
      out.y = y0 + (y1 - y0) * t + ny * side;
      return out;
    }
    rest -= len;
  }
  return out;
}

/** Total length (m) of a flat polyline. */
export function polylineLength(pts: readonly number[]): number {
  let l = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) l += Math.hypot((pts[i + 2] as number) - (pts[i] as number), (pts[i + 3] as number) - (pts[i + 1] as number));
  return l;
}

/**
 * Per-frame target resolver. `prepare` indexes the snapshot (reusing its Maps/arrays), `resolve` is allocation free.
 * Corridor ranks follow ascending patient id; idle grid ranks follow ascending staff id per anchor.
 */
export class TargetContext {
  private layout!: LayoutConfig;
  private render!: RenderConfig;
  private readonly slotPos = new Map<string, Vec2>();
  private readonly wpPos = new Map<string, Vec2>();
  private readonly patients = new Map<EntityId, PatientView>();
  private readonly corridorRank = new Map<EntityId, number>();
  private readonly staffRank = new Map<EntityId, number>();
  private readonly staffGroup = new Map<EntityId, number>();
  private readonly groupCount = new Map<string, number>();
  private corridor: number[] = [];
  private corridorLen = 0;
  private corridorCount = 0;
  private readonly tmp: Vec2 = { x: 0, y: 0 };
  private layoutRef: LayoutConfig | null = null;
  private renderRef: RenderConfig | null = null;
  private readonly sortedP: PatientView[] = [];
  private readonly sortedS: StaffView[] = [];

  prepare(snapshot: WorldSnapshot, layout: LayoutConfig, render: RenderConfig): void {
    this.layout = layout;
    this.render = render;
    if (this.layoutRef !== layout || this.renderRef !== render) {
      this.layoutRef = layout;
      this.renderRef = render;
      this.slotPos.clear();
      this.wpPos.clear();
      for (const s of layout.slots) this.slotPos.set(s.id, { x: s.x, y: s.y });
      for (const w of layout.waypoints) this.wpPos.set(w.id, { x: w.x, y: w.y });
      this.corridor.length = 0;
      for (const id of render.corridorWaypoints) {
        const p = this.wpPos.get(id);
        if (p) this.corridor.push(p.x, p.y);
      }
      this.corridorLen = polylineLength(this.corridor);
    }
    this.patients.clear();
    this.sortedP.length = 0;
    for (const p of snapshot.patients) {
      this.patients.set(p.id, p);
      if (p.slotId === null && p.phase === 'waiting' && p.stepIndex < 0) this.sortedP.push(p);
    }
    this.sortedP.sort(byId);
    this.corridorRank.clear();
    for (let i = 0; i < this.sortedP.length; i++) this.corridorRank.set((this.sortedP[i] as PatientView).id, i);
    this.corridorCount = this.sortedP.length;

    // staff grid ranks per anchor waypoint (idle/moving by post, resting/training by rest waypoint)
    this.sortedS.length = 0;
    for (const s of snapshot.staff) if (s.patientId === null || !this.patients.has(s.patientId)) this.sortedS.push(s);
    this.sortedS.sort(byId);
    this.groupCount.clear();
    this.staffRank.clear();
    for (const s of this.sortedS) {
      const key = this.anchorId(s);
      const n = this.groupCount.get(key) ?? 0;
      this.staffRank.set(s.id, n);
      this.groupCount.set(key, n + 1);
    }
    this.staffGroup.clear();
    for (const s of this.sortedS) this.staffGroup.set(s.id, this.groupCount.get(this.anchorId(s)) ?? 1);
  }

  private anchorId(s: StaffView): string {
    return s.state === 'resting' || s.state === 'training' ? this.render.restWaypoint : (this.render.postWaypoints[s.post] ?? this.render.restWaypoint);
  }

  /** Entrance position. */
  entrance(out: Vec2): Vec2 { out.x = this.layout.entrance.x; out.y = this.layout.entrance.y; return out; }

  /** Slot centre by id, or null. */
  slot(id: string): Vec2 | null { return this.slotPos.get(id) ?? null; }

  resolvePatient(p: PatientView, out: AgentTarget): AgentTarget {
    out.hold = false; out.hidden = false; out.leaving = false;
    if (p.phase === 'discharged' || p.phase === 'walkedOut') {
      out.leaving = true;
      this.entrance(this.tmp);
      out.x = this.tmp.x; out.y = this.tmp.y;
      return out;
    }
    if (p.phase === 'died') { out.leaving = true; out.hold = true; return out; }
    const s = p.slotId === null ? undefined : this.slotPos.get(p.slotId);
    if (s) { out.x = s.x; out.y = s.y; return out; }
    const rank = this.corridorRank.get(p.id);
    if (rank !== undefined) { this.queuePoint(rank, this.tmp); out.x = this.tmp.x; out.y = this.tmp.y; return out; }
    out.hold = true; // between steps: stay where it is until it gets a slot
    return out;
  }

  resolveStaff(s: StaffView, out: AgentTarget): AgentTarget {
    out.hold = false; out.hidden = false; out.leaving = false;
    if (s.state === 'offShift') { out.hidden = true; out.hold = true; return out; }
    if (s.state === 'busy' && s.patientId !== null) {
      const p = this.patients.get(s.patientId);
      const slot = p && p.slotId !== null ? this.slotPos.get(p.slotId) : undefined;
      if (p && slot) {
        let i = p.staffIds.indexOf(s.id);
        if (i < 0) i = 0;
        const o = BESIDE_OFFSETS[i % BESIDE_OFFSETS.length] as readonly [number, number];
        out.x = slot.x + o[0]; out.y = slot.y + o[1];
        return out;
      }
      if (p) { out.hold = true; return out; } // patient between slots: stay put
    }
    const a = this.wpPos.get(this.anchorId(s));
    if (!a) { out.hold = true; return out; }
    const rank = this.staffRank.get(s.id) ?? 0;
    const count = this.staffGroup.get(s.id) ?? 1;
    const cols = Math.min(STAFF_GRID_COLUMNS, count);
    const col = rank % STAFF_GRID_COLUMNS;
    const row = Math.floor(rank / STAFF_GRID_COLUMNS);
    out.x = a.x + (col - (cols - 1) / 2) * STAFF_GRID_SPACING_M;
    out.y = a.y + row * STAFF_GRID_SPACING_M;
    return out;
  }

  /** Corridor queue position for rank `i`: along the line, wrapping to a sideways row when the line is full. */
  queuePoint(rank: number, out: Vec2): Vec2 {
    if (this.corridor.length < 2) return this.entrance(out);
    const perRow = Math.max(1, Math.floor(this.corridorLen / QUEUE_SPACING_M) + 1);
    const row = Math.floor(rank / perRow);
    const idx = rank % perRow;
    return pointAlong(this.corridor, idx * QUEUE_SPACING_M, row * QUEUE_ROW_OFFSET_M, out);
  }

  get queued(): number { return this.corridorCount; }
}

function byId(a: { id: number }, b: { id: number }): number { return a.id - b.id; }

/**
 * Pure convenience form: world target of one patient or staff view in `snapshot`. Allocates (builds a context);
 * the renderer uses TargetContext directly. Corridor patients get queue slots by ascending id; staff `moving` after
 * setPost use the new post anchor, so the walk is the tween from the old position.
 */
export function agentTarget(view: PatientView | StaffView, snapshot: WorldSnapshot, layout: LayoutConfig, render: RenderConfig): AgentTarget {
  const ctx = new TargetContext();
  ctx.prepare(snapshot, layout, render);
  const out = newTarget();
  return 'conditionId' in view ? ctx.resolvePatient(view, out) : ctx.resolveStaff(view, out);
}
