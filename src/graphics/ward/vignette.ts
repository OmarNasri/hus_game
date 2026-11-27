/** Strain vignette alpha (T-019). Driven by `snapshot.strainLevel` and `snapshot.strain`, never a hard-coded threshold. */
import type { StrainLevel } from '../../engine/contracts/types';
import { VIGNETTE_ALPHA_CRITICAL, VIGNETTE_ALPHA_WARN } from './style';

/** Overlay alpha 0..1: 0 while ok; warn and critical interpolate over strain 0..100 within their own ranges. */
export function vignetteAlpha(level: StrainLevel, strain: number): number {
  if (level === 'ok') return 0;
  const t = strain <= 0 ? 0 : strain >= 100 ? 1 : strain / 100;
  const [a, b] = level === 'critical' ? VIGNETTE_ALPHA_CRITICAL : VIGNETTE_ALPHA_WARN;
  return a + (b - a) * t;
}
