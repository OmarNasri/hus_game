import { describe, expect, it } from 'vitest';
import { createI18n } from '../../../src/ui/i18n';
import {
  marketSignature, progressText, rankChange, rankDelta, sortRows, toBadge, toLeagueRows, weightsText,
} from '../../../src/ui/league/leagueModel';
import { entry, market } from './fixtures';

const en = createI18n({ navigatorLanguage: 'en' }).t;
const fi = createI18n({ navigatorLanguage: 'fi' }).t;

describe('league model', () => {
  it('rank delta: positive means up, null before first update', () => {
    expect(rankDelta(1, 3)).toBe(2);
    expect(rankDelta(3, 1)).toBe(-2);
    expect(rankDelta(2, 2)).toBe(0);
    expect(rankDelta(2, null)).toBeNull();
    expect(rankChange(1, 3, en)).toMatchObject({ direction: 'up', places: 2, arrow: '▲', text: 'Up 2' });
    expect(rankChange(3, 1, en)).toMatchObject({ direction: 'down', text: 'Down 2' });
    expect(rankChange(2, 2, en).direction).toBe('same');
    expect(rankChange(2, null, fi).text).toBe('Uusi');
  });

  it('3 entries sorted by rank, player row flagged', () => {
    const m = market([entry('b', 2, 2, 60), entry('player', 1, 2, 70, true), entry('a', 3, 1, 50)]);
    const rows = toLeagueRows(m, en);
    expect(rows.map((r) => r.id)).toEqual(['player', 'b', 'a']);
    expect(rows[0]).toMatchObject({ isPlayer: true, rankText: '#1', scoreText: '70', descKey: null });
    expect(rows[1]?.descKey).toBe('rival.b.desc');
    expect(rows[0]?.metrics.map((x) => x.id)).toEqual(['finance', 'availability', 'quality', 'satisfaction', 'wellbeing']);
  });

  it('7 entries (player + 6 rivals)', () => {
    const league = [entry('player', 4, 5, 55, true), ...[1, 2, 3, 5, 6, 7].map((r) => entry(`r${r}`, r, r, 90 - r * 5))];
    const rows = toLeagueRows(market(league), en);
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(toBadge(market(league), en).text).toBe('#4 / 7');
  });

  it('tie: shared rank shown with = and the player first', () => {
    const m = market([entry('a', 1, 1, 70), entry('player', 1, 2, 70, true), entry('b', 3, 3, 40)]);
    const rows = toLeagueRows(m, en);
    expect(rows.map((r) => r.id)).toEqual(['player', 'a', 'b']);
    expect(rows[0]?.rankText).toBe('=1');
    expect(rows[2]?.rankText).toBe('#3');
    expect(toBadge(m, en).label).toContain('tied');
  });

  it('sorts by column both ways, ties by rank', () => {
    const rows = toLeagueRows(market([entry('player', 1, 1, 70, true), entry('a', 2, 2, 60), entry('b', 3, 3, 50)]), en);
    expect(sortRows(rows, 'score', 'asc').map((r) => r.id)).toEqual(['b', 'a', 'player']);
    expect(sortRows(rows, 'name', 'asc').map((r) => r.id)).toEqual(['player', 'a', 'b'].sort((x, y) => (rows.find((r) => r.id === x)!.name.toLowerCase() < rows.find((r) => r.id === y)!.name.toLowerCase() ? -1 : 1)));
    expect(sortRows(rows, 'quality', 'desc')[0]?.id).toBe('player');
    expect(sortRows(rows, 'rank', 'desc').map((r) => r.rank)).toEqual([3, 2, 1]);
  });

  it('badge text and aria label per direction', () => {
    const up = market([entry('player', 1, 3, 70, true), entry('a', 2, 1, 60)]);
    expect(toBadge(up, en)).toMatchObject({ text: '#1 / 2', arrow: '▲', direction: 'up' });
    expect(toBadge(up, en).label).toBe('League rank 1 of 2, up from 3');
    const down = market([entry('a', 1, 2, 70), entry('player', 2, 1, 60, true)]);
    expect(toBadge(down, fi).label).toBe('Sarjasijoitus 2 / 2, laskenut sijalta 1');
    const fresh = market([entry('player', 1, null, 70, true)]);
    expect(toBadge(fresh, en).direction).toBe('new');
  });

  it('progress text with plurals, today and won', () => {
    const base = [entry('player', 1, 1, 70, true)];
    expect(progressText(market(base), en)).toEqual({ rounds: 'Rounds at #1: 1 / 3', next: 'Round 2: next round in 4 days', won: null });
    expect(progressText(market(base, { daysToRoundEnd: 1 }), en).next).toBe('Round 2: next round in 1 day');
    expect(progressText(market(base, { daysToRoundEnd: 0 }), fi).next).toBe('Kierros 2: kierros päättyy tänään');
    expect(progressText(market(base, { hasWon: true }), en).won).toMatch(/won/);
  });

  it('weights line shows every weight', () => {
    const s = weightsText(market([entry('player', 1, 1, 70, true)]), en);
    expect(s).toBe('Score = Finance 25% + Care availability 30% + Quality 20% + Satisfaction 15% + Staff wellbeing 10%');
  });

  it('signature changes only on visible change', () => {
    const a = market([entry('player', 1, 1, 70.2, true)]);
    const same = market([entry('player', 1, 1, 70.4, true)]);
    expect(marketSignature(a)).toBe(marketSignature(same));
    expect(marketSignature(a)).not.toBe(marketSignature(market([entry('player', 1, 1, 71, true)])));
    expect(marketSignature(a)).not.toBe(marketSignature({ ...a, daysToRoundEnd: 3 }));
  });
});
