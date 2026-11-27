/** Pure treatment rules: step maths, staff picking, slot picking, ordering. No module state, no events. */
import type { ConditionConfig, GameConfig, StepConfig } from '../../../engine/contracts';
import { getMod } from '../core/modifiers';
import { staffSpeedMult } from '../core/staffMath';
import type { PatientRec, SimState, SlotRec, StaffRec } from '../core/state';
import { fatigueSpeed, findIdle } from '../staffing/rules';

export const EPS = 1e-9;

/** Module-private state (state.ext['treatment']). */
export interface TreatmentExt {
  /** patients whose next step could start (free slot, staff) but lacked supplies during the last run; used by strain */
  supplyBlocked: number;
  /** ward beds occupied but not covered by a nurse during the last run (progress paused) */
  uncoveredBeds: number;
  /** steps started and completed since game start (diagnostics) */
  stepsStarted: number;
  stepsCompleted: number;
}

/** A coverage step occupies a bed and progresses while a ward nurse covers it; its staff entries are not reserved. */
export function isCoverageStep(step: StepConfig): boolean {
  return step.slotKind === 'bed';
}

/**
 * Supply units a step consumes: exactly the configured units. `supplyCostMult` prices supply ORDERS and is owned
 * by the economy module (T-015); it must not also scale consumption (orchestrator decision 2026-11-27).
 */
export function supplyUnits(_state: SimState, step: StepConfig): number {
  return step.supplies > 0 ? step.supplies : 0;
}

/**
 * Step duration in game minutes at neutral staff speed: durationMin x stepDurationMult x stepDurationMult:<slotKind>.
 * getMod of the suffixed id already includes the generic key (core/modifiers.ts), so only the suffixed lookup is used.
 */
export function stepDurationMin(state: SimState, step: StepConfig): number {
  return step.durationMin * getMod(state, `stepDurationMult:${step.slotKind}`);
}

/** Work speed of a team: the slowest member (skill/staffSpeedMult times fatigue). Empty team (coverage step) = 1. */
export function teamSpeed(staff: readonly StaffRec[], cfg: GameConfig): number {
  let v = 1;
  for (const s of staff) v = Math.min(v, staffSpeedMult(s) * fatigueSpeed(s, cfg));
  return Math.max(v, 0.05);
}

/** Progress (0..1) gained in `minutes` of game time at the given team speed. Zero or negative duration completes at once. */
export function stepProgressPerTick(state: SimState, step: StepConfig, speed: number, minutes: number): number {
  const dur = stepDurationMin(state, step);
  if (dur <= EPS) return 1;
  return (minutes * speed) / dur;
}

/** First free, unlocked slot of the kind (slot order), or null. */
export function findFreeSlot(state: SimState, kind: StepConfig['slotKind']): SlotRec | null {
  for (const s of state.slots) if (s.kind === kind && !s.locked && s.occupantId === null) return s;
  return null;
}

/**
 * Picks the staff a step needs (exclusive steps only): per requirement the idle members of its role in the step's zone
 * (and with the specialty when given), least fatigued first, then lowest id. Returns null if any requirement is short.
 */
export function pickStaff(state: SimState, step: StepConfig): StaffRec[] | null {
  const chosen: StaffRec[] = [];
  for (const req of step.staff) {
    const pool = findIdle(state, req.role, step.zone, req.specialty).filter((s) => !chosen.includes(s));
    if (pool.length < req.count) return null;
    pool.sort((a, b) => (a.fatigue - b.fatigue) || (a.id - b.id));
    for (let i = 0; i < req.count; i++) chosen.push(pool[i]!);
  }
  return chosen;
}

/** Number of staff an exclusive step needs. */
export function staffNeeded(step: StepConfig): number {
  let n = 0;
  for (const r of step.staff) n += r.count;
  return n;
}

/** True while every staff member listed on the patient is still busy with this patient at the step's zone. */
export function staffPresent(state: SimState, p: PatientRec, step: StepConfig): boolean {
  if (p.staffIds.length !== staffNeeded(step)) return false;
  for (const id of p.staffIds) {
    const s = state.staff.find((x) => x.id === id);
    if (!s || s.state !== 'busy' || s.patientId !== p.id || s.post !== step.zone) return false;
  }
  return true;
}

/** Reputation factor 0..1: full up to economy.fullRepGainWaitMin of waiting, then shrinking with the wait. */
export function waitFactor(waitedMin: number, fullWaitMin: number): number {
  if (waitedMin <= fullWaitMin || waitedMin <= EPS) return 1;
  return fullWaitMin / waitedMin;
}

/** Income and reputation of discharging a patient of `cond` (income rounded to whole euros). */
export function dischargeReward(state: SimState, cfg: GameConfig, cond: ConditionConfig, p: PatientRec): { income: number; reputation: number } {
  const income = Math.round(cond.income * getMod(state, 'incomeMult'));
  const reputation = cond.reputationGain * waitFactor(p.waitedMin, cfg.economy.fullRepGainWaitMin) * getMod(state, 'reputationGainMult');
  return { income, reputation };
}

/** A patient whose next step has no slot yet: admitted and queued for step 0, or between steps (recovering, no slot). */
export function isPending(p: PatientRec): boolean {
  if (p.finishedTick !== null || p.slotId !== null) return false;
  return (p.phase === 'waiting' && p.stepIndex === 0) || (p.phase === 'recovering' && p.stepIndex > 0);
}

/** Start order: patients between steps first, then lowest acuity number, longest wait, lowest id. */
export function pendingOrder(list: PatientRec[]): PatientRec[] {
  return list.slice().sort((a, b) =>
    ((a.stepIndex > 0 ? 0 : 1) - (b.stepIndex > 0 ? 0 : 1)) || (a.acuity - b.acuity) || (b.waitedMin - a.waitedMin) || (a.id - b.id));
}
