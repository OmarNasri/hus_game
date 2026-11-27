// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../../src/ui/i18n';
import { LeagueUi } from '../../../src/ui/league/LeagueUi';
import { entry, market } from './fixtures';

function setup(lang: 'en' | 'fi' = 'en') {
  document.body.innerHTML = '<div id="badge"></div><div id="overlay"><button id="other">x</button></div>';
  const i18n = createI18n({ navigatorLanguage: lang });
  const onOpenChange = vi.fn();
  const ui = new LeagueUi({ doc: document, badgeHost: document.getElementById('badge')!, overlayHost: document.getElementById('overlay')!, t: i18n.t, onOpenChange });
  return { ui, i18n, onOpenChange };
}
const m1 = () => market([entry('player', 2, 3, 62, true), entry('sinikallio', 1, 1, 66), entry('koivuniemi', 3, 2, 55)]);
const key = (k: string, init: KeyboardEventInit = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

describe('LeagueUi', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('renders the badge with arrow and aria label', () => {
    const { ui } = setup();
    ui.update(m1());
    const b = document.querySelector<HTMLButtonElement>('.league-badge')!;
    expect(b.textContent).toBe('#2 / 3▲');
    expect(b.getAttribute('aria-label')).toContain('League rank 2 of 3, up from 3');
    expect(b.dataset.dir).toBe('up');
  });

  it('click opens the panel with sorted rows, highlight, metrics and progress; Esc closes and restores focus', () => {
    const { ui, onOpenChange } = setup();
    ui.update(m1());
    const b = document.querySelector<HTMLButtonElement>('.league-badge')!;
    b.focus();
    b.click();
    expect(ui.isOpen).toBe(true);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    const rows = [...document.querySelectorAll<HTMLElement>('.league-row')];
    expect(rows.map((r) => r.dataset.id)).toEqual(['sinikallio', 'player', 'koivuniemi']);
    expect(rows[1]!.dataset.player).toBe('true');
    expect(rows[1]!.getAttribute('aria-current')).toBe('true');
    expect(rows[0]!.textContent).toContain('Rival sinikallio');
    expect(rows[0]!.textContent).toContain('steady provider');
    expect(rows[1]!.textContent).toContain('▲ Up 1');
    expect(rows[1]!.querySelectorAll('.league-mbar')).toHaveLength(5);
    expect(document.querySelector('.league-weights')!.textContent).toContain('Care availability 30%');
    expect(document.querySelector('.league-progress')!.textContent).toContain('Rounds at #1: 1 / 3');
    expect(document.querySelector('.league-progress')!.textContent).toContain('next round in 4 days');
    const ths = [...document.querySelectorAll<HTMLElement>('thead th')];
    expect(ths.find((t) => t.textContent!.includes('Quality'))!.title).toContain('Treatment quality');
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Close league table');
    key('Escape');
    expect(ui.isOpen).toBe(false);
    expect(document.activeElement).toBe(b);
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it('toggle (hotkey L path) opens and closes', () => {
    const { ui } = setup();
    ui.update(m1());
    ui.toggle(); expect(ui.isOpen).toBe(true);
    ui.toggle(); expect(ui.isOpen).toBe(false);
  });

  it('traps Tab focus inside the panel', () => {
    const { ui } = setup();
    ui.update(m1());
    ui.open();
    const panel = document.querySelector<HTMLElement>('.league-panel')!;
    const items = [...panel.querySelectorAll<HTMLElement>('button')];
    items[items.length - 1]!.focus();
    key('Tab');
    expect(document.activeElement).toBe(items[0]);
    key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(items[items.length - 1]);
  });

  it('sort buttons reorder rows and set aria-sort', () => {
    const { ui } = setup();
    ui.update(m1());
    ui.open();
    document.querySelector<HTMLButtonElement>('[data-sort="score"]')!.click();
    expect([...document.querySelectorAll<HTMLElement>('.league-row')].map((r) => r.dataset.id)).toEqual(['sinikallio', 'player', 'koivuniemi']);
    expect(document.querySelector('[data-sort="score"]')!.parentElement!.getAttribute('aria-sort')).toBe('descending');
    document.querySelector<HTMLButtonElement>('[data-sort="score"]')!.click();
    expect([...document.querySelectorAll<HTMLElement>('.league-row')].map((r) => r.dataset.id)).toEqual(['koivuniemi', 'player', 'sinikallio']);
    expect(document.querySelector('[data-sort="score"]')!.parentElement!.getAttribute('aria-sort')).toBe('ascending');
  });

  it('does no DOM work for an unchanged snapshot, updates for changed ones', () => {
    const { ui } = setup();
    ui.update(m1());
    ui.open();
    const row = document.querySelector('.league-row')!;
    ui.update(m1());
    expect(document.querySelector('.league-row')).toBe(row);
    ui.update(market([entry('player', 1, 2, 80, true), entry('sinikallio', 2, 1, 66)]));
    expect(document.querySelector('.league-badge')!.textContent).toBe('#1 / 2▲');
    expect(document.querySelectorAll('.league-row')).toHaveLength(2);
  });

  it('Finnish language switch retranslates', () => {
    const { ui, i18n } = setup('en');
    ui.update(m1());
    ui.open();
    i18n.setLang('fi');
    ui.setTranslate(i18n.t);
    expect(document.querySelector('.league-panel h2')!.textContent).toBe('Helsingin sarjataulukko');
    expect(document.querySelector('.league-row')!.textContent).toContain('tasainen');
  });

  it('hasWon shows the won line', () => {
    const { ui } = setup();
    ui.update({ ...m1(), hasWon: true });
    ui.open();
    expect((document.querySelector('.league-won') as HTMLElement).hidden).toBe(false);
  });
});
