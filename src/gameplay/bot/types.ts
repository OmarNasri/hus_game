/** Bot contracts. Bots see only the public ISimulation (snapshot, events, dispatch). */
import type { GameConfig, ISimulation, WorldSnapshot } from '../../engine/contracts';

/** What a bot or behaviour gets on each decision. */
export interface BotContext {
  readonly sim: ISimulation;
  readonly snap: WorldSnapshot;
  readonly cfg: GameConfig;
  /** supply units ordered but not yet delivered (tracked from events, so no state access) */
  readonly pendingSupplyUnits: number;
  /** per-run scratch memory for behaviours (ticks of last actions, etc.) */
  readonly mem: Record<string, number>;
  /** dispatch and remember the result */
  readonly dispatch: ISimulation['dispatch'];
}

export interface Bot {
  readonly id: string;
  /** called once per decision (every `decideEveryTicks`) */
  decide(ctx: BotContext): void;
}

/** One SaneBot behaviour; files in `behaviours/*.ts` export `behaviour`. Lower `order` runs first. */
export interface Behaviour {
  readonly id: string;
  readonly order: number;
  run(ctx: BotContext): void;
}

/** Ticks between two bot decisions (bots decide at most once per this many ticks). */
export const DECIDE_EVERY_TICKS = 10;
