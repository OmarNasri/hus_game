import { describe, expect, it } from 'vitest';

// Real provider names are assembled from fragments so they never appear whole in the repo.
const FORBIDDEN: string[] = [
  ['Meh', 'ilä', 'inen'],
  ['Terve', 'ys', 'talo'],
  ['Pihl', 'aja', 'linna'],
].map((parts) => normalise(parts.join('')));

function normalise(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const FILES = import.meta.glob(['/src/**/*', '/config/**/*', '/assets/**/*', '/index.html'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('no real provider names', () => {
  const files = Object.keys(FILES);

  it('scans a non-trivial set of files', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it('finds none of the removed names (case and diacritics ignored)', () => {
    const hits: string[] = [];
    for (const f of files) {
      const text = normalise(FILES[f] ?? '');
      for (const bad of FORBIDDEN) if (text.includes(bad)) hits.push(`${f} contains a forbidden name`);
    }
    expect(hits).toEqual([]);
  });

  it('the normaliser really ignores case and diacritics', () => {
    expect(normalise(['MEH', 'ILÄ', 'INEN'].join(''))).toBe(FORBIDDEN[0]);
  });
});
