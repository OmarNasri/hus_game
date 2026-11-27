import { describe, expect, it } from 'vitest';
import type { WorldSnapshot } from '../../../src/engine/contracts';
import { createI18n } from '../../../src/ui/i18n';
import { buildHud, hudSignature, sameSignature } from '../../../src/ui/shell/hudModel';
import { SLOT_NAMES, TOP_BAR_SLOT_NAMES } from '../../../src/ui/shell/slots';

function snap(over: Partial<WorldSnapshot> = {}): WorldSnapshot {
  return {
    time: { day: 3, minuteOfDay: 485, ticksPerDay: 1440 }, speed: 1, hospitalName: 'Kaupunginsairaala',
    funds: 1234, supplies: 40, reputation: 47.6, strain: 62, strainLevel: 'warn', collapseCountdownMin: null, ...over,
  } as WorldSnapshot;
}

describe('hud model', () => {
  it('formats for fi', () => {
    const i = createI18n({ navigatorLanguage: 'fi-FI' });
    const m = buildHud(snap(), i.t, 'fi');
    expect(m).toMatchObject({ name: 'Kaupunginsairaala', day: 'Päivä 3', clock: '08:05', reputation: '48', strainLevel: 'warn', strainLabel: 'Kiireinen', speed: 1, fundsNegative: false });
    expect(m.funds).toBe('1\u00a0234\u00a0€');
  });
  it('formats for en, negative funds, default name when empty', () => {
    const i = createI18n({ navigatorLanguage: 'en' });
    const m = buildHud(snap({ funds: -50, hospitalName: '', strain: 90, strainLevel: 'critical' }), i.t, 'en');
    expect(m).toMatchObject({ name: 'City Hospital', day: 'Day 3', funds: '-€50', fundsNegative: true, strainLevel: 'critical' });
  });
  it('takes the strain level from the snapshot, not from the number', () => {
    const i = createI18n({ navigatorLanguage: 'en' });
    expect(buildHud(snap({ strain: 99, strainLevel: 'ok' }), i.t, 'en').strainLevel).toBe('ok');
    expect(buildHud(snap({ strain: 1, strainLevel: 'critical' }), i.t, 'en')).toMatchObject({ strainLevel: 'critical', strainLabel: 'Critical' });
    expect(buildHud(snap({ strainLevel: undefined } as Partial<WorldSnapshot>), i.t, 'en').strainLevel).toBe('ok');
  });
  it('formats the collapse countdown only when present', () => {
    const i = createI18n({ navigatorLanguage: 'en' });
    expect(buildHud(snap(), i.t, 'en').collapseIn).toBeNull();
    expect(buildHud(snap({ collapseCountdownMin: 80.2 }), i.t, 'en').collapseIn).toBe('1\u00a0h\u00a021\u00a0min');
  });
  it('signature reacts to level and countdown', () => {
    const a = hudSignature(snap());
    expect(sameSignature(a, hudSignature(snap({ strainLevel: 'critical' })))).toBe(false);
    expect(sameSignature(a, hudSignature(snap({ collapseCountdownMin: 30 })))).toBe(false);
  });
  it('signature only changes when shown values change', () => {
    const a = hudSignature(snap());
    expect(sameSignature(a, hudSignature(snap({ tick: 99 } as Partial<WorldSnapshot>)))).toBe(true);
    expect(sameSignature(a, hudSignature(snap({ funds: 1300 })))).toBe(false);
  });
  it('shell exposes the named slots', () => {
    expect(SLOT_NAMES).toEqual(['topBar', 'leftPanel', 'rightPanel', 'bottomLog', 'overlay', 'canvasHost']);
    expect(TOP_BAR_SLOT_NAMES).toContain('rankBadge');
  });
});
