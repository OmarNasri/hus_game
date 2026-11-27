// Usage: npm run sim:report -- --seed 1 --days 10 [--bot idle]
// vite-node is not installed (vitest 5 dropped it), so this loads the TypeScript sources through a
// middleware-mode Vite server (ssrLoadModule), which also resolves the bundled config import.meta.glob.
import { createServer } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const seed = Number(opt('seed', '1')) >>> 0;
const days = Math.max(1, Number(opt('days', '10')) | 0);

const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
try {
  const { formatReport, IdleBot } = await server.ssrLoadModule('/src/gameplay/bot/index.ts');
  const bot = opt('bot', 'sane') === 'idle' ? IdleBot : undefined;
  console.log(formatReport(seed, days, bot ? { bot } : {}));
} finally {
  await server.close();
}
