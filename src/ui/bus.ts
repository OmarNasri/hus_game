import type { IEventBus } from '../engine/contracts';

/** Tiny synchronous typed event bus used inside the UI layer. */
export function createBus<E>(): IEventBus<E> {
  const handlers = new Set<(e: E) => void>();
  return {
    on(h) {
      handlers.add(h);
      return () => {
        handlers.delete(h);
      };
    },
    emit(e) {
      for (const h of [...handlers]) h(e);
    },
  };
}
