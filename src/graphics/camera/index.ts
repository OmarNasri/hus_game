/**
 * Isometric camera controller (T-026). The renderer applies `transform` to its `world` container every render().
 * Pure maths (`zoomAt`, `clampPan`, `screenToWorld`) is exported for tests; the controller adds input handling.
 * Input: wheel = zoom about cursor, right/middle drag = pan, arrow keys = pan (ignored while typing). F (fit) and the letter hotkeys belong to the UI keymap (A = admit), so the camera does not bind letters.
 * Left click is left alone (picking). Call `attach(el)` once and `update(dtSec)` every frame; `dispose()` removes listeners.
 */
import { fitTransform, type CameraTransform, type ScreenRect } from '../iso/fit';

export interface ICameraController {
  /** Fit the plan to the host. */
  fitToView(): void;
  /** Current world-container transform (position px + uniform scale). */
  readonly transform: Readonly<CameraTransform>;
}

/** Everything the camera needs to know about the current view. Supplied by the renderer (bounds grow with tier). */
export interface CameraView { rect: ScreenRect; hostW: number; hostH: number }

export interface CameraLimits {
  zoomMin: number; zoomMax: number; wheelZoomStep: number; fitPaddingPx: number; panSpeedPxPerSec: number;
}

/** Minimum on-screen overlap (px) between the plan and the host that clamping preserves. */
export const MIN_VISIBLE_PX = 96;

/** Zoom by `factor` keeping the world point under screen (cx, cy) fixed. Writes into and returns `out` (may be `t`). */
export function zoomAt(
  t: CameraTransform, cx: number, cy: number, factor: number, zoomMin: number, zoomMax: number, out: CameraTransform,
): CameraTransform {
  const s = Math.min(zoomMax, Math.max(zoomMin, t.scale * factor));
  const k = s / t.scale;
  out.x = cx - (cx - t.x) * k;
  out.y = cy - (cy - t.y) * k;
  out.scale = s;
  return out;
}

/** Clamp position so at least `minVisible` px of the plan rect stays inside the host. Writes into `t`. */
export function clampPan(
  t: CameraTransform, rect: ScreenRect, hostW: number, hostH: number, minVisible: number = MIN_VISIBLE_PX,
): CameraTransform {
  const s = t.scale;
  const mx = Math.min(minVisible, hostW / 2, ((rect.maxX - rect.minX) * s) / 2);
  const my = Math.min(minVisible, hostH / 2, ((rect.maxY - rect.minY) * s) / 2);
  t.x = Math.min(hostW - mx - rect.minX * s, Math.max(mx - rect.maxX * s, t.x));
  t.y = Math.min(hostH - my - rect.minY * s, Math.max(my - rect.maxY * s, t.y));
  return t;
}

/** Inverse of the world-container transform (same maths as PixiRenderer.handleTap). */
export function screenToWorld(t: CameraTransform, sx: number, sy: number, out: { x: number; y: number }): { x: number; y: number } {
  out.x = (sx - t.x) / t.scale;
  out.y = (sy - t.y) / t.scale;
  return out;
}

const DEFAULT_LIMITS: CameraLimits = { zoomMin: 0.35, zoomMax: 2, wheelZoomStep: 1.1, fitPaddingPx: 48, panSpeedPxPerSec: 600 };

function isTextTarget(el: unknown): boolean {
  const e = el as { tagName?: string; isContentEditable?: boolean } | null;
  if (!e || !e.tagName) return false;
  const n = e.tagName;
  return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT' || e.isContentEditable === true;
}

export class CameraController implements ICameraController {
  readonly transform: CameraTransform = { x: 0, y: 0, scale: 1 };
  private limits: CameraLimits;
  private viewProvider: (() => CameraView) | null = null;
  private fitProvider: (() => CameraTransform) | null = null;
  private target: HTMLElement | null = null;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private readonly keys = new Set<string>();

  constructor(limits: Partial<CameraLimits> = {}) { this.limits = { ...DEFAULT_LIMITS, ...limits }; }

  setLimits(l: Partial<CameraLimits>): void { this.limits = { ...this.limits, ...l }; }
  /** Supplies plan rect + host size (enables fit, clamp). */
  setViewProvider(f: () => CameraView): void { this.viewProvider = f; }
  /** Legacy T-005 hook; used only when no view provider is set. */
  setFitProvider(f: () => CameraTransform): void { this.fitProvider = f; }

  fitToView(): void {
    const v = this.viewProvider?.();
    if (v) {
      const l = this.limits;
      const t = fitTransform(v.rect, v.hostW, v.hostH, l.fitPaddingPx, l.zoomMin, l.zoomMax);
      this.transform.x = t.x; this.transform.y = t.y; this.transform.scale = t.scale;
    } else {
      const t = this.fitProvider ? this.fitProvider() : { x: 0, y: 0, scale: 1 };
      this.transform.x = t.x; this.transform.y = t.y; this.transform.scale = t.scale;
    }
  }

  zoomAtPoint(cx: number, cy: number, factor: number): void {
    zoomAt(this.transform, cx, cy, factor, this.limits.zoomMin, this.limits.zoomMax, this.transform);
    this.clamp();
  }

  panBy(dx: number, dy: number): void {
    this.transform.x += dx;
    this.transform.y += dy;
    this.clamp();
  }

  /** Re-apply the pan clamp (call after resize or tier change). */
  clamp(): void {
    const v = this.viewProvider?.();
    if (v) clampPan(this.transform, v.rect, v.hostW, v.hostH);
  }

  /** Per-frame key panning. Pressing a key moves the view in that direction. */
  update(dtSec: number): void {
    if (this.keys.size === 0) return;
    const d = this.limits.panSpeedPxPerSec * dtSec;
    const k = this.keys;
    const dx = (k.has('arrowleft') ? 1 : 0) - (k.has('arrowright') ? 1 : 0);
    const dy = (k.has('arrowup') ? 1 : 0) - (k.has('arrowdown') ? 1 : 0);
    if (dx !== 0 || dy !== 0) this.panBy(dx * d, dy * d);
  }

  attach(el: HTMLElement): void {
    this.dispose();
    this.target = el;
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('contextmenu', this.onContext);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    const el = this.target;
    if (el) {
      el.removeEventListener('wheel', this.onWheel);
      el.removeEventListener('pointerdown', this.onDown);
      el.removeEventListener('contextmenu', this.onContext);
      window.removeEventListener('pointermove', this.onMove);
      window.removeEventListener('pointerup', this.onUp);
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onBlur);
    }
    this.target = null;
    this.dragging = false;
    this.keys.clear();
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const r = this.target!.getBoundingClientRect();
    const f = this.limits.wheelZoomStep;
    this.zoomAtPoint(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? f : 1 / f);
  };
  private readonly onDown = (e: PointerEvent): void => {
    if (e.button !== 1 && e.button !== 2) return; // left click is reserved for picking
    this.dragging = true;
    this.lastX = e.clientX; this.lastY = e.clientY;
    e.preventDefault();
  };
  private readonly onMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.panBy(e.clientX - this.lastX, e.clientY - this.lastY);
    this.lastX = e.clientX; this.lastY = e.clientY;
  };
  private readonly onUp = (): void => { this.dragging = false; };
  private readonly onContext = (e: Event): void => { e.preventDefault(); };
  private readonly onBlur = (): void => { this.keys.clear(); this.dragging = false; };
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (isTextTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k.startsWith('arrow')) {
      this.keys.add(k);
      if (k.startsWith('arrow')) e.preventDefault();
    }
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.key.toLowerCase()); };
}

/** Kept for T-005 compatibility. */
export type IdentityCamera = CameraController;
export function createCamera(limits?: Partial<CameraLimits>): CameraController { return new CameraController(limits); }
