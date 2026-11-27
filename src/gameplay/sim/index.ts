/**
 * Stable entry point of the simulation. The app imports from here, never from core internals.
 * `createSimulation(cfg, seed, opts?)` starts a new game with every discovered module; `simFactory` is the SimFactory
 * (`create`, `restore`). Day flow: at a day end the sim sets speed 0 and snapshot.awaitingNextDay, ; the app loop
 * stops stepping at speed 0 (step() itself never refuses). `startNextDay` clears the flag and resumes at speed 1. After a win, `continueEndless` resumes play.
 */
export { createSimulation, restoreSimulation, simFactory, Simulation, DEFAULT_HOSPITAL_NAME } from './core/Simulation';
export { SimRestoreError } from './core/errors';
export type { SimFactory, ISimulation } from '../../engine/contracts';
