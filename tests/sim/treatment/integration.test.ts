import { describe, expect, it } from 'vitest';
import type { DayStats, SimEvent } from '../../../src/engine/contracts';
import { createSimulation, restoreSimulation } from '../../../src/gameplay/sim/core';
import type { Simulation } from '../../../src/gameplay/sim/core/Simulation';
import type { SimModule } from '../../../src/gameplay/sim/core/module';
import type { SimState } from '../../../src/gameplay/sim/core/state';
import { simModule as arrivals } from '../../../src/gameplay/sim/arrivals/module';
import { simModule as patients } from '../../../src/gameplay/sim/patients/module';
import { simModule as staffing } from '../../../src/gameplay/sim/staffing/module';
import { simModule as treatment } from '../../../src/gameplay/sim/treatment/module';
import { makeConfig } from '../core/fixtures';

const MODULES: readonly SimModule[] = [arrivals, patients, staffing, treatment];
const DAYS = 5;
const SEED = 20240611;

interface Run { sim: Simulation; state: SimState; days: DayStats[]; counts: Record<string, number>; maxFatigue: number }

function stateOf(sim: Simulation): SimState { return (sim as unknown as { state: SimState }).state; }

/** Runs the real arrivals, patients, staffing and treatment modules. Supplies are topped up each tick-of-day wrap (economy is T-015). */
function drive(sim: Simulation, run: Run, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    sim.step();
    const st = run.state;
    if (st.tickOfDay === 0) st.supplies = Math.max(st.supplies, 200);
    for (const s of st.staff) run.maxFatigue = Math.max(run.maxFatigue, s.fatigue);
  }
}

function start(sim: Simulation): Run {
  const run: Run = { sim, state: stateOf(sim), days: [], counts: {}, maxFatigue: 0 };
  sim.events.on((e: SimEvent) => {
    run.counts[e.type] = (run.counts[e.type] ?? 0) + 1;
    if (e.type === 'dayEnded') run.days.push({ ...e.stats });
  });
  sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
  return run;
}

describe('treatment integration (arrivals + patients + staffing + treatment)', () => {
  const cfg = makeConfig();
  const tpd = Math.round(1440 / cfg.sim.minutesPerTick);

  function full(withRestore: boolean): { run: Run; json: string } {
    let sim = createSimulation(cfg, SEED, undefined, MODULES);
    let run = start(sim);
    const total = tpd * DAYS;
    if (withRestore) {
      drive(sim, run, Math.floor(total * 0.45));
      const saved = sim.serialize();
      const days = run.days.slice(); const counts = { ...run.counts }; const maxF = run.maxFatigue;
      sim = restoreSimulation(cfg, saved, MODULES);
      run = start(sim);
      run.days = days; run.counts = counts; run.maxFatigue = maxF;
      sim.dispatch({ type: 'setPolicy', policy: 'acuity' }); // same command as at start, idempotent
      drive(sim, run, total - Math.floor(total * 0.45));
    } else {
      drive(sim, run, total);
    }
    return { run, json: run.sim.serialize() };
  }

  it('patients arrive, are admitted, treated and discharged; income is credited and staff tire', () => {
    const { run } = full(false);
    expect(run.days.length).toBe(DAYS);
    const c = run.counts;
    expect(c['patientArrived']).toBeGreaterThan(30);
    expect(c['patientAdmitted']).toBeGreaterThan(20);
    expect(c['stepStarted']).toBeGreaterThan(20);
    expect(c['stepCompleted']).toBeGreaterThan(20);
    expect(c['patientDischarged']).toBeGreaterThan(15);
    const treated = run.days.reduce((a, d) => a + d.treated, 0);
    const income = run.days.reduce((a, d) => a + d.income, 0);
    expect(treated).toBe(c['patientDischarged']! - (run.state.dayStats.treated));
    expect(income).toBeGreaterThan(treated * 25); // lowest condition income is 28 (retune T-018)
    expect(run.maxFatigue).toBeGreaterThan(1);
    // invariants: no slot or staff leaks, every active patient's links are consistent
    const st = run.state;
    for (const s of st.slots) {
      if (s.occupantId === null) continue;
      const p = st.patients.find((x) => x.id === s.occupantId);
      expect(p, `slot ${s.id} occupant`).toBeDefined();
      expect(p!.slotId).toBe(s.id);
    }
    for (const s of st.staff) {
      if (s.state === 'busy' && s.patientId !== null) {
        const p = st.patients.find((x) => x.id === s.patientId);
        expect(p?.staffIds).toContain(s.id);
      }
    }
    // eslint-disable-next-line no-console
    console.log('per-day [arrived seen treated died walkedOut income avgWait]:\n' +
      run.days.map((d, i) => `day ${i + 1}: ${d.arrived} ${d.seen} ${d.treated} ${d.died} ${d.walkedOut} ${d.income} ${d.avgWaitMin.toFixed(1)}`).join('\n') +
      `\nmax fatigue ${run.maxFatigue.toFixed(1)} funds ${st.funds} reputation ${st.reputation.toFixed(2)}`);
  });

  it('is deterministic (identical serialize) and a mid-run restore matches the uninterrupted run', () => {
    const a = full(false);
    const b = full(false);
    expect(b.json).toBe(a.json);
    const r = full(true);
    expect(r.json).toBe(a.json);
    expect(r.run.days).toEqual(a.run.days);
  });
});
