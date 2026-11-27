/** Headless harness: the real arrivals, patients, staffing, treatment and economy modules (no strain, so debt cannot end the run). */
import type { DayStats, GameConfig, SimEvent } from '../../../src/engine/contracts';
import { createSimulation } from '../../../src/gameplay/sim/core';
import type { Simulation } from '../../../src/gameplay/sim/core/Simulation';
import type { SimModule } from '../../../src/gameplay/sim/core/module';
import type { SimState } from '../../../src/gameplay/sim/core/state';
import { simModule as arrivals } from '../../../src/gameplay/sim/arrivals/module';
import { simModule as economy, maxBatches } from '../../../src/gameplay/sim/economy/module';
import type { EconomyExt } from '../../../src/gameplay/sim/economy/module';
import { simModule as patients } from '../../../src/gameplay/sim/patients/module';
import { simModule as staffing } from '../../../src/gameplay/sim/staffing/module';
import { simModule as treatment } from '../../../src/gameplay/sim/treatment/module';

export const MODULES: readonly SimModule[] = [arrivals, patients, staffing, treatment, economy];

export interface Run { sim: Simulation; state: SimState; days: DayStats[]; fundsAtDayEnd: number[]; events: SimEvent[] }

export function stateOf(sim: Simulation): SimState { return (sim as unknown as { state: SimState }).state; }

/** Makes a run with an event log; `competent` sets the acuity policy and a supply-ordering bot. */
export function makeRun(cfg: GameConfig, seed: number, modules: readonly SimModule[] = MODULES): Run {
  const sim = createSimulation(cfg, seed, undefined, modules);
  const run: Run = { sim, state: stateOf(sim), days: [], fundsAtDayEnd: [], events: [] };
  sim.events.on((e) => {
    if (e.type === 'dayEnded') { run.days.push({ ...e.stats }); run.fundsAtDayEnd.push(e.fundsAfter); }
    else if (e.type === 'suppliesDelivered' || e.type === 'staffCalledIn') run.events.push(e);
  });
  return run;
}

/** Simple competent policy: orders supplies when stock plus open orders is below `reorderAt` (checked every 10 ticks). */
export function supplyBot(run: Run, cfg: GameConfig, reorderAt = 30): void {
  const st = run.state;
  const orders = (st.ext['economy'] as EconomyExt).orders;
  const onOrder = orders.reduce((a, o) => a + o.units, 0);
  if (st.supplies + onOrder >= reorderAt) return;
  const n = Math.min(maxBatches(st, cfg, orders), 3);
  if (n > 0) run.sim.dispatch({ type: 'orderSupplies', batches: n });
}

/** Plays `days` full days. */
export function play(run: Run, cfg: GameConfig, days: number, competent: boolean): void {
  const tpd = Math.round(1440 / cfg.sim.minutesPerTick);
  if (competent) run.sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
  for (let i = 0; i < tpd * days; i++) {
    run.sim.step();
    if (competent && i % 10 === 0) supplyBot(run, cfg);
  }
}
