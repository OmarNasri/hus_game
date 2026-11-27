import { describe, expect, it } from 'vitest';
import { marketCfg, rivalsCfg } from './fixtures';

describe('market config', () => {
  it('weights sum to 100', () => {
    expect(Object.values(marketCfg().weights).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('rivals have unique ids and ordered stages starting day 1', () => {
    const r = rivalsCfg();
    expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
    for (const x of r) { expect(x.stages[0]?.fromDay).toBe(1); }
  });
});
