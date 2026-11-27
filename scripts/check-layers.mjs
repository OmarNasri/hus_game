// Fails if layering rules from ARCHITECTURE.md are violated.
// gameplay -> may not import graphics/ui/audio/app; graphics/ui/audio -> may not import gameplay/app.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const forbidden = {
  gameplay: ['graphics', 'ui', 'audio', 'app'],
  graphics: ['gameplay', 'app'],
  ui: ['gameplay', 'app'],
  audio: ['gameplay', 'app'],
};
const exts = /\.(ts|tsx|js|mjs|jsx)$/;
const importRe = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (exts.test(name)) yield p;
  }
}

const violations = [];
let files = 0;
for (const layer of Object.keys(forbidden)) {
  const dir = join(src, layer);
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    files++;
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of text.matchAll(importRe)) {
      const spec = m[1];
      let target = null;
      if (spec.startsWith('.')) {
        const rel = relative(src, resolve(dirname(file), spec)).split(sep);
        if (rel[0] !== '..') target = rel[0];
      } else if (spec.startsWith('/src/') || spec.startsWith('src/')) {
        target = spec.replace(/^\/?src\//, '').split('/')[0];
      }
      if (target && forbidden[layer].includes(target)) {
        violations.push(`${relative(root, file)}: src/${layer} must not import src/${target} ("${spec}")`);
      }
    }
  }
}
if (violations.length) {
  console.error('Layer violations:\n' + violations.join('\n'));
  process.exit(1);
}
console.log(`check:layers OK (${files} files scanned)`);
