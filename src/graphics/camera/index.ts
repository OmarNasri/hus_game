/**
 * Camera controller STUB (T-005). T-026 replaces this file with pan/zoom/fit.
 * The renderer applies `transform` to its `world` container. This identity implementation only moves when the
 * renderer injects a fit provider (so the plan is visible before T-026 exists).
 */
import type { CameraTransform } from '../iso/fit';

export interface ICameraController {
  /** Fit the plan to the host. */
  fitToView(): void;
  /** Current world-container transform (position px + uniform scale). */
  readonly transform: Readonly<CameraTransform>;
}

export class IdentityCamera implements ICameraController {
  readonly transform: CameraTransform = { x: 0, y: 0, scale: 1 };
  private fitProvider: (() => CameraTransform) | null = null;

  /** Renderer supplies how to compute the fit transform. */
  setFitProvider(f: () => CameraTransform): void { this.fitProvider = f; }

  fitToView(): void {
    const t = this.fitProvider ? this.fitProvider() : { x: 0, y: 0, scale: 1 };
    this.transform.x = t.x;
    this.transform.y = t.y;
    this.transform.scale = t.scale;
  }
}

export function createCamera(): IdentityCamera { return new IdentityCamera(); }
