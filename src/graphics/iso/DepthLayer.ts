/**
 * Depth-sorted layer. Entries carry a numeric key (see depthKey); `sort()` reorders the host container only when
 * something was added, removed or its key changed (dirty flag). Generic over the node type so it is testable without Pixi.
 */

/** The subset of a Pixi Container that DepthLayer needs. */
export interface DepthHost<N> {
  readonly children: readonly N[];
  addChild(n: N): unknown;
  removeChild(n: N): unknown;
  setChildIndex(n: N, index: number): unknown;
}

interface Entry<N> { node: N; key: number }

export class DepthLayer<N> {
  private readonly entries = new Map<N, Entry<N>>();
  private readonly order: Entry<N>[] = [];
  private dirty = false;
  /** number of times sort() actually reordered; useful for tests/stats */
  sortCount = 0;

  constructor(private readonly host: DepthHost<N>) {}

  get size(): number { return this.entries.size; }
  get isDirty(): boolean { return this.dirty; }

  add(node: N, key: number): void {
    if (this.entries.has(node)) { this.setKey(node, key); return; }
    const e: Entry<N> = { node, key };
    this.entries.set(node, e);
    this.order.push(e);
    this.host.addChild(node);
    this.dirty = true;
  }

  remove(node: N): void {
    const e = this.entries.get(node);
    if (!e) return;
    this.entries.delete(node);
    this.order.splice(this.order.indexOf(e), 1);
    this.host.removeChild(node);
    // removal never changes the relative order of the rest
  }

  /** Update the key of a node; marks dirty only when it changed. */
  setKey(node: N, key: number): void {
    const e = this.entries.get(node);
    if (!e || e.key === key) return;
    e.key = key;
    this.dirty = true;
  }

  markDirty(): void { this.dirty = true; }

  /** Re-sort if dirty. Returns true when a sort happened. Stable for equal keys (insertion order). */
  sort(): boolean {
    if (!this.dirty) return false;
    this.dirty = false;
    this.sortCount++;
    this.order.sort(byKey);
    const children = this.host.children;
    for (let i = 0; i < this.order.length; i++) {
      const n = (this.order[i] as Entry<N>).node;
      if (children[i] !== n) this.host.setChildIndex(n, i);
    }
    return true;
  }

  /** Nodes in draw order (back to front) as of the last sort. Test helper; allocates. */
  nodesInOrder(): N[] { return this.order.map((e) => e.node); }

  clear(): void {
    for (const e of this.order) this.host.removeChild(e.node);
    this.entries.clear();
    this.order.length = 0;
    this.dirty = false;
  }
}

function byKey<N>(a: Entry<N>, b: Entry<N>): number { return a.key - b.key; }
