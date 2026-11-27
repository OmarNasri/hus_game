/** Menu styles, injected once per document (ui.css is owned by the shell). Uses the shell CSS variables. */
const CSS = `
.menu-modal { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 1rem;
  box-sizing: border-box; background: rgba(10,14,20,.6); overflow: auto; }
.menu-panel { width: min(34rem, 100%); max-height: 100%; overflow: auto; box-sizing: border-box; padding: 1.25rem 1.5rem; border-radius: 10px;
  background: var(--ui-panel, #1d2e3c); border: 1px solid var(--ui-border, #3b556b); color: var(--ui-text, #eef3f7);
  box-shadow: 0 8px 32px rgba(0,0,0,.5); display: flex; flex-direction: column; gap: .75rem; }
.menu-panel h1, .menu-panel h2, .menu-panel h3, .menu-panel p { margin: 0; }
.menu-panel h1 { font-size: 1.8em; } .menu-panel h2 { font-size: 1.4em; }
.menu-dim { color: var(--ui-text-dim, #aebccb); }
.menu-field { display: flex; flex-direction: column; gap: .25rem; }
.menu-field input { font: inherit; padding: .45rem .6rem; border-radius: 4px; border: 1px solid var(--ui-border, #3b556b); background: var(--ui-bg, #14202b); color: inherit; }
.menu-btn { font: inherit; padding: .6rem 1rem; border-radius: 6px; cursor: pointer; color: var(--ui-text, #eef3f7);
  background: var(--ui-panel-2, #263c4e); border: 1px solid var(--ui-border, #3b556b); text-align: center; }
.menu-btn:hover:not(:disabled) { border-color: var(--ui-accent, #4cc3d9); }
.menu-btn.primary { background: var(--ui-accent, #4cc3d9); color: #08141c; font-weight: 700; }
.menu-btn:disabled { opacity: .5; cursor: not-allowed; }
.menu-btn:focus-visible, .menu-field input:focus-visible { outline: 3px solid var(--ui-focus, #ffd84d); outline-offset: 2px; }
.menu-btn small { display: block; font-weight: 400; opacity: .85; }
.menu-row { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.menu-table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.menu-table th, .menu-table td { padding: .25rem .4rem; text-align: left; border-bottom: 1px solid var(--ui-border, #3b556b); }
.menu-table td:last-child, .menu-table .num { text-align: right; }
.menu-table .good { color: var(--ui-ok, #4caf7d); } .menu-table .bad { color: var(--ui-critical, #ff6b5b); }
.menu-table tr.you { font-weight: 700; background: rgba(76,195,217,.15); }
.menu-status { min-height: 1.35em; }
`;

export function ensureMenuStyles(doc: Document): void {
  if (doc.getElementById('menu-styles')) return;
  const s = doc.createElement('style');
  s.id = 'menu-styles';
  s.textContent = CSS;
  doc.head.append(s);
}
