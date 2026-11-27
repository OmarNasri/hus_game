/** Test fixtures: a GameConfig from config/*.json with neutral defaults for the M2 parts. */
import type { Command, GameConfig } from '../../../src/engine/contracts';
import type { ModuleContext, SimModule } from '../../../src/gameplay/sim/core/module';
import { getExt } from '../../../src/gameplay/sim/core/state';
import type { PatientRec } from '../../../src/gameplay/sim/core/state';

const RAW = import.meta.glob('/config/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
function load<T>(name: string): T {
  const text = RAW[`/config/${name}.json`];
  if (text === undefined) throw new Error(`missing config/${name}.json`);
  return JSON.parse(text) as T;
}

/** A complete config (deep copy each call, so tests may tweak it). */
export function makeConfig(): GameConfig {
  const cfg = {
    sim: load('sim'), arrivals: load('arrivals'), conditions: load('conditions'), staff: load('staff'),
    economy: load('economy'), strain: load('strain'), layout: load('layout'), render: load('render'),
    market: load('market'), rivals: load('rivals'),
    upgrades: [], progression: { tiers: [] }, research: [], contracts: [], accreditation: { levels: [] },
    automation: { rules: [] }, finance: { loanLimitByTier: [], interestPctPerDay: 0, emergencyFundingAmountByTier: [], emergencyCooldownDays: 30, emergencyReputationCost: 0 },
    hiring: { poolSize: 0, refreshDays: 7, skillWageMult: [1, 1, 1, 1, 1], hireCostWageMult: 1, trainingPrograms: [], quitRiskPerDayAtLowWellbeing: 0 },
    wardEvents: [], marketEvents: [], outpatient: { referralsPerDayByTier: [], waitTargetDays: 0, appointmentSlotMin: 0, priorityBelowEmergency: true },
    botOrder: [],
  };
  return cfg as unknown as GameConfig;
}

interface TestExt { counter: number }

/** A busy module: draws its own rng every tick, spawns/finishes patients, forks a child stream, handles orderSupplies. */
export function makeBusyModule(id: string, order: number, withCommand = false): SimModule {
  return {
    id, order,
    commands: withCommand ? ['orderSupplies'] : undefined,
    init(state) { state.ext[id] = { counter: 0 } satisfies TestExt; },
    newGame(ctx) { ctx.state.supplies += 1; },
    validateCommand(cmd: Command, ctx: ModuleContext) {
      if (cmd.type !== 'orderSupplies') return { ok: false, reason: 'invalidState' as const };
      return cmd.batches > 0 && ctx.state.funds >= cmd.batches ? { ok: true } : { ok: false, reason: 'insufficientFunds' as const };
    },
    applyCommand(cmd, ctx) {
      if (cmd.type === 'orderSupplies') { ctx.state.funds -= cmd.batches; ctx.state.supplies += cmd.batches; }
    },
    run(ctx) {
      const e = getExt<TestExt>(ctx.state, id);
      e.counter++;
      const r = ctx.rng.next();
      ctx.state.funds += Math.floor(r * 10);
      if (ctx.tick % 1000 === 0) ctx.state.funds += Math.floor(ctx.rng.fork('child').next() * 100); // forks after restore must match
      if (r < 0.02) {
        const p: PatientRec = {
          id: ctx.state.nextEntityId++, conditionId: ctx.cfg.conditions[0]!.id, acuity: 3, phase: 'waiting', stability: 100,
          waitedMin: 0, stepIndex: -1, stepProgress: 0, slotId: null, staffIds: [], finishedTick: null,
        };
        ctx.state.patients.push(p);
        ctx.state.dayStats.arrived++;
        ctx.events.emit({ type: 'patientArrived', patientId: p.id, acuity: 3, conditionId: p.conditionId });
      } else if (r > 0.97) {
        const p = ctx.state.patients.find((x) => x.finishedTick === null);
        if (p) { p.phase = 'discharged'; p.finishedTick = ctx.tick; ctx.state.dayStats.treated++; }
      }
    },
  };
}
