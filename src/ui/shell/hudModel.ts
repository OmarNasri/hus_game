/** Pure mapping from a WorldSnapshot to the strings and levels the top bar shows. */
import type { Lang, Speed, Translate, WorldSnapshot } from '../../engine/contracts';
import { formatClock, formatMoney, formatNumber, formatPct } from '../i18n/format';

/** Strain levels from the GDD (section 4.4): amber at 60, red at 85. */
export const STRAIN_WARN_AT = 60;
export const STRAIN_CRITICAL_AT = 85;

export type StrainLevel = 'ok' | 'warn' | 'critical';

export function strainLevel(strain: number): StrainLevel {
  if (strain >= STRAIN_CRITICAL_AT) return 'critical';
  if (strain >= STRAIN_WARN_AT) return 'warn';
  return 'ok';
}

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
}

export function buildHud(s: WorldSnapshot, t: Translate, lang: Lang): HudModel {
  const strain = Math.max(0, Math.min(100, s.strain));
  const level = strainLevel(strain);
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
  };
}

/** Raw values that decide whether the HUD needs rebuilding (cheap per-frame check). */
export function hudSignature(s: WorldSnapshot): readonly (string | number)[] {
  return [s.hospitalName, s.time.day, Math.floor(s.time.minuteOfDay), Math.round(s.funds), s.supplies, Math.round(s.reputation), Math.round(s.strain), s.speed];
}

export function sameSignature(a: readonly (string | number)[] | null, b: readonly (string | number)[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
