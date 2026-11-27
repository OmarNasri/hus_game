import { describe, expect, it } from 'vitest';
import { Rng } from '../../../../src/engine/core';
import { activeStage, initRivals, stepRivals } from '../../../../src/gameplay/sim/market/rivals';
import type { RivalStepCtx, RivalsCfg } from '../../../../src/gameplay/sim/market/rivals';
import { METRIC_IDS, compositeScore } from '../../../../src/gameplay/sim/market/score';
import type { Metrics, RivalConfig } from '../../../../src/engine/contracts';
import { marketCfg, rivalsCfg } from '../fixtures';

const real = (): RivalsCfg => ({ market: marketCfg(), rivals: rivalsCfg() });
const all = (v: number): Metrics => ({ finance: v, availability: v, quality: v, satisfaction: v, wellbeing: v });
const noPlayer = (day: number): RivalStepCtx => ({ day, playerMetrics: null, playerScore: null });

/** A single-rival fixture with three stages and no noise. */
function fixture(): RivalsCfg {
  const mk = (fromDay: number, drift: number, ceil: number) => ({
    fromDay, strategy: 'steady' as const, driftPerDay: all(drift), noisePerDay: 0, ceiling: all(ceil),
  });
  const r: RivalConfig = {
    id: 'x', name: 'Test Rival', color: '#888888', start: all(50), meanReversion: 0, floor: all(10),
    stages: [mk(1, 1, 60), mk(10, 2, 70), mk(20, 0.5, 100), mk(30, 0, 100)], descriptionKey: 'k',
  };
  return { market: marketCfg(), rivals: [r] };
}

describe('activeStage', () => {
  it('picks the last stage with fromDay <= day', () => {
    const r = fixture().rivals[0] as RivalConfig;
    expect(activeStage(r, 1).fromDay).toBe(1);
    expect(activeStage(r, 9).fromDay).toBe(1);
    expect(activeStage(r, 10).fromDay).toBe(10);
    expect(activeStage(r, 500).fromDay).toBe(30);
  });
});

describe('stepRivals', () => {
  it('init uses start metrics', () => {
    const s = initRivals(real());
    expect(s[0]?.metrics.quality).toBe(66);
    expect(s[0]?.score).toBeCloseTo(compositeScore(s[0]!.metrics, marketCfg().weights), 9);
  });
  it('same seed gives the same table after 200 days; different seed differs', () => {
    const run = (seed: number) => {
      const cfg = real(); const rng = new Rng(seed).fork('market'); let s = initRivals(cfg);
      for (let d = 1; d <= 200; d++) s = stepRivals(s, cfg, rng, noPlayer(d));
      return JSON.stringify(s);
    };
    expect(run(7)).toBe(run(7));
    expect(run(7)).not.toBe(run(8));
  });
  it('uses exactly 5 draws per rival per day regardless of player/stage', () => {
    const cfg = real(); cfg.market.rivalAdapt.fromStage = 1;
    const a = new Rng(3); const b = new Rng(3);
    const s = initRivals(cfg);
    stepRivals(s, cfg, a, noPlayer(1));
    stepRivals(s, cfg, b, { day: 1, playerMetrics: all(95), playerScore: 95, trailDays: 99 });
    expect(a.state()).toBe(b.state());
    const c = new Rng(3); for (let i = 0; i < 5 * s.length; i++) c.next();
    expect(a.state()).toBe(c.state());
  });
  it('different player inputs leave the noise sequence identical (zero-drift noise-only world)', () => {
    const cfg = real();
    for (const r of cfg.rivals) { r.meanReversion = 0; for (const st of r.stages) { st.driftPerDay = {}; st.ceiling = all(90); } }
    cfg.market.rivalAdapt.fromStage = 99;
    const step = (ctx: RivalStepCtx) => stepRivals(initRivals(cfg), cfg, new Rng(5), ctx);
    expect(step(noPlayer(1))).toEqual(step({ day: 1, playerMetrics: all(90), playerScore: 90, trailDays: 50 }));
  });
  it('stage change at fromDay changes drift and ceiling', () => {
    const cfg = fixture(); const rng = new Rng(1); let s = initRivals(cfg);
    const q: number[] = [];
    for (let d = 1; d <= 25; d++) { s = stepRivals(s, cfg, rng, noPlayer(d)); q.push(s[0]!.metrics.quality); }
    expect(q[0]).toBeCloseTo(51, 9); // day 1 drift 1
    expect(q[8]).toBeCloseTo(59, 9); expect(s[0]!.stageIndex).toBe(2);
    expect(q[9]).toBeCloseTo(61, 9); // day 10: drift 2 (stage 2)
    expect(Math.max(...q.slice(0, 9))).toBeLessThanOrEqual(60); // stage 1 ceiling
    const cap = stepRivals(initRivals(cfg), cfg, new Rng(1), noPlayer(1));
    expect(cap[0]!.stageIndex).toBe(0);
    let s2 = initRivals(cfg); for (let d = 1; d <= 9; d++) s2 = stepRivals(s2, cfg, rng, noPlayer(d));
    s2 = stepRivals(s2, cfg, rng, noPlayer(9));
    expect(s2[0]!.metrics.quality).toBe(60);
    expect(stepRivals(s2, cfg, rng, noPlayer(10))[0]!.metrics.quality).toBe(62);
  });
  it('anchor: stage 1 reverts to start, later stages to previous ceiling', () => {
    const cfg = fixture(); const r = cfg.rivals[0]!; r.meanReversion = 0.5;
    for (const st of r.stages) st.driftPerDay = all(0);
    let s = initRivals(cfg); s[0]!.metrics = all(40);
    s = stepRivals(s, cfg, new Rng(1), noPlayer(1));
    expect(s[0]!.metrics.finance).toBeCloseTo(45, 9); // toward start 50
    s = stepRivals(s, cfg, new Rng(1), noPlayer(10)); // stage 2 anchors to stage 1 ceiling 60
    expect(s[0]!.metrics.finance).toBeCloseTo(52.5, 9);
  });
  it('catch-up boosts positive drift when the player leads; eases when trailing a round', () => {
    const cfg = fixture(); const m = cfg.market;
    const base = initRivals(cfg); // score 50
    const lead = stepRivals(base, cfg, new Rng(1), { day: 1, playerMetrics: all(80), playerScore: 80 });
    expect(lead[0]!.metrics.finance).toBeCloseTo(50 + m.rivalCatchUp.maxBonusMult, 9);
    const mid = stepRivals(base, cfg, new Rng(1), { day: 1, playerMetrics: all(54), playerScore: 50 + m.rivalCatchUp.gapStartPts * 1.5 });
    expect(mid[0]!.metrics.finance).toBeGreaterThan(50 + 1);
    expect(mid[0]!.metrics.finance).toBeLessThan(50 + m.rivalCatchUp.maxBonusMult);
    const noEase = stepRivals(base, cfg, new Rng(1), { day: 1, playerMetrics: all(10), playerScore: 10, trailDays: 3 });
    expect(noEase[0]!.metrics.finance).toBeCloseTo(51, 9);
    const eased = stepRivals(base, cfg, new Rng(1), { day: 1, playerMetrics: all(10), playerScore: 10, trailDays: m.roundDays });
    expect(eased[0]!.metrics.finance).toBeCloseTo(50 + m.rivalCatchUp.maxEaseMult, 9);
  });
  it('adapt (stage >= fromStage) boosts the metric with the largest player lead', () => {
    const cfg = fixture(); cfg.market.rivalAdapt = { fromStage: 2, adaptGain: 0.05, adaptMaxBonusPts: 0.4 };
    for (const st of cfg.rivals[0]!.stages) st.driftPerDay = all(0);
    const pm = { ...all(50), quality: 60 };
    const s1 = stepRivals(initRivals(cfg), cfg, new Rng(1), { day: 1, playerMetrics: pm, playerScore: 50 });
    expect(s1[0]!.metrics.quality).toBe(50); // stage 1: no adapt
    const s2 = stepRivals(initRivals(cfg), cfg, new Rng(1), { day: 10, playerMetrics: pm, playerScore: 50 });
    expect(s2[0]!.metrics.quality).toBeCloseTo(50.4, 9); // min(0.4, 0.05*10)
    expect(s2[0]!.metrics.finance).toBe(50);
  });
  it('driftBonus (market events) adds to stage drift', () => {
    const cfg = fixture();
    const s = stepRivals(initRivals(cfg), cfg, new Rng(1), { ...noPlayer(1), driftBonus: { x: { finance: 1 } } });
    expect(s[0]!.metrics.finance).toBeCloseTo(52, 9);
    expect(s[0]!.metrics.quality).toBeCloseTo(51, 9);
  });
});

describe('real config sanity', () => {
  it('rivals alone stay within floors and ceilings for 250 days and never exceed 92', () => {
    for (const seed of [1, 2, 3, 99]) {
      const cfg = real(); const rng = new Rng(seed).fork('market'); let s = initRivals(cfg);
      for (let d = 1; d <= 250; d++) {
        s = stepRivals(s, cfg, rng, noPlayer(d));
        for (const r of s) {
          const rc = cfg.rivals.find((x) => x.id === r.id)!; const st = activeStage(rc, d);
          for (const id of METRIC_IDS) {
            expect(r.metrics[id]).toBeGreaterThanOrEqual(rc.floor[id]);
            expect(r.metrics[id]).toBeLessThanOrEqual(Math.min(st.ceiling[id], 92));
          }
          expect(r.score).toBeLessThanOrEqual(92);
        }
      }
    }
  });
});
