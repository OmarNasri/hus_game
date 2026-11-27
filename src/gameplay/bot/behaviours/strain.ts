import type { Behaviour } from '../types';

/** Funds that must remain after paying for a call-in (EUR). */
const FUNDS_BUFFER = 300;
/** Game minutes between two call-ins. */
const CALL_IN_COOLDOWN_MIN = 360;
/** Fatigue (0..100) from which an idle member is sent to rest. */
const REST_AT = 80;

/** Rests exhausted staff, and calls in a nurse (or a doctor when the doctors are the bottleneck) on high strain. */
export const behaviour: Behaviour = {
  id: 'strain', order: 30,
  run(ctx) {
    const { snap, cfg, mem } = ctx;
    for (const s of snap.staff) {
      if (s.state === 'idle' && s.fatigue >= REST_AT && !s.temporary) ctx.dispatch({ type: 'restStaff', staffId: s.id });
    }
    if (snap.strain < cfg.strain.warnAt) return;
    const minPerTick = cfg.sim.minutesPerTick;
    if ((snap.tick - (mem['callInTick'] ?? -1e9)) * minPerTick < CALL_IN_COOLDOWN_MIN) return;
    if (snap.staff.some((s) => s.temporary)) return;
    const waitingAcute = snap.patients.some((p) => p.phase === 'waiting' && p.acuity <= 2);
    const role = waitingAcute && snap.staff.filter((s) => s.role === 'doctor').length < 3 ? 'doctor' : 'nurse';
    const price = cfg.staff.callInCostByRole[role];
    if (snap.funds - price < FUNDS_BUFFER) return;
    if (ctx.dispatch({ type: 'callInStaff', role }).ok) mem['callInTick'] = snap.tick;
  },
};
