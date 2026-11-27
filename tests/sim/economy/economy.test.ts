import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../../src/engine/contracts';
import { createSimulation, restoreSimulation } from '../../../src/gameplay/sim/core';
import { setModifierSource } from '../../../src/gameplay/sim/core/modifiers';
import { simModule as economy, nextEta, orderCost, validateOrder, wageBill, ensureExt } from '../../../src/gameplay/sim/economy/module';
import { simModule as staffing } from '../../../src/gameplay/sim/staffing/module';
import { makeConfig } from '../core/fixtures';
import { stateOf } from './harness';

const MODS = [staffing, economy];
const cfg = makeConfig();
const mpt = cfg.sim.minutesPerTick;
const tpd = Math.round(1440 / mpt);
const make = () => createSimulation(makeConfig(), 7, undefined, MODS);
const ticksFor = (min: number) => Math.ceil(min / mpt - 1e-9);

describe('supply orders', () => {
  it('charges batches x batchSize x unit cost x supplyCostMult and books it as a cost', () => {
    const sim = make(); const st = stateOf(sim);
    setModifierSource(st, 'test', { supplyCostMult: 0.8 });
    const f0 = st.funds;
    expect(sim.dispatch({ type: 'orderSupplies', batches: 2 }).ok).toBe(true);
    sim.step();
    const expected = Math.round(2 * cfg.economy.supplyBatchSize * cfg.economy.supplyUnitCost * 0.8);
    expect(f0 - st.funds).toBe(expected);
    expect(st.dayStats.costs).toBe(expected);
    expect(orderCost(st, cfg, 2)).toBe(expected);
  });

  it('fails without funds, for non-positive or fractional batches, and over the storage cap', () => {
    const sim = make(); const st = stateOf(sim);
    expect(sim.dispatch({ type: 'orderSupplies', batches: 0 }).ok).toBe(false);
    expect(sim.dispatch({ type: 'orderSupplies', batches: 1.5 }).ok).toBe(false);
    expect(sim.dispatch({ type: 'orderSupplies', batches: 3 })).toEqual({ ok: false, reason: 'notAllowed' }); // 40 + 30 > 60
    st.funds = 5;
    expect(sim.dispatch({ type: 'orderSupplies', batches: 1 })).toEqual({ ok: false, reason: 'insufficientFunds' });
    expect(st.queue.length).toBe(0);
  });

  it('counts open orders against the storage cap', () => {
    const sim = make();
    expect(sim.dispatch({ type: 'orderSupplies', batches: 2 }).ok).toBe(true); // 40 + 20 = cap
    sim.step();
    expect(sim.dispatch({ type: 'orderSupplies', batches: 1 }).ok).toBe(false);
    expect(validateOrder(stateOf(sim), cfg, (stateOf(sim).ext['economy'] as never as { orders: never[] }).orders, 1).ok).toBe(false);
  });

  it('delivers after supplyDelayMin x supplyDelayMult and reports the eta', () => {
    const sim = make(); const st = stateOf(sim);
    setModifierSource(st, 'test', { supplyDelayMult: 2 });
    const seen: SimEvent[] = [];
    sim.events.on((e) => { if (e.type === 'suppliesDelivered') seen.push(e); });
    sim.dispatch({ type: 'orderSupplies', batches: 1 });
    sim.step();
    expect(sim.getSnapshot().supplyOrderEta).toBeCloseTo(cfg.economy.supplyDelayMin * 2 - mpt, 6);
    const need = ticksFor(cfg.economy.supplyDelayMin * 2);
    for (let i = 1; i < need - 1; i++) sim.step();
    expect(seen.length).toBe(0);
    expect(st.supplies).toBe(cfg.sim.startSupplies);
    sim.step(); sim.step();
    expect(seen).toEqual([{ type: 'suppliesDelivered', amount: 10 }]);
    expect(st.supplies).toBe(cfg.sim.startSupplies + 10);
    expect(sim.getSnapshot().supplyOrderEta).toBeNull();
  });

  it('eta is the soonest of several open orders', () => {
    expect(nextEta([])).toBeNull();
    expect(nextEta([{ units: 10, remainingMin: 12 }, { units: 10, remainingMin: 5 }])).toBe(5);
  });

  it('never exceeds the storage cap on delivery', () => {
    const sim = make(); const st = stateOf(sim);
    sim.dispatch({ type: 'orderSupplies', batches: 2 });
    sim.step();
    st.supplies = 55; // stock changed meanwhile
    for (let i = 0; i < ticksFor(cfg.economy.supplyDelayMin) + 2; i++) sim.step();
    expect(st.supplies).toBe(cfg.economy.supplyStorageCap);
  });
});

describe('day rollover', () => {
  it('pays wages x wageMult for permanent staff only, adds the tier grant, and lines up with the core day close', () => {
    const sim = make(); const st = stateOf(sim);
    setModifierSource(st, 'test', { wageMult: 1.1 });
    const permanent = wageBill(st);
    expect(permanent).toBe(Math.round(st.staff.reduce((a, s) => a + s.wagePerDay, 0) * 1.1));
    st.staff.push({ ...st.staff[0]!, id: 999, temporary: true, wagePerDay: 1000 }); // temp staff are not on the payroll
    expect(wageBill(st)).toBe(permanent);
    const f0 = st.funds;
    let ended: { stats: { income: number; costs: number }; fundsAfter: number } | null = null;
    sim.events.on((e) => { if (e.type === 'dayEnded') ended = e; });
    for (let i = 0; i < tpd - 1; i++) sim.step();
    expect(st.funds).toBe(f0);
    sim.step();
    expect(ended).not.toBeNull();
    expect(ended!.stats.costs).toBe(permanent);
    expect(ended!.stats.income).toBe(cfg.economy.dailyGrant);
    expect(ended!.fundsAfter).toBe(f0 + cfg.economy.dailyGrant - permanent);
    expect(st.funds).toBe(ended!.fundsAfter);
    expect(st.dayStats.costs).toBe(0); // reset by the core
    expect(st.day).toBe(2);
  });

  it('uses the current tier dailyGrant', () => {
    const c = makeConfig();
    c.progression = { tiers: [{ tier: 1, nameKey: 't1', minReputation: 0, requiredUpgradeIds: [], planWidthM: 40, planHeightM: 24, debtLimit: 2000, dailyGrant: 450, arrivalMult: 1 }] } as never;
    const sim = createSimulation(c, 3, undefined, MODS); const st = stateOf(sim);
    const f0 = st.funds; const w = wageBill(st);
    for (let i = 0; i < tpd; i++) sim.step();
    expect(st.funds).toBe(f0 + 450 - w);
  });

  it('is deterministic: same seed and commands give the same serialised state', () => {
    const run = () => { const s = make(); s.dispatch({ type: 'orderSupplies', batches: 2 }); for (let i = 0; i < tpd + 50; i++) s.step(); return s.serialize(); };
    expect(run()).toBe(run());
  });
});

describe('state, snapshot and restore', () => {
  it('serialises open orders and restores them mid-flight', () => {
    const sim = make();
    sim.dispatch({ type: 'orderSupplies', batches: 1 });
    for (let i = 0; i < 20; i++) sim.step();
    const back = restoreSimulation(makeConfig(), sim.serialize(), MODS);
    for (let i = 0; i < 100; i++) { sim.step(); back.step(); }
    expect(back.serialize()).toBe(sim.serialize());
    expect(stateOf(back).supplies).toBe(cfg.sim.startSupplies + 10);
  });

  it('rejects a malformed economy block on restore', () => {
    const sim = make();
    const bad = (mut: (e: Record<string, unknown>) => void) => {
      const data = JSON.parse(sim.serialize()); mut(data.state.ext.economy);
      return () => restoreSimulation(makeConfig(), JSON.stringify(data), MODS).step();
    };
    expect(bad((e) => { e['orders'] = 5; })).toThrow(/economy/);
    expect(bad((e) => { e['orders'] = [{ units: 'x', remainingMin: 1 }]; })).toThrow(/economy/);
    expect(bad((e) => { e['orders'] = [{ units: 10, remainingMin: -1 }]; })).toThrow(/economy/);
  });

  it('creates ext when a save predates the module', () => {
    const sim = make();
    const data = JSON.parse(sim.serialize()); delete data.state.ext.economy;
    const back = restoreSimulation(makeConfig(), JSON.stringify(data), MODS);
    expect(ensureExt(stateOf(back)).orders).toEqual([]);
  });

  it('snapshot copies and does not alias live state', () => {
    const sim = make();
    sim.dispatch({ type: 'orderSupplies', batches: 1 });
    sim.step();
    const s1 = sim.getSnapshot();
    expect(s1.supplyOrderEta).not.toBeNull();
    sim.step();
    expect(s1.supplyOrderEta).toBeGreaterThan(sim.getSnapshot().supplyOrderEta!);
  });
});
