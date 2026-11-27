/** Strain module (order 80): strain meter, alerts, collapse check (GDD 4.4, ARCHITECTURE section 6). */
import type { Alert, GameConfig } from '../../../engine/contracts';
import { SimRestoreError } from '../core/errors';
import { getMod } from '../core/modifiers';
import type { ModuleContext, SimModule } from '../core/module';
import type { MutableSnapshot } from '../core/snapshot';
import type { SimState } from '../core/state';
import { tierConfig } from '../core/tier';
import { corridorCount } from '../arrivals/module';
import { exhaustedCount } from '../staffing/module';
import { isSupplyBlocked } from '../treatment/module';
import { computeAlerts, EPS, nextCountdown, nextStrain, strainLevel } from './rules';
import type { AlertInputs, StrainInputs } from './rules';

export * from './rules';
export const STRAIN_ID = 'strain';
const ORDER = 80;

/** Module-private serialisable state. */
export interface StrainExt {
  /** dayStats.died seen on the previous tick, to detect new deaths across the daily stats reset */
  lastDied: number;
  /** active alerts by kind (id equals kind) -> severity */
  alerts: Record<string, 'info' | 'warn' | 'critical'>;
}

const KINDS = ['strainHigh', 'acuity1Waiting', 'suppliesLow', 'staffExhausted', 'debt'];
const SEVERITIES = ['info', 'warn', 'critical'];

function defaults(): StrainExt { return { lastDied: 0, alerts: {} }; }

/** Returns state.ext.strain, creating it if absent and raising SimRestoreError('corrupt') on a malformed shape. */
export function ensureExt(state: SimState): StrainExt {
  const e = state.ext[STRAIN_ID] as Partial<StrainExt> | undefined;
  if (e === undefined) { const d = defaults(); state.ext[STRAIN_ID] = d; return d; }
  if (typeof e !== 'object' || e === null || Array.isArray(e)) throw new SimRestoreError('corrupt', 'strain state must be an object');
  if (typeof e.lastDied !== 'number' || !Number.isFinite(e.lastDied) || e.lastDied < 0) throw new SimRestoreError('corrupt', "strain state field 'lastDied' must be a non-negative number");
  const a = e.alerts;
  if (typeof a !== 'object' || a === null || Array.isArray(a)) throw new SimRestoreError('corrupt', "strain state field 'alerts' must be an object");
  for (const [k, v] of Object.entries(a)) {
    if (!KINDS.includes(k) || typeof v !== 'string' || !SEVERITIES.includes(v)) throw new SimRestoreError('corrupt', `strain state alert '${k}' is invalid`);
  }
  return e as StrainExt;
}

/** Acuity-1 patients waiting longer than the grace period. */
export function acuity1Overdue(state: SimState, graceMin: number): number {
  let n = 0;
  for (const p of state.patients) if (p.acuity === 1 && p.phase === 'waiting' && p.finishedTick === null && p.waitedMin > graceMin + EPS) n++;
  return n;
}

/** Collects the meter inputs from the current state. `newDeaths` is supplied by the caller. */
export function readInputs(state: SimState, cfg: GameConfig, newDeaths: number): StrainInputs {
  return {
    waiting: corridorCount(state) + seatedWaiting(state),
    seats: cfg.sim.waitingSeats,
    acuity1Overdue: acuity1Overdue(state, cfg.strain.acuity1GraceMin),
    exhausted: exhaustedCount(state),
    suppliesBlocked: isSupplyBlocked(state),
    newDeaths,
    rateMult: getMod(state, 'strainRateMult'),
  };
}

/** Unadmitted waiting patients that hold a seat. */
function seatedWaiting(state: SimState): number {
  let n = 0;
  for (const p of state.patients) if (p.phase === 'waiting' && p.stepIndex < 0 && p.slotId !== null && p.finishedTick === null) n++;
  return n;
}

function alertInputs(state: SimState, cfg: GameConfig): AlertInputs {
  return {
    strain: state.strain, acuity1Overdue: acuity1Overdue(state, cfg.strain.acuity1GraceMin), supplies: state.supplies,
    suppliesLowAt: cfg.economy.suppliesLowAt, exhausted: exhaustedCount(state), funds: state.funds,
    debtLimit: tierConfig(state, cfg).debtLimit,
  };
}

function syncAlerts(ctx: ModuleContext, ext: StrainExt): void {
  const { state, cfg, events } = ctx;
  const want = new Map<string, Alert>();
  for (const a of computeAlerts(alertInputs(state, cfg), cfg.strain)) want.set(a.kind, a);
  for (const kind of KINDS) {
    const have = ext.alerts[kind];
    const w = want.get(kind);
    if (have !== undefined && (w === undefined || w.severity !== have)) {
      events.emit({ type: 'alertCleared', alert: { id: kind, kind: kind as Alert['kind'], severity: have } });
      delete ext.alerts[kind];
    }
    if (w !== undefined && ext.alerts[kind] === undefined) {
      ext.alerts[kind] = w.severity;
      events.emit({ type: 'alertRaised', alert: w });
    }
  }
}

function collapse(ctx: ModuleContext, cause: 'strain' | 'debt'): void {
  const { state, events } = ctx;
  state.status = 'collapsed';
  state.collapseCause = cause;
  events.emit({ type: 'collapsed', cause });
}

function run(ctx: ModuleContext): void {
  const { state, cfg } = ctx;
  const ext = ensureExt(state);
  const mpt = cfg.sim.minutesPerTick;
  const died = state.dayStats.died;
  const newDeaths = Math.max(0, died - ext.lastDied);
  ext.lastDied = ctx.isDayEnd ? 0 : died; // the core resets dayStats right after this tick when the day ends
  state.strain = nextStrain(state.strain, readInputs(state, cfg, newDeaths), cfg.strain, mpt);
  state.collapseCountdownMin = nextCountdown(state.collapseCountdownMin, state.strain, cfg.sim.collapseGraceMin, mpt);
  syncAlerts(ctx, ext);
  if (state.funds < -tierConfig(state, cfg).debtLimit - EPS) collapse(ctx, 'debt');
  else if (state.collapseCountdownMin !== null && state.collapseCountdownMin <= EPS) collapse(ctx, 'strain');
}

export const simModule: SimModule = {
  id: STRAIN_ID,
  order: ORDER,
  init(state) {
    if (state.ext[STRAIN_ID] === undefined) state.ext[STRAIN_ID] = defaults();
    else ensureExt(state);
  },
  run,
  decorateSnapshot(snap: MutableSnapshot, state, cfg) {
    snap.strainLevel = strainLevel(state.strain, cfg.strain);
    const ext = ensureExt(state);
    const extra: Alert[] = [];
    for (const kind of KINDS) {
      const sev = ext.alerts[kind];
      if (sev !== undefined) extra.push({ id: kind, kind: kind as Alert['kind'], severity: sev });
    }
    snap.alerts = [...snap.alerts.filter((a) => !KINDS.includes(a.kind)), ...extra];
  },
};
