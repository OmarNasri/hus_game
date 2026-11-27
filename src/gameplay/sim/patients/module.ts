/** Patients module (order 40): waiting time, stability decay, deaths and walkouts, admit command, admission policy. */
import type { Command, CommandResult } from '../../../engine/contracts';
import type { ModuleContext, SimModule } from '../core/module';
import type { PatientRec } from '../core/state';
import {
  admissionOrder, admitPatient, canStartFirstStep, decayAmount, ensureExt, isAdmittedQueued, isWaitingUnadmitted, releaseLinks,
  reserveFor, zeroOutcome,
} from './lifecycle';

export { markSeen } from './lifecycle';
export type { PatientsExt } from './lifecycle';

const ORDER = 40;

function finish(ctx: ModuleContext, p: PatientRec, outcome: 'died' | 'walkedOut'): void {
  const { state, cfg, events } = ctx;
  p.phase = outcome;
  p.stability = 0;
  p.finishedTick = ctx.tick;
  releaseLinks(state, p);
  const loss = outcome === 'died' ? cfg.economy.reputationLossPerDeath : cfg.economy.reputationLossPerWalkout;
  state.reputation = Math.min(100, Math.max(0, state.reputation - loss));
  if (outcome === 'died') { state.dayStats.died++; events.emit({ type: 'patientDied', patientId: p.id }); }
  else { state.dayStats.walkedOut++; events.emit({ type: 'patientWalkedOut', patientId: p.id }); }
}

function validate(cmd: Command, ctx: ModuleContext): CommandResult {
  if (cmd.type !== 'admit') return { ok: false, reason: 'invalidState' };
  const p = ctx.state.patients.find((x) => x.id === cmd.patientId);
  if (!p) return { ok: false, reason: 'unknownEntity' };
  return isWaitingUnadmitted(p) ? { ok: true } : { ok: false, reason: 'invalidState' };
}

export const simModule: SimModule = {
  id: 'patients',
  order: ORDER,
  commands: ['admit'],
  init(state, cfg) { ensureExt(state, cfg); },
  validateCommand: validate,
  applyCommand(cmd, ctx) {
    if (cmd.type !== 'admit') return;
    const p = ctx.state.patients.find((x) => x.id === cmd.patientId);
    if (p && admitPatient(ctx.state, p)) ctx.events.emit({ type: 'patientAdmitted', patientId: p.id });
  },
  run(ctx) {
    const { state, cfg } = ctx;
    const ext = ensureExt(state, cfg);
    ext.careTarget = { ...cfg.sim.careTargetMinByAcuity };
    const mpt = cfg.sim.minutesPerTick;
    const condById = new Map(cfg.conditions.map((c) => [c.id, c]));

    // waiting time and decay (only patients in the waiting phase, admitted or not)
    for (const p of state.patients) {
      if (p.finishedTick !== null || p.phase !== 'waiting') continue;
      p.waitedMin += mpt;
      const cond = condById.get(p.conditionId);
      if (!cond) continue;
      p.stability = Math.max(0, p.stability - decayAmount(cond, p, mpt));
      if (p.stability <= 0) finish(ctx, p, zeroOutcome(cond, p.acuity));
    }

    // keep the seen-id list bounded to live patients
    if (ext.seenIds.length > 0 && ctx.tick % 50 === 0) {
      const live = new Set(state.patients.map((p) => p.id));
      ext.seenIds = ext.seenIds.filter((id) => live.has(id));
    }

    // auto admission
    if (state.policy === 'manual') return;
    const reservedSlots = new Map<string, number>();
    const reservedStaff = new Map<string, number>();
    const candidates: PatientRec[] = [];
    for (const p of state.patients) {
      if (isAdmittedQueued(p)) reserveFor(condById.get(p.conditionId), reservedSlots, reservedStaff);
      else if (isWaitingUnadmitted(p)) candidates.push(p);
    }
    if (candidates.length === 0) return;
    for (const p of admissionOrder(state.policy, candidates)) {
      const cond = condById.get(p.conditionId);
      if (cond && canStartFirstStep(state, cond, reservedSlots, reservedStaff) && admitPatient(state, p)) {
        ctx.events.emit({ type: 'patientAdmitted', patientId: p.id });
      }
    }
  },
};
