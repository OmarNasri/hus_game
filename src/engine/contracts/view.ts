/** Renderer, UI, audio and settings interfaces. Screen/iso concepts live here and in RenderConfig only. */
import type { Command, CommandResult } from './commands';
import type { GameConfig } from './config';
import type { IEventBus, SimEvent } from './events';
import type { SaveSlotId, SaveSummary, SaveWriteResult } from './save';
import type { WorldSnapshot } from './snapshot';
import type { EntityId, Lang, Translate } from './types';

/** Current selection: a patient or staff member by id, or a slot by id. */
export type Selection = { kind: 'patient' | 'staff'; id: EntityId } | { kind: 'slot'; id: string };

/**
 * Isometric renderer. Reads snapshots only, never mutates the sim.
 * Pure iso helpers in graphics/iso (signatures fixed in ARCHITECTURE.md section 5):
 * worldToScreen(p:{x,y,z?}, r:IsoParams), screenToWorld(p:{x,y}, r:IsoParams), depthKey(p, kindOrder, id), tileAtScreen(p, r, planBounds).
 */
export interface IRenderer {
  init(host: HTMLElement, config: GameConfig, t: Translate): Promise<void>;
  /** Called again on language change; relabels room names. */
  setTranslator(t: Translate): void;
  /** alpha 0..1 interpolation fraction between ticks; frameDtSec in real seconds. */
  render(snapshot: WorldSnapshot, alpha: number, frameDtSec: number): void;
  setSelection(sel: Selection | null): void;
  /** Click on patient/staff/slot in the iso view (picking uses depth order). */
  readonly onPick: IEventBus<Selection | null>;
  /** VFX hooks. */
  handleEvent(e: SimEvent): void;
  /** Fit plan to host (hotkey F). Pan/zoom are handled inside the renderer. */
  resetCamera(): void;
  /** w and h in CSS pixels. */
  resize(w: number, h: number): void;
  dispose(): void;
}

/** Screens the UI can show. */
export type UiScreen = 'menu' | 'paused' | 'daySummary' | 'gameOver' | 'victory';

/** DOM overlay UI. */
export interface IUi {
  /** Current-language translator; the app passes it to the renderer. */
  readonly t: Translate;
  /** App calls renderer.setTranslator(ui.t) on change. */
  readonly onLanguageChange: IEventBus<Lang>;
  mount(host: HTMLElement, api: UiApi): void;
  /** Called each render frame. */
  update(snapshot: WorldSnapshot): void;
  setSelection(sel: Selection | null): void;
  showScreen(screen: UiScreen | null, data?: unknown): void;
  dispose(): void;
}

/** What the UI may call on the app. */
export interface UiApi {
  dispatch(cmd: Command): CommandResult;
  select(sel: Selection | null): void;
  newGame(opts?: { seed?: number; hospitalName?: string }): void;
  resume(): void;
  quitToMenu(): void;
  settings: ISettings;
  saves: {
    list(): SaveSummary[];
    saveNow(slot: SaveSlotId): SaveWriteResult;
    load(slot: SaveSlotId): boolean;
    continueLatest(): boolean;
    delete(slot: SaveSlotId): void;
    /** Export/import: M2. */
    exportSlot(slot: SaveSlotId): void;
    importFile(file: File, slot: SaveSlotId): Promise<boolean>;
  };
  /** Real minutes spent in Playing state, across sessions. */
  playTimeMin(): number;
}

/** Audio manager. */
export interface IAudio {
  /** Call from a user gesture to unlock WebAudio. */
  unlock(): void;
  handleEvent(e: SimEvent): void;
  play(cue: AudioCue): void;
  /** v in 0..1 */
  setVolume(bus: 'master' | 'sfx' | 'music', v: number): void;
}

/** Synthesised sound cue ids. */
export type AudioCue = 'click' | 'arrival' | 'alarm' | 'discharge' | 'death' | 'suppliesLow' | 'collapse' | 'rankUp' | 'rankDown' | 'victory';

/** Persistent settings. Keys include 'lang' (Lang) and 'vol.master' | 'vol.sfx' | 'vol.music' (0..1). */
export interface ISettings {
  get<T>(key: string, fallback: T): T;
  set<T>(key: string, v: T): void;
}
