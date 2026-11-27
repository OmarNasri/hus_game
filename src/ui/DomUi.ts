/** DOM overlay UI. A view only: reads snapshots, sends intents through UiApi. */
import type { IUi, Lang, Selection, Translate, UiApi, UiScreen, WorldSnapshot, IEventBus, Speed } from '../engine/contracts';
import { createI18n, type I18n, type I18nOptions } from './i18n';
import { attachKeyboard, actionToCommand, startGamepadFocus, type UiAction } from './input';
import { el } from './shell/dom';
import { getSlot, SLOT_ATTR, SLOT_NAMES, type SlotName } from './shell/slots';
import { TopBar } from './shell/TopBar';
import './style/ui.css';

export interface DomUiOptions extends I18nOptions {
  /** Called for key actions the shell cannot resolve alone (menu, league, camera, admit, cycle). */
  onAction?: (a: UiAction) => void;
}

export class DomUi implements IUi {
  readonly t: Translate;
  readonly onLanguageChange: IEventBus<Lang>;
  private readonly i18n: I18n;
  private root: HTMLElement | null = null;
  private api: UiApi | null = null;
  private topBar: TopBar | null = null;
  private lastSnap: WorldSnapshot | null = null;
  private lastRunning: 1 | 2 | 4 = 1;
  private selection: Selection | null = null;
  private screen: UiScreen | null = null;
  private teardown: (() => void)[] = [];

  constructor(private readonly opts: DomUiOptions = {}) {
    this.i18n = createI18n({
      ...opts,
      navigatorLanguage: opts.navigatorLanguage ?? (typeof navigator !== 'undefined' ? navigator.language : undefined),
      search: opts.search ?? (typeof location !== 'undefined' ? location.search : ''),
    });
    this.t = this.i18n.t;
    this.onLanguageChange = this.i18n.onLanguageChange;
  }

  /** Current language. */
  get lang(): Lang { return this.i18n.lang; }

  /** Mount point of the game canvas (the app appends the renderer's canvas here). */
  get canvasHost(): HTMLElement {
    if (!this.root) throw new Error('DomUi not mounted');
    return getSlot(this.root, 'canvasHost');
  }

  /** Any shell slot, for other UI modules to mount into. */
  slot(name: SlotName): HTMLElement {
    if (!this.root) throw new Error('DomUi not mounted');
    return getSlot(this.root, name);
  }

  get selected(): Selection | null { return this.selection; }
  get currentScreen(): UiScreen | null { return this.screen; }

  mount(host: HTMLElement, api: UiApi): void {
    this.dispose();
    this.api = api;
    this.i18n.bindSettings(api.settings);
    const doc = host.ownerDocument;
    const root = el(doc, 'div', 'ui-root');
    const slots = {} as Record<SlotName, HTMLElement>;
    for (const name of SLOT_NAMES) {
      const tag = name === 'topBar' ? 'header' : name === 'canvasHost' ? 'main' : name === 'bottomLog' ? 'footer' : name === 'overlay' ? 'div' : 'aside';
      slots[name] = el(doc, tag, `slot slot-${name}`, { [SLOT_ATTR]: name });
      root.append(slots[name]);
    }
    slots.canvasHost.tabIndex = 0;
    host.append(root);
    this.root = root;
    doc.documentElement.lang = this.i18n.lang;

    this.topBar = new TopBar(doc, slots.topBar, this.t, this.i18n.lang, {
      onSpeed: (speed) => this.setSpeed(speed),
      onLang: (l) => this.i18n.setLang(l),
    });

    this.teardown.push(
      this.i18n.onLanguageChange.on((l) => {
        doc.documentElement.lang = l;
        this.topBar?.setLanguage(this.t, l);
      }),
      attachKeyboard(doc, (a) => this.handleAction(a)),
      startGamepadFocus(root, { onBack: () => this.handleAction({ type: 'menu' }), onPause: () => this.handleAction({ type: 'togglePause' }) }),
    );
  }

  update(snapshot: WorldSnapshot): void {
    this.lastSnap = snapshot;
    if (snapshot.speed !== 0 && (snapshot.speed === 1 || snapshot.speed === 2 || snapshot.speed === 4)) this.lastRunning = snapshot.speed;
    this.topBar?.update(snapshot);
  }

  setSelection(sel: Selection | null): void {
    this.selection = sel;
  }

  showScreen(screen: UiScreen | null, _data?: unknown): void {
    this.screen = screen;
    if (!this.root) return;
    const overlay = getSlot(this.root, 'overlay');
    if (screen) overlay.setAttribute('data-screen', screen);
    else overlay.removeAttribute('data-screen');
  }

  dispose(): void {
    for (const f of this.teardown.splice(0)) f();
    this.root?.remove();
    this.root = null;
    this.topBar = null;
    this.api = null;
  }

  private setSpeed(speed: Speed): void {
    this.api?.dispatch({ type: 'setSpeed', speed });
  }

  private handleAction(a: UiAction): void {
    const cmd = actionToCommand(a, this.lastSnap?.speed ?? 0, this.lastRunning);
    if (cmd) this.api?.dispatch(cmd);
    else this.opts.onAction?.(a);
  }
}
