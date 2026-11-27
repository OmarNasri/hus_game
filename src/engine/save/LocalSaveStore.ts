import { SAVE_VERSION } from '../contracts';
import type { ISaveStore, SaveEnvelope, SaveLabel, SaveReadResult, SaveSlotId, SaveSummary, SaveWriteResult } from '../contracts';
import { canMigrate, readAndMigrate } from './envelope';
import type { EnvelopeMigration } from './envelope';
import { classifyStorageError } from './storage';
import type { KeyValueStorage } from './storage';

/** All slots: 3 autosave ring, 5 manual, 3 milestone. */
export const ALL_SLOTS: readonly SaveSlotId[] = [
  'auto-0', 'auto-1', 'auto-2',
  'manual-1', 'manual-2', 'manual-3', 'manual-4', 'manual-5',
  'milestone-0', 'milestone-1', 'milestone-2',
];
/** The autosave ring. */
export const AUTO_SLOTS: readonly SaveSlotId[] = ['auto-0', 'auto-1', 'auto-2'];

/** Storage key prefix for all save data. */
export const KEY_PREFIX = 'hus.save.';
/** Key of the slot index (written after the slot data). */
export const INDEX_KEY = `${KEY_PREFIX}index`;

/** Type guard for slot ids from untrusted input. */
export function isSlotId(s: string): s is SaveSlotId { return (ALL_SLOTS as readonly string[]).includes(s); }

interface IndexEntry extends SaveLabel {
  createdAtIso: string;
  playTimeMin: number;
  sizeKb: number;
  saveVersion: number;
  /** monotonic write counter; breaks ties between equal timestamps */
  seq: number;
}
interface IndexFile { seq: number; slots: Partial<Record<SaveSlotId, IndexEntry>> }

/** Options for LocalSaveStore. */
export interface LocalSaveStoreOptions {
  /** override the migration chain (tests) */
  migrations?: Readonly<Record<number, EnvelopeMigration>>;
  /** override the current save version (tests) */
  saveVersion?: number;
}

/**
 * ISaveStore over a KeyValueStorage. Slot data lives at `hus.save.<slot>`; the index (summaries) at `hus.save.index`.
 * A write stores the data first and the index second, and rolls the data back if the index write fails,
 * so a failed write never leaves the index inconsistent. No method throws.
 */
export class LocalSaveStore implements ISaveStore {
  private readonly migrations?: Readonly<Record<number, EnvelopeMigration>>;
  private readonly version: number;

  constructor(private readonly storage: KeyValueStorage | null, opts: LocalSaveStoreOptions = {}) {
    this.migrations = opts.migrations;
    this.version = opts.saveVersion ?? SAVE_VERSION;
  }

  private dataKey(slot: SaveSlotId): string { return KEY_PREFIX + slot; }

  private readText(key: string): string | null {
    try { return this.storage ? this.storage.getItem(key) : null; } catch { return null; }
  }

  /** Reads the index; rebuilds it from slot data if missing or corrupt. */
  private readIndex(): IndexFile {
    const text = this.readText(INDEX_KEY);
    if (text !== null) {
      try {
        const p = JSON.parse(text) as IndexFile;
        if (p && typeof p === 'object' && typeof p.seq === 'number' && p.slots && typeof p.slots === 'object'
          && Object.values(p.slots).every((e) => !!e && typeof e === 'object' && typeof e.createdAtIso === 'string' && typeof e.hospitalName === 'string' && typeof e.saveVersion === 'number')) return p;
      } catch { /* fall through to rebuild */ }
    }
    return this.rebuildIndex();
  }

  private rebuildIndex(): IndexFile {
    const idx: IndexFile = { seq: 0, slots: {} };
    const found: { slot: SaveSlotId; env: SaveEnvelope; size: number }[] = [];
    for (const slot of ALL_SLOTS) {
      const t = this.readText(this.dataKey(slot));
      if (t === null) continue;
      const r = readAndMigrate(t, this.migrations, this.version);
      if (r.ok) found.push({ slot, env: r.envelope, size: t.length });
    }
    found.sort((a, b) => (a.env.createdAtIso < b.env.createdAtIso ? -1 : a.env.createdAtIso > b.env.createdAtIso ? 1 : 0));
    for (const f of found) idx.slots[f.slot] = this.entryOf(f.env, ++idx.seq);
    return idx;
  }

  private entryOf(env: SaveEnvelope, seq: number): IndexEntry {
    return {
      ...env.label,
      createdAtIso: env.createdAtIso,
      playTimeMin: env.playTimeMin,
      sizeKb: Math.round((env.payload.length / 1024) * 100) / 100,
      saveVersion: env.saveVersion,
      seq,
    };
  }

  private summarise(slot: SaveSlotId, e: IndexEntry): SaveSummary {
    return {
      slot, hospitalName: e.hospitalName, day: e.day, tier: e.tier, playerRank: e.playerRank, score: e.score,
      hasWon: e.hasWon, createdAtIso: e.createdAtIso, playTimeMin: e.playTimeMin, sizeKb: e.sizeKb,
      compatible: canMigrate(e.saveVersion, this.migrations, this.version),
    };
  }

  list(): SaveSummary[] {
    const idx = this.readIndex();
    const out: SaveSummary[] = [];
    for (const slot of ALL_SLOTS) {
      const e = idx.slots[slot];
      if (!e) continue;
      if (this.readText(this.dataKey(slot)) === null) continue; // index entry without data: ignore
      out.push(this.summarise(slot, e));
    }
    return out;
  }

  read(slot: SaveSlotId): SaveReadResult {
    if (!isSlotId(slot)) return { ok: false, reason: 'missing' };
    const text = this.readText(this.dataKey(slot));
    if (text === null) return { ok: false, reason: 'missing' };
    return readAndMigrate(text, this.migrations, this.version);
  }

  write(slot: SaveSlotId, env: SaveEnvelope): SaveWriteResult {
    if (!this.storage || !isSlotId(slot)) return { ok: false, reason: 'unavailable' };
    return this.writeText(slot, JSON.stringify(env), env);
  }

  private writeText(slot: SaveSlotId, text: string, env: SaveEnvelope): SaveWriteResult {
    const storage = this.storage;
    if (!storage) return { ok: false, reason: 'unavailable' };
    const key = this.dataKey(slot);
    const prev = this.readText(key);
    const idx = this.readIndex();
    try {
      storage.setItem(key, text);
    } catch (err) {
      return { ok: false, reason: classifyStorageError(err) };
    }
    idx.seq += 1;
    idx.slots[slot] = this.entryOf(env, idx.seq);
    try {
      storage.setItem(INDEX_KEY, JSON.stringify(idx));
    } catch (err) {
      try { if (prev === null) storage.removeItem(key); else storage.setItem(key, prev); } catch { /* best effort */ }
      return { ok: false, reason: classifyStorageError(err) };
    }
    return { ok: true };
  }

  delete(slot: SaveSlotId): void {
    const storage = this.storage;
    if (!storage || !isSlotId(slot)) return;
    try {
      const idx = this.readIndex();
      delete idx.slots[slot];
      storage.setItem(INDEX_KEY, JSON.stringify(idx)); // index first: a half-done delete leaves orphan data, not a dangling entry
      storage.removeItem(this.dataKey(slot));
    } catch {
      try { storage.removeItem(this.dataKey(slot)); } catch { /* ignore */ }
    }
  }

  newest(): SaveSummary | null {
    const idx = this.readIndex();
    let best: { slot: SaveSlotId; e: IndexEntry } | null = null;
    for (const s of this.list()) {
      const e = idx.slots[s.slot];
      if (!e) continue;
      if (!best || e.createdAtIso > best.e.createdAtIso || (e.createdAtIso === best.e.createdAtIso && e.seq > best.e.seq)) {
        best = { slot: s.slot, e };
      }
    }
    return best ? this.summarise(best.slot, best.e) : null;
  }

  exportJson(slot: SaveSlotId): string | null {
    if (!isSlotId(slot)) return null;
    const r = this.read(slot);
    return r.ok ? JSON.stringify(r.envelope) : null;
  }

  importJson(text: string, slot: SaveSlotId): SaveReadResult | SaveWriteResult {
    const r = readAndMigrate(text, this.migrations, this.version);
    if (!r.ok) return r;
    return this.write(slot, r.envelope);
  }
}

/**
 * Picks the next autosave ring slot: the first empty one, otherwise the one with the oldest save.
 * Uses list() order of timestamps; ties fall to the lower slot index.
 */
export function nextAutosaveSlot(store: ISaveStore): SaveSlotId {
  const saved = new Map(store.list().map((s) => [s.slot, s]));
  let oldest: SaveSummary | null = null;
  for (const slot of AUTO_SLOTS) {
    const s = saved.get(slot);
    if (!s) return slot;
    if (!oldest || s.createdAtIso < oldest.createdAtIso) oldest = s;
  }
  return oldest ? oldest.slot : 'auto-0';
}
