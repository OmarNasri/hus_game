import { describe, expect, it } from 'vitest';
import { SIM_VERSION } from '../../../src/engine/contracts';
import type { Command, SimEvent } from '../../../src/engine/contracts';
import { createSimulation, restoreSimulation, SimRestoreError, simFactory } from '../../../src/gameplay/sim/core';
import type { SimModule } from '../../../src/gameplay/sim/core';
import { buildPipeline, discoverModules, unhandledCommands } from '../../../src/gameplay/sim/core/pipeline';
import { migrateSim } from '../../../src/gameplay/sim/core/migrate';
import { clearModifierSource, getMod, setModifierSource } from '../../../src/gameplay/sim/core/modifiers';
import { createInitialState } from '../../../src/gameplay/sim/core/state';
import { staffSpeedMult } from '../../../src/gameplay/sim/core/staffMath';
import { tierConfig } from '../../../src/gameplay/sim/core/tier';
import { pushBounded } from '../../../src/gameplay/sim/core/ring';
import { makeBusyModule, makeConfig } from './fixtures';

const mods = (): SimModule[] => [makeBusyModule('alpha', 30, true), makeBusyModule('beta', 50)];
const order: Command = { type: 'orderSupplies', batches: 2 };

/** Drives a sim with a fixed command schedule. */
function drive(sim: ReturnType<typeof createSimulation>, from: number, to: number): void {
  for (let t = from; t < to; t++) {
    if (t % 700 === 5) sim.dispatch(order);
    if (t % 1900 === 3) sim.dispatch({ type: 'setPolicy', policy: t % 3800 === 3 ? 'fifo' : 'acuity' });
    sim.step();
  }
}

describe('determinism', () => {
  it('same seed + same commands -> identical serialisation after 5000 ticks', () => {
    const cfg = makeConfig();
    const a = createSimulation(cfg, 42, undefined, mods());
    const b = createSimulation(cfg, 42, undefined, mods());
    drive(a, 0, 5000);
    drive(b, 0, 5000);
    expect(a.serialize()).toBe(b.serialize());
    expect(a.getSnapshot()).toEqual(b.getSnapshot());
    const c = createSimulation(cfg, 43, undefined, mods());
    drive(c, 0, 5000);
    expect(c.serialize()).not.toBe(a.serialize());
  });

  it('serialize starts with simVersion and includes every RNG stream', () => {
    const sim = createSimulation(makeConfig(), 7, undefined, mods());
    const json = sim.serialize();
    expect(json.startsWith(`{"simVersion":${SIM_VERSION},`)).toBe(true);
    const data = JSON.parse(json);
    expect(Object.keys(data.rng).sort()).toEqual(['alpha', 'beta', 'core']);
  });

  it('restore mid-run (with a pending command, and forking every stream afterwards) continues identically', () => {
    const cfg = makeConfig();
    const whole = createSimulation(cfg, 99, undefined, mods());
    drive(whole, 0, 5000);

    const first = createSimulation(cfg, 99, undefined, mods());
    drive(first, 0, 2500);
    first.dispatch(order); // queued, not yet applied at save time
    const saved = first.serialize();
    const restored = restoreSimulation(cfg, saved, mods());
    expect(restored.serialize()).toBe(saved);
    // same pending command in the uninterrupted run
    const ref = createSimulation(cfg, 99, undefined, mods());
    drive(ref, 0, 2500);
    ref.dispatch(order);
    drive(ref, 2500, 5000);
    drive(restored, 2500, 5000);
    expect(restored.serialize()).toBe(ref.serialize());
    expect(whole.serialize()).not.toBe(''); // sanity
  });

  it('factory create/restore round-trip', () => {
    const cfg = makeConfig();
    const sim = simFactory.create(cfg, 5, { hospitalName: 'Test Hospital' });
    for (let i = 0; i < 50; i++) sim.step();
    const again = simFactory.restore(cfg, sim.serialize());
    expect(again.getSnapshot()).toEqual(sim.getSnapshot());
    expect(again.getSnapshot().hospitalName).toBe('Test Hospital');
  });
});

describe('snapshot', () => {
  it('is a valid empty ward from layout config', () => {
    const cfg = makeConfig();
    const sim = createSimulation(cfg, 1, undefined, []);
    const s = sim.getSnapshot();
    expect(s.hospitalName).toBe('Hospital');
    expect(s.tick).toBe(0);
    expect(s.seed).toBe(1);
    expect(s.time).toEqual({ day: 1, minuteOfDay: 0, ticksPerDay: 4800 });
    expect(s.patients).toEqual([]);
    expect(s.staff).toEqual([]);
    expect(s.slots.map((x) => x.id)).toEqual(cfg.layout.slots.map((x) => x.id));
    expect(s.slots.every((x) => x.occupantId === null)).toBe(true);
    expect(s.funds).toBe(cfg.sim.startFunds);
    expect(s.market.league).toHaveLength(1);
    expect(s.market.league[0]).toMatchObject({ id: 'player', isPlayer: true, rank: 1, prevRank: null });
    expect(s.market.round).toBe(1);
    expect(s.market.roundsToWin).toBe(cfg.market.winRounds);
    expect(s.progression.tier).toBe(1);
    expect(s.alerts).toEqual([]);
    expect(s.status).toBe('running');
  });
  it('is cached per tick and fresh after a step', () => {
    const sim = createSimulation(makeConfig(), 1, { hospitalName: 'Kaupunginsairaala' }, []);
    const a = sim.getSnapshot();
    expect(sim.getSnapshot()).toBe(a);
    sim.step();
    expect(sim.getSnapshot()).not.toBe(a);
    expect(a.tick).toBe(0);
    expect(sim.getSnapshot().hospitalName).toBe('Kaupunginsairaala');
  });
  it('a snapshot read by an event listener mid-step is not cached past the step', () => {
    const sim = createSimulation(makeConfig(), 1, undefined, []);
    sim.events.on((e) => { if (e.type === 'dayEnded') sim.getSnapshot(); });
    for (let i = 0; i < 4800; i++) sim.step();
    expect(sim.getSnapshot().time).toEqual({ day: 2, minuteOfDay: 0, ticksPerDay: 4800 });
  });
  it('locks seats beyond waitingSeats', () => {
    const cfg = makeConfig();
    cfg.sim.waitingSeats = 4;
    const seats = createSimulation(cfg, 1, undefined, []).getSnapshot().slots.filter((s) => s.kind === 'seat');
    expect(seats.filter((s) => !s.locked)).toHaveLength(4);
  });
});

describe('clock and day rollover', () => {
  it('rolls over at 1440 min and emits dayEnded; history is a bounded ring', () => {
    const cfg = makeConfig();
    cfg.sim.historyDays = 3;
    const sim = createSimulation(cfg, 1, undefined, []);
    const ended: SimEvent[] = [];
    sim.events.on((e) => { if (e.type === 'dayEnded') ended.push(e); });
    for (let i = 0; i < 4799; i++) sim.step();
    expect(sim.getSnapshot().time.day).toBe(1);
    expect(sim.getSnapshot().time.minuteOfDay).toBeCloseTo(1439.7, 6);
    expect(ended).toHaveLength(0);
    sim.step();
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ type: 'dayEnded', day: 1, fundsAfter: cfg.sim.startFunds });
    expect(sim.getSnapshot().time).toEqual({ day: 2, minuteOfDay: 0, ticksPerDay: 4800 });
    for (let i = 0; i < 4800 * 6; i++) sim.step();
    expect(ended).toHaveLength(7);
    expect(JSON.parse(sim.serialize()).state.market.history).toHaveLength(3);
  });
});

describe('commands', () => {
  it('validates at dispatch and applies at the next step', () => {
    const sim = createSimulation(makeConfig(), 1, undefined, []);
    expect(sim.dispatch({ type: 'setSpeed', speed: 4 })).toEqual({ ok: true });
    expect(sim.getSnapshot().speed).toBe(1);
    sim.step();
    expect(sim.getSnapshot().speed).toBe(4);
    expect(sim.dispatch({ type: 'setPolicy', policy: 'acuity' }).ok).toBe(true);
    sim.step();
    expect(sim.getSnapshot().policy).toBe('acuity');
    expect(sim.dispatch({ type: 'setSpeed', speed: 3 as never })).toEqual({ ok: false, reason: 'notAllowed' });
    expect(sim.dispatch({ type: 'setPolicy', policy: 'x' as never }).ok).toBe(false);
  });
  it('returns invalidState for commands without a registered module', () => {
    const sim = createSimulation(makeConfig(), 1, undefined, []);
    for (const cmd of [{ type: 'admit', patientId: 1 }, { type: 'startNextDay' }, { type: 'purchaseUpgrade', upgradeId: 'x' }] as Command[]) {
      expect(sim.dispatch(cmd)).toEqual({ ok: false, reason: 'invalidState' });
    }
  });
  it('routes to the owning module and revalidates when applying', () => {
    const sim = createSimulation(makeConfig(), 1, undefined, [makeBusyModule('alpha', 30, true)]);
    const before = sim.getSnapshot().funds;
    expect(sim.dispatch({ type: 'orderSupplies', batches: 0 })).toEqual({ ok: false, reason: 'insufficientFunds' });
    expect(sim.dispatch({ type: 'orderSupplies', batches: before }).ok).toBe(true);
    expect(sim.dispatch({ type: 'orderSupplies', batches: before }).ok).toBe(true); // both valid now
    sim.step(); // second one fails revalidation and is dropped
    expect(sim.getSnapshot().supplies).toBe(makeConfig().sim.startSupplies + 1 + before);
  });
  it('collapsed sim only advances the tick and rejects commands', () => {
    const killer: SimModule = { id: 'killer', order: 40, run(ctx) { if (ctx.tick === 3) { ctx.state.status = 'collapsed'; ctx.state.collapseCause = 'debt'; } } };
    const sim = createSimulation(makeConfig(), 1, undefined, [killer, makeBusyModule('alpha', 30)]);
    for (let i = 0; i < 10; i++) sim.step();
    const s = sim.getSnapshot();
    expect(s.status).toBe('collapsed');
    expect(s.tick).toBe(10);
    expect(s.time.minuteOfDay).toBeCloseTo(0.9, 9);
    expect(sim.dispatch({ type: 'setSpeed', speed: 2 }).ok).toBe(false);
  });
});

describe('pipeline', () => {
  const m = (id: string, order: number, extra: Partial<SimModule> = {}): SimModule => ({ id, order, run() {}, ...extra });
  it('sorts by order and splits around the core steps', () => {
    const p = buildPipeline([m('c', 90), m('a', 10), m('b', 50)]);
    expect(p.modules.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(p.before.map((x) => x.id)).toEqual(['a']);
    expect(p.middle.map((x) => x.id)).toEqual(['b']);
    expect(p.after.map((x) => x.id)).toEqual(['c']);
  });
  it('rejects duplicates, reserved ids/orders and unhandled commands', () => {
    expect(() => buildPipeline([m('a', 1), m('a', 2)])).toThrow(/duplicate module id/);
    expect(() => buildPipeline([m('a', 1), m('b', 1)])).toThrow(/duplicate module order/);
    expect(() => buildPipeline([m('core', 1)])).toThrow(/invalid module id/);
    expect(() => buildPipeline([m('a', 20)])).toThrow(/reserved/);
    expect(() => buildPipeline([m('a', 89)])).toThrow(/reserved/);
    expect(() => buildPipeline([m('a', 1, { commands: ['admit'] })])).toThrow(/no validateCommand/);
    expect(() => buildPipeline([m('a', 1, { commands: ['setSpeed'], validateCommand: () => ({ ok: true }), applyCommand() {} })])).toThrow(/core/);
    const h = { validateCommand: () => ({ ok: true }), applyCommand() {} };
    expect(() => buildPipeline([m('a', 1, { commands: ['admit'], ...h }), m('b', 2, { commands: ['admit'], ...h })])).toThrow(/both/);
  });
  it('lists command types nobody handles', () => {
    const p = buildPipeline([m('a', 1, { commands: ['admit'], validateCommand: () => ({ ok: true }), applyCommand() {} })]);
    const un = unhandledCommands(p);
    expect(un).not.toContain('admit');
    expect(un).not.toContain('setSpeed');
    expect(un).toContain('startNextDay');
  });
  it('discovers modules from ../*/module.ts without failing (and every discovered module is valid)', () => {
    expect(() => buildPipeline(discoverModules())).not.toThrow();
  });
  it('runs modules in order each tick', () => {
    const log: string[] = [];
    const mk = (id: string, order: number): SimModule => ({ id, order, run() { log.push(id); } });
    const sim = createSimulation(makeConfig(), 1, undefined, [mk('late', 90), mk('early', 10), mk('mid', 50)]);
    sim.step();
    expect(log).toEqual(['early', 'mid', 'late']);
  });
  it('init fills missing ext on restore (old saves load) and unknown module state is rejected', () => {
    const cfg = makeConfig();
    const old = createSimulation(cfg, 1, undefined, []);
    old.step();
    const restored = restoreSimulation(cfg, old.serialize(), [makeBusyModule('alpha', 30)]);
    restored.step();
    expect(JSON.parse(restored.serialize()).state.ext.alpha.counter).toBe(1);
    const withMod = createSimulation(cfg, 1, undefined, [makeBusyModule('alpha', 30)]);
    expect(() => restoreSimulation(cfg, withMod.serialize(), [])).toThrow(SimRestoreError);
  });
});

describe('modifiers', () => {
  const st = () => createInitialState(makeConfig(), 1, 'x');
  it('defaults: multipliers 1, additive 0', () => {
    const s = st();
    expect(getMod(s, 'incomeMult')).toBe(1);
    expect(getMod(s, 'stepDurationMult:bed')).toBe(1);
    expect(getMod(s, 'researchSlots')).toBe(0);
  });
  it('multipliers multiply, additives add, sources are removable and replaceable', () => {
    const s = st();
    setModifierSource(s, 'up:a', { incomeMult: 1.2, researchSlots: 1 });
    setModifierSource(s, 'res:b', { incomeMult: 1.5, researchSlots: 1, 'stepDurationMult:bed': 0.8 });
    expect(getMod(s, 'incomeMult')).toBeCloseTo(1.8, 9);
    expect(getMod(s, 'researchSlots')).toBe(2);
    setModifierSource(s, 'up:a', { incomeMult: 2 }); // replace
    expect(getMod(s, 'incomeMult')).toBeCloseTo(3, 9);
    expect(getMod(s, 'researchSlots')).toBe(1);
    clearModifierSource(s, 'res:b');
    expect(getMod(s, 'incomeMult')).toBe(2);
    expect(getMod(s, 'researchSlots')).toBe(0);
    clearModifierSource(s, 'up:a');
    expect(getMod(s, 'incomeMult')).toBe(1);
  });
  it('suffixed stepDurationMult includes the generic key but not other slot kinds', () => {
    const s = st();
    setModifierSource(s, 'a', { stepDurationMult: 0.9, 'stepDurationMult:bed': 0.5, 'stepDurationMult:bay': 0.1 });
    expect(getMod(s, 'stepDurationMult:bed')).toBeCloseTo(0.45, 9);
    expect(getMod(s, 'stepDurationMult')).toBeCloseTo(0.9, 9);
  });
  it('rejects unknown ids and survives a JSON round trip', () => {
    const s = st();
    expect(() => setModifierSource(s, 'a', { bogus: 1 })).toThrow(/unknown modifier/);
    expect(() => setModifierSource(s, 'a', { 'incomeMult:bed': 1 })).toThrow(/unknown modifier/);
    setModifierSource(s, 'a', { wageMult: 1.1 });
    const copy = JSON.parse(JSON.stringify(s.modifiers));
    expect(copy).toEqual(s.modifiers);
    s.modifiers = copy;
    expect(getMod(s, 'wageMult')).toBeCloseTo(1.1, 9);
  });
  it('modifiers survive serialize/restore', () => {
    const cfg = makeConfig();
    const sim = createSimulation(cfg, 1, undefined, []);
    setModifierSource((sim as unknown as { internalState: ReturnType<typeof st> }).internalState, 'u', { wageMult: 0.5 });
    const r = restoreSimulation(cfg, sim.serialize(), []);
    expect(getMod((r as unknown as { internalState: ReturnType<typeof st> }).internalState, 'wageMult')).toBe(0.5);
  });
});

describe('tier, staffMath, ring', () => {
  it('tierConfig defaults to tier 1 values', () => {
    const cfg = makeConfig();
    const t = tierConfig(createInitialState(cfg, 1, 'x'), cfg);
    expect(t).toMatchObject({ tier: 1, debtLimit: cfg.sim.debtLimit, dailyGrant: cfg.economy.dailyGrant, planWidthM: 40, planHeightM: 24, arrivalMult: 1 });
  });
  it('tierConfig reads progression when present', () => {
    const cfg = makeConfig();
    cfg.progression.tiers = [{ tier: 1, nameKey: 'tier.ward', minReputation: 0, requiredUpgradeIds: [], planWidthM: 40, planHeightM: 24, debtLimit: 1, dailyGrant: 2, arrivalMult: 3 }];
    expect(tierConfig(createInitialState(cfg, 1, 'x'), cfg).dailyGrant).toBe(2);
  });
  it('staffSpeedMult is 1', () => {
    expect(staffSpeedMult({} as never)).toBe(1);
  });
  it('pushBounded keeps the newest entries', () => {
    const a: number[] = [];
    for (let i = 0; i < 10; i++) pushBounded(a, i, 4);
    expect(a).toEqual([6, 7, 8, 9]);
  });
});

describe('bounded state', () => {
  it('removes finished patients after retainTicks and keeps the serialisation bounded', () => {
    const cfg = makeConfig();
    cfg.sim.retainTicks = 50;
    const sim = createSimulation(cfg, 3, undefined, mods());
    let maxPatients = 0;
    for (let i = 0; i < 20000; i++) {
      sim.step();
      if (i % 100 === 0) maxPatients = Math.max(maxPatients, sim.getSnapshot().patients.length);
    }
    const size = sim.serialize().length;
    expect(maxPatients).toBeLessThan(2000);
    expect(JSON.parse(sim.serialize()).state.patients.every((p: { finishedTick: number | null }) => p.finishedTick === null || p.finishedTick >= 20000 - 51)).toBe(true);
    expect(size).toBeLessThan(150_000);
  });
});

describe('migrate', () => {
  it('rejects an unknown newer version', () => {
    expect(() => migrateSim({ simVersion: SIM_VERSION + 1 })).toThrow(SimRestoreError);
    try { migrateSim({ simVersion: SIM_VERSION + 1 }); } catch (e) { expect((e as SimRestoreError).code).toBe('tooNew'); }
    const sim = createSimulation(makeConfig(), 1, undefined, []);
    const newer = sim.serialize().replace(`"simVersion":${SIM_VERSION}`, `"simVersion":${SIM_VERSION + 1}`);
    expect(() => restoreSimulation(makeConfig(), newer, [])).toThrow(/newer/);
  });
  it('rejects corrupt input', () => {
    expect(() => restoreSimulation(makeConfig(), 'nope', [])).toThrow(SimRestoreError);
    expect(() => migrateSim({})).toThrow(SimRestoreError);
    expect(() => migrateSim({ simVersion: 0 })).toThrow(SimRestoreError);
    expect(() => restoreSimulation(makeConfig(), '{"simVersion":1}', [])).toThrow(SimRestoreError);
  });
  it('runs a migration chain in order', () => {
    const out = migrateSim({ simVersion: 1, a: 1 }, 3, {
      1: (d) => ({ ...d, a: (d.a as number) + 1 }),
      2: (d) => ({ ...d, a: (d.a as number) * 10 }),
    });
    expect(out).toMatchObject({ simVersion: 3, a: 20 });
    expect(() => migrateSim({ simVersion: 1 }, 2, {})).toThrow(/no migration/);
  });
  it('rejects saves with unknown content ids', () => {
    const cfg = makeConfig();
    const sim = createSimulation(cfg, 1, undefined, mods());
    for (let i = 0; i < 500; i++) sim.step();
    const bad = JSON.parse(sim.serialize());
    bad.state.patients.push({ id: 999, conditionId: 'no-such', acuity: 3, phase: 'waiting', stability: 1, waitedMin: 0, stepIndex: -1, stepProgress: 0, slotId: null, staffIds: [], finishedTick: null });
    expect(() => restoreSimulation(cfg, JSON.stringify(bad), mods())).toThrow(/unknown condition/);
  });
});

describe('purity', () => {
  it('sim sources use no Math.random, Date or performance.now', () => {
    const files = import.meta.glob('/src/gameplay/sim/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(5);
    for (const [f, text] of Object.entries(files)) {
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/Math\.random|\bDate\b|performance\.now|setTimeout|requestAnimationFrame/);
    }
  });
});
