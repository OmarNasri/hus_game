/** Pure strain rules (GDD 4.4). No state access: inputs are plain numbers so tests can hand-build them. */
import type { Alert, StrainConfig, StrainLevel } from '../../../engine/contracts';

export const EPS = 1e-9;
export const STRAIN_MAX = 100;
/** Debt alert turns critical once funds are below this fraction of the debt limit (a presentation threshold, not a rule). */
export const DEBT_CRITICAL_FRACTION = 0.5;

/** What the strain meter reads each tick. */
export interface StrainInputs {
  /** unadmitted waiting patients (seats and corridor) */
  waiting: number;
  /** usable waiting seats */
  seats: number;
  /** acuity-1 patients waiting longer than the grace period */
  acuity1Overdue: number;
  /** staff at fatigue 100 or in forced rest */
  exhausted: number;
  /** true when a step is blocked only by supplies */
  suppliesBlocked: boolean;
  /** deaths since the previous tick */
  newDeaths: number;
  /** modifier 'strainRateMult' (applies to rises, not to recovery) */
  rateMult: number;
}

/** Strain points gained per game minute (before the multiplier is applied: it is applied here). Never negative. */
export function riseRatePerMin(i: StrainInputs, cfg: StrainConfig): number {
  const over = Math.max(0, i.waiting - i.seats);
  const raw = over * cfg.perWaitingOverCapacity + i.acuity1Overdue * cfg.perAcuity1Waiting + i.exhausted * cfg.perFatiguedStaff
    + (i.suppliesBlocked ? cfg.perSuppliesEmpty : 0);
  return raw * Math.max(0, i.rateMult);
}

/** True when waiting patients are at most half the seats (the recovery condition). */
export function isRecovering(waiting: number, seats: number): boolean {
  return waiting <= seats / 2 + EPS;
}

/** One tick of the meter: returns the new strain, clamped to 0..100. */
export function nextStrain(strain: number, i: StrainInputs, cfg: StrainConfig, minutes: number): number {
  let s = strain + riseRatePerMin(i, cfg) * minutes + i.newDeaths * cfg.deathSpike * Math.max(0, i.rateMult);
  if (isRecovering(i.waiting, i.seats)) s -= cfg.recoveryPerMin * minutes;
  return Math.min(STRAIN_MAX, Math.max(0, s));
}

/** 'critical' from criticalAt, 'warn' from warnAt (both inclusive), else 'ok'. */
export function strainLevel(strain: number, cfg: StrainConfig): StrainLevel {
  if (strain >= cfg.criticalAt) return 'critical';
  if (strain >= cfg.warnAt) return 'warn';
  return 'ok';
}

/** Countdown step: starts at `grace` when strain reaches 100, runs down while it stays there, null when it drops. */
export function nextCountdown(countdown: number | null, strain: number, grace: number, minutes: number): number | null {
  if (strain < STRAIN_MAX - EPS) return null;
  if (countdown === null) return Math.max(0, grace - minutes);
  return Math.max(0, countdown - minutes);
}

export interface AlertInputs {
  strain: number;
  acuity1Overdue: number;
  supplies: number;
  suppliesLowAt: number;
  exhausted: number;
  funds: number;
  debtLimit: number;
}

/** Active alerts by kind, in a fixed order (id equals kind). */
export function computeAlerts(i: AlertInputs, cfg: StrainConfig): Alert[] {
  const out: Alert[] = [];
  if (i.strain >= cfg.criticalAt) out.push({ id: 'strainHigh', kind: 'strainHigh', severity: 'critical' });
  if (i.acuity1Overdue > 0) out.push({ id: 'acuity1Waiting', kind: 'acuity1Waiting', severity: 'critical' });
  if (i.supplies < i.suppliesLowAt) out.push({ id: 'suppliesLow', kind: 'suppliesLow', severity: i.supplies <= EPS ? 'critical' : 'warn' });
  if (i.exhausted > 0) out.push({ id: 'staffExhausted', kind: 'staffExhausted', severity: 'warn' });
  if (i.funds < 0) out.push({ id: 'debt', kind: 'debt', severity: i.funds < -i.debtLimit * DEBT_CRITICAL_FRACTION ? 'critical' : 'warn' });
  return out;
}
