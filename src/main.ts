import { Application } from 'pixi.js';

/** Placeholder background colour (hex RGB) until the real renderer lands. */
const PLACEHOLDER_BACKGROUND = 0x2a6f97;

async function boot(): Promise<void> {
  const host = document.getElementById('app');
  if (!host) throw new Error('#app element not found');
  const app = new Application();
  await app.init({
    background: PLACEHOLDER_BACKGROUND,
    resizeTo: host,
    antialias: true,
  });
  host.appendChild(app.canvas);
}

void boot();
