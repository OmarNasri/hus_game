import type { IEventBus } from '../contracts';

/**
 * Typed pub/sub bus. Handlers run synchronously in subscription order.
 * Subscribing/unsubscribing during an emit is safe (takes effect on the next emit).
 * emit() allocates nothing; on()/unsubscribe copy the handler list.
 */
export class EventBus<E> implements IEventBus<E> {
  private handlers: ReadonlyArray<(e: E) => void> = [];

  on(h: (e: E) => void): () => void {
    this.handlers = [...this.handlers, h];
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const i = this.handlers.indexOf(h);
      if (i >= 0) this.handlers = this.handlers.filter((_, j) => j !== i);
    };
  }

  emit(e: E): void {
    const hs = this.handlers;
    for (let i = 0; i < hs.length; i++) hs[i]!(e);
  }

  /** Number of current subscribers (diagnostics/tests). */
  get size(): number {
    return this.handlers.length;
  }

  /** Remove all subscribers. */
  clear(): void {
    this.handlers = [];
  }
}
