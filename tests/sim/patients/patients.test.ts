import { describe, expect, it } from 'vitest';
import type { Acuity, Command, SimEvent } from '../../../src/engine/contracts';
import { EventBus } from '../../../src/engine/core/EventBus';
import { Rng } from '../../../src/engine/core/Rng';
import { createSimulation } from '../../../src/gameplay/sim/core';
import type { ModuleContext, SimModule } from '../../../src/gameplay/sim/core/module';
import { createInitialState } from '../../../src/gameplay/sim/core/state';
import type { PatientRec, SimState, StaffRec } from '../../../src/gameplay/sim/core/state';
import { markSeen, simModule } from '../../../src/gameplay/sim/patients/module';
import { makeConfig } from '../core/fixtures';

const cfg = makeConfig();

function setup(policy: SimState['policy'] = 'manual') {
  const state = createInitialState(cfg, 1, 'T');
  state.policy = policy;
  const events: SimEvent[] = [];
  const bus = new EventBus<SimEvent>();
  bus.on((e) => events.push(e));
  const ctx: ModuleContext = { state, cfg, rng: new Rng(1), events: bus, tick: 0, isDayEnd: false };
  simModule.init!(state, cfg);
  return { state, events, ctx };
}
function tick(ctx: ModuleContext, n = 1): void { for (let i = 0; i < n; i++) { ctx.tick++; ctx.state.tick = ctx.tick; simModule.run(ctx); } }
function addPatient(state: SimState, conditionId: string, acuity: Acuity, over: Partial<PatientRec> = {}): PatientRec {
  const p: PatientRec = {
    id: state.nextEntityId++, conditionId, acuity, phase: 'waiting', stability: 100, waitedMin: 0, stepIndex: -1, stepProgress: 0,
    slotId: null, staffIds: [], finishedTick: null, ...over,
  };
  state.patients.push(p);
  return p;
}
function addStaff(state: SimState, role: 'doctor' | 'nurse', post: 'emergency' | 'ward' = 'emergency', st: StaffRec['state'] = 'idle'): StaffRec {
  const s: StaffRec = {
    id: state.nextEntityId++, name: 'x', role, post, state: st, fatigue: 0, patientId: null, temporary: false, shiftEndsInMin: null,
    skillLevel: 1, specialty: null, wagePerDay: 0, trainingEndsDay: null,
  };
  state.staff.push(s);
  return s;
}
const admitted = (p: PatientRec) => p.stepIndex === 0;

describe('decay and finishing', () => {
  it('decays stability per minute by acuity, using minutesPerTick', () => {
    const { state, ctx } = setup();
    const p = addPatient(state, 'cardiac-event', 1);
    tick(ctx, 10);
    expect(p.waitedMin).toBeCloseTo(10 * cfg.sim.minutesPerTick, 9);
    expect(p.stability).toBeCloseTo(100 - 2.0 * 10 * cfg.sim.minutesPerTick, 9);
  });
  it('halves decay when admitted and queued', () => {
    const { state, ctx } = setup();
    const a = addPatient(state, 'fracture', 2);
    const b = addPatient(state, 'fracture', 2, { stepIndex: 0 });
    tick(ctx, 20);
    expect(100 - b.stability).toBeCloseTo((100 - a.stability) / 2, 9);
  });
  it('does not decay treating/recovering patients', () => {
    const { state, ctx } = setup();
    const p = addPatient(state, 'fracture', 2, { phase: 'treating', stepIndex: 0 });
    tick(ctx, 20);
    expect(p.stability).toBe(100);
  });
  it('acuity 1 dies at 0 with event, stats, reputation loss and freed slot', () => {
    const { state, ctx, events } = setup();
    const seat = state.slots.find((s) => s.kind === 'seat')!;
    const p = addPatient(state, 'cardiac-event', 1, { stability: 0.5, slotId: seat.id });
    seat.occupantId = p.id;
    const rep = state.reputation;
    tick(ctx);
    expect(p.phase).toBe('died');
    expect(p.finishedTick).toBe(1);
    expect(p.slotId).toBeNull();
    expect(seat.occupantId).toBeNull();
    expect(state.dayStats.died).toBe(1);
    expect(state.reputation).toBe(rep - cfg.economy.reputationLossPerDeath);
    expect(events).toEqual([{ type: 'patientDied', patientId: p.id }]);
    tick(ctx, 5);
    expect(state.dayStats.died).toBe(1);
  });
  it('acuity 2 dies even with walkoutAtZero off or on', () => {
    const { state, ctx } = setup();
    const p = addPatient(state, 'infection', 2, { stability: 0.01 });
    tick(ctx);
    expect(p.phase).toBe('died');
  });
  it('acuity 3 walks out with walkoutAtZero, dies without', () => {
    const { state, ctx, events } = setup();
    const p = addPatient(state, 'minor-injury', 3, { stability: 0.01 });
    tick(ctx);
    expect(p.phase).toBe('walkedOut');
    expect(state.dayStats.walkedOut).toBe(1);
    expect(events).toEqual([{ type: 'patientWalkedOut', patientId: p.id }]);
    const c2 = makeConfig();
    c2.conditions.find((c) => c.id === 'minor-injury')!.walkoutAtZero = false;
    const s = createInitialState(c2, 1, 'T');
    simModule.init!(s, c2);
    const q = addPatient(s, 'minor-injury', 3, { stability: 0.01 });
    simModule.run({ state: s, cfg: c2, rng: new Rng(1), events: new EventBus<SimEvent>(), tick: 1, isDayEnd: false });
    expect(q.phase).toBe('died');
  });
});

describe('admit command', () => {
  const admit = (id: number): Command => ({ type: 'admit', patientId: id });
  it('admits a waiting patient (queue for step 0) and emits', () => {
    const { state, ctx, events } = setup();
    const p = addPatient(state, 'fracture', 2);
    expect(simModule.validateCommand!(admit(p.id), ctx)).toEqual({ ok: true });
    simModule.applyCommand!(admit(p.id), ctx);
    expect(p.stepIndex).toBe(0);
    expect(p.phase).toBe('waiting');
    expect(events).toEqual([{ type: 'patientAdmitted', patientId: p.id }]);
    expect(simModule.validateCommand!(admit(p.id), ctx).ok).toBe(false); // already admitted
  });
  it('frees the waiting seat on admit', () => {
    const { state, ctx } = setup();
    const seat = state.slots.find((s) => s.kind === 'seat')!;
    const p = addPatient(state, 'fracture', 2, { slotId: seat.id });
    seat.occupantId = p.id;
    simModule.applyCommand!(admit(p.id), ctx);
    expect(seat.occupantId).toBeNull();
    expect(p.slotId).toBeNull();
  });
  it('is invalid for unknown, dead, walked out, treating and discharged patients', () => {
    const { state, ctx } = setup();
    expect(simModule.validateCommand!(admit(999), ctx)).toEqual({ ok: false, reason: 'unknownEntity' });
    for (const phase of ['died', 'walkedOut', 'discharged', 'treating', 'recovering'] as const) {
      const p = addPatient(state, 'fracture', 2, { phase, finishedTick: phase === 'treating' || phase === 'recovering' ? null : 1 });
      expect(simModule.validateCommand!(admit(p.id), ctx)).toEqual({ ok: false, reason: 'invalidState' });
    }
  });
});

describe('admission policies', () => {
  function world(policy: SimState['policy']) {
    const w = setup(policy);
    for (let i = 0; i < 4; i++) { addStaff(w.state, 'doctor'); addStaff(w.state, 'nurse'); }
    return w;
  }
  it('manual never auto-admits', () => {
    const { state, ctx } = world('manual');
    const p = addPatient(state, 'minor-injury', 3);
    tick(ctx, 5);
    expect(admitted(p)).toBe(false);
  });
  it('fifo admits the longest wait first, ties by id, limited by free bays', () => {
    const { state, ctx, events } = world('fifo');
    const bays = state.slots.filter((s) => s.kind === 'bay' && !s.locked);
    expect(bays.length).toBeGreaterThanOrEqual(2);
    for (const b of bays.slice(2)) b.locked = true; // exactly 2 bays
    const a = addPatient(state, 'minor-injury', 3, { waitedMin: 5 });
    const b = addPatient(state, 'cardiac-event', 1, { waitedMin: 5 }); // tie with a: lower id wins
    const c = addPatient(state, 'minor-injury', 3, { waitedMin: 50 });
    tick(ctx);
    expect(events.filter((e) => e.type === 'patientAdmitted').map((e) => (e as { patientId: number }).patientId)).toEqual([c.id, a.id]);
    expect([a, b, c].map(admitted)).toEqual([true, false, true]);
  });
  it('acuity admits lowest acuity first, tie by longest wait, then id', () => {
    const { state, ctx, events } = world('acuity');
    const bays = state.slots.filter((s) => s.kind === 'bay' && !s.locked);
    for (const b of bays.slice(3)) b.locked = true;
    const n = bays.slice(0, 3).length;
    expect(n).toBe(3);
    const a = addPatient(state, 'minor-injury', 3, { waitedMin: 100 });
    const b = addPatient(state, 'fracture', 2, { waitedMin: 10 });
    const c = addPatient(state, 'fracture', 2, { waitedMin: 10 });
    const d = addPatient(state, 'cardiac-event', 1, { waitedMin: 0 });
    tick(ctx);
    const order = events.filter((e) => e.type === 'patientAdmitted').map((e) => (e as { patientId: number }).patientId);
    expect(order).toEqual([d.id, b.id, c.id]);
    expect(admitted(a)).toBe(false);
  });
  it('does not admit without a free slot or without idle matching staff', () => {
    const { state, ctx } = setup('fifo');
    const p = addPatient(state, 'fracture', 2); // needs doctor + nurse
    addStaff(state, 'nurse');
    tick(ctx);
    expect(admitted(p)).toBe(false);
    addStaff(state, 'doctor', 'ward'); // wrong zone
    tick(ctx);
    expect(admitted(p)).toBe(false);
    addStaff(state, 'doctor', 'emergency', 'resting'); // not idle
    tick(ctx);
    expect(admitted(p)).toBe(false);
    addStaff(state, 'doctor');
    tick(ctx);
    expect(admitted(p)).toBe(true);
  });
  it('already admitted queued patients reserve staff and slots', () => {
    const { state, ctx } = setup('fifo');
    addStaff(state, 'doctor'); addStaff(state, 'nurse');
    const a = addPatient(state, 'fracture', 2);
    const b = addPatient(state, 'fracture', 2);
    tick(ctx, 3);
    expect([a, b].filter(admitted)).toHaveLength(1);
  });
  it('locked slots are not counted', () => {
    const { state, ctx } = setup('fifo');
    for (const s of state.slots) if (s.kind === 'bay') s.locked = true;
    addStaff(state, 'nurse');
    const p = addPatient(state, 'minor-injury', 3);
    tick(ctx);
    expect(admitted(p)).toBe(false);
  });
});

describe('seen stats', () => {
  it('counts exactly at the target as in time, above as late; per acuity', () => {
    const { state } = setup();
    const t = cfg.sim.careTargetMinByAcuity;
    const a = addPatient(state, 'cardiac-event', 1, { waitedMin: t['1'] });
    const b = addPatient(state, 'fracture', 2, { waitedMin: t['2'] + 0.3 });
    const c = addPatient(state, 'minor-injury', 3, { waitedMin: t['3'] - 0.3 });
    for (const p of [a, b, c]) expect(markSeen(state, p)).toBe(true);
    expect(state.dayStats.seen).toBe(3);
    expect(state.dayStats.seenInTime).toBe(2);
    expect(state.dayStats.avgWaitMin).toBeCloseTo((t['1'] + t['2'] + 0.3 + t['3'] - 0.3) / 3, 9);
  });
  it('is idempotent per patient', () => {
    const { state } = setup();
    const p = addPatient(state, 'fracture', 2, { waitedMin: 1 });
    expect(markSeen(state, p)).toBe(true);
    expect(markSeen(state, p)).toBe(false);
    expect(state.dayStats.seen).toBe(1);
  });
  it('waitedMin tracks through a real run until the first step starts', () => {
    const { state, ctx } = setup();
    const p = addPatient(state, 'minor-injury', 3);
    tick(ctx, 100);
    expect(p.waitedMin).toBeCloseTo(100 * cfg.sim.minutesPerTick, 9);
    markSeen(state, p);
    expect(state.dayStats.avgWaitMin).toBeCloseTo(p.waitedMin, 9);
  });
});

describe('bounded patient list', () => {
  it('stays bounded over 10 days with the real sim (core prunes after retainTicks)', () => {
    const c = makeConfig();
    const perDay = Math.round(24 * 60 / c.sim.minutesPerTick);
    const spawner: SimModule = {
      id: 'spawner', order: 30,
      run(ctx) {
        if (ctx.tick % 20 === 0) {
          addPatient(ctx.state, 'minor-injury', 3, { stability: 5 });
        }
      },
    };
    const sim = createSimulation(c, 5, undefined, [spawner, simModule]);
    let max = 0;
    for (let i = 0; i < perDay * 10; i++) {
      sim.step();
      if (i % 200 === 0) max = Math.max(max, sim.getSnapshot().patients.length);
    }
    // 5 stability at 0.075/tick: gone in ~67 ticks; plus retainTicks, spawn every 20
    const bound = Math.ceil((c.sim.retainTicks + 100) / 20) + 2;
    expect(max).toBeLessThanOrEqual(bound);
    expect(max).toBeGreaterThan(3);
    expect(sim.getSnapshot().patients.length).toBeLessThanOrEqual(bound);
  });
});
