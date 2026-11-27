import { describe, expect, it } from 'vitest';
import { formatClock, formatDuration, formatMoney, formatNumber, formatPct } from '../../../src/ui/i18n/format';

const N = '\u00a0';

describe('formatMoney', () => {
  it('fi: 1 234 €', () => {
    expect(formatMoney(1234, 'fi')).toBe(`1${N}234${N}€`);
    expect(formatMoney(1234567.4, 'fi')).toBe(`1${N}234${N}567${N}€`);
    expect(formatMoney(0, 'fi')).toBe(`0${N}€`);
    expect(formatMoney(-250, 'fi')).toBe(`\u2212250${N}€`);
  });
  it('en: €1,234', () => {
    expect(formatMoney(1234, 'en')).toBe('€1,234');
    expect(formatMoney(999, 'en')).toBe('€999');
    expect(formatMoney(-1500, 'en')).toBe('-€1,500');
  });
});

describe('formatNumber / formatPct', () => {
  it('uses locale separators', () => {
    expect(formatNumber(1234.5, 'fi', 1)).toBe(`1${N}234,5`);
    expect(formatNumber(1234.5, 'en', 1)).toBe('1,234.5');
  });
  it('percent', () => {
    expect(formatPct(45, 'fi')).toBe(`45${N}%`);
    expect(formatPct(45, 'en')).toBe('45%');
    expect(formatPct(45.55, 'en', 1)).toMatch(/^45\.[56]%$/);
  });
});

describe('formatClock', () => {
  it('24 h with zero padding', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(485)).toBe('08:05');
    expect(formatClock(1439)).toBe('23:59');
    expect(formatClock(1440)).toBe('00:00');
  });
});

describe('formatDuration', () => {
  it('en: h and min', () => {
    expect(formatDuration(760, 'en')).toBe(`12${N}h${N}40${N}min`);
    expect(formatDuration(120, 'en')).toBe(`2${N}h`);
    expect(formatDuration(40, 'en')).toBe(`40${N}min`);
  });
  it('fi: t and min', () => {
    expect(formatDuration(760, 'fi')).toBe(`12${N}t${N}40${N}min`);
    expect(formatDuration(0, 'fi')).toBe(`0${N}min`);
  });
});
