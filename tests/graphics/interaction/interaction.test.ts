import { describe, expect, it } from 'vitest';
import { MOCK_LAYOUT, MOCK_RENDER } from '../../../src/graphics/dev/mockSnapshot';
import { createPicker, pickAt, type SlotPick } from '../../../src/graphics/interaction';
import type { PickBox } from '../../../src/graphics/iso/picking';
import { depthKey, worldToScreen } from '../../../src/graphics/iso/projection';
import { createVfx, type FxNode, type FxTextNode, type VfxFactory } from '../../../src/graphics/vfx';
import type { Selection } from '../../../src/engine/contracts/view';

const R = MOCK_RENDER;
const K = R.kindOrder;
const bed = (id: string, x: number, y: number, n: number): SlotPick => ({
  id, x, y, w: 1, d: 2, topPx: 10, key: depthKey({ x, y }, K.furniture, n),
});
const agentBox = (id: number, x: number, y: number, n: number): PickBox<Selection> => {
  const s = worldToScreen({ x, y }, R);
  return { cx: s.x, bottom: s.y, halfWidth: 8, height: 28, key: depthKey({ x, y }, K.agent, n), payload: { kind: 'patient', id } };
};
const at = (x: number, y: number) => worldToScreen({ x, y }, R);

describe('pickAt', () => {
  it('picks a bed across its whole 1x2 footprint, not just the slot tile', () => {
    const beds = [bed('b1', 5.5, 5, 1)];
    expect(pickAt(at(5.5, 5.9), [], beds, R)).toEqual({ kind: 'slot', id: 'b1' });
    expect(pickAt(at(5.5, 4.1), [], beds, R)).toEqual({ kind: 'slot', id: 'b1' });
    expect(pickAt(at(7.5, 5), [], beds, R)).toBeNull();
  });
  it('agent over bed wins at the same position; slot wins where only the bed is', () => {
    const beds = [bed('b1', 5.5, 5, 1)];
    const a = [agentBox(1, 5.5, 5, 1)];
    const s = at(5.5, 5);
    expect(pickAt({ x: s.x, y: s.y - 10 }, a, beds, R)).toEqual({ kind: 'patient', id: 1 });
    expect(pickAt(at(5.5, 5.8), a, beds, R)).toEqual({ kind: 'slot', id: 'b1' });
  });
  it('a bed in front of a farther agent wins by depth key', () => {
    const s = at(4, 4);
    const box = { ...agentBox(1, 4, 4, 1), halfWidth: 2000, height: 5000 };
    const front = { ...bed('front', 4, 4.4, 1), key: depthKey({ x: 9, y: 9 }, K.furniture, 1) };
    expect(pickAt({ x: s.x, y: s.y - 2 }, [box], [front], R)).toEqual({ kind: 'slot', id: 'front' });
  });
  it('two agents on a diagonal: the nearer (larger x+y) wins in the overlap', () => {
    const far = agentBox(10, 3, 3, 1);
    const near = agentBox(11, 3.1, 3.1, 2);
    const p = { x: near.cx, y: near.bottom - 10 };
    expect(pickAt(p, [far, near], [], R)).toEqual({ kind: 'patient', id: 11 });
    expect(pickAt(p, [near, far], [], R)).toEqual({ kind: 'patient', id: 11 });
  });
  it('tile edge is inclusive and clicking outside the plan gives null', () => {
    const beds = [bed('b1', 5.5, 5, 1)];
    expect(pickAt(at(5, 5), [], beds, R)).toEqual({ kind: 'slot', id: 'b1' });
    expect(pickAt(at(6, 4), [], beds, R)).toEqual({ kind: 'slot', id: 'b1' });
    expect(pickAt(at(-5, -5), [], beds, R, { w: 20, h: 20 })).toBeNull();
    expect(pickAt({ x: 99999, y: -99999 }, [], beds, R, { w: 20, h: 20 })).toBeNull();
  });
  it('tile fallback maps a small slot via its tile', () => {
    const seat: SlotPick = { id: 's', x: 3.5, y: 3.5, w: 0.6, d: 0.6, topPx: 0, key: 1 };
    expect(pickAt(at(3.05, 3.95), [], [seat], R, { w: 20, h: 20 })).toEqual({ kind: 'slot', id: 's' });
    expect(pickAt(at(3.05, 3.95), [], [seat], R)).toBeNull();
  });
});

describe('createPicker', () => {
  const pk = createPicker(MOCK_LAYOUT, R);
  const slot = MOCK_LAYOUT.slots[0]!;
  it('inverts the camera transform (pan and zoom)', () => {
    const s = worldToScreen(slot, R);
    for (const cam of [{ x: 0, y: 0, scale: 1 }, { x: 120, y: -40, scale: 1.7 }, { x: -300, y: 80, scale: 0.5 }]) {
      const hit = pk.pickAt(s.x * cam.scale + cam.x, s.y * cam.scale + cam.y, cam, []);
      expect(hit).toEqual({ kind: 'slot', id: slot.id });
    }
  });
  it('locked slots are not pickable', () => {
    pk.setTier(0);
    const s = worldToScreen(slot, R);
    expect(pk.pickAt(s.x, s.y, { x: 0, y: 0, scale: 1 }, [])).toBeNull();
    pk.setTier(6);
  });
});

function fakeFactory(): VfxFactory & { created: number } {
  const node = (): FxNode & { text?: string } => ({ visible: true, alpha: 0, x: 0, y: 0, scale: { set() {} }, destroy() {} });
  const f = {
    created: 0,
    ring() { f.created++; return node(); },
    text() { f.created++; return Object.assign(node(), { text: '' }) as FxTextNode; },
    attach() {},
  };
  return f;
}

describe('vfx', () => {
  const mk = (reduced = false) => {
    const factory = fakeFactory();
    const vfx = createVfx(null, {
      cfg: R, entrance: { x: 1, y: 12 }, formatIncome: (n) => `E${n}`, reducedMotion: () => reduced,
      patientPosition: (_id, out) => { out.x = 5; out.y = 5; return out; }, factory,
    });
    return { vfx, factory };
  };
  it('is idle without events and runs effects to completion', () => {
    const { vfx } = mk();
    vfx.update(0.1);
    expect(vfx.activeCount).toBe(0);
    vfx.handleEvent({ type: 'patientDischarged', patientId: 1 as never, income: 120 });
    vfx.handleEvent({ type: 'patientDied', patientId: 2 as never });
    vfx.handleEvent({ type: 'patientArrived', patientId: 3 as never, acuity: 1, conditionId: 'x' });
    vfx.handleEvent({ type: 'patientArrived', patientId: 4 as never, acuity: 3, conditionId: 'x' });
    expect(vfx.activeCount).toBe(4); // glow + text + death + pulse (acuity 3 ignored)
    for (let i = 0; i < 60; i++) vfx.update(0.1);
    expect(vfx.activeCount).toBe(0);
  });
  it('is pooled: 1000 events create no new nodes and active stays bounded', () => {
    const { vfx, factory } = mk();
    const before = factory.created;
    for (let i = 0; i < 1000; i++) {
      vfx.handleEvent({ type: 'patientDischarged', patientId: i as never, income: i });
      vfx.handleEvent({ type: 'patientDied', patientId: i as never });
      vfx.handleEvent({ type: 'patientArrived', patientId: i as never, acuity: 1, conditionId: 'x' });
      if (i % 7 === 0) vfx.update(0.05);
      expect(vfx.activeCount).toBeLessThanOrEqual(before);
    }
    expect(factory.created).toBe(before);
    vfx.dispose();
    expect(vfx.activeCount).toBe(0);
  });
  it('reduced motion shortens effects', () => {
    const { vfx } = mk(true);
    vfx.handleEvent({ type: 'patientDied', patientId: 1 as never });
    for (let i = 0; i < 8; i++) vfx.update(0.1);
    expect(vfx.activeCount).toBe(0);
  });
});
