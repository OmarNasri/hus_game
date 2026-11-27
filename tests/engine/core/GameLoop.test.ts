import { describe, expect, it } from 'vitest';
import { GameLoop, type FrameScheduler } from '../../../src/engine/core';

class ManualScheduler implements FrameScheduler {
  cb: ((t: number) => void) | null = null;
  n = 0;
  request(cb: (t: number) => void): number { this.cb = cb; return ++this.n; }
  cancel(): void { this.cb = null; }
  fire(t: number): void { const c = this.cb; this.cb = null; c?.(t); }
}

function run(speed: 0 | 1 | 2 | 4, fps: number, seconds: number) {
  const sch = new ManualScheduler();
  const loop = new GameLoop({ tickSec: 0.1, scheduler: sch });
  let steps = 0, frames = 0;
  loop.onStep(() => steps++);
  loop.onRender(() => frames++);
  loop.setSpeed(speed);
  loop.start();
  const n = Math.round(fps * seconds);
  for (let i = 0; i <= n; i++) sch.fire(i / fps);
  return { steps, frames, loop };
}

describe('GameLoop', () => {
  it.each([[0, 0], [1, 10], [2, 20], [4, 40]] as const)('speed %i gives %i steps in 1 s at 60 fps', (speed, expected) => {
    expect(run(speed, 60, 1).steps).toBe(expected);
  });
  it('gives the same step count at different frame rates', () => {
    expect(run(1, 30, 1).steps).toBe(10);
    expect(run(1, 144, 1).steps).toBe(10);
    expect(run(4, 20, 1).steps).toBe(40);
  });
  it('renders every frame, including while paused', () => {
    const r = run(0, 60, 1);
    expect(r.frames).toBe(61);
  });
  it('alpha is in [0,1) and reflects the accumulator', () => {
    const sch = new ManualScheduler();
    const loop = new GameLoop({ tickSec: 0.1, scheduler: sch });
    const alphas: number[] = [];
    loop.onRender((a) => alphas.push(a));
    loop.start();
    sch.fire(0); sch.fire(0.05); sch.fire(0.15);
    expect(alphas[1]).toBeCloseTo(0.5, 9);
    expect(alphas[2]).toBeCloseTo(0.5, 9);
    for (const a of alphas) { expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(1); }
  });
  it('caps steps per frame and drops backlog (no spiral of death)', () => {
    const sch = new ManualScheduler();
    const loop = new GameLoop({ tickSec: 0.1, scheduler: sch, maxFrameSec: 100 });
    let steps = 0;
    loop.onStep(() => steps++);
    loop.start();
    sch.fire(0);
    sch.fire(50); // 50 s stall
    expect(steps).toBe(8);
    expect(loop.droppedSteps).toBeGreaterThan(0);
    sch.fire(50.1); // recovers normally
    expect(steps).toBe(9);
  });
  it('clamps huge frame gaps with maxFrameSec', () => {
    const sch = new ManualScheduler();
    const loop = new GameLoop({ tickSec: 0.1, scheduler: sch, maxFrameSec: 0.25 });
    let steps = 0;
    loop.onStep(() => steps++);
    loop.start();
    sch.fire(0); sch.fire(1000);
    expect(steps).toBe(2);
  });
  it('start/stop are idempotent and stop cancels scheduling', () => {
    const sch = new ManualScheduler();
    const loop = new GameLoop({ tickSec: 0.1, scheduler: sch });
    loop.start(); loop.start();
    expect(sch.n).toBe(1);
    loop.stop();
    expect(sch.cb).toBeNull();
    expect(loop.isRunning).toBe(false);
  });
  it('rejects non-positive tickSec', () => {
    expect(() => new GameLoop({ tickSec: 0, scheduler: new ManualScheduler() })).toThrow();
  });
});
