/** Current tier's rules; falls back to tier 1 values derived from base config. */
import type { GameConfig, TierConfig } from '../../../engine/contracts';
import type { SimState } from './state';

/** TierConfig for state.tier (tier 1 values by default when progression.json has no such entry). */
export function tierConfig(state: SimState, cfg: GameConfig): TierConfig {
  const t = cfg.progression?.tiers?.[state.tier - 1];
  if (t) return t;
  let w = 0;
  let h = 0;
  for (const r of cfg.layout.rooms) { w = Math.max(w, r.x + r.w); h = Math.max(h, r.y + r.h); }
  return {
    tier: 1, nameKey: 'tier.1', minReputation: 0, requiredUpgradeIds: [], planWidthM: w, planHeightM: h,
    debtLimit: cfg.sim.debtLimit, dailyGrant: cfg.economy.dailyGrant, arrivalMult: 1,
  };
}
