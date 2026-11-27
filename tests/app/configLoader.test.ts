import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, canonicalJson, contentHashOf, loadGameConfig, type RawConfigFiles } from '../../src/engine/config';

const dir = resolve(__dirname, '../../config');

function readReal(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) out[f] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const content = join(dir, 'content');
  if (existsSync(content)) {
    for (const t of readdirSync(content)) {
      for (const f of readdirSync(join(content, t))) out[`content/${t}/${f}`] = JSON.parse(readFileSync(join(content, t, f), 'utf8'));
    }
  }
  return out;
}
const real = (): Record<string, any> => structuredClone(readReal());

function expectError(files: RawConfigFiles, file: string, keyPart: string, msgPart?: string): void {
  let err: unknown;
  try { loadGameConfig(files); } catch (e) { err = e; }
  expect(err).toBeInstanceOf(ConfigError);
  const e = err as ConfigError;
  expect(e.file).toBe(file);
  expect(e.keyPath).toContain(keyPart);
  expect(e.message).toContain(`config/${file}`);
  if (msgPart) expect(e.message).toContain(msgPart);
}

const upgrade = (id: string, extra: Record<string, unknown> = {}) => ({
  id, nameKey: `upgrade.${id}`, descKey: `upgrade.${id}.desc`, tier: 2, cost: 100, minReputation: 0, requires: [],
  unlocks: {}, effects: {}, improves: ['quality'], ...extra,
});

describe('loadGameConfig (real config)', () => {
  it('loads the repo config with defaults for M2 parts', () => {
    const r = loadGameConfig(readReal());
    expect(r.config.conditions.length).toBe(4);
    expect(r.config.rivals.length).toBe(2);
    expect(r.config.progression.tiers).toHaveLength(1);
    expect(r.config.upgrades).toEqual([]);
    expect(r.config.botOrder).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('hash is deterministic, key-order independent and changes with content', () => {
    const a = loadGameConfig(readReal()).contentHash;
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(loadGameConfig(readReal()).contentHash).toBe(a);
    const f = real();
    f['sim.json'].startFunds += 1;
    expect(loadGameConfig(f).contentHash).not.toBe(a);
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
    expect(contentHashOf({ x: 1 })).not.toBe(contentHashOf({ x: 2 }));
  });

  it('accepts vite style absolute keys', () => {
    const f: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(real())) f[`/config/${k}`] = v;
    expect(loadGameConfig(f).contentHash).toBe(loadGameConfig(readReal()).contentHash);
  });
});

describe('loadGameConfig errors', () => {
  it('names the file when a required file is missing', () => {
    const f = real();
    delete f['market.json'];
    expectError(f, 'market.json', '', 'missing');
  });
  it('names file and key for a bad value and for an unknown key', () => {
    let f = real();
    f['sim.json'].tickSec = 'fast';
    expectError(f, 'sim.json', 'tickSec');
    f = real();
    f['sim.json'].tickSecc = 1;
    expectError(f, 'sim.json', '');
  });
  it('market weights must sum to 100', () => {
    const f = real();
    f['market.json'].weights.finance = 1;
    expectError(f, 'market.json', 'weights', 'sum to 100');
  });
  it('per-tier arrays need 6 entries', () => {
    const f = real();
    f['market.json'].finance.fundsTargetByTier = [1, 2, 3];
    expectError(f, 'market.json', 'finance.fundsTargetByTier', '6');
  });
  it('rival ids unique, colours hex, stages sorted, first fromDay 1', () => {
    let f = real();
    f['rivals.json'][1].id = f['rivals.json'][0].id;
    expectError(f, 'rivals.json', '1.id', 'duplicate');
    f = real();
    f['rivals.json'][0].color = 'blue';
    expectError(f, 'rivals.json', '0.color');
    f = real();
    f['rivals.json'][0].stages[0].fromDay = 2;
    expectError(f, 'rivals.json', 'fromDay', 'day 1');
    f = real();
    f['rivals.json'][0].stages.push({ ...f['rivals.json'][0].stages[0], fromDay: 1 });
    expectError(f, 'rivals.json', '0.stages.1.fromDay', 'sorted');
  });
  it('slot roomId must resolve', () => {
    const f = real();
    f['layout.json'].slots[0].roomId = 'nowhere';
    expectError(f, 'layout.json', 'slots.0.roomId', 'nowhere');
  });
});

describe('content packs', () => {
  it('merges packs, ids unique across packs', () => {
    const f = real();
    f['content/tier2/upgrades.json'] = [upgrade('x-ray')];
    f['content/tier3/upgrades.json'] = [upgrade('mri', { requires: ['x-ray'] })];
    f['content/tier2/botOrder.json'] = ['x-ray', 'mri'];
    const r = loadGameConfig(f);
    expect(r.config.upgrades.map((u) => u.id)).toEqual(['x-ray', 'mri']);
    expect(r.config.botOrder).toEqual(['x-ray', 'mri']);
    expect(r.packTiers).toEqual([2, 3]);
    f['content/tier3/upgrades.json'] = [upgrade('x-ray')];
    expectError(f, 'content/tier3/upgrades.json', '0.id', 'duplicate');
  });
  it('merges condition and layout packs', () => {
    const f = real();
    const c = structuredClone(f['conditions.json'][0]);
    c.id = 'new-one';
    f['content/tier2/conditions.json'] = [c];
    f['content/tier2/layout.json'] = { rooms: [{ id: 'lab', x: 0, y: 14, w: 5, h: 5, labelKey: 'room.lab', unlockTier: 2 }], slots: [{ id: 'lab-1', kind: 'lab', roomId: 'lab', x: 1, y: 15, unlockTier: 2 }] };
    const r = loadGameConfig(f);
    expect(r.config.conditions.map((x) => x.id)).toContain('new-one');
    expect(r.config.layout.slots.map((x) => x.id)).toContain('lab-1');
    f['content/tier2/conditions.json'] = [{ ...c, id: f['conditions.json'][0].id }];
    expectError(f, 'content/tier2/conditions.json', '0.id', 'duplicate');
  });
  it('resolves cross references', () => {
    const base = (): Record<string, any> => real();
    let f = base();
    f['content/tier2/upgrades.json'] = [upgrade('a', { requires: ['ghost'] })];
    expectError(f, 'upgrades.json', '0.requires.0', 'ghost');
    f = base();
    f['content/tier2/upgrades.json'] = [upgrade('a', { unlocks: { conditionIds: ['ghost'] } })];
    expectError(f, 'upgrades.json', 'conditionIds', 'ghost');
    f = base();
    f['content/tier2/upgrades.json'] = [upgrade('a', { unlocks: { specialtyIds: ['cardiac'] } })];
    expectError(f, 'upgrades.json', 'specialtyIds', 'cardiac');
    f = base();
    f['content/tier2/botOrder.json'] = ['ghost'];
    expectError(f, 'content/**/botOrder.json', '0', 'ghost');
    f = base();
    f['content/tier2/upgrades.json'] = [upgrade('a', { effects: { notAModifier: 2 } })];
    expectError(f, 'upgrades.json', 'effects', 'notAModifier');
  });
  it('warns about unknown files instead of failing', () => {
    const f = real();
    f['content/tier2/mystery.json'] = {};
    f['extra.json'] = {};
    expect(loadGameConfig(f).warnings).toHaveLength(2);
  });
});
