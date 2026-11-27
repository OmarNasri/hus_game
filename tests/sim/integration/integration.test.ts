import { describe, expect, it } from 'vitest';
import type { Command, SimEvent } from '../../../src/engine/contracts';
import { SIM_VERSION } from '../../../src/engine/contracts';
import { createSimulation, simFactory, SimRestoreError } from '../../../src/gameplay/sim';
import { buildPipeline, discoverModules, unhandledCommands } from '../../../src/gameplay/sim/core';
import type { SimModule } from '../../../src/gameplay/sim/core';
import { makeConfig, newSim, run } from './helpers';

const TPD = 4800;

describe('pipeline with all real modules', () => {
  it('registers modules in the documented order, market last at 90', () => {
    const p = buildPipeline(discoverModules());
    expect(p.modules.map((m) => `${m.order}:${m.id}`)).toEqual(['30:arrivals', '40:patients', '50:treatment', '60:staffing', '70:economy', '80:strain', '90:market']);
    expect(unhandledCommands(p).sort()).toEqual([
      'continueEndless', 'purchaseUpgrade', 'hireStaff', 'trainStaff', 'startResearch', 'respondContract', 'setAutomation',
      'takeLoan', 'repayLoan', 'requestEmergencyFunding', 'startNextDay',
    ].sort());
  });
  it('runs modules in order on a real tick', () => {
    const log: string[] = [];
    const wrap = (m: SimModule): SimModule => ({ ...m, run(ctx) { log.push(m.id); m.run(ctx); } });
    const sim = createSimulation(makeConfig(), 1, undefined, discoverModules().map(wrap));
    sim.step();
    expect(log).toEqual(['arrivals', 'patients', 'treatment', 'staffing', 'economy', 'strain', 'market']);
  });
});

describe('day end auto-pause', () => {
  it('pauses with speed 0 and awaitingNextDay; until startNextDay', () => {
    const sim = newSim(7);
    const ended: SimEvent[] = [];
    sim.events.on((e) => { if (e.type === 'dayEnded') ended.push(e); });
    for (let i = 0; i < TPD; i++) sim.step();
    let s = sim.getSnapshot();
    expect(ended).toHaveLength(1);
    expect(s.awaitingNextDay).toBe(true);
    expect(s.speed).toBe(0);
    expect(s.time.day).toBe(2);
    expect(s.time.minuteOfDay).toBe(0);
    expect(sim.dispatch({ type: 'startNextDay' }).ok).toBe(true);
    sim.step();
    s = sim.getSnapshot();
    expect(s.awaitingNextDay).toBe(false);
    expect(s.speed).toBe(1);
    expect(s.time.day).toBe(2);
  });
  it('startNextDay and continueEndless are invalidState outside their state', () => {
    const sim = newSim(7);
    expect(sim.dispatch({ type: 'startNextDay' })).toEqual({ ok: false, reason: 'invalidState' });
    expect(sim.dispatch({ type: 'continueEndless' })).toEqual({ ok: false, reason: 'invalidState' });
  });
  it('continueEndless resumes a won sim (status won -> running, hasWon)', () => {
    const sim = newSim(7) as ReturnType<typeof createSimulation>;
    sim.internalState.status = 'won';
    sim.step();
    expect(sim.getSnapshot().status).toBe('won');
    expect(sim.dispatch({ type: 'continueEndless' }).ok).toBe(true);
    sim.step();
    const s = sim.getSnapshot();
    expect(s.status).toBe('running');
    expect(s.market.hasWon).toBe(true);
  });
});

describe('commands end-to-end via dispatch', () => {
  it('every M1 command validates and takes effect', () => {
    const sim = newSim(3);
    for (let i = 0; i < 1500; i++) sim.step(); // let arrivals build up
    let s = sim.getSnapshot();
    expect(s.patients.length).toBeGreaterThan(0);
    expect(s.staff.length).toBeGreaterThan(0);

    expect(sim.dispatch({ type: 'setSpeed', speed: 4 }).ok).toBe(true);
    expect(sim.dispatch({ type: 'setPolicy', policy: 'acuity' }).ok).toBe(true);
    const fundsBefore = s.funds;
    const suppliesEta = s.supplyOrderEta;
    expect(sim.dispatch({ type: 'orderSupplies', batches: 1 }).ok).toBe(true);
    expect(sim.dispatch({ type: 'callInStaff', role: 'nurse' }).ok).toBe(true);
    const idle = s.staff.find((x) => x.state === 'idle')!;
    const newPost = idle.post === 'ward' ? 'emergency' : 'ward';
    expect(sim.dispatch({ type: 'setPost', staffId: idle.id, post: newPost }).ok).toBe(true);
    const idle2 = s.staff.find((x) => x.state === 'idle' && x.id !== idle.id)!;
    (sim as ReturnType<typeof createSimulation>).internalState.staff.find((x) => x.id === idle2.id)!.fatigue = 60; // rest ends once fatigue is recovered
    expect(sim.dispatch({ type: 'restStaff', staffId: idle2.id }).ok).toBe(true);
    const w = s.patients.find((p) => p.phase === 'waiting');
    if (w) expect(sim.dispatch({ type: 'admit', patientId: w.id }).ok).toBe(true);
    sim.step();
    s = sim.getSnapshot();
    expect(s.speed).toBe(4);
    expect(s.policy).toBe('acuity');
    expect(s.funds).toBeLessThan(fundsBefore);
    expect(s.supplyOrderEta).not.toBe(suppliesEta);
    expect(s.staff.find((x) => x.id === idle.id)!.state).toBe('moving');
    expect(s.staff.find((x) => x.id === idle2.id)!.state).toBe('resting');

    expect(sim.dispatch({ type: 'admit', patientId: 99999 }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setPost', staffId: 99999, post: 'ward' })).toEqual({ ok: false, reason: 'unknownEntity' });
    expect(sim.dispatch({ type: 'orderSupplies', batches: 1e9 }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setSpeed', speed: 3 as never }).ok).toBe(false);
  });
  it('M2 commands return invalidState', () => {
    const sim = newSim(3);
    const m2: Command[] = [
      { type: 'purchaseUpgrade', upgradeId: 'x' }, { type: 'hireStaff', candidateId: 1 }, { type: 'trainStaff', staffId: 1, programId: 'x' },
      { type: 'startResearch', projectId: 'x' }, { type: 'respondContract', contractId: 'x', accept: true }, { type: 'setAutomation', ruleId: 'x', enabled: true } as Command,
      { type: 'takeLoan', amount: 1 }, { type: 'repayLoan', amount: 1 }, { type: 'requestEmergencyFunding' },
    ];
    for (const c of m2) expect(sim.dispatch(c), c.type).toEqual({ ok: false, reason: 'invalidState' });
  });
});

describe('determinism', () => {
  it('3 days of seed + command log give identical serialised state, and a different seed differs', () => {
    const a = newSim(11); const b = newSim(11); const c = newSim(12);
    const ea: string[] = []; const eb: string[] = [];
    a.events.on((e) => { if (e.type === 'patientArrived') ea.push(`${e.patientId}`); }); b.events.on((e) => { if (e.type === 'patientArrived') eb.push(`${e.patientId}`); });
    run(a, TPD * 3 + 10); run(b, TPD * 3 + 10); run(c, TPD * 3 + 10);
    expect(a.serialize()).toBe(b.serialize());
    expect(ea).toEqual(eb);
    expect(ea.length).toBeGreaterThan(5);
    expect(a.serialize()).not.toBe(c.serialize());
    expect(a.getSnapshot().time.day).toBeGreaterThanOrEqual(3);
  });
});

describe('serialize / restore', () => {
  it.each([1234, TPD - 7, TPD * 2 + 3])('restoring at tick %i then continuing equals an uninterrupted run', (cut) => {
    const total = TPD * 3 + 50;
    const full = newSim(5);
    run(full, total);
    const part = newSim(5);
    run(part, cut);
    const restored = simFactory.restore(makeConfig(), part.serialize());
    expect(restored.serialize()).toBe(part.serialize());
    run(restored, total - cut);
    expect(restored.serialize()).toBe(full.serialize());
  });
  it('restores while paused at a day end', () => {
    const a = newSim(5);
    for (let i = 0; i < TPD; i++) a.step();
    const b = simFactory.restore(makeConfig(), a.serialize());
    expect(b.getSnapshot().awaitingNextDay).toBe(true);
    a.dispatch({ type: 'startNextDay' }); b.dispatch({ type: 'startNextDay' });
    run(a, 300); run(b, 300);
    expect(b.serialize()).toBe(a.serialize());
  });
  it('validateExt runs at restore and failures become corrupt', () => {
    const mod: SimModule = {
      id: 'probe', order: 33, init(s) { s.ext.probe = { n: 1 }; }, run() {},
      validateExt(ext) { if ((ext as { n?: unknown }).n !== 1) throw new Error('n must be 1'); },
    };
    const cfg = makeConfig();
    const sim = createSimulation(cfg, 1, undefined, [mod]);
    const json = sim.serialize();
    expect(() => simFactory.restore(cfg, json)).toThrow(SimRestoreError); // default modules do not know 'probe'
    const { restoreSimulation } = require_restore();
    expect(restoreSimulation(cfg, json, [mod]).serialize()).toBe(json);
    const bad = JSON.parse(json); bad.state.ext.probe = { n: 2 };
    expect(() => restoreSimulation(cfg, JSON.stringify(bad), [mod])).toThrow(/state\.ext\.probe: n must be 1/);
  });
});

function require_restore() { return { restoreSimulation: restoreSim }; }
import { restoreSimulation as restoreSim } from '../../../src/gameplay/sim';

describe('bounded state', () => {
  it('after 30 days the serialised state is under 100 KB and patients are bounded', () => {
    const cfg = makeConfig();
    cfg.sim.startFunds = 1e9; // keep the hospital alive for the whole run
    const sim = createSimulation(cfg, 21);
    sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
    let maxPatients = 0;
    const days = 30;
    for (let i = 0; i < days * TPD; i++) {
      scriptedAutoDay(sim);
      sim.step();
      if (i % 50 === 0) maxPatients = Math.max(maxPatients, sim.getSnapshot().patients.length);
    }
    const json = sim.serialize();
    const st = JSON.parse(json).state;
    // eslint-disable-next-line no-console
    console.log(`30-day state: ${json.length} bytes, patients ${st.patients.length}, max patients seen ${maxPatients}, status ${st.status}, day ${st.day}`);
    expect(st.day).toBeGreaterThanOrEqual(days);
    expect(json.length).toBeLessThan(100_000);
    expect(st.patients.length).toBeLessThan(120);
    expect(maxPatients).toBeLessThan(150);
    expect(st.market.history.length).toBeLessThanOrEqual(cfg.sim.historyDays);
  }, 30_000); // 144k ticks take ~3-7 s under parallel workers; the 5 s default timeout flaked
});

function scriptedAutoDay(sim: ReturnType<typeof createSimulation>): void {
  const s = sim.getSnapshot();
  if (s.awaitingNextDay) sim.dispatch({ type: 'startNextDay' });
  else if (s.tick % 1500 === 0 && s.supplies < 80) sim.dispatch({ type: 'orderSupplies', batches: 3 }); // 3 batches: with strain recovery 0.1 (T-018) an under-supplied ward collapses
}

/**
 * Key paths of a JSON value. Arrays merge the keys of ALL their elements under `[]` (so optional fields and
 * null-vs-value differences do not depend on which record happens to be first). Leaves record only the path:
 * the test pins the key tree, not values or null-ness.
 */
function keyTree(v: unknown, prefix = '', out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) {
    const before = out.size;
    for (const e of v) keyTree(e, `${prefix}[]`, out);
    if (out.size === before && v.length === 0) out.add(`${prefix}[]`);
    return out;
  }
  if (typeof v === 'object' && v !== null) {
    for (const k of Object.keys(v)) keyTree((v as Record<string, unknown>)[k], `${prefix}.${k}`, out);
    return out;
  }
  out.add(prefix);
  return out;
}

/** FNV-1a over the sorted key tree. */
function hashTree(tree: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const ch of tree.join('\n')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * Committed shape hash per SIM_VERSION. `vitest -u` cannot silently accept a shape change: changing the state shape
 * means bumping SIM_VERSION (plus a migration) and ADDING a new entry here. Never edit an existing entry.
 */
const SHAPE_HASH_BY_VERSION: Record<number, string> = {
  1: 'c230672a', // T-028: market module adds state.ext.market, rng.market and populated rivals (version 1 is unreleased, no migration needed)
};

describe('state shape', () => {
  it('the serialised key tree matches the committed shape for this SIM_VERSION (bump SIM_VERSION + migration when it changes)', () => {
    const sim = newSim(9);
    run(sim, 1200);
    for (let i = 0; i < TPD && sim.getSnapshot().patients.length === 0; i++) run(sim, 1); // deterministic: same tick every run
    const data = JSON.parse(sim.serialize());
    // the patient record must be covered
    expect(data.state.patients.length).toBeGreaterThan(0);
    const tree = [...keyTree({ simVersion: data.simVersion, seed: data.seed, rng: data.rng, state: topLevel(data.state) })].sort();
    expect(tree).toContain('.state.patients[].finishedTick');
    expect(tree).toContain('.rng.core');
    expect({ version: SIM_VERSION, tree }).toMatchSnapshot();
    expect(hashTree(tree), `state shape changed: bump SIM_VERSION and add SHAPE_HASH_BY_VERSION[${SIM_VERSION + 1}]`).toBe(SHAPE_HASH_BY_VERSION[SIM_VERSION]);
  });
});

/** State with entity record shapes; ext internals are module-owned (only the module ids are pinned), the queue is empty. */
function topLevel(st: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(st)) {
    if (k === 'ext') out[k] = Object.fromEntries(Object.keys(st[k] as object).map((id) => [id, 0]));
    else if (k === 'queue') out[k] = [];
    else out[k] = st[k];
  }
  return out;
}
