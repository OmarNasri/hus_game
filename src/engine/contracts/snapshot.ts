/** Read-only world snapshot handed to renderer, UI and audio. Never mutate. M2 parts have valid empty defaults in M1. */
import type {
  Acuity, CollapseCause, EntityId, GameStatus, MetricId, Metrics, Minutes, PatientPhase, Policy, Role,
  SlotKind, SpecialtyId, Speed, StaffState, StrainLevel, Zone,
} from './types';

/** One patient as seen by renderer/UI. */
export interface PatientView {
  readonly id: EntityId;
  /** Condition id from config. */
  readonly conditionId: string;
  readonly acuity: Acuity;
  readonly phase: PatientPhase;
  /** 0..100 */
  readonly stability: number;
  /** game minutes waited so far */
  readonly waitedMin: Minutes;
  /** index into the condition's steps; -1 while waiting for admission */
  readonly stepIndex: number;
  /** 0..1 progress of the current step */
  readonly stepProgress: number;
  /** seat/bay/bed currently occupied */
  readonly slotId: string | null;
  /** staff currently working on this patient */
  readonly staffIds: readonly EntityId[];
}

/** One staff member as seen by renderer/UI. */
export interface StaffView {
  readonly id: EntityId;
  /** generated display name (proper noun, not an i18n key) */
  readonly name: string;
  readonly role: Role;
  readonly post: Zone;
  readonly state: StaffState;
  /** 0..100 */
  readonly fatigue: number;
  readonly patientId: EntityId | null;
  /** true for called-in temporary staff */
  readonly temporary: boolean;
  /** game minutes until a temporary member leaves; null for permanent staff */
  readonly shiftEndsInMin: Minutes | null;
  /** 1..5 (M2; 1 in M1) */
  readonly skillLevel: number;
  /** M2; null in M1 */
  readonly specialty: SpecialtyId | null;
  /** EUR per game day (config wage in M1) */
  readonly wagePerDay: number;
  /** day number on which training ends; null when not training (M2) */
  readonly trainingEndsDay: number | null;
}

/** A hire candidate in the pool (M2). */
export interface CandidateView {
  readonly id: number;
  readonly role: Role;
  readonly specialty: SpecialtyId | null;
  /** 1..5 */
  readonly skillLevel: number;
  /** EUR per game day */
  readonly wagePerDay: number;
  /** EUR, one-off */
  readonly hireCost: number;
}

/** A seat/bay/bed/etc. */
export interface SlotView {
  readonly id: string;
  readonly kind: SlotKind;
  readonly roomId: string;
  /** metres, from layout config (grid space) */
  readonly x: number;
  /** metres, from layout config (grid space) */
  readonly y: number;
  readonly occupantId: EntityId | null;
  /** for beds: true when a ward nurse covers it */
  readonly covered: boolean;
  /** true until unlocked by tier/upgrade */
  readonly locked: boolean;
}

/** Running stats for the current day. */
export interface DayStats {
  readonly treated: number;
  readonly died: number;
  /** includes patients turned away */
  readonly walkedOut: number;
  /** EUR */
  readonly income: number;
  /** EUR */
  readonly costs: number;
  /** game minutes */
  readonly avgWaitMin: number;
  readonly arrived: number;
  /** patients whose first treatment step started */
  readonly seen: number;
  /** seen within SimConfig.careTargetMinByAcuity */
  readonly seenInTime: number;
}

/** One row of the league table. */
export interface LeagueEntry {
  /** 'player' or the rival id */
  readonly id: string;
  /** display name (proper noun) */
  readonly name: string;
  readonly isPlayer: boolean;
  /** 1 = best */
  readonly rank: number;
  /** rank at the previous day end; null before the first update */
  readonly prevRank: number | null;
  /** composite score 0..100 */
  readonly score: number;
  /** each 0..100 */
  readonly metrics: Readonly<Metrics>;
  /** neutral hex colour, e.g. '#7a8b99' */
  readonly color: string;
}

/** Market, league and win progress. */
export interface MarketSnapshot {
  /** league round number, starting at 1 */
  readonly round: number;
  /** game days until the current round ends */
  readonly daysToRoundEnd: number;
  /** sorted by rank, updated at each day end */
  readonly league: readonly LeagueEntry[];
  /** 1 = best */
  readonly playerRank: number;
  /** consecutive rounds at rank 1 */
  readonly roundsAtTop: number;
  /** MarketConfig.winRounds */
  readonly roundsToWin: number;
  /** true after the win, also in endless mode */
  readonly hasWon: boolean;
  /** metric weights (sum 100) so the UI can show how the score is built */
  readonly weights: Readonly<Record<MetricId, number>>;
  /** M2; null when none active */
  readonly activeMarketEvent: { readonly id: string; readonly nameKey: string; readonly daysLeft: number } | null;
}

/** An active derived alert. */
export interface Alert {
  readonly id: string;
  readonly kind: 'suppliesLow' | 'acuity1Waiting' | 'staffExhausted' | 'strainHigh' | 'debt';
  readonly severity: 'info' | 'warn' | 'critical';
}

/** Tier and upgrade progress (M2). */
export interface ProgressionSnapshot {
  /** current tier, 1..6 */
  readonly tier: number;
  /** i18n key of the tier name */
  readonly tierNameKey: string;
  /** requirements for the next tier; null at the top tier */
  readonly nextTier: { readonly minReputation: number; readonly requiredUpgradeIds: readonly string[] } | null;
  readonly purchased: readonly string[];
  /** upgrades purchasable right now */
  readonly available: readonly string[];
}

/** Research state (M2). */
export interface ResearchSnapshot {
  /** number of parallel research slots */
  readonly slots: number;
  readonly active: readonly { readonly projectId: string; readonly progressDays: number; readonly totalDays: number }[];
  readonly completed: readonly string[];
}

/** One contract (M2). */
export interface ContractSnapshot {
  readonly id: string;
  readonly nameKey: string;
  readonly state: 'offered' | 'active' | 'completed' | 'failed';
  /** game days */
  readonly daysLeft: number;
  /** 0..1 */
  readonly progress: number;
}

/** Accreditation state (M2). */
export interface AccreditationSnapshot {
  /** achieved level, 0 = none */
  readonly level: number;
  /** day number of the next audit; null if none pending */
  readonly nextAuditDay: number | null;
}

/** Loan state (M2). */
export interface FinanceSnapshot {
  /** EUR outstanding */
  readonly loan: number;
  /** EUR maximum loan at this tier */
  readonly loanLimit: number;
  /** EUR per game day at the current loan */
  readonly loanInterestPerDay: number;
  /** game days until emergency funding can be requested; 0 = available now */
  readonly emergencyFundingAvailableInDays: number;
}

/** Elective (outpatient) waiting list (M2b). */
export interface ElectiveSnapshot {
  readonly waiting: number;
  /** game days */
  readonly avgWaitDays: number;
  /** patients per game day */
  readonly capacityPerDay: number;
}

/** A standing-order automation rule (M2). */
export interface AutomationRuleView {
  readonly id: string;
  readonly nameKey: string;
  readonly enabled: boolean;
  /** rule parameter (unit depends on rule kind); null if none */
  readonly param: number | null;
  readonly unlocked: boolean;
  /** EUR per game day */
  readonly costPerDay: number;
}

/** The complete read-only world state for one tick. May be a reused object: do not hold references across ticks. */
export interface WorldSnapshot {
  readonly tick: number;
  readonly seed: number;
  readonly time: { readonly day: number; readonly minuteOfDay: Minutes; readonly ticksPerDay: number };
  readonly speed: Speed;
  readonly policy: Policy;
  readonly status: GameStatus;
  readonly collapseCause: CollapseCause | null;
  /** chosen by the player at new game; not translated */
  readonly hospitalName: string;
  /** EUR (may be negative) */
  readonly funds: number;
  /** units of supplies in stock */
  readonly supplies: number;
  /** game minutes until the pending supply order arrives; null if none */
  readonly supplyOrderEta: Minutes | null;
  /** 0..100 */
  readonly reputation: number;
  /** 1..6 */
  readonly tier: number;
  /** 0..100 */
  readonly strain: number;
  /** strain band derived from strain, warnAt and criticalAt */
  readonly strainLevel: StrainLevel;
  /** game minutes until collapse while strain is 100; null otherwise */
  readonly collapseCountdownMin: Minutes | null;
  readonly market: MarketSnapshot;
  readonly progression: ProgressionSnapshot;
  readonly research: ResearchSnapshot;
  readonly contracts: readonly ContractSnapshot[];
  readonly accreditation: AccreditationSnapshot;
  readonly finance: FinanceSnapshot;
  readonly elective: ElectiveSnapshot;
  readonly automation: readonly AutomationRuleView[];
  readonly candidates: readonly CandidateView[];
  /** sim auto-pauses at day end until startNextDay (added by T-017) */
  readonly awaitingNextDay: boolean;
  readonly patients: readonly PatientView[];
  readonly staff: readonly StaffView[];
  readonly slots: readonly SlotView[];
  /** running stats for today */
  readonly day: DayStats;
  /** active alerts (supplies low, acuity-1 waiting, staff exhausted, ...) */
  readonly alerts: readonly Alert[];
}
