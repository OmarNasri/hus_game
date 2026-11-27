import { describe, expect, it } from 'vitest';
import { createSimulation, restoreSimulation, SimRestoreError } from '../../../src/gameplay/sim/core';
import type { ModuleContext, SimModule } from '../../../src/gameplay/sim/core';
import { makeBusyModule, makeConfig } from './fixtures';

const mods = (): SimModule[] => [makeBusyModule('alpha', 30, true), makeBusyModule('beta', 50)];

describe('ModuleContext reuse', () => {
  it('passes the same ctx object to a module on every call, one per module, with fresh tick/isDayEnd', () => {
    const seen = new Map<string, Set<ModuleContext>>();
    const ticks: number[] = [];
    let dayEnds = 0;
    const spy = (id: string, order: number): SimModule => ({
      id, order, init(s) { s.ext[id] = {}; },
      run(ctx) {
        if (!seen.has(id)) seen.set(id, new Set());
        seen.get(id)!.add(ctx);
        if (id === 'spy-a') { ticks.push(ctx.tick); if (ctx.isDayEnd) dayEnds++; }
      },
    });
    const cfg = makeConfig();
    const sim = createSimulation(cfg, 3, undefined, [spy('spy-a', 30), spy('spy-b', 40)]);
    const perDay = Math.round(1440 / cfg.sim.minutesPerTick);
    for (let i = 0; i < perDay * 2; i++) sim.step();
    expect(seen.get('spy-a')!.size).toBe(1);
    expect(seen.get('spy-b')!.size).toBe(1);
    expect([...seen.get('spy-a')!][0]).not.toBe([...seen.get('spy-b')!][0]);
    expect(ticks[0]).toBe(1);
    expect(ticks[ticks.length - 1]).toBe(perDay * 2);
    expect(dayEnds).toBe(2);
  });
});

describe('restore shape checks', () => {
  const cfg = makeConfig();
  const saved = (): any => {
    const sim = createSimulation(cfg, 5, undefined, mods());
    for (let i = 0; i < 50; i++) sim.step();
    sim.dispatch({ type: 'orderSupplies', batches: 1 });
    const j = JSON.parse(sim.serialize());
    const slot = j.state.slots[0];
    j.state.patients.push({ id: 900, conditionId: cfg.conditions[0]!.id, acuity: 2, phase: 'waiting', stability: 50, waitedMin: 0, stepIndex: -1, stepProgress: 0, slotId: null, staffIds: [], finishedTick: null });
    j.state.staff.push({ id: 901, name: 'A', role: 'nurse', post: 'ward', state: 'idle', fatigue: 0, patientId: null, temporary: false, shiftEndsInMin: null, skillLevel: 1, specialty: null, wagePerDay: 1, trainingEndsDay: null });
    j.state.market.rivals.push({ id: 'r', metrics: { finance: 1, availability: 1, quality: 1, satisfaction: 1, wellbeing: 1 }, score: 1, stageIndex: 0 });
    j.state.modifiers.src = { researchSlots: 1 };
    expect(slot).toBeDefined();
    return j;
  };
  const load = (j: unknown) => restoreSimulation(cfg, JSON.stringify(j), mods());
  const corrupt = (mutate: (j: any) => void, path: string) => {
    const j = saved();
    mutate(j);
    let err: unknown;
    try { load(j); } catch (e) { err = e; }
    expect(err, path).toBeInstanceOf(SimRestoreError);
    expect((err as SimRestoreError).code).toBe('corrupt');
    expect((err as SimRestoreError).message).toContain(path);
  };

  it('accepts the valid fixture', () => { expect(() => load(saved())).not.toThrow(); });
  it('patients', () => {
    const last = (j: any) => j.state.patients[j.state.patients.length - 1];
    corrupt((j) => { last(j).stability = 'x'; }, 'state.patients[');
    corrupt((j) => { last(j).stability = NaN; j.state.tick = 5; }, '.stability');
    corrupt((j) => { delete last(j).conditionId; }, '.conditionId');
    corrupt((j) => { last(j).phase = 'sleeping'; }, '.phase');
    corrupt((j) => { last(j).staffIds = [1, 'a']; }, '.staffIds[1]');
    corrupt((j) => { j.state.patients.push(null); }, 'an object');
  });
  it('staff', () => {
    const last = (j: any) => j.state.staff[j.state.staff.length - 1];
    corrupt((j) => { delete last(j).wagePerDay; }, 'state.staff[');
    corrupt((j) => { last(j).role = 'janitor'; }, '.role');
    corrupt((j) => { last(j).temporary = 1; }, '.temporary');
  });
  it('slots', () => {
    corrupt((j) => { j.state.slots[0].x = 'a'; }, 'state.slots[0].x');
    corrupt((j) => { delete j.state.slots[1].kind; }, 'state.slots[1].kind');
    corrupt((j) => { j.state.slots[0].locked = null; }, '.locked');
  });
  it('queue', () => {
    corrupt((j) => { j.state.queue = [{ nope: 1 }]; }, 'state.queue[0].type');
    corrupt((j) => { j.state.queue = ['x']; }, 'state.queue[0]');
  });
  it('modifiers', () => {
    corrupt((j) => { j.state.modifiers.src = 5; }, 'state.modifiers.src');
    corrupt((j) => { j.state.modifiers.src.researchSlots = null; }, 'state.modifiers.src.researchSlots');
  });
  it('market and dayStats and scalars', () => {
    corrupt((j) => { j.state.market.round = 'a'; }, 'state.market.round');
    corrupt((j) => { delete j.state.market.rivals; }, 'state.market.rivals');
    corrupt((j) => { j.state.market.rivals[0].metrics.quality = 'q'; }, 'state.market.rivals[0].metrics.quality');
    corrupt((j) => { j.state.market.history = [{ treated: 1 }]; }, 'state.market.history[0]');
    corrupt((j) => { delete j.state.dayStats.income; }, 'state.dayStats.income');
    corrupt((j) => { j.state.funds = null; }, 'state.funds');
    corrupt((j) => { j.state.status = 'dead'; }, 'state.status');
    corrupt((j) => { j.state.ext = []; }, 'state.ext');
    corrupt((j) => { j.state.speed = 3; }, 'state.speed');
  });
});

// ---- source guards ----

const stripComments = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

/** True if the code writes to a `.modifiers` table directly (assignment, delete, Object.assign/defineProperty, ++/--). */
export function writesModifiers(code: string): boolean {
  const tail = String.raw`(?:\s*(?:\[[^\]]*\]|\??\.\w+))*`;
  const assign = new RegExp(String.raw`\.modifiers${tail}\s*(?:=(?![=>])|[-+*/%|&^]=|\+\+|--)`);
  const del = /\bdelete\s+[\w.?[\]'"]*modifiers\b/;
  const obj = /Object\.(?:assign|defineProperty|defineProperties|setPrototypeOf)\(\s*[\w.?[\]'"]*\.modifiers\b/;
  const alias = /(?<![=!<>])=(?!=)\s*[\w.]*\.modifiers\b\s*(?:\[[^\]]*\])?\s*;/; // `const m = state.modifiers;` hides later writes
  code = code.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
  return assign.test(code) || del.test(code) || obj.test(code) || alias.test(code);
}

/** True if getMod( or tierConfig( is called while a module loads (not inside a function body or arrow expression). */
export function readsAtTopLevel(code: string): boolean {
  const src = code.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
  const stack: boolean[] = []; // true = function body
  const re = /[{}]|\b(?:getMod|tierConfig)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[0] === '{') {
      const before = src.slice(Math.max(0, m.index - 200), m.index);
      stack.push(/(?:\)|=>|\)\s*:\s*[^{};=()]+)\s*$/.test(before));
    } else if (m[0] === '}') stack.pop();
    else {
      if (stack.some(Boolean)) continue;
      const lineStart = src.lastIndexOf('\n', m.index) + 1;
      const head = src.slice(lineStart, m.index);
      if (/=>|\bfunction\b|^\s*import\b|^\s*export\s*\{/.test(head) || /=>\s*$/.test(src.slice(Math.max(0, m.index - 200), m.index))) continue;
      return true;
    }
  }
  return false;
}

describe('source guards', () => {
  const files = import.meta.glob('/src/gameplay/sim/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  it('guard helpers detect violations (and allow clean code)', () => {
    expect(writesModifiers('state.modifiers.src = {};')).toBe(true);
    expect(writesModifiers("state.modifiers['a'].b += 1;")).toBe(true);
    expect(writesModifiers('delete ctx.state.modifiers.x;')).toBe(true);
    expect(writesModifiers('Object.assign(s.modifiers, y);')).toBe(true);
    expect(writesModifiers('const m = state.modifiers;')).toBe(true);
    expect(writesModifiers("setModifierSource(state, 'a', {}); if (x.modifiers === y) {}")).toBe(false);
    expect(readsAtTopLevel("const k = getMod(s, 'a');")).toBe(true);
    expect(readsAtTopLevel("export const simModule = { order: tierConfig(a, b).x, run() {} };")).toBe(true);
    expect(readsAtTopLevel("import { getMod } from '../core/modifiers';\nexport const simModule = { run(ctx) { return getMod(ctx.state, 'a'); } };")).toBe(false);
    expect(readsAtTopLevel("const f = (s: S) => getMod(s, 'a');\nfunction g(s: S): number { if (s) { return tierConfig(s, c).x; } return 0; }")).toBe(false);
  });

  it('only core/modifiers.ts writes the modifier table', () => {
    expect(Object.keys(files).length).toBeGreaterThan(5);
    for (const [f, text] of Object.entries(files)) {
      if (f.endsWith('/sim/core/modifiers.ts')) continue;
      expect(writesModifiers(stripComments(text)), `${f} writes modifiers directly; use setModifierSource/clearModifierSource`).toBe(false);
    }
  });

  it('no module.ts reads getMod/tierConfig at top level (import-cycle rule)', () => {
    for (const [f, text] of Object.entries(files)) {
      if (!f.endsWith('/module.ts')) continue;
      expect(readsAtTopLevel(stripComments(text)), `${f} calls getMod/tierConfig at load time`).toBe(false);
    }
  });
});
