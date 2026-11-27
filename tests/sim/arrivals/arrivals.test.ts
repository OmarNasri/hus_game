import { describe, expect, it } from 'vitest';
import type { GameConfig, SimEvent } from '../../../src/engine/contracts';
import { Rng } from '../../../src/engine/core/Rng';
import { EventBus } from '../../../src/engine/core/EventBus';
import { createSimulation } from '../../../src/gameplay/sim/core';
import type { ModuleContext } from '../../../src/gameplay/sim/core/module';
import { createInitialState } from '../../../src/gameplay/sim/core/state';
import type { SimState } from '../../../src/gameplay/sim/core/state';
import { setModifierSource } from '../../../src/gameplay/sim/core/modifiers';
import { arrivalRatePerMin, hourMult, reputationMult, simModule } from '../../../src/gameplay/sim/arrivals/module';
import { makeConfig } from '../core/fixtures';

const ticksPerDay = (cfg: GameConfig): number => Math.round(1440 / cfg.sim.minutesPerTick);

interface Harness { state: SimState; cfg: GameConfig; events: SimEvent[]; step(): void; arrivedByHour: number[] }

/** Runs only the arrivals module; `drain` empties the waiting room each tick so seats/corridor never limit the rate test. */
function harness(cfg: GameConfig, seed: number, opts: { tier?: number; reputation?: number; drain?: boolean } = {}): Harness {
  const state = createInitialState(cfg, seed, 't');
  state.tier = opts.tier ?? 1;
  state.reputation = opts.reputation ?? cfg.sim.startReputation;
  simModule.init!(state, cfg);
  const bus = new EventBus<SimEvent>();
  const events: SimEvent[] = [];
  const arrivedByHour = new Array<number>(24).fill(0);
  bus.on((e) => {
    events.push(e);
    if (e.type === 'patientArrived') arrivedByHour[Math.floor(state.tickOfDay * cfg.sim.minutesPerTick / 60)]!++;
  });
  const rng = new Rng(seed).fork('arrivals');
  const tpd = ticksPerDay(cfg);
  const ctx: ModuleContext = { state, cfg, rng, events: bus, tick: 0, isDayEnd: false };
  return {
    state, cfg, events, arrivedByHour,
    step() {
      state.tick++; ctx.tick = state.tick;
      simModule.run(ctx);
      if (opts.drain) { state.patients = []; for (const s of state.slots) s.occupantId = null; if (events.length > 5000) events.length = 0; }
      state.tickOfDay++;
      if (state.tickOfDay >= tpd) { state.tickOfDay = 0; state.day++; }
    },
  };
}

function expectedPerDay(cfg: GameConfig, tierMult: number, repMult: number): number {
  return cfg.arrivals.hourCurve.reduce((s, m) => s + m, 0) * cfg.arrivals.baseRatePerHour * tierMult * repMult;
}

function runDays(h: Harness, days: number): number {
  let arrived = 0;
  for (let d = 0; d < days; d++) {
    for (let t = 0; t < ticksPerDay(h.cfg); t++) h.step();
    arrived += h.state.dayStats.arrived; h.state.dayStats.arrived = 0;
  }
  return arrived;
}

describe('pure helpers', () => {
  const cfg = makeConfig();
  it('reputation multiplier is piecewise linear and clamped', () => {
    const pts = cfg.arrivals.reputationRateMult;
    expect(reputationMult(pts, 0)).toBeCloseTo(0.6);
    expect(reputationMult(pts, 25)).toBeCloseTo(0.8);
    expect(reputationMult(pts, 50)).toBeCloseTo(1.0);
    expect(reputationMult(pts, 75)).toBeCloseTo(1.25);
    expect(reputationMult(pts, 100)).toBeCloseTo(1.5);
    expect(reputationMult(pts, -10)).toBeCloseTo(0.6);
    expect(reputationMult(pts, 150)).toBeCloseTo(1.5);
  });
  it('hour multiplier indexes by hour', () => {
    expect(hourMult(cfg.arrivals.hourCurve, 0)).toBe(0.2);
    expect(hourMult(cfg.arrivals.hourCurve, 10 * 60 + 59)).toBe(1.0);
    expect(hourMult(cfg.arrivals.hourCurve, 1439)).toBe(0.3);
  });
  it('rate uses tier arrivalMult and the modifier', () => {
    const c = makeConfig();
    const s = createInitialState(c, 1, 't');
    s.tickOfDay = Math.round(10 * 60 / c.sim.minutesPerTick);
    const base = arrivalRatePerMin(s, c);
    expect(base * 60).toBeCloseTo(1.5 * 1.0 * 1.0);
    setModifierSource(s, 'up', { arrivalRateMult: 1.2 });
    expect(arrivalRatePerMin(s, c) / base).toBeCloseTo(1.2);
    c.progression = { tiers: [{ tier: 1, arrivalMult: 2 }] } as unknown as GameConfig['progression'];
    expect(arrivalRatePerMin(s, c) / base).toBeCloseTo(2.4);
  });
});

describe('determinism', () => {
  it('fixed seed gives a fixed sequence; other seed differs', () => {
    const cfg = makeConfig();
    const seq = (seed: number): string => {
      const h = harness(cfg, seed);
      for (let i = 0; i < 3 * ticksPerDay(cfg); i++) h.step();
      return JSON.stringify([h.events, h.state.patients, h.state.ext, h.state.dayStats]);
    };
    expect(seq(7)).toBe(seq(7));
    expect(seq(7)).not.toBe(seq(8));
  });
  it('full simulation with the discovered module is reproducible and serialisable', () => {
    const cfg = makeConfig();
    const run = (): string => {
      const sim = createSimulation(cfg, 99, undefined, [simModule]);
      for (let i = 0; i < 6000; i++) sim.step();
      return sim.serialize();
    };
    const a = run();
    expect(a).toBe(run());
    expect(a).toContain('pendingWork');
  });
});

describe('arrival rate', () => {
  it('tier 1: mean arrivals per day within 10% over 200 days, and follows the hour curve', () => {
    const cfg = makeConfig();
    const h = harness(cfg, 1234, { drain: true });
    const total = runDays(h, 200);
    const expected = expectedPerDay(cfg, 1, 1);
    expect(Math.abs(total / 200 - expected) / expected).toBeLessThan(0.1);
    // hour curve shape: busiest hour block vs quiet night block, ratio near the curve ratio
    const sum = (a: number, b: number): number => h.arrivedByHour.slice(a, b).reduce((s, v) => s + v, 0);
    const curve = cfg.arrivals.hourCurve;
    const csum = (a: number, b: number): number => curve.slice(a, b).reduce((s, v) => s + v, 0);
    expect(sum(9, 13) / sum(1, 5)).toBeGreaterThan(0.8 * csum(9, 13) / csum(1, 5));
    expect(sum(9, 13) / sum(1, 5)).toBeLessThan(1.2 * csum(9, 13) / csum(1, 5));
    for (let hr = 0; hr < 24; hr++) {
      const exp = 200 * cfg.arrivals.baseRatePerHour * curve[hr]!;
      expect(Math.abs(h.arrivedByHour[hr]! - exp)).toBeLessThan(4 * Math.sqrt(exp)); // 4 sigma of a Poisson count
    }
  });
  it('tier 4 with a hand-set tier multiplier: within 10%', () => {
    const cfg = makeConfig();
    cfg.progression = { tiers: [1, 2, 3, 4].map((t) => ({ tier: t, arrivalMult: [1, 1.3, 1.7, 2.2][t - 1] })) } as unknown as GameConfig['progression'];
    const h = harness(cfg, 55, { tier: 4, drain: true });
    const total = runDays(h, 200);
    const expected = expectedPerDay(cfg, 2.2, 1);
    expect(Math.abs(total / 200 - expected) / expected).toBeLessThan(0.1);
  });
  it('reputation multiplier shape: low < mid < high, matching 0.6 / 1.0 / 1.5', () => {
    const cfg = makeConfig();
    const per = (rep: number): number => runDays(harness(cfg, 77, { reputation: rep, drain: true }), 100) / 100;
    const lo = per(0), mid = per(50), hi = per(100), q = per(75);
    expect(lo).toBeLessThan(mid); expect(mid).toBeLessThan(q); expect(q).toBeLessThan(hi);
    for (const [v, m] of [[lo, 0.6], [mid, 1], [q, 1.25], [hi, 1.5]] as const) {
      const e = expectedPerDay(cfg, 1, m);
      expect(Math.abs(v - e) / e).toBeLessThan(0.1);
    }
  });
  it('arrivalRateMult modifier scales volume', () => {
    const cfg = makeConfig();
    const h = harness(cfg, 5, { drain: true });
    setModifierSource(h.state, 'x', { arrivalRateMult: 0.5 });
    const e = expectedPerDay(cfg, 1, 1) * 0.5;
    expect(Math.abs(runDays(h, 100) / 100 - e) / e).toBeLessThan(0.1);
  });
});

describe('condition and acuity choice', () => {
  it('respects minTier and weights; acuity comes from the condition list', () => {
    const cfg = makeConfig();
    cfg.conditions.push({ ...cfg.conditions[0]!, id: 'late-game', minTier: 4, weight: 40 });
    const tier1 = new Set(cfg.conditions.filter((c) => c.minTier <= 1).map((c) => c.id));
    expect(tier1.size).toBeLessThan(cfg.conditions.length);
    const h = harness(cfg, 3, { drain: true });
    const counts = new Map<string, number>();
    for (let i = 0; i < 40 * ticksPerDay(cfg); i++) h.step();
    for (const e of h.events) {
      if (e.type !== 'patientArrived') continue;
      expect(tier1.has(e.conditionId)).toBe(true);
      expect(cfg.conditions.find((c) => c.id === e.conditionId)!.acuity).toContain(e.acuity);
      counts.set(e.conditionId, (counts.get(e.conditionId) ?? 0) + 1);
    }
    const w = (id: string): number => cfg.conditions.find((c) => c.id === id)!.weight;
    const totalN = [...counts.values()].reduce((a, b) => a + b, 0);
    const totalW = [...tier1].reduce((s, id) => s + w(id), 0);
    for (const id of tier1) expect(Math.abs((counts.get(id) ?? 0) / totalN - w(id) / totalW)).toBeLessThan(0.08);
    // higher tier lets more conditions in
    const h5 = harness(cfg, 3, { tier: 6, drain: true });
    for (let i = 0; i < 60 * ticksPerDay(cfg); i++) h5.step();
    const seen = new Set(h5.events.filter((e) => e.type === 'patientArrived').map((e) => (e as { conditionId: string }).conditionId));
    expect(seen.size).toBeGreaterThan(tier1.size);
  });
  it('conditions come from the merged config (a pack condition appears without code changes)', () => {
    const cfg = makeConfig();
    const base = cfg.conditions[0]!;
    cfg.conditions = [{ ...base, id: 'pack-only', weight: 1, acuity: [1], minTier: 1 }];
    const h = harness(cfg, 4, { drain: true });
    for (let i = 0; i < ticksPerDay(cfg); i++) h.step();
    const arr = h.events.filter((e) => e.type === 'patientArrived') as { conditionId: string; acuity: number }[];
    expect(arr.length).toBeGreaterThan(0);
    expect(arr.every((e) => e.conditionId === 'pack-only' && e.acuity === 1)).toBe(true);
  });
});

describe('seats, corridor, overflow', () => {
  it('fills seats first, then the corridor, then turns patients away', () => {
    const cfg = makeConfig();
    setHighRate(cfg);
    const h = harness(cfg, 9);
    for (let i = 0; i < 400; i++) h.step();
    const seats = h.state.slots.filter((s) => s.kind === 'seat' && !s.locked);
    expect(seats.length).toBe(cfg.sim.waitingSeats);
    expect(seats.every((s) => s.occupantId !== null)).toBe(true);
    const waiting = h.state.patients.filter((p) => p.phase === 'waiting');
    expect(waiting.filter((p) => p.slotId !== null).length).toBe(cfg.sim.waitingSeats);
    expect(waiting.filter((p) => p.slotId === null).length).toBe(cfg.sim.corridorOverflowCap);
    const away = h.state.patients.filter((p) => p.phase === 'walkedOut');
    expect(away.length).toBeGreaterThan(0);
    expect(h.state.dayStats.walkedOut).toBe(away.length);
    expect(h.state.dayStats.arrived).toBe(h.state.patients.length);
    const walkEvents = h.events.filter((e) => e.type === 'patientWalkedOut');
    expect(walkEvents.length).toBe(away.length);
    expect(away.every((p) => p.finishedTick !== null && p.slotId === null)).toBe(true);
    // seat patients are the first arrivals (free seats first)
    const firstIds = h.state.patients.slice(0, cfg.sim.waitingSeats).map((p) => p.slotId);
    expect(firstIds.every((s) => s !== null)).toBe(true);
  });
  it('a freed seat is reused before the corridor', () => {
    const cfg = makeConfig();
    setHighRate(cfg);
    const h = harness(cfg, 9);
    for (let i = 0; i < 400; i++) h.step();
    const p = h.state.patients.find((x) => x.slotId !== null)!;
    h.state.slots.find((s) => s.id === p.slotId)!.occupantId = null;
    p.slotId = null; p.phase = 'treating';
    const before = h.state.patients.length;
    for (let i = 0; i < 200 && h.state.patients.length === before; i++) h.step();
    const fresh = h.state.patients[h.state.patients.length - 1]!;
    expect(fresh.slotId).not.toBeNull();
  });
});

function setHighRate(cfg: GameConfig): void {
  cfg.arrivals.baseRatePerHour = 120;
}

describe('corridorCount (orchestrator decision 2026-11-27)', () => {
  it('does not count admitted-queued patients (stepIndex >= 0) as corridor occupants', async () => {
    const { corridorCount } = await import('../../../src/gameplay/sim/arrivals/module');
    const base = { phase: 'waiting', slotId: null, finishedTick: null } as const;
    const state = { patients: [
      { ...base, id: 1, stepIndex: -1 },
      { ...base, id: 2, stepIndex: 0 },
      { ...base, id: 3, stepIndex: -1, finishedTick: 5 },
    ] } as unknown as Parameters<typeof corridorCount>[0];
    expect(corridorCount(state)).toBe(1);
  });
});
