/** Builds the read-only WorldSnapshot from SimState. Modules extend it through decorateSnapshot. */
import type { GameConfig, LeagueEntry, Metrics, WorldSnapshot } from '../../../engine/contracts';
import { getMod } from './modifiers';
import type { SimModule } from './module';
import type { SimState } from './state';
import { tierConfig } from './tier';

/** Snapshot while it is being built (modules may fill parts). */
export type MutableSnapshot = { -readonly [K in keyof WorldSnapshot]: WorldSnapshot[K] };

/** Ticks in one game day. */
export function ticksPerDay(cfg: GameConfig): number {
  return Math.round(1440 / cfg.sim.minutesPerTick);
}

const ZERO_METRICS: Metrics = { finance: 0, availability: 0, quality: 0, satisfaction: 0, wellbeing: 0 };

/** Builds a fresh snapshot (plain copies of entities, so it never changes under the reader). */
export function buildSnapshot(state: SimState, cfg: GameConfig, modules: readonly SimModule[]): WorldSnapshot {
  const tc = tierConfig(state, cfg);
  const next = cfg.progression?.tiers?.[state.tier] ?? null;
  const roundDays = cfg.market.roundDays;
  const m = state.market;
  const playerEntry: LeagueEntry = {
    id: 'player', name: state.hospitalName, isPlayer: true, rank: m.playerRank ?? 1, prevRank: m.prevPlayerRank,
    score: m.playerScore ?? 0, metrics: { ...ZERO_METRICS }, color: cfg.render.palette.player ?? '#5b8fb9',
  };
  const snap: MutableSnapshot = {
    tick: state.tick,
    seed: state.seed,
    time: { day: state.day, minuteOfDay: state.tickOfDay * cfg.sim.minutesPerTick, ticksPerDay: ticksPerDay(cfg) },
    speed: state.speed,
    policy: state.policy,
    status: state.status,
    collapseCause: state.collapseCause,
    hospitalName: state.hospitalName,
    funds: state.funds,
    supplies: state.supplies,
    supplyOrderEta: state.supplyOrderEta,
    reputation: state.reputation,
    tier: state.tier,
    strain: state.strain,
    strainLevel: 'ok',
    collapseCountdownMin: state.collapseCountdownMin,
    market: {
      round: m.round,
      daysToRoundEnd: roundDays - ((state.day - 1) % roundDays),
      league: [playerEntry],
      playerRank: playerEntry.rank,
      roundsAtTop: m.roundsAtTop,
      roundsToWin: cfg.market.winRounds,
      hasWon: m.hasWon,
      weights: { ...cfg.market.weights },
      activeMarketEvent: null,
    },
    progression: {
      tier: state.tier,
      tierNameKey: tc.nameKey,
      nextTier: next ? { minReputation: next.minReputation, requiredUpgradeIds: [...next.requiredUpgradeIds] } : null,
      purchased: [],
      available: [],
    },
    research: { slots: getMod(state, 'researchSlots'), active: [], completed: [] },
    contracts: [],
    accreditation: { level: 0, nextAuditDay: null },
    finance: { loan: 0, loanLimit: cfg.finance?.loanLimitByTier?.[state.tier - 1] ?? 0, loanInterestPerDay: 0, emergencyFundingAvailableInDays: 0 },
    elective: { waiting: 0, avgWaitDays: 0, capacityPerDay: getMod(state, 'electiveCapacityPerDay') },
    automation: [],
    candidates: [],
    awaitingNextDay: state.awaitingNextDay,
    patients: state.patients.map((p) => ({
      id: p.id, conditionId: p.conditionId, acuity: p.acuity, phase: p.phase, stability: p.stability, waitedMin: p.waitedMin,
      stepIndex: p.stepIndex, stepProgress: p.stepProgress, slotId: p.slotId, staffIds: [...p.staffIds],
    })),
    staff: state.staff.map((s) => ({
      id: s.id, name: s.name, role: s.role, post: s.post, state: s.state, fatigue: s.fatigue, patientId: s.patientId,
      temporary: s.temporary, shiftEndsInMin: s.shiftEndsInMin, skillLevel: s.skillLevel, specialty: s.specialty,
      wagePerDay: s.wagePerDay, trainingEndsDay: s.trainingEndsDay,
    })),
    slots: state.slots.map((s) => ({ ...s })),
    day: { ...state.dayStats },
    alerts: [],
  };
  for (const mod of modules) mod.decorateSnapshot?.(snap, state, cfg);
  return snap;
}
