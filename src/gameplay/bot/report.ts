import type { GameConfig } from '../../engine/contracts';
import { loadGameConfig } from '../../engine/config';
import { SaneBot } from './SaneBot';
import { runBot, type BotRunResult } from './runBot';
import type { Bot } from './types';

/** Formats a run as a text table, one row per day, with the league rank. */
export function formatRun(r: BotRunResult): string {
  const lines = [
    `${r.bot} seed ${r.seed}: ${r.survived ? 'survived' : `collapsed on day ${r.collapseDay} (${r.collapseCause})`}, start rank ${r.startRank}, ` +
      `win day ${r.winDay ?? '-'}, avg tick ${r.avgTickMs.toFixed(3)} ms`,
    'day  funds   net  income costs treat died walk  wait strain rep  rank score',
  ];
  for (const d of r.days) {
    const cells = [d.day, Math.round(d.fundsAfter), Math.round(d.net), Math.round(d.income), Math.round(d.costs), d.treated, d.died, d.walkedOut,
      Math.round(d.avgWaitMin), Math.round(d.strain), Math.round(d.reputation), d.playerRank, d.playerScore.toFixed(1)];
    const w = [3, 7, 6, 7, 5, 5, 4, 4, 5, 6, 4, 4, 5];
    lines.push(cells.map((c, i) => String(c).padStart(w[i]!)).join(' '));
  }
  return lines.join('\n');
}

const rootFiles = import.meta.glob('/config/*.json', { eager: true, import: 'default' });
const packFiles = import.meta.glob('/config/content/tier*/*.json', { eager: true, import: 'default' });

/** The bundled game config (same loader as the app). */
export function bundledConfig(): GameConfig { return loadGameConfig({ ...rootFiles, ...packFiles }).config; }

/** Runs SaneBot (or `opts.bot`) for `days` days on `seed` and returns the printable report, including the league rank per day. */
export function formatReport(seed: number, days: number, opts: { config?: GameConfig; bot?: Bot } = {}): string {
  return formatRun(runBot({ config: opts.config ?? bundledConfig(), seed, days, bot: opts.bot ?? SaneBot }));
}
