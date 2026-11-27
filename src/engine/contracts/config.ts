/**
 * Typed game configuration (JSON in config/, validated by src/engine/config). The sim receives a GameConfig and never reads files.
 * Units: durations in game minutes unless the key says otherwise, money in EUR, metrics and percentages 0..100,
 * probabilities 0..1, distances in metres (1 tile = 1 m). Config key suffixes carry units: Min, PerMin, PerHour, Meters, Pct.
 */
import type { Acuity, MetricId, Metrics, Minutes, ModifierId, Role, RivalStrategy, SlotKind, SpecialtyId, Zone } from './types';

/** The whole merged configuration. M2 parts default to empty/neutral when their files are missing. */
export interface GameConfig {
  sim: SimConfig;
  arrivals: ArrivalConfig;
  conditions: ConditionConfig[];
  staff: StaffConfig;
  economy: EconomyConfig;
  strain: StrainConfig;
  layout: LayoutConfig;
  upgrades: UpgradeConfig[];
  render: RenderConfig;
  market: MarketConfig;
  rivals: RivalConfig[];
  progression: ProgressionConfig;
  research: ResearchConfig[];
  contracts: ContractConfig[];
  accreditation: AccreditationConfig;
  automation: AutomationConfig;
  finance: FinanceConfig;
  hiring: HiringConfig;
  wardEvents: WardEventConfig[];
  marketEvents: MarketEventConfig[];
  outpatient: OutpatientConfig;
  /** merged from content packs: upgrade/research ids in the order GrowthBot buys them */
  botOrder: string[];
}

/** Core simulation timing and global limits. */
export interface SimConfig {
  /** real seconds per fixed sim step (0.1) */
  tickSec: number;
  /** game minutes per tick (0.3) */
  minutesPerTick: number;
  /** EUR at game start */
  startFunds: number;
  /** supply units at game start */
  startSupplies: number;
  /** reputation 0..100 at game start */
  startReputation: number;
  /** game minutes strain must stay at 100 before collapse (60) */
  collapseGraceMin: number;
  /** EUR; collapse when funds fall below -debtLimit at tier 1 (later tiers: TierConfig.debtLimit) */
  debtLimit: number;
  /** number of waiting-room seats at tier 1 (6) */
  waitingSeats: number;
  /** patients that may stand in the corridor beyond the seats; further arrivals are turned away (4) */
  corridorOverflowCap: number;
  /** beds one ward nurse covers at once (3) */
  wardCoverage: number;
  /** game minutes of transit when changing post (10) */
  reassignMin: Minutes;
  /** a patient is "seen in time" if their first step starts within this wait, game minutes; start 5 / 30 / 90 */
  careTargetMinByAcuity: Record<'1' | '2' | '3', Minutes>;
  /** ticks a finished patient (discharged, died, walked out) stays in SimState before removal */
  retainTicks: number;
  /** days of per-day history kept in a ring (30) */
  historyDays: number;
}

/** Patient arrival process (GDD 4.1). */
export interface ArrivalConfig {
  /** patients per game hour at tier 1, reputation-neutral, hour multiplier 1 (1.5) */
  baseRatePerHour: number;
  /** 24 multipliers (unitless, index = hour of day 0..23): daytime peak, evening surge */
  hourCurve: number[];
  /** reputation-to-rate mapping: piecewise-linear points, sorted by reputation */
  reputationRateMult: { /** reputation 0..100 */ reputation: number; /** unitless multiplier */ mult: number }[];
}

/** Staff behaviour, fatigue and call-in rules (GDD 4.3). */
export interface StaffConfig {
  /** EUR per game day for each role */
  wagePerDayByRole: Record<Role, number>;
  /** fatigue points per game minute while busy (0..100 scale) */
  fatiguePerMinBusy: number;
  /** fatigue points per game minute recovered while resting or idle */
  fatigueRecoverPerMin: number;
  /** fatigue 0..100 above which staff slow down (70) */
  fatigueSlowAt: number;
  /** speed multiplier 0..1 applied above fatigueSlowAt (0.7) */
  fatigueSpeedMult: number;
  /** game minutes of forced rest at fatigue 100 */
  forcedRestMin: Minutes;
  /** EUR to call in a temporary staff member, per role */
  callInCostByRole: Record<Role, number>;
  /** game minutes until a called-in staff member arrives (30) */
  callInDelayMin: Minutes;
  /** game minutes a called-in staff member stays (480) */
  callInDurationMin: Minutes;
  /** permanent staff at game start */
  startStaff: { role: Role; post: Zone; count: number }[];
  /** pool of invented first names for generated staff (plain proper nouns, not i18n keys) */
  namePool: string[];
}

/** Money and supplies (GDD 4.5). */
export interface EconomyConfig {
  /** EUR granted at each day end at tier 1 (300); later tiers use TierConfig.dailyGrant */
  dailyGrant: number;
  /** EUR per supply unit (10) */
  supplyUnitCost: number;
  /** supply units per ordered batch (10) */
  supplyBatchSize: number;
  /** game minutes until an order arrives (20) */
  supplyDelayMin: Minutes;
  /** supply units below which the suppliesLow alert shows */
  suppliesLowAt: number;
  /** maximum supply units in stock (storage cap) */
  supplyStorageCap: number;
  /** reputation points lost per death */
  reputationLossPerDeath: number;
  /** reputation points lost per walkout */
  reputationLossPerWalkout: number;
  /** longest wait, game minutes, at which a discharge still earns the full reputation gain; longer waits scale it down linearly to 0 at 4x this */
  fullRepGainWaitMin: Minutes;
}

/** Strain meter and collapse inputs (GDD 4.4). All rates are strain points (0..100 scale) per game minute unless noted. */
export interface StrainConfig {
  /** per waiting patient beyond the seats */
  perWaitingOverCapacity: number;
  /** per acuity-1 patient waiting longer than acuity1GraceMin */
  perAcuity1Waiting: number;
  /** game minutes an acuity-1 patient may wait before adding strain */
  acuity1GraceMin: Minutes;
  /** per staff member at fatigue 100 */
  perFatiguedStaff: number;
  /** while supplies are 0 and a patient needs them */
  perSuppliesEmpty: number;
  /** drop per game minute when waiting patients are at most half the seats */
  recoveryPerMin: number;
  /** strain points added instantly per death */
  deathSpike: number;
  /** strain 0..100 at which the HUD shows amber (60) */
  warnAt: number;
  /** strain 0..100 at which the HUD shows red (85) */
  criticalAt: number;
}

/** Isometric view settings (graphics only). Defaults per ARCHITECTURE.md section 4. */
export interface RenderConfig {
  /** diamond tile width, px (64) */
  tileWidthPx: number;
  /** diamond tile height, px (32) */
  tileHeightPx: number;
  /** screen px per metre of height (24) */
  elevationPxPerMeter: number;
  /** minimum camera zoom, unitless (0.35) */
  zoomMin: number;
  /** maximum camera zoom, unitless (2) */
  zoomMax: number;
  /** keyboard pan speed, screen px per real second */
  panSpeedPxPerSec: number;
  /** zoom factor applied per wheel notch, unitless (e.g. 1.1) */
  wheelZoomStep: number;
  /** margin around the plan for "fit to host", screen px */
  fitPaddingPx: number;
  /** height of the back walls, metres */
  wallHeightMeters: number;
  /** height of furniture boxes (bed, bay, desk, seat), metres */
  furnitureHeightMeters: number;
  /** draw order within equal depth: floor < furniture < agent < overlay; lower draws first */
  kindOrder: { floor: number; furniture: number; agent: number; overlay: number };
  /** seconds for the renderer to tween an entity between two tick positions, real seconds */
  moveTweenSec: number;
  /** waypoint id (from layout.json waypoints) where staff of each zone stand while on post */
  postWaypoints: Record<Zone, string>;
  /** waypoint id where off-duty or resting staff stand */
  restWaypoint: string;
  /** ordered waypoint ids agents route through between rooms */
  corridorWaypoints: string[];
  /** agent walking speed, metres per real second (1 tile = 1 m) */
  walkSpeedMps: number;
  /** colours as '#rrggbb', keyed by role, e.g. 'floor', 'wall', 'acuity1', 'acuity2', 'acuity3', 'doctor', 'nurse', 'selection' */
  palette: Record<string, string>;
}

/** Market and win rules. All metrics 0..100. weights sum to 100. */
export interface MarketConfig {
  /** game days per league round (7: one league week) */
  roundDays: number;
  /** consecutive rounds at rank 1 needed to win (3) */
  winRounds: number;
  /** earliest game day on which the win can fire (140) */
  minDayForWin: number;
  /** minimum player composite score 0..100 for the win (72) */
  minWinScore: number;
  /** metric weights, sum 100: 25 / 30 / 20 / 15 / 10 */
  weights: Record<MetricId, number>;
  /** rolling window for player metrics, game days (7) */
  windowDays: number;
  finance: {
    /** EUR of funds that scores 100 for tier index = tier - 1, length 6; see GDD 4.8 */
    fundsTargetByTier: number[];
    /** EUR of daily net income that scores full marks for tier index = tier - 1, length 6 */
    dailyNetRefByTier: number[];
    /** weight 0..1 of the funds component vs. the daily-net component in the finance score (0.5) */
    fundsWeight: number;
  };
  availability: {
    /** weight 0..1 of the seen-in-time share vs. the rest (0.6) */
    inTimeWeight: number;
    /** unitless multiplier on the lost-patient share in the availability penalty (2) */
    lostPenaltyMult: number;
  };
  quality: {
    /** unitless multiplier on the death share in the quality penalty (4) */
    deathPenaltyMult: number;
  };
  satisfaction: {
    /** weight 0..1 of reputation in satisfaction (0.5) */
    reputationWeight: number;
    /** average wait, game minutes, that scores 0 on the wait component */
    waitRefMin: Minutes;
  };
  wellbeing: {
    /** weight 0..1 of average fatigue vs. exhausted share (0.6) */
    fatigueWeight: number;
  };
  /** mild two-way rubber band, GDD 4.8 */
  rivalCatchUp: {
    /** score points (0..100) a rival is behind the player before the catch-up bonus starts */
    gapStartPts: number;
    /** maximum unitless multiplier on rival drift when far behind */
    maxBonusMult: number;
    /** score points the player trails the leader before rivals ease off */
    trailGapPts: number;
    /** maximum unitless easing multiplier (below 1) on rival drift when the player trails */
    maxEaseMult: number;
  };
  rivalAdapt: {
    /** first rival stage index (1-based, 4) from which rivals adapt to the player */
    fromStage: number;
    /** unitless gain applied to the player's lead over the rival */
    adaptGain: number;
    /** maximum bonus points per day from adapting */
    adaptMaxBonusPts: number;
  };
  /** hard cap for every rival metric, 0..100 (92) */
  rivalCeilingMax: number;
}

/** One stage of a rival's life. Applies from `fromDay` until the next stage starts. */
export interface RivalStageConfig {
  /** game day on which the stage starts */
  fromDay: number;
  strategy: RivalStrategy;
  /** metric points per game day added to the target */
  driftPerDay: Partial<Metrics>;
  /** random noise amplitude, metric points per game day */
  noisePerDay: number;
  /** per-metric upper bound 0..100 in this stage */
  ceiling: Metrics;
  /** i18n key of the log line shown when the stage starts */
  newsKey?: string;
}

/** One simulated rival provider. Names are invented plain-text proper nouns (not i18n keys). No real company names. */
export interface RivalConfig {
  id: string;
  name: string;
  /** neutral hex colour, no brand colours */
  color: string;
  /** starting metrics 0..100 */
  start: Metrics;
  /** pull toward the stage target, fraction 0..1 per game day */
  meanReversion: number;
  /** per-metric lower bound 0..100 */
  floor: Metrics;
  /** sorted by fromDay, first fromDay = 1; M1 has one stage */
  stages: RivalStageConfig[];
  /** i18n key for a one-line strategy blurb */
  descriptionKey: string;
}

/** Tier gates and per-tier economy and plan size. */
export interface TierConfig {
  /** 1..6 */
  tier: number;
  /** i18n key of the tier name */
  nameKey: string;
  /** reputation 0..100 needed to reach this tier */
  minReputation: number;
  /** upgrades that must be purchased to reach this tier */
  requiredUpgradeIds: string[];
  /** floor plan width, metres */
  planWidthM: number;
  /** floor plan height, metres */
  planHeightM: number;
  /** EUR; collapse below -debtLimit */
  debtLimit: number;
  /** EUR granted at each day end */
  dailyGrant: number;
  /** unitless arrival volume multiplier */
  arrivalMult: number;
}

/** Tier table; tiers[0] is tier 1. */
export interface ProgressionConfig {
  tiers: TierConfig[];
}

/** An upgrade. Effects are modifier ids with values (multipliers apply multiplicatively, additive keys add). */
export interface UpgradeConfig {
  id: string;
  nameKey: string;
  descKey: string;
  /** tier in which it is offered, 1..6 */
  tier: number;
  /** EUR */
  cost: number;
  /** reputation 0..100 required */
  minReputation: number;
  /** upgrade ids that must be purchased first */
  requires: string[];
  /** only one upgrade per exclusiveGroup can be bought */
  exclusiveGroup?: string;
  /** content unlocked by this upgrade */
  unlocks: { slotIds?: string[]; roomIds?: string[]; conditionIds?: string[]; specialtyIds?: SpecialtyId[] };
  /** modifier id to value */
  effects: Record<ModifierId, number>;
  /** metrics this upgrade is meant to improve (UI hint) */
  improves: MetricId[];
  /** how many times it can be bought; absent = once */
  repeatableMax?: number;
  /** EUR per game day running cost */
  dailyCost?: number;
}

/** A research project. */
export interface ResearchConfig {
  id: string;
  nameKey: string;
  descKey: string;
  /** 1..6 */
  tier: number;
  /** EUR */
  cost: number;
  /** game days */
  durationDays: number;
  /** research or upgrade ids that must be completed first */
  requires: string[];
  /** modifier id to value */
  effects: Record<ModifierId, number>;
  unlocks: { conditionIds?: string[]; upgradeIds?: string[] };
}

/** A timed contract offered by a payer. */
export interface ContractConfig {
  id: string;
  nameKey: string;
  /** 1..6 */
  tier: number;
  /** game day from which it may be offered */
  offerFromDay: number;
  /** game days to meet the goal */
  durationDays: number;
  goal: {
    metric: MetricId | 'avgWaitMin' | 'deathsPer100';
    op: '>=' | '<=';
    /** metric points 0..100, game minutes for avgWaitMin, or deaths per 100 patients */
    value: number;
  };
  /** EUR */
  rewardFunds: number;
  /** reputation points */
  rewardReputation: number;
  /** EUR */
  penaltyFunds: number;
  /** reputation points */
  penaltyReputation: number;
}

/** Accreditation audits. */
export interface AccreditationConfig {
  levels: {
    /** 1.. */
    level: number;
    /** game day of the audit */
    auditDay: number;
    /** minimum metric values 0..100 to pass */
    minMetrics: Partial<Metrics>;
    requiredUpgradeIds: string[];
    /** modifier id to value granted on pass */
    rewardEffects: Record<ModifierId, number>;
    /** reputation points lost on failure */
    failReputation: number;
    /** game days until a retry audit */
    retryAfterDays: number;
  }[];
}

/** Standing-order automation rules. */
export interface AutomationConfig {
  rules: {
    id: string;
    nameKey: string;
    kind: 'autoOrderSupplies' | 'autoCallIn' | 'autoRest' | 'hourPolicy';
    /** default parameter; unit depends on kind (supply units, fatigue 0..100, hour of day, ...) */
    defaultParam: number;
    /** upgrade/research id that unlocks it; null = unlocked from the start */
    unlockedBy: string | null;
    /** EUR per game day */
    costPerDay: number;
  }[];
}

/** Loans and emergency funding. */
export interface FinanceConfig {
  /** EUR maximum loan, index = tier - 1 */
  loanLimitByTier: number[];
  /** percent of the outstanding loan charged per game day */
  interestPctPerDay: number;
  /** EUR granted by emergency funding, index = tier - 1 */
  emergencyFundingAmountByTier: number[];
  /** game days between emergency funding requests (30) */
  emergencyCooldownDays: number;
  /** reputation points lost per request */
  emergencyReputationCost: number;
}

/** Hiring, training and quitting (M2). */
export interface HiringConfig {
  /** candidates in the pool */
  poolSize: number;
  /** game days between pool refreshes (7) */
  refreshDays: number;
  /** wage multiplier per skill level, index = skill - 1 (length 5) */
  skillWageMult: number[];
  /** one-off hire cost as a multiple of the candidate's daily wage, unitless */
  hireCostWageMult: number;
  trainingPrograms: {
    id: string;
    nameKey: string;
    /** skill level the trainee must have (1..4); result is fromSkill + 1 */
    fromSkill: number;
    /** game days */
    durationDays: number;
    /** EUR */
    cost: number;
    specialtyId?: SpecialtyId;
  }[];
  /** probability 0..1 per game day that a staff member quits while wellbeing is low */
  quitRiskPerDayAtLowWellbeing: number;
}

/** Random ward events (M2b). */
export interface WardEventConfig {
  id: string;
  nameKey: string;
  /** earliest tier, 1..6 */
  minTier: number;
  /** probability 0..1 per game day */
  chancePerDay: number;
  /** game days */
  durationDays: number;
  /** game minutes of warning before it starts */
  warnMin: Minutes;
  /** modifier id to value while active */
  effects: Record<ModifierId, number>;
}

/** Random market events (M2). */
export interface MarketEventConfig {
  id: string;
  nameKey: string;
  /** i18n key of the news line */
  newsKey: string;
  /** earliest game day */
  minDay: number;
  /** probability 0..1 per game day */
  chancePerDay: number;
  /** game days */
  durationDays: number;
  /** game days before it can recur */
  cooldownDays: number;
  /** modifier id to value while active */
  effects: Record<ModifierId, number>;
  /** metric points per game day added to rival targets */
  rivalDrift?: Partial<Metrics>;
  /** restrict rivalDrift to this rival; absent = all */
  targetRivalId?: string;
}

/** Elective outpatient flow (M2b). */
export interface OutpatientConfig {
  /** new elective referrals per game day, index = tier - 1 */
  referralsPerDayByTier: number[];
  /** target maximum wait, game days */
  waitTargetDays: number;
  /** game minutes one appointment occupies a clinic slot */
  appointmentSlotMin: Minutes;
  /** true: emergency patients take staff before elective ones */
  priorityBelowEmergency: boolean;
}

/** One treatment step of a condition. */
export interface StepConfig {
  zone: Zone;
  slotKind: SlotKind;
  /** staff needed simultaneously */
  staff: { role: Role; specialty?: SpecialtyId; count: number }[];
  /** game minutes at skill-neutral speed */
  durationMin: Minutes;
  /** supply units consumed */
  supplies: number;
}

/** A medical condition (generic, invented names via i18n key). */
export interface ConditionConfig {
  id: string;
  nameKey: string;
  /** possible acuities */
  acuity: Acuity[];
  /** first tier in which it can arrive, 1..6 */
  minTier: number;
  /** relative arrival weight, unitless */
  weight: number;
  steps: StepConfig[];
  /** EUR on discharge */
  income: number;
  /** reputation points for a fast discharge */
  reputationGain: number;
  /** stability points (0..100 scale) lost per game minute of waiting, by acuity */
  decayPerMinByAcuity: Record<'1' | '2' | '3', number>;
  /** true: at stability 0 the patient walks out instead of dying (acuity 3) */
  walkoutAtZero: boolean;
}

/** Floor plan: rooms, slots, walkways. Sim references slot ids only. All coordinates in metres (grid space). */
export interface LayoutConfig {
  rooms: {
    id: string;
    /** metres, NW corner */
    x: number;
    /** metres, NW corner */
    y: number;
    /** metres */
    w: number;
    /** metres */
    h: number;
    /** i18n key of the room label */
    labelKey: string;
    /** tier in which the room appears, 1..6 */
    unlockTier: number;
  }[];
  slots: {
    id: string;
    kind: SlotKind;
    roomId: string;
    /** metres */
    x: number;
    /** metres */
    y: number;
    /** tier in which the slot is unlocked, 1..6 */
    unlockTier: number;
  }[];
  /** where patients enter, metres */
  entrance: { x: number; y: number };
  /** walkway points, metres */
  waypoints: { id: string; x: number; y: number }[];
}
