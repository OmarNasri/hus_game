// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomUi } from '../../../../src/ui/DomUi';
import { SLOT_NAMES } from '../../../../src/ui/shell/slots';
import type { UiAction } from '../../../../src/ui/input';
import { key, mockApi, snap } from './helpers';

let host: HTMLElement;
let ui: DomUi;
beforeEach(() => {
  document.body.innerHTML = '';
  host = document.createElement('div');
  document.body.append(host);
  ui = new DomUi({ navigatorLanguage: 'en', search: '' });
});
afterEach(() => ui.dispose());

describe('DomUi (DOM)', () => {
  it('mount creates all slots', () => {
    ui.mount(host, mockApi().api);
    for (const n of SLOT_NAMES) expect(host.querySelectorAll(`[data-slot="${n}"]`).length).toBe(1);
    expect(host.querySelector('[data-slot="rankBadge"]')).not.toBeNull();
    expect(ui.canvasHost).toBe(host.querySelector('[data-slot="canvasHost"]'));
  });

  it('update renders the snapshot', () => {
    ui.mount(host, mockApi().api);
    ui.update(snap());
    const top = ui.slot('topBar');
    expect(top.querySelector('.hospital-name')?.textContent).toBe('Kaupunginsairaala');
    expect(top.querySelector('.day')?.textContent).toBe('Day 3');
    expect(top.querySelector('.clock')?.textContent).toBe('08:05');
  });

  it('language switch re-renders and sets document lang', () => {
    ui.mount(host, mockApi().api);
    ui.update(snap());
    expect(ui.slot('topBar').querySelector('.day')?.textContent).toBe('Day 3');
    ui.slot('topBar').querySelector<HTMLButtonElement>('.lang-btn[lang="fi"]')!.click();
    expect(ui.lang).toBe('fi');
    expect(ui.slot('topBar').querySelector('.day')?.textContent).toBe('Päivä 3');
    expect(document.documentElement.lang).toBe('fi');
  });

  it('showScreen toggles the overlay data-screen', () => {
    ui.mount(host, mockApi().api);
    const overlay = ui.slot('overlay');
    expect(overlay.hasAttribute('data-screen')).toBe(false);
    ui.showScreen('pause' as never);
    expect(overlay.getAttribute('data-screen')).toBe('pause');
    expect(ui.currentScreen).toBe('pause');
    ui.showScreen(null);
    expect(overlay.hasAttribute('data-screen')).toBe(false);
  });

  it('dispose removes nodes and listeners', () => {
    const onAction = vi.fn();
    ui = new DomUi({ navigatorLanguage: 'en', search: '', onAction });
    ui.mount(host, mockApi().api);
    ui.dispose();
    expect(host.querySelector('.ui-root')).toBeNull();
    key(document, 'Escape');
    expect(onAction).not.toHaveBeenCalled();
    expect(() => ui.slot('topBar')).toThrow();
  });

  it('zero DOM mutations for an identical snapshot', async () => {
    ui.mount(host, mockApi().api);
    ui.update(snap());
    const mo = new MutationObserver(() => {});
    mo.observe(host, { subtree: true, childList: true, attributes: true, characterData: true });
    ui.update(snap());
    ui.update(snap({ tick: 5 } as never));
    await Promise.resolve();
    expect(mo.takeRecords()).toHaveLength(0);
    mo.disconnect();
  });

  it('Esc, A and F keydowns reach onAction', () => {
    const got: UiAction[] = [];
    ui = new DomUi({ navigatorLanguage: 'en', search: '', onAction: (a) => got.push(a) });
    ui.mount(host, mockApi().api);
    key(document.body, 'Escape');
    key(document.body, 'a');
    key(document.body, 'f');
    expect(got.map((a) => a.type)).toEqual(['menu', 'admit', 'resetCamera']);
  });

  it('speed-button click dispatches setSpeed', () => {
    const { api, dispatch } = mockApi();
    ui.mount(host, api);
    ui.update(snap({ speed: 1 }));
    [...ui.slot('topBar').querySelectorAll<HTMLButtonElement>('.speed-btn')][3]!.click();
    expect(dispatch).toHaveBeenCalledWith({ type: 'setSpeed', speed: 4 });
  });

  it('Space and digit keys dispatch setSpeed commands instead of onAction', () => {
    const onAction = vi.fn();
    ui = new DomUi({ navigatorLanguage: 'en', search: '', onAction });
    const { api, dispatch } = mockApi();
    ui.mount(host, api);
    ui.update(snap({ speed: 1 }));
    key(document.body, ' ');
    key(document.body, '3');
    expect(dispatch.mock.calls.map((c) => c[0])).toEqual([{ type: 'setSpeed', speed: 0 }, { type: 'setSpeed', speed: 4 }]);
    expect(onAction).not.toHaveBeenCalled();
  });
});
