/** Pure economy rules (T-015): order pricing, storage limits, wage bill, day-end accounting. No state mutation here. */
import type { CommandResult, GameConfig, Minutes } from '../../../engine/contracts';
import { getMod } from '../core/modifiers';
import type { SimState } from '../core/state';
import { tierConfig } from '../core/tier';

export const EPS = 1e-9;

/** One supply order on its way. */
export interface SupplyOrder {
  /** supply units that arrive */
  units: number;
  /** game minutes until delivery */
  remainingMin: Minutes;
}

/** Module-private serialisable state. */
export interface EconomyExt {
  orders: SupplyOrder[];
}

/** Whole euros for an order of `batches`: batches x batchSize x unit cost x supplyCostMult, rounded. */
export function orderCost(state: SimState, cfg: GameConfig, batches: number): number {
  return Math.round(batches * cfg.economy.supplyBatchSize * cfg.economy.supplyUnitCost * getMod(state, 'supplyCostMult'));
}

/** Game minutes an order placed now takes to arrive. */
export function orderDelayMin(state: SimState, cfg: GameConfig): Minutes {
  return cfg.economy.supplyDelayMin * getMod(state, 'supplyDelayMult');
}

/** Units already on order. */
export function unitsOnOrder(orders: readonly SupplyOrder[]): number {
  let n = 0;
  for (const o of orders) n += o.units;
  return n;
}

/** Soonest delivery in game minutes, or null when nothing is on order. */
export function nextEta(orders: readonly SupplyOrder[]): Minutes | null {
  if (orders.length === 0) return null;
  let m = Infinity;
  for (const o of orders) m = Math.min(m, o.remainingMin);
  return Math.max(0, m);
}

/** Validates an orderSupplies command: whole positive batches, storage room (stock plus open orders), affordable. */
export function validateOrder(state: SimState, cfg: GameConfig, orders: readonly SupplyOrder[], batches: number): CommandResult {
  if (!Number.isInteger(batches) || batches <= 0) return { ok: false, reason: 'notAllowed' };
  const units = batches * cfg.economy.supplyBatchSize;
  if (state.supplies + unitsOnOrder(orders) + units > cfg.economy.supplyStorageCap + EPS) return { ok: false, reason: 'notAllowed' };
  if (state.funds + EPS < orderCost(state, cfg, batches)) return { ok: false, reason: 'insufficientFunds' };
  return { ok: true };
}

/** Largest batch count that fits the storage cap right now. */
export function maxBatches(state: SimState, cfg: GameConfig, orders: readonly SupplyOrder[]): number {
  const room = cfg.economy.supplyStorageCap - state.supplies - unitsOnOrder(orders);
  return Math.max(0, Math.floor((room + EPS) / cfg.economy.supplyBatchSize));
}

/** Daily wage bill of permanent staff (called-in temporary staff are paid through their call-in price), times wageMult. */
export function wageBill(state: SimState): number {
  let sum = 0;
  for (const s of state.staff) if (!s.temporary) sum += s.wagePerDay;
  return Math.round(sum * getMod(state, 'wageMult'));
}

/** Daily grant of the current tier. */
export function dailyGrant(state: SimState, cfg: GameConfig): number {
  return tierConfig(state, cfg).dailyGrant;
}

/** Funds change that the day-end rollover will apply (grant minus wages). Useful for HUD forecasts and bots. */
export function projectedDailyBase(state: SimState, cfg: GameConfig): number {
  return dailyGrant(state, cfg) - wageBill(state);
}
