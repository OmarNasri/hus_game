/** League-specific CSS, injected once so this module does not edit the shared stylesheet. */
export const LEAGUE_CSS = `
.league-badge { display: inline-flex; align-items: center; gap: 0.35rem; cursor: pointer; }
.league-badge .arrow { font-size: 0.85em; }
.league-badge[data-dir="up"] .arrow { color: var(--ui-ok); }
.league-badge[data-dir="down"] .arrow { color: var(--ui-critical); }
.league-backdrop { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(8,14,20,0.6); }
.league-backdrop[hidden] { display: none; }
.league-panel { background: var(--ui-panel); color: var(--ui-text); border: 1px solid var(--ui-border); border-radius: var(--ui-radius);
  padding: 1rem; width: min(60rem, 94vw); max-height: 90vh; overflow: auto; }
.league-head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
.league-head h2 { margin: 0; font-size: 1.2rem; }
.league-progress { display: flex; flex-wrap: wrap; gap: 0.25rem 1.5rem; margin: 0.5rem 0; font-weight: 600; }
.league-weights, .league-won { color: var(--ui-text-dim); margin: 0.25rem 0 0.75rem; }
.league-table { width: 100%; border-collapse: collapse; }
.league-table th, .league-table td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid var(--ui-border); vertical-align: top; }
.league-table th button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; padding: 0; font-weight: 700; }
.league-row[data-player="true"] { background: var(--ui-panel-2); outline: 2px solid var(--ui-accent); outline-offset: -2px; font-weight: 600; }
.league-swatch { display: inline-block; width: 0.8rem; height: 0.8rem; border-radius: 3px; margin-right: 0.4rem; border: 1px solid var(--ui-text-dim); vertical-align: middle; }
.league-desc { display: block; font-weight: 400; color: var(--ui-text-dim); font-size: 0.85em; }
.league-mbar { display: block; height: 0.5rem; background: var(--ui-bg); border: 1px solid var(--ui-border); border-radius: 3px; min-width: 3rem; overflow: hidden; }
.league-mbar > i { display: block; height: 100%; background: var(--ui-accent); }
.league-mval { font-variant-numeric: tabular-nums; font-size: 0.85em; }
.league-change { white-space: nowrap; }
`;

export const LEAGUE_STYLE_ID = 'league-style';
