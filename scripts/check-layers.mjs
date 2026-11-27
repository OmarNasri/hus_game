// Fails if layering rules from ARCHITECTURE.md are violated.
// engine -> may not import gameplay/graphics/ui/audio/app (base layer, contracts included).
// gameplay -> may not import graphics/ui/audio/app; graphics/ui/audio -> may not import gameplay/app.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, dirname, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
export const forbidden = {
  engine: ['gameplay', 'graphics', 'ui', 'audio', 'app'],
  gameplay: ['graphics', 'ui', 'audio', 'app'],
  graphics: ['gameplay', 'app'],
  ui: ['gameplay', 'app'],
  audio: ['gameplay', 'app'],
};
const exts = /\.(ts|tsx|js|mjs|jsx)$/;
export const importRe = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

/** Removes block and line comments (also trailing ones) without touching string contents such as 'http://x'. */
export function stripComments(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === '/' && n === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      out += ' ';
    } else if (c === '/' && n === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== c && !(text[j] === '\n' && c !== '`')) j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Layer violations for one file's text. `file` is a path relative to src, using sep. */
export function findViolations(layer, fileRel, text, srcDir) {
  const found = [];
  const file = join(srcDir, fileRel);
  for (const m of stripComments(text).matchAll(importRe)) {
    const spec = m[1];
    let target = null;
    if (spec.startsWith('.')) {
      const rel = relative(srcDir, resolve(dirname(file), spec)).split(sep);
      if (rel[0] !== '..') target = rel[0];
    } else if (spec.startsWith('/src/') || spec.startsWith('src/')) {
      target = spec.replace(/^\/?src\//, '').split('/')[0];
    }
    if (target && forbidden[layer].includes(target)) found.push({ layer, target, spec });
  }
  return found;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (exts.test(name)) yield p;
  }
}

function main() {
  const violations = [];
  let files = 0;
  for (const layer of Object.keys(forbidden)) {
    const dir = join(src, layer);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir)) {
      files++;
      for (const v of findViolations(layer, relative(src, file), readFileSync(file, 'utf8'), src)) {
        violations.push(`${relative(root, file)}: src/${layer} must not import src/${v.target} ("${v.spec}")`);
      }
    }
  }
  if (violations.length) {
    console.error('Layer violations:\n' + violations.join('\n'));
    process.exit(1);
  }
  console.log(`check:layers OK (${files} files scanned)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
