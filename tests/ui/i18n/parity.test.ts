import { describe, expect, it } from 'vitest';
import { MODULE_TABLES, mergeTables, placeholders } from '../../../src/ui/i18n';

describe('string table parity', () => {
  it('finds the T-006 modules', () => {
    expect(Object.keys(MODULE_TABLES)).toEqual(expect.arrayContaining(['common', 'world']));
  });

  for (const [name, table] of Object.entries(MODULE_TABLES)) {
    describe(`module ${name}`, () => {
      const en = Object.keys(table.en);
      const fi = Object.keys(table.fi);
      it('has the same keys in en and fi', () => {
        expect(en.filter((k) => !(k in table.fi)), 'missing in fi').toEqual([]);
        expect(fi.filter((k) => !(k in table.en)), 'missing in en').toEqual([]);
      });
      it('has no empty strings', () => {
        for (const lang of ['en', 'fi'] as const) {
          for (const [k, v] of Object.entries(table[lang])) expect(v.trim(), `${lang}:${k}`).not.toBe('');
        }
      });
      it('uses the same {param} set in en and fi', () => {
        for (const k of en) {
          const a = table.en[k], b = table.fi[k];
          if (a === undefined || b === undefined) continue;
          expect(placeholders(b), k).toEqual(placeholders(a));
        }
      });
    });
  }

  it('merging all modules has no duplicate keys', () => {
    expect(() => mergeTables(MODULE_TABLES)).not.toThrow();
  });

  it('the parity checks would catch a bad table (self-test)', () => {
    const bad = { en: { 'x.a': 'Hi {name}', 'x.b': 'B' }, fi: { 'x.a': 'Moi', 'x.c': '' } };
    expect(Object.keys(bad.en).filter((k) => !(k in bad.fi))).toEqual(['x.a', 'x.b'].filter((k) => k !== 'x.a'));
    expect(placeholders(bad.fi['x.a'])).not.toEqual(placeholders(bad.en['x.a']));
  });

  it('flags duplicate keys across modules', () => {
    const t = { en: { k: 'a' }, fi: { k: 'a' } };
    expect(() => mergeTables({ one: t, two: t })).toThrow(/defined in both/);
  });
});
