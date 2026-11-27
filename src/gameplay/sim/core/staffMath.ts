/** Staff speed helpers. T-032 extends this with skill and fatigue. */
import type { StaffRec } from './state';

/** Work-speed multiplier of a staff member (1 = neutral). */
export function staffSpeedMult(_staff: StaffRec): number {
  return 1;
}
