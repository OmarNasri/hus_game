/**
 * Market module (order 90): per-tick wellbeing sampling; at the day rollover player metrics, rivals, league, round end, win.
 * Runs after the core day close (89), so the ended day is already in state.market.history. Lifecycle commands
 * (startNextDay, continueEndless) are core-owned; this module declares no commands.
 */
import type { GameConfig, LeagueEntry, SimEvent } from '../../../engine/contracts';
import type { ModuleContext, SimModule } from '../core/module';
import type { MutableSnapshot } from '../core/snapshot';
import type { SimState } from '../core/state';
import { tierConfig } from '../core/tier';
import { exhaustedCount } from '../staffing/module';
import { rankLeague, WinTracker } from './league';
import type { LeagueInput } from './league';
import { initRivals, stepRivals } from './rivals';
import { computePlayerMetrics, compositeScore } from './score';
import {
  MARKET_ID, SAMPLE_EVERY_TICKS, addSample, closeSamples, marketExt, nextTrailDays, ranksOf, validateMarketExt, wellbeingAverages,
} from './state';
import type { MarketExt } from './state';

const ORDER = 90;
const DEFAULT_PLAYER_COLOR = '#5b8fb9';

/** Outstanding loans in EUR. None exist in M1 (the finance module will own this later). */
function outstandingLoans(_state: SimState): number { return 0; }

function sample(state: SimState, ext: MarketExt): void {
  addSample(ext, state.staff.map((s) => s.fatigue), exhaustedCount(state));
}

function playerInput(state: SimState, cfg: GameConfig, ext: MarketExt) {
  const window = state.market.history.slice(-cfg.market.windowDays);
  const { avgFatiguePct, exhaustedShare } = wellbeingAverages(ext);
  return {
    window, funds: state.funds - outstandingLoans(state), debtLimit: tierConfig(state, cfg).debtLimit, tier: state.tier,
    reputation: state.reputation, avgFatiguePct, exhaustedShare,
  };
}

function leagueInputs(state: SimState, cfg: GameConfig, playerMetrics: LeagueInput['metrics'], playerScore: number): LeagueInput[] {
  const inputs: LeagueInput[] = [{
    id: 'player', name: state.hospitalName, isPlayer: true, score: playerScore, metrics: { ...playerMetrics },
    color: cfg.render.palette.player ?? DEFAULT_PLAYER_COLOR,
  }];
  for (const r of state.market.rivals) {
    const rc = cfg.rivals.find((x) => x.id === r.id);
    inputs.push({ id: r.id, name: rc?.name ?? r.id, isPlayer: false, score: r.score, metrics: { ...r.metrics }, color: rc?.color ?? '#888888' });
  }
  return inputs;
}

function dayEnd(ctx: ModuleContext): void {
  const { state, cfg, events } = ctx;
  const m = state.market;
  const ext = marketExt(state);
  sample(state, ext);
  closeSamples(ext, cfg.market.windowDays);

  const metrics = computePlayerMetrics(playerInput(state, cfg, ext), cfg.market);
  const score = compositeScore(metrics, cfg.market.weights);
  const day = state.day;

  const before = m.rivals;
  m.rivals = stepRivals(before, { market: cfg.market, rivals: cfg.rivals }, ctx.rng, {
    day, playerMetrics: metrics, playerScore: score, trailDays: ext.trailDays,
  });
  m.rivals.forEach((r, i) => {
    if (r.stageIndex !== before[i]?.stageIndex) events.emit({ type: 'marketEventStarted', eventId: `stage:${r.id}:${r.stageIndex + 1}` });
  });
  let best = -Infinity;
  for (const r of m.rivals) best = Math.max(best, r.score);
  ext.trailDays = nextTrailDays(ext.trailDays, score, best, cfg.market.rivalCatchUp.trailGapPts);

  ext.prevRanks = ext.ranks;
  const league = rankLeague(leagueInputs(state, cfg, metrics, score), ext.prevRanks);
  ext.ranks = ranksOf(league);
  ext.playerMetrics = { ...metrics };
  const prev = m.playerRank;
  m.prevPlayerRank = prev;
  m.playerRank = ext.ranks.player as number;
  m.playerScore = score;
  events.emit({ type: 'leagueUpdated', playerRank: m.playerRank });
  if (prev !== null && prev !== m.playerRank) events.emit({ type: 'rankChanged', from: prev, to: m.playerRank });

  if (day % cfg.market.roundDays === 0) roundEnd(ctx);
}

function roundEnd(ctx: ModuleContext): void {
  const { state, cfg, events } = ctx;
  const m = state.market;
  const tracker = new WinTracker(cfg.market, { roundsAtTop: m.roundsAtTop, hasWon: m.hasWon });
  const res = tracker.onRoundEnd(m.playerRank as number, m.playerScore as number, state.day);
  m.roundsAtTop = res.roundsAtTop;
  const ended: SimEvent = { type: 'roundEnded', round: m.round, playerRank: m.playerRank as number, roundsAtTop: m.roundsAtTop };
  events.emit(ended);
  const round = m.round;
  m.round++;
  if (res.won) {
    state.status = 'won'; // core's continueEndless sets market.hasWon; awaitingNextDay stays false
    events.emit({ type: 'won', day: state.day, round });
  }
}

export const simModule: SimModule = {
  id: MARKET_ID,
  order: ORDER,
  init(state: SimState, cfg: GameConfig) {
    if (state.ext[MARKET_ID] === undefined) marketExt(state);
    if (state.market.rivals.length === 0) state.market.rivals = initRivals({ market: cfg.market, rivals: cfg.rivals });
  },
  validateExt: validateMarketExt,
  run(ctx) {
    const { state } = ctx;
    if (ctx.isDayEnd) { dayEnd(ctx); return; }
    if (ctx.tick % SAMPLE_EVERY_TICKS === 0) sample(state, marketExt(state));
  },
  decorateSnapshot(snap: MutableSnapshot, state: SimState, cfg: GameConfig) {
    const ext = marketExt(state);
    const m = state.market;
    let metrics = ext.playerMetrics;
    let score = m.playerScore;
    if (metrics === null || score === null) { // before the first day end: provisional, from the current state
      metrics = computePlayerMetrics(playerInput(state, cfg, ext), cfg.market);
      score = compositeScore(metrics, cfg.market.weights);
    }
    const league: LeagueEntry[] = rankLeague(leagueInputs(state, cfg, metrics, score), ext.prevRanks);
    const player = league.find((e) => e.isPlayer) as LeagueEntry;
    snap.market = { ...snap.market, league, playerRank: player.rank, roundsAtTop: m.roundsAtTop, hasWon: m.hasWon || state.status === 'won' };
  },
};
