/** Pure view-model for the league table. Reads a MarketSnapshot, does no scoring. */
import type { LeagueEntry, MarketSnapshot, MetricId, Translate } from '../../engine/contracts';

export const METRIC_ORDER: readonly MetricId[] = ['finance', 'availability', 'quality', 'satisfaction', 'wellbeing'];

export type RankDirection = 'up' | 'down' | 'same' | 'new';

export interface RankChange {
  direction: RankDirection;
  /** places moved, always >= 0 */
  places: number;
  /** glyph, always paired with `text` so colour is never the only cue */
  arrow: string;
  text: string;
}

export interface LeagueRow {
  id: string;
  name: string;
  isPlayer: boolean;
  rank: number;
  /** "#2", or "=2" when another entry shares the rank */
  rankText: string;
  tied: boolean;
  score: number;
  scoreText: string;
  metrics: { id: MetricId; value: number; text: string }[];
  color: string;
  change: RankChange;
  /** i18n key of the rival blurb, null for the player */
  descKey: string | null;
}

export type SortKey = 'rank' | 'name' | 'score' | MetricId;
export type SortDir = 'asc' | 'desc';

const ARROWS: Record<RankDirection, string> = { up: '▲', down: '▼', same: '▬', new: '★' };

/** Positive delta = moved up the table. */
export function rankDelta(rank: number, prevRank: number | null): number | null {
  return prevRank === null ? null : prevRank - rank;
}

export function rankChange(rank: number, prevRank: number | null, t: Translate): RankChange {
  const d = rankDelta(rank, prevRank);
  if (d === null) return { direction: 'new', places: 0, arrow: ARROWS.new, text: t('league.change.new') };
  if (d > 0) return { direction: 'up', places: d, arrow: ARROWS.up, text: t('league.change.up', { n: d }) };
  if (d < 0) return { direction: 'down', places: -d, arrow: ARROWS.down, text: t('league.change.down', { n: -d }) };
  return { direction: 'same', places: 0, arrow: ARROWS.same, text: t('league.change.same') };
}

const rounded = (n: number): string => String(Math.round(n));

/** Rows sorted by rank (ties: player first, then name). */
export function toLeagueRows(market: MarketSnapshot, t: Translate): LeagueRow[] {
  const counts = new Map<number, number>();
  for (const e of market.league) counts.set(e.rank, (counts.get(e.rank) ?? 0) + 1);
  const rows = market.league.map((e: LeagueEntry): LeagueRow => {
    const tied = (counts.get(e.rank) ?? 0) > 1;
    return {
      id: e.id, name: e.name, isPlayer: e.isPlayer, rank: e.rank, tied,
      rankText: `${tied ? '=' : '#'}${e.rank}`,
      score: e.score, scoreText: rounded(e.score),
      metrics: METRIC_ORDER.map((id) => ({ id, value: e.metrics[id], text: rounded(e.metrics[id]) })),
      color: e.color, change: rankChange(e.rank, e.prevRank, t),
      descKey: e.isPlayer ? null : `rival.${e.id}.desc`,
    };
  });
  return sortRows(rows, 'rank', 'asc');
}

/** Stable sort by a column. Rank order is the tie-breaker. */
export function sortRows(rows: readonly LeagueRow[], key: SortKey, dir: SortDir): LeagueRow[] {
  const val = (r: LeagueRow): number | string => {
    if (key === 'rank') return r.rank;
    if (key === 'name') return r.name.toLocaleLowerCase();
    if (key === 'score') return r.score;
    return r.metrics.find((m) => m.id === key)?.value ?? 0;
  };
  const sign = dir === 'asc' ? 1 : -1;
  return rows.map((r, i) => ({ r, i })).sort((a, b) => {
    const va = val(a.r), vb = val(b.r);
    const c = va < vb ? -1 : va > vb ? 1 : 0;
    if (c !== 0) return c * sign;
    if (a.r.rank !== b.r.rank) return a.r.rank - b.r.rank;
    if (a.r.isPlayer !== b.r.isPlayer) return a.r.isPlayer ? -1 : 1;
    return a.i - b.i;
  }).map((x) => x.r);
}

/** Default direction when a column is first chosen. */
export function defaultDir(key: SortKey): SortDir {
  return key === 'rank' || key === 'name' ? 'asc' : 'desc';
}

export interface BadgeModel {
  text: string;
  arrow: string;
  direction: RankDirection;
  label: string;
}

export function toBadge(market: MarketSnapshot, t: Translate): BadgeModel {
  const total = market.league.length;
  const me = market.league.find((e) => e.isPlayer);
  const rank = me?.rank ?? market.playerRank;
  const ch = rankChange(rank, me?.prevRank ?? null, t);
  const detail = ch.direction === 'up' ? t('league.badge.up', { prev: me?.prevRank ?? rank })
    : ch.direction === 'down' ? t('league.badge.down', { prev: me?.prevRank ?? rank })
    : ch.direction === 'new' ? t('league.badge.new') : t('league.badge.same');
  const tied = me ? market.league.some((e) => e !== me && e.rank === me.rank) : false;
  const label = `${t('league.badge.label', { rank, total })}, ${detail}${tied ? `, ${t('league.badge.tied')}` : ''}`;
  return { text: `#${rank} / ${total}`, arrow: ch.arrow, direction: ch.direction, label };
}

export function progressText(market: MarketSnapshot, t: Translate): { rounds: string; next: string; won: string | null } {
  const rounds = t('league.progress', { n: market.roundsAtTop, total: market.roundsToWin });
  const d = market.daysToRoundEnd;
  const next = d <= 0 ? t('league.nextRound.today', { round: market.round })
    : d === 1 ? t('league.nextRound.one', { round: market.round })
    : t('league.nextRound', { round: market.round, days: d });
  return { rounds, next, won: market.hasWon ? t('league.won') : null };
}

export function weightsText(market: MarketSnapshot, t: Translate): string {
  const parts = METRIC_ORDER.map((id) => t('league.weights.part', { name: t(`league.metric.${id}`), pct: market.weights[id] }));
  return t('league.weights', { parts: parts.join(' + ') });
}

/** Cheap signature of everything the view shows, so identical snapshots cause no DOM work. */
export function marketSignature(m: MarketSnapshot): string {
  const rows = m.league.map((e) => [e.id, e.name, e.rank, e.prevRank, Math.round(e.score), e.color, ...METRIC_ORDER.map((k) => Math.round(e.metrics[k]))].join(','));
  return [m.round, m.daysToRoundEnd, m.roundsAtTop, m.roundsToWin, m.hasWon ? 1 : 0, METRIC_ORDER.map((k) => m.weights[k]).join(','), ...rows].join('|');
}
