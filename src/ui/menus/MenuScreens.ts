/**
 * Menu screens (main menu, pause, day summary, game over, victory) rendered into the overlay slot.
 * A view: every action is an intent sent through UiApi; no game rules here.
 */
import type { CollapseCause, DayStats, Lang, LeagueEntry, SaveSlotId, Translate, UiApi, UiScreen } from '../../engine/contracts';
import { formatDuration, formatNumber } from '../i18n/format';
import { el } from '../shell/dom';
import { trapFocus } from './focusTrap';
import { ensureMenuStyles } from './menuStyles';
import {
  HOSPITAL_NAME_MAX, buildSummaryRows, continueModel, leagueRows, newestAutosave, parseSeed, sanitizeHospitalName,
} from './viewModel';

export interface DaySummaryData {
  day: number;
  stats: DayStats;
  fundsAfter: number;
  rank?: number;
  prevRank?: number | null;
}
export interface GameOverData {
  cause: CollapseCause;
  day?: number;
  stats?: DayStats;
  rank?: number;
  /** used by Retry; omitted values start a fresh random game */
  seed?: number;
  hospitalName?: string;
}
export interface VictoryData {
  day: number;
  league: readonly LeagueEntry[];
  roundsAtTop: number;
}
export type MenuScreenData = DaySummaryData | GameOverData | VictoryData | undefined;

/** The subset of UiApi the menus use. */
export type MenuApi = Pick<UiApi, 'dispatch' | 'newGame' | 'resume' | 'quitToMenu' | 'saves' | 'playTimeMin'>;

export interface MenuDeps {
  api: MenuApi;
  t: Translate;
  lang(): Lang;
  setLang(l: Lang): void;
  /** Called after Continue / Load succeeded or any screen-closing intent (optional hook for the app). */
  onClosed?: () => void;
}

export const MANUAL_SLOTS: readonly SaveSlotId[] = ['manual-1', 'manual-2', 'manual-3', 'manual-4', 'manual-5'];

export class MenuScreens {
  private modal: HTMLElement | null = null;
  private release: (() => void) | null = null;
  private current: { screen: UiScreen; data: MenuScreenData } | null = null;
  private saveStatus = '';
  /** typed values kept across language-switch rebuilds */
  private draft = { name: '', seed: '' };

  constructor(private readonly doc: Document, private readonly host: HTMLElement, private readonly deps: MenuDeps) {
    ensureMenuStyles(doc);
  }

  get screen(): UiScreen | null { return this.current?.screen ?? null; }

  /** Show a screen (null clears). Safe to call repeatedly. */
  show(screen: UiScreen | null, data?: unknown): void {
    this.clear();
    if (!screen) return;
    this.current = { screen, data: data as MenuScreenData };
    this.panelMode = 'main';
    this.confirmSlot = null;
    this.saveStatus = '';
    this.render();
  }

  /** Rebuild in place, e.g. after a language change. */
  refresh(): void {
    if (this.current) this.render();
  }

  clear(): void {
    this.release?.();
    this.release = null;
    this.modal?.remove();
    this.modal = null;
    this.current = null;
  }

  dispose(): void { this.clear(); }

  // ---- rendering ----

  private render(): void {
    if (!this.current) return;
    const { screen, data } = this.current;
    const hadFocus = this.modal?.contains(this.doc.activeElement) ? (this.doc.activeElement as HTMLElement).getAttribute('data-action') : null;
    this.release?.();
    this.modal?.remove();
    const modal = el(this.doc, 'div', 'menu-modal', { role: 'dialog', 'aria-modal': 'true', 'data-menu': screen });
    const panel = el(this.doc, 'div', 'menu-panel');
    modal.append(panel);
    const titleId = `menu-title-${screen}`;
    const build: Record<UiScreen, () => void> = {
      menu: () => this.buildMenu(panel, titleId),
      paused: () => this.buildPaused(panel, titleId),
      daySummary: () => this.buildSummary(panel, titleId, data as DaySummaryData),
      gameOver: () => this.buildGameOver(panel, titleId, data as GameOverData),
      victory: () => this.buildVictory(panel, titleId, data as VictoryData),
    };
    build[screen]();
    modal.setAttribute('aria-labelledby', titleId);
    modal.addEventListener('keydown', (e) => this.onKey(e as KeyboardEvent));
    this.host.append(modal);
    this.modal = modal;
    this.release = trapFocus(modal);
    const again = hadFocus ? panel.querySelector<HTMLElement>(`[data-action="${hadFocus}"]:not(:disabled)`) : null;
    (again ?? this.initialFocus(panel))?.focus();
  }

  private initialFocus(panel: HTMLElement): HTMLElement | null {
    return panel.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)') ?? panel.querySelector<HTMLElement>('button:not(:disabled), input');
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    e.preventDefault();
    if (this.current?.screen === 'paused') {
      if (this.panelMode === 'save' || this.panelMode === 'confirm') { this.panelMode = 'main'; this.render(); } else this.deps.api.resume();
    }
  }

  private panelMode: 'main' | 'save' | 'confirm' = 'main';
  private confirmSlot: SaveSlotId | null = null;

  private heading(panel: HTMLElement, tag: 'h1' | 'h2', id: string, text: string): void {
    const h = el(this.doc, tag, undefined, { id });
    h.textContent = text;
    panel.append(h);
  }

  private text(parent: HTMLElement, text: string, cls?: string, tag: 'p' | 'div' | 'span' = 'p'): HTMLElement {
    const p = el(this.doc, tag, cls);
    p.textContent = text;
    parent.append(p);
    return p;
  }

  private button(parent: HTMLElement, label: string, action: string, onClick: () => void, opts: { primary?: boolean; detail?: string; disabled?: boolean; autofocus?: boolean } = {}): HTMLButtonElement {
    const b = el(this.doc, 'button', `menu-btn${opts.primary ? ' primary' : ''}`, { type: 'button', 'data-action': action });
    b.textContent = label;
    if (opts.detail) { const s = el(this.doc, 'small'); s.textContent = opts.detail; b.append(s); }
    if (opts.disabled) b.disabled = true;
    if (opts.autofocus) b.setAttribute('data-autofocus', '');
    b.addEventListener('click', onClick);
    parent.append(b);
    return b;
  }

  private langSwitch(parent: HTMLElement): void {
    const t = this.deps.t;
    const row = el(this.doc, 'div', 'menu-row', { role: 'group', 'aria-label': t('menu.language') });
    this.text(row, t('menu.language'), 'menu-dim', 'span');
    for (const l of ['fi', 'en'] as const) {
      const b = this.button(row, t(`lang.${l}`), `lang-${l}`, () => this.deps.setLang(l));
      b.setAttribute('aria-pressed', String(this.deps.lang() === l));
      if (this.deps.lang() === l) b.classList.add('primary');
    }
    parent.append(row);
  }

  private buildMenu(panel: HTMLElement, id: string): void {
    const t = this.deps.t;
    this.heading(panel, 'h1', id, t('menu.title'));
    this.text(panel, t('menu.goal'), 'menu-dim');

    const cont = continueModel(this.deps.api.saves.list(), t, this.deps.lang());
    this.button(panel, cont.label, 'continue', () => {
      if (this.deps.api.saves.continueLatest()) this.deps.onClosed?.();
    }, { primary: true, detail: cont.detail, disabled: !cont.enabled, autofocus: cont.enabled });

    const form = el(this.doc, 'form', 'menu-panel-form', { 'data-form': 'newGame' });
    form.style.cssText = 'display:flex;flex-direction:column;gap:.6rem';
    const defName = t('common.defaultHospitalName');

    const nameField = el(this.doc, 'label', 'menu-field');
    this.text(nameField, t('menu.hospitalName'), undefined, 'span');
    const name = el(this.doc, 'input', undefined, { type: 'text', name: 'hospitalName', maxlength: String(HOSPITAL_NAME_MAX), placeholder: defName, autocomplete: 'off', 'data-field': 'hospitalName' });
    name.value = this.draft.name;
    name.addEventListener('input', () => { this.draft.name = name.value; });
    nameField.append(name);
    this.text(nameField, t('menu.hospitalName.hint', { max: HOSPITAL_NAME_MAX, default: defName }), 'menu-dim', 'span');

    const seedField = el(this.doc, 'label', 'menu-field');
    this.text(seedField, t('menu.seed'), undefined, 'span');
    const seed = el(this.doc, 'input', undefined, { type: 'text', inputmode: 'numeric', name: 'seed', autocomplete: 'off', 'data-field': 'seed' });
    seed.value = this.draft.seed;
    seed.addEventListener('input', () => { this.draft.seed = seed.value; });
    seedField.append(seed);
    this.text(seedField, t('menu.seed.hint'), 'menu-dim', 'span');

    form.append(nameField, seedField);
    const start = this.button(form, t('menu.start'), 'newGame', () => undefined, { primary: !cont.enabled, autofocus: !cont.enabled });
    start.type = 'submit';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const hospitalName = sanitizeHospitalName(name.value, defName);
      const s = parseSeed(seed.value);
      this.draft = { name: '', seed: '' };
      this.deps.api.newGame(s === undefined ? { hospitalName } : { seed: s, hospitalName });
      this.deps.onClosed?.();
    });
    panel.append(form);
    this.langSwitch(panel);
  }

  private buildPaused(panel: HTMLElement, id: string): void {
    const t = this.deps.t;
    this.heading(panel, 'h2', id, t('menu.paused.title'));
    if (this.panelMode === 'save') return this.buildSaveList(panel);
    if (this.panelMode === 'confirm' && this.confirmSlot) return this.buildOverwrite(panel, this.confirmSlot);
    this.button(panel, t('common.resume'), 'resume', () => this.deps.api.resume(), { primary: true, autofocus: true });
    this.button(panel, t('menu.paused.saveGame'), 'saveGame', () => { this.panelMode = 'save'; this.saveStatus = ''; this.render(); });
    this.button(panel, t('common.quitToMenu'), 'quitToMenu', () => this.deps.api.quitToMenu());
    this.langSwitch(panel);
    if (this.saveStatus) this.text(panel, this.saveStatus, 'menu-status');
  }

  private slotNumber(slot: SaveSlotId): number { return MANUAL_SLOTS.indexOf(slot) + 1; }

  private buildSaveList(panel: HTMLElement): void {
    const t = this.deps.t;
    this.text(panel, t('menu.save.title'), 'menu-dim');
    const list = this.deps.api.saves.list();
    MANUAL_SLOTS.forEach((slot) => {
      const n = this.slotNumber(slot);
      const existing = list.find((s) => s.slot === slot);
      const detail = existing ? t('menu.save.slotDetail', { name: existing.hospitalName, day: existing.day }) : t('menu.save.empty');
      this.button(panel, t('menu.save.slot', { n }), `slot-${slot}`, () => {
        if (existing) { this.panelMode = 'confirm'; this.confirmSlot = slot; this.render(); } else this.doSave(slot);
      }, { detail, autofocus: n === 1 });
    });
    this.button(panel, t('common.back'), 'back', () => { this.panelMode = 'main'; this.render(); });
  }

  private buildOverwrite(panel: HTMLElement, slot: SaveSlotId): void {
    const t = this.deps.t;
    const n = this.slotNumber(slot);
    this.text(panel, t('menu.save.overwrite', { n }));
    const row = el(this.doc, 'div', 'menu-row');
    this.button(row, t('common.cancel'), 'cancelOverwrite', () => { this.panelMode = 'save'; this.render(); }, { autofocus: true });
    this.button(row, t('menu.save.overwriteYes'), 'confirmOverwrite', () => this.doSave(slot), { primary: true });
    panel.append(row);
  }

  private doSave(slot: SaveSlotId): void {
    const t = this.deps.t;
    const res = this.deps.api.saves.saveNow(slot);
    this.saveStatus = res.ok ? t('menu.save.ok', { n: this.slotNumber(slot) }) : t('menu.save.fail');
    this.panelMode = 'main';
    this.confirmSlot = null;
    this.render();
  }

  private buildSummary(panel: HTMLElement, id: string, d: DaySummaryData): void {
    const t = this.deps.t;
    const lang = this.deps.lang();
    this.heading(panel, 'h2', id, t('menu.day.title', { day: d.day }));
    const rows = buildSummaryRows({ ...d, playTimeMin: this.deps.api.playTimeMin() }, t, lang);
    const table = el(this.doc, 'table', 'menu-table');
    for (const r of rows) {
      const tr = el(this.doc, 'tr', undefined, { 'data-row': r.id });
      const th = el(this.doc, 'th', undefined, { scope: 'row' });
      th.textContent = r.label;
      const td = el(this.doc, 'td', r.tone);
      td.textContent = r.value;
      tr.append(th, td);
      table.append(tr);
    }
    panel.append(table);
    this.button(panel, t('menu.day.next'), 'nextDay', () => { this.deps.api.dispatch({ type: 'startNextDay' }); this.deps.onClosed?.(); }, { primary: true, autofocus: true });
    this.button(panel, t('common.quitToMenu'), 'quitToMenu', () => this.deps.api.quitToMenu());
  }

  private buildGameOver(panel: HTMLElement, id: string, d: GameOverData): void {
    const t = this.deps.t;
    const lang = this.deps.lang();
    this.heading(panel, 'h2', id, t('menu.over.title'));
    this.text(panel, t(`menu.over.cause.${d.cause}`));
    const table = el(this.doc, 'table', 'menu-table');
    const addRow = (key: string, label: string, value: string): void => {
      const tr = el(this.doc, 'tr', undefined, { 'data-row': key });
      const th = el(this.doc, 'th', undefined, { scope: 'row' });
      th.textContent = label;
      const td = el(this.doc, 'td');
      td.textContent = value;
      tr.append(th, td);
      table.append(tr);
    };
    if (d.day !== undefined) addRow('day', t('menu.victory.day'), formatNumber(d.day, lang));
    if (d.stats) {
      addRow('treated', t('menu.day.treated'), String(d.stats.treated));
      addRow('died', t('menu.day.died'), String(d.stats.died));
      addRow('walkedOut', t('menu.day.walkedOut'), String(d.stats.walkedOut));
    }
    if (d.rank !== undefined) addRow('rank', t('menu.over.finalRank'), `#${d.rank}`);
    addRow('playTime', t('menu.day.playTime'), formatDuration(this.deps.api.playTimeMin(), lang));
    panel.append(table);

    const auto = newestAutosave(this.deps.api.saves.list());
    this.button(panel, t('menu.over.loadAutosave'), 'loadAutosave', () => {
      if (auto && this.deps.api.saves.load(auto.slot)) this.deps.onClosed?.();
    }, { primary: true, disabled: !auto, autofocus: !!auto, detail: auto ? t('menu.continue.detail', { name: auto.hospitalName, day: auto.day, time: formatDuration(auto.playTimeMin, lang) }) : undefined });
    this.button(panel, t('menu.over.retry'), 'retry', () => {
      const o: { seed?: number; hospitalName?: string } = {};
      if (d.seed !== undefined) o.seed = d.seed;
      if (d.hospitalName !== undefined) o.hospitalName = d.hospitalName;
      this.deps.api.newGame(o);
      this.deps.onClosed?.();
    }, { autofocus: !auto });
    this.button(panel, t('menu.over.menu'), 'quitToMenu', () => this.deps.api.quitToMenu());
  }

  private buildVictory(panel: HTMLElement, id: string, d: VictoryData): void {
    const t = this.deps.t;
    const lang = this.deps.lang();
    this.heading(panel, 'h2', id, t('menu.victory.title'));
    this.text(panel, t('menu.victory.body'));
    const stats = el(this.doc, 'div', 'menu-row', { 'data-stats': 'victory' });
    stats.append(
      this.stat(t('menu.victory.day'), formatNumber(d.day, lang), 'day'),
      this.stat(t('menu.victory.rounds'), formatNumber(d.roundsAtTop, lang), 'rounds'),
      this.stat(t('menu.victory.playTime'), formatDuration(this.deps.api.playTimeMin(), lang), 'playTime'),
    );
    panel.append(stats);

    const table = el(this.doc, 'table', 'menu-table', { 'aria-label': t('menu.victory.table') });
    const head = el(this.doc, 'tr');
    for (const k of ['rank', 'name', 'score'] as const) {
      const th = el(this.doc, 'th', k === 'score' ? 'num' : undefined, { scope: 'col' });
      th.textContent = t(`menu.victory.col.${k}`);
      head.append(th);
    }
    table.append(head);
    for (const e of leagueRows(d.league)) {
      const tr = el(this.doc, 'tr', e.isPlayer ? 'you' : undefined, { 'data-rank': String(e.rank) });
      const a = el(this.doc, 'td'); a.textContent = String(e.rank);
      const b = el(this.doc, 'td'); b.textContent = e.isPlayer ? `${e.name} (${t('menu.victory.you')})` : e.name;
      const c = el(this.doc, 'td', 'num'); c.textContent = formatNumber(e.score, lang, 1);
      tr.append(a, b, c);
      table.append(tr);
    }
    panel.append(table);
    this.button(panel, t('menu.victory.endless'), 'continueEndless', () => { this.deps.api.dispatch({ type: 'continueEndless' }); this.deps.onClosed?.(); }, { primary: true, autofocus: true });
    this.button(panel, t('menu.victory.menu'), 'quitToMenu', () => this.deps.api.quitToMenu());
  }

  private stat(label: string, value: string, id: string): HTMLElement {
    const d = el(this.doc, 'div', undefined, { 'data-stat': id });
    d.style.cssText = 'display:flex;flex-direction:column;min-width:6rem';
    const l = el(this.doc, 'span', 'menu-dim'); l.textContent = label;
    const v = el(this.doc, 'strong'); v.textContent = value;
    d.append(l, v);
    return d;
  }
}
