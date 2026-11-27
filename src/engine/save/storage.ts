/** Minimal key-value storage the save layer needs. The DOM `Storage` satisfies it structurally. */
export interface KeyValueStorage {
  /** Returns the stored text or null when absent. May throw if storage is unavailable. */
  getItem(key: string): string | null;
  /** Stores text. Throws on quota exhaustion or when storage is unavailable. */
  setItem(key: string, value: string): void;
  /** Removes a key (no-op when absent). */
  removeItem(key: string): void;
}

/** Why a storage write failed. */
export type StorageFailure = 'quota' | 'unavailable';

/** Classifies an exception thrown by setItem. */
export function classifyStorageError(err: unknown): StorageFailure {
  const e = err as { name?: string; code?: number } | null;
  if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014)) {
    return 'quota';
  }
  return 'unavailable';
}

/** In-memory storage for tests. `maxChars` (optional) simulates a quota on total stored characters. */
export class MemoryStorage implements KeyValueStorage {
  private readonly data = new Map<string, string>();
  /** When true every call throws, simulating blocked storage. */
  unavailable = false;
  constructor(private maxChars: number = Infinity) {}

  /** Changes the simulated quota. */
  setQuota(maxChars: number): void { this.maxChars = maxChars; }
  /** Stored keys (for assertions). */
  keys(): string[] { return [...this.data.keys()]; }

  getItem(key: string): string | null {
    if (this.unavailable) throw new Error('storage unavailable');
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.unavailable) throw new Error('storage unavailable');
    let total = value.length;
    for (const [k, v] of this.data) if (k !== key) total += v.length;
    if (total > this.maxChars) {
      const err = new Error('quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    if (this.unavailable) throw new Error('storage unavailable');
    this.data.delete(key);
  }
}

/** Returns window.localStorage or null when it is missing or blocked (private mode, SSR). */
export function getLocalStorage(): KeyValueStorage | null {
  try {
    const g = globalThis as { localStorage?: KeyValueStorage };
    if (!g.localStorage) return null;
    const probe = '__hus_probe__';
    g.localStorage.setItem(probe, '1');
    g.localStorage.removeItem(probe);
    return g.localStorage;
  } catch {
    return null;
  }
}
