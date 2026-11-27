/** Focus trap for modal screens. Tab and Shift+Tab cycle inside `root`. */
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

/** Returns a release function. Also pulls focus back if it escapes the root. */
export function trapFocus(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  const onKey = (e: Event): void => {
    const ev = e as KeyboardEvent;
    if (ev.key !== 'Tab') return;
    const items = focusables(root);
    if (items.length === 0) { ev.preventDefault(); return; }
    const first = items[0] as HTMLElement;
    const last = items[items.length - 1] as HTMLElement;
    const active = doc.activeElement as HTMLElement | null;
    if (!active || !root.contains(active)) { ev.preventDefault(); first.focus(); }
    else if (ev.shiftKey && active === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && active === last) { ev.preventDefault(); first.focus(); }
  };
  const onFocusIn = (e: Event): void => {
    const target = e.target as Node | null;
    if (target && !root.contains(target)) (focusables(root)[0] ?? root).focus();
  };
  doc.addEventListener('keydown', onKey, true);
  doc.addEventListener('focusin', onFocusIn);
  return () => {
    doc.removeEventListener('keydown', onKey, true);
    doc.removeEventListener('focusin', onFocusIn);
  };
}
