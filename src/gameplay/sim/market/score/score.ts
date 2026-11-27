/** Player metrics and composite score, GDD 4.8. Pure functions; all constants come from MarketConfig. */
import type { DayStats, MarketConfig, MetricId, Metrics } from '../../../../engine/contracts';

/** Metric ids in the fixed order used everywhere (also the RNG draw order for rivals). */
export const METRIC_IDS: readonly MetricId[] = ['finance', 'availability', 'quality', 'satisfaction', 'wellbeing'];

/** Value used when a metric has no data yet. */
export const NEUTRAL_METRIC = 50;

/** Input for the player metrics, built by the market module at each day end. */
export interface PlayerMetricsInput {
  /** closed days of the rolling window (already cut to windowDays), oldest first; may be empty */
  window: readonly DayStats[];
  /** EUR, outstanding loans already subtracted */
  funds: number;
  /** EUR (>= 0), debt limit of the current tier */
  debtLimit: number;
  /** current tier 1..6 (indexes the per-tier finance tables) */
  tier: number;
  /** reputation 0..100 */
  reputation: number;
  /** average staff fatigue over the window, percent 0..100 */
  avgFatiguePct: number;
  /** share 0..1 of staff exhausted, averaged over the window */
  exhaustedShare: number;
}

export function clamp100(v: number): number {
  return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0;
}

function tierValue(table: readonly number[], tier: number): number {
  if (table.length === 0) return 1;
  const i = Math.min(table.length - 1, Math.max(0, Math.floor(tier) - 1));
  return table[i] as number;
}

function sum(w: readonly DayStats[], f: (d: DayStats) => number): number {
  let s = 0;
  for (const d of w) s += f(d);
  return s;
}

export function financeMetric(input: PlayerMetricsInput, cfg: MarketConfig): number {
  const target = tierValue(cfg.finance.fundsTargetByTier, input.tier);
  const ref = tierValue(cfg.finance.dailyNetRefByTier, input.tier);
  const debt = Math.max(0, input.debtLimit);
  const denom = target + debt;
  const fundsScore = denom > 0 ? clamp100((100 * (input.funds + debt)) / denom) : NEUTRAL_METRIC;
  let marginScore = NEUTRAL_METRIC;
  if (input.window.length > 0 && ref > 0) {
    const avgNet = sum(input.window, (d) => d.income - d.costs) / input.window.length;
    marginScore = clamp100(50 + (50 * avgNet) / ref);
  }
  const w = cfg.finance.fundsWeight;
  return clamp100(w * fundsScore + (1 - w) * marginScore);
}

export function availabilityMetric(window: readonly DayStats[], cfg: MarketConfig): number {
  const seen = sum(window, (d) => d.seen);
  const arrived = sum(window, (d) => d.arrived);
  if (seen <= 0 && arrived <= 0) return NEUTRAL_METRIC;
  const inTimePct = seen > 0 ? (100 * sum(window, (d) => d.seenInTime)) / seen : 0;
  const lostPct = arrived > 0 ? (100 * sum(window, (d) => d.walkedOut)) / arrived : 0;
  const w = cfg.availability.inTimeWeight;
  return clamp100(w * clamp100(inTimePct) + (1 - w) * clamp100(100 - lostPct * cfg.availability.lostPenaltyMult));
}

export function qualityMetric(window: readonly DayStats[], cfg: MarketConfig): number {
  const died = sum(window, (d) => d.died);
  const total = died + sum(window, (d) => d.treated);
  if (total <= 0) return NEUTRAL_METRIC;
  return clamp100(100 - cfg.quality.deathPenaltyMult * ((100 * died) / total));
}

export function satisfactionMetric(window: readonly DayStats[], reputation: number, cfg: MarketConfig): number {
  // average wait weighted by patients seen (fallback: arrived) so empty days do not dilute it
  let wSum = 0;
  let waitSum = 0;
  for (const d of window) {
    const n = d.seen > 0 ? d.seen : d.arrived;
    wSum += n;
    waitSum += n * d.avgWaitMin;
  }
  const waitScore = wSum > 0 && cfg.satisfaction.waitRefMin > 0
    ? clamp100(100 - (100 * (waitSum / wSum)) / cfg.satisfaction.waitRefMin)
    : NEUTRAL_METRIC;
  const rw = cfg.satisfaction.reputationWeight;
  return clamp100(rw * clamp100(reputation) + (1 - rw) * waitScore);
}

export function wellbeingMetric(avgFatiguePct: number, exhaustedShare: number, cfg: MarketConfig): number {
  const fw = cfg.wellbeing.fatigueWeight;
  const ex = Math.min(1, Math.max(0, exhaustedShare));
  return clamp100(100 - (fw * clamp100(avgFatiguePct) + (1 - fw) * ex * 100));
}

/** The five player metrics (each 0..100). An empty window gives the neutral value 50 for window-based parts. */
export function computePlayerMetrics(input: PlayerMetricsInput, cfg: MarketConfig): Metrics {
  return {
    finance: financeMetric(input, cfg),
    availability: availabilityMetric(input.window, cfg),
    quality: qualityMetric(input.window, cfg),
    satisfaction: satisfactionMetric(input.window, input.reputation, cfg),
    wellbeing: wellbeingMetric(input.avgFatiguePct, input.exhaustedShare, cfg),
  };
}

/** sum(weight x metric) / sum(weights), 0..100. */
export function compositeScore(metrics: Readonly<Metrics>, weights: Readonly<Record<MetricId, number>>): number {
  let num = 0;
  let den = 0;
  for (const id of METRIC_IDS) {
    num += weights[id] * metrics[id];
    den += weights[id];
  }
  return den > 0 ? clamp100(num / den) : 0;
}
