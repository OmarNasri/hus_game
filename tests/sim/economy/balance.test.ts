/** GDD 4.5 balance targets, with the real arrivals, patients, staffing, treatment and economy modules. */
import { describe, expect, it } from 'vitest';
import { makeConfig } from '../core/fixtures';
import { makeRun, play } from './harness';
import { PROPOSED, withProposed } from './balance';

const SEEDS = [1, 2, 3, 4, 5];
const netOfDay = (funds: number[], start: number, i: number) => funds[i]! - (i === 0 ? start : funds[i - 1]!);

/** Set false once config/*.json carries the PROPOSED values, to test the live config instead. */
const USE_PROPOSED = false;
const cfgFor = () => (USE_PROPOSED ? withProposed(makeConfig(), PROPOSED) : makeConfig());

describe('balance targets (GDD 4.5, tier 1)', () => {
  it('an idle player (manual policy, no orders) is below 0 funds by the end of Day 3, and not on Day 1', () => {
    for (const seed of SEEDS) {
      const cfg = cfgFor();
      const run = makeRun(cfg, seed);
      play(run, cfg, 4, false);
      console.log(`idle seed ${seed} funds/day:`, run.fundsAtDayEnd.map(Math.round).join(', '));
      expect(run.fundsAtDayEnd[0]!).toBeGreaterThan(0);
      expect(run.fundsAtDayEnd[2]!).toBeLessThan(0);
    }
  });

  it('a competent player (acuity policy, orders supplies when low) nets +300..+900 EUR/day over days 2-5', () => {
    for (const seed of SEEDS) {
      const cfg = cfgFor();
      const run = makeRun(cfg, seed);
      play(run, cfg, 5, true);
      const f = run.fundsAtDayEnd;
      const nets = [1, 2, 3, 4].map((i) => netOfDay(f, cfg.sim.startFunds, i));
      const avg = nets.reduce((a, b) => a + b, 0) / nets.length;
      console.log(`competent seed ${seed} funds/day:`, f.map(Math.round).join(', '), 'net days 2-5:', nets.map(Math.round).join(', '), 'avg', Math.round(avg));
      expect(avg).toBeGreaterThanOrEqual(300);
      expect(avg).toBeLessThanOrEqual(900);
      expect(Math.min(...f)).toBeGreaterThan(0);
    }
  });

  it('without ordering, supplies run out during Day 1 and ordering matters', () => {
    const cfg = cfgFor();
    const lazy = makeRun(cfg, 2);
    lazy.sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
    const tpd = Math.round(1440 / cfg.sim.minutesPerTick);
    for (let i = 0; i < tpd * 2; i++) lazy.sim.step();
    expect(lazy.state.supplies).toBeLessThan(cfg.economy.suppliesLowAt);
    const smart = makeRun(cfg, 2);
    play(smart, cfg, 2, true);
    expect(smart.days[0]!.treated + smart.days[1]!.treated).toBeGreaterThan(lazy.days[0]!.treated + lazy.days[1]!.treated);
  });
});
