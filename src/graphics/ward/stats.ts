/**
 * Render stats (T-019 dev hook): draw calls per frame (counted by wrapping the GL draw entry points, since Pixi v8
 * has no public counter) and a rolling FPS average from the frame deltas. No allocation per frame.
 */
export interface RenderStats {
  /** GL draw calls issued by the last rendered frame */
  drawCalls: number;
  /** average FPS over the last `FPS_WINDOW` frames (0 until a frame was measured) */
  fps: number;
  /** display objects under the world container (all layers) */
  displayObjects: number;
  patients: number;
  staff: number;
  slots: number;
  depthSorts: number;
}

export const FPS_WINDOW = 60;
const DRAW_FNS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const;
type DrawFn = (typeof DRAW_FNS)[number];

export class FrameStats {
  drawCalls = 0;
  private count = 0;
  private gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  private readonly originals = new Map<DrawFn, unknown>();
  private readonly dts = new Float64Array(FPS_WINDOW);
  private n = 0;
  private head = 0;
  private sum = 0;

  /** Start counting draws on `gl` (idempotent per context). */
  attach(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.detach();
    this.gl = gl;
    const rec = gl as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of DRAW_FNS) {
      const orig = rec[name];
      if (typeof orig !== 'function') continue;
      this.originals.set(name, orig);
      rec[name] = (a: unknown, b: unknown, c: unknown, d: unknown, e: unknown): unknown => { this.count++; return orig.call(gl, a, b, c, d, e); };
    }
  }

  detach(): void {
    const gl = this.gl as unknown as Record<string, unknown> | null;
    if (gl) for (const [name, orig] of this.originals) gl[name] = orig;
    this.originals.clear();
    this.gl = null;
  }

  beginFrame(): void { this.count = 0; }
  endFrame(frameDtSec: number): void {
    this.drawCalls = this.count;
    if (frameDtSec > 0) {
      this.sum += frameDtSec - this.dts[this.head]!;
      this.dts[this.head] = frameDtSec;
      this.head = (this.head + 1) % FPS_WINDOW;
      if (this.n < FPS_WINDOW) this.n++;
    }
  }
  get fps(): number { return this.n > 0 && this.sum > 0 ? this.n / this.sum : 0; }
}
