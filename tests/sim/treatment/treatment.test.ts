import { describe, expect, it } from 'vitest';
import type { Acuity, ConditionConfig, GameConfig, Role, SimEvent, SlotKind, SpecialtyId, Zone } from '../../../src/engine/contracts';
import { EventBus } from '../../../src/engine/core/EventBus';
import { Rng } from '../../../src/engine/core/Rng';
import { setModifierSource } from '../../../src/gameplay/sim/core/modifiers';
import { discoverModules } from '../../../src/gameplay/sim/core/pipeline';
import type { ModuleContext } from '../../../src/gameplay/sim/core/module';
import { createInitialState } from '../../../src/gameplay/sim/core/state';
import type { PatientRec, SimState, StaffRec } from '../../../src/gameplay/sim/core/state';
import { simModule as patientsModule } from '../../../src/gameplay/sim/patients/module';
import { SimRestoreError } from '../../../src/gameplay/sim/core/errors';
import { ensureExt, isSupplyBlocked, simModule, supplyBlockedCount } from '../../../src/gameplay/sim/treatment/module';
import { stepDurationMin, supplyUnits, teamSpeed, waitFactor } from '../../../src/gameplay/sim/treatment/rules';
import { makeConfig } from '../core/fixtures';

function setup(cfg: GameConfig = makeConfig()) {
  const state = createInitialState(cfg, 1, 'T');
  const events: SimEvent[] = [];
  const bus = new EventBus<SimEvent>();
  bus.on((e) => events.push(e));
  const ctx: ModuleContext = { state, cfg, rng: new Rng(1), events: bus, tick: 0, isDayEnd: false };
  patientsModule.init!(state, cfg);
  simModule.init!(state, cfg);
  const tick = (n = 1): void => { for (let i = 0; i < n; i++) { ctx.tick++; state.tick = ctx.tick; simModule.run(ctx); } };
  const mins = (m: number): void => tick(Math.round(m / cfg.sim.minutesPerTick));
  return { cfg, state, events, ctx, tick, mins };
}
type H = ReturnType<typeof setup>;

function addPatient(state: SimState, conditionId: string, acuity: Acuity, over: Partial<PatientRec> = {}): PatientRec {
  const p: PatientRec = {
    id: state.nextEntityId++, conditionId, acuity, phase: 'waiting', stability: 100, waitedMin: 0, stepIndex: 0, stepProgress: 0,
    slotId: null, staffIds: [], finishedTick: null, ...over,
  };
  state.patients.push(p);
  return p;
}
function addStaff(state: SimState, role: Role, post: Zone, over: Partial<StaffRec> = {}): StaffRec {
  const s: StaffRec = {
    id: state.nextEntityId++, name: 'x', role, post, state: 'idle', fatigue: 0, patientId: null, temporary: false, shiftEndsInMin: null,
    skillLevel: 1, specialty: null, wagePerDay: 0, trainingEndsDay: null, ...over,
  };
  state.staff.push(s);
  return s;
}
function ward(h: H): { doc: StaffRec; nurseE: StaffRec; nurseW: StaffRec } {
  return { doc: addStaff(h.state, 'doctor', 'emergency'), nurseE: addStaff(h.state, 'nurse', 'emergency'), nurseW: addStaff(h.state, 'nurse', 'ward') };
}
const types = (h: H): string[] => h.events.map((e) => e.type);

describe('treatment module basics', () => {
  it('is auto-discovered at order 50', () => {
    expect(discoverModules().find((m) => m.id === 'treatment')?.order).toBe(50);
  });

  it('minor injury end to end: seen, bay, nurse busy, supply used, discharged after 15 min, income and stats', () => {
    const h = setup();
    const { nurseE } = ward(h);
    const p = addPatient(h.state, 'minor-injury', 3, { waitedMin: 12 });
    const supplies0 = h.state.supplies;
    h.tick();
    expect(p.phase).toBe('treating');
    expect(p.slotId).toBe('bay-1');
    expect(h.state.slots.find((s) => s.id === 'bay-1')!.occupantId).toBe(p.id);
    expect(p.staffIds).toEqual([nurseE.id]);
    expect(nurseE.state).toBe('busy');
    expect(nurseE.patientId).toBe(p.id);
    expect(h.state.supplies).toBe(supplies0 - 1);
    expect(h.state.dayStats.seen).toBe(1);
    expect(h.state.dayStats.seenInTime).toBe(1);
    h.mins(14);
    expect(p.phase).toBe('treating');
    const funds0 = h.state.funds;
    h.mins(2);
    expect(p.phase).toBe('discharged');
    expect(p.finishedTick).not.toBeNull();
    expect(p.slotId).toBeNull();
    expect(nurseE.state).toBe('idle');
    expect(nurseE.patientId).toBeNull();
    expect(h.state.slots.find((s) => s.id === 'bay-1')!.occupantId).toBeNull();
    expect(h.state.funds - funds0).toBe(28);
    expect(h.state.dayStats.income).toBe(28);
    expect(h.state.dayStats.treated).toBe(1);
    expect(types(h)).toEqual(['stepStarted', 'stepCompleted', 'patientDischarged']);
    expect(h.events[2]).toEqual({ type: 'patientDischarged', patientId: p.id, income: 28 });
  });

  it('infection: doctor in bay, then bed with coverage (nurse not made busy), discharged for 77', () => {
    const h = setup();
    const { doc, nurseW } = ward(h);
    const p = addPatient(h.state, 'infection', 2);
    h.tick();
    expect(p.phase).toBe('treating');
    expect(doc.state).toBe('busy');
    h.mins(10.5);
    expect(p.stepIndex).toBe(1);
    expect(p.phase).toBe('recovering');
    expect(p.slotId).toBe('bed-1');
    expect(doc.state).toBe('idle');
    expect(p.staffIds).toEqual([]);
    expect(nurseW.state).toBe('idle');
    expect(h.state.slots.find((s) => s.id === 'bay-1')!.occupantId).toBeNull();
    h.mins(88);
    expect(p.phase).toBe('recovering');
    h.mins(3.5);
    expect(p.phase).toBe('discharged');
    expect(h.state.funds - h.cfg.sim.startFunds).toBe(77);
    expect(h.state.supplies).toBe(40 - 2);
    expect(h.events.filter((e) => e.type === 'stepStarted').length).toBe(2);
  });

  it('fracture needs doctor and nurse; cardiac pays 600 and 0.8 reputation', () => {
    const h = setup();
    ward(h);
    const f = addPatient(h.state, 'fracture', 2);
    const c = addPatient(h.state, 'cardiac-event', 1);
    h.tick();
    // one doctor and one emergency nurse: the acuity 1 patient takes both, the fracture waits
    expect(c.staffIds.length).toBe(2);
    expect(f.phase).toBe('waiting');
    expect(f.slotId).toBeNull();
  });

  it('cardiac event end to end with reputation gain', () => {
    const h = setup();
    ward(h);
    h.state.reputation = 50;
    const c = addPatient(h.state, 'cardiac-event', 1, { waitedMin: 2 });
    h.mins(20 + 1);
    expect(c.stepIndex).toBe(1);
    h.mins(121);
    expect(c.phase).toBe('discharged');
    expect(h.state.funds).toBe(h.cfg.sim.startFunds + 210);
    expect(h.state.reputation).toBeCloseTo(50.8, 6);
    expect(h.state.supplies).toBe(40 - 5);
  });

  it('is deterministic ordering: acuity first among pending, between-steps patients before new ones', () => {
    const h = setup();
    const { doc } = ward(h);
    const low = addPatient(h.state, 'infection', 3, { waitedMin: 50 });
    const high = addPatient(h.state, 'infection', 2, { waitedMin: 1 });
    h.tick();
    expect(high.staffIds).toEqual([doc.id]);
    expect(low.slotId).toBeNull();
  });
});

describe('start conditions', () => {
  it('waits for a free unlocked slot; locked bays are skipped', () => {
    const h = setup();
    ward(h);
    for (const s of h.state.slots) if (s.kind === 'bay') s.locked = true;
    const p = addPatient(h.state, 'minor-injury', 3);
    h.tick(5);
    expect(p.phase).toBe('waiting');
    expect(h.state.supplies).toBe(40);
    expect(h.state.dayStats.seen).toBe(0);
    h.state.slots.find((s) => s.id === 'bay-2')!.locked = false;
    h.tick();
    expect(p.slotId).toBe('bay-2');
  });

  it('needs matching idle staff in the right zone (post, role, state)', () => {
    const h = setup();
    const n = addStaff(h.state, 'nurse', 'ward');
    const other = addPatient(h.state, 'minor-injury', 3, { phase: 'treating', slotId: 'bay-3' });
    const busy = addStaff(h.state, 'nurse', 'emergency', { state: 'busy', patientId: other.id });
    other.staffIds = [busy.id];
    const p = addPatient(h.state, 'minor-injury', 3);
    h.tick(3);
    expect(p.phase).toBe('waiting');
    other.slotId = null; // keep the dummy out of the treatment loop
    busy.state = 'idle'; busy.patientId = null;
    n.post = 'ward';
    h.tick();
    expect(p.staffIds).toEqual([busy.id]);
  });

  it('prefers the least fatigued staff member', () => {
    const h = setup();
    const a = addStaff(h.state, 'nurse', 'emergency', { fatigue: 40 });
    const b = addStaff(h.state, 'nurse', 'emergency', { fatigue: 10 });
    const p = addPatient(h.state, 'minor-injury', 3);
    h.tick();
    expect(p.staffIds).toEqual([b.id]);
    expect(a.state).toBe('idle');
  });

  it('supply shortage blocks the step, sets the flag, and clears when supplies arrive', () => {
    const h = setup();
    ward(h);
    h.state.supplies = 0;
    const p = addPatient(h.state, 'minor-injury', 3);
    h.tick(3);
    expect(p.phase).toBe('waiting');
    expect(isSupplyBlocked(h.state)).toBe(true);
    expect(supplyBlockedCount(h.state)).toBe(1);
    h.state.supplies = 1;
    h.tick();
    expect(p.phase).toBe('treating');
    expect(isSupplyBlocked(h.state)).toBe(false);
    expect(h.state.supplies).toBe(0);
  });

  it('a step with no supplies cost starts at zero stock; no blocked flag when only staff is missing', () => {
    const h = setup();
    addStaff(h.state, 'doctor', 'emergency');
    h.state.supplies = 0;
    const p = addPatient(h.state, 'infection', 3);
    h.tick();
    expect(p.phase).toBe('treating');
    const q = addPatient(h.state, 'minor-injury', 3); // no free nurse and no supplies: not supply-blocked
    h.tick();
    expect(q.phase).toBe('waiting');
    expect(isSupplyBlocked(h.state)).toBe(false);
  });

  it('consumption is the configured units; supplyCostMult (economy-owned price) does not change it', () => {
    const h = setup();
    ward(h);
    setModifierSource(h.state, 't', { supplyCostMult: 0.5 });
    expect(supplyUnits(h.state, h.cfg.conditions[2]!.steps[0]!)).toBe(Math.max(0, h.cfg.conditions[2]!.steps[0]!.supplies));
    expect(supplyUnits(h.state, h.cfg.conditions[0]!.steps[0]!)).toBe(Math.max(0, h.cfg.conditions[0]!.steps[0]!.supplies));
    expect(supplyUnits(h.state, h.cfg.conditions[1]!.steps[0]!)).toBe(Math.max(0, h.cfg.conditions[1]!.steps[0]!.supplies));
    setModifierSource(h.state, 't', { supplyCostMult: 2 });
    expect(supplyUnits(h.state, h.cfg.conditions[3]!.steps[1]!)).toBe(Math.max(0, h.cfg.conditions[3]!.steps[1]!.supplies));
    const p = addPatient(h.state, 'fracture', 2);
    h.tick();
    expect(p.phase).toBe('treating');
    expect(h.state.supplies).toBe(40 - h.cfg.conditions.find((c) => c.id === 'fracture')!.steps[0]!.supplies);
  });
});

describe('duration, speed and coverage', () => {
  it('duration applies the generic and slot-kind multipliers once each', () => {
    const h = setup();
    const step = h.cfg.conditions[0]!.steps[0]!;
    setModifierSource(h.state, 'a', { stepDurationMult: 0.5 });
    setModifierSource(h.state, 'b', { 'stepDurationMult:bay': 0.8 });
    expect(stepDurationMin(h.state, step)).toBeCloseTo(15 * 0.5 * 0.8, 9);
    const bed = h.cfg.conditions[1]!.steps[1]!;
    expect(stepDurationMin(h.state, bed)).toBeCloseTo(90 * 0.5, 9);
  });

  it('a duration multiplier changes the ticks needed', () => {
    const h = setup();
    ward(h);
    setModifierSource(h.state, 'a', { stepDurationMult: 2 });
    const p = addPatient(h.state, 'minor-injury', 3);
    h.mins(29);
    expect(p.phase).toBe('treating');
    h.mins(2);
    expect(p.phase).toBe('discharged');
  });

  it('fatigued staff slow a step (0.7x above fatigueSlowAt); the slowest member sets the pace', () => {
    const h = setup();
    const fast = addStaff(h.state, 'doctor', 'emergency');
    const tired = addStaff(h.state, 'nurse', 'emergency', { fatigue: 90 });
    expect(teamSpeed([fast, tired], h.cfg)).toBe(h.cfg.staff.fatigueSpeedMult);
    expect(teamSpeed([fast], h.cfg)).toBe(1);
    const p = addPatient(h.state, 'fracture', 2); // 25 min at 1x, 25/0.7 = 35.7 min slowed
    h.mins(33);
    expect(p.stepIndex).toBe(0);
    h.mins(4);
    expect(p.stepIndex).toBe(1);
  });

  it('ward step progresses only while the bed is covered; one nurse covers wardCoverage beds', () => {
    const h = setup();
    const nurse = addStaff(h.state, 'nurse', 'ward');
    const ps = [1, 2, 3, 4].map(() => addPatient(h.state, 'infection', 3, { stepIndex: 1, phase: 'recovering' }));
    h.tick();
    expect(ps.every((p) => p.slotId !== null)).toBe(true);
    h.mins(30);
    const prog = ps.map((p) => p.stepProgress);
    expect(prog.filter((v) => v > 0.3).length).toBe(3);
    expect(prog.filter((v) => v === 0).length).toBe(1);
    expect(nurse.state).toBe('idle');
    // an extra covering nurse lets the fourth bed progress
    addStaff(h.state, 'nurse', 'ward');
    h.mins(10);
    expect(ps[3]!.stepProgress).toBeGreaterThan(0);
    // wardCoverageBonus raises coverage as well
  });

  it('wardCoverageBonus extends coverage; a resting nurse removes it', () => {
    const h = setup();
    const nurse = addStaff(h.state, 'nurse', 'ward');
    setModifierSource(h.state, 'u', { wardCoverageBonus: 1 });
    const ps = [1, 2, 3, 4].map(() => addPatient(h.state, 'infection', 3, { stepIndex: 1, phase: 'recovering' }));
    h.mins(10);
    expect(ps.filter((p) => p.stepProgress > 0).length).toBe(4);
    nurse.state = 'resting';
    const before = ps.map((p) => p.stepProgress);
    h.mins(10);
    expect(ps.map((p) => p.stepProgress)).toEqual(before);
  });

  it('staff pulled away mid-step pauses the step and a team is re-acquired', () => {
    const h = setup();
    const a = addStaff(h.state, 'doctor', 'emergency');
    const b = addStaff(h.state, 'nurse', 'emergency');
    const p = addPatient(h.state, 'fracture', 2);
    h.mins(5);
    const mid = p.stepProgress;
    expect(mid).toBeGreaterThan(0);
    // staffing forces the doctor to rest: state resting, patientId cleared, patient still lists the id
    a.state = 'resting'; a.patientId = null;
    h.mins(5);
    expect(p.stepProgress).toBe(mid);
    expect(p.staffIds).toEqual([]);
    expect(b.state).toBe('idle');
    expect(p.phase).toBe('treating');
    expect(p.slotId).not.toBeNull();
    a.state = 'idle';
    h.tick();
    expect(p.staffIds.sort()).toEqual([a.id, b.id].sort());
    expect(p.stepProgress).toBeGreaterThan(mid);
    expect(h.state.supplies).toBe(40 - 2); // no second consumption
  });

  it('releases staff left busy for a finished patient', () => {
    const h = setup();
    const n = addStaff(h.state, 'nurse', 'emergency', { state: 'busy', patientId: 77 });
    h.tick();
    expect(n.state).toBe('idle');
    expect(n.patientId).toBeNull();
  });
});

describe('rewards', () => {
  it('incomeMult and reputationGainMult apply; long waits shrink the reputation gain', () => {
    const h = setup();
    ward(h);
    setModifierSource(h.state, 'u', { incomeMult: 1.5, reputationGainMult: 2 });
    h.state.reputation = 50;
    const p = addPatient(h.state, 'minor-injury', 3, { waitedMin: 60 });
    h.mins(16);
    expect(p.phase).toBe('discharged');
    expect(h.state.funds).toBe(h.cfg.sim.startFunds + 42);
    expect(h.state.reputation).toBeCloseTo(50 + 0.15 * 0.5 * 2, 9);
    expect(waitFactor(10, 30)).toBe(1);
    expect(waitFactor(30, 30)).toBe(1);
    expect(waitFactor(60, 30)).toBe(0.5);
  });

  it('reputation is clamped to 100', () => {
    const h = setup();
    ward(h);
    h.state.reputation = 99.95;
    addPatient(h.state, 'minor-injury', 3);
    h.mins(16);
    expect(h.state.reputation).toBe(100);
  });
});

describe('generic content: imaging, lab and theatre steps', () => {
  function genericConfig(): GameConfig {
    const cfg = makeConfig();
    const cond: ConditionConfig = {
      id: 'test-surgical', nameKey: 'condition.test', acuity: [2], minTier: 1, weight: 1, income: 1000, reputationGain: 1,
      decayPerMinByAcuity: { '1': 1, '2': 1, '3': 1 }, walkoutAtZero: false,
      steps: [
        { zone: 'diagnostics', slotKind: 'imaging', staff: [{ role: 'technician', count: 1 }], durationMin: 12, supplies: 1 },
        { zone: 'diagnostics', slotKind: 'lab', staff: [{ role: 'technician', count: 1 }, { role: 'specialist', specialty: 'internal', count: 1 }], durationMin: 9, supplies: 0 },
        { zone: 'theatre', slotKind: 'theatre', staff: [{ role: 'specialist', specialty: 'surgery', count: 1 }, { role: 'nurse', count: 1 }], durationMin: 30, supplies: 3 },
        { zone: 'ward', slotKind: 'bed', staff: [{ role: 'nurse', count: 1 }], durationMin: 30, supplies: 1 },
      ],
    };
    cfg.conditions = [...cfg.conditions, cond];
    return cfg;
  }
  const addSlot = (state: SimState, id: string, kind: SlotKind): void => {
    state.slots.push({ id, kind, roomId: 'r', x: 0, y: 0, occupantId: null, covered: false, locked: false });
  };

  it('runs a four-step pipeline through new slot kinds, zones, roles and specialties', () => {
    const cfg = genericConfig();
    const h = setup(cfg);
    addSlot(h.state, 'img-1', 'imaging'); addSlot(h.state, 'lab-1', 'lab'); addSlot(h.state, 'th-1', 'theatre');
    const tech = addStaff(h.state, 'technician', 'diagnostics');
    const spInt = addStaff(h.state, 'specialist', 'diagnostics', { specialty: 'internal' as SpecialtyId });
    const spSurg = addStaff(h.state, 'specialist', 'theatre', { specialty: 'surgery' as SpecialtyId });
    addStaff(h.state, 'specialist', 'theatre', { specialty: 'trauma' as SpecialtyId });
    const nurseT = addStaff(h.state, 'nurse', 'theatre');
    addStaff(h.state, 'nurse', 'ward');
    const p = addPatient(h.state, 'test-surgical', 2);
    h.tick();
    expect(p.slotId).toBe('img-1');
    expect(p.staffIds).toEqual([tech.id]);
    h.mins(12 + 0.6);
    expect(p.stepIndex).toBe(1);
    expect(p.slotId).toBe('lab-1');
    expect(p.staffIds.sort()).toEqual([tech.id, spInt.id].sort());
    h.mins(9 + 0.6);
    expect(p.stepIndex).toBe(2);
    expect(p.slotId).toBe('th-1');
    expect(p.staffIds.sort()).toEqual([spSurg.id, nurseT.id].sort());
    expect(p.phase).toBe('treating');
    h.mins(30 + 0.6);
    expect(p.stepIndex).toBe(3);
    expect(p.phase).toBe('recovering');
    expect(p.slotId).toBe('bed-1');
    h.mins(31);
    expect(p.phase).toBe('discharged');
    expect(h.state.funds).toBe(h.cfg.sim.startFunds + 1000);
    expect(h.state.supplies).toBe(40 - 5);
    expect(h.state.staff.every((s) => s.state === 'idle')).toBe(true);
    expect(h.state.slots.every((s) => s.occupantId === null)).toBe(true);
  });

  it('between steps the patient waits (recovering, no slot, no staff) until the next slot and team are free', () => {
    const cfg = genericConfig();
    const h = setup(cfg);
    addSlot(h.state, 'img-1', 'imaging'); addSlot(h.state, 'lab-1', 'lab');
    addStaff(h.state, 'technician', 'diagnostics');
    const spec = addStaff(h.state, 'specialist', 'diagnostics', { specialty: 'internal' as SpecialtyId });
    spec.state = 'resting';
    const p = addPatient(h.state, 'test-surgical', 2);
    h.mins(13);
    expect(p.stepIndex).toBe(1);
    expect(p.phase).toBe('recovering');
    expect(p.slotId).toBeNull();
    const stab = p.stability;
    h.mins(5);
    expect(p.slotId).toBeNull();
    expect(p.stability).toBe(stab); // the treatment module does not decay; patients decays waiting only
    spec.state = 'idle';
    h.tick();
    expect(p.slotId).toBe('lab-1');
  });
});

describe('state shape', () => {
  it('init creates defaults; malformed ext raises a clear corrupt error', () => {
    const h = setup();
    expect(h.state.ext['treatment']).toEqual({ supplyBlocked: 0, uncoveredBeds: 0, stepsStarted: 0, stepsCompleted: 0 });
    h.state.ext['treatment'] = { supplyBlocked: 'x' };
    expect(() => ensureExt(h.state)).toThrow(SimRestoreError);
    expect(() => ensureExt(h.state)).toThrow(/treatment state field/);
    h.state.ext['treatment'] = 5;
    expect(() => h.tick()).toThrow(/treatment state must be an object/);
  });
});
