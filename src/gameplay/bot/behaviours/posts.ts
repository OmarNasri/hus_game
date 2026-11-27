import type { Behaviour } from '../types';

/** Ticks between two post moves, so staff are not shuffled back and forth. */
const MOVE_COOLDOWN_TICKS = 60;
/** Emergency nurses kept at the front door. */
const MIN_EMERGENCY_NURSES = 1;

/** Keeps posts balanced: enough ward nurses to cover the occupied (or queued) beds, the rest at the emergency desk. */
export const behaviour: Behaviour = {
  id: 'posts', order: 20,
  run(ctx) {
    const { snap, cfg, mem } = ctx;
    if (snap.tick - (mem['postMoveTick'] ?? -1e9) < MOVE_COOLDOWN_TICKS) return;
    const bedsUsed = snap.slots.filter((s) => s.kind === 'bed' && !s.locked && s.occupantId !== null).length;
    const needed = Math.max(1, Math.ceil(bedsUsed / cfg.sim.wardCoverage));
    const nurses = snap.staff.filter((s) => s.role === 'nurse' && s.state !== 'offShift');
    const ward = nurses.filter((s) => s.post === 'ward');
    const front = nurses.filter((s) => s.post === 'emergency');
    if (ward.length < needed && front.length > MIN_EMERGENCY_NURSES) {
      const pick = front.find((s) => s.state === 'idle');
      if (pick && ctx.dispatch({ type: 'setPost', staffId: pick.id, post: 'ward' }).ok) mem['postMoveTick'] = snap.tick;
    } else if (ward.length > needed && ward.length > 1) {
      const pick = ward.find((s) => s.state === 'idle');
      if (pick && ctx.dispatch({ type: 'setPost', staffId: pick.id, post: 'emergency' }).ok) mem['postMoveTick'] = snap.tick;
    }
  },
};
