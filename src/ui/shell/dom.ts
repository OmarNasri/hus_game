/** Small DOM helpers: element creation and translatable bindings. */
import type { Translate } from '../../engine/contracts';

export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document, tag: K, className?: string, attrs?: Record<string, string>,
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (className) e.className = className;
  if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** Set text only when it changed (avoids needless DOM writes and layout). */
export function setText(e: Element, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

interface Binding { el: Element; key: string; attr: string | null; params?: Record<string, string | number> }

/** Keeps a list of translatable elements so a language switch can re-render their text. */
export class Retranslator {
  private bindings: Binding[] = [];

  /** Bind element text (attr null) or an attribute (e.g. aria-label, title) to a key. */
  bind(e: Element, key: string, attr: string | null = null, params?: Record<string, string | number>): void {
    this.bindings.push({ el: e, key, attr, params });
  }

  refresh(t: Translate): void {
    for (const b of this.bindings) {
      const text = t(b.key, b.params);
      if (b.attr) {
        if (b.el.getAttribute(b.attr) !== text) b.el.setAttribute(b.attr, text);
      } else setText(b.el, text);
    }
  }

  clear(): void { this.bindings = []; }
}
