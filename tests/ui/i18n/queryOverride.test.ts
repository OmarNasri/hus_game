import { describe, it, expect } from 'vitest';
import { createI18n } from '../../../src/ui/i18n';
import type { ISettings } from '../../../src/engine/contracts';

function store(init: Record<string, unknown>): ISettings {
  const m = new Map(Object.entries(init));
  return {
    get: <T>(k: string, d: T) => (m.has(k) ? (m.get(k) as T) : d),
    set: (k: string, v: unknown) => { m.set(k, v); },
  } as unknown as ISettings;
}

describe('?lang= query vs saved language', () => {
  it('the query wins over a saved language', () => {
    const i = createI18n({ navigatorLanguage: 'en-US', search: '?lang=fi' });
    i.bindSettings(store({ lang: 'en' }));
    expect(i.lang).toBe('fi');
  });
  it('the saved language is used when there is no query', () => {
    const i = createI18n({ navigatorLanguage: 'en-US', search: '' });
    i.bindSettings(store({ lang: 'fi' }));
    expect(i.lang).toBe('fi');
  });
});
