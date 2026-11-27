/**
 * Composition root object: owns the loop, simulation, renderer, UI, audio, saves and the game state machine.
 * Each loop step runs sim.step(); each frame renders the snapshot and updates the DOM UI.
 * Speed: the app owns the loop speed (`playerSpeed`), and every setSpeed command is forwarded to the sim too
 * so the snapshot and saves agree. The loop is held at 0 outside the Playing state.
 * Day flow: the sim auto-pauses at a day end (awaitingNextDay); the app shows DaySummary, and "Next day"
 * dispatches startNextDay, steps once to apply it, then re-applies the player's speed.
 */
import type {
  Command, CommandResult, GameConfig, IAudio, IRenderer, ISaveStore, ISettings, ISimulation, Lang, MarketSnapshot, Selection, SimEvent,
  SimFactory, Speed, UiApi, UiScreen, WorldSnapshot, DayStats,
} from '../engine/contracts';
import { GameLoop, type StateMachine } from '../engine/core';
import { getSlot, type DomUi, type UiAction } from '../ui';
import { MenuScreens } from '../ui/menus';
import { LeagueUi } from '../ui/league';
import { mountHud, type Hud } from '../ui/hud';
import { mountPanels, panelCostsFromConfig, type Panels } from '../ui/panels';
import { createGameStateMachine, mergePending, screenForState, stateForEvent, type GameState } from './states/gameState';
import { randomSeed } from './query';
import { AUTOSAVE_INTERVAL_MIN, SaveHooks } from './saveHooks';

/** Everything the app needs, constructed by src/main.ts (the only file that imports all layers). */
export interface AppDeps {
  config: GameConfig;
  contentHash: string;
  /** seed for the first game */
  seed: number;
  /** true when the seed was given with ?seed= (kept for every new game) */
  seedFixed: boolean;
  settings: ISettings;
  ui: DomUi;
  renderer: IRenderer;
  audio: IAudio;
  /** where the UI is mounted */
  host: HTMLElement;
  /** create/restore simulations (simFactory) */
  factory: SimFactory;
  /** save slots (LocalSaveStore) */
  store: ISaveStore;
  /** wall clock in ms for save timestamps (default Date.now) */
  now?: () => number;
  /** reads renderer perf stats for the debug hook */
  renderStats?: () => unknown;
}

/** The debug hook on window.__game (also in production builds, used by the smoke test). */
export interface GameDebugHook {
  readonly sim: ISimulation;
  readonly seed: number;
  readonly state: GameState;
  readonly contentHash: string;
  /** Advance exactly n sim ticks synchronously (starts a new game first when in the main menu), then render once. */
  stepTicks(n: number): void;
  snapshot(): WorldSnapshot;
  dispatch(cmd: Command): CommandResult;
  /** Renderer perf stats (fps, draw calls) or null. */
  renderStats(): unknown;
  /** Real minutes played so far. */
  playTimeMin(): number;
}

interface DayEndInfo { day: number; stats: DayStats; fundsAfter: number }

export class App {
  readonly sm: StateMachine<GameState> = createGameStateMachine();
  readonly loop: GameLoop;
  private sim: ISimulation;
  private seed: number;
  private playerSpeed: Speed = 1;
  private pending: GameState | null = null;
  private simUnsub: (() => void) | null = null;
  private playMs = 0;
  private sinceAutosaveMs = 0;
  private shownSrc: WorldSnapshot | null = null;
  private shownSpeed: Speed = 1;
  private shown: WorldSnapshot | null = null;
  private lastMarket: MarketSnapshot | null = null;
  private lastDayEnd: DayEndInfo | null = null;
  private prevRank: number | null = null;
  private deferredSummary: DayEndInfo | null = null;
  private wantAutosave = false;
  private milestoneTier = 0;
  private won: { day: number } | null = null;
  private readonly menus: MenuScreens;
  private readonly league: LeagueUi;
  private readonly panels: Panels;
  private readonly hud: Hud;
  private readonly saves: SaveHooks;
  private readonly teardown: (() => void)[] = [];
  private disposed = false;

  constructor(private readonly d: AppDeps) {
    this.seed = d.seed;
    this.loop = new GameLoop({ tickSec: d.config.sim.tickSec });
    this.saves = new SaveHooks({
      store: d.store, config: d.config, contentHash: d.contentHash, factory: d.factory, now: d.now ?? (() => Date.now()),
    });
    // mount first: it applies the saved language, which the default hospital name depends on
    const { ui } = d;
    ui.mount(d.host, this.uiApi());
    this.sim = this.makeSim(this.seed);
    this.bindSim();

    const api = this.uiApi();
    this.menus = new MenuScreens(d.host.ownerDocument, ui.slot('overlay'), {
      api, t: ui.t, lang: () => ui.lang, setLang: (l) => this.setLang(l), onClosed: () => this.focusCanvas(),
    });
    this.panels = mountPanels({
      left: ui.slot('leftPanel'), right: ui.slot('rightPanel'), api, t: ui.t, getLang: () => ui.lang,
      onLanguageChange: ui.onLanguageChange, costs: panelCostsFromConfig(d.config),
    });
    this.league = new LeagueUi({
      doc: d.host.ownerDocument, badgeHost: getSlot(ui.slot('topBar'), 'rankBadge'), overlayHost: ui.slot('overlay'), t: ui.t,
    });
    this.hud = mountHud({
      topBar: ui.slot('topBar'), bottomLog: ui.slot('bottomLog'), t: ui.t, getLang: () => ui.lang,
      onLanguageChange: ui.onLanguageChange, api: { playTimeMin: () => this.playMs / 60000 },
    });
  }

  /** Attach the renderer (needs the UI mounted first so the canvas host has a size) and start the loop. */
  async start(autostart: boolean): Promise<void> {
    const { ui, renderer, audio, host } = this.d;
    await renderer.init(ui.canvasHost, this.d.config, ui.t);
    if (this.disposed) { renderer.dispose(); return; }

    const ro = new ResizeObserver(() => {
      const r = ui.canvasHost;
      if (r.clientWidth > 0 && r.clientHeight > 0) renderer.resize(r.clientWidth, r.clientHeight);
    });
    ro.observe(ui.canvasHost);
    this.teardown.push(() => ro.disconnect());
    this.teardown.push(
      ui.onLanguageChange.on(() => {
        renderer.setTranslator(ui.t);
        this.league.setTranslate(ui.t, ui.lang);
        this.menus.refresh();
      }),
      renderer.onPick.on((sel) => this.select(sel)),
    );
    const doc = host.ownerDocument;
    const onClick = (e: Event): void => {
      if ((e.target as Element | null)?.closest?.('button')) audio.play('click');
    };
    const onHide = (): void => { if (doc.visibilityState === 'hidden') this.autosaveIfActive(); };
    doc.addEventListener('click', onClick);
    doc.addEventListener('visibilitychange', onHide);
    this.teardown.push(() => { doc.removeEventListener('click', onClick); doc.removeEventListener('visibilitychange', onHide); });

    this.loop.onStep(() => this.onStep());
    this.loop.onRender((alpha, dt) => this.onRender(alpha, dt));

    this.sm.onChange((to, from) => this.onStateChange(to, from));
    this.sm.transition('MainMenu');
    if (autostart) this.newGame();
    this.loop.start();
  }

  /** Stop everything and release GPU, DOM and listeners. Safe to call twice. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.simUnsub?.();
    for (const f of this.teardown.splice(0)) f();
    this.menus.dispose();
    this.league.dispose();
    this.panels.dispose();
    this.hud.dispose();
    this.d.renderer.dispose();
    this.d.ui.dispose();
  }

  /** Debug hook object for window.__game. */
  debugHook(): GameDebugHook {
    const app = this;
    return {
      get sim() { return app.sim; },
      get seed() { return app.seed; },
      get state() { return app.sm.state; },
      contentHash: this.d.contentHash,
      stepTicks: (n) => app.stepTicks(n),
      snapshot: () => app.sim.getSnapshot(),
      dispatch: (cmd) => app.uiApi().dispatch(cmd),
      renderStats: () => app.d.renderStats?.() ?? null,
      playTimeMin: () => app.playMs / 60000,
    };
  }

  // ---- game flow -------------------------------------------------------------------------------

  /** Start a new game (from the main menu or game over) with the current seed. */
  newGame(opts?: { seed?: number; hospitalName?: string }): void {
    const s = this.sm.state;
    if (s !== 'MainMenu' && s !== 'GameOver') return;
    if (opts?.seed !== undefined) this.seed = opts.seed >>> 0;
    else if (s === 'GameOver') this.seed = this.d.seedFixed ? this.seed : randomSeed();
    this.replaceSim(this.makeSim(this.seed, opts?.hospitalName));
    this.playMs = 0;
    this.sinceAutosaveMs = 0;
    this.sm.transition('Playing');
  }

  /** Leave Paused, DaySummary or Victory back to Playing. */
  resume(): void {
    if (this.sm.state === 'Paused' || this.sm.state === 'DaySummary' || this.sm.state === 'Victory') this.sm.transition('Playing');
  }

  /** Back to the main menu with a fresh background hospital and (unless ?seed= was given) a new seed. */
  quitToMenu(): void {
    if (!this.sm.can('MainMenu')) return;
    if (!this.d.seedFixed) this.seed = randomSeed();
    this.replaceSim(this.makeSim(this.seed));
    this.sm.transition('MainMenu');
  }

  /** Load a save slot (from the menu, Paused or Game over). Returns false when it cannot be loaded. */
  loadSlot(slot: Parameters<SaveHooks['load']>[0]): boolean {
    const s = this.sm.state;
    if (s !== 'MainMenu' && s !== 'Paused' && s !== 'GameOver') return false;
    const r = this.saves.load(slot);
    if (!r.ok) { console.warn(`load ${slot} failed: ${r.reason}`); return false; }
    for (const w of r.warnings) console.warn(w);
    this.replaceSim(r.sim);
    this.seed = r.sim.getSnapshot().seed;
    this.playMs = r.playTimeMin * 60000;
    this.sinceAutosaveMs = 0;
    this.sm.transition('Playing');
    const snap = r.sim.getSnapshot();
    if (snap.awaitingNextDay) {
      const day = Math.max(1, snap.time.day - 1);
      this.lastDayEnd = { day, stats: snap.day, fundsAfter: snap.funds };
      this.sm.transition('DaySummary');
    } else if (snap.status === 'won') {
      this.won = { day: snap.time.day };
      this.sm.transition('Victory');
    }
    return true;
  }

  private nextDay(): CommandResult {
    if (this.sm.state !== 'DaySummary') return { ok: false, reason: 'invalidState' };
    const r = this.sim.dispatch({ type: 'startNextDay' });
    if (r.ok) {
      this.sim.step(); // the command is applied on the next step
      if (this.playerSpeed === 0) this.playerSpeed = 1;
      if (this.sim.getSnapshot().speed !== this.playerSpeed) this.sim.dispatch({ type: 'setSpeed', speed: this.playerSpeed });
    }
    this.resume();
    return r;
  }

  private continueEndless(): CommandResult {
    if (this.sm.state !== 'Victory') return { ok: false, reason: 'invalidState' };
    const r = this.sim.dispatch({ type: 'continueEndless' });
    if (r.ok) this.sim.step();
    this.resume();
    const def = this.deferredSummary;
    this.deferredSummary = null;
    if (def && (this.sm.state as GameState) === 'Playing') { this.lastDayEnd = def; this.sm.transition('DaySummary'); }
    return r;
  }

  private togglePauseScreen(): void {
    if (this.menus.screen !== null && this.sm.state !== 'Paused') return;
    if (this.sm.state === 'Playing') this.sm.transition('Paused');
    else if (this.sm.state === 'Paused') this.sm.transition('Playing');
  }

  private makeSim(seed: number, hospitalName?: string): ISimulation {
    return this.d.factory.create(this.d.config, seed, { hospitalName: hospitalName ?? this.d.ui.t('common.defaultHospitalName') });
  }

  private replaceSim(sim: ISimulation): void {
    this.sim = sim;
    this.bindSim();
    this.pending = null;
    this.shownSrc = null;
    this.lastMarket = null;
    this.lastDayEnd = null;
    this.deferredSummary = null;
    this.won = null;
    this.prevRank = null;
    this.wantAutosave = false;
    this.milestoneTier = 0;
    this.hud.log.clear();
    this.select(null);
  }

  /** Subscribe to the current sim's events (dropping the previous subscription) and read its speed. */
  private bindSim(): void {
    this.simUnsub?.();
    this.simUnsub = this.sim.events.on((e) => this.onSimEvent(e));
    const snap = this.sim.getSnapshot();
    this.playerSpeed = snap.speed === 0 && snap.awaitingNextDay ? 1 : snap.speed;
  }

  private onSimEvent(e: SimEvent): void {
    this.d.audio.handleEvent(e);
    this.d.renderer.handleEvent(e);
    this.hud.handleEvent(e);
    const target = stateForEvent(e);
    if (target) this.pending = mergePending(this.pending, target);
    switch (e.type) {
      case 'dayEnded': this.lastDayEnd = { day: e.day, stats: e.stats, fundsAfter: e.fundsAfter }; this.wantAutosave = true; break;
      case 'won': this.won = { day: e.day }; break;
      case 'tierUnlocked': this.milestoneTier = Math.max(this.milestoneTier, e.tier); break;
      default: break;
    }
  }

  /** Apply a state change requested by events during the last step(s), and write the saves that were requested. */
  private applyPending(): void {
    const p = this.pending;
    this.pending = null;
    const snap = this.sim.getSnapshot();
    if (snap.status !== 'collapsed' && snap.status !== 'won') {
      if (this.wantAutosave) { this.wantAutosave = false; this.doSave(() => this.saves.autosave(this.sim, this.playMs / 60000)); }
      if (this.milestoneTier > 0) {
        const tier = this.milestoneTier;
        this.milestoneTier = 0;
        this.doSave(() => this.saves.milestone(this.sim, this.playMs / 60000, tier));
      }
    } else { this.wantAutosave = false; this.milestoneTier = 0; }
    if (p && this.sm.state === 'Playing' && this.sm.can(p)) {
      if (p === 'Victory' && this.lastDayEnd) this.deferredSummary = this.lastDayEnd; // winning day's summary comes after Victory
      this.sm.transition(p);
    }
  }

  private doSave(f: () => { ok: boolean }): boolean {
    const r = f();
    if (r.ok) this.hud.notify('saved', { day: this.sim.getSnapshot().time.day });
    return r.ok;
  }

  private autosaveIfActive(): void {
    const s = this.sm.state;
    if (s === 'Playing' || s === 'Paused') this.doSave(() => this.saves.autosave(this.sim, this.playMs / 60000));
  }

  private screenData(screen: UiScreen): unknown {
    const snap = this.sim.getSnapshot();
    const rank = snap.market.playerRank;
    switch (screen) {
      case 'daySummary': {
        const e = this.lastDayEnd ?? { day: Math.max(1, snap.time.day - 1), stats: snap.day, fundsAfter: snap.funds };
        const data = { day: e.day, stats: e.stats, fundsAfter: e.fundsAfter, rank, prevRank: this.prevRank };
        this.prevRank = rank;
        return data;
      }
      case 'gameOver':
        return { cause: snap.collapseCause ?? 'strain', day: snap.time.day, stats: snap.day, rank, seed: this.seed, hospitalName: snap.hospitalName };
      case 'victory':
        return { day: this.won?.day ?? snap.time.day, league: snap.market.league, roundsAtTop: snap.market.roundsAtTop };
      default: return undefined;
    }
  }

  private onStateChange(to: GameState, _from: GameState): void {
    this.applyLoopSpeed();
    const screen = screenForState(to);
    if (screen) this.league.close();
    this.menus.show(screen, screen ? this.screenData(screen) : undefined);
    this.d.ui.showScreen(screen);
    if (!screen) this.focusCanvas();
  }

  private focusCanvas(): void {
    try { this.d.ui.canvasHost.focus({ preventScroll: true }); } catch { /* not mounted */ }
  }

  private applyLoopSpeed(): void {
    this.loop.setSpeed(this.sm.state === 'Playing' ? this.playerSpeed : 0);
  }

  // ---- frame callbacks -------------------------------------------------------------------------

  private onStep(): void {
    if (this.sm.state !== 'Playing') return;
    this.sim.step();
    this.applyPending();
  }

  private onRender(alpha: number, dt: number): void {
    if (this.sm.state === 'Playing') {
      const ms = dt * 1000;
      this.playMs += ms;
      this.sinceAutosaveMs += ms;
      if (this.sinceAutosaveMs >= AUTOSAVE_INTERVAL_MIN * 60000) {
        this.sinceAutosaveMs = 0;
        this.autosaveIfActive();
      }
    }
    this.renderFrame(alpha, dt);
  }

  private renderFrame(alpha: number, dt: number): void {
    const snap = this.displaySnapshot();
    this.d.renderer.render(snap, alpha, dt);
    this.d.ui.update(snap);
    this.panels.update(snap);
    this.hud.update(snap);
    if (snap.market !== this.lastMarket) { this.lastMarket = snap.market; this.league.update(snap.market); }
  }

  /** The sim snapshot, with `speed` overridden by the player's speed while the sim has not yet applied the command (loop paused). */
  private displaySnapshot(): WorldSnapshot {
    const src = this.sim.getSnapshot();
    if (src.speed === this.playerSpeed) return src;
    if (this.shownSrc !== src || this.shownSpeed !== this.playerSpeed || !this.shown) {
      this.shownSrc = src;
      this.shownSpeed = this.playerSpeed;
      this.shown = { ...src, speed: this.playerSpeed };
    }
    return this.shown;
  }

  private stepTicks(n: number): void {
    if (this.sm.state === 'MainMenu') this.newGame();
    for (let i = 0; i < n; i++) {
      if (this.sm.state !== 'Playing') break; // a day end, collapse or win stops the scripted run
      this.sim.step();
      this.applyPending();
    }
    this.renderFrame(0, 0);
  }

  // ---- UI wiring -------------------------------------------------------------------------------

  private setLang(l: Lang): void {
    const btn = this.d.ui.slot('topBar').querySelector<HTMLButtonElement>(`.lang-btn[lang="${l}"]`);
    btn?.click(); // DomUi has no public setLang; the top bar button drives the i18n
  }

  /** Handles actions the UI shell cannot resolve alone. */
  onAction(a: UiAction): void {
    if (this.sm.state === 'Playing' && this.panels.handleAction(a)) return;
    switch (a.type) {
      case 'menu': this.togglePauseScreen(); break;
      case 'resetCamera': this.d.renderer.resetCamera(); break;
      case 'toggleLeague':
        if (this.menus.screen === null) this.league.toggle();
        break;
      default: break;
    }
  }

  private select(sel: Selection | null): void {
    this.d.renderer.setSelection(sel);
    this.d.ui.setSelection(sel);
    this.panels?.setSelection(sel);
  }

  private uiDispatch(cmd: Command): CommandResult {
    if (cmd.type === 'startNextDay') return this.nextDay();
    if (cmd.type === 'continueEndless') return this.continueEndless();
    if (this.sm.state !== 'Playing') return { ok: false, reason: 'invalidState' };
    const r = this.sim.dispatch(cmd);
    if (r.ok && cmd.type === 'setSpeed') {
      this.playerSpeed = cmd.speed;
      this.applyLoopSpeed();
    }
    return r;
  }

  private uiApi(): UiApi {
    const d = this.d;
    return {
      dispatch: (cmd) => this.uiDispatch(cmd),
      select: (sel) => this.select(sel),
      newGame: (opts) => this.newGame(opts),
      resume: () => this.resume(),
      quitToMenu: () => this.quitToMenu(),
      settings: d.settings,
      saves: {
        list: () => this.saves.list(),
        saveNow: (slot) => {
          const r = this.saves.save(slot, this.sim, this.playMs / 60000);
          if (r.ok) this.hud.notify('saved', { day: this.sim.getSnapshot().time.day });
          return r;
        },
        load: (slot) => this.loadSlot(slot),
        continueLatest: () => {
          const s = this.saves.newestLoadable();
          return s ? this.loadSlot(s.slot) : false;
        },
        delete: (slot) => this.saves.delete(slot),
        exportSlot: () => undefined,
        importFile: () => Promise.resolve(false),
      },
      playTimeMin: () => this.playMs / 60000,
    };
  }
}
