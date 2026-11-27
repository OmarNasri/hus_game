/** Left panel: admission policy, Admit button and the waiting list. View only. */
import type { Policy, Selection, WorldSnapshot } from '../../engine/contracts';
import { el, setText } from '../shell/dom';
import { failureText, isEnabled, makeBar, setAttr, setBar, type PanelDeps } from './common';
import { admitTarget, buildQueueRows, cycleQueue, POLICIES, sortWaiting, type QueueRowModel } from './viewModel';

interface RowEls { btn: HTMLButtonElement; glyph: HTMLElement; cond: HTMLElement; fill: HTMLElement; stab: HTMLElement; wait: HTMLElement }

export class QueuePanel {
  readonly root: HTMLElement;
  private snap: WorldSnapshot | null = null;
  private sel: Selection | null = null;
  private structure = '';
  private rows = new Map<number, RowEls>();
  private list!: HTMLElement;
  private count!: HTMLElement;
  private empty!: HTMLElement;
  private admit!: HTMLButtonElement;
  private policy!: HTMLSelectElement;
  private status!: HTMLElement;

  constructor(private readonly d: PanelDeps, host: HTMLElement) {
    this.root = el(d.doc, 'section', 'panel queue-panel');
    host.append(this.root);
    this.build();
  }

  /** Build the static skeleton (also run again on language change). */
  private build(): void {
    const { doc, t } = this.d;
    this.root.replaceChildren();
    this.rows.clear();
    this.structure = '';
    const head = el(doc, 'div', 'panel-head');
    const h = el(doc, 'h2', 'panel-title'); h.textContent = t('panels.queue.title');
    this.count = el(doc, 'span', 'panel-count');
    head.append(h, this.count);

    const pol = el(doc, 'label', 'field');
    const lab = el(doc, 'span', 'field-label'); lab.textContent = t('panels.policy.label');
    this.policy = el(doc, 'select', 'select', { 'data-fk': 'policy' });
    for (const p of POLICIES) {
      const o = el(doc, 'option'); o.value = p; o.textContent = t(`panels.policy.${p}`);
      this.policy.append(o);
    }
    this.policy.addEventListener('change', () => { this.d.api.dispatch({ type: 'setPolicy', policy: this.policy.value as Policy }); });
    pol.append(lab, this.policy);

    this.admit = el(doc, 'button', 'btn btn-primary', { type: 'button', 'data-fk': 'admit', 'aria-keyshortcuts': 'A' });
    this.admit.textContent = t('panels.queue.admit');
    this.admit.addEventListener('click', () => this.doAdmit());

    this.status = el(doc, 'div', 'panel-status', { role: 'status', 'aria-live': 'polite' });
    this.empty = el(doc, 'p', 'panel-empty'); this.empty.textContent = t('panels.queue.empty');
    this.list = el(doc, 'ul', 'row-list', { role: 'list', 'aria-label': t('panels.queue.list') });
    this.root.append(head, pol, this.admit, this.status, this.empty, this.list);
    if (this.snap) this.update(this.snap);
  }

  /** Re-render after a language switch. */
  relocalize(): void { this.build(); }

  setSelection(sel: Selection | null): void {
    this.sel = sel;
    if (this.snap) this.update(this.snap);
  }

  update(snap: WorldSnapshot): void {
    this.snap = snap;
    const { t } = this.d;
    const lang = this.d.getLang();
    const rows = buildQueueRows(snap, this.sel, t, lang);
    if (this.policy.value !== snap.policy && this.d.doc.activeElement !== this.policy) this.policy.value = snap.policy;
    setText(this.count, t('panels.queue.count', { count: rows.length }));
    const hide = rows.length > 0;
    if (this.empty.hidden !== hide) this.empty.hidden = hide;

    const structure = rows.map((r) => r.id).join(',');
    if (structure !== this.structure) this.rebuildRows(rows, structure);
    for (const r of rows) this.patchRow(r);

    const target = admitTarget(sortWaiting(snap.patients, snap.policy), this.sel);
    const canAdmit = target !== null && snap.status === 'running';
    setAttr(this.admit, 'aria-disabled', canAdmit ? 'false' : 'true');
    setAttr(this.admit, 'title', t(canAdmit ? 'panels.queue.admitHint' : snap.status !== 'running' ? 'panels.reason.state' : 'panels.queue.empty'));
  }

  private rebuildRows(rows: readonly QueueRowModel[], structure: string): void {
    const { doc } = this.d;
    const active = doc.activeElement as HTMLElement | null;
    const focusId = active && this.list.contains(active) ? active.getAttribute('data-id') : null;
    this.list.replaceChildren();
    this.rows.clear();
    for (const r of rows) {
      const li = el(doc, 'li', 'row-item');
      const btn = el(doc, 'button', 'row queue-row', { type: 'button', 'data-id': String(r.id), 'data-fk': `p${r.id}` });
      const glyph = el(doc, 'span', 'acuity-icon', { 'aria-hidden': 'true' });
      const cond = el(doc, 'span', 'row-main');
      const bar = makeBar(doc);
      const stab = el(doc, 'span', 'row-num');
      const wait = el(doc, 'span', 'row-wait');
      btn.append(glyph, cond, bar.bar, stab, wait);
      btn.addEventListener('click', () => this.d.api.select({ kind: 'patient', id: r.id }));
      li.append(btn);
      this.list.append(li);
      this.rows.set(r.id, { btn, glyph, cond, fill: bar.fill, stab, wait });
    }
    this.structure = structure;
    if (focusId) this.list.querySelector<HTMLElement>(`[data-id="${focusId}"]`)?.focus();
  }

  private patchRow(r: QueueRowModel): void {
    const e = this.rows.get(r.id);
    if (!e) return;
    setText(e.glyph, `${r.glyph}${r.acuity}`);
    setAttr(e.glyph, 'data-acuity', String(r.acuity));
    setText(e.cond, r.condition);
    setBar(e.fill, r.stability, r.stabilityLevel);
    setText(e.stab, r.stabilityText);
    setText(e.wait, r.wait);
    setAttr(e.btn, 'aria-pressed', r.selected ? 'true' : 'false');
    setAttr(e.btn, 'aria-label', this.d.t('panels.queue.row', {
      acuity: r.acuityLabel, condition: r.condition, stability: r.stabilityText, wait: r.wait,
    }));
  }

  /** Admit the selected waiting patient, else the head of the queue (hotkey A). */
  admitSelected(): boolean {
    if (!this.snap || !isEnabled(this.admit)) return false;
    this.doAdmit();
    return true;
  }

  private doAdmit(): void {
    if (!this.snap || !isEnabled(this.admit)) return;
    const target = admitTarget(sortWaiting(this.snap.patients, this.snap.policy), this.sel);
    if (!target) return;
    const r = this.d.api.dispatch({ type: 'admit', patientId: target.id });
    setText(this.status, r.ok ? '' : this.d.t('panels.queue.admitFailed', { reason: failureText(this.d.t, r) }));
  }

  /** Tab / Shift+Tab on the canvas: select the next waiting patient. */
  cycle(backwards: boolean): boolean {
    if (!this.snap) return false;
    const id = cycleQueue(sortWaiting(this.snap.patients, this.snap.policy), this.sel, backwards);
    if (id === null) return false;
    this.d.api.select({ kind: 'patient', id });
    return true;
  }
}
