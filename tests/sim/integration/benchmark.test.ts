/** Performance benchmarks with generous CI bounds (spec: 1 ms target, 5 ms bound per step; 0.1 ms target for the 10-day average). */
import { describe, expect, it } from 'vitest';
import { createSimulation } from '../../../src/gameplay/sim';
import type { PatientRec, StaffRec } from '../../../src/gameplay/sim/core';
import { makeConfig } from './helpers';

const TPD = 4800;
const now = (): number => performance.now();

describe('benchmarks', () => {
  it('a step with 40 patients and 12 staff stays under the CI bound', () => {
    const cfg = makeConfig();
    cfg.sim.startFunds = 1e9;
    const sim = createSimulation(cfg, 3);
    sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
    const st = sim.internalState;
    const cond = cfg.conditions[0]!.id;
    while (st.staff.length < 12) {
      const base = st.staff[st.staff.length % st.staff.length]!;
      st.staff.push({ ...base, id: st.nextEntityId++, staffIds: undefined } as unknown as StaffRec);
    }
    for (let i = 0; i < 40; i++) {
      st.patients.push({
        id: st.nextEntityId++, conditionId: cond, acuity: 3, phase: 'waiting', stability: 100, waitedMin: 0, stepIndex: -1,
        stepProgress: 0, slotId: null, staffIds: [], finishedTick: null,
      } satisfies PatientRec);
    }
    for (let i = 0; i < 300; i++) sim.step(); // warm-up (JIT)
    const samples: number[] = [];
    for (let i = 0; i < 600; i++) {
      const t0 = now(); sim.step(); samples.push(now() - t0);
      if (i % 5 === 0) { // keep ~40 waiting patients in the room
        while (st.patients.filter((p) => p.finishedTick === null).length < 40) {
          st.patients.push({ id: st.nextEntityId++, conditionId: cond, acuity: 3, phase: 'waiting', stability: 100, waitedMin: 0, stepIndex: -1, stepProgress: 0, slotId: null, staffIds: [], finishedTick: null });
        }
      }
    }
    samples.sort((a, b) => a - b);
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const p99 = samples[Math.floor(samples.length * 0.99)]!;
    console.log(`step(40 patients, ${st.staff.length} staff): mean ${mean.toFixed(4)} ms, p99 ${p99.toFixed(4)} ms, max ${samples[samples.length - 1]!.toFixed(4)} ms`);
    expect(p99).toBeLessThan(5);
    expect(mean).toBeLessThan(1);
  });

  it('the average tick over a 10-day run stays under the CI bound (target 0.1 ms)', () => {
    const cfg = makeConfig();
    cfg.sim.startFunds = 1e9;
    const sim = createSimulation(cfg, 8);
    sim.dispatch({ type: 'setPolicy', policy: 'acuity' });
    const all: number[] = [];
    let total = 0; let n = 0; let worst = 0; let worstAt = 0;
    for (let i = 0; i < 10 * TPD; i++) {
      const s = sim.getSnapshot();
      if (s.awaitingNextDay) sim.dispatch({ type: 'startNextDay' });
      else if (s.tick % 300 === 0 && s.supplies < 150) sim.dispatch({ type: 'orderSupplies', batches: 1 });
      const t0 = now(); sim.step(); const dt = now() - t0;
      all.push(dt); total += dt; n++; if (dt > worst) { worst = dt; worstAt = i; }
    }
    all.sort((a, b) => a - b);
    const p999 = all[Math.floor(all.length * 0.999)]!;
    const avg = total / n;
    console.log(`10-day run: ${n} steps, average ${avg.toFixed(4)} ms/tick, worst ${worst.toFixed(3)} ms at step ${worstAt}, p99.9 ${p999.toFixed(3)} ms (excludes snapshot builds)`);
    expect(sim.getSnapshot().time.day).toBeGreaterThanOrEqual(10);
    expect(avg).toBeLessThan(0.25);
    expect(p999).toBeLessThan(10); // loose: parallel CI workers add scheduling noise
    expect(worst).toBeLessThan(50); // isolated spikes are GC pauses, not daily work
  });
});
