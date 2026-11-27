import { describe, expect, it } from 'vitest';
import type { WorldSnapshot } from '../../../src/engine/contracts';
import { createI18n } from '../../../src/ui/i18n';
import {
  admitTarget, availablePosts, buildActions, buildInspector, buildQueueRows, canReassign, canRest, cycleQueue,
  groupStaff, sortWaiting, stabilityLevel, fatigueLevel,
} from '../../../src/ui/panels/viewModel';

import { patient, staff } from './helpers';

const waiting = [
  patient(1, { acuity: 3, waitedMin: 50 }),
  patient(2, { acuity: 1, waitedMin: 5 }),
  patient(3, { acuity: 2, waitedMin: 90 }),
  patient(4, { acuity: 1, waitedMin: 30 }),
  patient(5, { phase: 'treating' }),
];

describe('queue view model', () => {
  it('sorts by policy and drops non-waiting patients', () => {
    expect(sortWaiting(waiting, 'fifo').map((p) => p.id)).toEqual([3, 1, 4, 2]);
    expect(sortWaiting(waiting, 'acuity').map((p) => p.id)).toEqual([4, 2, 3, 1]);
    expect(sortWaiting(waiting, 'manual').map((p) => p.id)).toEqual([1, 2, 3, 4]);
  });
  it('does not mutate the input', () => {
    const copy = [...waiting];
    sortWaiting(waiting, 'acuity');
    expect(waiting).toEqual(copy);
  });
  it('admit target is the selected waiting patient, else the head', () => {
    const q = sortWaiting(waiting, 'acuity');
    expect(admitTarget(q, { kind: 'patient', id: 3 })?.id).toBe(3);
    expect(admitTarget(q, { kind: 'patient', id: 5 })?.id).toBe(4);
    expect(admitTarget(q, { kind: 'staff', id: 3 })?.id).toBe(4);
    expect(admitTarget([], null)).toBeNull();
  });
  it('cycles with wrap, forwards and backwards', () => {
    const q = sortWaiting(waiting, 'acuity'); // 4,2,3,1
    expect(cycleQueue(q, null, false)).toBe(4);
    expect(cycleQueue(q, null, true)).toBe(1);
    expect(cycleQueue(q, { kind: 'patient', id: 1 }, false)).toBe(4);
    expect(cycleQueue(q, { kind: 'patient', id: 4 }, true)).toBe(1);
    expect(cycleQueue(q, { kind: 'patient', id: 2 }, false)).toBe(3);
    expect(cycleQueue([], null, false)).toBeNull();
  });
  it('builds localised rows', () => {
    const t = createI18n({ navigatorLanguage: 'fi' }).t;
    const rows = buildQueueRows({ patients: waiting, policy: 'fifo' }, { kind: 'patient', id: 1 }, t, 'fi');
    expect(rows[0]).toMatchObject({ id: 3, acuityLabel: 'Kiireellinen', condition: rows[0]!.condition });
    expect(rows.find((r) => r.id === 1)).toMatchObject({ selected: true, acuityLabel: 'Kiireetön', wait: '50 min' });
  });
  it('level thresholds', () => {
    expect([stabilityLevel(10), stabilityLevel(50), stabilityLevel(90)]).toEqual(['critical', 'warn', 'ok']);
    expect([fatigueLevel(90), fatigueLevel(65), fatigueLevel(10)]).toEqual(['critical', 'warn', 'ok']);
  });
});

describe('staff view model', () => {
  it('groups by post, ordered, with roles then names inside', () => {
    const g = groupStaff([
      staff(1, { post: 'ward', role: 'nurse', name: 'B' }),
      staff(2, { post: 'emergency', role: 'nurse', name: 'A' }),
      staff(3, { post: 'ward', role: 'doctor', name: 'Z' }),
      staff(4, { post: 'clinic' }),
    ]);
    expect(g.map((x) => x.post)).toEqual(['emergency', 'ward', 'clinic']);
    expect(g[1]!.members.map((m) => m.id)).toEqual([3, 1]);
  });
  it('copes with 40 staff', () => {
    const many = Array.from({ length: 40 }, (_, i) => staff(i + 1, { post: i % 2 ? 'ward' : 'emergency' }));
    const g = groupStaff(many);
    expect(g.reduce((n, x) => n + x.members.length, 0)).toBe(40);
  });
  it('posts: tier 1 pair plus zones in the snapshot', () => {
    expect(availablePosts({ staff: [], slots: [] })).toEqual(['emergency', 'ward']);
    const slots = [
      { id: 'a', kind: 'imaging', locked: false }, { id: 'b', kind: 'theatre', locked: true },
    ] as unknown as WorldSnapshot['slots'];
    expect(availablePosts({ staff: [staff(1, { post: 'clinic' })], slots })).toEqual(['emergency', 'ward', 'diagnostics', 'clinic']);
  });
  it('rest and reassign rules', () => {
    expect(canRest({ state: 'idle' })).toBe(true);
    expect(canRest({ state: 'busy' })).toBe(false); // sim only accepts idle staff
    expect(canRest({ state: 'resting' })).toBe(false);
    expect(canRest({ state: 'offShift' })).toBe(false);
    expect(canReassign({ state: 'training' })).toBe(false);
    expect(canReassign({ state: 'idle' })).toBe(true);
    expect(canReassign({ state: 'busy' })).toBe(false);
  });
});

describe('actions', () => {
  const costs = { supplyBatch: 100, supplyBatchSize: 10, callIn: { doctor: 400, nurse: 250 } };
  it('disables unaffordable actions and shows the cost', () => {
    const a = buildActions({ funds: 300, status: 'running' }, costs, 'en');
    expect(a.map((x) => [x.id, x.enabled])).toEqual([['orderSupplies', true], ['callInDoctor', false], ['callInNurse', true]]);
    expect(a[1]).toMatchObject({ costText: '€400', disabledReason: 'panels.reason.funds' });
  });
  it('exactly affordable is enabled; negative funds disable all', () => {
    expect(buildActions({ funds: 100, status: 'running' }, costs, 'fi')[0]).toMatchObject({ enabled: true, costText: '100 €' });
    expect(buildActions({ funds: -5, status: 'running' }, costs, 'en').every((x) => !x.enabled)).toBe(true);
  });
  it('disables everything when not running, and missing costs', () => {
    expect(buildActions({ funds: 9999, status: 'collapsed' }, costs, 'en').every((x) => x.disabledReason === 'panels.reason.state')).toBe(true);
    expect(buildActions({ funds: 9999, status: 'running' }, { ...costs, callIn: {} }, 'en')[1]).toMatchObject({ enabled: false, disabledReason: 'panels.reason.unavailable' });
  });
});

describe('inspector', () => {
  const t = createI18n({ navigatorLanguage: 'en' }).t;
  const snap = {
    patients: [patient(7, { stepIndex: 1, stepProgress: 0.5, slotId: 'bay-1', staffIds: [2] })],
    staff: [staff(2, { temporary: true, shiftEndsInMin: 120 })],
    slots: [{ id: 'bed-1', kind: 'bed', roomId: 'ward', occupantId: null, covered: true, locked: false }],
  } as unknown as WorldSnapshot;
  it('describes patient, staff and slot; handles none and missing', () => {
    expect(buildInspector(snap, null, t, 'en').kind).toBe('none');
    const p = buildInspector(snap, { kind: 'patient', id: 7 }, t, 'en');
    expect(p.rows.find((r) => r[0] === 'Staff')?.[1]).toBe('Name2');
    expect(p.rows.find((r) => r[0] === 'Treatment step')?.[1]).toBe('Step 2, 50%');
    const s = buildInspector(snap, { kind: 'staff', id: 2 }, t, 'en');
    expect(s.title).toBe('Name2');
    expect(s.rows.find((r) => r[0] === 'Shift ends in')?.[1]).toBe('2 h');
    const sl = buildInspector(snap, { kind: 'slot', id: 'bed-1' }, t, 'en');
    expect(sl.rows.find((r) => r[0] === 'Type')?.[1]).toBe('Ward bed');
    expect(buildInspector(snap, { kind: 'patient', id: 99 }, t, 'en').kind).toBe('missing');
  });
});
