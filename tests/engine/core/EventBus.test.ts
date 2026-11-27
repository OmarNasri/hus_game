import { describe, expect, it } from 'vitest';
import { EventBus } from '../../../src/engine/core';

type E = { type: 'a'; n: number } | { type: 'b' };

describe('EventBus', () => {
  it('delivers to subscribers in order and unsubscribes', () => {
    const bus = new EventBus<E>();
    const log: string[] = [];
    const off1 = bus.on((e) => log.push('1' + e.type));
    bus.on((e) => log.push('2' + e.type));
    bus.emit({ type: 'a', n: 1 });
    off1();
    off1(); // idempotent
    bus.emit({ type: 'b' });
    expect(log).toEqual(['1a', '2a', '2b']);
    expect(bus.size).toBe(1);
  });
  it('is safe to unsubscribe/subscribe during emit', () => {
    const bus = new EventBus<E>();
    const log: string[] = [];
    let off: () => void = () => {};
    off = bus.on(() => { log.push('x'); off(); bus.on(() => log.push('late')); });
    bus.on(() => log.push('y'));
    bus.emit({ type: 'b' });
    expect(log).toEqual(['x', 'y']);
    bus.emit({ type: 'b' });
    expect(log).toEqual(['x', 'y', 'y', 'late']);
  });
});
