/** The simulation: fixed-tick stepping, command queue, module pipeline, snapshot, serialize/restore. */
import { SIM_VERSION } from '../../../engine/contracts';
import type {
  Command, CommandResult, GameConfig, IEventBus, IRng, ISimulation, SimEvent, SimFactory, SimOptions, WorldSnapshot,
} from '../../../engine/contracts';
import { EventBus } from '../../../engine/core/EventBus';
import { Rng } from '../../../engine/core/Rng';
import { applyCore, applyLifecycle, CORE_COMMANDS, invalidState, LIFECYCLE_COMMANDS, validateCore, validateLifecycle } from './commands';
import { SimRestoreError } from './errors';
import { migrateSim } from './migrate';
import type { SerializedSim } from './migrate';
import type { ModuleContext, SimModule } from './module';
import { buildPipeline, discoverModules } from './pipeline';
import type { Pipeline } from './pipeline';
import { pushBounded } from './ring';
import { validateSavedState } from './validate';
import { buildSnapshot, ticksPerDay } from './snapshot';
import { buildSlots, createInitialState, emptyDayStats, pruneFinished } from './state';
import type { SimState } from './state';

/** Name used when SimOptions.hospitalName is absent. */
export const DEFAULT_HOSPITAL_NAME = 'Hospital';

/** Concrete simulation. Create with createSimulation / restoreSimulation. */
export class Simulation implements ISimulation {
  readonly events: IEventBus<SimEvent>;
  private readonly bus = new EventBus<SimEvent>();
  private readonly pipeline: Pipeline;
  /** one stream per name ('core' plus each module id), forked once and kept */
  private readonly rngs = new Map<string, IRng>();
  /** one reused ModuleContext per module id */
  private readonly ctxs = new Map<string, ModuleContext>();
  private readonly ticksInDay: number;
  private snap: WorldSnapshot | null = null;

  /** @internal use the factory functions */
  constructor(private readonly cfg: GameConfig, private readonly state: SimState, modules: readonly SimModule[]) {
    this.events = this.bus;
    this.pipeline = buildPipeline(modules);
    this.ticksInDay = ticksPerDay(cfg);
    const root = new Rng(state.seed);
    this.rngs.set('core', root.fork('core'));
    for (const m of this.pipeline.modules) {
      const rng = root.fork(m.id);
      this.rngs.set(m.id, rng);
      this.ctxs.set(m.id, { state, cfg, rng, events: this.bus, tick: state.tick, isDayEnd: false });
    }
  }

  /** @internal */
  get internalState(): SimState { return this.state; }

  /** The module's single reused context (allocated at construction); only tick and isDayEnd are refreshed per call. */
  private ctx(m: SimModule, isDayEnd: boolean): ModuleContext {
    const c = this.ctxs.get(m.id)!;
    c.tick = this.state.tick;
    c.isDayEnd = isDayEnd;
    return c;
  }

  /** @internal ext defaults for modules (new game and restore). */
  initModules(): void {
    for (const m of this.pipeline.modules) if (!(m.id in this.state.ext)) m.init?.(this.state, this.cfg);
  }

  /** @internal runs each module's optional validateExt on its saved block; failures become SimRestoreError('corrupt'). */
  validateModuleExt(): void {
    for (const m of this.pipeline.modules) {
      if (!m.validateExt) continue;
      try { m.validateExt(this.state.ext[m.id], this.cfg); } catch (e) {
        if (e instanceof SimRestoreError) throw e;
        throw new SimRestoreError('corrupt', `state.ext.${m.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** @internal new-game population hooks. */
  newGame(): void {
    for (const m of this.pipeline.modules) m.newGame?.(this.ctx(m, false));
    this.snap = null;
  }

  /** @internal stream states for serialisation / restore. */
  rngStates(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, r] of this.rngs) out[k] = r.state();
    return out;
  }

  /** @internal */
  restoreRng(saved: Record<string, number>): void {
    for (const [k, v] of Object.entries(saved)) {
      const r = this.rngs.get(k);
      if (!r) throw new SimRestoreError('unknownId', `save has RNG stream '${k}' of an unknown module`);
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new SimRestoreError('corrupt', `bad RNG state for '${k}'`);
      r.setState(v);
    }
  }

  /** @internal ids of registered modules. */
  moduleIds(): string[] { return this.pipeline.modules.map((m) => m.id); }

  dispatch(cmd: Command): CommandResult {
    const r = this.validate(cmd);
    if (r.ok) this.state.queue.push(structuredClone(cmd));
    return r;
  }

  private validate(cmd: Command): CommandResult {
    if (this.state.status === 'collapsed') return invalidState;
    if (CORE_COMMANDS.includes(cmd.type)) return validateCore(cmd);
    if (LIFECYCLE_COMMANDS.includes(cmd.type)) return validateLifecycle(cmd, this.state);
    const m = this.pipeline.routes.get(cmd.type);
    if (!m) return invalidState;
    const was = this.ctxs.get(m.id)!.isDayEnd; // dispatch may re-enter from a listener during this module's run
    const r = m.validateCommand!(cmd, this.ctx(m, false)); this.ctxs.get(m.id)!.isDayEnd = was; return r;
  }

  private applyQueue(): void {
    const q = this.state.queue;
    if (q.length === 0) return;
    this.state.queue = [];
    for (const cmd of q) {
      if (!this.validate(cmd).ok) continue; // state changed since dispatch
      if (CORE_COMMANDS.includes(cmd.type)) applyCore(cmd, this.state);
      else if (LIFECYCLE_COMMANDS.includes(cmd.type)) applyLifecycle(cmd, this.state);
      else {
        const m = this.pipeline.routes.get(cmd.type)!;
        m.applyCommand!(cmd, this.ctx(m, false));
      }
    }
  }

  private runAll(mods: readonly SimModule[], isDayEnd: boolean): void {
    for (const m of mods) m.run(this.ctx(m, isDayEnd));
  }

  step(): void {
    const s = this.state;
    s.tick++;
    this.snap = null;
    const running = s.status === 'running';
    let isDayEnd = false;
    if (running) {
      s.tickOfDay++;
      isDayEnd = s.tickOfDay >= this.ticksInDay;
      this.runAll(this.pipeline.before, isDayEnd);
    }
    this.applyQueue();
    if (!running) { this.snap = null; return; } // collapsed/won: only the tick counter and queued commands (continueEndless) act
    this.runAll(this.pipeline.middle, isDayEnd);
    if (isDayEnd) this.closeDay();
    this.runAll(this.pipeline.after, isDayEnd);
    if (isDayEnd) {
      s.day++; s.tickOfDay = 0;
      if (s.status === 'running') { s.speed = 0; s.awaitingNextDay = true; } // auto-pause until startNextDay
    }
    pruneFinished(s, this.cfg.sim.retainTicks);
    this.snap = null; // drop a snapshot built mid-step by an event listener
  }

  /** Archives today's stats into the bounded history ring and announces the day end. */
  private closeDay(): void {
    const s = this.state;
    const stats = { ...s.dayStats };
    pushBounded(s.market.history, stats, this.cfg.sim.historyDays);
    s.dayStats = emptyDayStats();
    this.bus.emit({ type: 'dayEnded', day: s.day, stats, fundsAfter: s.funds });
  }

  getSnapshot(): WorldSnapshot {
    if (!this.snap) this.snap = buildSnapshot(this.state, this.cfg, this.pipeline.modules);
    return this.snap;
  }

  serialize(): string {
    const out: SerializedSim = { simVersion: SIM_VERSION, seed: this.state.seed, rng: this.rngStates(), state: this.state as unknown as Record<string, unknown> };
    return JSON.stringify(out);
  }
}

/** Starts a new game. `modules` defaults to every ../<name>/module.ts (tests may pass their own). */
export function createSimulation(
  cfg: GameConfig, seed: number, opts?: SimOptions, modules: readonly SimModule[] = discoverModules(),
): Simulation {
  const state = createInitialState(cfg, seed >>> 0, opts?.hospitalName ?? DEFAULT_HOSPITAL_NAME);
  const sim = new Simulation(cfg, state, modules);
  sim.initModules();
  sim.newGame();
  return sim;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Restores a game from serialize() output: migrates, validates ids, rebuilds every RNG stream from the saved seed. */
export function restoreSimulation(cfg: GameConfig, json: string, modules: readonly SimModule[] = discoverModules()): Simulation {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { throw new SimRestoreError('corrupt', 'save is not valid JSON'); }
  const data = migrateSim(parsed);
  const st = data.state;
  if (!isObj(st) || typeof data.seed !== 'number' || !isObj(data.rng)) throw new SimRestoreError('corrupt', 'malformed save');
  validateSavedState(st);
  const state = st as unknown as SimState;
  state.seed = data.seed;
  const sim = new Simulation(cfg, state, modules);
  const known = new Set(sim.moduleIds());
  for (const k of Object.keys(state.ext)) {
    if (!known.has(k)) throw new SimRestoreError('unknownId', `save has state of unknown module '${k}'`);
  }
  const conditions = new Set(cfg.conditions.map((c) => c.id));
  const slotIds = new Set(state.slots.map((s) => s.id));
  for (const p of state.patients) {
    if (!conditions.has(p.conditionId)) throw new SimRestoreError('unknownId', `unknown condition '${p.conditionId}'`);
    if (p.slotId !== null && !slotIds.has(p.slotId)) throw new SimRestoreError('unknownId', `unknown slot '${p.slotId}'`);
  }
  const layoutIds = new Set(cfg.layout.slots.map((s) => s.id));
  for (const id of slotIds) if (!layoutIds.has(id)) throw new SimRestoreError('unknownId', `unknown slot '${id}'`);
  // content added since the save is fine: append slots that are new in the layout
  for (const s of buildSlots(cfg, state.tier)) if (!slotIds.has(s.id)) state.slots.push(s);
  sim.initModules();
  sim.validateModuleExt();
  sim.restoreRng(data.rng);
  return sim;
}

/** SimFactory implementation (modules discovered automatically). */
export const simFactory: SimFactory = {
  create: (cfg, seed, opts) => createSimulation(cfg, seed, opts),
  restore: (cfg, json) => restoreSimulation(cfg, json),
};
