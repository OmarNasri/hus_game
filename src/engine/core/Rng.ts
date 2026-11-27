import type { IRng } from '../contracts';

/** FNV-1a 32-bit hash of a string, mixed with a seed. Used to derive fork seeds. */
function hashLabel(seed: number, label: string): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < label.length; i++) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // final avalanche
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Seeded mulberry32 RNG. Fully deterministic; the whole stream state is one uint32.
 * `fork(label)` derives a child from this stream's ORIGINAL seed and the label, so a fork does not
 * depend on how many numbers the parent has drawn, and calling fork twice with one label yields
 * two identical streams. Callers keep the fork and save its own `state()`.
 */
export class Rng implements IRng {
  private s: number;
  private readonly seed: number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.s = this.seed;
  }

  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(minIncl: number, maxExcl: number): number {
    if (!(maxExcl > minIncl)) throw new RangeError(`Rng.int: empty range [${minIncl}, ${maxExcl})`);
    return minIncl + Math.floor(this.next() * (maxExcl - minIncl));
  }

  pick<T>(a: readonly T[]): T {
    if (a.length === 0) throw new RangeError('Rng.pick: empty array');
    return a[Math.floor(this.next() * a.length)] as T;
  }

  weighted<T>(items: readonly { item: T; weight: number }[]): T {
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      const w = items[i]!.weight;
      if (w < 0 || !Number.isFinite(w)) throw new RangeError('Rng.weighted: invalid weight');
      total += w;
    }
    if (!(total > 0)) throw new RangeError('Rng.weighted: no positive weight');
    let r = this.next() * total;
    let last = -1;
    for (let i = 0; i < items.length; i++) {
      const w = items[i]!.weight;
      if (w <= 0) continue;
      last = i;
      if (r < w) return items[i]!.item;
      r -= w;
    }
    return items[last]!.item; // float rounding fallthrough
  }

  fork(label: string): IRng {
    return new Rng(hashLabel(this.seed, label));
  }

  state(): number {
    return this.s;
  }

  setState(s: number): void {
    this.s = s >>> 0;
  }
}
