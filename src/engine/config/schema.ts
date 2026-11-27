/** zod schemas for every config file. Strict objects, so a typo in a key is an error naming that key. */
import { z } from 'zod';

const num = z.number();
const int = z.number().int();
const posInt = z.number().int().positive();
const prob = z.number().min(0).max(1);
const pct = z.number().min(0).max(100);
const id = z.string().min(1);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a hex colour like #aabbcc');
const sixNums = z.array(num).length(6, 'must have exactly 6 entries (one per tier)');

const role = z.enum(['doctor', 'nurse', 'specialist', 'technician']);
const zone = z.enum(['emergency', 'ward', 'diagnostics', 'theatre', 'clinic']);
const slotKind = z.enum(['seat', 'triageDesk', 'bay', 'bed', 'imaging', 'pharmacy', 'hdu', 'lab', 'theatre', 'rehab', 'clinicRoom']);
const acuity = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const byRole = z.strictObject({ doctor: num, nurse: num, specialist: num, technician: num });
const metricKeys = { finance: pct, availability: pct, quality: pct, satisfaction: pct, wellbeing: pct };
const metrics = z.strictObject(metricKeys);
const partialMetrics = z.strictObject(metricKeys).partial();
const effects = z.record(z.string(), num);

export const simSchema = z.strictObject({
  tickSec: z.number().positive(), minutesPerTick: z.number().positive(), startFunds: num, startSupplies: num,
  startReputation: pct, collapseGraceMin: num, debtLimit: num, waitingSeats: int, corridorOverflowCap: int,
  wardCoverage: int, reassignMin: num,
  careTargetMinByAcuity: z.strictObject({ '1': num, '2': num, '3': num }),
  retainTicks: int, historyDays: posInt,
});

export const arrivalsSchema = z.strictObject({
  baseRatePerHour: num,
  hourCurve: z.array(num).length(24, 'must have 24 entries (one per hour)'),
  reputationRateMult: z.array(z.strictObject({ reputation: pct, mult: num })).min(1),
});

export const staffSchema = z.strictObject({
  wagePerDayByRole: byRole, fatiguePerMinBusy: num, fatigueRecoverPerMin: num, fatigueSlowAt: pct, fatigueSpeedMult: prob,
  forcedRestMin: num, callInCostByRole: byRole, callInDelayMin: num, callInDurationMin: num,
  startStaff: z.array(z.strictObject({ role, post: zone, count: int })),
  namePool: z.array(z.string()).min(1),
});

export const economySchema = z.strictObject({
  dailyGrant: num, supplyUnitCost: num, supplyBatchSize: posInt, supplyDelayMin: num, suppliesLowAt: num,
  supplyStorageCap: num, reputationLossPerDeath: num, reputationLossPerWalkout: num, fullRepGainWaitMin: num,
});

export const strainSchema = z.strictObject({
  perWaitingOverCapacity: num, perAcuity1Waiting: num, acuity1GraceMin: num, perFatiguedStaff: num, perSuppliesEmpty: num,
  recoveryPerMin: num, deathSpike: num, warnAt: pct, criticalAt: pct,
});

export const renderSchema = z.strictObject({
  tileWidthPx: z.number().positive(), tileHeightPx: z.number().positive(), elevationPxPerMeter: num,
  zoomMin: z.number().positive(), zoomMax: z.number().positive(), panSpeedPxPerSec: num, wheelZoomStep: z.number().gt(1),
  fitPaddingPx: num, wallHeightMeters: num, furnitureHeightMeters: num,
  kindOrder: z.strictObject({ floor: num, furniture: num, agent: num, overlay: num }),
  moveTweenSec: num,
  postWaypoints: z.strictObject({ emergency: z.string().min(1), ward: z.string().min(1), diagnostics: z.string().min(1), theatre: z.string().min(1), clinic: z.string().min(1) }),
  restWaypoint: z.string().min(1),
  corridorWaypoints: z.array(z.string().min(1)),
  walkSpeedMps: z.number().positive(),
  palette: z.record(z.string(), hex),
});

export const marketSchema = z.strictObject({
  roundDays: posInt, winRounds: posInt, minDayForWin: posInt, minWinScore: pct,
  weights: z.strictObject({ finance: num, availability: num, quality: num, satisfaction: num, wellbeing: num }),
  windowDays: posInt,
  finance: z.strictObject({ fundsTargetByTier: sixNums, dailyNetRefByTier: sixNums, fundsWeight: prob }),
  availability: z.strictObject({ inTimeWeight: prob, lostPenaltyMult: num }),
  quality: z.strictObject({ deathPenaltyMult: num }),
  satisfaction: z.strictObject({ reputationWeight: prob, waitRefMin: num }),
  wellbeing: z.strictObject({ fatigueWeight: prob }),
  rivalCatchUp: z.strictObject({ gapStartPts: num, maxBonusMult: num, trailGapPts: num, maxEaseMult: num }),
  rivalAdapt: z.strictObject({ fromStage: posInt, adaptGain: num, adaptMaxBonusPts: num }),
  rivalCeilingMax: pct,
});

const rivalStage = z.strictObject({
  fromDay: posInt,
  strategy: z.enum(['steady', 'aggressiveGrowth', 'qualityFocus', 'costCutting']),
  driftPerDay: partialMetrics, noisePerDay: num, ceiling: metrics, newsKey: z.string().optional(),
});
export const rivalsSchema = z.array(z.strictObject({
  id, name: z.string().min(1), color: hex, start: metrics, meanReversion: prob, floor: metrics,
  stages: z.array(rivalStage).min(1), descriptionKey: id,
}));

const step = z.strictObject({
  zone, slotKind,
  staff: z.array(z.strictObject({ role, specialty: z.string().optional(), count: posInt })),
  durationMin: z.number().positive(), supplies: num,
});
const condition = z.strictObject({
  id, nameKey: id, acuity: z.array(acuity).min(1), minTier: z.number().int().min(1).max(6), weight: num,
  steps: z.array(step).min(1), income: num, reputationGain: num,
  decayPerMinByAcuity: z.strictObject({ '1': num, '2': num, '3': num }), walkoutAtZero: z.boolean(),
});
export const conditionsSchema = z.array(condition);

const room = z.strictObject({ id, x: num, y: num, w: z.number().positive(), h: z.number().positive(), labelKey: id, unlockTier: z.number().int().min(1).max(6) });
const slot = z.strictObject({ id, kind: slotKind, roomId: id, x: num, y: num, unlockTier: z.number().int().min(1).max(6) });
const waypoint = z.strictObject({ id, x: num, y: num });
export const layoutSchema = z.strictObject({
  rooms: z.array(room).min(1), slots: z.array(slot), entrance: z.strictObject({ x: num, y: num }), waypoints: z.array(waypoint),
});
/** Layout content pack: more rooms, slots and waypoints. The entrance stays in the base file. */
export const layoutPackSchema = z.strictObject({
  rooms: z.array(room).default([]), slots: z.array(slot).default([]), waypoints: z.array(waypoint).default([]),
});

const tier = z.number().int().min(1).max(6);
export const progressionSchema = z.strictObject({
  tiers: z.array(z.strictObject({
    tier, nameKey: id, minReputation: pct, requiredUpgradeIds: z.array(id), planWidthM: z.number().positive(),
    planHeightM: z.number().positive(), debtLimit: num, dailyGrant: num, arrivalMult: num,
  })).min(1),
});

export const upgradesSchema = z.array(z.strictObject({
  id, nameKey: id, descKey: id, tier, cost: num, minReputation: pct, requires: z.array(id), exclusiveGroup: z.string().optional(),
  unlocks: z.strictObject({ slotIds: z.array(id).optional(), roomIds: z.array(id).optional(), conditionIds: z.array(id).optional(), specialtyIds: z.array(id).optional() }),
  effects, improves: z.array(z.enum(['finance', 'availability', 'quality', 'satisfaction', 'wellbeing'])),
  repeatableMax: posInt.optional(), dailyCost: num.optional(),
}));

export const researchSchema = z.array(z.strictObject({
  id, nameKey: id, descKey: id, tier, cost: num, durationDays: posInt, requires: z.array(id), effects,
  unlocks: z.strictObject({ conditionIds: z.array(id).optional(), upgradeIds: z.array(id).optional() }),
}));

export const contractsSchema = z.array(z.strictObject({
  id, nameKey: id, tier, offerFromDay: posInt, durationDays: posInt,
  goal: z.strictObject({
    metric: z.enum(['finance', 'availability', 'quality', 'satisfaction', 'wellbeing', 'avgWaitMin', 'deathsPer100']),
    op: z.enum(['>=', '<=']), value: num,
  }),
  rewardFunds: num, rewardReputation: num, penaltyFunds: num, penaltyReputation: num,
}));

export const accreditationSchema = z.strictObject({
  levels: z.array(z.strictObject({
    level: posInt, auditDay: posInt, minMetrics: partialMetrics, requiredUpgradeIds: z.array(id), rewardEffects: effects,
    failReputation: num, retryAfterDays: posInt,
  })),
});

export const automationSchema = z.strictObject({
  rules: z.array(z.strictObject({
    id, nameKey: id, kind: z.enum(['autoOrderSupplies', 'autoCallIn', 'autoRest', 'hourPolicy']), defaultParam: num,
    unlockedBy: z.string().nullable(), costPerDay: num,
  })),
});

export const financeSchema = z.strictObject({
  loanLimitByTier: sixNums, interestPctPerDay: num, emergencyFundingAmountByTier: sixNums, emergencyCooldownDays: posInt,
  emergencyReputationCost: num,
});

export const hiringSchema = z.strictObject({
  poolSize: int, refreshDays: posInt, skillWageMult: z.array(num).length(5, 'must have 5 entries (skill 1..5)'),
  hireCostWageMult: num,
  trainingPrograms: z.array(z.strictObject({
    id, nameKey: id, fromSkill: z.number().int().min(1).max(4), durationDays: posInt, cost: num, specialtyId: z.string().optional(),
  })),
  quitRiskPerDayAtLowWellbeing: prob,
});

export const wardEventsSchema = z.array(z.strictObject({
  id, nameKey: id, minTier: tier, chancePerDay: prob, durationDays: posInt, warnMin: num, effects,
}));

export const marketEventsSchema = z.array(z.strictObject({
  id, nameKey: id, newsKey: id, minDay: posInt, chancePerDay: prob, durationDays: posInt, cooldownDays: num, effects,
  rivalDrift: partialMetrics.optional(), targetRivalId: z.string().optional(),
}));

export const outpatientSchema = z.strictObject({
  referralsPerDayByTier: sixNums, waitTargetDays: num, appointmentSlotMin: num, priorityBelowEmergency: z.boolean(),
});

export const botOrderSchema = z.array(id);
