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
const TICKS = 600; // final scripted advance for playing.png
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
  const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Drain both pipes so the child can never block on a full buffer; keep a bounded tail for failure reports.
  const MAX_LOG = 20000;
  let serverLog = '';
  const capture = (tag) => (chunk) => {
    serverLog = (serverLog + `[${tag}] ${chunk}`).slice(-MAX_LOG);
  };
  server.stdout.on('data', capture('stdout'));
  server.stderr.on('data', capture('stderr'));
  server.on('error', (e) => { serverLog += `[spawn error] ${e.message}\n`; });
  let browser;
  const problems = [];
  let failed = false;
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

    const check = (cond, msg) => { if (!cond) problems.push(`check failed: ${msg}`); else console.log(`ok: ${msg}`); };
    const shot = async (name) => {
      await page.waitForTimeout(250);
      await page.screenshot({ path: join(shotDir, `${name}.png`) });
      console.log(`wrote artifacts/screenshots/${name}.png`);
    };
    const open = async (query) => {
      await page.goto(`${url}${query}`, { waitUntil: 'networkidle', timeout: NAV_TIMEOUT_MS });
      await page.waitForSelector('#app canvas', { timeout: NAV_TIMEOUT_MS });
      await page.waitForFunction(() => window.__game && window.__game.state !== 'Boot', null, { timeout: NAV_TIMEOUT_MS });
      await page.waitForTimeout(300);
    };
    const state = () => page.evaluate(() => window.__game.state);
    const view = () => page.evaluate(() => {
      const s = window.__game.snapshot();
      return { day: s.time.day, funds: s.funds, awaiting: s.awaitingNextDay, status: s.status, name: s.hospitalName, tick: s.tick };
    });
    /** Step the sim (scripted, no real-time dependence) until the state leaves Playing, at most `maxTicks`.
     *  With `play` a minimal scripted player acts every 100 ticks: rest tired staff, reorder supplies. */
    const playUntilStops = (maxTicks, play = false) => page.evaluate(([n, doPlay]) => {
      const g = window.__game;
      for (let i = 0; i < n && g.state === 'Playing'; i += 100) {
        if (doPlay) {
          const s = g.snapshot();
          for (const m of s.staff) if (m.fatigue > 65 && m.state !== 'resting') g.dispatch({ type: 'restStaff', staffId: m.id });
          if (s.supplies < 15) g.dispatch({ type: 'orderSupplies', batches: 1 });
        }
        g.stepTicks(100);
      }
      return g.state;
    }, [maxTicks, play]);
    const clickAction = (action) => page.click(`[data-action="${action}"]`, { timeout: 5000 });

    // ---- English: menu, new game with a name, 2 scripted days, league, summary, save, reload, continue -------------
    await open('?lang=en&seed=7');
    check((await state()) === 'MainMenu', 'boots into the main menu');
    await shot('m1-en-menu');
    await page.fill('[data-field="hospitalName"]', 'Smoke General');
    await clickAction('newGame');
    check((await state()) === 'Playing', 'menu starts a game');
    check((await view()).name === 'Smoke General', 'hospital name reaches the sim');
    // scripted commands through window.__game
    const cmds = [{ type: 'orderSupplies', batches: 1 }, { type: 'setPolicy', policy: 'acuity' }, { type: 'callInStaff', role: 'nurse' }];
    for (const c of cmds) {
      const r = await page.evaluate((cmd) => window.__game.dispatch(cmd), c);
      console.log(`dispatch ${c.type}: ${JSON.stringify(r)}`);
    }
    await page.evaluate(() => window.__game.stepTicks(1500));
    // let the real loop run for a while: perf info at mid-day
    await page.waitForTimeout(2500);
    check((await state()) === 'Playing', 'still playing mid-day');
    await shot('m1-en-midday');
    const perf = await page.evaluate(() => window.__game.renderStats());
    console.log(`PERF (mid-day, software GL, information only): ${JSON.stringify(perf)}`);
    await page.keyboard.press('l');
    await page.waitForTimeout(300);
    await shot('m1-en-league');
    await page.keyboard.press('Escape');

    check((await playUntilStops(20000, true)) === 'DaySummary', 'day 1 ends with the summary');
    await shot('m1-en-daysummary');
    const afterDay1 = await view();
    check(afterDay1.awaiting && afterDay1.day === 2, `day 1 summary: sim awaiting day 2 (day ${afterDay1.day})`);
    await clickAction('nextDay');
    check((await state()) === 'Playing', 'Next day resumes play');
    const speedOk = await page.evaluate(() => window.__game.snapshot().speed);
    check(speedOk === 1, `speed is 1 after the next day (got ${speedOk})`);
    const st2 = await playUntilStops(20000, true);
    if (st2 === 'GameOver') console.log(`collapse: ${JSON.stringify(await page.evaluate(() => { const x = window.__game.snapshot(); return { cause: x.collapseCause, funds: x.funds, strain: x.strain, day: x.time.day, staff: x.staff.length, pol: x.policy }; }))}`);
    check(st2 === 'DaySummary', `day 2 ends with the summary (state ${st2})`);
    const saved = await view();
    check(saved.day === 3 && saved.awaiting, `day 2 summary reached (day ${saved.day})`);
    const slots = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hus.save.')));
    check(slots.some((k) => k.includes('auto-')), `autosave written at day end (${slots.join(', ')})`);

    // reload the page, continue, compare
    await open('?lang=en&seed=7');
    check((await state()) === 'MainMenu', 'reload lands in the main menu');
    const contDisabled = await page.$eval('[data-action="continue"]', (b) => b.disabled);
    check(!contDisabled, 'Continue is enabled after reload');
    await clickAction('continue');
    check((await state()) === 'DaySummary', 'Continue restores the day-end save into the day summary');
    const restored = await view();
    check(restored.day === saved.day && restored.funds === saved.funds && restored.name === 'Smoke General',
      `restored day ${restored.day} funds ${restored.funds} matches saved day ${saved.day} funds ${saved.funds}`);
    await clickAction('nextDay');
    check((await state()) === 'Playing', 'play continues after loading');
    await page.waitForTimeout(500);

    // pause menu and manual save
    await page.keyboard.press('Escape');
    check((await state()) === 'Paused', 'Escape pauses');
    await clickAction('saveGame');
    await clickAction('slot-manual-1');
    const manual = await page.evaluate(() => Object.keys(localStorage).some((k) => k === 'hus.save.manual-1'));
    check(manual, 'manual save to slot 1');
    await page.keyboard.press('Escape');

    // forced game over: idle run (no commands), collapses by debt
    await open('?lang=en&seed=3&autostart=1');
    let overDay = 0;
    for (let i = 0; i < 30; i++) {
      const st = await playUntilStops(20000);
      if (st === 'GameOver') { overDay = (await view()).day; break; }
      if (st === 'DaySummary') await page.evaluate(() => window.__game.dispatch({ type: 'startNextDay' }));
      else break;
    }
    check((await state()) === 'GameOver', `idle run ends in Game over (day ${overDay})`);
    await shot('m1-en-gameover');
    const hasAuto = await page.$('[data-action="loadAutosave"]:not([disabled])');
    check(!!hasAuto, 'Game over offers the last autosave');
    await clickAction('retry');
    check((await state()) === 'Playing' && (await view()).tick < 50, 'Retry starts a fresh game');

    // ---- Finnish: same screens once, and language persistence ------------------------------------------------
    await open('?lang=fi&seed=7');
    await shot('m1-fi-menu');
    await clickAction('newGame');
    await page.evaluate(() => window.__game.stepTicks(1500));
    await page.waitForTimeout(1500);
    await shot('m1-fi-midday');
    await page.keyboard.press('l');
    await page.waitForTimeout(300);
    await shot('m1-fi-league');
    await page.keyboard.press('Escape');
    check((await playUntilStops(20000, true)) === 'DaySummary', 'fi: day ends');
    await shot('m1-fi-daysummary');
    await open('?lang=fi&seed=3&autostart=1');
    for (let i = 0; i < 30; i++) {
      const st = await playUntilStops(20000);
      if (st === 'DaySummary') await page.evaluate(() => window.__game.dispatch({ type: 'startNextDay' }));
      else break;
    }
    check((await state()) === 'GameOver', 'fi: idle run ends in Game over');
    await shot('m1-fi-gameover');

    await open('');
    await page.click('[data-action="lang-fi"]');
    await open('');
    const docLang = await page.evaluate(() => document.documentElement.lang);
    check(docLang === 'fi', `language choice persists after reload (lang=${docLang})`);
    await page.evaluate(() => { localStorage.clear(); });

    await page.evaluate((n) => window.__game.stepTicks(n), TICKS);
    await page.screenshot({ path: join(shotDir, 'playing.png') });
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    if (failed || problems.length) console.error(`--- preview server output ---\n${serverLog || '(none)'}\n--- end ---`);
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
