import { SAVE_VERSION } from '../contracts';
import type { ISimulation, SaveEnvelope, SaveLabel, SaveReadResult } from '../contracts';
import { SIM_VERSION } from '../contracts';

/** Caller-supplied metadata for a new envelope. The save layer never reads the wall clock. */
export interface EnvelopeMeta {
  /** `contentHash` from loadGameConfig (16 hex chars) */
  contentHash: string;
  /** ISO-8601 time of the save, from the app's clock */
  createdAtIso: string;
  /** real minutes spent in Playing, carried across sessions */
  playTimeMin: number;
}

/** One migration step: takes an envelope-shaped object at version n and returns it at version n+1. */
export type EnvelopeMigration = (env: Record<string, unknown>) => Record<string, unknown>;

/**
 * Migration chain keyed by the version being migrated FROM: `MIGRATIONS[n]` converts saveVersion n to n+1.
 * Empty while SAVE_VERSION is 1. Add one entry per bump of SAVE_VERSION.
 */
export const MIGRATIONS: Readonly<Record<number, EnvelopeMigration>> = {};

/** Builds the label shown in slot lists from the current snapshot. */
export function labelOf(sim: ISimulation): SaveLabel {
  const s = sim.getSnapshot();
  return {
    hospitalName: s.hospitalName,
    day: s.time.day,
    tier: s.tier,
    playerRank: s.market.playerRank,
    score: s.market.league.find((e) => e.isPlayer)?.score ?? 0,
    hasWon: s.market.hasWon,
  };
}

/** Reads the leading simVersion of a serialize() string, falling back to SIM_VERSION. */
function simVersionOf(payload: string): number {
  const m = /^\{"simVersion":(\d+)/.exec(payload);
  return m ? Number(m[1]) : SIM_VERSION;
}

/** Wraps the simulation's serialized state in a versioned envelope. */
export function makeEnvelope(sim: ISimulation, meta: EnvelopeMeta): SaveEnvelope {
  const payload = sim.serialize();
  return {
    saveVersion: SAVE_VERSION,
    simVersion: simVersionOf(payload),
    contentHash: meta.contentHash,
    createdAtIso: meta.createdAtIso,
    playTimeMin: meta.playTimeMin,
    label: labelOf(sim),
    payload,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** True when `v` has every envelope field with the right type. */
export function isValidEnvelope(v: unknown): v is SaveEnvelope {
  if (!isObj(v)) return false;
  if (!isNum(v.saveVersion) || !isNum(v.simVersion) || !isNum(v.playTimeMin)) return false;
  if (typeof v.contentHash !== 'string' || typeof v.createdAtIso !== 'string' || typeof v.payload !== 'string') return false;
  const l = v.label;
  if (!isObj(l)) return false;
  return typeof l.hospitalName === 'string' && isNum(l.day) && isNum(l.tier) && isNum(l.playerRank)
    && isNum(l.score) && typeof l.hasWon === 'boolean';
}

/**
 * Parses envelope text, migrates it up to `target` and validates it. Never throws.
 * `corrupt`: bad JSON, truncated, missing/mistyped fields. `tooNew`: saveVersion above `target`.
 * `migrationFailed`: a step is missing or throws.
 */
export function readAndMigrate(
  text: string,
  migrations: Readonly<Record<number, EnvelopeMigration>> = MIGRATIONS,
  target: number = SAVE_VERSION,
): SaveReadResult {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { ok: false, reason: 'corrupt' }; }
  if (!isObj(parsed) || !isNum(parsed.saveVersion) || !Number.isInteger(parsed.saveVersion) || parsed.saveVersion < 1) {
    return { ok: false, reason: 'corrupt' };
  }
  let cur: Record<string, unknown> = parsed;
  let v = parsed.saveVersion;
  if (v > target) return { ok: false, reason: 'tooNew' };
  while (v < target) {
    const step = migrations[v];
    if (!step) return { ok: false, reason: 'migrationFailed' };
    try {
      cur = step(structuredCloneSafe(cur));
    } catch {
      return { ok: false, reason: 'migrationFailed' };
    }
    if (!isObj(cur)) return { ok: false, reason: 'migrationFailed' };
    v++;
    cur.saveVersion = v;
  }
  if (!isValidEnvelope(cur)) return { ok: false, reason: v === parsed.saveVersion ? 'corrupt' : 'migrationFailed' };
  return { ok: true, envelope: cur };
}

function structuredCloneSafe<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }

/** True if an envelope at `version` can be loaded by this build (not newer, full migration chain present). */
export function canMigrate(
  version: number,
  migrations: Readonly<Record<number, EnvelopeMigration>> = MIGRATIONS,
  target: number = SAVE_VERSION,
): boolean {
  if (!Number.isInteger(version) || version < 1 || version > target) return false;
  for (let v = version; v < target; v++) if (!migrations[v]) return false;
  return true;
}
