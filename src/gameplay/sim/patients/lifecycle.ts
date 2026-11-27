/** Patient lifecycle rules as pure functions on SimState (decay, finishing, admission ordering, seen stats). */
import type { Acuity, ConditionConfig, GameConfig, Policy } from '../../../engine/contracts';
import type { PatientRec, SimState } from '../core/state';

/** Tolerance for float comparisons of game minutes and stability. */
export const EPS = 1e-9;

/** Module-private state (state.ext['patients']). */
export interface PatientsExt {
  /** care targets (game minutes) cached from SimConfig so markSeen(state, patient) needs no cfg */
  careTarget: Record<'1' | '2' | '3', number>;
  /** ids already counted as seen (pruned to live patients) */
  seenIds: number[];
}

export function ensureExt(state: SimState, cfg: GameConfig): PatientsExt {
  let e = state.ext['patients'] as PatientsExt | undefined;
  if (!e) { e = { careTarget: { ...cfg.sim.careTargetMinByAcuity }, seenIds: [] }; state.ext['patients'] = e; }
  return e;
}

/** Waiting, not yet admitted. */
export function isWaitingUnadmitted(p: PatientRec): boolean { return p.finishedTick === null && p.phase === 'waiting' && p.stepIndex < 0; }
/** Admitted and queued for step 0 (still decays at half rate). */
export function isAdmittedQueued(p: PatientRec): boolean { return p.finishedTick === null && p.phase === 'waiting' && p.stepIndex === 0; }

/** Marks a patient admitted (queue for step 0). Returns false if not admittable. */
export function admitPatient(state: SimState, p: PatientRec): boolean {
  if (!isWaitingUnadmitted(p)) return false;
  p.stepIndex = 0;
  // frees the waiting seat (arrivals sets slotId and slot.occupantId for seated patients)
  if (p.slotId !== null) {
    const s = state.slots.find((x) => x.id === p.slotId);
    if (s && s.occupantId === p.id) s.occupantId = null;
    p.slotId = null;
  }
  return true;
}

/** Stability points lost this tick: decayPerMin * minutesPerTick, halved while admitted and queued. */
export function decayAmount(cond: ConditionConfig, p: PatientRec, minutesPerTick: number): number {
  const rate = cond.decayPerMinByAcuity[String(p.acuity) as '1' | '2' | '3'];
  return rate * minutesPerTick * (isAdmittedQueued(p) ? 0.5 : 1);
}

/** What happens at stability 0 for this patient. */
export function zeroOutcome(cond: ConditionConfig | undefined, acuity: Acuity): 'died' | 'walkedOut' {
  if (acuity === 3 && cond?.walkoutAtZero === true) return 'walkedOut';
  return 'died';
}

/** Admission ordering. fifo: longest wait, then id. acuity: lowest acuity number, then longest wait, then id. */
export function admissionOrder(policy: Policy, list: PatientRec[]): PatientRec[] {
  const byWait = (a: PatientRec, b: PatientRec): number => (b.waitedMin - a.waitedMin) || (a.id - b.id);
  const out = list.slice();
  if (policy === 'fifo') out.sort(byWait);
  else if (policy === 'acuity') out.sort((a, b) => (a.acuity - b.acuity) || byWait(a, b));
  return out;
}

/** Releases the patient's slot and staff links (used when finishing). */
export function releaseLinks(state: SimState, p: PatientRec): void {
  if (p.slotId !== null) {
    const s = state.slots.find((x) => x.id === p.slotId);
    if (s && s.occupantId === p.id) s.occupantId = null;
    p.slotId = null;
  }
  p.staffIds = [];
}

/**
 * Whether the first step of `cond` could start now: a free unlocked slot of its kind and enough idle staff in its zone,
 * beyond what already-admitted queued patients (`reservedSlots`, `reservedStaff`) will take. On success the
 * reservation is added.
 */
export function canStartFirstStep(
  state: SimState, cond: ConditionConfig, reservedSlots: Map<string, number>, reservedStaff: Map<string, number>,
): boolean {
  const step = cond.steps[0];
  if (!step) return false;
  let free = 0;
  for (const s of state.slots) if (s.kind === step.slotKind && !s.locked && s.occupantId === null) free++;
  if (free - (reservedSlots.get(step.slotKind) ?? 0) < 1) return false;
  const keys: [string, number][] = [];
  const needByKey = new Map<string, number>();
  for (const req of step.staff) {
    const key = `${step.zone}|${req.role}|${req.specialty ?? ''}`;
    needByKey.set(key, (needByKey.get(key) ?? 0) + req.count);
  }
  for (const [key, need] of needByKey) {
    const [zone, role, spec] = key.split('|') as [string, string, string];
    let idle = 0;
    for (const st of state.staff) {
      if (st.state === 'idle' && st.post === zone && st.role === role && (spec === '' || st.specialty === spec)) idle++;
    }
    if (idle - (reservedStaff.get(key) ?? 0) < need) return false;
    keys.push([key, need]);
  }
  reservedSlots.set(step.slotKind, (reservedSlots.get(step.slotKind) ?? 0) + 1);
  for (const [key, need] of keys) reservedStaff.set(key, (reservedStaff.get(key) ?? 0) + need);
  return true;
}

/** Adds the demand of an already admitted, queued patient to the reservation maps. */
export function reserveFor(cond: ConditionConfig | undefined, reservedSlots: Map<string, number>, reservedStaff: Map<string, number>): void {
  const step = cond?.steps[0];
  if (!step) return;
  reservedSlots.set(step.slotKind, (reservedSlots.get(step.slotKind) ?? 0) + 1);
  for (const req of step.staff) {
    const key = `${step.zone}|${req.role}|${req.specialty ?? ''}`;
    reservedStaff.set(key, (reservedStaff.get(key) ?? 0) + req.count);
  }
}

/**
 * Counts a patient as seen (first treatment step starts). Called once per patient by the treatment module (T-014).
 * In time when waitedMin <= careTargetMinByAcuity[acuity] (exactly at target counts). Updates dayStats.seen,
 * seenInTime and the running avgWaitMin (mean wait at first step over seen patients). Idempotent per patient.
 */
export function markSeen(state: SimState, p: PatientRec): boolean {
  const ext = state.ext['patients'] as PatientsExt | undefined;
  if (!ext) throw new Error('module state missing: patients');
  if (ext.seenIds.includes(p.id)) return false;
  ext.seenIds.push(p.id);
  const d = state.dayStats;
  d.seen++;
  if (p.waitedMin <= ext.careTarget[String(p.acuity) as '1' | '2' | '3'] + EPS) d.seenInTime++;
  d.avgWaitMin += (p.waitedMin - d.avgWaitMin) / d.seen;
  return true;
}
