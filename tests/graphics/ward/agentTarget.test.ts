import { describe, expect, it } from 'vitest';
import type { PatientView, StaffView, WorldSnapshot } from '../../../src/engine/contracts/snapshot';
import { MOCK_LAYOUT, MOCK_RENDER } from '../../../src/graphics/dev/mockSnapshot';
import {
  agentTarget, BESIDE_OFFSETS, newTarget, pointAlong, polylineLength, QUEUE_SPACING_M, stepToward, TargetContext,
} from '../../../src/graphics/ward/agentTarget';

const L = MOCK_LAYOUT;
const R = MOCK_RENDER; // corridor wp-c1 (4,11) -> wp-c2 (20,11); emergency (26,8); ward (12,12); staff room (34,16)

function pat(id: number, over: Partial<PatientView> = {}): PatientView {
  return {
    id, conditionId: 'infection', acuity: 2, phase: 'waiting', stability: 80, waitedMin: 0, stepIndex: -1, stepProgress: 0,
    slotId: null, staffIds: [], ...over,
  };
}
function stf(id: number, over: Partial<StaffView> = {}): StaffView {
  return {
    id, name: 's', role: 'nurse', post: 'ward', state: 'idle', fatigue: 0, patientId: null, temporary: false, shiftEndsInMin: null,
    skillLevel: 1, specialty: null, wagePerDay: 1, trainingEndsDay: null, ...over,
  };
}
function snap(patients: PatientView[], staff: StaffView[]): WorldSnapshot {
  return { tick: 1, speed: 1, patients, staff, slots: [] } as unknown as WorldSnapshot;
}

describe('patients', () => {
  it('stand at their slot', () => {
    const p = pat(1, { slotId: 'bed-1', phase: 'recovering', stepIndex: 1 });
    const t = agentTarget(p, snap([p], []), L, R);
    expect([t.x, t.y, t.hold]).toEqual([4, 14, false]);
  });
  it('unadmitted slotless patients queue along the corridor in ascending id order', () => {
    const ps = [pat(9), pat(3), pat(5)];
    const s = snap(ps, []);
    const a = agentTarget(ps[1]!, s, L, R); // id 3 -> rank 0
    const b = agentTarget(ps[2]!, s, L, R); // id 5 -> rank 1
    const c = agentTarget(ps[0]!, s, L, R); // id 9 -> rank 2
    expect([a.x, a.y]).toEqual([4, 11]);
    expect(b.x).toBeCloseTo(4 + QUEUE_SPACING_M);
    expect(c.x).toBeCloseTo(4 + 2 * QUEUE_SPACING_M);
    expect(c.y).toBe(11);
  });
  it('queue wraps to a second row when the corridor line is full', () => {
    const ctx = new TargetContext();
    ctx.prepare(snap([], []), L, R);
    const perRow = Math.floor(16 / QUEUE_SPACING_M) + 1;
    const out = { x: 0, y: 0 };
    ctx.queuePoint(perRow, out);
    expect(out.x).toBeCloseTo(4);
    expect(out.y).toBeGreaterThan(11);
  });
  it('a corridor patient that gets a seat targets the seat; the rest of the queue closes up', () => {
    const before = [pat(3), pat(5)];
    expect(agentTarget(before[1]!, snap(before, []), L, R).x).toBeCloseTo(4 + QUEUE_SPACING_M);
    const after = [pat(3, { slotId: 'seat-1' }), pat(5)];
    const s = snap(after, []);
    expect(agentTarget(after[0]!, s, L, R)).toMatchObject({ x: 2, y: 3, hold: false });
    expect(agentTarget(after[1]!, s, L, R).x).toBe(4);
  });
  it('admitted patients with no slot (between steps) hold position', () => {
    const p = pat(1, { stepIndex: 0 });
    expect(agentTarget(p, snap([p], []), L, R).hold).toBe(true);
    const q = pat(2, { phase: 'recovering', stepIndex: 1 });
    expect(agentTarget(q, snap([q], []), L, R).hold).toBe(true);
  });
  it('finished patients: discharged and walked out leave via the entrance, died holds; all fade', () => {
    for (const phase of ['discharged', 'walkedOut'] as const) {
      const t = agentTarget(pat(1, { phase }), snap([], []), L, R);
      expect([t.x, t.y, t.leaving, t.hold]).toEqual([1, 8, true, false]);
    }
    const d = agentTarget(pat(1, { phase: 'died' }), snap([], []), L, R);
    expect([d.leaving, d.hold]).toEqual([true, true]);
  });
});

describe('staff', () => {
  it('busy staff stand beside the patient slot, offset by staff index', () => {
    const p = pat(1, { slotId: 'bed-1', phase: 'treating', stepIndex: 0, staffIds: [11, 12] });
    const s1 = stf(11, { state: 'busy', patientId: 1 });
    const s2 = stf(12, { state: 'busy', patientId: 1 });
    const sn = snap([p], [s1, s2]);
    const a = agentTarget(s1, sn, L, R);
    const b = agentTarget(s2, sn, L, R);
    expect([a.x - 4, a.y - 14]).toEqual([...BESIDE_OFFSETS[0]!]);
    expect(b.x - 4).toBeCloseTo(BESIDE_OFFSETS[1]![0]);
    expect(b.y - 14).toBeCloseTo(BESIDE_OFFSETS[1]![1]);
  });
  it('idle staff stand at their post waypoint, spread on a grid by id rank (distinct spots)', () => {
    const ss = [stf(7), stf(2), stf(5)];
    const sn = snap([], ss);
    const spots = ss.map((s) => agentTarget(s, sn, L, R));
    const keys = new Set(spots.map((t) => `${t.x.toFixed(2)},${t.y.toFixed(2)}`));
    expect(keys.size).toBe(3);
    const cx = spots.reduce((a, t) => a + t.x, 0) / 3;
    expect(cx).toBeCloseTo(12); // centred on wp-ward
    expect(agentTarget(ss[1]!, sn, L, R).x).toBeLessThan(agentTarget(ss[2]!, sn, L, R).x); // id 2 left of id 5
  });
  it('a single idle member stands exactly on the anchor', () => {
    const t = agentTarget(stf(1, { post: 'emergency' }), snap([], [stf(1, { post: 'emergency' })]), L, R);
    expect([t.x, t.y]).toEqual([26, 8]);
  });
  it('a staff member moving after setPost targets the new post, so the walk is a tween from the old spot', () => {
    const idle = stf(1, { post: 'ward' });
    const moving = stf(1, { post: 'emergency', state: 'moving' });
    expect(agentTarget(idle, snap([], [idle]), L, R)).toMatchObject({ x: 12, y: 12 });
    const t = agentTarget(moving, snap([], [moving]), L, R);
    expect([t.x, t.y, t.hold]).toEqual([26, 8, false]);
  });
  it('resting and training staff go to the rest waypoint; off shift is hidden', () => {
    for (const state of ['resting', 'training'] as const) {
      const t = agentTarget(stf(1, { state }), snap([], [stf(1, { state })]), L, R);
      expect([t.x, t.y]).toEqual([34, 16]);
    }
    expect(agentTarget(stf(1, { state: 'offShift' }), snap([], []), L, R).hidden).toBe(true);
  });
  it('busy with a patient that is not in the snapshot falls back to the post anchor', () => {
    const s = stf(1, { state: 'busy', patientId: 99 });
    expect(agentTarget(s, snap([], [s]), L, R)).toMatchObject({ x: 12, y: 12 });
  });
});

describe('walking', () => {
  it('stepToward advances at most maxDist and lands exactly', () => {
    const cur = { x: 0, y: 0 };
    expect(stepToward(cur, 10, 0, 4)).toBe(true);
    expect(cur).toEqual({ x: 4, y: 0 });
    stepToward(cur, 10, 0, 4); stepToward(cur, 10, 0, 4);
    expect(stepToward(cur, 10, 0, 4)).toBe(false);
    expect(cur).toEqual({ x: 10, y: 0 });
  });
  it('speed scales with game speed (distance per real second = walkSpeedMps x speed)', () => {
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    stepToward(a, 100, 0, R.walkSpeedMps * 1 * 0.5);
    stepToward(b, 100, 0, R.walkSpeedMps * 4 * 0.5);
    expect(b.x).toBe(a.x * 4);
  });
  it('polyline helpers', () => {
    const pts = [0, 0, 10, 0, 10, 10];
    expect(polylineLength(pts)).toBe(20);
    const o = { x: 0, y: 0 };
    pointAlong(pts, 15, 0, o);
    expect(o).toEqual({ x: 10, y: 5 });
    pointAlong(pts, 99, 0, o);
    expect(o).toEqual({ x: 10, y: 10 });
  });
  it('resolve does not allocate a new target object', () => {
    const ctx = new TargetContext();
    const sn = snap([pat(1)], [stf(2)]);
    ctx.prepare(sn, L, R);
    const t = newTarget();
    expect(ctx.resolvePatient(sn.patients[0]!, t)).toBe(t);
    expect(ctx.resolveStaff(sn.staff[0]!, t)).toBe(t);
  });
});
