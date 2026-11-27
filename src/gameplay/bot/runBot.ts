/** Headless bot runner: plays N days through the public ISimulation, like the app loop would. */
import type { Command, GameConfig, ISimulation, SimEvent } from '../../engine/contracts';
import { createSimulation } from '../sim';
import { DECIDE_EVERY_TICKS, type Bot } from './types';

/** Recursively partial, arrays are replaced. */
export type DeepPartial<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

export interface RunBotOptions {
  config: GameConfig;
  seed: number;
  /** days to play (the run ends early on collapse) */
  days: number;
  bot: Bot;
  /** config overrides merged over a deep copy of `config` */
  overrides?: DeepPartial<GameConfig>;
}

export interface LeagueRow { id: string; name: string; rank: number; score: number }

export interface DayRecord {
  day: number;
  fundsAfter: number;
  /** funds change over the day */
  net: number;
  income: number;
  costs: number;
  treated: number;
  died: number;
  walkedOut: number;
  arrived: number;
  avgWaitMin: number;
  /** strain at the day end */
  strain: number;
  /** highest strain and highest staff fatigue seen during the day */
  peakStrain: number;
  peakFatigue: number;
  reputation: number;
  playerRank: number;
  playerScore: number;
  league: LeagueRow[];
}

export interface BotRunResult {
  seed: number;
  bot: string;
  /** one record per finished day */
  days: DayRecord[];
  survived: boolean;
  /** day on which the run collapsed, null if it survived */
  collapseDay: number | null;
  collapseCause: string | null;
  /** day the `won` event fired, null if never; wonCount tells if it fired more than once */
  winDay: number | null;
  wonCount: number;
  /** player rank before the first day end (from the start league) */
  startRank: number;
  startScore: number;
  /** average wall time of one step() in ms */
  avgTickMs: number;
  ticks: number;
}

function merge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base;
  if (typeof base !== 'object' || base === null || Array.isArray(base) || typeof over !== 'object' || over === null || Array.isArray(over)) return over;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) out[k] = merge(out[k], v);
  return out;
}

/** Deep-copies the config and applies overrides. */
export function applyOverrides(cfg: GameConfig, overrides?: DeepPartial<GameConfig>): GameConfig {
  const copy = JSON.parse(JSON.stringify(cfg)) as GameConfig;
  return (overrides ? merge(copy, overrides) : copy) as GameConfig;
}

/** Plays `days` days. The runner passes the day-end pause (dispatches startNextDay and steps once, as the app does). */
export function runBot(opts: RunBotOptions): BotRunResult {
  const cfg = applyOverrides(opts.config, opts.overrides);
  const sim: ISimulation = createSimulation(cfg, opts.seed);
  const days: DayRecord[] = [];
  let pending = 0;
  let wonCount = 0;
  let winDay: number | null = null;
  let collapseDay: number | null = null;
  let collapseCause: string | null = null;
  let prevFunds = cfg.sim.startFunds;
  let peakStrain = 0;
  let peakFatigue = 0;
  const mem: Record<string, number> = {};

  const start = sim.getSnapshot().market;
  const startRank = start.playerRank;
  const startScore = start.league.find((l) => l.isPlayer)?.score ?? 0;

  const dispatch = (cmd: Command) => {
    const r = sim.dispatch(cmd);
    if (r.ok && cmd.type === 'orderSupplies') pending += cmd.batches * cfg.economy.supplyBatchSize;
    return r;
  };
  sim.events.on((e: SimEvent) => {
    if (e.type === 'suppliesDelivered') pending = Math.max(0, pending - e.amount);
    else if (e.type === 'dayEnded') {
      const s = sim.getSnapshot();
      const you = s.market.league.find((l) => l.isPlayer);
      days.push({
        day: e.day, fundsAfter: e.fundsAfter, net: e.fundsAfter - prevFunds, income: e.stats.income, costs: e.stats.costs,
        treated: e.stats.treated, died: e.stats.died, walkedOut: e.stats.walkedOut, arrived: e.stats.arrived,
        avgWaitMin: e.stats.avgWaitMin, strain: s.strain, peakStrain, peakFatigue, reputation: s.reputation,
        playerRank: s.market.playerRank, playerScore: you?.score ?? 0,
        league: s.market.league.map((l) => ({ id: l.id, name: l.name, rank: l.rank, score: l.score })),
      });
      prevFunds = e.fundsAfter;
      peakStrain = 0;
      peakFatigue = 0;
    } else if (e.type === 'won') { wonCount++; winDay ??= e.day; }
    else if (e.type === 'collapsed') { collapseCause = e.cause; collapseDay = sim.getSnapshot().time.day; }
  });

  const maxTicks = (opts.days + 1) * sim.getSnapshot().time.ticksPerDay + 10;
  let ticks = 0;
  let stepMs = 0;
  while (ticks < maxTicks) {
    const snap = sim.getSnapshot();
    if (snap.status === 'collapsed') break;
    if (days.length >= opts.days) break;
    if (snap.awaitingNextDay) {
      dispatch({ type: 'startNextDay' });
    } else if (snap.status === 'running' && ticks % DECIDE_EVERY_TICKS === 0) {
      opts.bot.decide({ sim, snap, cfg, pendingSupplyUnits: pending, mem, dispatch });
    }
    if (snap.status === 'won') dispatch({ type: 'continueEndless' });
    const t0 = performance.now();
    sim.step();
    const after = sim.getSnapshot();
    peakStrain = Math.max(peakStrain, after.strain);
    for (const m of after.staff) peakFatigue = Math.max(peakFatigue, m.fatigue);
    stepMs += performance.now() - t0;
    ticks++;
  }

  return {
    seed: opts.seed, bot: opts.bot.id, days, survived: collapseDay === null, collapseDay, collapseCause, winDay, wonCount,
    startRank, startScore, avgTickMs: ticks > 0 ? stepMs / ticks : 0, ticks,
  };
}
