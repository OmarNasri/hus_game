/** Locale-aware number, money, clock, percentage and duration formatting. Pure; no Intl dependency so output is identical everywhere. */
import type { Lang } from '../../engine/contracts';

const NBSP = '\u00a0';
const MINUS = '\u2212';

function groupDigits(intPart: string, sep: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** Format a number with grouping and `digits` decimals (fi: "1 234,5", en: "1,234.5"). */
export function formatNumber(n: number, lang: Lang, digits = 0): string {
  const neg = n < 0 && Math.abs(n) >= 0.5 * 10 ** -digits;
  const fixed = Math.abs(n).toFixed(digits);
  const [i = '0', f] = fixed.split('.');
  const body = lang === 'fi' ? groupDigits(i, NBSP) + (f ? `,${f}` : '') : groupDigits(i, ',') + (f ? `.${f}` : '');
  return neg ? (lang === 'fi' ? MINUS : '-') + body : body;
}

/** Whole euros. fi: `1 234 €`, en: `€1,234`; negatives get a minus sign. */
export function formatMoney(eur: number, lang: Lang): string {
  const rounded = Math.round(eur);
  const abs = formatNumber(Math.abs(rounded), lang, 0);
  const sign = rounded < 0 ? (lang === 'fi' ? MINUS : '-') : '';
  return lang === 'fi' ? `${sign}${abs}${NBSP}€` : `${sign}€${abs}`;
}

/** 24 h clock `HH:MM` from minutes since midnight (wraps). */
export function formatClock(minuteOfDay: number): string {
  const m = ((Math.floor(minuteOfDay) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Percent from a 0..100 value. fi: `45 %`, en: `45%`. */
export function formatPct(value: number, lang: Lang, digits = 0): string {
  const n = formatNumber(value, lang, digits);
  return lang === 'fi' ? `${n}${NBSP}%` : `${n}%`;
}

/** Minutes to "12 h 40 min" (en) or "12 t 40 min" (fi). Zero parts are dropped; under an hour is "40 min". */
export function formatDuration(minutes: number, lang: Lang): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hUnit = lang === 'fi' ? 't' : 'h';
  if (h === 0) return `${m}${NBSP}min`;
  if (m === 0) return `${h}${NBSP}${hUnit}`;
  return `${h}${NBSP}${hUnit}${NBSP}${m}${NBSP}min`;
}
