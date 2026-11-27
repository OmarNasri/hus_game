import { describe, expect, it } from 'vitest';
import { Rng } from '../../../src/engine/core';

describe('Rng', () => {
  it('matches a fixed-seed sequence (mulberry32, seed 1)', () => {
    const r = new Rng(1);
    const got = [r.next(), r.next(), r.next()];
    expect(got[0]).toBeCloseTo(0.6270739405881613, 12);
    expect(got[1]).toBeCloseTo(0.002735721180215478, 12);
    expect(got[2]).toBeCloseTo(0.5274470399599522, 12);
  });
  it('is deterministic per seed and differs across seeds', () => {
    const a = new Rng(42), b = new Rng(42), c = new Rng(43);
    const sa = Array.from({ length: 20 }, () => a.next());
    expect(Array.from({ length: 20 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 20 }, () => c.next())).not.toEqual(sa);
    for (const v of sa) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
  it('int stays in range, covers it, and rejects empty ranges', () => {
    const r = new Rng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) { const v = r.int(-2, 3); expect(Number.isInteger(v)).toBe(true); seen.add(v); }
    expect([...seen].sort((x, y) => x - y)).toEqual([-2, -1, 0, 1, 2]);
    expect(() => r.int(3, 3)).toThrow();
  });
  it('pick returns members and rejects empty', () => {
    const r = new Rng(3);
    for (let i = 0; i < 50; i++) expect(['a', 'b', 'c']).toContain(r.pick(['a', 'b', 'c']));
    expect(() => r.pick([])).toThrow();
  });
  it('weighted follows weights, skips zero weights, rejects bad input', () => {
    const r = new Rng(11);
    const counts = { a: 0, b: 0, z: 0 };
    const items = [{ item: 'a' as const, weight: 1 }, { item: 'z' as const, weight: 0 }, { item: 'b' as const, weight: 3 }];
    for (let i = 0; i < 20000; i++) counts[r.weighted(items)]++;
    expect(counts.z).toBe(0);
    expect(counts.b / counts.a).toBeGreaterThan(2.7);
    expect(counts.b / counts.a).toBeLessThan(3.3);
    expect(() => r.weighted([])).toThrow();
    expect(() => r.weighted([{ item: 1, weight: 0 }])).toThrow();
    expect(() => r.weighted([{ item: 1, weight: -1 }])).toThrow();
  });
  it('forks are independent of parent consumption, distinct per label, and deterministic', () => {
    const a = new Rng(5), b = new Rng(5);
    for (let i = 0; i < 10; i++) a.next();
    const fa = a.fork('market'), fb = b.fork('market');
    expect(fa.next()).toBe(fb.next());
    const other = new Rng(5).fork('arrivals');
    const m = new Rng(5).fork('market');
    expect(other.next()).not.toBe(m.next());
    // drawing from a fork does not move the parent
    const p = new Rng(5); const s = p.state(); p.fork('x').next(); expect(p.state()).toBe(s);
  });
  it('state/setState restores a stream exactly, including forks', () => {
    const r = new Rng(99);
    const f = r.fork('events');
    for (let i = 0; i < 7; i++) { r.next(); f.next(); }
    const sr = r.state(), sf = f.state();
    const expectR = Array.from({ length: 10 }, () => r.next());
    const expectF = Array.from({ length: 10 }, () => f.next());
    const r2 = new Rng(0); r2.setState(sr);
    const f2 = new Rng(0).fork('whatever'); f2.setState(sf);
    expect(Array.from({ length: 10 }, () => r2.next())).toEqual(expectR);
    expect(Array.from({ length: 10 }, () => f2.next())).toEqual(expectF);
    // JSON round trip of state is lossless
    const r3 = new Rng(0); r3.setState(JSON.parse(JSON.stringify(sr)));
    expect(r3.next()).toBe(expectR[0]);
  });
});
