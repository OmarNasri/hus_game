import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import rivals from '../../../src/ui/i18n/strings/rivals';
import league from '../../../src/ui/i18n/strings/league';

describe('league strings', () => {
  const cfg = JSON.parse(readFileSync('config/rivals.json', 'utf8')) as { id: string; descriptionKey: string }[];
  it('every rival in config has a blurb in en and fi', () => {
    for (const r of cfg) {
      expect(rivals.en[`rival.${r.id}.desc`], r.id).toBeTruthy();
      expect(rivals.fi[`rival.${r.id}.desc`], r.id).toBeTruthy();
      expect(r.descriptionKey).toBe(`rival.${r.id}.desc`);
    }
  });
  it('every metric has a name and tooltip in both languages', () => {
    for (const l of ['en', 'fi'] as const) {
      for (const id of ['finance', 'availability', 'quality', 'satisfaction', 'wellbeing']) {
        expect(league[l][`league.metric.${id}`]).toBeTruthy();
        expect(league[l][`league.metric.${id}.tip`]).toBeTruthy();
      }
    }
  });
});
