/** Pure mapping from a WorldSnapshot to the strings and levels the top bar shows. */
import type { Lang, Speed, StrainLevel, Translate, WorldSnapshot } from '../../engine/contracts';
import { formatClock, formatDuration, formatMoney, formatNumber, formatPct } from '../i18n/format';

export interface HudModel {
  name: string;
  day: string;
  clock: string;
  funds: string;
  fundsNegative: boolean;
  supplies: string;
  reputation: string;
  strainText: string;
  /** 0..100, for the bar width */
  strainPct: number;
  strainLevel: StrainLevel;
  /** word for the level, so the state never relies on colour alone */
  strainLabel: string;
  speed: Speed;
  /** formatted time until collapse while strain is 100, otherwise null */
  collapseIn: string | null;
}

export function buildHud(s: WorldSnapshot, t: Translate, lang: Lang): HudModel {
  const strain = Math.max(0, Math.min(100, s.strain));
  // The band comes from the sim (thresholds live in config/strain.json); the UI never decides it.
  const level: StrainLevel = s.strainLevel ?? 'ok';
  return {
    name: s.hospitalName || t('common.defaultHospitalName'),
    day: t('hud.day', { day: s.time.day }),
    clock: formatClock(s.time.minuteOfDay),
    funds: formatMoney(s.funds, lang),
    fundsNegative: s.funds < 0,
    supplies: formatNumber(s.supplies, lang),
    reputation: formatNumber(Math.round(s.reputation), lang),
    strainText: formatPct(strain, lang),
    strainPct: strain,
    strainLevel: level,
    strainLabel: t(`hud.strain.${level}`),
    speed: s.speed,
    collapseIn: s.collapseCountdownMin == null ? null : formatDuration(Math.max(0, Math.ceil(s.collapseCountdownMin)), lang),
  };
}

/** Raw values that decide whether the HUD needs rebuilding (cheap per-frame check). */
export function hudSignature(s: WorldSnapshot): readonly (string | number)[] {
  return [s.hospitalName, s.time.day, Math.floor(s.time.minuteOfDay), Math.round(s.funds), s.supplies, Math.round(s.reputation), Math.round(s.strain), s.speed, s.strainLevel ?? 'ok', s.collapseCountdownMin == null ? -1 : Math.ceil(s.collapseCountdownMin)];
}

export function sameSignature(a: readonly (string | number)[] | null, b: readonly (string | number)[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
