/** Shared mock MarketSnapshot builders for the league tests (not a test file). */
import type { LeagueEntry, MarketSnapshot, MetricId } from '../../../src/engine/contracts';

export function entry(id: string, rank: number, prevRank: number | null, score: number, isPlayer = false): LeagueEntry {
  const m = { finance: score, availability: score - 1, quality: score + 1, satisfaction: score, wellbeing: score - 2 };
  return { id, name: isPlayer ? 'Kaupunginsairaala' : `Rival ${id}`, isPlayer, rank, prevRank, score, metrics: m, color: '#778899' };
}
export function market(league: LeagueEntry[], over: Partial<MarketSnapshot> = {}): MarketSnapshot {
  const me = league.find((e) => e.isPlayer);
  return {
    round: 2, daysToRoundEnd: 4, league, playerRank: me?.rank ?? 1, roundsAtTop: 1, roundsToWin: 3, hasWon: false,
    weights: { finance: 25, availability: 30, quality: 20, satisfaction: 15, wellbeing: 10 } as Record<MetricId, number>,
    activeMarketEvent: null, ...over,
  };
}
