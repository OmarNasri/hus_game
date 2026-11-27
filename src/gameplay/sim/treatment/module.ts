/**
 * Treatment module (order 50): starts steps for admitted patients, advances them, frees resources and discharges.
 * Generic over SlotKind, Zone and Role: all behaviour comes from ConditionConfig steps.
 */
import type { ConditionConfig, GameConfig, StepConfig } from '../../../engine/contracts';
import { SimRestoreError } from '../core/errors';
import type { ModuleContext, SimModule } from '../core/module';
import type { PatientRec, SimState } from '../core/state';
import { coveredBeds } from '../staffing/rules';
import { markSeen } from '../patients/module';
import {
  dischargeReward, findFreeSlot, isCoverageStep, isPending, pendingOrder, pickStaff, staffPresent, stepProgressPerTick, supplyUnits, teamSpeed, EPS,
} from './rules';
import type { TreatmentExt } from './rules';

export type { TreatmentExt } from './rules';
export const TREATMENT_ID = 'treatment';
const ORDER = 50;

function defaults(): TreatmentExt { return { supplyBlocked: 0, uncoveredBeds: 0, stepsStarted: 0, stepsCompleted: 0 }; }

/** Returns state.ext.treatment, creating it if absent and raising a clear error when its shape is malformed. */
export function ensureExt(state: SimState): TreatmentExt {
  const e = state.ext[TREATMENT_ID] as Partial<TreatmentExt> | undefined;
  if (e === undefined) { const d = defaults(); state.ext[TREATMENT_ID] = d; return d; }
  if (typeof e !== 'object' || e === null || Array.isArray(e)) throw new SimRestoreError('corrupt', 'treatment state must be an object');
  for (const k of Object.keys(defaults()) as (keyof TreatmentExt)[]) {
    const v = e[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new SimRestoreError('corrupt', `treatment state field '${k}' must be a non-negative number`);
  }
  return e as TreatmentExt;
}

/** True when some patient could start a step (slot and staff free) but supplies are short. For strain (T-016). */
export function isSupplyBlocked(state: SimState): boolean {
  const e = state.ext[TREATMENT_ID] as TreatmentExt | undefined;
  return !!e && e.supplyBlocked > 0;
}

/** Number of patients currently blocked on supplies (last run). */
export function supplyBlockedCount(state: SimState): number {
  const e = state.ext[TREATMENT_ID] as TreatmentExt | undefined;
  return e ? e.supplyBlocked : 0;
}

function releaseStaff(state: SimState, p: PatientRec): void {
  for (const id of p.staffIds) {
    const s = state.staff.find((x) => x.id === id);
    if (s && s.state === 'busy' && s.patientId === p.id) { s.state = 'idle'; s.patientId = null; }
  }
  p.staffIds = [];
}

function freeSlot(state: SimState, p: PatientRec): string {
  const id = p.slotId ?? '';
  const s = state.slots.find((x) => x.id === p.slotId);
  if (s && s.occupantId === p.id) s.occupantId = null;
  p.slotId = null;
  return id;
}

function clamp(v: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, v)); }

function completeStep(ctx: ModuleContext, ext: TreatmentExt, p: PatientRec, cond: ConditionConfig): void {
  const { state, cfg, events } = ctx;
  releaseStaff(state, p);
  const slotId = freeSlot(state, p);
  ext.stepsCompleted++;
  events.emit({ type: 'stepCompleted', patientId: p.id, stepIndex: p.stepIndex, slotId });
  if (p.stepIndex >= cond.steps.length - 1) {
    const r = dischargeReward(state, cfg, cond, p);
    p.phase = 'discharged';
    p.stepProgress = 1;
    p.finishedTick = ctx.tick;
    state.funds += r.income;
    state.dayStats.income += r.income;
    state.dayStats.treated++;
    state.reputation = clamp(state.reputation + r.reputation, 0, 100);
    events.emit({ type: 'patientDischarged', patientId: p.id, income: r.income });
  } else {
    p.stepIndex++;
    p.stepProgress = 0;
    p.phase = 'recovering'; // between steps without a slot until the next step can start
  }
}

/** Tries to start step `p.stepIndex`. Returns true if started. */
function tryStart(ctx: ModuleContext, ext: TreatmentExt, p: PatientRec, step: StepConfig): boolean {
  const { state, events } = ctx;
  const slot = findFreeSlot(state, step.slotKind);
  if (!slot) return false;
  const coverage = isCoverageStep(step);
  const staff = coverage ? [] : pickStaff(state, step);
  if (!staff) return false;
  const units = supplyUnits(state, step);
  if (state.supplies + EPS < units) { ext.supplyBlocked++; return false; }
  state.supplies -= units;
  slot.occupantId = p.id;
  p.slotId = slot.id;
  for (const s of staff) { s.state = 'busy'; s.patientId = p.id; }
  p.staffIds = staff.map((s) => s.id);
  p.stepProgress = 0;
  p.phase = coverage ? 'recovering' : 'treating';
  if (p.stepIndex === 0) markSeen(state, p);
  ext.stepsStarted++;
  events.emit({ type: 'stepStarted', patientId: p.id, stepIndex: p.stepIndex, slotId: slot.id });
  return true;
}

function releaseOrphans(state: SimState): void {
  const live = new Map<number, PatientRec>();
  for (const p of state.patients) live.set(p.id, p);
  for (const s of state.staff) {
    if (s.state !== 'busy' || s.patientId === null) continue;
    const p = live.get(s.patientId);
    if (!p || p.finishedTick !== null) { s.state = 'idle'; s.patientId = null; }
  }
}

function run(ctx: ModuleContext): void {
  const { state, cfg } = ctx;
  const ext = ensureExt(state);
  const mpt = cfg.sim.minutesPerTick;
  const condById = new Map(cfg.conditions.map((c) => [c.id, c]));
  ext.supplyBlocked = 0;
  releaseOrphans(state);
  const covered = coveredBeds(state, cfg);
  let uncovered = 0;

  // 1. progress active steps
  for (const p of state.patients) {
    if (p.finishedTick !== null || p.slotId === null) continue;
    if (p.phase !== 'treating' && p.phase !== 'recovering') continue;
    const cond = condById.get(p.conditionId);
    const step = cond?.steps[p.stepIndex];
    if (!cond || !step) continue;
    let speed = 1;
    if (isCoverageStep(step)) {
      if (!covered.has(p.slotId)) { uncovered++; continue; }
    } else {
      if (!staffPresent(state, p, step)) {
        releaseStaff(state, p); // pause: give back the remaining staff, then try to re-acquire a full team
        const team = pickStaff(state, step);
        if (!team) continue;
        for (const s of team) { s.state = 'busy'; s.patientId = p.id; }
        p.staffIds = team.map((s) => s.id);
      }
      speed = teamSpeed(p.staffIds.map((id) => state.staff.find((s) => s.id === id)!), cfg);
    }
    p.stepProgress = Math.min(1, p.stepProgress + stepProgressPerTick(state, step, speed, mpt));
    if (p.stepProgress >= 1 - EPS) completeStep(ctx, ext, p, cond);
  }
  ext.uncoveredBeds = uncovered;

  // 2. start next steps (admitted-queued and between steps)
  const pending = state.patients.filter(isPending);
  if (pending.length > 0) {
    for (const p of pendingOrder(pending)) {
      const step = condById.get(p.conditionId)?.steps[p.stepIndex];
      if (step) tryStart(ctx, ext, p, step);
    }
  }
}

export const simModule: SimModule = {
  id: TREATMENT_ID,
  order: ORDER,
  init(state: SimState, _cfg: GameConfig) { ensureExt(state); },
  run,
  decorateSnapshot() { /* nothing to add: patients, staff and slots are already in the base snapshot */ },
};
