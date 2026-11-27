/**
 * Composition root: the only file allowed to import from every layer.
 * Loads config, builds sim, renderer, UI and audio, and hands them to the App.
 */
import { loadBundledConfig } from './app/configSource';
import { App } from './app/App';
import { parseQuery, randomSeed } from './app/query';
import { StorageSettings } from './app/settings';
import { NullAudio, WebAudioManager } from './audio';
import type { IAudio } from './engine/contracts';
import { ConfigError } from './engine/config';
import { simFactory } from './gameplay/sim';
import { LocalSaveStore, getLocalStorage } from './engine/save';
import { PixiRenderer } from './graphics';
import { DomUi } from './ui';

declare global {
  interface Window {
    /** Debug hook for smoke tests and the console; present in production builds too. */
    __game?: ReturnType<App['debugHook']>;
  }
}

function showFatal(host: HTMLElement, err: unknown): void {
  const msg = err instanceof ConfigError || err instanceof Error ? err.message : String(err);
  host.textContent = '';
  const pre = host.ownerDocument.createElement('pre');
  pre.style.cssText = 'color:#ffb4a9;padding:1rem;white-space:pre-wrap';
  pre.textContent = `Failed to start: ${msg}`;
  host.append(pre);
}

async function boot(): Promise<App | null> {
  const host = document.getElementById('app');
  if (!host) throw new Error('#app element not found');
  try {
    const query = parseQuery(location.search);
    const { config, contentHash, warnings } = loadBundledConfig();
    for (const w of warnings) console.warn(w);

    const settings = new StorageSettings();
    const audio: IAudio = query.headless ? new NullAudio() : new WebAudioManager({ settings });
    const ui = new DomUi({ search: location.search, onAction: (a) => app.onAction(a) }); // keys fire only after app exists
    const renderer = new PixiRenderer();
    const app = new App({
      config, contentHash,
      seed: query.seed ?? randomSeed(), seedFixed: query.seed !== null,
      settings, ui, renderer, audio, host,
      factory: simFactory, store: new LocalSaveStore(getLocalStorage()),
      renderStats: () => renderer.getRenderStats(),
    });
    if (audio instanceof WebAudioManager) {
      const detach = audio.attachUnlockListeners();
      import.meta.hot?.dispose(detach);
    }
    window.__game = app.debugHook();
    await app.start(query.autostart);
    return app;
  } catch (err) {
    console.error(err);
    showFatal(host, err);
    return null;
  }
}

const booted = boot();

// Dev server hot reload: tear down so a second Pixi app and a second UI are not stacked.
import.meta.hot?.dispose(() => {
  void booted.then((app) => app?.dispose());
  delete window.__game;
});
