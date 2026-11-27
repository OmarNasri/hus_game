/** T-018 short balance scenarios (CI): bots through the public dispatch, real module set, seeded. */
import { describe, expect, it } from 'vitest';
import {
  DECIDE_EVERY_TICKS, IdleBot, SaneBot, applyOverrides, createSaneBot, bundledConfig, discoverBehaviours, formatReport, runBot,
  type Behaviour, type Bot, type BotContext, type BotRunResult,
} from '../../../../src/gameplay/bot';
import { createSimulation } from '../../../../src/gameplay/sim';
import type { Command, WorldSnapshot } from '../../../../src/engine/contracts';

const SEEDS = [1, 2, 3, 4, 5];
const config = bundledConfig();

const saneRuns = new Map<number, BotRunResult>();
const sane = (seed: number): BotRunResult => {
  let r = saneRuns.get(seed);
  if (!r) { r = runBot({ config, seed, days: 10, bot: SaneBot }); saneRuns.set(seed, r); }
  return r;
};

describe('SaneBot, tier 1, 10 days', () => {
  it('survives 10 days on 5 seeds', () => {
    for (const seed of SEEDS) {
      const r = sane(seed);
      expect(r.survived, `seed ${seed}`).toBe(true);
      expect(r.days.length).toBe(10);
    }
  });

  it('nets roughly +300..+900 EUR/day averaged over days 3-10, and funds stay below 30 days of costs (GDD 4.5)', () => {
    for (const seed of SEEDS) {
      const days = sane(seed).days.slice(2);
      const avg = days.reduce((a, d) => a + d.net, 0) / days.length;
      expect(avg, `seed ${seed} avg net`).toBeGreaterThanOrEqual(300);
      expect(avg, `seed ${seed} avg net`).toBeLessThanOrEqual(900);
      const avgCosts = days.reduce((a, d) => a + d.costs, 0) / days.length;
      expect(Math.max(...sane(seed).days.map((d) => d.fundsAfter))).toBeLessThan(30 * avgCosts);
    }
  });

  it('climbs the league: better rank than at the start and ahead of at least one rival on at least 4 of 5 seeds', () => {
    let ok = 0;
    for (const seed of SEEDS) {
      const r = sane(seed);
      const last = r.days.at(-1)!;
      const you = last.league.find((l) => l.id === 'player')!;
      const beaten = last.league.filter((l) => l.id !== 'player' && l.score < you.score).length;
      if (last.playerRank < r.startRank && beaten >= 1) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(4);
  });

  it('is deterministic and decides at most once per 10 ticks', () => {
    const a = runBot({ config, seed: 3, days: 2, bot: SaneBot });
    const b = runBot({ config, seed: 3, days: 2, bot: SaneBot });
    expect(b.days).toEqual(a.days);
    let calls = 0;
    const counter: Bot = { id: 'counter', decide() { calls++; } };
    const r = runBot({ config, seed: 1, days: 1, bot: counter });
    expect(calls).toBeLessThanOrEqual(Math.ceil(r.ticks / DECIDE_EVERY_TICKS));
    expect(calls).toBeGreaterThan(100);
  });

  it('applies config overrides to a copy, not to the shared config', () => {
    const before = config.sim.startFunds;
    const r = runBot({ config, seed: 1, days: 1, bot: IdleBot, overrides: { sim: { startFunds: 5000 } } });
    expect(config.sim.startFunds).toBe(before);
    expect(applyOverrides(config, { sim: { startFunds: 5000 } }).sim.startFunds).toBe(5000);
    expect(r.days[0]!.fundsAfter).toBeGreaterThan(3000);
  });
});

describe('IdleBot', () => {
  const runs = SEEDS.map((seed) => runBot({ config, seed, days: 6, bot: IdleBot }));

  it('is in debt by the end of Day 3 and not collapsing on Day 1', () => {
    for (const r of runs) {
      expect(r.days[0]!.fundsAfter, `seed ${r.seed} day 1`).toBeGreaterThan(0);
      expect(r.days[2]!.fundsAfter, `seed ${r.seed} day 3`).toBeLessThan(0);
    }
  });

  it('collapses before the end of Day 4 on every seed, never on Day 1', () => {
    for (const r of runs) {
      expect(r.survived, `seed ${r.seed}`).toBe(false);
      expect(r.collapseDay!, `seed ${r.seed}`).toBeGreaterThanOrEqual(2);
      expect(r.collapseDay!, `seed ${r.seed}`).toBeLessThanOrEqual(4);
    }
  });

  it('is ranked last whenever the league is read', () => {
    for (const r of runs) {
      for (const d of r.days) expect(d.playerRank, `seed ${r.seed} day ${d.day}`).toBe(d.league.length);
    }
  });
});

describe('SaneBot behaviours', () => {
  it('are discovered from behaviours/*.ts in order', () => {
    const ids = discoverBehaviours().map((b) => b.id);
    expect(ids).toEqual(['policy', 'supplies', 'posts', 'strain']);
  });

  it('extra behaviours can be added without editing shared files', () => {
    const seen: string[] = [];
    const extra: Behaviour = { id: 'x', order: 99, run: () => { seen.push('x'); } };
    const bot = SaneBot; // default has no extra; a custom bot adds one
    expect(bot.id).toBe('sane');
    runBot({ config, seed: 1, days: 1, bot: createSaneBot([extra]) });
    expect(seen.length).toBeGreaterThan(0);
  });

  /** A fake context with a recording dispatch, for the pure decision rules. */
  function fake(patch: Partial<WorldSnapshot>, mem: Record<string, number> = {}): { ctx: BotContext; cmds: Command[] } {
    const cmds: Command[] = [];
    const snap = { tick: 5000, policy: 'acuity', funds: 2000, supplies: 50, strain: 0, patients: [], staff: [], slots: [], ...patch } as unknown as WorldSnapshot;
    const dispatch = (c: Command) => { cmds.push(c); return { ok: true } as const; };
    return { ctx: { sim: null as never, snap, cfg: config, pendingSupplyUnits: 0, mem, dispatch }, cmds };
  }
  const by = (id: string) => discoverBehaviours().find((b) => b.id === id)!;

  it('orders supplies below 30% of the cap counting units already on order, and not otherwise', () => {
    const cap = config.economy.supplyStorageCap;
    const low = fake({ supplies: Math.floor(cap * 0.3) - 2 });
    by('supplies').run(low.ctx);
    expect(low.cmds[0]).toMatchObject({ type: 'orderSupplies' });
    const covered = fake({ supplies: 5 });
    by('supplies').run({ ...covered.ctx, pendingSupplyUnits: 30 });
    expect(covered.cmds).toEqual([]);
  });

  it('calls in staff on high strain, with a cooldown and a funds buffer', () => {
    const hot = fake({ strain: config.strain.warnAt + 5 });
    by('strain').run(hot.ctx);
    expect(hot.cmds[0]).toMatchObject({ type: 'callInStaff' });
    const again = fake({ strain: 90, tick: hot.ctx.snap.tick + 10 }, hot.ctx.mem);
    by('strain').run(again.ctx);
    expect(again.cmds).toEqual([]);
    const poor = fake({ strain: 90, funds: 100 });
    by('strain').run(poor.ctx);
    expect(poor.cmds).toEqual([]);
    const calm = fake({ strain: 10 });
    by('strain').run(calm.ctx);
    expect(calm.cmds).toEqual([]);
  });

  it('moves an idle emergency nurse to the ward when occupied beds exceed coverage', () => {
    const nurse = (id: number, post: 'ward' | 'emergency') => ({ id, role: 'nurse', post, state: 'idle', fatigue: 0, temporary: false });
    const beds = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, kind: 'bed', locked: false, occupantId: i < 4 ? i + 1 : null }));
    const f = fake({ staff: [nurse(1, 'ward'), nurse(2, 'emergency'), nurse(3, 'emergency')] as never, slots: beds as never });
    by('posts').run(f.ctx);
    expect(f.cmds[0]).toEqual({ type: 'setPost', staffId: 2, post: 'ward' });
  });

  it('a surge scenario (3.3x arrivals) runs and records peak strain', () => {
    const r = runBot({ config, seed: 2, days: 3, bot: SaneBot, overrides: { arrivals: { baseRatePerHour: 5 } } });
    const calls = r.days.length;
    expect(calls).toBeGreaterThan(0);
    expect(r.days.some((d) => d.peakStrain > 0)).toBe(true);
  });
});

describe('win flow (test-only market override)', () => {
  it('fires `won` exactly once, the sim ignores steps until continueEndless, then play continues', () => {
    const cfg = applyOverrides(config, { market: { winRounds: 1, roundDays: 2, minDayForWin: 1, minWinScore: 0 } });
    const sim = createSimulation(cfg, 1);
    let won = 0;
    sim.events.on((e) => { if (e.type === 'won') won++; });
    const mem: Record<string, number> = {};
    let pending = 0;
    sim.events.on((e) => { if (e.type === 'suppliesDelivered') pending = Math.max(0, pending - e.amount); });
    const dispatch = (c: Command) => { const r = sim.dispatch(c); if (r.ok && c.type === 'orderSupplies') pending += c.batches * cfg.economy.supplyBatchSize; return r; };
    let i = 0;
    while (sim.getSnapshot().status === 'running' && i < 12 * 4800) {
      const snap = sim.getSnapshot();
      if (snap.awaitingNextDay) dispatch({ type: 'startNextDay' });
      else if (i % DECIDE_EVERY_TICKS === 0) SaneBot.decide({ sim, snap, cfg, pendingSupplyUnits: pending, mem, dispatch });
      sim.step();
      i++;
    }
    expect(sim.getSnapshot().status).toBe('won');
    expect(won).toBe(1);
    expect(sim.getSnapshot().market.hasWon).toBe(true);
    const frozen = JSON.stringify([sim.getSnapshot().time, sim.getSnapshot().funds]);
    for (let k = 0; k < 500; k++) sim.step();
    expect(JSON.stringify([sim.getSnapshot().time, sim.getSnapshot().funds])).toBe(frozen);
    expect(dispatch({ type: 'continueEndless' }).ok).toBe(true);
    sim.step();
    expect(sim.getSnapshot().status).toBe('running');
    const t0 = sim.getSnapshot().tick;
    for (let k = 0; k < 600; k++) {
      const snap = sim.getSnapshot();
      if (snap.awaitingNextDay) dispatch({ type: 'startNextDay' });
      sim.step();
    }
    const after = sim.getSnapshot();
    expect(after.tick).toBeGreaterThan(t0);
    expect(after.time.minuteOfDay !== 0 || after.time.day > 1).toBe(true);
    expect(won).toBe(1); // still once
  }, 60_000);
});

describe('formatReport', () => {
  it('prints one row per day with the league rank and the outcome', () => {
    const text = formatReport(2, 3);
    const lines = text.split('\n');
    expect(lines[0]).toContain('sane seed 2');
    expect(lines[0]).toContain('survived');
    expect(lines[1]).toContain('rank');
    expect(lines.length).toBe(2 + 3);
    expect(lines[2]!.trim().startsWith('1')).toBe(true);
    const idle = formatReport(1, 6, { bot: IdleBot });
    expect(idle).toContain('collapsed on day');
  });

  it('reports a low tick cost', () => {
    expect(sane(1).avgTickMs).toBeLessThan(2);
  });
});
