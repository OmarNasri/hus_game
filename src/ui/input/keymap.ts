/** Keyboard map as pure functions: key event data to a UI action, and an action to a command intent. */
import type { Command, Speed } from '../../engine/contracts';

export type UiAction =
  | { type: 'togglePause' }
  | { type: 'setSpeed'; speed: 1 | 2 | 4 }
  | { type: 'toggleLeague' }
  | { type: 'resetCamera' }
  | { type: 'admit' }
  | { type: 'cycleWaiting'; backwards: boolean }
  | { type: 'menu' };

/** The subset of KeyboardEvent the mapping needs. */
export interface KeyInfo {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  /** true when focus is in a text field, select or textarea */
  inTextField?: boolean;
  /** true when focus is on a button/link (Space and Enter activate it) */
  onActivatable?: boolean;
  /** true when focus is on the game canvas area; Tab only cycles patients there so menus stay keyboard reachable */
  onCanvas?: boolean;
}

/** Digit keys to speeds (1 = normal, 2 = fast, 3 = fastest). */
export const SPEED_KEYS: Readonly<Record<string, 1 | 2 | 4>> = { '1': 1, '2': 2, '3': 4 };

/** Map a key press to an action; null when the key is not bound or must be left alone. */
export function mapKey(k: KeyInfo): UiAction | null {
  if (k.inTextField || k.ctrlKey || k.altKey || k.metaKey) return null;
  const key = k.key.length === 1 ? k.key.toLowerCase() : k.key;
  switch (key) {
    case ' ':
      return k.onActivatable ? null : { type: 'togglePause' };
    case '1': case '2': case '3': {
      if (k.shiftKey) return null;
      const speed = SPEED_KEYS[key];
      return speed ? { type: 'setSpeed', speed } : null;
    }
    case 'l': return { type: 'toggleLeague' };
    case 'f': return { type: 'resetCamera' };
    case 'a': return { type: 'admit' };
    case 'Tab': return k.onCanvas ? { type: 'cycleWaiting', backwards: !!k.shiftKey } : null;
    case 'Escape': return { type: 'menu' };
    default: return null;
  }
}

/**
 * Commands for the actions that are plain sim intents. Pause toggling needs the current and
 * last running speed; `admit` and others need the selection, so the caller resolves those.
 */
export function actionToCommand(a: UiAction, currentSpeed: Speed, lastRunningSpeed: 1 | 2 | 4): Command | null {
  switch (a.type) {
    case 'togglePause': return { type: 'setSpeed', speed: currentSpeed === 0 ? lastRunningSpeed : 0 };
    case 'setSpeed': return { type: 'setSpeed', speed: a.speed };
    default: return null;
  }
}
