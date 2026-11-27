import { mapKey, type UiAction } from './keymap';

export * from './keymap';
export * from './gamepad';

/** Attach a keydown listener that maps keys to actions. Returns a detach function. */
export function attachKeyboard(target: Document | HTMLElement, onAction: (a: UiAction, ev: KeyboardEvent) => void): () => void {
  const listener = (e: Event): void => {
    const ev = e as KeyboardEvent;
    const el = ev.target as HTMLElement | null;
    const tag = el?.tagName ?? '';
    const action = mapKey({
      key: ev.key, shiftKey: ev.shiftKey, ctrlKey: ev.ctrlKey, altKey: ev.altKey, metaKey: ev.metaKey,
      inTextField: tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el?.isContentEditable,
      onActivatable: tag === 'BUTTON' || tag === 'A',
      onCanvas: !!el?.closest?.('[data-slot="canvasHost"]'),
    });
    if (action) {
      ev.preventDefault();
      onAction(action, ev);
    }
  };
  target.addEventListener('keydown', listener);
  return () => target.removeEventListener('keydown', listener);
}
