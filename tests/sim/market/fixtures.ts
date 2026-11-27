import type { DayStats, MarketConfig, RivalConfig } from '../../../src/engine/contracts';

const RAW = import.meta.glob('/config/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export function marketCfg(): MarketConfig { return JSON.parse(RAW['/config/market.json'] as string) as MarketConfig; }
export function rivalsCfg(): RivalConfig[] { return JSON.parse(RAW['/config/rivals.json'] as string) as RivalConfig[]; }

export function day(p: Partial<DayStats> = {}): DayStats {
  return { treated: 0, died: 0, walkedOut: 0, income: 0, costs: 0, avgWaitMin: 0, arrived: 0, seen: 0, seenInTime: 0, ...p };
}
