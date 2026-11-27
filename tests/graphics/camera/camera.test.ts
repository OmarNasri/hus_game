import { describe, expect, it } from 'vitest';
import { CameraController, clampPan, screenToWorld, zoomAt } from '../../../src/graphics/camera';
import type { CameraTransform, ScreenRect } from '../../../src/graphics/iso/fit';

const rect: ScreenRect = { minX: -400, minY: -100, maxX: 400, maxY: 500 };

describe('camera maths', () => {
  it('zoomAt keeps the world point under the cursor fixed', () => {
    const t: CameraTransform = { x: 120, y: 80, scale: 0.8 };
    const o = { x: 0, y: 0 };
    const before = screenToWorld(t, 300, 200, { x: 0, y: 0 });
    zoomAt(t, 300, 200, 1.1, 0.35, 2, t);
    screenToWorld(t, 300, 200, o);
    expect(o.x).toBeCloseTo(before.x, 9);
    expect(o.y).toBeCloseTo(before.y, 9);
    expect(t.scale).toBeCloseTo(0.88, 9);
  });
  it('zoomAt clamps scale', () => {
    const t: CameraTransform = { x: 0, y: 0, scale: 1.9 };
    zoomAt(t, 10, 10, 5, 0.35, 2, t);
    expect(t.scale).toBe(2);
    zoomAt(t, 10, 10, 0.0001, 0.35, 2, t);
    expect(t.scale).toBe(0.35);
  });
  it('clampPan keeps the plan partly visible', () => {
    const t: CameraTransform = { x: 99999, y: -99999, scale: 1 };
    clampPan(t, rect, 800, 600, 100);
    expect(t.x).toBe(700 - -400);
    expect(t.y).toBe(100 - 500);
    t.x = -99999; t.y = 99999;
    clampPan(t, rect, 800, 600, 100);
    expect(t.x).toBe(100 - 400);
    expect(t.y).toBe(600 - 100 - -100);
  });
  it('clampPan leaves in-range positions alone', () => {
    const t: CameraTransform = { x: 400, y: 100, scale: 1 };
    clampPan(t, rect, 800, 600);
    expect(t).toEqual({ x: 400, y: 100, scale: 1 });
  });
});

describe('CameraController', () => {
  const mk = () => {
    const c = new CameraController();
    c.setViewProvider(() => ({ rect, hostW: 800, hostH: 600 }));
    return c;
  };
  it('fitToView centres and respects padding/zoom limits', () => {
    const c = mk();
    c.fitToView();
    const s = Math.min((800 - 96) / 800, (600 - 96) / 600);
    expect(c.transform.scale).toBeCloseTo(s, 9);
    expect(c.transform.x).toBeCloseTo(400, 9);
  });
  it('picking maths: a tap maps to the same world point after pan and zoom', () => {
    const c = mk();
    c.fitToView();
    c.zoomAtPoint(250, 300, 1.1);
    c.panBy(30, -20);
    const w = screenToWorld(c.transform, 500, 250, { x: 0, y: 0 });
    // forward transform (world container) must land back on the tap point
    expect(w.x * c.transform.scale + c.transform.x).toBeCloseTo(500, 9);
    expect(w.y * c.transform.scale + c.transform.y).toBeCloseTo(250, 9);
  });
  it('panBy is clamped', () => {
    const c = mk();
    c.fitToView();
    c.panBy(1e6, 1e6);
    expect(rect.minX * c.transform.scale + c.transform.x).toBeLessThanOrEqual(800 - 96 + 1e-9);
    expect(rect.minY * c.transform.scale + c.transform.y).toBeLessThanOrEqual(600 - 96 + 1e-9);
  });
});
