/** ISettings backed by a key-value storage (localStorage by default), with in-memory fallback. */
import type { ISettings } from '../engine/contracts';

export interface KeyValueStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export function createAudioSettings(store?: KeyValueStore | null, prefix = 'hus.'): ISettings {
  let kv: KeyValueStore | null = store ?? null;
  if (store === undefined) {
    try { kv = (globalThis as { localStorage?: KeyValueStore }).localStorage ?? null; } catch { kv = null; }
  }
  const mem = new Map<string, unknown>();
  return {
    get<T>(key: string, fallback: T): T {
      if (mem.has(key)) return mem.get(key) as T;
      try {
        const raw = kv?.getItem(prefix + key);
        if (raw != null) return JSON.parse(raw) as T;
      } catch { /* corrupt or blocked: use fallback */ }
      return fallback;
    },
    set<T>(key: string, v: T): void {
      mem.set(key, v);
      try { kv?.setItem(prefix + key, JSON.stringify(v)); } catch { /* quota or blocked: memory only */ }
    },
  };
}
