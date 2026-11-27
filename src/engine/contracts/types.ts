/**
 * Shared ids and primitives. Pure types plus one tiny constant (KNOWN_MODIFIERS).
 * The simulation uses grid/world coordinates only (1 tile = 1 m, +x east, +y south); no screen or iso types here.
 */

/** Integer id of a patient or staff member (slot, room, condition and upgrade ids are kebab-case strings instead). */
export type EntityId = number;
/** Game minutes (1 tick = SimConfig.minutesPerTick game minutes). */
export type Minutes = number;
/** Staff role. Tier 1 uses 'doctor' and 'nurse' only. */
export type Role = 'doctor' | 'nurse' | 'specialist' | 'technician';
/** Staff post / treatment zone. Tier 1 uses 'emergency' and 'ward' only. */
export type Zone = 'emergency' | 'ward' | 'diagnostics' | 'theatre' | 'clinic';
/** Strain band: ok below warnAt, warn from warnAt, critical from criticalAt. */
export type StrainLevel = 'ok' | 'warn' | 'critical';
/** Specialty id from content packs, e.g. 'cardiac', 'bone', 'internal', 'surgery', 'trauma'. */
export type SpecialtyId = string;
/** Triage acuity: 1 = immediate, 2 = urgent, 3 = standard. */
export type Acuity = 1 | 2 | 3;
/** Kind of slot. The first four are used in M1, the rest from M2. */
export type SlotKind =
  | 'seat' | 'triageDesk' | 'bay' | 'bed'
  | 'imaging' | 'pharmacy' | 'hdu'
  | 'lab' | 'theatre' | 'rehab' | 'clinicRoom';
/**
 * Key into the sim modifier registry (see KNOWN_MODIFIERS). Multipliers default to 1, additive keys to 0.
 * 'stepDurationMult' may be suffixed per slot kind: 'stepDurationMult:<slotKind>'.
 */
export type ModifierId = string;
/** Documented modifier keys. Content may only use these (optionally with the stepDurationMult slot-kind suffix). */
export const KNOWN_MODIFIERS = [
  'arrivalRateMult', 'callInCostMult', 'supplyCostMult', 'supplyDelayMult',
  'stepDurationMult', 'wageMult', 'hireCostMult', 'trainingSpeedMult', 'fatigueRateMult', 'incomeMult',
  'reputationGainMult', 'strainRateMult', 'wardCoverageBonus', 'researchSlots', 'trainingSlots', 'electiveCapacityPerDay',
] as const;
/** Union of the documented modifier keys. */
export type KnownModifierId = (typeof KNOWN_MODIFIERS)[number];

/** Lifecycle phase of a patient. */
export type PatientPhase = 'waiting' | 'treating' | 'recovering' | 'discharged' | 'died' | 'walkedOut';
/** Activity state of a staff member. */
export type StaffState = 'idle' | 'moving' | 'busy' | 'resting' | 'offShift' | 'training';
/** Admission policy. 'manual' = player admits, 'fifo' = longest wait first, 'acuity' = acuity first then longest wait. */
export type Policy = 'manual' | 'fifo' | 'acuity';
/** Player speed multiplier; 0 = paused. Changes steps per real second, never dt. */
export type Speed = 0 | 1 | 2 | 4;
/** Overall game status. 'collapsed' and 'won' freeze the sim logic. */
export type GameStatus = 'running' | 'collapsed' | 'won';
/** Why the ward collapsed. */
export type CollapseCause = 'strain' | 'debt';
/** UI language. */
export type Lang = 'fi' | 'en';
/** Translates an i18n key. The sim never calls this; renderer and UI do. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;
/** League metric id. */
export type MetricId = 'finance' | 'availability' | 'quality' | 'satisfaction' | 'wellbeing';
/** The five league metrics, each 0..100. */
export type Metrics = Record<MetricId, number>;
/** Rival behaviour archetype for a stage. */
export type RivalStrategy = 'steady' | 'aggressiveGrowth' | 'qualityFocus' | 'costCutting';
