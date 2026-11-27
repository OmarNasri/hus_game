import type { LayoutConfig } from '../../engine/contracts/config';
import type { PlanBounds } from '../iso/projection';

type Room = LayoutConfig['rooms'][number];

/** A room is visible when its unlock tier has been reached. */
export function isRoomUnlocked(room: Room, tier: number): boolean {
  return room.unlockTier <= tier;
}

/** Plan extent (tiles, origin 0,0) of the rooms unlocked at `tier`. Grows with the layout, no code change needed. */
export function planBoundsAtTier(layout: LayoutConfig, tier: number): PlanBounds {
  let w = 0;
  let h = 0;
  for (const r of layout.rooms) {
    if (!isRoomUnlocked(r, tier)) continue;
    if (r.x + r.w > w) w = r.x + r.w;
    if (r.y + r.h > h) h = r.y + r.h;
  }
  return { w, h };
}
