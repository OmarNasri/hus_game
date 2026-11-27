/** Proposed balance (GDD 4.5 targets). Applied to a test config until the values are merged into config/*.json. */
import type { GameConfig } from '../../../src/engine/contracts';

export const PROPOSED = {
  startFunds: 800,
  wageMult: 1.5,
  supplyUnitCost: 15,
  incomeMult: 0.35,
};

/** Applies the proposed values to `cfg` in place (pass a fresh makeConfig()) and returns it. */
export function withProposed(cfg: GameConfig, p = PROPOSED): GameConfig {
  cfg.sim.startFunds = p.startFunds;
  cfg.economy.supplyUnitCost = p.supplyUnitCost;
  for (const k of Object.keys(cfg.staff.wagePerDayByRole)) {
    const r = k as keyof typeof cfg.staff.wagePerDayByRole;
    cfg.staff.wagePerDayByRole[r] = Math.round(cfg.staff.wagePerDayByRole[r] * p.wageMult);
  }
  for (const c of cfg.conditions) c.income = Math.round(c.income * p.incomeMult);
  return cfg;
}
