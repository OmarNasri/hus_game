import { describe, expect, it } from 'vitest';
import { depthKey, screenToWorld, tileAtScreen, worldToScreen } from '../../../src/graphics/iso/projection';
import { fitTransform, planScreenRect } from '../../../src/graphics/iso/fit';
import { pickTopmost } from '../../../src/graphics/iso/picking';

const R = { tileWidthPx: 64, tileHeightPx: 32, elevationPxPerMeter: 24 };
const KIND = { floor: 0, furniture: 1, agent: 2, overlay: 3 };

describe('worldToScreen', () => {
  it('known values for tiles (0,0) (1,0) (0,1) (1,1)', () => {
    expect(worldToScreen({ x: 0, y: 0 }, R)).toEqual({ x: 0, y: 0 });
    expect(worldToScreen({ x: 1, y: 0 }, R)).toEqual({ x: 32, y: 16 });
    expect(worldToScreen({ x: 0, y: 1 }, R)).toEqual({ x: -32, y: 16 });
    expect(worldToScreen({ x: 1, y: 1 }, R)).toEqual({ x: 0, y: 32 });
  });
  it('elevation moves up by 24 px per metre', () => {
    expect(worldToScreen({ x: 1, y: 1, z: 1 }, R)).toEqual({ x: 0, y: 8 });
  });
  it('writes into out without allocating', () => {
    const out = { x: 0, y: 0 };
    expect(worldToScreen({ x: 2, y: 0 }, R, out)).toBe(out);
    expect(out).toEqual({ x: 64, y: 32 });
  });
});

describe('round trip', () => {
  it('every tile corner and centre of a 72x40 grid', () => {
    for (let y = 0; y <= 40; y += 0.5) {
      for (let x = 0; x <= 72; x += 0.5) {
        const w = screenToWorld(worldToScreen({ x, y }, R), R);
        expect(Math.abs(w.x - x)).toBeLessThan(1e-9);
        expect(Math.abs(w.y - y)).toBeLessThan(1e-9);
      }
    }
  });
  it('random points', () => {
    let s = 12345;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let i = 0; i < 2000; i++) {
      const x = rnd() * 72, y = rnd() * 40;
      const w = screenToWorld(worldToScreen({ x, y }, R), R);
      expect(Math.abs(w.x - x)).toBeLessThan(1e-9);
      expect(Math.abs(w.y - y)).toBeLessThan(1e-9);
    }
  });
});

describe('tileAtScreen', () => {
  const B = { w: 72, h: 40 };
  it('maps the centre of each tile to itself', () => {
    for (let ty = 0; ty < 40; ty++) for (let tx = 0; tx < 72; tx++) {
      const p = worldToScreen({ x: tx + 0.5, y: ty + 0.5 }, R);
      expect(tileAtScreen(p, R, B)).toEqual({ tx, ty });
    }
  });
  it('null outside the plan', () => {
    expect(tileAtScreen(worldToScreen({ x: -0.5, y: 3 }, R), R, B)).toBeNull();
    expect(tileAtScreen(worldToScreen({ x: 3, y: -0.1 }, R), R, B)).toBeNull();
    expect(tileAtScreen(worldToScreen({ x: 72.1, y: 3 }, R), R, B)).toBeNull();
    expect(tileAtScreen(worldToScreen({ x: 3, y: 40.5 }, R), R, B)).toBeNull();
  });
  it('tile edges belong to the higher tile (floor)', () => {
    expect(tileAtScreen(worldToScreen({ x: 1, y: 1 }, R), R, B)).toEqual({ tx: 1, ty: 1 });
  });
});

describe('depthKey', () => {
  it('agent on a bed sorts after the bed (same position)', () => {
    const bed = depthKey({ x: 4, y: 14 }, KIND.furniture, 7);
    const agent = depthKey({ x: 4, y: 14 }, KIND.agent, 1);
    expect(agent).toBeGreaterThan(bed);
  });
  it('larger x+y draws later; diagonal neighbours', () => {
    const a = depthKey({ x: 3, y: 3 }, KIND.agent, 1);
    expect(depthKey({ x: 4, y: 3 }, KIND.agent, 1)).toBeGreaterThan(a);
    expect(depthKey({ x: 3, y: 4 }, KIND.agent, 1)).toBeGreaterThan(a);
    // anti-diagonal neighbours share x+y: tie broken by z/kind/id, deterministic
    expect(depthKey({ x: 4, y: 2 }, KIND.agent, 1)).toBe(depthKey({ x: 2, y: 4 }, KIND.agent, 1));
    expect(depthKey({ x: 4, y: 2 }, KIND.agent, 2)).toBeGreaterThan(depthKey({ x: 2, y: 4 }, KIND.agent, 1));
  });
  it('ties: z before kind before id', () => {
    const base = { x: 5, y: 5 };
    expect(depthKey({ ...base, z: 0.5 }, KIND.floor, 0)).toBeGreaterThan(depthKey(base, KIND.overlay, 999));
    expect(depthKey(base, KIND.agent, 0)).toBeGreaterThan(depthKey(base, KIND.furniture, 999));
    expect(depthKey(base, KIND.agent, 2)).toBeGreaterThan(depthKey(base, KIND.agent, 1));
    expect(depthKey(base, KIND.agent, 3)).toBe(depthKey(base, KIND.agent, 3));
  });
  it('depth dominates z, kind and id', () => {
    expect(depthKey({ x: 5.1, y: 5 }, 0, 0)).toBeGreaterThan(depthKey({ x: 5, y: 5, z: 4 }, 3, 1_000_000 - 1));
  });
  it('is monotonic along a walk', () => {
    let prev = -1;
    for (let i = 0; i <= 100; i++) {
      const k = depthKey({ x: i * 0.3, y: i * 0.2 }, KIND.agent, 5);
      expect(k).toBeGreaterThanOrEqual(prev);
      prev = k;
    }
  });
});

describe('fit', () => {
  it('centres the plan and clamps zoom', () => {
    const rect = planScreenRect({ w: 40, h: 24 }, R, 1.2);
    expect(rect.maxX - rect.minX).toBe(64 * 32);
    const t = fitTransform(rect, 1280, 720, 24, 0.35, 2);
    const cx = ((rect.minX + rect.maxX) / 2) * t.scale + t.x;
    const cy = ((rect.minY + rect.maxY) / 2) * t.scale + t.y;
    expect(cx).toBeCloseTo(640);
    expect(cy).toBeCloseTo(360);
    expect((rect.maxX - rect.minX) * t.scale).toBeLessThanOrEqual(1280 - 48 + 1e-6);
    expect(fitTransform(rect, 10, 10, 0, 0.35, 2).scale).toBe(0.35);
    expect(fitTransform(rect, 1e6, 1e6, 0, 0.35, 2).scale).toBe(2);
  });
});

describe('pickTopmost', () => {
  const box = (cx: number, bottom: number, key: number, payload: string) => ({ cx, bottom, halfWidth: 7, height: 18, key, payload });
  it('highest key wins on overlap, agent beats furniture', () => {
    const bed = box(0, 0, depthKey({ x: 1, y: 1 }, 1, 9), 'bed');
    const agent = box(0, 0, depthKey({ x: 1, y: 1 }, 2, 1), 'agent');
    expect(pickTopmost({ x: 0, y: -5 }, [agent, bed])).toBe('agent');
    expect(pickTopmost({ x: 0, y: -5 }, [bed, agent])).toBe('agent');
  });
  it('two agents on a diagonal: the nearer one wins', () => {
    const far = box(0, 0, depthKey({ x: 1, y: 1 }, 2, 1), 'far');
    const near = box(0, 8, depthKey({ x: 1.5, y: 1.5 }, 2, 2), 'near');
    expect(pickTopmost({ x: 0, y: 2 }, [far, near])).toBe('near');
    expect(pickTopmost({ x: 0, y: -12 }, [far, near])).toBe('far');
  });
  it('miss returns undefined', () => {
    expect(pickTopmost({ x: 100, y: 0 }, [box(0, 0, 1, 'a')])).toBeUndefined();
  });
});
