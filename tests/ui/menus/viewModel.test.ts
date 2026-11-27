import { describe, expect, it } from 'vitest';
import type { SaveSummary } from '../../../src/engine/contracts';
import { createI18n } from '../../../src/ui/i18n';
import {
  buildSummaryRows, continueModel, formatAvgWait, netResult, newestAutosave, parseSeed, rankChange, sanitizeHospitalName,
} from '../../../src/ui/menus/viewModel';

const save = (slot: SaveSummary['slot'], iso: string, over: Partial<SaveSummary> = {}): SaveSummary => ({
  slot, createdAtIso: iso, hospitalName: 'Meilahti', day: 7, tier: 1, playerRank: 3, score: 50, hasWon: false,
  playTimeMin: 75, sizeKb: 10, compatible: true, ...over,
});

describe('sanitizeHospitalName', () => {
  it('trims, collapses whitespace, clips to 32', () => {
    expect(sanitizeHospitalName('  Meilahti   Sairaala ', 'X')).toBe('Meilahti Sairaala');
    expect(sanitizeHospitalName('a'.repeat(50), 'X')).toBe('a'.repeat(32));
    expect(sanitizeHospitalName('a\tb\n', 'X')).toBe('a b');
  });
  it('empty or blank uses the default', () => {
    expect(sanitizeHospitalName('', 'Kaupunginsairaala')).toBe('Kaupunginsairaala');
    expect(sanitizeHospitalName('   \t ', 'City Hospital')).toBe('City Hospital');
  });
  it('does not split surrogate pairs', () => {
    expect([...sanitizeHospitalName('😀'.repeat(40), 'X')]).toHaveLength(32);
  });
});

describe('parseSeed', () => {
  it('accepts digits only', () => {
    expect(parseSeed(' 42 ')).toBe(42);
    expect(parseSeed('')).toBeUndefined();
    expect(parseSeed('abc')).toBeUndefined();
    expect(parseSeed('-3')).toBeUndefined();
  });
});

describe('continue label', () => {
  const fi = createI18n({ navigatorLanguage: 'fi' });
  it('disabled with no saves', () => {
    const m = continueModel([], fi.t, 'fi');
    expect(m.enabled).toBe(false);
    expect(m.slot).toBeNull();
  });
  it('uses newest compatible save', () => {
    const list = [save('auto-0', '2026-01-01T10:00:00Z'), save('manual-1', '2026-01-02T10:00:00Z', { hospitalName: 'Uusi', day: 9 }),
      save('auto-1', '2026-01-03T10:00:00Z', { compatible: false })];
    const m = continueModel(list, fi.t, 'fi');
    expect(m.enabled).toBe(true);
    expect(m.slot).toBe('manual-1');
    expect(m.detail).toContain('Uusi');
    expect(m.detail).toContain('päivä 9');
    expect(m.detail).toContain('1 t 15 min');
  });
  it('newestAutosave ignores manual slots', () => {
    const list = [save('auto-0', '2026-01-01T10:00:00Z'), save('manual-1', '2026-02-01T10:00:00Z')];
    expect(newestAutosave(list)?.slot).toBe('auto-0');
  });
});

describe('summary', () => {
  const stats = { treated: 12, died: 1, walkedOut: 0, income: 5000, costs: 6200, avgWaitMin: 42.4, arrived: 14, seen: 13, seenInTime: 10 };
  it('net is income minus costs', () => expect(netResult(stats)).toBe(-1200));
  it('avg wait formatting', () => {
    expect(formatAvgWait(42.4, 13, 'en')).toBe('42 min');
    expect(formatAvgWait(95, 5, 'fi')).toBe('1 t 35 min');
    expect(formatAvgWait(0, 0, 'en')).toBe('-');
  });
  it('rank change direction', () => {
    expect(rankChange(2, 4)).toEqual({ dir: 'up', by: 2 });
    expect(rankChange(5, 4)).toEqual({ dir: 'down', by: 1 });
    expect(rankChange(3, 3)).toEqual({ dir: 'same', by: 0 });
    expect(rankChange(3, null).dir).toBe('new');
  });
  it('rows include net with bad tone and rank text', () => {
    const en = createI18n({ navigatorLanguage: 'en' });
    const rows = buildSummaryRows({ day: 3, stats, fundsAfter: 900, rank: 2, prevRank: 4, playTimeMin: 30 }, en.t, 'en');
    const net = rows.find((r) => r.id === 'net');
    expect(net?.value).toBe('-€1,200');
    expect(net?.tone).toBe('bad');
    expect(rows.find((r) => r.id === 'rank')?.value).toContain('#2');
    expect(rows.find((r) => r.id === 'rank')?.value).toContain('up 2');
    expect(rows.find((r) => r.id === 'playTime')?.value).toBe('30 min');
  });
});
