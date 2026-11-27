/** ISettings backed by localStorage, with an in-memory fallback when storage is unavailable or throws. */
import type { ISettings } from '../engine/contracts';

/** Subset of the Storage API used here (lets tests inject a fake). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Persistent settings; values are stored as JSON under `<prefix><key>`. */
export class StorageSettings implements ISettings {
  private readonly mem = new Map<string, string>();

  constructor(private readonly storage: StorageLike | null = defaultStorage(), private readonly prefix = 'hus.settings.') {}

  get<T>(key: string, fallback: T): T {
    let raw: string | null | undefined;
    try { raw = this.storage?.getItem(this.prefix + key); } catch { raw = undefined; }
    raw = raw ?? this.mem.get(key) ?? null;
    if (raw === null) return fallback;
    try { return JSON.parse(raw) as T; } catch { return fallback; }
  }

  set<T>(key: string, v: T): void {
    const raw = JSON.stringify(v);
    this.mem.set(key, raw);
    try { this.storage?.setItem(this.prefix + key, raw); } catch { /* quota or disabled: memory copy is kept */ }
  }
}

function defaultStorage(): StorageLike | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
