/**
 * Sim module contract. A module lives in src/gameplay/sim/<name>/module.ts and exports `simModule`.
 * core/pipeline.ts discovers it automatically (import.meta.glob), so no shared file is edited.
 * Modules are functions of (state, cfg, rng, events): no clocks, no Math.random, no DOM.
 */
import type { Command, CommandResult, CommandType, GameConfig, IEventBus, IRng, SimEvent } from '../../../engine/contracts';
import type { SimState } from './state';
import type { MutableSnapshot } from './snapshot';

/**
 * What a module sees on each call. The core reuses ONE context object per module for the whole run and only updates
 * `tick` and `isDayEnd` between calls. Modules must not retain `ctx` (or `ctx.state` sub-objects across a restore):
 * do not store it in closures, fields or timers; read what you need during the call.
 * Modifiers are written only through setModifierSource/clearModifierSource, and getMod/tierConfig are never
 * called at module top level (import-cycle rule): call them inside hooks.
 */
export interface ModuleContext {
  state: SimState;
  cfg: GameConfig;
  /** the module's own stream, forked once from the run seed by module id; saved and restored by the core */
  rng: IRng;
  events: IEventBus<SimEvent>;
  /** ticks since game start, already incremented for this step */
  tick: number;
  /**
   * True on the last tick of a game day. state.day is still the ending day, state.tickOfDay equals ticksPerDay,
   * and for modules with order > DAY_CLOSE_ORDER the ended day is already in state.market.history.
   * The core advances to the next day after all modules ran.
   */
  isDayEnd: boolean;
}

/** A simulation module. */
export interface SimModule {
  /** unique, kebab-case, matches its folder name; 'core' is reserved. Also names its RNG stream and state.ext key. */
  id: string;
  /** unique run order (ARCHITECTURE section 6). 20 (commands) and 89 (day close) are reserved for the core. */
  order: number;
  /** command types this module owns; it must then implement validateCommand and applyCommand */
  commands?: CommandType[];
  /** Creates state.ext[id] defaults. Called at new game and on restore when the key is missing (old saves load). */
  init?(state: SimState, cfg: GameConfig): void;
  /**
   * Optional. Called on restore for every module whose state.ext[id] exists in the save (after missing blocks were
   * filled by init). Throw (SimRestoreError or any Error, wrapped as 'corrupt') when the block is malformed, so a bad save
   * fails at load time instead of on the first run.
   */
  validateExt?(ext: unknown, cfg: GameConfig): void;
  /** New game only (not on restore): populate initial entities (staff, ...). Uses the module's own rng. */
  newGame?(ctx: ModuleContext): void;
  /** Validate a command NOW (at dispatch) and again when it is applied. Must not mutate state. */
  validateCommand?(cmd: Command, ctx: ModuleContext): CommandResult;
  /** Apply a command that validated, at the start of a step (order 20). */
  applyCommand?(cmd: Command, ctx: ModuleContext): void;
  /** One tick of work. Daily work only when ctx.isDayEnd. */
  run(ctx: ModuleContext): void;
  /** Fill the snapshot parts this module owns (market league, progression, alerts ...). Runs in module order. */
  decorateSnapshot?(snap: MutableSnapshot, state: SimState, cfg: GameConfig): void;
}
