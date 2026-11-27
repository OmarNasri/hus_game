import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadGameConfig } from '../../../src/engine/config';

const dir = resolve(__dirname, '../../../config');

function readReal(): Record<string, any> {
  const out: Record<string, any> = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) out[f] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const content = join(dir, 'content');
  if (existsSync(content)) {
    for (const t of readdirSync(content)) {
      for (const f of readdirSync(join(content, t))) out[`content/${t}/${f}`] = JSON.parse(readFileSync(join(content, t, f), 'utf8'));
    }
  }
  return out;
}

function errorOf(files: Record<string, any>): ConfigError {
  try { loadGameConfig(files); } catch (e) { expect(e).toBeInstanceOf(ConfigError); return e as ConfigError; }
  throw new Error('expected loadGameConfig to throw');
}

describe('layout depthKey guard (x + y <= 128)', () => {
  it('the real config passes', () => { expect(() => loadGameConfig(readReal())).not.toThrow(); });
  it('rejects a slot beyond the limit, naming file and key', () => {
    const f = readReal();
    f['layout.json'].slots[0].x = 100; f['layout.json'].slots[0].y = 29;
    const e = errorOf(f);
    expect(e.file).toBe('layout.json');
    expect(e.keyPath).toBe('slots.0');
    expect(e.message).toContain('128');
  });
  it('rejects a room far corner beyond the limit', () => {
    const f = readReal();
    const r = f['layout.json'].rooms[0];
    r.x = 0; r.y = 0; r.w = 100; r.h = 29;
    const e = errorOf(f);
    expect(e.file).toBe('layout.json');
    expect(e.keyPath).toContain('rooms.0');
  });
  it('rejects a waypoint beyond the limit', () => {
    const f = readReal();
    f['layout.json'].waypoints[0].x = 120; f['layout.json'].waypoints[0].y = 20;
    const e = errorOf(f);
    expect(e.keyPath).toBe('waypoints.0');
  });
  it('accepts exactly 128', () => {
    const f = readReal();
    f['layout.json'].waypoints[0].x = 100; f['layout.json'].waypoints[0].y = 28;
    expect(() => loadGameConfig(f)).not.toThrow();
  });
});

describe('render waypoint resolution guard', () => {
  it('rejects an unknown post waypoint', () => {
    const f = readReal();
    f['render.json'].postWaypoints.ward = 'wp.nope';
    const e = errorOf(f);
    expect(e.file).toBe('render.json');
    expect(e.keyPath).toBe('postWaypoints.ward');
    expect(e.message).toContain('wp.nope');
  });
  it('rejects an unknown rest waypoint', () => {
    const f = readReal();
    f['render.json'].restWaypoint = 'wp.nope';
    expect(errorOf(f).keyPath).toBe('restWaypoint');
  });
  it('rejects an unknown corridor waypoint', () => {
    const f = readReal();
    f['render.json'].corridorWaypoints.push('wp.nope');
    const e = errorOf(f);
    expect(e.file).toBe('render.json');
    expect(e.keyPath).toBe(`corridorWaypoints.${f['render.json'].corridorWaypoints.length - 1}`);
  });
});

describe('tierRateMult removal', () => {
  it('arrivals.json no longer has the key and the schema rejects it', () => {
    const f = readReal();
    expect('tierRateMult' in f['arrivals.json']).toBe(false);
    f['arrivals.json'].tierRateMult = [1, 1, 1, 1, 1, 1];
    expect(errorOf(f).file).toBe('arrivals.json');
  });
});
