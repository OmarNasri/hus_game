import { vi } from 'vitest';
import type { Command, UiApi, WorldSnapshot } from '../../../../src/engine/contracts';

export function snap(over: Partial<WorldSnapshot> = {}): WorldSnapshot {
  return {
    time: { day: 3, minuteOfDay: 485, ticksPerDay: 1440 }, speed: 1, hospitalName: 'Kaupunginsairaala',
    funds: 1234, supplies: 40, reputation: 47.6, strain: 62, strainLevel: 'warn', collapseCountdownMin: null, ...over,
  } as WorldSnapshot;
}

export function mockApi(): { api: UiApi; dispatch: ReturnType<typeof vi.fn<(c: Command) => unknown>>; store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  const dispatch = vi.fn<(c: Command) => unknown>(() => ({ ok: true }));
  const settings = {
    get: (k: string, d: unknown) => (store.has(k) ? store.get(k) : d),
    set: (k: string, v: unknown) => { store.set(k, v); },
  };
  const api = { dispatch, select: vi.fn(), newGame: vi.fn(), resume: vi.fn(), quitToMenu: vi.fn(), settings } as unknown as UiApi;
  return { api, dispatch, store };
}

export function key(target: EventTarget, k: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}
