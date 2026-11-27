// Headless smoke test: build, serve with vite preview, load in Chromium (software WebGL),
// fail on console.error / pageerror, write screenshots to artifacts/screenshots/.
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const shotDir = join(root, 'artifacts', 'screenshots');
const TICKS = 600;
const NAV_TIMEOUT_MS = 30000;

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright');
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const candidates = [
    ['chromium_headless_shell-', (d) => join(d, `chrome-headless-shell-linux${arch === 'arm64' ? '-arm64' : ''}`, 'chrome-headless-shell')],
    ['chromium-', (d) => join(d, `chrome-linux${arch === 'arm64' ? '-arm64' : ''}`, 'chrome')],
  ];
  if (existsSync(cache)) {
    const dirs = readdirSync(cache).sort().reverse();
    for (const [prefix, exe] of candidates) {
      for (const d of dirs.filter((n) => n.startsWith(prefix))) {
        const p = exe(join(cache, d));
        if (existsSync(p)) return p;
      }
    }
  }
  throw new Error(`No cached Chromium found under ${cache}. Set CHROMIUM_PATH.`);
}

function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.status === 200) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const build = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
  if (build.status !== 0) throw new Error('build failed');

  mkdirSync(shotDir, { recursive: true });
  const port = await freePort();
  const url = `http://127.0.0.1:${port}/`;
  const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let browser;
  const problems = [];
  try {
    await waitForHttp(url);
    browser = await chromium.launch({
      executablePath: findChromium(),
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console.error: ${m.text()}`);
      else if (m.type() === 'warning') console.log(`[warn] ${m.text()}`);
    });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => console.log(`[requestfailed] ${r.url()}`));

    await page.goto(url, { waitUntil: 'networkidle', timeout: NAV_TIMEOUT_MS });
    await page.waitForSelector('#app canvas', { timeout: NAV_TIMEOUT_MS });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(shotDir, 'boot.png') });
    console.log('wrote artifacts/screenshots/boot.png');

    const hasGame = await page.evaluate(() => typeof window.__game !== 'undefined');
    if (!hasGame) {
      console.log('NOTE: window.__game missing (expected until T-008); skipping playing.png');
    } else {
      await page.evaluate((n) => window.__game.stepTicks(n), TICKS);
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(shotDir, 'playing.png') });
      console.log(`advanced ${TICKS} ticks, wrote artifacts/screenshots/playing.png`);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
  }
  if (problems.length) {
    console.error('SMOKE FAILED:\n' + problems.join('\n'));
    process.exit(1);
  }
  console.log('smoke OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
