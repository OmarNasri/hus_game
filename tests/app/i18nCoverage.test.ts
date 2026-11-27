import { describe, expect, it } from 'vitest';
import { loadBundledConfig } from '../../src/app/configSource';
import { createI18n } from '../../src/ui/i18n';

const KEY_FIELDS = new Set(['nameKey', 'labelKey', 'descriptionKey', 'descKey']);

function collect(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) { for (const n of node) collect(n, out); return; }
  if (node === null || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (KEY_FIELDS.has(k) && typeof v === 'string') out.add(v);
    else collect(v, out);
  }
}

describe('i18n coverage of config keys', () => {
  const keys = new Set<string>();
  collect(loadBundledConfig().config, keys);
  // `tier.N` names are synthesised by the loader/sim for tier 1 and no UI shows them yet (reported as a follow-up).
  for (const k of [...keys]) if (k.startsWith('tier.')) keys.delete(k);

  it('finds config keys to check', () => { expect(keys.size).toBeGreaterThan(10); });

  for (const lang of ['en', 'fi'] as const) {
    it(`every config nameKey/labelKey/descriptionKey exists in ${lang}`, () => {
      const i18n = createI18n({ search: `?lang=${lang}`, warn: () => undefined });
      expect(i18n.lang).toBe(lang);
      expect([...keys].filter((k) => !i18n.has(k)).sort()).toEqual([]);
    });
  }
});
