import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAVE_VERSION } from '../../../src/engine/contracts';
import type { ISimulation, SimFactory } from '../../../src/engine/contracts';
import {
  ALL_SLOTS, LocalSaveStore, MemoryStorage, makeEnvelope, nextAutosaveSlot, readAndMigrate, restoreFromEnvelope,
} from '../../../src/engine/save';
import { createSimulation, restoreSimulation as restoreSim, simFactory } from '../../../src/gameplay/sim/core';
import { makeBusyModule, makeConfig } from '../../sim/core/fixtures';

function stubSim(name = 'St. Test', day = 3, hasWon = false, payload = '{"simVersion":1,"x":1}'): ISimulation {
  const snap = {
    hospitalName: name, tier: 2, time: { day },
    market: { playerRank: 2, hasWon, league: [{ isPlayer: false, score: 10 }, { isPlayer: true, score: 55.5 }] },
  };
  return { getSnapshot: () => snap, serialize: () => payload } as unknown as ISimulation;
}
const meta = (iso = '2026-01-01T00:00:00.000Z', playTimeMin = 12.5) => ({ contentHash: 'abcdef0123456789', createdAtIso: iso, playTimeMin });
const fixture = (n: number) => readFileSync(new URL(`./fixtures/v${n}.json`, import.meta.url), 'utf8');

function keyTree(v: unknown, prefix = ''): string[] {
  if (typeof v !== 'object' || v === null) return [prefix];
  return Object.keys(v).sort().flatMap((k) => keyTree((v as Record<string, unknown>)[k], prefix ? `${prefix}.${k}` : k));
}

describe('envelope', () => {
  it('makeEnvelope fills fields from sim and meta', () => {
    const e = makeEnvelope(stubSim('Alpha', 7, true), meta());
    expect(e.saveVersion).toBe(SAVE_VERSION);
    expect(e.simVersion).toBe(1);
    expect(e.contentHash).toBe('abcdef0123456789');
    expect(e.playTimeMin).toBe(12.5);
    expect(e.label).toEqual({ hospitalName: 'Alpha', day: 7, tier: 2, playerRank: 2, score: 55.5, hasWon: true });
  });

  it('has no settings keys', () => {
    const keys = keyTree(makeEnvelope(stubSim(), meta())).join(' ').toLowerCase();
    for (const bad of ['language', 'locale', 'volume', 'settings', 'audio']) expect(keys).not.toContain(bad);
  });

  it('fixture v1 loads', () => {
    const r = readAndMigrate(fixture(1));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.envelope.label.hospitalName).toBe('Fixture Hospital');
  });

  it('envelope shape matches the committed fixture for the current SAVE_VERSION', () => {
    const cur = keyTree(JSON.parse(JSON.stringify(makeEnvelope(stubSim(), meta()))));
    expect(cur).toEqual(keyTree(JSON.parse(fixture(SAVE_VERSION))));
  });

  it('rejects corrupt, truncated, wrongly typed and too-new input without throwing', () => {
    const good = JSON.stringify(makeEnvelope(stubSim(), meta()));
    for (const t of ['', 'nope', good.slice(0, good.length >> 1), '[]', 'null', '{}', '{"saveVersion":"1"}']) {
      expect(readAndMigrate(t)).toEqual({ ok: false, reason: 'corrupt' });
    }
    const missing = JSON.parse(good); delete missing.label;
    expect(readAndMigrate(JSON.stringify(missing))).toEqual({ ok: false, reason: 'corrupt' });
    const newer = { ...JSON.parse(good), saveVersion: SAVE_VERSION + 1 };
    expect(readAndMigrate(JSON.stringify(newer))).toEqual({ ok: false, reason: 'tooNew' });
  });

  it('runs the migration chain and reports failures', () => {
    const v1 = JSON.parse(fixture(1));
    const { label, ...rest } = v1;
    const old = { ...rest, saveVersion: 1, hospital: label.hospitalName, ...{ legacy: true } };
    const migs = {
      1: (e: Record<string, unknown>) => ({ ...e, label: { ...label, hospitalName: e.hospital } }),
      2: (e: Record<string, unknown>) => ({ ...e, playTimeMin: (e.playTimeMin as number) + 1 }),
    };
    const r = readAndMigrate(JSON.stringify(old), migs, 3);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.envelope.saveVersion).toBe(3); expect(r.envelope.playTimeMin).toBe(v1.playTimeMin + 1); }
    expect(readAndMigrate(JSON.stringify(old), { 1: migs[1] }, 3)).toEqual({ ok: false, reason: 'migrationFailed' });
    expect(readAndMigrate(JSON.stringify(old), { 1: () => { throw new Error('x'); }, 2: migs[2] }, 3))
      .toEqual({ ok: false, reason: 'migrationFailed' });
  });
});

describe('LocalSaveStore', () => {
  it('round-trips through storage and lists summaries', () => {
    const mem = new MemoryStorage();
    const store = new LocalSaveStore(mem);
    expect(store.list()).toEqual([]);
    expect(store.newest()).toBeNull();
    expect(store.write('manual-2', makeEnvelope(stubSim('Zed', 9, true), meta('2026-02-01T00:00:00Z', 33)))).toEqual({ ok: true });
    const again = new LocalSaveStore(mem); // new instance: persisted
    const s = again.list()[0]!;
    expect(s).toMatchObject({ slot: 'manual-2', hospitalName: 'Zed', day: 9, hasWon: true, playTimeMin: 33, compatible: true });
    expect(s.sizeKb).toBeGreaterThan(0);
    const r = again.read('manual-2');
    expect(r.ok && r.envelope.label.hospitalName).toBe('Zed');
    expect(again.read('manual-3')).toEqual({ ok: false, reason: 'missing' });
    again.delete('manual-2');
    expect(again.list()).toEqual([]);
    expect(again.read('manual-2')).toEqual({ ok: false, reason: 'missing' });
  });

  it('supports all 11 slots and newest()', () => {
    const store = new LocalSaveStore(new MemoryStorage());
    ALL_SLOTS.forEach((s, i) => store.write(s, makeEnvelope(stubSim(`H${i}`), meta(`2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`))));
    expect(store.list()).toHaveLength(11);
    expect(store.newest()?.slot).toBe('milestone-2');
    store.write('manual-1', makeEnvelope(stubSim('late'), meta('2027-01-01T00:00:00Z')));
    expect(store.newest()?.slot).toBe('manual-1');
  });

  it('newest() breaks equal timestamps by write order', () => {
    const store = new LocalSaveStore(new MemoryStorage());
    store.write('manual-3', makeEnvelope(stubSim(), meta()));
    store.write('manual-1', makeEnvelope(stubSim(), meta()));
    expect(store.newest()?.slot).toBe('manual-1');
  });

  it('quota failure returns a result, keeps old data and index', () => {
    const mem = new MemoryStorage();
    const store = new LocalSaveStore(mem);
    const small = makeEnvelope(stubSim('old'), meta());
    store.write('manual-1', small);
    const used = mem.keys().reduce((n, k) => n + (mem.getItem(k) ?? '').length, 0);
    mem.setQuota(used + 10);
    const big = makeEnvelope(stubSim('new', 1, false, 'x'.repeat(5000)), meta());
    expect(store.write('manual-1', big)).toEqual({ ok: false, reason: 'quota' });
    const r = store.read('manual-1');
    expect(r.ok && r.envelope.label.hospitalName).toBe('old');
    expect(store.list()).toHaveLength(1);
  });

  it('index write failure rolls the data back', () => {
    const mem = new MemoryStorage();
    const store = new LocalSaveStore(mem);
    const env = makeEnvelope(stubSim(), meta());
    const realSet = mem.setItem.bind(mem);
    mem.setItem = (k, v) => { if (k.endsWith('index')) { const e = new Error('q'); e.name = 'QuotaExceededError'; throw e; } realSet(k, v); };
    expect(store.write('manual-1', env)).toEqual({ ok: false, reason: 'quota' });
    expect(store.read('manual-1')).toEqual({ ok: false, reason: 'missing' });
  });

  it('unavailable storage never throws', () => {
    const mem = new MemoryStorage();
    mem.unavailable = true;
    const store = new LocalSaveStore(mem);
    expect(store.write('auto-0', makeEnvelope(stubSim(), meta()))).toEqual({ ok: false, reason: 'unavailable' });
    expect(store.list()).toEqual([]);
    expect(store.read('auto-0')).toEqual({ ok: false, reason: 'missing' });
    expect(store.newest()).toBeNull();
    store.delete('auto-0');
    const none = new LocalSaveStore(null);
    expect(none.write('auto-0', makeEnvelope(stubSim(), meta()))).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('corrupt slot data reads as corrupt; corrupt index is rebuilt', () => {
    const mem = new MemoryStorage();
    const store = new LocalSaveStore(mem);
    store.write('manual-1', makeEnvelope(stubSim('A'), meta()));
    mem.setItem('hus.save.index', '{{{');
    expect(store.list().map((s) => s.slot)).toEqual(['manual-1']);
    mem.setItem('hus.save.manual-1', '{"saveVersion":1,"pay');
    expect(store.read('manual-1')).toEqual({ ok: false, reason: 'corrupt' });
  });

  it('marks too-new saves incompatible-free (read says tooNew) and export/import round-trips', () => {
    const store = new LocalSaveStore(new MemoryStorage());
    store.write('manual-1', makeEnvelope(stubSim('E'), meta()));
    const json = store.exportJson('manual-1');
    expect(json).not.toBeNull();
    expect(store.importJson(json as string, 'manual-2')).toEqual({ ok: true });
    expect(store.importJson('garbage', 'manual-3')).toEqual({ ok: false, reason: 'corrupt' });
    const newer = JSON.stringify({ ...JSON.parse(json as string), saveVersion: SAVE_VERSION + 1 });
    expect(store.importJson(newer, 'manual-3')).toEqual({ ok: false, reason: 'tooNew' });
    expect(store.exportJson('manual-5')).toBeNull();
  });

  it('flags saves without a migration chain as incompatible', () => {
    const mem = new MemoryStorage();
    new LocalSaveStore(mem).write('manual-1', makeEnvelope(stubSim(), meta()));
    const future = new LocalSaveStore(mem, { saveVersion: 3, migrations: {} });
    expect(future.list()[0]?.compatible).toBe(false);
    expect(future.read('manual-1')).toEqual({ ok: false, reason: 'migrationFailed' });
  });
});

describe('nextAutosaveSlot', () => {
  it('fills empty slots then rotates through the oldest', () => {
    const store = new LocalSaveStore(new MemoryStorage());
    const seen: string[] = [];
    for (let i = 0; i < 7; i++) {
      const slot = nextAutosaveSlot(store);
      seen.push(slot);
      store.write(slot, makeEnvelope(stubSim(), meta(`2026-01-01T00:00:0${i}Z`)));
    }
    expect(seen).toEqual(['auto-0', 'auto-1', 'auto-2', 'auto-0', 'auto-1', 'auto-2', 'auto-0']);
  });
});

describe('restoreFromEnvelope', () => {
  const cfg = makeConfig();
  const mods = () => [makeBusyModule('alpha', 30, true), makeBusyModule('beta', 50)];

  it('round trip through the store continues identically to an uninterrupted run', () => {
    const factory: SimFactory = {
      create: (c, seed, o) => createSimulation(c, seed, o, mods()),
      restore: (c, json) => simFactory.restore(c, json),
    };
    // the default factory discovers real modules; test modules need the module list, so build restore explicitly
    const restoreSimulation = restoreSim;
    factory.restore = (c, json) => restoreSimulation(c, json, mods());

    const ref = factory.create(cfg, 77, { hospitalName: 'Round Trip' });
    const a = factory.create(cfg, 77, { hospitalName: 'Round Trip' });
    for (let t = 0; t < 3000; t++) { ref.step(); }
    for (let t = 0; t < 1500; t++) { a.step(); }

    const store = new LocalSaveStore(new MemoryStorage());
    store.write('auto-0', makeEnvelope(a, meta()));
    const read = store.read('auto-0');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.envelope.label.hospitalName).toBe('Round Trip');
    const res = restoreFromEnvelope(factory, cfg, read.envelope, 'abcdef0123456789');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contentHashMismatch).toBe(false);
    for (let t = 1500; t < 3000; t++) res.sim.step();
    expect(res.sim.serialize()).toBe(ref.serialize());
  });

  it('warns on content hash mismatch but loads', () => {
    const factory: SimFactory = { create: () => stubSim(), restore: () => stubSim() };
    const r = restoreFromEnvelope(factory, cfg, makeEnvelope(stubSim(), meta()), '0000000000000000');
    expect(r.ok && r.contentHashMismatch).toBe(true);
    expect(r.ok && r.warnings).toHaveLength(1);
  });

  it('maps SimRestoreError-like and unknown throws to typed failures', () => {
    const throwing = (e: unknown): SimFactory => ({ create: () => stubSim(), restore: () => { throw e; } });
    const env = makeEnvelope(stubSim(), meta());
    const coded = Object.assign(new Error('bad id'), { name: 'SimRestoreError', code: 'unknownId' });
    expect(restoreFromEnvelope(throwing(coded), cfg, env, 'h')).toMatchObject({ ok: false, reason: 'unknownId', message: 'bad id' });
    expect(restoreFromEnvelope(throwing(new Error('boom')), cfg, env, 'h')).toMatchObject({ ok: false, reason: 'unknown' });
    expect(restoreFromEnvelope(throwing('str'), cfg, env, 'h')).toMatchObject({ ok: false, reason: 'unknown' });
  });
});
