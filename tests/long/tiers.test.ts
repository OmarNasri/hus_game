import { describe, expect, it } from 'vitest';

describe('long test tier', () => {
  it('runs only under npm run test:long', () => {
    expect(true).toBe(true);
  });
});
