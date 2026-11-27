import type { GameConfig, ISimulation, SaveEnvelope, SimFactory } from '../contracts';

/** Why a restore failed. `unknownId`, `corrupt`, `tooNew`, `migrationFailed` mirror the sim's own codes. */
export type RestoreFailure = 'corrupt' | 'tooNew' | 'unknownId' | 'migrationFailed' | 'unknown';

/** Result of restoring a simulation from an envelope. Never throws. */
export type RestoreResult =
  | {
    ok: true;
    sim: ISimulation;
    /** true when the save was made with different config content (load still proceeds) */
    contentHashMismatch: boolean;
    /** human-readable warnings for logging, untranslated */
    warnings: string[];
  }
  | { ok: false; reason: RestoreFailure; message: string };

const CODES: readonly string[] = ['corrupt', 'tooNew', 'unknownId', 'migrationFailed'];

/** Maps a thrown error to a RestoreFailure without importing the gameplay layer's error class. */
export function classifyRestoreError(err: unknown): { reason: RestoreFailure; message: string } {
  const e = err as { name?: string; code?: string; message?: string } | null;
  const message = e && typeof e.message === 'string' ? e.message : String(err);
  if (e && e.name === 'SimRestoreError' && typeof e.code === 'string' && CODES.includes(e.code)) {
    return { reason: e.code as RestoreFailure, message };
  }
  return { reason: 'unknown', message };
}

/** Restores a simulation from an envelope through the injected factory. A content hash mismatch only warns. */
export function restoreFromEnvelope(
  factory: SimFactory,
  config: GameConfig,
  env: SaveEnvelope,
  currentContentHash: string,
): RestoreResult {
  const warnings: string[] = [];
  const contentHashMismatch = env.contentHash !== currentContentHash;
  if (contentHashMismatch) {
    warnings.push(`content hash differs (save ${env.contentHash}, current ${currentContentHash}); loading anyway`);
  }
  try {
    const sim = factory.restore(config, env.payload);
    return { ok: true, sim, contentHashMismatch, warnings };
  } catch (err) {
    const c = classifyRestoreError(err);
    return { ok: false, reason: c.reason, message: c.message };
  }
}
