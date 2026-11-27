/** Simulation facade implemented by src/gameplay/sim. */
import type { Command, CommandResult } from './commands';
import type { GameConfig } from './config';
import type { IEventBus, SimEvent } from './events';
import type { WorldSnapshot } from './snapshot';

/** Bumped whenever the serialised sim state shape changes; a migration is added in src/gameplay/sim/core/migrate.ts. */
export const SIM_VERSION = 1;

/** The running simulation. */
export interface ISimulation {
  /** Advance exactly one fixed tick. */
  step(): void;
  /** Validates now; applies at the next step(). */
  dispatch(cmd: Command): CommandResult;
  /** Cheap; may be the same object reused per tick. */
  getSnapshot(): WorldSnapshot;
  /** Feedback events. */
  readonly events: IEventBus<SimEvent>;
  /** Full state as JSON incl. all RNG stream states; begins with {"simVersion":SIM_VERSION}; restore of it is deterministic. */
  serialize(): string;
}

/** Options for a new game. */
export interface SimOptions {
  /** default comes from the UI (i18n default name); the sim never translates */
  hospitalName?: string;
}

/** Creates or restores simulations. */
export interface SimFactory {
  /** Start a new game from a seed. */
  create(config: GameConfig, seed: number, opts?: SimOptions): ISimulation;
  /** Restore from serialize() output; migrates older simVersion, throws SimRestoreError on unknown ids. */
  restore(config: GameConfig, json: string): ISimulation;
}
