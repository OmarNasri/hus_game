/** Shared helpers for the integration tests: real modules, seeded, scripted command log. */
import type { Command, GameConfig, ISimulation, WorldSnapshot } from '../../../src/engine/contracts';
import { createSimulation } from '../../../src/gameplay/sim';
import { makeConfig } from '../core/fixtures';

export { makeConfig };

/** One scripted command at a tick (tick = value of snapshot.tick when dispatching). */
export interface LogEntry { tick: number; cmd: Command }

/** Deterministic command log that reacts only to the snapshot, so it is identical for equal states. */
export function scriptedCommands(sim: ISimulation): void {
  const s: WorldSnapshot = sim.getSnapshot();
  const t = s.tick;
  if (s.awaitingNextDay) { sim.dispatch({ type: 'startNextDay' }); return; }
  if (t % 97 === 1) sim.dispatch({ type: 'setPolicy', policy: (['manual', 'fifo', 'acuity'] as const)[Math.floor(t / 97) % 3]! });
  if (t % 211 === 5) {
    const w = s.patients.find((p) => p.phase === 'waiting' && p.slotId === null) ?? s.patients.find((p) => p.phase === 'waiting');
    if (w) sim.dispatch({ type: 'admit', patientId: w.id });
  }
  if (t % 1500 === 7 && s.supplies < 60) sim.dispatch({ type: 'orderSupplies', batches: 1 });
  if (t % 1300 === 11) {
    const idle = s.staff.find((x) => x.state === 'idle' && x.post !== 'ward');
    if (idle) sim.dispatch({ type: 'setPost', staffId: idle.id, post: 'ward' });
  }
  if (t % 2300 === 13) sim.dispatch({ type: 'callInStaff', role: 'nurse' });
}

/** Steps `ticks` times applying the script before each step. */
export function run(sim: ISimulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) { scriptedCommands(sim); sim.step(); }
}

export function newSim(seed = 42, cfg: GameConfig = makeConfig()): ISimulation {
  return createSimulation(cfg, seed);
}
