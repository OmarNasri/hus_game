import type { Behaviour } from '../types';

/** Fraction of the storage cap below which (stock + on order) triggers an order. */
const REORDER_FRACTION = 0.3;
/** Fraction of the storage cap to refill to. */
const REFILL_FRACTION = 0.7;

/** Orders supplies when stock plus open orders drops below 30% of the storage cap. */
export const behaviour: Behaviour = {
  id: 'supplies', order: 10,
  run(ctx) {
    const cap = ctx.cfg.economy.supplyStorageCap;
    const have = ctx.snap.supplies + ctx.pendingSupplyUnits;
    if (have >= cap * REORDER_FRACTION) return;
    const size = ctx.cfg.economy.supplyBatchSize;
    let batches = Math.max(1, Math.floor((cap * REFILL_FRACTION - have) / size));
    while (batches > 0) {
      if (ctx.dispatch({ type: 'orderSupplies', batches }).ok) return;
      batches--;
    }
  },
};
