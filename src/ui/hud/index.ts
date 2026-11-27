/**
 * HUD live layer (T-021): alert strip, event log, "saved" indicator, collapse countdown, play-time tooltip.
 * A view only: it reads snapshots and SimEvents and sends nothing back except reading `playTimeMin`.
 * Wiring (T-025): `hud.handleEvent(e)` from the sim event bus, `hud.update(snapshot)` each render frame,
 * `hud.notify('saved', { day })` after a successful save.
 */
import type { Alert, IEventBus, Lang, SimEvent, Translate, UiApi, WorldSnapshot } from '../../engine/contracts';
import { formatClock, formatDuration } from '../i18n/format';
import { el, Retranslator, setText } from '../shell/dom';
import { alertsSignature, alertTextKey, SEVERITY_GLYPH, severityKey, sortAlerts } from './alerts';
import { EventLog, LOG_GLYPH, type EventLogOptions, type LogLine } from './logModel';
import './hud.css';

export * from './alerts';
export * from './logModel';

/** Lines shown while the log is collapsed (GDD section 11). */
export const LOG_COLLAPSED_LINES = 5;
/** Lines shown while expanded. */
export const LOG_EXPANDED_LINES = 30;
/** How long the "saved" indicator stays fully visible, in ms. */
export const SAVED_VISIBLE_MS = 2500;

export type HudNotification = 'saved';

export interface MountHudOptions {
  /** the top bar element (the HUD adds the countdown and the saved indicator, and tooltips the clock) */
  topBar: HTMLElement;
  /** the bottom log slot */
  bottomLog: HTMLElement;
  t: Translate;
  getLang: () => Lang;
  onLanguageChange?: IEventBus<Lang>;
  api?: Pick<UiApi, 'playTimeMin'>;
  log?: EventLogOptions;
  /** injectable for tests */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

export interface Hud {
  readonly log: EventLog;
  update(snapshot: WorldSnapshot): void;
  handleEvent(e: SimEvent): void;
  notify(kind: HudNotification, data: { day: number }): void;
  setLogExpanded(v: boolean): void;
  dispose(): void;
}

export function mountHud(o: MountHudOptions): Hud {
  const doc = o.topBar.ownerDocument;
  const log = new EventLog(o.log);
  const rt = new Retranslator();
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let t = o.t;

  // alert strip
  const alertsEl = el(doc, 'ul', 'hud-alerts', { 'data-hud': 'alerts', 'aria-live': 'polite' });
  alertsEl.hidden = true;
  rt.bind(alertsEl, 'hud.alerts.label', 'aria-label');
  // event log
  const logRoot = el(doc, 'section', 'hud-log', { 'data-hud': 'log', 'data-expanded': 'false' });
  const head = el(doc, 'div', 'hud-log-head');
  const title = el(doc, 'h2', 'hud-log-title');
  rt.bind(title, 'panel.log');
  const toggle = el(doc, 'button', 'btn hud-log-toggle', { type: 'button', 'aria-expanded': 'false' });
  head.append(title, toggle);
  const list = el(doc, 'ul', 'hud-log-list', { role: 'log', 'aria-live': 'off' });
  rt.bind(list, 'panel.log', 'aria-label');
  logRoot.append(head, list);
  o.bottomLog.append(alertsEl, logRoot);

  // top bar additions
  const countdown = el(doc, 'span', 'hud-collapse', { 'data-hud': 'collapse' });
  countdown.hidden = true;
  const saved = el(doc, 'span', 'hud-saved', { 'data-hud': 'saved', role: 'status', 'aria-live': 'polite', 'data-show': 'false' });
  const strain = o.topBar.querySelector('.strain');
  if (strain) strain.after(countdown); else o.topBar.append(countdown);
  o.topBar.append(saved);
  const timeEl = o.topBar.querySelector<HTMLElement>('.time');

  let expanded = false;
  let snap: WorldSnapshot | null = null;
  let alertSig: string | null = null;
  let alerts: Alert[] = [];
  let renderedKey = '';
  let collapseMin: number | null = null;
  let playMin = -1;
  let savedDay: number | null = null;
  let savedTimer: unknown = null;

  function lineText(l: LogLine): string {
    const p: Record<string, string | number> = { ...(l.params ?? {}) };
    if (l.tparams) for (const [k, key] of Object.entries(l.tparams)) p[k] = t(key);
    const text = t(l.key, p);
    return l.count > 1 ? `${text} ${t('hud.log.count', { n: l.count })}` : text;
  }

  function renderAlerts(): void {
    alertsEl.replaceChildren();
    for (const a of alerts) {
      const li = el(doc, 'li', 'hud-alert', { 'data-severity': a.severity, 'data-kind': a.kind });
      const icon = el(doc, 'span', 'hud-icon');
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = SEVERITY_GLYPH[a.severity];
      const sr = el(doc, 'span', 'hud-sr');
      sr.textContent = `${t(severityKey(a.severity))}: `;
      const text = el(doc, 'span', 'hud-alert-text');
      text.textContent = t(alertTextKey(a.kind));
      li.append(icon, sr, text);
      alertsEl.append(li);
    }
    alertsEl.hidden = alerts.length === 0;
  }

  function renderLog(): void {
    const limit = expanded ? LOG_EXPANDED_LINES : LOG_COLLAPSED_LINES;
    const lines = log.lines.slice(-limit);
    list.replaceChildren();
    if (lines.length === 0) {
      const li = el(doc, 'li', 'hud-log-empty');
      li.textContent = t('hud.log.empty');
      list.append(li);
    }
    for (const l of lines) {
      const li = el(doc, 'li', 'hud-log-line', { 'data-severity': l.severity, 'data-key': l.key });
      const time = el(doc, 'span', 'hud-log-time');
      time.textContent = formatClock(l.minuteOfDay);
      const icon = el(doc, 'span', 'hud-icon');
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = LOG_GLYPH[l.severity];
      const text = el(doc, 'span', 'hud-log-text');
      text.textContent = lineText(l);
      li.append(time, icon, text);
      list.append(li);
    }
    logRoot.setAttribute('data-expanded', String(expanded));
    toggle.setAttribute('aria-expanded', String(expanded));
    setText(toggle, t(expanded ? 'hud.log.collapse' : 'hud.log.expand'));
  }

  function renderCountdown(): void {
    if (collapseMin == null) { countdown.hidden = true; return; }
    setText(countdown, t('hud.collapse.in', { time: formatDuration(Math.max(0, Math.ceil(collapseMin)), o.getLang()) }));
    countdown.hidden = false;
  }

  function renderPlayTime(): void {
    if (!timeEl || !o.api || playMin < 0) return;
    const text = t('hud.playTime', { time: formatDuration(playMin, o.getLang()) });
    if (timeEl.title !== text) timeEl.title = text;
  }

  function renderSaved(): void {
    if (savedDay != null) setText(saved, t('hud.saved', { day: savedDay }));
  }

  /** Re-render only what depends on the language. */
  function relocalize(): void {
    rt.refresh(t);
    alertSig = null;
    renderedKey = '';
    renderCountdown();
    renderPlayTime();
    renderSaved();
    if (snap) update(snap);
    else { renderLog(); }
  }

  function update(s: WorldSnapshot): void {
    snap = s;
    const sig = alertsSignature(s.alerts);
    if (sig !== alertSig) { alertSig = sig; alerts = sortAlerts(s.alerts); renderAlerts(); }
    const key = `${log.version}|${expanded}`;
    if (renderedKey !== key) { renderedKey = key; renderLog(); }
    const cd = s.collapseCountdownMin == null ? null : Math.ceil(s.collapseCountdownMin);
    if (cd !== collapseMin) { collapseMin = cd; renderCountdown(); }
    if (o.api) {
      const pm = Math.floor(o.api.playTimeMin());
      if (pm !== playMin) { playMin = pm; renderPlayTime(); }
    }
  }

  toggle.addEventListener('click', () => api.setLogExpanded(!expanded));
  const offLang = o.onLanguageChange?.on(() => { t = o.t; relocalize(); });
  rt.refresh(t);
  renderLog();

  const api: Hud = {
    log,
    update,
    handleEvent(e) {
      log.push(e, { day: snap?.time.day ?? 1, minuteOfDay: snap?.time.minuteOfDay ?? 0 });
    },
    notify(kind, data) {
      if (kind !== 'saved') return;
      savedDay = data.day;
      renderSaved();
      saved.setAttribute('data-show', 'true');
      if (savedTimer != null) clearTimer(savedTimer);
      savedTimer = setTimer(() => { saved.setAttribute('data-show', 'false'); savedTimer = null; }, SAVED_VISIBLE_MS);
    },
    setLogExpanded(v) {
      if (v === expanded) return;
      expanded = v;
      renderedKey = '';
      if (snap) update(snap); else renderLog();
    },
    dispose() {
      offLang?.();
      if (savedTimer != null) clearTimer(savedTimer);
      alertsEl.remove(); logRoot.remove(); countdown.remove(); saved.remove();
    },
  };
  return api;
}
