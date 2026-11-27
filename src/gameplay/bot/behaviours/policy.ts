import type { Behaviour } from '../types';

/** Acuity-first admission policy (set once). */
export const behaviour: Behaviour = {
  id: 'policy', order: 0,
  run(ctx) {
    if (ctx.snap.policy !== 'acuity') ctx.dispatch({ type: 'setPolicy', policy: 'acuity' });
  },
};
