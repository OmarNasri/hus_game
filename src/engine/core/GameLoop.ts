import type { IGameLoop, Speed } from '../contracts';

/** Schedules per-frame callbacks (requestAnimationFrame in the browser, manual in tests). */
export interface FrameScheduler {
  /** Request one callback; `cb` receives the clock time in seconds. Returns a handle. */
  request(cb: (nowSec: number) => void): number;
  cancel(handle: number): void;
}

/** Loop options. tickSec comes from config (SimConfig.tickSec); nothing here is hard-coded tuning except safe defaults. */
export interface GameLoopOptions {
  /** Fixed simulation step in real seconds at 1x (e.g. 0.1). */
  tickSec: number;
  /** Max sim steps per rendered frame; excess accumulated time is dropped (default 8). */
  maxStepsPerFrame?: number;
  /** Max real seconds credited per frame, protects against tab-suspend gaps (default 0.25). */
  maxFrameSec?: number;
  /** Frame scheduler; defaults to requestAnimationFrame. */
  scheduler?: FrameScheduler;
}

/** Default scheduler backed by requestAnimationFrame (ms timestamps converted to seconds). */
export function rafScheduler(): FrameScheduler {
  return {
    request: (cb) => requestAnimationFrame((ms) => cb(ms / 1000)),
    cancel: (h) => cancelAnimationFrame(h),
  };
}

const EPS = 1e-9;

/**
 * Fixed-timestep loop. Speed scales how fast the accumulator fills (0 pauses), never the step size.
 * Steps per real second = speed / tickSec. No allocations per frame.
 */
export class GameLoop implements IGameLoop {
  readonly tickSec: number;
  readonly maxStepsPerFrame: number;
  private readonly maxFrameSec: number;
  private readonly scheduler: FrameScheduler;
  private stepFns: Array<() => void> = [];
  private renderFns: Array<(alpha: number, frameDtSec: number) => void> = [];
  private speed: Speed = 1;
  private acc = 0;
  private last = -1;
  private handle = -1;
  private running = false;
  private readonly onFrame = (nowSec: number): void => this.frame(nowSec);

  /** Steps dropped by the max-steps clamp since start (diagnostics). */
  droppedSteps = 0;
  /** Total steps executed. */
  totalSteps = 0;

  constructor(opts: GameLoopOptions) {
    if (!(opts.tickSec > 0)) throw new RangeError('GameLoop: tickSec must be > 0');
    this.tickSec = opts.tickSec;
    this.maxStepsPerFrame = opts.maxStepsPerFrame ?? 8;
    this.maxFrameSec = opts.maxFrameSec ?? 0.25;
    this.scheduler = opts.scheduler ?? rafScheduler();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = -1;
    this.handle = this.scheduler.request(this.onFrame);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.scheduler.cancel(this.handle);
  }

  get isRunning(): boolean {
    return this.running;
  }

  setSpeed(s: Speed): void {
    this.speed = s;
  }

  getSpeed(): Speed {
    return this.speed;
  }

  onStep(fn: () => void): void {
    this.stepFns.push(fn);
  }

  onRender(fn: (alpha: number, frameDtSec: number) => void): void {
    this.renderFns.push(fn);
  }

  /** Interpolation fraction 0..1 between the last and next step. */
  get alpha(): number {
    return this.acc / this.tickSec;
  }

  /**
   * Process one frame at clock time `nowSec`. Called by the scheduler; public so tests can drive it directly.
   * Runs 0..maxStepsPerFrame steps, then render callbacks.
   */
  frame(nowSec: number): void {
    let dt = this.last < 0 ? 0 : nowSec - this.last;
    this.last = nowSec;
    if (dt < 0) dt = 0;
    if (dt > this.maxFrameSec) dt = this.maxFrameSec;

    this.acc += dt * this.speed;
    let steps = 0;
    while (this.speed !== 0 && this.acc >= this.tickSec - EPS && steps < this.maxStepsPerFrame) {
      this.acc -= this.tickSec;
      if (this.acc < 0) this.acc = 0;
      for (let i = 0; i < this.stepFns.length; i++) this.stepFns[i]!();
      steps++;
    }
    this.totalSteps += steps;
    if (this.acc >= this.tickSec - EPS) {
      // spiral-of-death guard: drop the backlog
      this.droppedSteps += Math.floor((this.acc + EPS) / this.tickSec);
      this.acc = 0;
    }
    const alpha = this.acc / this.tickSec;
    for (let i = 0; i < this.renderFns.length; i++) this.renderFns[i]!(alpha, dt);

    if (this.running) this.handle = this.scheduler.request(this.onFrame);
  }
}
