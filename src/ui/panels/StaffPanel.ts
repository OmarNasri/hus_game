/** Right panel: staff roster grouped by post (scrolls; copes with 40+ members). View only. */
import type { Selection, WorldSnapshot, Zone } from '../../engine/contracts';
import { el, setText } from '../shell/dom';
import { failureText, isEnabled, makeBar, setAttr, setBar, setEnabled, type PanelDeps } from './common';
import { availablePosts, canReassign, canRest, clampPct, fatigueLevel, groupStaff } from './viewModel';
import { formatPct } from '../i18n/format';

interface RowEls { btn: HTMLButtonElement; state: HTMLElement; fill: HTMLElement; fat: HTMLElement; post: HTMLSelectElement; rest: HTMLButtonElement }

export class StaffPanel {
  readonly root: HTMLElement;
  private snap: WorldSnapshot | null = null;
  private sel: Selection | null = null;
  private structure = '';
  private rows = new Map<number, RowEls>();
  private body!: HTMLElement;
  private count!: HTMLElement;
  private empty!: HTMLElement;
  private status!: HTMLElement;

  constructor(private readonly d: PanelDeps, host: HTMLElement) {
    this.root = el(d.doc, 'section', 'panel staff-panel');
    host.append(this.root);
    this.build();
  }

  private build(): void {
    const { doc, t } = this.d;
    this.root.replaceChildren();
    this.rows.clear();
    this.structure = '';
    const head = el(doc, 'div', 'panel-head');
    const h = el(doc, 'h2', 'panel-title'); h.textContent = t('panels.staff.title');
    this.count = el(doc, 'span', 'panel-count');
    head.append(h, this.count);
    this.empty = el(doc, 'p', 'panel-empty'); this.empty.textContent = t('panels.staff.empty');
    this.body = el(doc, 'div', 'staff-scroll', { role: 'group', 'aria-label': t('panels.staff.list') });
    this.status = el(doc, 'div', 'panel-status', { role: 'status', 'aria-live': 'polite' });
    this.root.append(head, this.empty, this.status, this.body);
    if (this.snap) this.update(this.snap);
  }

  relocalize(): void { this.build(); }

  setSelection(sel: Selection | null): void {
    this.sel = sel;
    if (this.snap) this.patch(this.snap);
  }

  update(snap: WorldSnapshot): void {
    this.snap = snap;
    const posts = availablePosts(snap);
    const groups = groupStaff(snap.staff);
    const structure = posts.join('|') + '#' + groups.map((g) => `${g.post}:${g.members.map((m) => m.id).join(',')}`).join(';');
    setText(this.count, this.d.t('panels.staff.count', { count: snap.staff.length }));
    const hide = snap.staff.length > 0;
    if (this.empty.hidden !== hide) this.empty.hidden = hide;
    if (structure !== this.structure) this.rebuild(snap, posts, groups, structure);
    this.patch(snap);
  }

  private rebuild(snap: WorldSnapshot, posts: Zone[], groups: ReturnType<typeof groupStaff>, structure: string): void {
    const { doc, t } = this.d;
    const active = doc.activeElement as HTMLElement | null;
    const fk = active && this.body.contains(active) ? active.getAttribute('data-fk') : null;
    this.body.replaceChildren();
    this.rows.clear();
    for (const g of groups) {
      const sec = el(doc, 'div', 'staff-group', { role: 'group' });
      const gh = el(doc, 'h3', 'group-title');
      gh.textContent = t('panels.staff.group', { post: t(`post.${g.post}`), count: g.members.length });
      sec.setAttribute('aria-label', gh.textContent);
      const ul = el(doc, 'ul', 'row-list', { role: 'list' });
      for (const s of g.members) {
        const li = el(doc, 'li', 'staff-row');
        const btn = el(doc, 'button', 'row staff-name', { type: 'button', 'data-fk': `s${s.id}` });
        const nm = el(doc, 'span', 'row-main');
        nm.textContent = `${s.name} · ${t(`role.${s.role}`)}${s.temporary ? ` · ${t('panels.staff.temporary')}` : ''}`;
        const state = el(doc, 'span', 'row-state');
        const bar = makeBar(doc);
        const fat = el(doc, 'span', 'row-num');
        btn.append(nm, state, bar.bar, fat);
        btn.addEventListener('click', () => this.d.api.select({ kind: 'staff', id: s.id }));

        const post = el(doc, 'select', 'select', { 'data-fk': `post${s.id}`, 'aria-label': t('panels.staff.postFor', { name: s.name }) });
        for (const z of posts) { const o = el(doc, 'option'); o.value = z; o.textContent = t(`post.${z}`); post.append(o); }
        post.addEventListener('change', () => {
          const cur = this.snap?.staff.find((x) => x.id === s.id);
          const revert = cur?.post ?? s.post;
          if (!isEnabled(post)) { post.value = revert; return; }
          const r = this.d.api.dispatch({ type: 'setPost', staffId: s.id, post: post.value as Zone });
          setText(this.status, r.ok ? '' : failureText(t, r));
          if (!r.ok) post.value = revert;
        });

        const rest = el(doc, 'button', 'btn', { type: 'button', 'data-fk': `rest${s.id}`, 'aria-label': t('panels.staff.restFor', { name: s.name }) });
        rest.textContent = t('panels.staff.rest');
        rest.addEventListener('click', () => {
          if (!isEnabled(rest)) return;
          const r = this.d.api.dispatch({ type: 'restStaff', staffId: s.id });
          setText(this.status, r.ok ? '' : failureText(t, r));
        });

        const ctl = el(doc, 'div', 'staff-controls');
        ctl.append(post, rest);
        li.append(btn, ctl);
        ul.append(li);
        this.rows.set(s.id, { btn, state, fill: bar.fill, fat, post, rest });
      }
      sec.append(gh, ul);
      this.body.append(sec);
    }
    this.structure = structure;
    void snap;
    if (fk) this.body.querySelector<HTMLElement>(`[data-fk="${fk}"]`)?.focus();
  }

  private patch(snap: WorldSnapshot): void {
    const { t } = this.d;
    const lang = this.d.getLang();
    for (const s of snap.staff) {
      const e = this.rows.get(s.id);
      if (!e) continue;
      const f = clampPct(s.fatigue);
      setText(e.state, t(`panels.state.${s.state}`));
      setBar(e.fill, f, fatigueLevel(f));
      setText(e.fat, formatPct(f, lang));
      setAttr(e.btn, 'aria-pressed', this.sel?.kind === 'staff' && this.sel.id === s.id ? 'true' : 'false');
      setAttr(e.btn, 'title', t('panels.staff.fatigue', { value: formatPct(f, lang) }));
      if (e.post.value !== s.post && this.d.doc.activeElement !== e.post) e.post.value = s.post;
      const running = snap.status === 'running';
      const reason = running ? t('panels.staff.idleOnly') : t('panels.reason.state');
      setEnabled(e.post, canReassign(s) && running, reason);
      setEnabled(e.rest, canRest(s) && running, reason);
    }
  }
}
