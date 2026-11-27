/** Staffing module (order 60): fatigue, forced and voluntary rest, reassignment, call-in. See ARCHITECTURE section 6. */
import type { Command, CommandResult, EntityId, GameConfig, Role, Zone } from '../../../engine/contracts';
import type { ModuleContext, SimModule } from '../core/module';
import { getExt } from '../core/state';
import type { SimState, StaffRec } from '../core/state';
import { advanceFatigue, callInPrice, coveredBeds, validPosts } from './rules';

export const STAFFING_ID = 'staffing';
const EPS = 1e-9;

/** Module-private serialisable state. */
export interface StaffingExt {
  /** reassignments in progress */
  moves: { staffId: EntityId; post: Zone; remainingMin: number }[];
  /** rests in progress; remainingMin null = until fatigue is 0 (voluntary) */
  rests: { staffId: EntityId; remainingMin: number | null; forced: boolean }[];
  /** called-in staff on their way */
  callIns: { role: Role; remainingMin: number }[];
}

const ext = (state: SimState): StaffingExt => getExt<StaffingExt>(state, STAFFING_ID);
const fail = (reason: NonNullable<CommandResult['reason']>): CommandResult => ({ ok: false, reason });
const findStaff = (state: SimState, id: EntityId): StaffRec | undefined => state.staff.find((s) => s.id === id);

function makeStaff(state: SimState, cfg: GameConfig, ctx: ModuleContext, role: Role, post: Zone, temporary: boolean): StaffRec {
  const pool = cfg.staff.namePool;
  const rec: StaffRec = {
    id: state.nextEntityId++, name: pool.length ? ctx.rng.pick(pool) : `Staff ${state.nextEntityId}`, role, post,
    state: 'idle', fatigue: 0, patientId: null, temporary,
    shiftEndsInMin: temporary ? cfg.staff.callInDurationMin : null, skillLevel: 1, specialty: null,
    wagePerDay: cfg.staff.wagePerDayByRole[role], trainingEndsDay: null,
  };
  state.staff.push(rec);
  return rec;
}

/** Post of a called-in role: the first start post of that role, else emergency. */
function defaultPost(cfg: GameConfig, role: Role): Zone {
  return cfg.staff.startStaff.find((s) => s.role === role)?.post ?? 'emergency';
}

function startRest(state: SimState, s: StaffRec, forced: boolean, forcedMin: number): void {
  s.state = 'resting';
  s.patientId = null;
  const e = ext(state);
  e.rests = e.rests.filter((r) => r.staffId !== s.id);
  e.rests.push({ staffId: s.id, remainingMin: forced ? forcedMin : null, forced });
}

/** Number of staff at 100 fatigue or in a forced rest. Strain (T-016) uses this. */
export function exhaustedCount(state: SimState): number {
  const forced = new Set(ext(state).rests.filter((r) => r.forced).map((r) => r.staffId));
  return state.staff.filter((s) => s.fatigue >= 100 - EPS || forced.has(s.id)).length;
}

/** True while the staff member is in a forced rest. */
export function isForcedRest(state: SimState, staffId: EntityId): boolean {
  return ext(state).rests.some((r) => r.staffId === staffId && r.forced);
}

export const simModule: SimModule = {
  id: STAFFING_ID,
  order: 60,
  commands: ['setPost', 'restStaff', 'callInStaff'],

  init(state) {
    state.ext[STAFFING_ID] = { moves: [], rests: [], callIns: [] } satisfies StaffingExt;
  },

  newGame(ctx) {
    const { state, cfg } = ctx;
    for (const g of cfg.staff.startStaff) for (let i = 0; i < g.count; i++) makeStaff(state, cfg, ctx, g.role, g.post, false);
  },

  validateCommand(cmd: Command, ctx: ModuleContext): CommandResult {
    const { state, cfg } = ctx;
    if (cmd.type === 'callInStaff') {
      if (!(cmd.role in cfg.staff.callInCostByRole)) return fail('notAllowed');
      return state.funds >= callInPrice(state, cfg, cmd.role) ? { ok: true } : fail('insufficientFunds');
    }
    if (cmd.type !== 'setPost' && cmd.type !== 'restStaff') return fail('invalidState');
    const s = findStaff(state, cmd.staffId);
    if (!s) return fail('unknownEntity');
    if (s.state !== 'idle') return fail('invalidState');
    if (cmd.type === 'setPost') {
      if (!validPosts(cfg).has(cmd.post)) return fail('notAllowed');
      if (cmd.post === s.post) return fail('invalidState');
    }
    return { ok: true };
  },

  applyCommand(cmd, ctx) {
    const { state, cfg } = ctx;
    const e = ext(state);
    if (cmd.type === 'callInStaff') {
      const price = callInPrice(state, cfg, cmd.role);
      state.funds -= price;
      state.dayStats.costs += price;
      e.callIns.push({ role: cmd.role, remainingMin: cfg.staff.callInDelayMin });
    } else if (cmd.type === 'setPost') {
      const s = findStaff(state, cmd.staffId)!;
      s.state = 'moving';
      e.moves.push({ staffId: s.id, post: cmd.post, remainingMin: cfg.sim.reassignMin });
    } else if (cmd.type === 'restStaff') {
      startRest(state, findStaff(state, cmd.staffId)!, false, cfg.staff.forcedRestMin);
    }
  },

  run(ctx) {
    const { state, cfg, events } = ctx;
    const dtMin = cfg.sim.minutesPerTick;
    const e = ext(state);

    // 1. reassignments
    for (const m of e.moves) m.remainingMin -= dtMin;
    for (const m of e.moves) {
      if (m.remainingMin > EPS) continue;
      const s = findStaff(state, m.staffId);
      if (s && s.state === 'moving') { s.post = m.post; s.state = 'idle'; }
    }
    e.moves = e.moves.filter((m) => m.remainingMin > EPS && findStaff(state, m.staffId));

    // 2. fatigue (before state changes of this tick, so rates follow the state treatment left)
    for (const s of state.staff) {
      if (s.state === 'training' || s.state === 'offShift' || s.state === 'moving') continue;
      s.fatigue = advanceFatigue(state, cfg, s, dtMin);
    }

    // 3. rests: forced rest at 100, then progress and finish
    for (const s of state.staff) {
      if ((s.state === 'busy' || s.state === 'idle') && s.fatigue >= 100 - EPS) startRest(state, s, true, cfg.staff.forcedRestMin);
    }
    for (const r of e.rests) if (r.remainingMin !== null) r.remainingMin -= dtMin;
    for (const r of e.rests) {
      const s = findStaff(state, r.staffId);
      if (!s || s.state !== 'resting') continue;
      const done = r.remainingMin === null ? s.fatigue <= EPS : r.remainingMin <= EPS;
      if (done) s.state = 'idle';
    }
    e.rests = e.rests.filter((r) => findStaff(state, r.staffId)?.state === 'resting');

    // 4. call-ins arrive
    for (const c of e.callIns) c.remainingMin -= dtMin;
    for (const c of e.callIns) {
      if (c.remainingMin > EPS) continue;
      const s = makeStaff(state, cfg, ctx, c.role, defaultPost(cfg, c.role), true);
      events.emit({ type: 'staffCalledIn', staffId: s.id });
    }
    e.callIns = e.callIns.filter((c) => c.remainingMin > EPS);

    // 5. temporary staff: shift countdown; leave once not busy
    for (const s of state.staff.slice()) {
      if (!s.temporary || s.shiftEndsInMin === null) continue;
      s.shiftEndsInMin = Math.max(0, s.shiftEndsInMin - dtMin);
      if (s.shiftEndsInMin > EPS || s.state === 'busy') continue;
      state.staff.splice(state.staff.indexOf(s), 1);
      e.moves = e.moves.filter((m) => m.staffId !== s.id);
      e.rests = e.rests.filter((r) => r.staffId !== s.id);
      events.emit({ type: 'staffLeft', staffId: s.id });
    }

    // 6. cache coverage on the slot records
    const cov = coveredBeds(state, cfg);
    for (const sl of state.slots) sl.covered = sl.kind === 'bed' && cov.has(sl.id);
  },

  decorateSnapshot(snap, state, cfg) {
    const cov = coveredBeds(state, cfg);
    snap.slots = state.slots.map((s) => ({ ...s, covered: s.kind === 'bed' && cov.has(s.id) }));
    snap.staff = state.staff.map((s) => ({
      id: s.id, name: s.name, role: s.role, post: s.post, state: s.state, fatigue: s.fatigue, patientId: s.patientId,
      temporary: s.temporary, shiftEndsInMin: s.shiftEndsInMin, skillLevel: s.skillLevel, specialty: s.specialty,
      wagePerDay: s.wagePerDay, trainingEndsDay: s.trainingEndsDay,
    }));
  },
};

export { findIdle, coveredBeds, bedsPerNurse, fatigueSpeed, isFatigueSlowed } from './rules';
