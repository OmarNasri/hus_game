/**
 * Arrival generator (order 30). A non-homogeneous Poisson process: the module keeps `pendingWork`, an
 * Exp(1) draw of "expected arrivals still to wait for". Each tick subtracts rate(patients/min) x minutesPerTick
 * and a patient spawns whenever it reaches 0, so gaps are exponential and follow the hour curve, tier,
 * reputation and the `arrivalRateMult` modifier. Seats first, then corridor, then turned away.
 * Tier scaling comes only from `TierConfig.arrivalMult` (the old `ArrivalConfig.tierRateMult` key was removed in T-081).
 */
import type { ArrivalConfig, Acuity, ConditionConfig, GameConfig, IRng } from '../../../engine/contracts';
import type { ModuleContext, SimModule } from '../core/module';
import { getMod } from '../core/modifiers';
import { tierConfig } from '../core/tier';
import { getExt } from '../core/state';
import type { PatientRec, SimState } from '../core/state';

/** Module-private serialisable state. */
export interface ArrivalsExt {
  /** remaining Exp(1) work until the next arrival, in expected patients; null before the first draw */
  pendingWork: number | null;
}

const MIN_PER_HOUR = 60;
/** safety bound on spawns in one tick (a runaway modifier must not hang the sim) */
const MAX_SPAWNS_PER_TICK = 50;

/** Piecewise-linear reputation multiplier (points sorted by reputation, clamped at the ends). */
export function reputationMult(points: ArrivalConfig['reputationRateMult'], reputation: number): number {
  if (points.length === 0) return 1;
  const first = points[0]!;
  if (reputation <= first.reputation) return first.mult;
  for (let i = 1; i < points.length; i++) {
    const b = points[i]!;
    if (reputation <= b.reputation) {
      const a = points[i - 1]!;
      const span = b.reputation - a.reputation;
      if (span <= 1e-9) return b.mult;
      return a.mult + ((reputation - a.reputation) / span) * (b.mult - a.mult);
    }
  }
  return points[points.length - 1]!.mult;
}

/** hourCurve multiplier for a minute of the day. */
export function hourMult(curve: readonly number[], minuteOfDay: number): number {
  if (curve.length === 0) return 1;
  const h = Math.min(curve.length - 1, Math.max(0, Math.floor(minuteOfDay / MIN_PER_HOUR)));
  return curve[h]!;
}

/** Current arrival rate in patients per game minute, from every factor. */
export function arrivalRatePerMin(state: SimState, cfg: GameConfig): number {
  const a = cfg.arrivals;
  const minuteOfDay = state.tickOfDay * cfg.sim.minutesPerTick;
  const perHour = a.baseRatePerHour * hourMult(a.hourCurve, minuteOfDay) * tierConfig(state, cfg).arrivalMult
    * reputationMult(a.reputationRateMult, state.reputation) * getMod(state, 'arrivalRateMult');
  return Math.max(0, perHour) / MIN_PER_HOUR;
}

/** Conditions that can arrive at this tier (packs add conditions through config, so nothing is hardcoded). */
export function eligibleConditions(conditions: readonly ConditionConfig[], tier: number): ConditionConfig[] {
  return conditions.filter((c) => c.minTier <= tier && c.weight > 0);
}

/** Weighted condition and uniform acuity from its list. */
export function pickCondition(rng: IRng, conditions: readonly ConditionConfig[], tier: number): { condition: ConditionConfig; acuity: Acuity } | null {
  const pool = eligibleConditions(conditions, tier);
  if (pool.length === 0) return null;
  const condition = rng.weighted(pool.map((c) => ({ item: c, weight: c.weight })));
  return { condition, acuity: rng.pick(condition.acuity) };
}

/** Patients standing in the corridor: waiting, not yet admitted (stepIndex < 0), without a slot. Admitted-queued patients are in care and do not use corridor space. */
export function corridorCount(state: SimState): number {
  let n = 0;
  for (const p of state.patients) if (p.phase === 'waiting' && p.stepIndex < 0 && p.slotId === null && p.finishedTick === null) n++;
  return n;
}

function drawWork(rng: IRng): number {
  return -Math.log(1 - rng.next());
}

function spawn(ctx: ModuleContext): void {
  const { state, cfg, rng, events } = ctx;
  const pick = pickCondition(rng, cfg.conditions, state.tier);
  if (!pick) return;
  const patient: PatientRec = {
    id: state.nextEntityId++, conditionId: pick.condition.id, acuity: pick.acuity, phase: 'waiting', stability: 100,
    waitedMin: 0, stepIndex: -1, stepProgress: 0, slotId: null, staffIds: [], finishedTick: null,
  };
  const seat = state.slots.find((s) => s.kind === 'seat' && !s.locked && s.occupantId === null);
  state.dayStats.arrived++;
  if (seat) {
    seat.occupantId = patient.id;
    patient.slotId = seat.id;
  } else if (corridorCount(state) >= cfg.sim.corridorOverflowCap) {
    // turned away at the door: kept as a finished record so the event id resolves and the renderer can fade it
    patient.phase = 'walkedOut';
    patient.finishedTick = ctx.tick;
    state.dayStats.walkedOut++;
    state.patients.push(patient);
    events.emit({ type: 'patientArrived', patientId: patient.id, acuity: patient.acuity, conditionId: patient.conditionId });
    events.emit({ type: 'patientWalkedOut', patientId: patient.id });
    return;
  }
  state.patients.push(patient);
  events.emit({ type: 'patientArrived', patientId: patient.id, acuity: patient.acuity, conditionId: patient.conditionId });
}

export const simModule: SimModule = {
  id: 'arrivals',
  order: 30,
  init(state) {
    if (state.ext['arrivals'] === undefined) state.ext['arrivals'] = { pendingWork: null } satisfies ArrivalsExt;
  },
  run(ctx) {
    const ext = getExt<ArrivalsExt>(ctx.state, 'arrivals');
    if (ext.pendingWork === null) ext.pendingWork = drawWork(ctx.rng);
    ext.pendingWork -= arrivalRatePerMin(ctx.state, ctx.cfg) * ctx.cfg.sim.minutesPerTick;
    for (let i = 0; i < MAX_SPAWNS_PER_TICK && ext.pendingWork <= 0; i++) {
      spawn(ctx);
      ext.pendingWork += drawWork(ctx.rng);
    }
  },
};
