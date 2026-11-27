import { describe, expect, it } from 'vitest';
import { StorageSettings, type StorageLike } from '../../src/app/settings';
import { parseQuery } from '../../src/app/query';

describe('StorageSettings', () => {
  it('round-trips values through storage and falls back', () => {
    const data = new Map<string, string>();
    const st: StorageLike = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
    const s = new StorageSettings(st);
    expect(s.get('lang', 'en')).toBe('en');
    s.set('lang', 'fi');
    s.set('vol.master', 0.5);
    expect(new StorageSettings(st).get('lang', 'en')).toBe('fi');
    expect(new StorageSettings(st).get('vol.master', 1)).toBe(0.5);
  });

  it('uses memory when storage throws or is missing', () => {
    const bad: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    for (const s of [new StorageSettings(bad), new StorageSettings(null)]) {
      s.set('k', { a: 1 });
      expect(s.get('k', null)).toEqual({ a: 1 });
    }
  });

  it('ignores corrupt stored JSON', () => {
    const s = new StorageSettings({ getItem: () => '{oops', setItem: () => undefined });
    expect(s.get('x', 7)).toBe(7);
  });
});

describe('parseQuery', () => {
  it('reads seed, autostart, lang and headless', () => {
    expect(parseQuery('?seed=42&autostart=1&lang=fi&headless=1')).toEqual({ seed: 42, autostart: true, lang: 'fi', headless: true });
  });
  it('rejects invalid values', () => {
    expect(parseQuery('?seed=abc&lang=de')).toEqual({ seed: null, autostart: false, lang: null, headless: false });
    expect(parseQuery('?seed=99999999999').seed).toBeNull();
    expect(parseQuery('').seed).toBeNull();
  });
});
