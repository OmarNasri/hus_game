/**
 * Economy module (order 70): supply orders and deliveries, daily rollover (wages, grant).
 * Runs before the core day close (order 89), so wages and grant land in the ended day's DayStats.
 * Discharge income (treatment) and call-in prices (staffing) are charged by those modules, not here.
 * Alerts (suppliesLow, debt) are raised by the strain module from the same state.
 */
import type { Command, CommandResult, GameConfig } from '../../../engine/contracts';
import { SimRestoreError } from '../core/errors';
import type { ModuleContext, SimModule } from '../core/module';
import type { MutableSnapshot } from '../core/snapshot';
import type { SimState } from '../core/state';
import { dailyGrant, nextEta, orderCost, orderDelayMin, validateOrder, wageBill, EPS } from './rules';
import type { EconomyExt, SupplyOrder } from './rules';

export * from './rules';
export const ECONOMY_ID = 'economy';
const ORDER = 70;

function defaults(): EconomyExt { return { orders: [] }; }

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Returns state.ext.economy, creating it if absent and raising SimRestoreError('corrupt') on a malformed shape. */
export function ensureExt(state: SimState): EconomyExt {
  const e = state.ext[ECONOMY_ID] as Partial<EconomyExt> | undefined;
  if (e === undefined) { const d = defaults(); state.ext[ECONOMY_ID] = d; return d; }
  if (typeof e !== 'object' || e === null || Array.isArray(e)) throw new SimRestoreError('corrupt', 'economy state must be an object');
  if (!Array.isArray(e.orders)) throw new SimRestoreError('corrupt', "economy state field 'orders' must be an array");
  for (const o of e.orders as unknown[]) {
    const r = o as Partial<SupplyOrder> | null;
    if (typeof r !== 'object' || r === null || !isNum(r.units) || r.units <= 0 || !isNum(r.remainingMin) || r.remainingMin < 0) {
      throw new SimRestoreError('corrupt', 'economy state has an invalid supply order');
    }
  }
  return e as EconomyExt;
}

function syncEta(state: SimState, ext: EconomyExt): void { state.supplyOrderEta = nextEta(ext.orders); }

function validateCommand(cmd: Command, ctx: ModuleContext): CommandResult {
  if (cmd.type !== 'orderSupplies') return { ok: false, reason: 'invalidState' };
  return validateOrder(ctx.state, ctx.cfg, ensureExt(ctx.state).orders, cmd.batches);
}

function applyCommand(cmd: Command, ctx: ModuleContext): void {
  if (cmd.type !== 'orderSupplies') return;
  const { state, cfg } = ctx;
  const ext = ensureExt(state);
  const cost = orderCost(state, cfg, cmd.batches);
  state.funds -= cost;
  state.dayStats.costs += cost;
  ext.orders.push({ units: cmd.batches * cfg.economy.supplyBatchSize, remainingMin: orderDelayMin(state, cfg) });
  syncEta(state, ext);
}

function deliver(ctx: ModuleContext, ext: EconomyExt): void {
  const { state, cfg, events } = ctx;
  if (ext.orders.length === 0) return;
  for (const o of ext.orders) o.remainingMin -= cfg.sim.minutesPerTick;
  const due = ext.orders.filter((o) => o.remainingMin <= EPS);
  if (due.length > 0) {
    ext.orders = ext.orders.filter((o) => o.remainingMin > EPS);
    for (const o of due) {
      const room = Math.max(0, cfg.economy.supplyStorageCap - state.supplies);
      const amount = Math.min(o.units, room); // the cap may have dropped (modifier) since ordering
      state.supplies += amount;
      events.emit({ type: 'suppliesDelivered', amount });
    }
  }
  syncEta(state, ext);
}

function rollover(ctx: ModuleContext): void {
  const { state, cfg } = ctx;
  const wages = wageBill(state);
  const grant = dailyGrant(state, cfg);
  state.funds += grant - wages;
  state.dayStats.costs += wages;
  state.dayStats.income += grant;
}

export const simModule: SimModule = {
  id: ECONOMY_ID,
  order: ORDER,
  commands: ['orderSupplies'],
  init(state: SimState, _cfg: GameConfig) {
    if (state.ext[ECONOMY_ID] === undefined) state.ext[ECONOMY_ID] = defaults();
    else ensureExt(state);
  },
  validateCommand,
  applyCommand,
  run(ctx) {
    const ext = ensureExt(ctx.state);
    deliver(ctx, ext);
    if (ctx.isDayEnd) rollover(ctx);
  },
  decorateSnapshot(snap: MutableSnapshot, state: SimState) {
    ensureExt(state);
    snap.supplyOrderEta = state.supplyOrderEta;
  },
};
