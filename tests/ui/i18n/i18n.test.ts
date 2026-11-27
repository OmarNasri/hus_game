import { describe, expect, it, vi } from 'vitest';
import type { ISettings } from '../../../src/engine/contracts';
import { createI18n, detectLang, interpolate, type StringTable } from '../../../src/ui/i18n';

const tables: Record<string, StringTable> = {
  m: { en: { 'a.hello': 'Hello {name}, day {day}', 'a.plain': 'Plain' }, fi: { 'a.hello': 'Hei {name}, päivä {day}', 'a.plain': 'Selkeä' } },
};

function memSettings(initial: Record<string, unknown> = {}): ISettings & { data: Record<string, unknown> } {
  const data = { ...initial };
  return { data, get: <T>(k: string, f: T) => (k in data ? (data[k] as T) : f), set: (k, v) => { data[k] = v; } };
}

describe('detectLang', () => {
  it('fi for fi-FI, fi, FI', () => {
    expect(detectLang('fi-FI')).toBe('fi');
    expect(detectLang('fi')).toBe('fi');
    expect(detectLang('FI')).toBe('fi');
  });
  it('en otherwise', () => {
    expect(detectLang('en-US')).toBe('en');
    expect(detectLang('sv-FI')).toBe('en');
    expect(detectLang(undefined)).toBe('en');
  });
  it('?lang= overrides', () => {
    expect(detectLang('en-US', '?lang=fi')).toBe('fi');
    expect(detectLang('fi-FI', '?x=1&lang=en')).toBe('en');
  });
});

describe('i18n', () => {
  it('interpolates params and leaves unknown ones', () => {
    expect(interpolate('A {x} {y}', { x: 3 })).toBe('A 3 {y}');
    const i = createI18n({ tables, navigatorLanguage: 'en-GB' });
    expect(i.t('a.hello', { name: 'Ann', day: 2 })).toBe('Hello Ann, day 2');
  });

  it('switches language and notifies', () => {
    const i = createI18n({ tables, navigatorLanguage: 'en-GB' });
    const seen: string[] = [];
    i.onLanguageChange.on((l) => seen.push(l));
    i.setLang('fi');
    i.setLang('fi');
    expect(i.t('a.plain')).toBe('Selkeä');
    expect(seen).toEqual(['fi']);
  });

  it('persists and restores the language through settings', () => {
    const s = memSettings();
    const a = createI18n({ tables, navigatorLanguage: 'en' });
    a.bindSettings(s);
    a.setLang('fi');
    expect(s.data['lang']).toBe('fi');
    const b = createI18n({ tables, navigatorLanguage: 'en' });
    b.bindSettings(s);
    expect(b.lang).toBe('fi');
  });

  it('ignores a garbage stored language', () => {
    const i = createI18n({ tables, navigatorLanguage: 'fi' });
    i.bindSettings(memSettings({ lang: 'xx' }));
    expect(i.lang).toBe('fi');
  });

  it('returns the key for a missing lookup and warns once', () => {
    const warn = vi.fn();
    const i = createI18n({ tables, navigatorLanguage: 'en', warn });
    expect(i.t('nope.key')).toBe('nope.key');
    i.t('nope.key');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('the real default tables work in both languages', () => {
    const en = createI18n({ navigatorLanguage: 'en' });
    expect(en.t('common.defaultHospitalName')).toBe('City Hospital');
    en.setLang('fi');
    expect(en.t('common.defaultHospitalName')).toBe('Kaupunginsairaala');
    expect(en.t('hud.day', { day: 4 })).toBe('Päivä 4');
  });
});
