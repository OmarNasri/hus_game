/**
 * Market module private state (state.ext.market) and its pure helpers. Keeping this out of SimState.market means no
 * core shape change: MarketState holds rivals, round, streak and history; this holds what only the market needs
 * (wellbeing samples, trail counter, last player metrics, league ranks).
 */
import type { GameConfig, MetricId, Metrics } from '../../../engine/contracts';
import { SimRestoreError } from '../core/errors';
import type { SimState } from '../core/state';
import { METRIC_IDS } from './score';

export const MARKET_ID = 'market';

/** Fatigue/exhaustion are sampled every this many ticks (and once more on the day-end tick). Cadence only, not tuning. */
export const SAMPLE_EVERY_TICKS = 20;

/** Average of one closed day's samples. */
export interface WellbeingDay {
  /** mean staff fatigue, percent 0..100 */
  fatiguePct: number;
  /** mean share 0..1 of staff exhausted */
  exhaustedShare: number;
}

export interface MarketExt {
  /** running sums for the current day */
  fatigueSum: number;
  exhaustedSum: number;
  samples: number;
  /** closed days, oldest first, at most market.windowDays */
  wellbeing: WellbeingDay[];
  /** consecutive day ends the player trailed the best rival by more than trailGapPts (persisted so the ease survives a restore) */
  trailDays: number;
  /** player metrics at the last day end; null before the first update */
  playerMetrics: Metrics | null;
  /** id -> rank at the last day end (empty before the first update) */
  ranks: Record<string, number>;
  /** id -> rank one update earlier */
  prevRanks: Record<string, number>;
}

export function defaultExt(): MarketExt {
  return { fatigueSum: 0, exhaustedSum: 0, samples: 0, wellbeing: [], trailDays: 0, playerMetrics: null, ranks: {}, prevRanks: {} };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function bad(path: string, want: string): never {
  throw new SimRestoreError('corrupt', `market.${path}: expected ${want}`);
}

function checkMetrics(v: unknown, path: string): void {
  if (!isObj(v)) bad(path, 'an object');
  for (const k of METRIC_IDS) if (!isNum(v[k])) bad(`${path}.${k}`, 'a finite number');
}

function checkRanks(v: unknown, path: string): void {
  if (!isObj(v)) bad(path, 'an object');
  for (const k of Object.keys(v)) if (!Number.isInteger(v[k]) || (v[k] as number) < 1) bad(`${path}.${k}`, 'a rank >= 1');
}

/** Throws SimRestoreError('corrupt') naming the path when the saved block is malformed. */
export function validateMarketExt(ext: unknown, _cfg: GameConfig): void {
  if (!isObj(ext)) bad('', 'an object');
  for (const k of ['fatigueSum', 'exhaustedSum', 'samples', 'trailDays'] as const) {
    if (!isNum(ext[k]) || (ext[k] as number) < 0) bad(k, 'a finite number >= 0');
  }
  if (!Number.isInteger(ext.samples) || !Number.isInteger(ext.trailDays)) bad('samples/trailDays', 'integers');
  if (!Array.isArray(ext.wellbeing)) bad('wellbeing', 'an array');
  ext.wellbeing.forEach((w: unknown, i: number) => {
    if (!isObj(w) || !isNum(w.fatiguePct) || !isNum(w.exhaustedShare)) bad(`wellbeing[${i}]`, '{fatiguePct, exhaustedShare}');
  });
  if (ext.playerMetrics !== null) checkMetrics(ext.playerMetrics, 'playerMetrics');
  checkRanks(ext.ranks, 'ranks');
  checkRanks(ext.prevRanks, 'prevRanks');
}

/** state.ext.market (created if absent). */
export function marketExt(state: SimState): MarketExt {
  let e = state.ext[MARKET_ID] as MarketExt | undefined;
  if (e === undefined) { e = defaultExt(); state.ext[MARKET_ID] = e; }
  return e;
}

/** Adds one wellbeing sample. exhausted = staff count at 100 fatigue or in forced rest. */
export function addSample(ext: MarketExt, fatigues: readonly number[], exhausted: number): void {
  const n = fatigues.length;
  let sum = 0;
  for (const f of fatigues) sum += f;
  ext.fatigueSum += n > 0 ? sum / n : 0;
  ext.exhaustedSum += n > 0 ? exhausted / n : 0;
  ext.samples++;
}

/** Closes the current day's samples into the window ring (at most windowDays) and resets the sums. */
export function closeSamples(ext: MarketExt, windowDays: number): void {
  const n = Math.max(1, ext.samples);
  ext.wellbeing.push({ fatiguePct: ext.fatigueSum / n, exhaustedShare: ext.exhaustedSum / n });
  while (ext.wellbeing.length > windowDays) ext.wellbeing.shift();
  ext.fatigueSum = 0; ext.exhaustedSum = 0; ext.samples = 0;
}

/** Window averages (percent, share); zeros when there is no data (no staff yet). */
export function wellbeingAverages(ext: MarketExt): { avgFatiguePct: number; exhaustedShare: number } {
  const w = ext.wellbeing;
  if (w.length === 0) return { avgFatiguePct: 0, exhaustedShare: 0 };
  let f = 0;
  let e = 0;
  for (const d of w) { f += d.fatiguePct; e += d.exhaustedShare; }
  return { avgFatiguePct: f / w.length, exhaustedShare: e / w.length };
}

/** Next trail counter: +1 while the best rival leads by more than trailGapPts, else 0. */
export function nextTrailDays(prev: number, playerScore: number, bestRivalScore: number, trailGapPts: number): number {
  return bestRivalScore - playerScore > trailGapPts ? prev + 1 : 0;
}

export function ranksOf(entries: readonly { id: string; rank: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) out[e.id] = e.rank;
  return out;
}

export type { MetricId };
