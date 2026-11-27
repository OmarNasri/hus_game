/** League rank badge (top bar) and league table dialog. A view: reads MarketSnapshot, sends no commands. */
import type { Lang, MarketSnapshot, Translate } from '../../engine/contracts';
import { el, setText } from '../shell/dom';
import {
  METRIC_ORDER, defaultDir, marketSignature, progressText, sortRows, toBadge, toLeagueRows, weightsText,
  type LeagueRow, type SortDir, type SortKey,
} from './leagueModel';
import { LEAGUE_CSS, LEAGUE_STYLE_ID } from './leagueStyle';

export interface LeagueUiOptions {
  doc: Document;
  /** top-bar `rankBadge` slot */
  badgeHost: HTMLElement;
  /** `overlay` slot */
  overlayHost: HTMLElement;
  t: Translate;
  /** called when open state changes (for example to pause input hints) */
  onOpenChange?: (open: boolean) => void;
}

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export class LeagueUi {
  private t: Translate;
  private readonly doc: Document;
  private readonly badge: HTMLButtonElement;
  private readonly badgeText: HTMLElement;
  private readonly badgeArrow: HTMLElement;
  private readonly backdrop: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly title: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly rounds: HTMLElement;
  private readonly next: HTMLElement;
  private readonly won: HTMLElement;
  private readonly weights: HTMLElement;
  private readonly thead: HTMLElement;
  private readonly tbody: HTMLElement;
  private readonly table: HTMLTableElement;
  private market: MarketSnapshot | null = null;
  private sig = '';
  private sortKey: SortKey = 'rank';
  private sortDir: SortDir = 'asc';
  private opened = false;
  private returnFocus: HTMLElement | null = null;
  private renderedOpen = false;
  private readonly onKey = (e: KeyboardEvent): void => this.keydown(e);

  constructor(private readonly o: LeagueUiOptions) {
    const d = (this.doc = o.doc);
    this.t = o.t;
    if (!d.getElementById(LEAGUE_STYLE_ID)) {
      const s = d.createElement('style');
      s.id = LEAGUE_STYLE_ID;
      s.textContent = LEAGUE_CSS;
      (d.head ?? d.documentElement).append(s);
    }

    this.badge = el(d, 'button', 'league-badge stat', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
    this.badgeText = el(d, 'span', 'stat-value');
    this.badgeArrow = el(d, 'span', 'arrow', { 'aria-hidden': 'true' });
    this.badge.append(this.badgeText, this.badgeArrow);
    this.badge.addEventListener('click', () => this.toggle());
    o.badgeHost.append(this.badge);

    this.backdrop = el(d, 'div', 'league-backdrop');
    this.backdrop.hidden = true;
    this.panel = el(d, 'section', 'league-panel', { role: 'dialog', 'aria-modal': 'true' });
    const head = el(d, 'div', 'league-head');
    this.title = el(d, 'h2', '', { id: 'league-title' });
    this.panel.setAttribute('aria-labelledby', 'league-title');
    this.closeBtn = el(d, 'button', '', { type: 'button' });
    this.closeBtn.textContent = '✕';
    this.closeBtn.addEventListener('click', () => this.close());
    head.append(this.title, this.closeBtn);
    const prog = el(d, 'div', 'league-progress', { role: 'status' });
    this.rounds = el(d, 'span');
    this.next = el(d, 'span');
    prog.append(this.rounds, this.next);
    this.won = el(d, 'p', 'league-won');
    this.weights = el(d, 'p', 'league-weights');
    this.table = el(d, 'table', 'league-table');
    this.thead = el(d, 'thead');
    this.tbody = el(d, 'tbody');
    this.table.append(this.thead, this.tbody);
    this.panel.append(head, prog, this.won, this.weights, this.table);
    this.backdrop.append(this.panel);
    this.backdrop.addEventListener('mousedown', (e) => { if (e.target === this.backdrop) this.close(); });
    o.overlayHost.append(this.backdrop);
    this.doc.addEventListener('keydown', this.onKey, true);
    this.renderStatic();
  }

  get isOpen(): boolean { return this.opened; }

  /** Feed a new snapshot slice. Does nothing when nothing visible changed. */
  update(market: MarketSnapshot): void {
    const sig = marketSignature(market);
    this.market = market;
    if (sig === this.sig) return;
    this.sig = sig;
    this.renderBadge();
    if (this.opened) this.renderPanel();
    else this.renderedOpen = false;
  }

  /** Language switch. */
  setTranslate(t: Translate, _lang?: Lang): void {
    this.t = t;
    this.renderStatic();
    this.renderBadge();
    if (this.opened) this.renderPanel();
  }

  open(): void {
    if (this.opened) return;
    this.opened = true;
    this.returnFocus = (this.doc.activeElement as HTMLElement | null) ?? null;
    this.backdrop.hidden = false;
    this.badge.setAttribute('aria-expanded', 'true');
    if (!this.renderedOpen) this.renderPanel();
    this.closeBtn.focus();
    this.o.onOpenChange?.(true);
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.backdrop.hidden = true;
    this.badge.setAttribute('aria-expanded', 'false');
    const back = this.returnFocus && this.returnFocus.isConnected ? this.returnFocus : this.badge;
    back.focus();
    this.returnFocus = null;
    this.o.onOpenChange?.(false);
  }

  toggle(): void { if (this.opened) this.close(); else this.open(); }

  dispose(): void {
    this.doc.removeEventListener('keydown', this.onKey, true);
    this.badge.remove();
    this.backdrop.remove();
  }

  // ---- internals --------------------------------------------------------------------------

  private keydown(e: KeyboardEvent): void {
    if (!this.opened) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...this.panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) { e.preventDefault(); return; }
    const first = items[0] as HTMLElement, last = items[items.length - 1] as HTMLElement;
    const active = this.doc.activeElement;
    if (!this.panel.contains(active)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  private renderStatic(): void {
    const t = this.t;
    setText(this.title, t('league.title'));
    this.closeBtn.setAttribute('aria-label', t('league.close'));
    this.closeBtn.title = t('league.close');
    this.badge.title = t('league.open');
    this.renderedOpen = false;
  }

  private renderBadge(): void {
    if (!this.market) return;
    const b = toBadge(this.market, this.t);
    setText(this.badgeText, b.text);
    setText(this.badgeArrow, b.arrow);
    this.badge.dataset.dir = b.direction;
    this.badge.setAttribute('aria-label', `${b.label}. ${this.t('league.open')}`);
  }

  private setSort(key: SortKey): void {
    if (this.sortKey === key) this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    else { this.sortKey = key; this.sortDir = defaultDir(key); }
    this.renderPanel();
    const btn = this.thead.querySelector<HTMLElement>(`[data-sort="${key}"]`);
    btn?.focus();
  }

  private renderPanel(): void {
    const m = this.market;
    if (!m) return;
    this.renderedOpen = true;
    const t = this.t, d = this.doc;
    const p = progressText(m, t);
    setText(this.rounds, p.rounds);
    setText(this.next, p.next);
    setText(this.won, p.won ?? '');
    this.won.hidden = p.won === null;
    setText(this.weights, weightsText(m, t));
    this.table.setAttribute('aria-label', t('league.table.label', { n: m.league.length }));

    // header
    this.thead.replaceChildren();
    const tr = el(d, 'tr');
    const th = (key: SortKey | null, label: string, tip?: string): void => {
      const c = el(d, 'th', '', { scope: 'col' });
      if (key) {
        const active = this.sortKey === key;
        c.setAttribute('aria-sort', active ? (this.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
        const b = el(d, 'button', '', { type: 'button', 'data-sort': key });
        b.textContent = label + (active ? (this.sortDir === 'asc' ? ' ▲' : ' ▼') : '');
        b.setAttribute('aria-label', t('league.sortBy', { col: label }));
        if (tip) b.title = tip;
        b.addEventListener('click', () => this.setSort(key));
        c.append(b);
      } else c.textContent = label;
      if (tip) c.title = tip;
      tr.append(c);
    };
    th('rank', t('league.col.rank'));
    th('name', t('league.col.name'));
    th('score', t('league.col.score'), t('league.score.tip'));
    for (const id of METRIC_ORDER) {
      th(id, `${t(`league.metric.${id}`)} (${m.weights[id]}%)`, t(`league.metric.${id}.tip`));
    }
    th(null, t('league.col.change'));
    this.thead.append(tr);

    // body
    this.tbody.replaceChildren();
    const rows: LeagueRow[] = sortRows(toLeagueRows(m, t), this.sortKey, this.sortDir);
    for (const r of rows) this.tbody.append(this.buildRow(r));
  }

  private buildRow(r: LeagueRow): HTMLElement {
    const d = this.doc, t = this.t;
    const tr = el(d, 'tr', 'league-row', { 'data-player': String(r.isPlayer), 'data-id': r.id });
    if (r.isPlayer) tr.setAttribute('aria-current', 'true');
    const rank = el(d, 'th', '', { scope: 'row' });
    rank.textContent = r.rankText;
    const name = el(d, 'td');
    const sw = el(d, 'span', 'league-swatch', { 'aria-hidden': 'true' });
    sw.style.background = r.color;
    const nm = el(d, 'span');
    nm.textContent = r.isPlayer ? `${r.name} (${t('league.you')})` : r.name;
    name.append(sw, nm);
    if (r.descKey) {
      const desc = t(r.descKey);
      if (desc !== r.descKey) { const s = el(d, 'span', 'league-desc'); s.textContent = desc; name.append(s); }
    }
    const score = el(d, 'td');
    score.textContent = r.scoreText;
    tr.append(rank, name, score);
    for (const mt of r.metrics) {
      const c = el(d, 'td');
      c.setAttribute('aria-label', t('league.metricValue', { name: t(`league.metric.${mt.id}`), value: mt.text }));
      const bar = el(d, 'span', 'league-mbar', { 'aria-hidden': 'true' });
      const fill = el(d, 'i');
      fill.style.width = `${Math.max(0, Math.min(100, mt.value))}%`;
      bar.append(fill);
      const v = el(d, 'span', 'league-mval');
      v.textContent = mt.text;
      c.append(bar, v);
      tr.append(c);
    }
    const ch = el(d, 'td', 'league-change', { 'data-dir': r.change.direction });
    ch.textContent = `${r.change.arrow} ${r.change.text}`;
    tr.append(ch);
    return tr;
  }
}
