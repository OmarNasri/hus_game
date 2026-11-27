/** Market state held in SimState.market. T-027 (rivals, score) and T-028 (league, win) extend the logic, not this shape's existence. */
import type { DayStats, Metrics } from '../../../engine/contracts';

/** One simulated rival at the current day. Fixed shape so it serialises and restores. */
export interface RivalState {
  /** rival id from config/rivals.json */
  id: string;
  /** each 0..100 */
  metrics: Metrics;
  /** composite 0..100 */
  score: number;
  /** index into the rival's stages */
  stageIndex: number;
}

/** Market, league and win tracking. */
export interface MarketState {
  rivals: RivalState[];
  /** league round number, starts at 1 */
  round: number;
  /** consecutive rounds at rank 1 */
  roundsAtTop: number;
  hasWon: boolean;
  /** player composite 0..100 at the last day end; null before the first update */
  playerScore: number | null;
  /** player rank at the last day end; null before the first update */
  playerRank: number | null;
  /** rank before playerRank; null if none */
  prevPlayerRank: number | null;
  /** closed days, oldest first, at most SimConfig.historyDays entries (ring) */
  history: DayStats[];
}

/** Valid empty market state for a new game. */
export function emptyMarketState(): MarketState {
  return { rivals: [], round: 1, roundsAtTop: 0, hasWon: false, playerScore: null, playerRank: null, prevPlayerRank: null, history: [] };
}
