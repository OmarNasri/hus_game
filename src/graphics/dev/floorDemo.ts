/** Dev visual check: mounts the renderer with mock config/snapshot. Used by screenshot tooling, never by the game. */
import { PixiRenderer } from '../PixiRenderer';
import { mockGameConfig, mockSnapshot, mockTranslate } from './mockSnapshot';

export async function mountFloorDemo(host: HTMLElement, tier = 1): Promise<PixiRenderer> {
  const r = new PixiRenderer();
  await r.init(host, mockGameConfig(), mockTranslate);
  r.render(mockSnapshot(tier), 0, 1);
  return r;
}
