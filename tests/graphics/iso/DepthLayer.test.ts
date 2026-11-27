import { describe, expect, it } from 'vitest';
import { DepthLayer, type DepthHost } from '../../../src/graphics/iso/DepthLayer';

class FakeHost implements DepthHost<string> {
  children: string[] = [];
  moves = 0;
  addChild(n: string) { this.children.push(n); }
  removeChild(n: string) { this.children.splice(this.children.indexOf(n), 1); }
  setChildIndex(n: string, i: number) { this.moves++; this.children.splice(this.children.indexOf(n), 1); this.children.splice(i, 0, n); }
}

describe('DepthLayer', () => {
  it('sorts children by key, back to front', () => {
    const h = new FakeHost();
    const d = new DepthLayer(h);
    d.add('c', 30); d.add('a', 10); d.add('b', 20);
    expect(d.sort()).toBe(true);
    expect(h.children).toEqual(['a', 'b', 'c']);
  });
  it('sorts only when dirty', () => {
    const h = new FakeHost();
    const d = new DepthLayer(h);
    d.add('a', 1); d.add('b', 2);
    d.sort();
    expect(d.sort()).toBe(false);
    d.setKey('a', 1); // unchanged
    expect(d.isDirty).toBe(false);
    expect(d.sort()).toBe(false);
    d.setKey('a', 5);
    expect(d.isDirty).toBe(true);
    expect(d.sort()).toBe(true);
    expect(h.children).toEqual(['b', 'a']);
    expect(d.sortCount).toBe(2);
  });
  it('markDirty forces a sort; remove keeps order and needs no sort', () => {
    const h = new FakeHost();
    const d = new DepthLayer(h);
    d.add('a', 1); d.add('b', 2); d.add('c', 3);
    d.sort();
    d.remove('b');
    expect(d.isDirty).toBe(false);
    expect(h.children).toEqual(['a', 'c']);
    d.markDirty();
    expect(d.sort()).toBe(true);
  });
  it('equal keys keep insertion order (stable) and an already-sorted layer issues no moves', () => {
    const h = new FakeHost();
    const d = new DepthLayer(h);
    d.add('x', 5); d.add('y', 5); d.add('z', 5);
    d.sort();
    expect(h.children).toEqual(['x', 'y', 'z']);
    expect(h.moves).toBe(0);
  });
  it('re-adding an existing node updates its key', () => {
    const h = new FakeHost();
    const d = new DepthLayer(h);
    d.add('a', 1); d.add('b', 2);
    d.add('a', 9);
    d.sort();
    expect(h.children).toEqual(['b', 'a']);
    expect(d.size).toBe(2);
  });
  it('clear empties host', () => {
    const h = new FakeHost();
    const d = new DepthLayer(h);
    d.add('a', 1);
    d.clear();
    expect(h.children).toEqual([]);
    expect(d.size).toBe(0);
  });
});
