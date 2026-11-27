/** League ranking and win tracking, GDD 4.8. Pure. */
import type { LeagueEntry, MarketConfig, Metrics } from '../../../../engine/contracts';

/** An unranked league participant (player or rival). */
export interface LeagueInput {
  id: string;
  name: string;
  isPlayer: boolean;
  score: number;
  metrics: Readonly<Metrics>;
  color: string;
}

const EPS = 1e-9;

/**
 * Ranks entries: score descending, ties (within 1e-9) by availability descending, then id ascending.
 * Ranks are distinct positions 1..n. prevRanks maps id to the previous rank (null = none yet).
 */
export function rankLeague(entries: readonly LeagueInput[], prevRanks: Readonly<Record<string, number>> | null = null): LeagueEntry[] {
  const sorted = [...entries].sort((a, b) => {
    if (Math.abs(a.score - b.score) > EPS) return b.score - a.score;
    if (Math.abs(a.metrics.availability - b.metrics.availability) > EPS) return b.metrics.availability - a.metrics.availability;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return sorted.map((e, i) => ({
    id: e.id, name: e.name, isPlayer: e.isPlayer, rank: i + 1,
    prevRank: prevRanks !== null && prevRanks[e.id] !== undefined ? (prevRanks[e.id] as number) : null,
    score: e.score, metrics: e.metrics, color: e.color,
  }));
}

/** Serialisable tracker state (maps to MarketState.roundsAtTop / hasWon). */
export interface WinTrackerState {
  roundsAtTop: number;
  hasWon: boolean;
}

export interface RoundResult {
  roundsAtTop: number;
  /** true only on the single round the win fires */
  won: boolean;
}

export type WinRules = Pick<MarketConfig, 'winRounds' | 'minDayForWin' | 'minWinScore'>;

export class WinTracker {
  private roundsAtTop: number;
  private hasWon: boolean;

  constructor(private readonly rules: WinRules, state: WinTrackerState = { roundsAtTop: 0, hasWon: false }) {
    this.roundsAtTop = state.roundsAtTop;
    this.hasWon = state.hasWon;
  }

  /** Rank 1 increments the streak, any other rank resets it. Wins once when streak, day and score all qualify. */
  onRoundEnd(rank: number, score: number, day: number): RoundResult {
    // Only qualifying rounds count toward the streak: #1 AND past minDayForWin AND score >= minWinScore
    // (orchestrator decision 2026-11-27, see DECISIONS.md).
    const qualifies = rank === 1 && day >= this.rules.minDayForWin && score >= this.rules.minWinScore;
    this.roundsAtTop = qualifies ? this.roundsAtTop + 1 : 0;
    let won = false;
    if (!this.hasWon && this.roundsAtTop >= this.rules.winRounds && day >= this.rules.minDayForWin && score >= this.rules.minWinScore) {
      this.hasWon = true;
      won = true;
    }
    return { roundsAtTop: this.roundsAtTop, won };
  }

  /** Plain copy for serialisation. */
  getState(): WinTrackerState {
    return { roundsAtTop: this.roundsAtTop, hasWon: this.hasWon };
  }
}
