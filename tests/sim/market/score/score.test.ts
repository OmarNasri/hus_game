import { describe, expect, it } from 'vitest';
import { compositeScore, computePlayerMetrics } from '../../../../src/gameplay/sim/market/score';
import type { PlayerMetricsInput } from '../../../../src/gameplay/sim/market/score';
import { day, marketCfg } from '../fixtures';

const cfg = marketCfg();
const base: PlayerMetricsInput = { window: [], funds: 5000, debtLimit: 2000, tier: 1, reputation: 50, avgFatiguePct: 0, exhaustedShare: 0 };
const perfectDay = day({ treated: 20, arrived: 20, seen: 20, seenInTime: 20, income: 2000, costs: 0, avgWaitMin: 0 });

describe('computePlayerMetrics', () => {
  it('perfect inputs give 100 everywhere', () => {
    const m = computePlayerMetrics({ ...base, window: [perfectDay], funds: 1e6, reputation: 100 }, cfg);
    for (const v of Object.values(m)) expect(v).toBeCloseTo(100, 6);
    expect(compositeScore(m, cfg.weights)).toBeCloseTo(100, 6);
  });
  it('empty window gives neutral 50 for window parts', () => {
    const m = computePlayerMetrics(base, cfg);
    expect(m.availability).toBe(50);
    expect(m.quality).toBe(50);
    expect(m.satisfaction).toBeCloseTo(0.5 * 50 + 0.5 * 50, 9);
    expect(m.finance).toBeCloseTo(0.5 * 100 + 0.5 * 50, 9); // funds at target: 100
    expect(m.wellbeing).toBe(100);
  });
  it('deaths lower quality', () => {
    const ok = computePlayerMetrics({ ...base, window: [day({ treated: 20 })] }, cfg).quality;
    const bad = computePlayerMetrics({ ...base, window: [day({ treated: 18, died: 2 })] }, cfg).quality;
    expect(ok).toBe(100);
    expect(bad).toBeCloseTo(100 - 4 * 10, 9);
  });
  it('debt-edge funds lower finance; funds uses the tier target', () => {
    const edge = computePlayerMetrics({ ...base, funds: -2000 }, cfg).finance;
    expect(edge).toBeCloseTo(0.5 * 0 + 0.5 * 50, 9);
    const t1 = computePlayerMetrics({ ...base, funds: 5000, tier: 1 }, cfg).finance;
    const t3 = computePlayerMetrics({ ...base, funds: 5000, tier: 3 }, cfg).finance;
    expect(t3).toBeLessThan(t1);
    expect(t3).toBeCloseTo(0.5 * (100 * 7000 / 27000) + 25, 6);
  });
  it('margin uses the per-tier dailyNetRef', () => {
    const w = [day({ income: 1800, costs: 0 })];
    expect(computePlayerMetrics({ ...base, window: w, tier: 2, funds: 12000 }, cfg).finance).toBeCloseTo(50 + 0.5 * 100, 9);
    expect(computePlayerMetrics({ ...base, window: w, tier: 1, funds: 5000 }, cfg).finance).toBeCloseTo(100, 9); // funds 100, margin clamped 100
    const loss = [day({ income: 0, costs: 3500 })];
    expect(computePlayerMetrics({ ...base, window: loss, tier: 3, funds: 25000 }, cfg).finance).toBeCloseTo(50, 9);
  });
  it('availability: in-time share and doubled lost penalty', () => {
    const m = computePlayerMetrics({ ...base, window: [day({ arrived: 20, seen: 10, seenInTime: 5, walkedOut: 5 })] }, cfg);
    expect(m.availability).toBeCloseTo(0.6 * 50 + 0.4 * (100 - 25 * 2), 9);
  });
  it('satisfaction mixes reputation and wait; wellbeing mixes fatigue and exhaustion', () => {
    const m = computePlayerMetrics({ ...base, reputation: 80, window: [day({ seen: 4, avgWaitMin: 60 })], avgFatiguePct: 50, exhaustedShare: 0.25 }, cfg);
    expect(m.satisfaction).toBeCloseTo(0.5 * 80 + 0.5 * 50, 9);
    expect(m.wellbeing).toBeCloseTo(100 - (0.6 * 50 + 0.4 * 25), 9);
  });
  it('stays within 0..100 for extreme input', () => {
    const m = computePlayerMetrics({ ...base, funds: -1e9, reputation: 500, avgFatiguePct: 900, exhaustedShare: 9, window: [day({ died: 5, walkedOut: 99, arrived: 1, avgWaitMin: 9999, seen: 1 })] }, cfg);
    for (const v of Object.values(m)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
  });
});

describe('compositeScore', () => {
  it('is the weighted average', () => {
    const m = { finance: 100, availability: 0, quality: 0, satisfaction: 0, wellbeing: 0 };
    expect(compositeScore(m, cfg.weights)).toBeCloseTo(25, 9);
    expect(compositeScore({ finance: 40, availability: 40, quality: 40, satisfaction: 40, wellbeing: 40 }, cfg.weights)).toBeCloseTo(40, 9);
  });
});
