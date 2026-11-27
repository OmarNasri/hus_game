/**
 * Rival evolution, GDD 4.8. Pure: states in, new states out. RNG is injected (the module passes ctx.rng forked 'market').
 *
 * Daily rule per metric: m += drift' + (anchor - m) * meanReversion + noise + adapt, clamped to
 * [floor, min(stage ceiling, rivalCeilingMax)].
 * ANCHOR RULE: stage 1 anchors to the rival's `start` metrics; stage n > 1 anchors to the previous stage's ceiling
 * (capped by rivalCeilingMax, floored at the rival's floor). So a stage change lifts the pull point and rivals ratchet
 * up with the campaign; within a stage, equilibrium is about anchor + drift / meanReversion (below the stage ceiling).
 */
import type { MarketConfig, Metrics, RivalConfig, RivalStageConfig } from '../../../../engine/contracts';
import type { IRng } from '../../../../engine/contracts';
import type { RivalState } from '../types';
import { METRIC_IDS, compositeScore } from '../score';

export interface RivalsCfg {
  market: MarketConfig;
  rivals: readonly RivalConfig[];
}

/** Per-day context from the market module. */
export interface RivalStepCtx {
  /** current game day (1-based) */
  day: number;
  /** player metrics at this day end; null = no player (rivals alone) */
  playerMetrics: Readonly<Metrics> | null;
  /** player composite; null = no player */
  playerScore: number | null;
  /** consecutive game days the player has trailed the best rival (drives the trail ease); default 0 */
  trailDays?: number;
  /** extra drift per rival id (market events), points per day; added to stage drift before multipliers */
  driftBonus?: Readonly<Record<string, Partial<Metrics>>>;
}

/** Index of the last stage with fromDay <= day (0 if none). */
export function activeStageIndex(rival: RivalConfig, day: number): number {
  let idx = 0;
  for (let i = 0; i < rival.stages.length; i++) {
    if ((rival.stages[i] as RivalStageConfig).fromDay <= day) idx = i;
  }
  return idx;
}

export function activeStage(rival: RivalConfig, day: number): RivalStageConfig {
  return rival.stages[activeStageIndex(rival, day)] as RivalStageConfig;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Anchor for a metric in a stage (see file header). */
export function stageAnchor(rival: RivalConfig, stageIndex: number, id: keyof Metrics, cfg: MarketConfig): number {
  const raw = stageIndex <= 0 ? rival.start[id] : (rival.stages[stageIndex - 1] as RivalStageConfig).ceiling[id];
  const stage = rival.stages[stageIndex] as RivalStageConfig;
  return clamp(raw, rival.floor[id], Math.min(stage.ceiling[id], cfg.rivalCeilingMax));
}

export function initRivals(cfg: RivalsCfg): RivalState[] {
  return cfg.rivals.map((r) => {
    const metrics = { ...r.start };
    return { id: r.id, metrics, score: compositeScore(metrics, cfg.market.weights), stageIndex: 0 };
  });
}

function catchUpMult(lead: number, trailDays: number, m: MarketConfig): number {
  const c = m.rivalCatchUp;
  let mult = 1;
  if (lead > c.gapStartPts && c.gapStartPts > 0) {
    // ramps linearly, full bonus when the lead is twice gapStartPts
    mult *= 1 + (c.maxBonusMult - 1) * Math.min(1, (lead - c.gapStartPts) / c.gapStartPts);
  }
  const trail = -lead;
  if (trail > c.trailGapPts && trailDays >= m.roundDays && c.trailGapPts > 0) {
    // ramps linearly, full easing when the trail is twice trailGapPts
    mult *= 1 - (1 - c.maxEaseMult) * Math.min(1, (trail - c.trailGapPts) / c.trailGapPts);
  }
  return mult;
}

/**
 * One game day for all rivals. Exactly 5 rng.next() draws per rival (metric order), whatever the stage, strategy or player.
 * Catch-up uses the best rival score before this step, so rival order does not matter.
 */
export function stepRivals(states: readonly RivalState[], cfg: RivalsCfg, rng: IRng, ctx: RivalStepCtx): RivalState[] {
  const m = cfg.market;
  let best = -Infinity;
  for (const s of states) best = Math.max(best, s.score);
  const lead = ctx.playerScore === null || !Number.isFinite(best) ? 0 : ctx.playerScore - best;
  const mult = ctx.playerScore === null ? 1 : catchUpMult(lead, ctx.trailDays ?? 0, m);

  return states.map((s) => {
    const rc = cfg.rivals.find((r) => r.id === s.id);
    // draw first so the sequence never depends on config lookups
    const draws = METRIC_IDS.map(() => rng.next());
    if (rc === undefined) return { ...s, metrics: { ...s.metrics } };
    const stageIndex = activeStageIndex(rc, ctx.day);
    const stage = rc.stages[stageIndex] as RivalStageConfig;

    // adapt: invest in the metric where the player leads this rival most
    let adaptId: keyof Metrics | null = null;
    let adaptBonus = 0;
    if (ctx.playerMetrics !== null && stageIndex + 1 >= m.rivalAdapt.fromStage) {
      let bestGap = 0;
      for (const id of METRIC_IDS) {
        const gap = ctx.playerMetrics[id] - s.metrics[id];
        if (gap > bestGap) { bestGap = gap; adaptId = id; }
      }
      if (adaptId !== null) adaptBonus = Math.min(m.rivalAdapt.adaptMaxBonusPts, m.rivalAdapt.adaptGain * bestGap);
    }

    const extra = ctx.driftBonus?.[s.id];
    const next = { ...s.metrics };
    METRIC_IDS.forEach((id, i) => {
      let drift = (stage.driftPerDay[id] ?? 0) + (extra?.[id] ?? 0);
      if (drift > 0) drift *= mult;
      const anchor = stageAnchor(rc, stageIndex, id, m);
      const noise = ((draws[i] as number) * 2 - 1) * stage.noisePerDay;
      const adapt = adaptId === id ? adaptBonus : 0;
      const v = s.metrics[id] + drift + (anchor - s.metrics[id]) * rc.meanReversion + noise + adapt;
      next[id] = clamp(v, rc.floor[id], Math.min(stage.ceiling[id], m.rivalCeilingMax));
    });
    return { id: s.id, metrics: next, score: compositeScore(next, m.weights), stageIndex };
  });
}
