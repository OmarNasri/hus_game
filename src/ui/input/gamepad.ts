/** Gamepad support as pure edge detection plus a tiny poller that drives DOM focus. */

export type PadAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'pause';

/** Standard mapping button indices. */
export const PAD_BUTTONS: Readonly<Record<number, PadAction>> = {
  12: 'up', 13: 'down', 14: 'left', 15: 'right', 0: 'confirm', 1: 'back', 9: 'pause',
};
/** Stick deflection that counts as a direction press. */
export const STICK_THRESHOLD = 0.6;

export interface PadState { buttons: boolean[]; axes: number[] }

/** Actions that became pressed between two states. */
export function padPresses(prev: PadState | null, cur: PadState): PadAction[] {
  const out: PadAction[] = [];
  const down = (s: PadState | null): Set<PadAction> => {
    const set = new Set<PadAction>();
    if (!s) return set;
    s.buttons.forEach((b, i) => { const a = PAD_BUTTONS[i]; if (b && a) set.add(a); });
    const x = s.axes[0] ?? 0, y = s.axes[1] ?? 0;
    if (x < -STICK_THRESHOLD) set.add('left');
    if (x > STICK_THRESHOLD) set.add('right');
    if (y < -STICK_THRESHOLD) set.add('up');
    if (y > STICK_THRESHOLD) set.add('down');
    return set;
  };
  const before = down(prev);
  for (const a of down(cur)) if (!before.has(a)) out.push(a);
  return out;
}

/** Index of the next focus target after moving; wraps around. */
export function moveFocusIndex(current: number, count: number, action: PadAction): number {
  if (count <= 0) return -1;
  if (current < 0) return 0;
  if (action === 'down' || action === 'right') return (current + 1) % count;
  if (action === 'up' || action === 'left') return (current - 1 + count) % count;
  return current;
}

/**
 * Polls the first connected gamepad and turns presses into focus moves and clicks.
 * `onBack` / `onPause` are intents for the shell (Esc equivalents). Returns a stop function.
 */
export function startGamepadFocus(
  root: HTMLElement,
  handlers: { onBack(): void; onPause(): void },
  getPads: () => readonly (Gamepad | null)[] = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []),
  raf: (cb: () => void) => number = (cb) => requestAnimationFrame(cb),
  cancel: (id: number) => void = (id) => cancelAnimationFrame(id),
): () => void {
  let prev: PadState | null = null;
  let id = 0;
  let stopped = false;
  const SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const tick = (): void => {
    if (stopped) return;
    const pad = getPads().find((p): p is Gamepad => !!p && p.connected);
    if (pad) {
      const cur: PadState = { buttons: pad.buttons.map((b) => b.pressed), axes: [...pad.axes] };
      for (const a of padPresses(prev, cur)) {
        if (a === 'confirm') (root.ownerDocument.activeElement as HTMLElement | null)?.click();
        else if (a === 'back') handlers.onBack();
        else if (a === 'pause') handlers.onPause();
        else {
          const items = [...root.querySelectorAll<HTMLElement>(SELECTOR)].filter((e) => e.offsetParent !== null);
          const idx = items.indexOf(root.ownerDocument.activeElement as HTMLElement);
          items[moveFocusIndex(idx, items.length, a)]?.focus();
        }
      }
      prev = cur;
    } else prev = null;
    id = raf(tick);
  };
  id = raf(tick);
  return () => { stopped = true; cancel(id); };
}
