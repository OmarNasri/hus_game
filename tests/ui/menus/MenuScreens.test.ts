// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LeagueEntry, SaveSummary } from '../../../src/engine/contracts';
import { createI18n } from '../../../src/ui/i18n';
import { MenuScreens, type MenuApi } from '../../../src/ui/menus';

const sum = (slot: SaveSummary['slot'], iso: string): SaveSummary => ({
  slot, createdAtIso: iso, hospitalName: 'Meilahti', day: 4, tier: 1, playerRank: 3, score: 50,
  hasWon: false, playTimeMin: 20, sizeKb: 1, compatible: true,
});

let saves: SaveSummary[];
let api: MenuApi;
let host: HTMLElement;
let i18n: ReturnType<typeof createI18n>;
let menus: MenuScreens;

function btn(action: string): HTMLButtonElement {
  const b = host.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
  if (!b) throw new Error(`no button ${action}`);
  return b;
}
function key(k: string, shiftKey = false): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e;
}

beforeEach(() => {
  document.body.innerHTML = '<div id="h"></div>';
  host = document.getElementById('h') as HTMLElement;
  saves = [];
  api = {
    dispatch: vi.fn(() => ({ ok: true })),
    newGame: vi.fn(),
    resume: vi.fn(),
    quitToMenu: vi.fn(),
    playTimeMin: () => 125,
    saves: {
      list: () => saves,
      saveNow: vi.fn(() => ({ ok: true as const })),
      load: vi.fn(() => true),
      continueLatest: vi.fn(() => true),
      delete: vi.fn(),
      exportSlot: vi.fn(),
      importFile: vi.fn(async () => true),
    },
  };
  i18n = createI18n({ navigatorLanguage: 'en' });
  menus = new MenuScreens(document, host, { api, t: i18n.t, lang: () => i18n.lang, setLang: (l) => i18n.setLang(l) });
});

describe('main menu', () => {
  it('Continue disabled with no saves, enabled with saves', () => {
    menus.show('menu');
    expect(btn('continue').disabled).toBe(true);
    saves = [sum('auto-0', '2026-01-01T00:00:00Z')];
    menus.show('menu');
    expect(btn('continue').disabled).toBe(false);
    expect(btn('continue').textContent).toContain('Meilahti');
    btn('continue').click();
    expect(api.saves.continueLatest).toHaveBeenCalled();
  });

  it('new game sends sanitised name and seed; empty uses the default', () => {
    menus.show('menu');
    const name = host.querySelector<HTMLInputElement>('[data-field="hospitalName"]') as HTMLInputElement;
    const seed = host.querySelector<HTMLInputElement>('[data-field="seed"]') as HTMLInputElement;
    expect(name.maxLength).toBe(32);
    name.value = '   Oulu   ';
    seed.value = '77';
    btn('newGame').click();
    expect(api.newGame).toHaveBeenLastCalledWith({ seed: 77, hospitalName: 'Oulu' });
    menus.show('menu');
    btn('newGame').click();
    expect(api.newGame).toHaveBeenLastCalledWith({ hospitalName: 'City Hospital' });
  });

  it('default name is Finnish in fi', () => {
    i18n.setLang('fi');
    menus.show('menu');
    btn('newGame').click();
    expect(api.newGame).toHaveBeenLastCalledWith({ hospitalName: 'Kaupunginsairaala' });
  });

  it('language switch rebuilds in the new language and keeps typed input', () => {
    menus.show('menu');
    (host.querySelector('[data-field="hospitalName"]') as HTMLInputElement).value = 'Abc';
    host.querySelector('[data-field="hospitalName"]')?.dispatchEvent(new Event('input'));
    btn('lang-fi').click();
    menus.refresh();
    expect(btn('newGame').textContent).toBe('Aloita peli');
    expect((host.querySelector('[data-field="hospitalName"]') as HTMLInputElement).value).toBe('Abc');
  });

  it('shows the league goal', () => {
    menus.show('menu');
    expect(host.textContent).toContain('league');
  });
});

describe('focus and Esc', () => {
  it('traps Tab inside the modal', () => {
    menus.show('paused');
    const modal = host.querySelector('[data-menu="paused"]') as HTMLElement;
    const buttons = [...modal.querySelectorAll<HTMLElement>('button')];
    (buttons[buttons.length - 1] as HTMLElement).focus();
    const e = key('Tab');
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(buttons[0]);
    key('Tab', true);
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
  });

  it('Esc on pause resumes', () => {
    menus.show('paused');
    key('Escape');
    expect(api.resume).toHaveBeenCalledTimes(1);
  });

  it('first button is focused on show', () => {
    menus.show('paused');
    expect(document.activeElement).toBe(btn('resume'));
  });
});

describe('pause save', () => {
  it('saves to an empty slot directly', () => {
    menus.show('paused');
    btn('saveGame').click();
    btn('slot-manual-2').click();
    expect(api.saves.saveNow).toHaveBeenCalledWith('manual-2');
    expect(host.textContent).toContain('Game saved to slot 2');
  });

  it('asks before overwriting; cancel does not save, confirm does', () => {
    saves = [sum('manual-1', '2026-01-01T00:00:00Z')];
    menus.show('paused');
    btn('saveGame').click();
    btn('slot-manual-1').click();
    expect(api.saves.saveNow).not.toHaveBeenCalled();
    btn('cancelOverwrite').click();
    expect(api.saves.saveNow).not.toHaveBeenCalled();
    btn('slot-manual-1').click();
    btn('confirmOverwrite').click();
    expect(api.saves.saveNow).toHaveBeenCalledWith('manual-1');
  });

  it('Esc in the slot list goes back instead of resuming', () => {
    menus.show('paused');
    btn('saveGame').click();
    key('Escape');
    expect(api.resume).not.toHaveBeenCalled();
    expect(host.querySelector('[data-action="resume"]')).not.toBeNull();
  });

  it('reports a failed save', () => {
    (api.saves.saveNow as ReturnType<typeof vi.fn>).mockReturnValue({ ok: false, reason: 'quota' });
    menus.show('paused');
    btn('saveGame').click();
    btn('slot-manual-1').click();
    expect(host.textContent).toContain('Saving failed');
  });

  it('quit to menu', () => {
    menus.show('paused');
    btn('quitToMenu').click();
    expect(api.quitToMenu).toHaveBeenCalled();
  });
});

describe('day summary', () => {
  it('shows stats and dispatches startNextDay', () => {
    const stats = { treated: 9, died: 0, walkedOut: 2, income: 3000, costs: 2500, avgWaitMin: 30, arrived: 11, seen: 9, seenInTime: 8 };
    menus.show('daySummary', { day: 5, stats, fundsAfter: 8000, rank: 3, prevRank: 5 });
    expect(host.textContent).toContain('Day 5 summary');
    expect(host.querySelector('[data-row="net"]')?.textContent).toContain('€500');
    expect(host.querySelector('[data-row="rank"]')?.textContent).toContain('up 2');
    expect(host.querySelector('[data-row="playTime"]')?.textContent).toContain('2 h');
    btn('nextDay').click();
    expect(api.dispatch).toHaveBeenCalledWith({ type: 'startNextDay' });
  });
});

describe('game over', () => {
  it('load autosave disabled without one, working with one; retry reuses seed', () => {
    menus.show('gameOver', { cause: 'debt', day: 8, rank: 4, seed: 5, hospitalName: 'Oulu' });
    expect(host.textContent).toContain('too deep into debt');
    expect(btn('loadAutosave').disabled).toBe(true);
    btn('retry').click();
    expect(api.newGame).toHaveBeenCalledWith({ seed: 5, hospitalName: 'Oulu' });
    saves = [sum('auto-1', '2026-01-01T00:00:00Z'), sum('manual-1', '2026-02-01T00:00:00Z')];
    menus.show('gameOver', { cause: 'strain' });
    btn('loadAutosave').click();
    expect(api.saves.load).toHaveBeenCalledWith('auto-1');
  });
});

describe('victory', () => {
  const entry = (rank: number, name: string, isPlayer = false): LeagueEntry => ({
    id: name, name, isPlayer, rank, prevRank: rank, score: 90 - rank, metrics: {} as LeagueEntry['metrics'], color: '#777777',
  });
  it('lists the league, stats and continues endless', () => {
    menus.show('victory', { day: 40, roundsAtTop: 3, league: [entry(2, 'Rival'), entry(1, 'Meilahti', true)] });
    const rows = [...host.querySelectorAll('tr[data-rank]')];
    expect(rows.map((r) => r.getAttribute('data-rank'))).toEqual(['1', '2']);
    expect(rows[0]?.textContent).toContain('(you)');
    expect(host.querySelector('[data-stat="playTime"]')?.textContent).toContain('2 h');
    expect(host.querySelector('[data-stat="rounds"]')?.textContent).toContain('3');
    btn('continueEndless').click();
    expect(api.dispatch).toHaveBeenCalledWith({ type: 'continueEndless' });
    menus.show('victory', { day: 1, roundsAtTop: 1, league: [] });
    btn('quitToMenu').click();
    expect(api.quitToMenu).toHaveBeenCalled();
  });

  it('clear removes the modal and releases the trap', () => {
    menus.show('victory', { day: 1, roundsAtTop: 1, league: [] });
    menus.show(null);
    expect(host.querySelector('.menu-modal')).toBeNull();
    expect(menus.screen).toBeNull();
  });
});

describe('strings', () => {
  it('every key used exists in both languages', () => {
    const warn = vi.fn();
    for (const lang of ['en', 'fi'] as const) {
      const i = createI18n({ navigatorLanguage: lang, warn });
      const m = new MenuScreens(document, host, { api, t: i.t, lang: () => i.lang, setLang: () => undefined });
      const stats = { treated: 1, died: 1, walkedOut: 1, income: 1, costs: 1, avgWaitMin: 1, arrived: 1, seen: 1, seenInTime: 1 };
      saves = [sum('auto-0', '2026-01-01T00:00:00Z'), sum('manual-1', '2026-01-01T00:00:00Z')];
      for (const [s, d] of [['menu'], ['paused'], ['daySummary', { day: 1, stats, fundsAfter: 1, rank: 1, prevRank: 2 }],
        ['gameOver', { cause: 'strain' }], ['gameOver', { cause: 'debt' }], ['victory', { day: 1, roundsAtTop: 1, league: [] }]] as const) {
        m.show(s, d);
      }
      m.show('paused');
      (host.querySelector('[data-action="saveGame"]') as HTMLElement).click();
      (host.querySelector('[data-action="slot-manual-1"]') as HTMLElement).click();
      m.dispose();
    }
    expect(warn).not.toHaveBeenCalled();
  });
});
