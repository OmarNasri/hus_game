// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Lang, WorldSnapshot } from '../../../src/engine/contracts';
import { createBus } from '../../../src/ui/bus';
import { mountHud, type Hud } from '../../../src/ui/hud';
import { createI18n } from '../../../src/ui/i18n';

function snap(over: Partial<WorldSnapshot> = {}): WorldSnapshot {
  return { time: { day: 3, minuteOfDay: 485, ticksPerDay: 1440 }, alerts: [], collapseCountdownMin: null, strainLevel: 'ok', ...over } as WorldSnapshot;
}

let top: HTMLElement, bottom: HTMLElement, hud: Hud, i18n: ReturnType<typeof createI18n>;
let timers: { fn: () => void; ms: number }[], playMin: number, nowMs: number;
const bus = createBus<Lang>();

beforeEach(() => {
  document.body.innerHTML = '';
  top = document.createElement('header'); bottom = document.createElement('footer');
  top.innerHTML = '<div class="stat time"><span class="day"></span></div><div class="stat strain"></div>';
  document.body.append(top, bottom);
  i18n = createI18n({ navigatorLanguage: 'en' });
  timers = []; playMin = 125; nowMs = 0;
  hud = mountHud({
    topBar: top, bottomLog: bottom, t: i18n.t, getLang: () => i18n.lang, onLanguageChange: bus,
    api: { playTimeMin: () => playMin }, log: { now: () => nowMs, burstMax: 99 },
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {},
  });
});
const q = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;
const setLang = (l: Lang): void => { i18n.setLang(l); bus.emit(l); };

describe('alert strip', () => {
  it('shows alerts sorted, with glyph and text not colour alone, and hides when empty', () => {
    expect(q('[data-hud=alerts]').hidden).toBe(true);
    hud.update(snap({ alerts: [{ id: 'a', kind: 'suppliesLow', severity: 'warn' }, { id: 'b', kind: 'acuity1Waiting', severity: 'critical' }] }));
    const items = [...document.querySelectorAll('.hud-alert')];
    expect(items.map((x) => x.getAttribute('data-kind'))).toEqual(['acuity1Waiting', 'suppliesLow']);
    expect(items[0]!.querySelector('.hud-icon')!.textContent).toBe('■');
    expect(items[0]!.textContent).toContain('Critical: Immediate-care patient waiting');
    expect(q('[data-hud=alerts]').hidden).toBe(false);
    hud.update(snap());
    expect(q('[data-hud=alerts]').hidden).toBe(true);
  });
  it('does not rebuild the DOM when alerts are unchanged', () => {
    const a = [{ id: 'a', kind: 'suppliesLow' as const, severity: 'warn' as const }];
    hud.update(snap({ alerts: a }));
    const first = q('.hud-alert');
    hud.update(snap({ alerts: [...a] }));
    expect(q('.hud-alert')).toBe(first);
  });
  it('re-renders in the other language', () => {
    hud.update(snap({ alerts: [{ id: 'a', kind: 'debt', severity: 'info' }] }));
    setLang('fi');
    expect(q('.hud-alert-text').textContent).toBe('Varat ovat miinuksella');
  });
});

describe('event log', () => {
  it('renders events, coalesces arrivals and re-renders in Finnish', () => {
    hud.update(snap());
    hud.handleEvent({ type: 'rankChanged', from: 3, to: 2 });
    hud.handleEvent({ type: 'patientArrived', patientId: 1, acuity: 1, conditionId: 'cardiac-event' });
    for (let k = 0; k < 5; k++) hud.handleEvent({ type: 'patientArrived', patientId: 10 + k, acuity: 3, conditionId: 'infection' });
    hud.update(snap());
    const texts = [...document.querySelectorAll('.hud-log-text')].map((x) => x.textContent);
    expect(texts).toEqual(['League rank rose from #3 to #2', 'Immediate-care patient arrived: Cardiac event', 'Patient arrived ×5']);
    expect(q('.hud-log-time').textContent).toBe('08:05');
    setLang('fi');
    expect([...document.querySelectorAll('.hud-log-text')].map((x) => x.textContent)).toEqual([
      'Sarjasijoitus nousi sijalta 3 sijalle 2', 'Kiireellinen potilas saapui: Sydänkohtaus', 'Potilas saapui ×5']);
  });
  it('shows the last 5 lines and expands on demand with the toggle button', () => {
    hud.update(snap());
    for (let d = 1; d <= 8; d++) hud.handleEvent({ type: 'tierUnlocked', tier: d });
    hud.update(snap());
    expect(document.querySelectorAll('.hud-log-line')).toHaveLength(5);
    const btn = q('.hud-log-toggle');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.click();
    expect(document.querySelectorAll('.hud-log-line')).toHaveLength(8);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(btn.textContent).toBe('Show fewer');
  });
  it('does not touch the DOM when nothing changed', () => {
    hud.update(snap());
    hud.handleEvent({ type: 'won', day: 9, round: 3 });
    hud.update(snap());
    const li = q('.hud-log-line');
    hud.update(snap());
    expect(q('.hud-log-line')).toBe(li);
  });
});

describe('top bar additions', () => {
  it('shows the collapse countdown only while a countdown exists, in both languages', () => {
    hud.update(snap());
    expect(q('[data-hud=collapse]').hidden).toBe(true);
    hud.update(snap({ strainLevel: 'critical', collapseCountdownMin: 75 }));
    expect(q('[data-hud=collapse]').hidden).toBe(false);
    expect(q('[data-hud=collapse]').textContent).toBe('Collapse in 1 h 15 min');
    setLang('fi');
    expect(q('[data-hud=collapse]').textContent).toBe('Romahdukseen 1 t 15 min');
    hud.update(snap());
    expect(q('[data-hud=collapse]').hidden).toBe(true);
  });
  it('puts play time in the clock tooltip', () => {
    hud.update(snap());
    expect(q('.time').title).toBe('Play time: 2 h 5 min');
    playMin = 130;
    hud.update(snap());
    expect(q('.time').title).toBe('Play time: 2 h 10 min');
  });
  it('saved indicator shows text, then is hidden by the timer, and follows the language', () => {
    hud.notify('saved', { day: 4 });
    const s = q('[data-hud=saved]');
    expect(s.textContent).toBe('Saved, Day 4');
    expect(s.getAttribute('data-show')).toBe('true');
    setLang('fi');
    expect(s.textContent).toBe('Tallennettu, päivä 4');
    timers.at(-1)!.fn();
    expect(s.getAttribute('data-show')).toBe('false');
  });
});
