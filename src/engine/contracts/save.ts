/** Save/load contract (implemented in src/engine/save). The sim never touches storage or wall-clock time. */

/** Bump when the envelope shape changes; add a migration step. */
export const SAVE_VERSION = 1;

/** Save slot ids: three autosave ring slots, five manual, three milestone. */
export type SaveSlotId =
  | 'auto-0' | 'auto-1' | 'auto-2'
  | 'manual-1' | 'manual-2' | 'manual-3' | 'manual-4' | 'manual-5'
  | 'milestone-0' | 'milestone-1' | 'milestone-2';

/** Summary data shown in the slot list, copied from the sim at save time. */
export interface SaveLabel {
  /** player-chosen name, not translated */
  hospitalName: string;
  /** game day number */
  day: number;
  /** 1..6 */
  tier: number;
  /** 1 = best */
  playerRank: number;
  /** league composite score 0..100 */
  score: number;
  hasWon: boolean;
}

/** Versioned wrapper around a sim payload. */
export interface SaveEnvelope {
  saveVersion: number;
  simVersion: number;
  /** hash of the loaded content/config, detects config changes */
  contentHash: string;
  /** wall clock ISO-8601, written by the app, never by the sim */
  createdAtIso: string;
  /** real minutes in Playing state, measured by the app, carried across sessions */
  playTimeMin: number;
  label: SaveLabel;
  /** ISimulation.serialize() output */
  payload: string;
}

/** A slot's entry in the list. */
export interface SaveSummary extends SaveLabel {
  slot: SaveSlotId;
  createdAtIso: string;
  /** real minutes */
  playTimeMin: number;
  /** payload size in kilobytes */
  sizeKb: number;
  /** false if the save cannot be loaded with the current build/content */
  compatible: boolean;
}

/** Result of reading a slot. */
export type SaveReadResult =
  | { ok: true; envelope: SaveEnvelope }
  | { ok: false; reason: 'missing' | 'corrupt' | 'tooNew' | 'migrationFailed' };

/** Result of writing a slot. */
export type SaveWriteResult = { ok: true } | { ok: false; reason: 'quota' | 'unavailable' };

/** Slot storage (localStorage-backed, atomic writes). */
export interface ISaveStore {
  list(): SaveSummary[];
  read(slot: SaveSlotId): SaveReadResult;
  write(slot: SaveSlotId, env: SaveEnvelope): SaveWriteResult;
  delete(slot: SaveSlotId): void;
  /** Most recent save across all slots; null if none. */
  newest(): SaveSummary | null;
  /** Export/import: M2 (T-076). */
  exportJson(slot: SaveSlotId): string | null;
  /** Import a saved JSON text into a slot. */
  importJson(text: string, slot: SaveSlotId): SaveReadResult | SaveWriteResult;
}
