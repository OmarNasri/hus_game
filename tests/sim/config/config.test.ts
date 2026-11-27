import { describe, expect, it } from 'vitest';
import type {
  ArrivalConfig, ConditionConfig, EconomyConfig, LayoutConfig, MarketConfig,
  RenderConfig, RivalConfig, StaffConfig, StrainConfig,
} from '../../../src/engine/contracts/config';

const RAW = import.meta.glob('/config/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = <T>(name: string): T => {
  const text = RAW[`/config/${name}`];
  if (text === undefined) throw new Error(`missing config/${name}`);
  return JSON.parse(text) as T;
};

const METRICS = ['finance', 'availability', 'quality', 'satisfaction', 'wellbeing'];
const ROLES = ['doctor', 'nurse', 'specialist', 'technician'];
const num = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
/** Asserts the object has exactly the given keys, all finite numbers. */
function numbers(o: object, keys: string[]): void {
  expect(Object.keys(o).sort()).toEqual([...keys].sort());
  for (const k of keys) expect(num((o as Record<string, unknown>)[k]), k).toBe(true);
}
const metricsOk = (m: object, lo = 0, hi = 100): void => {
  numbers(m, METRICS);
  for (const k of METRICS) {
    const v = (m as Record<string, number>)[k]!;
    expect(v).toBeGreaterThanOrEqual(lo);
    expect(v).toBeLessThanOrEqual(hi);
  }
};
const composite = (m: Record<string, number>, w: Record<string, number>): number =>
  METRICS.reduce((s, k) => s + w[k]! * m[k]!, 0) / 100;

describe('arrivals.json', () => {
  const a = load<ArrivalConfig>('arrivals.json');
  it('matches the contract', () => {
    numbers({ baseRatePerHour: a.baseRatePerHour }, ['baseRatePerHour']);
    expect(Object.keys(a).sort()).toEqual(['baseRatePerHour', 'hourCurve', 'reputationRateMult', 'tierRateMult']);
    expect(a.baseRatePerHour).toBe(1.5);
    expect(a.hourCurve).toHaveLength(24);
    for (const v of a.hourCurve) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThanOrEqual(1); }
    expect(Math.max(...a.hourCurve)).toBe(1);
    expect(a.tierRateMult).toEqual([1, 1, 1, 1, 1, 1]);
    const pts = a.reputationRateMult;
    expect(pts.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < pts.length; i++) expect(pts[i]!.reputation).toBeGreaterThan(pts[i - 1]!.reputation);
    expect(pts.find((p) => p.reputation === 50)?.mult).toBe(1);
  });
  it('has no SimConfig keys', () => {
    for (const k of ['waitingSeats', 'corridorOverflowCap', 'retainTicks', 'historyDays']) expect(k in a).toBe(false);
  });
});

describe('conditions.json', () => {
  const cs = load<ConditionConfig[]>('conditions.json');
  it('has the 4 starter conditions with valid steps', () => {
    expect(cs.map((c) => c.id)).toEqual(['minor-injury', 'infection', 'fracture', 'cardiac-event']);
    for (const c of cs) {
      expect(c.nameKey).toBe(`condition.${c.id}`);
      expect(c.minTier).toBe(1);
      expect(c.weight).toBeGreaterThan(0);
      expect(c.income).toBeGreaterThan(0);
      expect(c.reputationGain).toBeGreaterThan(0);
      expect(c.acuity.length).toBeGreaterThan(0);
      for (const ac of c.acuity) expect([1, 2, 3]).toContain(ac);
      numbers(c.decayPerMinByAcuity, ['1', '2', '3']);
      expect(c.decayPerMinByAcuity['1']).toBeGreaterThan(c.decayPerMinByAcuity['2']);
      expect(c.decayPerMinByAcuity['2']).toBeGreaterThan(c.decayPerMinByAcuity['3']);
      expect(c.steps.length).toBeGreaterThan(0);
      for (const s of c.steps) {
        expect(['emergency', 'ward']).toContain(s.zone);
        expect(s.slotKind).toBe(s.zone === 'emergency' ? 'bay' : 'bed');
        expect(s.durationMin).toBeGreaterThan(0);
        expect(s.supplies).toBeGreaterThanOrEqual(0);
        for (const st of s.staff) { expect(ROLES).toContain(st.role); expect(st.count).toBeGreaterThanOrEqual(1); }
      }
      if (c.acuity.includes(3)) expect(c.walkoutAtZero).toBe(true);
    }
  });
  it('matches the GDD table', () => {
    const by = Object.fromEntries(cs.map((c) => [c.id, c]));
    expect(by['minor-injury']!.income).toBe(80);
    expect(by['infection']!.income).toBe(220);
    expect(by['fracture']!.income).toBe(300);
    expect(by['cardiac-event']!.income).toBe(600);
    expect(by['infection']!.steps.map((s) => [s.durationMin, s.supplies])).toEqual([[10, 0], [90, 2]]);
    expect(by['fracture']!.steps.map((s) => [s.durationMin, s.supplies])).toEqual([[25, 2], [60, 1]]);
    expect(by['cardiac-event']!.steps.map((s) => [s.durationMin, s.supplies])).toEqual([[20, 2], [120, 3]]);
    expect(by['cardiac-event']!.acuity).toEqual([1]);
    expect(by['fracture']!.acuity).toEqual([2]);
  });
});

describe('staff.json', () => {
  const s = load<StaffConfig>('staff.json');
  it('matches the contract', () => {
    expect(Object.keys(s).sort()).toEqual([
      'callInCostByRole', 'callInDelayMin', 'callInDurationMin', 'fatiguePerMinBusy', 'fatigueRecoverPerMin',
      'fatigueSlowAt', 'fatigueSpeedMult', 'forcedRestMin', 'namePool', 'startStaff', 'wagePerDayByRole',
    ]);
    numbers(s.wagePerDayByRole, ROLES);
    numbers(s.callInCostByRole, ROLES);
    expect(s.wagePerDayByRole.doctor).toBe(160);
    expect(s.wagePerDayByRole.nurse).toBe(100);
    for (const r of ROLES) expect(s.callInCostByRole[r as 'doctor']).toBeGreaterThan(s.wagePerDayByRole[r as 'doctor']);
    expect(s.fatigueSlowAt).toBe(70);
    expect(s.fatigueSpeedMult).toBe(0.7);
    expect(s.callInDelayMin).toBe(30);
    expect(s.callInDurationMin).toBe(480);
    expect(s.namePool.length).toBeGreaterThanOrEqual(10);
    expect(new Set(s.namePool).size).toBe(s.namePool.length);
  });
  it('starts with 2 doctors and 3 nurses in tier 1 zones', () => {
    const n = (role: string): number => s.startStaff.filter((x) => x.role === role).reduce((a, x) => a + x.count, 0);
    expect(n('doctor')).toBe(2);
    expect(n('nurse')).toBe(3);
    for (const x of s.startStaff) expect(['emergency', 'ward']).toContain(x.post);
    expect(s.startStaff.some((x) => x.post === 'ward' && x.role === 'nurse')).toBe(true);
  });
});

describe('economy.json and strain.json', () => {
  it('economy matches the contract', () => {
    const e = load<EconomyConfig>('economy.json');
    numbers(e, ['dailyGrant', 'supplyUnitCost', 'supplyBatchSize', 'supplyDelayMin', 'suppliesLowAt', 'supplyStorageCap',
      'reputationLossPerDeath', 'reputationLossPerWalkout', 'fullRepGainWaitMin']);
    expect(e.dailyGrant).toBe(300);
    expect(e.supplyUnitCost).toBe(10);
    expect(e.supplyBatchSize).toBe(10);
    expect(e.supplyDelayMin).toBe(20);
    expect(e.supplyStorageCap).toBeGreaterThanOrEqual(e.supplyBatchSize);
    expect(e.reputationLossPerDeath).toBeGreaterThan(e.reputationLossPerWalkout);
  });
  it('strain matches the contract', () => {
    const s = load<StrainConfig>('strain.json');
    numbers(s, ['perWaitingOverCapacity', 'perAcuity1Waiting', 'acuity1GraceMin', 'perFatiguedStaff', 'perSuppliesEmpty',
      'recoveryPerMin', 'deathSpike', 'warnAt', 'criticalAt']);
    expect(s.warnAt).toBe(60);
    expect(s.criticalAt).toBe(85);
    for (const v of Object.values(s)) expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe('layout.json', () => {
  const l = load<LayoutConfig>('layout.json');
  const PLAN_W = 40, PLAN_H = 24;
  it('has 7 rooms inside the 40x24 plan without overlap', () => {
    expect(l.rooms).toHaveLength(7);
    for (const r of l.rooms) {
      expect(r.labelKey).toBe(`room.${r.id}`);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(PLAN_W);
      expect(r.y + r.h).toBeLessThanOrEqual(PLAN_H);
      expect(r.unlockTier).toBe(1);
    }
    for (let i = 0; i < l.rooms.length; i++) for (let j = i + 1; j < l.rooms.length; j++) {
      const a = l.rooms[i]!, b = l.rooms[j]!;
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      expect(overlap, `${a.id} vs ${b.id}`).toBe(false);
    }
    expect(new Set(l.rooms.map((r) => r.id)).size).toBe(7);
  });
  it('has tier 1 slot counts: 6 seats, 1 triage desk, 3 bays, 4 beds', () => {
    const count = (k: string): number => l.slots.filter((s) => s.kind === k).length;
    expect(count('seat')).toBe(6);
    expect(count('triageDesk')).toBe(1);
    expect(count('bay')).toBe(3);
    expect(count('bed')).toBe(4);
    expect(l.slots).toHaveLength(14);
    expect(new Set(l.slots.map((s) => s.id)).size).toBe(l.slots.length);
  });
  it('slots lie inside their room, with the right room per kind', () => {
    const roomOf: Record<string, string> = { seat: 'waiting-room', triageDesk: 'triage', bay: 'emergency', bed: 'ward' };
    for (const s of l.slots) {
      const r = l.rooms.find((x) => x.id === s.roomId);
      expect(r, s.id).toBeDefined();
      expect(s.x).toBeGreaterThan(r!.x);
      expect(s.x).toBeLessThan(r!.x + r!.w);
      expect(s.y).toBeGreaterThan(r!.y);
      expect(s.y).toBeLessThan(r!.y + r!.h);
      expect(s.roomId).toBe(roomOf[s.kind]);
      expect(s.unlockTier).toBe(1);
    }
  });
  it('entrance and waypoints lie on the plan with unique ids', () => {
    for (const p of [l.entrance, ...l.waypoints]) {
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(PLAN_W);
      expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(PLAN_H);
    }
    expect(new Set(l.waypoints.map((w) => w.id)).size).toBe(l.waypoints.length);
  });
});

describe('render.json', () => {
  const r = load<RenderConfig>('render.json');
  it('has the isometric keys', () => {
    expect(r.tileWidthPx).toBe(64);
    expect(r.tileHeightPx).toBe(32);
    expect(r.tileWidthPx / r.tileHeightPx).toBe(2);
    expect(r.elevationPxPerMeter).toBe(24);
    expect(r.zoomMin).toBe(0.35);
    expect(r.zoomMax).toBe(2);
    expect(r.wheelZoomStep).toBeGreaterThan(1);
    for (const k of ['panSpeedPxPerSec', 'fitPaddingPx', 'wallHeightMeters', 'furnitureHeightMeters', 'moveTweenSec']) {
      expect(num((r as unknown as Record<string, unknown>)[k]), k).toBe(true);
    }
    const ko = r.kindOrder;
    expect(ko.floor < ko.furniture && ko.furniture < ko.agent && ko.agent < ko.overlay).toBe(true);
  });
  it('palette has the required hex colours', () => {
    for (const k of ['floor', 'wall', 'acuity1', 'acuity2', 'acuity3', 'doctor', 'nurse', 'selection']) {
      expect(r.palette[k], k).toBeDefined();
    }
    for (const [k, v] of Object.entries(r.palette)) expect(v, k).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('market.json', () => {
  const m = load<MarketConfig>('market.json');
  it('matches GDD 4.8/4.9', () => {
    expect(m.roundDays).toBe(7);
    expect(m.winRounds).toBe(3);
    expect(m.minDayForWin).toBe(140);
    expect(m.minWinScore).toBe(72);
    expect(m.windowDays).toBe(7);
    expect(m.rivalCeilingMax).toBe(92);
    numbers(m.weights, METRICS);
    expect(m.weights).toEqual({ finance: 25, availability: 30, quality: 20, satisfaction: 15, wellbeing: 10 });
    expect(Object.values(m.weights).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('has per-tier finance tables of 6 increasing entries', () => {
    for (const arr of [m.finance.fundsTargetByTier, m.finance.dailyNetRefByTier]) {
      expect(arr).toHaveLength(6);
      for (let i = 1; i < 6; i++) expect(arr[i]).toBeGreaterThan(arr[i - 1]!);
      for (const v of arr) expect(v).toBeGreaterThan(0);
    }
    expect(m.finance.fundsWeight).toBe(0.5);
  });
  it('has sane sub-configs', () => {
    expect(m.availability.inTimeWeight).toBeGreaterThan(0);
    expect(m.availability.inTimeWeight).toBeLessThan(1);
    expect(m.availability.lostPenaltyMult).toBe(2);
    expect(m.quality.deathPenaltyMult).toBe(4);
    expect(m.satisfaction.reputationWeight).toBeGreaterThanOrEqual(0);
    expect(m.satisfaction.reputationWeight).toBeLessThanOrEqual(1);
    expect(m.satisfaction.waitRefMin).toBeGreaterThan(0);
    expect(m.wellbeing.fatigueWeight).toBeGreaterThanOrEqual(0);
    expect(m.wellbeing.fatigueWeight).toBeLessThanOrEqual(1);
    expect(m.rivalCatchUp.maxBonusMult).toBeGreaterThanOrEqual(1);
    expect(m.rivalCatchUp.maxEaseMult).toBeGreaterThan(0);
    expect(m.rivalCatchUp.maxEaseMult).toBeLessThan(1);
    expect(m.rivalCatchUp.gapStartPts).toBeGreaterThan(0);
    expect(m.rivalCatchUp.trailGapPts).toBeGreaterThan(0);
    expect(m.rivalAdapt.fromStage).toBe(4);
    expect(m.rivalAdapt.adaptGain).toBeGreaterThan(0);
    expect(m.rivalAdapt.adaptMaxBonusPts).toBeGreaterThan(0);
  });
});

describe('rivals.json', () => {
  const rivals = load<RivalConfig[]>('rivals.json');
  const m = load<MarketConfig>('market.json');
  const INVENTED = ['Sinikallio Terveys', 'Koivuniemi Lääkärikeskus', 'Valonkaari Klinikat', 'Pohjantähti Klinikat', 'Merikaari Terveys'];
  it('holds the M1 roster of two invented rivals', () => {
    expect(rivals.map((r) => r.id)).toEqual(['sinikallio', 'koivuniemi']);
    expect(rivals.map((r) => r.name)).toEqual(['Sinikallio Terveys', 'Koivuniemi Lääkärikeskus']);
    for (const r of rivals) expect(INVENTED).toContain(r.name);
    expect(rivals.map((r) => r.stages[0]!.strategy)).toEqual(['steady', 'qualityFocus']);
  });
  it('is structurally valid', () => {
    for (const r of rivals) {
      expect(r.descriptionKey).toBe(`rival.${r.id}.desc`);
      expect(r.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(r.meanReversion).toBeGreaterThanOrEqual(0);
      expect(r.meanReversion).toBeLessThanOrEqual(1);
      metricsOk(r.start);
      metricsOk(r.floor);
      expect(r.stages.length).toBeGreaterThanOrEqual(1);
      expect(r.stages[0]!.fromDay).toBe(1);
      for (let i = 1; i < r.stages.length; i++) expect(r.stages[i]!.fromDay).toBeGreaterThan(r.stages[i - 1]!.fromDay);
      for (const s of r.stages) {
        metricsOk(s.ceiling, 0, m.rivalCeilingMax);
        expect(s.noisePerDay).toBeGreaterThanOrEqual(0);
        for (const [k, v] of Object.entries(s.driftPerDay)) { expect(METRICS).toContain(k); expect(num(v)).toBe(true); }
        for (const k of METRICS) {
          expect(r.floor[k as 'finance']).toBeLessThanOrEqual(r.start[k as 'finance']);
          expect(r.start[k as 'finance']).toBeLessThanOrEqual(s.ceiling[k as 'finance']);
        }
      }
    }
  });
  it('start composites are near 64 and stage 1 ceilings near 70', () => {
    for (const r of rivals) {
      expect(Math.abs(composite(r.start, m.weights) - 64)).toBeLessThanOrEqual(2);
      expect(Math.abs(composite(r.stages[0]!.ceiling, m.weights) - 70)).toBeLessThanOrEqual(1.5);
    }
  });
});
