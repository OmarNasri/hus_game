import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../../src/engine/contracts';
import { createSimulation, restoreSimulation } from '../../../src/gameplay/sim/core';
import { setModifierSource } from '../../../src/gameplay/sim/core/modifiers';
import { discoverModules } from '../../../src/gameplay/sim/core/pipeline';
import type { SimState } from '../../../src/gameplay/sim/core/state';
import { simModule } from '../../../src/gameplay/sim/staffing/module';
import { coveredBeds, fatigueSpeed, findIdle } from '../../../src/gameplay/sim/staffing/rules';
import { exhaustedCount } from '../../../src/gameplay/sim/staffing/module';
import { makeConfig } from '../core/fixtures';

function setup() {
  const cfg = makeConfig();
  const sim = createSimulation(cfg, 5, undefined, [simModule]);
  const state = (sim as unknown as { state: SimState }).state;
  const events: SimEvent[] = [];
  sim.events.on((e: SimEvent) => events.push(e));
  const steps = (min: number) => { for (let i = 0; i < Math.round(min / cfg.sim.minutesPerTick); i++) sim.step(); };
  return { cfg, sim, state, events, steps };
}

describe('staffing module', () => {
  it('is auto-discovered at order 60', () => {
    const m = discoverModules().find((x) => x.id === 'staffing');
    expect(m?.order).toBe(60);
  });

  it('creates the start staff', () => {
    const { state } = setup();
    expect(state.staff.map((s) => `${s.role}:${s.post}`)).toEqual(
      ['doctor:emergency', 'doctor:emergency', 'nurse:emergency', 'nurse:emergency', 'nurse:ward']);
    expect(state.staff.every((s) => s.state === 'idle' && !s.temporary)).toBe(true);
  });

  it('setPost: moving for reassignMin, then idle at new post; validated', () => {
    const { cfg, sim, state, steps } = setup();
    const doc = state.staff[0]!;
    expect(sim.dispatch({ type: 'setPost', staffId: 999, post: 'ward' })).toEqual({ ok: false, reason: 'unknownEntity' });
    expect(sim.dispatch({ type: 'setPost', staffId: doc.id, post: 'emergency' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setPost', staffId: doc.id, post: 'theatre' })).toEqual({ ok: false, reason: 'notAllowed' });
    expect(sim.dispatch({ type: 'setPost', staffId: doc.id, post: 'ward' }).ok).toBe(true);
    steps(cfg.sim.minutesPerTick);
    expect(doc.state).toBe('moving');
    expect(doc.post).toBe('emergency');
    expect(sim.dispatch({ type: 'restStaff', staffId: doc.id }).ok).toBe(false);
    steps(cfg.sim.reassignMin - 2);
    expect(doc.state).toBe('moving');
    steps(3);
    expect(doc.state).toBe('idle');
    expect(doc.post).toBe('ward');
  });

  it('fatigue rises while busy (scaled by fatigueRateMult), falls idle and resting', () => {
    const { cfg, sim, state, steps } = setup();
    const [a, b] = state.staff;
    a!.state = 'busy'; a!.patientId = 1;
    b!.fatigue = 50;
    steps(100);
    expect(a!.fatigue).toBeCloseTo(99.9 * cfg.staff.fatiguePerMinBusy, 5);
    expect(b!.fatigue).toBeCloseTo(50 - 99.9 * cfg.staff.fatigueRecoverPerMin, 5);
    setModifierSource(state, 't', { fatigueRateMult: 0.5 });
    const before = a!.fatigue;
    steps(10);
    expect(a!.fatigue - before).toBeCloseTo(9.9 * cfg.staff.fatiguePerMinBusy * 0.5, 5);
    // voluntary rest until 0
    a!.state = 'idle'; a!.patientId = null;
    expect(sim.dispatch({ type: 'restStaff', staffId: a!.id }).ok).toBe(true);
    steps(cfg.sim.minutesPerTick);
    expect(a!.state).toBe('resting');
    steps(400); // recovery 0.1/min (T-018) needs up to ~350 min from 35
    expect(a!.fatigue).toBe(0);
    expect(a!.state).toBe('idle');
  });

  it('slows above fatigueSlowAt', () => {
    const { cfg } = setup();
    expect(fatigueSpeed({ fatigue: 70 }, cfg)).toBe(1);
    expect(fatigueSpeed({ fatigue: 70.5 }, cfg)).toBe(cfg.staff.fatigueSpeedMult);
  });

  it('forced rest at 100 for forcedRestMin, counted as exhausted', () => {
    const { cfg, state, steps } = setup();
    const s = state.staff[0]!;
    s.state = 'busy'; s.patientId = 3; s.fatigue = 99.99;
    steps(cfg.sim.minutesPerTick * 2);
    expect(s.state).toBe('resting');
    expect(s.patientId).toBeNull();
    expect(exhaustedCount(state)).toBe(1);
    steps(cfg.staff.forcedRestMin - 3);
    expect(s.state).toBe('resting');
    steps(6);
    expect(s.state).toBe('idle');
    expect(exhaustedCount(state)).toBe(0);
    expect(s.fatigue).toBeGreaterThan(70);
  });

  it('callInStaff charges with callInCostMult, spawns after delay, leaves after duration', () => {
    const { cfg, sim, state, events, steps } = setup();
    state.funds = 100;
    expect(sim.dispatch({ type: 'callInStaff', role: 'doctor' })).toEqual({ ok: false, reason: 'insufficientFunds' });
    state.funds = 1000;
    setModifierSource(state, 't', { callInCostMult: 0.5 });
    expect(sim.dispatch({ type: 'callInStaff', role: 'doctor' }).ok).toBe(true);
    steps(cfg.sim.minutesPerTick);
    expect(state.funds).toBe(1000 - cfg.staff.callInCostByRole.doctor * 0.5);
    expect(state.staff).toHaveLength(5);
    steps(cfg.staff.callInDelayMin - 3);
    expect(state.staff).toHaveLength(5);
    steps(6);
    expect(state.staff).toHaveLength(6);
    const t = state.staff[5]!;
    expect(t.temporary).toBe(true);
    expect(events.some((e) => e.type === 'staffCalledIn' && e.staffId === t.id)).toBe(true);
    // busy at end of shift: finishes first
    steps(cfg.staff.callInDurationMin - 10);
    t.state = 'busy'; t.patientId = 7;
    steps(30);
    expect(state.staff).toContain(t);
    expect(t.shiftEndsInMin).toBe(0);
    t.state = 'idle'; t.patientId = null;
    steps(1);
    expect(state.staff).not.toContain(t);
    expect(events.some((e) => e.type === 'staffLeft' && e.staffId === t.id)).toBe(true);
  });

  it('findIdle filters by role, zone, specialty, state and orders by id', () => {
    const { state } = setup();
    expect(findIdle(state, 'nurse', 'emergency').map((s) => s.id)).toEqual([3, 4]);
    expect(findIdle(state, 'nurse', 'ward')).toHaveLength(1);
    state.staff[2]!.state = 'busy';
    expect(findIdle(state, 'nurse', 'emergency').map((s) => s.id)).toEqual([4]);
    expect(findIdle(state, 'nurse', 'emergency', 'cardio')).toHaveLength(0);
    state.staff[3]!.specialty = 'cardio';
    expect(findIdle(state, 'nurse', 'emergency', 'cardio').map((s) => s.id)).toEqual([4]);
    expect(findIdle(state, 'doctor', 'ward')).toHaveLength(0);
  });

  it('coverage: 2 nurses and 7 beds cover 6; resting/moving cover none; bonus adds', () => {
    const { cfg, sim, state } = setup();
    state.staff[2]!.post = 'ward'; // second ward nurse
    state.slots = state.slots.filter((s) => s.kind !== 'bed');
    for (let n = 0; n < 7; n++) {
      state.slots.push({ id: `bed-t${n}`, kind: 'bed', roomId: 'ward', x: n, y: 0, occupantId: 100 + n, covered: false, locked: false });
    }
    const beds = state.slots.filter((s) => s.kind === 'bed' && s.occupantId !== null);
    expect(beds).toHaveLength(7);
    expect(coveredBeds(state, cfg).size).toBe(6);
    state.staff[4]!.state = 'busy'; // busy still covers
    expect(coveredBeds(state, cfg).size).toBe(6);
    state.staff[4]!.state = 'resting';
    expect(coveredBeds(state, cfg).size).toBe(3);
    state.staff[2]!.state = 'moving';
    expect(coveredBeds(state, cfg).size).toBe(0);
    state.staff[2]!.state = 'idle'; state.staff[4]!.state = 'idle';
    setModifierSource(state, 't', { wardCoverageBonus: 1 });
    expect(coveredBeds(state, cfg).size).toBe(7);
    // deterministic: first beds in slot order are covered; snapshot reflects it, and snapshot is a copy
    sim.step();
    const snap = sim.getSnapshot();
    expect(snap.slots.filter((s) => s.covered)).toHaveLength(7);
    (snap.slots[0] as { covered: boolean }).covered = false;
    expect(state.slots.filter((s) => s.covered)).toHaveLength(7);
  });

  it('is deterministic and restores mid-call-in', () => {
    const cfg = makeConfig();
    const run = (sim: ReturnType<typeof createSimulation>, from: number, to: number) => {
      for (let t = from; t < to; t++) {
        if (t === 10) sim.dispatch({ type: 'callInStaff', role: 'nurse' });
        if (t === 20) sim.dispatch({ type: 'setPost', staffId: 1, post: 'ward' });
        sim.step();
      }
    };
    const a = createSimulation(cfg, 9, undefined, [simModule]);
    run(a, 0, 400);
    const b = createSimulation(cfg, 9, undefined, [simModule]);
    run(b, 0, 40);
    const c = restoreSimulation(cfg, b.serialize(), [simModule]);
    run(c, 40, 400);
    expect(c.serialize()).toBe(a.serialize());
  });
});
