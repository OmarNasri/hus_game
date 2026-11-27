/**
 * App-side save/load wiring over the T-036 save core: slot choice, monotonic timestamps and restore.
 * Pure of DOM and timers (the App decides when to call it), so it is unit-testable with a MemoryStorage store.
 */
import type { GameConfig, ISaveStore, ISimulation, SaveSlotId, SaveSummary, SaveWriteResult, SimFactory } from '../engine/contracts';
import { makeEnvelope, nextAutosaveSlot, restoreFromEnvelope } from '../engine/save';

/** Real minutes between periodic autosaves while playing. */
export const AUTOSAVE_INTERVAL_MIN = 5;

/** Milestone ring slots, indexed by (tier - 2) modulo their count. */
export const MILESTONE_SLOTS: readonly SaveSlotId[] = ['milestone-0', 'milestone-1', 'milestone-2'];

/** Outcome of loading a slot. */
export type LoadOutcome =
  | { ok: true; sim: ISimulation; playTimeMin: number; warnings: string[] }
  | { ok: false; reason: string };

export interface SaveHooksDeps {
  store: ISaveStore;
  config: GameConfig;
  contentHash: string;
  factory: SimFactory;
  /** wall clock in ms (the sim never reads it) */
  now(): number;
}

/** Save and load operations for the App. */
export class SaveHooks {
  private lastMs = 0;

  constructor(private readonly d: SaveHooksDeps) {
    const newest = d.store.newest();
    if (newest) this.lastMs = Date.parse(newest.createdAtIso) || 0;
  }

  list(): SaveSummary[] { return this.d.store.list(); }

  delete(slot: SaveSlotId): void { this.d.store.delete(slot); }

  /** Newest loadable save, or null. */
  newestLoadable(): SaveSummary | null {
    let best: SaveSummary | null = null;
    for (const s of this.d.store.list()) {
      if (!s.compatible) continue;
      if (!best || s.createdAtIso > best.createdAtIso) best = s;
    }
    return best;
  }

  /** ISO time that is never earlier than the previous save, so "newest" stays well ordered if the clock steps back. */
  private nextIso(): string {
    this.lastMs = Math.max(this.d.now(), this.lastMs + 1);
    return new Date(this.lastMs).toISOString();
  }

  /** Write the sim into a slot. */
  save(slot: SaveSlotId, sim: ISimulation, playTimeMin: number): SaveWriteResult {
    try {
      const env = makeEnvelope(sim, { contentHash: this.d.contentHash, createdAtIso: this.nextIso(), playTimeMin });
      return this.d.store.write(slot, env);
    } catch (err) {
      console.warn('save failed', err);
      return { ok: false, reason: 'unavailable' };
    }
  }

  /** Write into the next slot of the 3-slot autosave ring. */
  autosave(sim: ISimulation, playTimeMin: number): SaveWriteResult {
    return this.save(nextAutosaveSlot(this.d.store), sim, playTimeMin);
  }

  /** Milestone save when a tier unlocks. */
  milestone(sim: ISimulation, playTimeMin: number, tier: number): SaveWriteResult {
    const i = Math.max(0, tier - 2) % MILESTONE_SLOTS.length;
    return this.save(MILESTONE_SLOTS[i]!, sim, playTimeMin);
  }

  /** Read and restore a slot. A content hash mismatch only warns. */
  load(slot: SaveSlotId): LoadOutcome {
    const r = this.d.store.read(slot);
    if (!r.ok) return { ok: false, reason: r.reason };
    const res = restoreFromEnvelope(this.d.factory, this.d.config, r.envelope, this.d.contentHash);
    if (!res.ok) return { ok: false, reason: res.reason === 'unknown' ? `error: ${res.message}` : res.reason };
    return { ok: true, sim: res.sim, playTimeMin: r.envelope.playTimeMin, warnings: res.warnings };
  }
}
