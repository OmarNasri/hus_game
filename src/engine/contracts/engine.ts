/** Engine helper interfaces implemented in src/engine/core. */
import type { Speed } from './types';

/** Seeded deterministic RNG (mulberry32). Every stream, including forks, can be saved and restored. */
export interface IRng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [minIncl, maxExcl). */
  int(minIncl: number, maxExcl: number): number;
  /** Uniformly pick one element. */
  pick<T>(a: readonly T[]): T;
  /** Pick by relative weights (weights need not sum to 1). */
  weighted<T>(items: readonly { item: T; weight: number }[]): T;
  /** Independent, deterministic child stream keyed by label. */
  fork(label: string): IRng;
  /** Internal 32-bit state, for saving. */
  state(): number;
  /** Restore a state from state(). */
  setState(s: number): void;
}

/** Fixed-timestep game loop with accumulator. */
export interface IGameLoop {
  start(): void;
  stop(): void;
  /** 0 pauses; 1/2/4 scale the number of fixed steps per real second. */
  setSpeed(s: Speed): void;
  /** Register the per-tick simulation callback. */
  onStep(fn: () => void): void;
  /** Register the per-frame render callback. alpha 0..1 is the interpolation fraction; frameDtSec in real seconds. */
  onRender(fn: (alpha: number, frameDtSec: number) => void): void;
}
