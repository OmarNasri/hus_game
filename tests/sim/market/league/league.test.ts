import { describe, expect, it } from 'vitest';
import { WinTracker, rankLeague } from '../../../../src/gameplay/sim/market/league';
import type { LeagueInput } from '../../../../src/gameplay/sim/market/league';
import { marketCfg } from '../fixtures';

const m = (availability: number) => ({ finance: 50, availability, quality: 50, satisfaction: 50, wellbeing: 50 });
const e = (id: string, score: number, av = 50, isPlayer = false): LeagueInput => ({ id, name: id, isPlayer, score, metrics: m(av), color: '#777777' });

describe('rankLeague', () => {
  it('sorts by score and sets prevRank', () => {
    const r = rankLeague([e('a', 60), e('player', 70, 50, true), e('b', 65)], { a: 1, player: 3, b: 2 });
    expect(r.map((x) => [x.id, x.rank, x.prevRank])).toEqual([['player', 1, 3], ['b', 2, 2], ['a', 3, 1]]);
  });
  it('prevRank null without history', () => {
    expect(rankLeague([e('a', 1)])[0]?.prevRank).toBeNull();
  });
  it('ties: availability, then id; stable under input order', () => {
    const a = rankLeague([e('z', 60, 50), e('y', 60, 70), e('b', 60, 50), e('a', 60, 50)]);
    expect(a.map((x) => x.id)).toEqual(['y', 'a', 'b', 'z']);
    const b = rankLeague([e('a', 60, 50), e('b', 60, 50), e('z', 60, 50), e('y', 60, 70)]);
    expect(b.map((x) => x.id)).toEqual(['y', 'a', 'b', 'z']);
    expect(a.map((x) => x.rank)).toEqual([1, 2, 3, 4]);
  });
});

describe('WinTracker', () => {
  const rules = marketCfg();
  it('increments at rank 1, resets otherwise, wins once', () => {
    const t = new WinTracker(rules);
    expect(t.onRoundEnd(1, 80, 150)).toEqual({ roundsAtTop: 1, won: false });
    expect(t.onRoundEnd(2, 80, 157)).toEqual({ roundsAtTop: 0, won: false });
    t.onRoundEnd(1, 80, 164); t.onRoundEnd(1, 80, 171);
    expect(t.onRoundEnd(1, 80, 178)).toEqual({ roundsAtTop: 3, won: true });
    expect(t.onRoundEnd(1, 80, 185)).toEqual({ roundsAtTop: 4, won: false });
    expect(t.getState().hasWon).toBe(true);
  });
  it('only qualifying rounds (day >= minDayForWin, score >= minWinScore) count toward the streak', () => {
    const t = new WinTracker(rules);
    for (let i = 0; i < 3; i++) expect(t.onRoundEnd(1, 90, 100 + 7 * i)).toEqual({ roundsAtTop: 0, won: false }); // too early: no credit
    expect(t.onRoundEnd(1, 71.9, 140)).toEqual({ roundsAtTop: 0, won: false }); // score too low: resets
    expect(t.onRoundEnd(1, 72, 147).roundsAtTop).toBe(1);
    expect(t.onRoundEnd(1, 75, 154).roundsAtTop).toBe(2);
    expect(t.onRoundEnd(1, 74, 161)).toEqual({ roundsAtTop: 3, won: true });
  });
  it('a non-qualifying round breaks the streak even while #1', () => {
    const t = new WinTracker(rules);
    t.onRoundEnd(1, 80, 147); t.onRoundEnd(1, 80, 154);
    expect(t.onRoundEnd(1, 60, 161)).toEqual({ roundsAtTop: 0, won: false });
  });
  it('state is serialisable and restorable', () => {
    const t = new WinTracker(rules);
    t.onRoundEnd(1, 90, 150); t.onRoundEnd(1, 90, 157);
    const s = JSON.parse(JSON.stringify(t.getState()));
    const t2 = new WinTracker(rules, s);
    expect(t2.onRoundEnd(1, 90, 164)).toEqual({ roundsAtTop: 3, won: true });
    const t3 = new WinTracker(rules, JSON.parse(JSON.stringify(t2.getState())));
    expect(t3.onRoundEnd(1, 90, 171).won).toBe(false);
  });
});
