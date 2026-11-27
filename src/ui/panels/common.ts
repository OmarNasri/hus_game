/** Shared DOM helpers for the panels. */
import type { CommandResult, Lang, Translate, UiApi } from '../../engine/contracts';
import { el } from '../shell/dom';
import type { Level } from './viewModel';

export interface PanelDeps {
  doc: Document;
  t: Translate;
  getLang: () => Lang;
  api: Pick<UiApi, 'dispatch' | 'select'>;
}

export function setAttr(e: Element, name: string, value: string): void {
  if (e.getAttribute(name) !== value) e.setAttribute(name, value);
}

/** A small progress bar. `fill` is the inner element; update it with setBar. */
export function makeBar(doc: Document): { bar: HTMLElement; fill: HTMLElement } {
  const bar = el(doc, 'span', 'mini-bar', { 'aria-hidden': 'true' });
  const fill = el(doc, 'span', 'mini-bar-fill');
  bar.append(fill);
  return { bar, fill };
}

export function setBar(fill: HTMLElement, pct: number, level: Level): void {
  const w = `${Math.round(pct)}%`;
  if (fill.style.width !== w) fill.style.width = w;
  setAttr(fill, 'data-level', level);
}

/** Focusable "disabled" button: stays in the tab order so the reason is reachable, ignores activation. */
export function setEnabled(btn: HTMLElement, enabled: boolean, reason?: string): void {
  setAttr(btn, 'aria-disabled', enabled ? 'false' : 'true');
  if (reason !== undefined) setAttr(btn, 'title', enabled ? '' : reason);
}

export function isEnabled(btn: HTMLElement): boolean {
  return btn.getAttribute('aria-disabled') !== 'true';
}

/** Replace children while keeping keyboard focus on the element carrying the same data-fk. */
export function rebuildKeepingFocus(container: HTMLElement, build: () => void): void {
  const doc = container.ownerDocument;
  const active = doc.activeElement as HTMLElement | null;
  const key = active && container.contains(active) ? active.getAttribute('data-fk') : null;
  container.replaceChildren();
  build();
  if (key) container.querySelector<HTMLElement>(`[data-fk="${key}"]`)?.focus();
}

/** Short text for a failed command result. */
export function failureText(t: Translate, r: CommandResult): string {
  return t(`panels.result.${r.reason ?? 'invalidState'}`);
}
