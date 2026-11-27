/** Pure view-models for the menu screens (no DOM). */
import type { DayStats, Lang, LeagueEntry, SaveSummary, Translate } from '../../engine/contracts';
import { formatDuration, formatMoney } from '../i18n/format';

/** Maximum hospital name length in characters. */
export const HOSPITAL_NAME_MAX = 32;

/** Trim, collapse whitespace, drop control characters, clip to 32 characters; empty gives the localised default. */
export function sanitizeHospitalName(raw: string, defaultName: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const clipped = [...cleaned].slice(0, HOSPITAL_NAME_MAX).join('').trim();
  return clipped === '' ? defaultName : clipped;
}

/** Parse the seed field: a non-negative safe integer, otherwise undefined (app picks one). */
export function parseSeed(raw: string): number | undefined {
  const s = raw.trim();
  if (!/^\d{1,15}$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : undefined;
}

/** Newest save by creation time, only loadable ones. */
export function newestSave(list: readonly SaveSummary[]): SaveSummary | null {
  let best: SaveSummary | null = null;
  for (const s of list) {
    if (!s.compatible) continue;
    if (!best || Date.parse(s.createdAtIso) > Date.parse(best.createdAtIso)) best = s;
  }
  return best;
}

export interface ContinueModel { enabled: boolean; label: string; detail: string; slot: SaveSummary['slot'] | null }

/** Continue button: enabled when a loadable save exists; detail shows hospital name, day and play time. */
export function continueModel(list: readonly SaveSummary[], t: Translate, lang: Lang): ContinueModel {
  const s = newestSave(list);
  if (!s) return { enabled: false, label: t('menu.continue'), detail: t('menu.continue.none'), slot: null };
  return {
    enabled: true,
    label: t('menu.continue'),
    detail: t('menu.continue.detail', { name: s.hospitalName, day: s.day, time: formatDuration(s.playTimeMin, lang) }),
    slot: s.slot,
  };
}

/** Newest autosave-ring slot, for the Game over screen. */
export function newestAutosave(list: readonly SaveSummary[]): SaveSummary | null {
  return newestSave(list.filter((s) => s.slot.startsWith('auto-')));
}

export interface RankChange { dir: 'up' | 'down' | 'same' | 'new'; by: number }

/** Rank change from the previous day end (rank 1 is best, so a lower number is an improvement). */
export function rankChange(rank: number, prevRank: number | null): RankChange {
  if (prevRank === null) return { dir: 'new', by: 0 };
  if (rank < prevRank) return { dir: 'up', by: prevRank - rank };
  if (rank > prevRank) return { dir: 'down', by: rank - prevRank };
  return { dir: 'same', by: 0 };
}

export interface SummaryInput {
  day: number;
  stats: DayStats;
  fundsAfter: number;
  rank?: number;
  prevRank?: number | null;
  playTimeMin?: number;
}

export interface SummaryRow { id: string; label: string; value: string; tone?: 'good' | 'bad' }

/** Net result of the day: income minus costs. */
export function netResult(stats: Pick<DayStats, 'income' | 'costs'>): number {
  return stats.income - stats.costs;
}

/** Average wait in game minutes, "-" when nobody was seen. */
export function formatAvgWait(avgWaitMin: number, seen: number, lang: Lang): string {
  if (seen <= 0 || !Number.isFinite(avgWaitMin)) return '-';
  return formatDuration(avgWaitMin, lang);
}

export function rankChangeText(c: RankChange, t: Translate): string {
  switch (c.dir) {
    case 'up': return `▲ ${t('menu.day.rank.up', { n: c.by })}`;
    case 'down': return `▼ ${t('menu.day.rank.down', { n: c.by })}`;
    case 'same': return `= ${t('menu.day.rank.same')}`;
    default: return t('menu.day.rank.new');
  }
}

/** Rows of the day summary table. */
export function buildSummaryRows(d: SummaryInput, t: Translate, lang: Lang): SummaryRow[] {
  const net = netResult(d.stats);
  const rows: SummaryRow[] = [
    { id: 'treated', label: t('menu.day.treated'), value: String(d.stats.treated) },
    { id: 'died', label: t('menu.day.died'), value: String(d.stats.died), tone: d.stats.died > 0 ? 'bad' : undefined },
    { id: 'walkedOut', label: t('menu.day.walkedOut'), value: String(d.stats.walkedOut), tone: d.stats.walkedOut > 0 ? 'bad' : undefined },
    { id: 'avgWait', label: t('menu.day.avgWait'), value: formatAvgWait(d.stats.avgWaitMin, d.stats.seen, lang) },
    { id: 'income', label: t('menu.day.income'), value: formatMoney(d.stats.income, lang) },
    { id: 'costs', label: t('menu.day.costs'), value: formatMoney(d.stats.costs, lang) },
    { id: 'net', label: t('menu.day.net'), value: formatMoney(net, lang), tone: net >= 0 ? 'good' : 'bad' },
    { id: 'funds', label: t('menu.day.funds'), value: formatMoney(d.fundsAfter, lang) },
  ];
  if (d.rank !== undefined) {
    rows.push({ id: 'rank', label: t('menu.day.rank'), value: `#${d.rank} (${rankChangeText(rankChange(d.rank, d.prevRank ?? null), t)})` });
  }
  if (d.playTimeMin !== undefined) rows.push({ id: 'playTime', label: t('menu.day.playTime'), value: formatDuration(d.playTimeMin, lang) });
  return rows;
}

/** League rows for the victory screen, sorted by rank. */
export function leagueRows(league: readonly LeagueEntry[]): LeagueEntry[] {
  return [...league].sort((a, b) => a.rank - b.rank);
}
