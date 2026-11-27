// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { StorageSettings } from '../../src/app/settings';
import { loadBundledConfig } from '../../src/app/configSource';
import { NullAudio } from '../../src/audio';
import type { IRenderer, SimEvent } from '../../src/engine/contracts';
import { simFactory } from '../../src/gameplay/sim';
import { LocalSaveStore, MemoryStorage } from '../../src/engine/save';
import { DomUi } from '../../src/ui';

class FakeBus<T> { private hs: ((e: T) => void)[] = []; on(h: (e: T) => void) { this.hs.push(h); return () => { this.hs = this.hs.filter((x) => x !== h); }; } emit(e: T) { this.hs.forEach((h) => h(e)); } }

function fakeRenderer() {
  const calls = { render: 0, disposed: 0, translator: 0, events: [] as SimEvent[] };
  const r: IRenderer = {
    init: async () => undefined,
    setTranslator: () => { calls.translator++; },
    render: () => { calls.render++; },
    setSelection: () => undefined,
    onPick: new FakeBus() as IRenderer['onPick'],
    handleEvent: (e) => { calls.events.push(e); },
    resetCamera: () => undefined,
    resize: () => undefined,
    dispose: () => { calls.disposed++; },
  };
  return { r, calls };
}

let app: App;
let calls: ReturnType<typeof fakeRenderer>['calls'];
let host: HTMLElement;

async function make(autostart: boolean): Promise<void> {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  host = document.createElement('div');
  document.body.append(host);
  const { config, contentHash } = loadBundledConfig();
  const fr = fakeRenderer();
  calls = fr.calls;
  const ui = new DomUi({ search: '?lang=en', navigatorLanguage: 'en' });
  app = new App({
    config, contentHash, seed: 7, seedFixed: true, settings: new StorageSettings(null), ui, renderer: fr.r, audio: new NullAudio(), host,
    factory: simFactory, store: new LocalSaveStore(new MemoryStorage()),
  });
  await app.start(autostart);
}

beforeEach(() => { document.body.textContent = ''; });
afterEach(() => { app?.dispose(); vi.unstubAllGlobals(); });

describe('App wiring', () => {
  it('boots to the main menu with the seed shown and the hook exposed', async () => {
    await make(false);
    expect(app.sm.state).toBe('MainMenu');
    expect(host.querySelector('[data-slot="overlay"]')?.getAttribute('data-screen')).toBe('menu');
    expect(host.querySelector('[data-menu="menu"]')).not.toBeNull();
    const g = app.debugHook();
    expect(g.seed).toBe(7);
    expect(g.snapshot().tick).toBe(0);
  });

  it('autostart goes straight to Playing', async () => {
    await make(true);
    expect(app.sm.state).toBe('Playing');
    expect(host.querySelector('[data-slot="overlay"]')?.hasAttribute('data-screen')).toBe(false);
  });

  it('stepTicks steps the sim synchronously, starting a game from the menu, and renders', async () => {
    await make(false);
    const g = app.debugHook();
    g.stepTicks(600);
    expect(app.sm.state).toBe('Playing');
    expect(g.snapshot().tick).toBe(600);
    expect(calls.render).toBeGreaterThan(0);
    expect(host.querySelector('.clock')?.textContent).not.toBe('');
  });

  it('is deterministic for a seed: two debug hooks agree', async () => {
    await make(true);
    app.debugHook().stepTicks(300);
    const a = JSON.stringify(app.debugHook().snapshot().funds) + app.debugHook().sim.serialize();
    app.dispose();
    await make(true);
    app.debugHook().stepTicks(300);
    expect(JSON.stringify(app.debugHook().snapshot().funds) + app.debugHook().sim.serialize()).toBe(a);
  });

  it('pauses with the menu action and resumes', async () => {
    await make(true);
    app.onAction({ type: 'menu' });
    expect(app.sm.state).toBe('Paused');
    expect(app.loop.getSpeed()).toBe(0);
    app.onAction({ type: 'menu' });
    expect(app.sm.state).toBe('Playing');
    expect(app.loop.getSpeed()).toBe(1);
  });

  it('day end shows the day summary and resumes with the button', async () => {
    await make(true);
    app.debugHook().stepTicks(4800);
    expect(app.sm.state).toBe('DaySummary');
    expect(app.loop.getSpeed()).toBe(0);
    host.querySelector<HTMLButtonElement>('[data-action="nextDay"]')?.click();
    expect(app.sm.state).toBe('Playing');
    expect(app.loop.getSpeed()).toBe(1);
  });

  it('speed commands from the UI reach the loop and the sim', async () => {
    await make(true);
    const r = app.debugHook();
    host.ownerDocument.dispatchEvent(new KeyboardEvent('keydown', { key: '3' }));
    expect(app.loop.getSpeed()).toBe(4);
    r.stepTicks(1); // renders once, so the UI knows the speed
    host.ownerDocument.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(app.loop.getSpeed()).toBe(0);
    r.stepTicks(1);
    expect(r.snapshot().speed).toBe(0);
  });

  it('quit to menu creates a fresh sim; dispose releases the renderer', async () => {
    await make(true);
    app.debugHook().stepTicks(10);
    app.quitToMenu();
    expect(app.sm.state).toBe('MainMenu');
    expect(app.debugHook().snapshot().tick).toBe(0);
    app.dispose();
    expect(calls.disposed).toBe(1);
    expect(host.querySelector('.ui-root')).toBeNull();
  });

  it('forwards sim events to the renderer', async () => {
    await make(true);
    app.debugHook().stepTicks(4800);
    expect(calls.events.length).toBeGreaterThan(0);
  });
});
