import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../../src/engine/contracts';
import { createSimulation, restoreSimulation } from '../../../src/gameplay/sim/core';
import type { Simulation } from '../../../src/gameplay/sim/core/Simulation';
import type { SimModule } from '../../../src/gameplay/sim/core/module';
import type { PatientRec, SimState } from '../../../src/gameplay/sim/core/state';
import { createInitialState } from '../../../src/gameplay/sim/core/state';
import { setModifierSource } from '../../../src/gameplay/sim/core/modifiers';
import { simModule as arrivals } from '../../../src/gameplay/sim/arrivals/module';
import { simModule as patients } from '../../../src/gameplay/sim/patients/module';
import { simModule as staffing } from '../../../src/gameplay/sim/staffing/module';
import { simModule as treatment } from '../../../src/gameplay/sim/treatment/module';
import { simModule as strain, ensureExt, acuity1Overdue } from '../../../src/gameplay/sim/strain/module';
import { computeAlerts, nextCountdown, nextStrain, riseRatePerMin, strainLevel } from '../../../src/gameplay/sim/strain/rules';
import type { StrainInputs } from '../../../src/gameplay/sim/strain/rules';
import { buildSnapshot } from '../../../src/gameplay/sim/core/snapshot';
import { makeConfig } from '../core/fixtures';

const cfg = makeConfig();
const sc = cfg.strain;
const base: StrainInputs = { waiting: 0, seats: 6, acuity1Overdue: 0, exhausted: 0, suppliesBlocked: false, newDeaths: 0, rateMult: 1 };

describe('strain rules (pure)', () => {
  it('each input contributes its configured rate', () => {
    expect(riseRatePerMin(base, sc)).toBe(0);
    expect(riseRatePerMin({ ...base, waiting: 9 }, sc)).toBeCloseTo(3 * sc.perWaitingOverCapacity);
    expect(riseRatePerMin({ ...base, acuity1Overdue: 2 }, sc)).toBeCloseTo(2 * sc.perAcuity1Waiting);
    expect(riseRatePerMin({ ...base, exhausted: 3 }, sc)).toBeCloseTo(3 * sc.perFatiguedStaff);
    expect(riseRatePerMin({ ...base, suppliesBlocked: true }, sc)).toBeCloseTo(sc.perSuppliesEmpty);
    expect(riseRatePerMin({ ...base, waiting: 9, rateMult: 0.5 }, sc)).toBeCloseTo(1.5 * sc.perWaitingOverCapacity);
  });
  it('recovers when waiting <= half the seats, clamps to 0..100, death spike', () => {
    expect(nextStrain(10, { ...base, waiting: 3 }, sc, 1)).toBeCloseTo(10 - sc.recoveryPerMin);
    expect(nextStrain(10, { ...base, waiting: 4 }, sc, 1)).toBeCloseTo(10);
    expect(nextStrain(sc.recoveryPerMin / 2, base, sc, 1)).toBe(0);
    expect(nextStrain(99, { ...base, newDeaths: 1, waiting: 4 }, sc, 1)).toBe(100);
    expect(nextStrain(10, { ...base, newDeaths: 1, waiting: 4 }, sc, 0.3)).toBeCloseTo(10 + sc.deathSpike);
  });
  it('strain level boundaries come from config', () => {
    expect(strainLevel(59.99, sc)).toBe('ok');
    expect(strainLevel(60, sc)).toBe('warn');
    expect(strainLevel(84.99, sc)).toBe('warn');
    expect(strainLevel(85, sc)).toBe('critical');
    const alt = { ...sc, warnAt: 30, criticalAt: 50 };
    expect(strainLevel(30, alt)).toBe('warn');
    expect(strainLevel(50, alt)).toBe('critical');
  });
  it('countdown starts at 100, runs, and resets when strain drops', () => {
    expect(nextCountdown(null, 99, 60, 0.3)).toBeNull();
    expect(nextCountdown(null, 100, 60, 0.3)).toBeCloseTo(59.7);
    expect(nextCountdown(10, 100, 60, 0.3)).toBeCloseTo(9.7);
    expect(nextCountdown(10, 99.9, 60, 0.3)).toBeNull();
    expect(nextCountdown(0.1, 100, 60, 0.3)).toBe(0);
  });
  it('alerts', () => {
    const a = { strain: 0, acuity1Overdue: 0, supplies: 40, suppliesLowAt: 10, exhausted: 0, funds: 100, debtLimit: 2000 };
    expect(computeAlerts(a, sc)).toEqual([]);
    expect(computeAlerts({ ...a, strain: 85 }, sc).map((x) => x.kind)).toEqual(['strainHigh']);
    expect(computeAlerts({ ...a, strain: 84.9 }, sc)).toEqual([]);
    const all = computeAlerts({ strain: 90, acuity1Overdue: 1, supplies: 0, suppliesLowAt: 10, exhausted: 2, funds: -1500, debtLimit: 2000 }, sc);
    expect(all.map((x) => x.kind)).toEqual(['strainHigh', 'acuity1Waiting', 'suppliesLow', 'staffExhausted', 'debt']);
    expect(all.find((x) => x.kind === 'debt')!.severity).toBe('critical');
  });
});

function patient(id: number, over: Partial<PatientRec> = {}): PatientRec {
  return { id, conditionId: cfg.conditions[0]!.id, acuity: 3, phase: 'waiting', stability: 100, waitedMin: 0, stepIndex: -1, stepProgress: 0, slotId: null, staffIds: [], finishedTick: null, ...over };
}

/** A sim with only the strain module on a hand-built world. */
function bare(): { sim: Simulation; st: SimState; events: SimEvent[] } {
  const sim = createSimulation(cfg, 1, undefined, [staffing, treatment, strain]);
  const st = (sim as unknown as { state: SimState }).state;
  st.staff = [];
  const events: SimEvent[] = [];
  sim.events.on((e) => events.push(e));
  return { sim, st, events };
}

describe('strain module on hand-built states', () => {
  it('acuity1Overdue uses the grace period and ignores finished/other acuities', () => {
    const st = createInitialState(cfg, 1, 'x');
    st.patients = [patient(1, { acuity: 1, waitedMin: 5 }), patient(2, { acuity: 1, waitedMin: 5.5 }), patient(3, { acuity: 2, waitedMin: 99 }), patient(4, { acuity: 1, waitedMin: 99, finishedTick: 1 })];
    expect(acuity1Overdue(st, cfg.strain.acuity1GraceMin)).toBe(1);
  });

  it('collapses from strain after the grace period, emitting once; the core then stops modules', () => {
    const { sim, st, events } = bare();
    st.strain = 100;
    st.patients = Array.from({ length: 30 }, (_, i) => patient(i + 1)); // keeps strain at 100 (no recovery)
    const ticks = Math.ceil(cfg.sim.collapseGraceMin / cfg.sim.minutesPerTick);
    for (let i = 0; i < ticks - 2; i++) sim.step();
    expect(st.status).toBe('running');
    expect(sim.getSnapshot().collapseCountdownMin).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) sim.step();
    expect(st.status).toBe('collapsed');
    expect(st.collapseCause).toBe('strain');
    expect(events.filter((e) => e.type === 'collapsed')).toEqual([{ type: 'collapsed', cause: 'strain' }]);
    const tick = st.tick; const strainBefore = st.strain; const tod = st.tickOfDay;
    sim.step();
    expect(st.tick).toBe(tick + 1);
    expect(st.strain).toBe(strainBefore);
    expect(st.tickOfDay).toBe(tod);
  });

  it('countdown resets when strain drops below 100', () => {
    const { sim, st } = bare();
    st.strain = 100;
    st.patients = Array.from({ length: 30 }, (_, i) => patient(i + 1));
    for (let i = 0; i < 20; i++) sim.step();
    expect(st.collapseCountdownMin).not.toBeNull();
    st.patients = [];
    sim.step();
    expect(st.strain).toBeLessThan(100);
    expect(st.collapseCountdownMin).toBeNull();
  });

  it('collapses from debt below the limit, not at the limit', () => {
    const { sim, st, events } = bare();
    st.funds = -cfg.sim.debtLimit;
    sim.step();
    expect(st.status).toBe('running');
    st.funds = -cfg.sim.debtLimit - 1;
    sim.step();
    expect(st.status).toBe('collapsed');
    expect(st.collapseCause).toBe('debt');
    expect(events.filter((e) => e.type === 'collapsed').length).toBe(1);
  });

  it('uses the current tier debt limit', () => {
    const c2 = makeConfig();
    c2.progression = { tiers: [
      { tier: 1, nameKey: 'a', minReputation: 0, requiredUpgradeIds: [], planWidthM: 1, planHeightM: 1, debtLimit: 2000, dailyGrant: 0, arrivalMult: 1 },
      { tier: 2, nameKey: 'b', minReputation: 0, requiredUpgradeIds: [], planWidthM: 1, planHeightM: 1, debtLimit: 5000, dailyGrant: 0, arrivalMult: 1 },
    ] } as never;
    const sim = createSimulation(c2, 1, undefined, [staffing, treatment, strain]);
    const st = (sim as unknown as { state: SimState }).state;
    st.staff = [];
    st.tier = 2; st.funds = -3000;
    sim.step();
    expect(st.status).toBe('running');
    st.funds = -5001;
    sim.step();
    expect(st.collapseCause).toBe('debt');
  });

  it('deaths add the spike once, also across a daily stats reset', () => {
    const { sim, st } = bare();
    st.dayStats.died = 1;
    sim.step();
    const rec = sc.recoveryPerMin * cfg.sim.minutesPerTick;
    expect(st.strain).toBeCloseTo(sc.deathSpike - rec);
    sim.step();
    expect(st.strain).toBeCloseTo(sc.deathSpike - 2 * rec); // no new death: only recovery
    const s1 = st.strain;
    void s1;
    // day boundary: one death on the last tick of the day, then one death on the first tick of the next day
    st.strain = 0;
    st.tickOfDay = Math.round(1440 / cfg.sim.minutesPerTick) - 1;
    st.dayStats.died = 3;
    sim.step(); // day end: the core resets dayStats afterwards
    expect(st.day).toBe(2);
    expect(st.dayStats.died).toBe(0);
    const before = st.strain;
    st.dayStats.died = 1;
    sim.step();
    expect(st.strain).toBeGreaterThan(before + sc.deathSpike - 1);
  });

  it('strainRateMult modifier scales the rises', () => {
    const a = bare(); const b = bare();
    for (const x of [a, b]) x.st.patients = Array.from({ length: 12 }, (_, i) => patient(i + 1));
    setModifierSource(b.st, 'test', { strainRateMult: 0 });
    a.sim.step(); b.sim.step();
    expect(a.st.strain).toBeGreaterThan(b.st.strain);
    expect(b.st.strain).toBe(0);
  });

  it('alerts raise once, clear once, no duplicates; snapshot carries them and strainLevel', () => {
    const { sim, st, events } = bare();
    st.supplies = 3;
    for (let i = 0; i < 5; i++) sim.step();
    expect(events.filter((e) => e.type === 'alertRaised').length).toBe(1);
    expect(sim.getSnapshot().alerts.map((a) => a.kind)).toEqual(['suppliesLow']);
    st.supplies = 40;
    sim.step();
    expect(events.filter((e) => e.type === 'alertCleared').length).toBe(1);
    expect(sim.getSnapshot().alerts).toEqual([]);
    st.strain = 70; st.patients = Array.from({ length: 12 }, (_, i) => patient(i + 1));
    sim.step();
    expect(sim.getSnapshot().strainLevel).toBe('warn');
    st.strain = 90;
    sim.step();
    expect(sim.getSnapshot().strainLevel).toBe('critical');
    expect(sim.getSnapshot().alerts.some((a) => a.kind === 'strainHigh')).toBe(true);
  });

  it('decorateSnapshot copies (alerts do not alias state)', () => {
    const { sim, st } = bare();
    st.supplies = 0; sim.step();
    const snap = buildSnapshot(st, cfg, [staffing, treatment, strain]);
    const ext = ensureExt(st);
    (snap.alerts as unknown as { severity: string }[])[0]!.severity = 'info';
    expect(ext.alerts['suppliesLow']).toBe('critical');
  });

  it('restore rejects a corrupt strain ext', () => {
    const { sim } = bare();
    const bad = JSON.parse(sim.serialize());
    bad.state.ext.strain = { lastDied: 'x', alerts: {} };
    const M = [staffing, treatment, strain];
    expect(() => restoreSimulation(cfg, JSON.stringify(bad), M).step()).toThrow(/lastDied/);
    const bad2 = JSON.parse(sim.serialize());
    bad2.state.ext.strain = { lastDied: 0, alerts: { nonsense: 'warn' } };
    expect(() => restoreSimulation(cfg, JSON.stringify(bad2), M).step()).toThrow(/nonsense/);
  });
});

describe('strain integration (arrivals + patients + staffing + treatment + strain)', () => {
  const MODULES: readonly SimModule[] = [arrivals, patients, staffing, treatment, strain];
  const tpd = Math.round(1440 / cfg.sim.minutesPerTick);

  interface R { sim: Simulation; st: SimState; maxStrainByDay: number[]; collapseDay: number | null; events: SimEvent[] }
  function attach(sim: Simulation, topUp: boolean): R {
    const st = (sim as unknown as { state: SimState }).state;
    const r: R = { sim, st, maxStrainByDay: [], collapseDay: null, events: [] };
    sim.events.on((e) => { if (e.type === 'collapsed') { r.collapseDay = st.day; } });
    (r as unknown as { topUp: boolean }).topUp = topUp;
    return r;
  }
  function drive(r: R, ticks: number): void {
    const topUp = (r as unknown as { topUp: boolean }).topUp;
    for (let i = 0; i < ticks && r.st.status === 'running'; i++) {
      r.sim.step();
      const d = r.st.day - 1 - (r.st.tickOfDay === 0 ? 1 : 0);
      r.maxStrainByDay[d] = Math.max(r.maxStrainByDay[d] ?? 0, r.st.strain);
      if (topUp && r.st.supplies < 100) r.st.supplies = 200; // economy (T-015) is not built yet
    }
  }

  // User decision 2026-11-27 (DECISIONS.md): strain-only idle collapse is not required. An idle ward self-limits
  // (untreated patients die or leave), so the idle collapse by the end of Day 4 is asserted via DEBT in
  // tests/sim/scenarios/short/scenarios.test.ts. Here we only require that idle strain builds and never collapses on Day 1.
  it('(a) do-nothing: no staff, manual policy builds substantial strain and never collapses on day 1', () => {
    const sim = createSimulation(cfg, 77, undefined, MODULES);
    const r = attach(sim, false);
    r.st.staff = [];
    drive(r, tpd * 6);
    process.stderr.write(['IDLE collapse day', r.collapseDay, 'max strain per day', r.maxStrainByDay.map((x) => x.toFixed(0)).join(',')].join(' ') + '\n');
    expect(Math.max(...r.maxStrainByDay)).toBeGreaterThan(40);
    expect(r.maxStrainByDay[0]!).toBeLessThan(100);
    if (r.collapseDay !== null) expect(r.collapseDay).toBeGreaterThan(1);
  });

  // See the note on (a): idle runs must build strain and never collapse on Day 1; collapse timing is asserted via debt elsewhere.
  it('(a2) idle variants build strain and never collapse on day 1 (default staff manual policy, and no staff)', () => {
    const PEAK_MIN = 15;
    for (const noStaff of [false, true]) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const sim = createSimulation(cfg, seed, undefined, MODULES);
        const r = attach(sim, false);
        if (noStaff) r.st.staff = [];
        drive(r, tpd * 8);
        process.stderr.write(`IDLE-${noStaff ? 'NOSTAFF' : 'MANUAL'} seed ${seed} collapse day ${r.collapseDay} peaks ${r.maxStrainByDay.map((x) => x.toFixed(0))}\n`);
        expect(Math.max(...r.maxStrainByDay)).toBeGreaterThan(PEAK_MIN);
        if (r.collapseDay !== null) expect(r.collapseDay).toBeGreaterThan(1);
      }
    }
  });

  it('(b) default staff with policy acuity stays below critical for 3 days', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const sim = createSimulation(cfg, seed, undefined, MODULES);
      const r = attach(sim, true);
      sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
      drive(r, tpd * 3);
      const peak = Math.max(...r.maxStrainByDay);
      process.stderr.write(['SANE seed', seed, 'peak strain', peak.toFixed(1)].join(' ') + '\n');
      expect(r.st.status).toBe('running');
      expect(peak).toBeLessThan(cfg.strain.criticalAt);
    }
  });

  it('(c) deterministic and restore-identical (including strain ext and alerts)', () => {
    const run = (restoreAt: number | null): string => {
      let sim = createSimulation(cfg, 9, undefined, MODULES);
      sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
      let r = attach(sim, true);
      const total = tpd * 2;
      if (restoreAt === null) { drive(r, total); return sim.serialize(); }
      drive(r, restoreAt);
      sim = restoreSimulation(cfg, sim.serialize(), MODULES);
      r = attach(sim, true);
      drive(r, total - restoreAt);
      return sim.serialize();
    };
    const a = run(null);
    expect(run(null)).toBe(a);
    expect(run(Math.floor(tpd * 0.8))).toBe(a);
    // also in a collapsing run
    const idle = (restoreAt: number | null): string => {
      let sim = createSimulation(cfg, 5, undefined, MODULES);
      (sim as unknown as { state: SimState }).state.staff = [];
      let r = attach(sim, false);
      if (restoreAt === null) { drive(r, tpd * 6); return sim.serialize(); }
      drive(r, restoreAt);
      sim = restoreSimulation(cfg, sim.serialize(), MODULES);
      r = attach(sim, false);
      drive(r, tpd * 6 - restoreAt);
      return sim.serialize();
    };
    const i1 = idle(null);
    expect(idle(tpd * 2)).toBe(i1);
  });
});
