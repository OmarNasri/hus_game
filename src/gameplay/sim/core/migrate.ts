/** Save migration chain. Each step upgrades the serialised form from version N to N+1. */
import { SIM_VERSION } from '../../../engine/contracts';
import { SimRestoreError } from './errors';

/** Serialised form: begins with simVersion. */
export interface SerializedSim {
  simVersion: number;
  seed: number;
  /** stream name -> Rng.state() */
  rng: Record<string, number>;
  state: Record<string, unknown>;
}

/** step[n] converts version n data to n+1. Empty while SIM_VERSION is 1. */
export type MigrationStep = (data: Record<string, unknown>) => Record<string, unknown>;
export const MIGRATIONS: Readonly<Record<number, MigrationStep>> = {};

/** Brings parsed save data up to `target`. Rejects newer or malformed versions. */
export function migrateSim(
  data: unknown, target: number = SIM_VERSION, steps: Readonly<Record<number, MigrationStep>> = MIGRATIONS,
): SerializedSim {
  if (typeof data !== 'object' || data === null) throw new SimRestoreError('corrupt', 'save is not an object');
  let cur = data as Record<string, unknown>;
  let v = cur.simVersion;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new SimRestoreError('corrupt', 'missing simVersion');
  if (v > target) throw new SimRestoreError('tooNew', `save simVersion ${v} is newer than supported ${target}`);
  while (v < target) {
    const step = steps[v];
    if (!step) throw new SimRestoreError('migrationFailed', `no migration from simVersion ${v}`);
    cur = { ...step(cur), simVersion: v + 1 };
    v++;
  }
  return cur as unknown as SerializedSim;
}
