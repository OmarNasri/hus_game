import { describe, expect, it } from 'vitest';
import type { GameConfig, SimEvent } from '../../../src/engine/contracts';
import { createSimulation, simFactory } from '../../../src/gameplay/sim';
import { makeConfig, run } from './helpers';

const TPD = 4800;

function collect(sim: ReturnType<typeof createSimulation>): SimEvent[] {
  const out: SimEvent[] = [];
  sim.events.on((e) => out.push(e));
  return out;
}

/** Rivals so weak the player is #1 from the first update. */
function weakRivals(cfg: GameConfig): GameConfig {
  for (const r of cfg.rivals) {
    for (const k of Object.keys(r.start) as (keyof typeof r.start)[]) { r.start[k] = 1; r.floor[k] = 0; }
    for (const st of r.stages) for (const k of Object.keys(st.ceiling) as (keyof typeof st.ceiling)[]) st.ceiling[k] = 2;
  }
  return cfg;
}

/** The scripted commands do not keep the ward solvent, so tests that need 30+ days start with ample funds. */
function ample(cfg: GameConfig = makeConfig()): GameConfig {
  cfg.sim.startFunds = 500000;
  return cfg;
}

describe('market integration (all real modules)', () => {
  it('updates the league every day, deterministically, over 30 days', () => {
    const go = () => {
      const sim = createSimulation(ample(), 11);
      const ev = collect(sim);
      run(sim, TPD * 30);
      return { sim, ev };
    };
    const a = go();
    const b = go();
    expect(a.sim.serialize()).toBe(b.sim.serialize());
    const s = a.sim.getSnapshot();
    expect(s.status).toBe('running');
    expect(s.time.day).toBeGreaterThanOrEqual(30);
    expect(a.ev.filter((e) => e.type === 'leagueUpdated').length).toBe(s.time.day - 1);
    expect(a.ev.filter((e) => e.type === 'roundEnded').length).toBe(Math.floor((s.time.day - 1) / 7));
    expect(s.market.league.map((e) => e.rank)).toEqual([1, 2, 3]);
    expect(s.market.league.filter((e) => e.isPlayer)).toHaveLength(1);
    expect(s.market.round).toBe(Math.floor((s.time.day - 1) / 7) + 1);
  }, 60000);

  it('rivals evolve (scores change) and names come from config', () => {
    const cfg = ample();
    const sim = createSimulation(cfg, 5);
    const first = sim.getSnapshot().market.league.filter((e) => !e.isPlayer).map((e) => e.score);
    run(sim, TPD * 10);
    const later = sim.getSnapshot().market.league.filter((e) => !e.isPlayer);
    expect(later.map((e) => e.score)).not.toEqual(first);
    for (const e of later) expect(cfg.rivals.map((r) => r.name)).toContain(e.name);
  });

  it('restore mid-run is byte-identical, including trailDays', () => {
    const cfg = ample();
    cfg.market.rivalCatchUp.trailGapPts = 0.0001; // trailing counts almost every day
    const a = createSimulation(cfg, 21);
    run(a, TPD * 10 + 777);
    const saved = a.serialize();
    expect(JSON.parse(saved).state.ext.market.trailDays).toBeGreaterThan(0);
    const b = simFactory.restore(cfg, saved);
    expect(b.serialize()).toBe(saved);
    run(a, TPD * 6);
    run(b, TPD * 6);
    expect(b.serialize()).toBe(a.serialize());
  }, 30000);

  it('rejects a corrupt market ext on restore', () => {
    const cfg = ample();
    const sim = createSimulation(cfg, 2);
    const j = JSON.parse(sim.serialize());
    j.state.ext.market.ranks = 'x';
    expect(() => simFactory.restore(cfg, JSON.stringify(j))).toThrow(/market\.ranks/);
  });

  it('forced win fires won exactly once, sets status won, and continueEndless resumes without a second win', () => {
    const cfg = weakRivals(ample());
    Object.assign(cfg.market, { roundDays: 1, winRounds: 1, minDayForWin: 7, minWinScore: 0 });
    const sim = createSimulation(cfg, 3);
    const ev = collect(sim);
    run(sim, TPD * 10);
    let s = sim.getSnapshot();
    expect(ev.filter((e) => e.type === 'won')).toHaveLength(1);
    expect(ev.find((e) => e.type === 'won')).toMatchObject({ day: 7, round: 7 });
    expect(s.status).toBe('won');
    expect(s.awaitingNextDay).toBe(false);
    expect(s.time.day).toBe(8);
    expect(s.market.hasWon).toBe(true);
    expect(s.market.roundsAtTop).toBe(1);
    const dayAtWin = s.time.day;
    for (let i = 0; i < 50; i++) sim.step();
    expect(sim.getSnapshot().time.day).toBe(dayAtWin);
    expect(sim.dispatch({ type: 'continueEndless' }).ok).toBe(true);
    sim.step();
    expect(sim.getSnapshot().status).toBe('running');
    expect(sim.getSnapshot().market.hasWon).toBe(true);
    sim.dispatch({ type: 'setSpeed', speed: 1 });
    run(sim, TPD * 5);
    expect(ev.filter((e) => e.type === 'won')).toHaveLength(1);
    expect(sim.getSnapshot().time.day).toBeGreaterThan(dayAtWin);
  });

  it('a win save restored while on the victory screen continues correctly', () => {
    const cfg = weakRivals(ample());
    Object.assign(cfg.market, { roundDays: 1, winRounds: 1, minDayForWin: 7, minWinScore: 0 });
    const a = createSimulation(cfg, 3);
    run(a, TPD * 8);
    expect(a.getSnapshot().status).toBe('won');
    const b = simFactory.restore(cfg, a.serialize());
    expect(b.getSnapshot().status).toBe('won');
    b.dispatch({ type: 'continueEndless' });
    b.step();
    expect(b.getSnapshot().status).toBe('running');
  });

  it('emits rankChanged only when the player rank moves, and stage news when a rival stage changes', () => {
    const cfg = ample();
    cfg.rivals[0]!.stages.push({ ...cfg.rivals[0]!.stages[0]!, fromDay: 3 });
    const sim = createSimulation(cfg, 8);
    const ev = collect(sim);
    run(sim, TPD * 5);
    for (const e of ev) if (e.type === 'rankChanged') expect(e.from).not.toBe(e.to);
    expect(ev.filter((e) => e.type === 'marketEventStarted')).toEqual([{ type: 'marketEventStarted', eventId: `stage:${cfg.rivals[0]!.id}:2` }]);
  });
});
