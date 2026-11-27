/** Module registry: discovery, ordering, validation and command routing. */
import type { CommandType } from '../../../engine/contracts';
import { ALL_COMMAND_TYPES, CORE_COMMANDS, LIFECYCLE_COMMANDS } from './commands';
import type { SimModule } from './module';

/** Core step between modules: applies queued commands. */
export const COMMAND_ORDER = 20;
/** Core step between modules: closes the day (history ring, dayEnded event, stats reset). */
export const DAY_CLOSE_ORDER = 89;

/** Ordered, validated modules. */
export interface Pipeline {
  /** all modules sorted by order */
  readonly modules: readonly SimModule[];
  /** order < COMMAND_ORDER */
  readonly before: readonly SimModule[];
  /** COMMAND_ORDER < order < DAY_CLOSE_ORDER */
  readonly middle: readonly SimModule[];
  /** order > DAY_CLOSE_ORDER */
  readonly after: readonly SimModule[];
  /** command type -> owning module */
  readonly routes: ReadonlyMap<CommandType, SimModule>;
}

/** Validates and orders modules. Throws on duplicate id/order, reserved ids/orders, or commands without handlers. */
export function buildPipeline(mods: readonly SimModule[]): Pipeline {
  const ids = new Set<string>();
  const orders = new Set<number>();
  const routes = new Map<CommandType, SimModule>();
  for (const m of mods) {
    if (!m.id || m.id === 'core') throw new Error(`invalid module id: '${m.id}'`);
    if (!Number.isFinite(m.order)) throw new Error(`module ${m.id}: order must be a finite number`);
    if (m.order === COMMAND_ORDER || m.order === DAY_CLOSE_ORDER) throw new Error(`module ${m.id}: order ${m.order} is reserved for the core`);
    if (ids.has(m.id)) throw new Error(`duplicate module id: ${m.id}`);
    if (orders.has(m.order)) throw new Error(`duplicate module order: ${m.order} (${m.id})`);
    ids.add(m.id);
    orders.add(m.order);
    for (const c of m.commands ?? []) {
      if (CORE_COMMANDS.includes(c) || LIFECYCLE_COMMANDS.includes(c)) throw new Error(`module ${m.id}: command '${c}' belongs to the core`);
      if (!ALL_COMMAND_TYPES.includes(c)) throw new Error(`module ${m.id}: unknown command type '${c}'`);
      if (routes.has(c)) throw new Error(`command '${c}' declared by both ${routes.get(c)!.id} and ${m.id}`);
      if (!m.validateCommand || !m.applyCommand) throw new Error(`module ${m.id} declares '${c}' but has no validateCommand/applyCommand`);
      routes.set(c, m);
    }
  }
  const modules = [...mods].sort((a, b) => a.order - b.order);
  return {
    modules,
    before: modules.filter((m) => m.order < COMMAND_ORDER),
    middle: modules.filter((m) => m.order > COMMAND_ORDER && m.order < DAY_CLOSE_ORDER),
    after: modules.filter((m) => m.order > DAY_CLOSE_ORDER),
    routes,
  };
}

/** Command types nobody handles yet (they return invalidState). Use in later milestones to assert completeness. */
export function unhandledCommands(p: Pipeline): CommandType[] {
  return ALL_COMMAND_TYPES.filter((c) => !CORE_COMMANDS.includes(c) && !p.routes.has(c));
}

/** Collects `export const simModule` from every ../<name>/module.ts (Vite, Vitest and vite-node). */
export function discoverModules(): SimModule[] {
  const found = import.meta.glob<{ simModule?: SimModule }>('../*/module.ts', { eager: true });
  const out: SimModule[] = [];
  for (const path of Object.keys(found).sort()) {
    if (path === './module.ts') continue; // the glob also matches core/module.ts, which holds the SimModule type
    const m = found[path]!.simModule;
    if (!m) throw new Error(`${path} must export 'simModule'`);
    out.push(m);
  }
  return out;
}
