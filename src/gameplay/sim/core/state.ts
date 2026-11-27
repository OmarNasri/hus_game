/** SimState: the single plain, JSON-serialisable record the whole simulation mutates. Later tasks extend it only through `ext` and module hooks. */
import type {
  Acuity, CollapseCause, Command, DayStats, EntityId, GameConfig, GameStatus, Minutes, PatientPhase, Policy, Role,
  SlotKind, SpecialtyId, Speed, StaffState, Zone,
} from '../../../engine/contracts';
import { emptyMarketState } from '../market/types';
import type { MarketState } from '../market/types';

/** Mutable patient record. Fields mirror PatientView, plus bookkeeping. */
export interface PatientRec {
  id: EntityId;
  conditionId: string;
  acuity: Acuity;
  phase: PatientPhase;
  /** 0..100 */
  stability: number;
  /** game minutes */
  waitedMin: Minutes;
  stepIndex: number;
  /** 0..1 */
  stepProgress: number;
  slotId: string | null;
  staffIds: EntityId[];
  /** tick on which the patient reached a final phase; null while active. Removed after SimConfig.retainTicks */
  finishedTick: number | null;
}

/** Mutable staff record. Fields mirror StaffView. */
export interface StaffRec {
  id: EntityId;
  name: string;
  role: Role;
  post: Zone;
  state: StaffState;
  /** 0..100 */
  fatigue: number;
  patientId: EntityId | null;
  temporary: boolean;
  shiftEndsInMin: Minutes | null;
  skillLevel: number;
  specialty: SpecialtyId | null;
  wagePerDay: number;
  trainingEndsDay: number | null;
}

/** Mutable slot record. Fields mirror SlotView. */
export interface SlotRec {
  id: string;
  kind: SlotKind;
  roomId: string;
  x: number;
  y: number;
  occupantId: EntityId | null;
  covered: boolean;
  locked: boolean;
}

/** DayStats with writable fields (the contract type is read-only for readers). */
export type MutableDayStats = { -readonly [K in keyof DayStats]: DayStats[K] };

/** modifier source id -> (modifier id -> value) */
export type ModifierSources = Record<string, Record<string, number>>;

/** The complete simulation state. */
export interface SimState {
  /** ticks since game start (also advances after collapse/won) */
  tick: number;
  seed: number;
  /** game day, starts at 1 */
  day: number;
  /** integer tick within the day, 0..ticksPerDay-1 (minuteOfDay = tickOfDay * minutesPerTick, no float drift) */
  tickOfDay: number;
  speed: Speed;
  policy: Policy;
  status: GameStatus;
  collapseCause: CollapseCause | null;
  hospitalName: string;
  funds: number;
  supplies: number;
  supplyOrderEta: Minutes | null;
  reputation: number;
  tier: number;
  strain: number;
  collapseCountdownMin: Minutes | null;
  awaitingNextDay: boolean;
  /** next id for patients and staff */
  nextEntityId: EntityId;
  patients: PatientRec[];
  staff: StaffRec[];
  slots: SlotRec[];
  /** running stats of the current day (reset at day close) */
  dayStats: MutableDayStats;
  market: MarketState;
  modifiers: ModifierSources;
  /** module-private serialisable state, keyed by module id */
  ext: Record<string, unknown>;
  /** validated commands waiting for the next step */
  queue: Command[];
}

/** All-zero day stats. */
export function emptyDayStats(): MutableDayStats {
  return { treated: 0, died: 0, walkedOut: 0, income: 0, costs: 0, avgWaitMin: 0, arrived: 0, seen: 0, seenInTime: 0 };
}

/** Slots from layout config: locked by tier, and seats beyond SimConfig.waitingSeats. */
export function buildSlots(cfg: GameConfig, tier: number): SlotRec[] {
  let seats = 0;
  return cfg.layout.slots.map((s) => {
    let locked = s.unlockTier > tier;
    if (s.kind === 'seat') {
      seats++;
      if (seats > cfg.sim.waitingSeats) locked = true;
    }
    return { id: s.id, kind: s.kind, roomId: s.roomId, x: s.x, y: s.y, occupantId: null, covered: false, locked };
  });
}

/** Fresh state for a new game. Modules populate `ext` and initial entities through their hooks. */
export function createInitialState(cfg: GameConfig, seed: number, hospitalName: string): SimState {
  return {
    tick: 0, seed, day: 1, tickOfDay: 0, speed: 1, policy: 'manual', status: 'running', collapseCause: null,
    hospitalName,
    funds: cfg.sim.startFunds, supplies: cfg.sim.startSupplies, supplyOrderEta: null, reputation: cfg.sim.startReputation,
    tier: 1, strain: 0, collapseCountdownMin: null, awaitingNextDay: false, nextEntityId: 1,
    patients: [], staff: [], slots: buildSlots(cfg, 1), dayStats: emptyDayStats(), market: emptyMarketState(),
    modifiers: {}, ext: {}, queue: [],
  };
}

/** Typed access to a module's private state (created by the module's init). */
export function getExt<T>(state: SimState, moduleId: string): T {
  const v = state.ext[moduleId];
  if (v === undefined) throw new Error(`module state missing: ${moduleId}`);
  return v as T;
}

/** Removes finished patients (discharged, died, walked out) once they were retained for SimConfig.retainTicks. Returns true if any was removed. */
export function pruneFinished(state: SimState, retainTicks: number): boolean {
  const ps = state.patients;
  let stale = false;
  for (let i = 0; i < ps.length; i++) {
    const f = ps[i]!.finishedTick;
    if (f !== null && state.tick - f > retainTicks) { stale = true; break; }
  }
  if (!stale) return false;
  state.patients = ps.filter((p) => p.finishedTick === null || state.tick - p.finishedTick <= retainTicks);
  return true;
}
