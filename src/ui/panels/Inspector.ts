/** Right panel: details of the selected patient, staff member or place. View only. */
import type { Selection, WorldSnapshot } from '../../engine/contracts';
import { el } from '../shell/dom';
import type { PanelDeps } from './common';
import { buildInspector } from './viewModel';

export class Inspector {
  readonly root: HTMLElement;
  private sel: Selection | null = null;
  private snap: WorldSnapshot | null = null;
  private sig = '';
  private title!: HTMLElement;
  private body!: HTMLElement;

  constructor(private readonly d: PanelDeps, host: HTMLElement) {
    this.root = el(d.doc, 'section', 'panel inspector-panel', { 'aria-live': 'off' });
    host.append(this.root);
    this.build();
  }

  private build(): void {
    this.root.replaceChildren();
    this.sig = '';
    this.title = el(this.d.doc, 'h2', 'panel-title');
    this.body = el(this.d.doc, 'dl', 'detail-list');
    this.root.append(this.title, this.body);
    if (this.snap) this.render();
  }

  relocalize(): void { this.build(); }

  setSelection(sel: Selection | null): void {
    this.sel = sel;
    if (this.snap) this.render();
  }

  update(snap: WorldSnapshot): void {
    this.snap = snap;
    this.render();
  }

  private render(): void {
    if (!this.snap) return;
    const { t, doc } = this.d;
    const m = buildInspector(this.snap, this.sel, t, this.d.getLang());
    const sig = JSON.stringify([m.kind, m.title, m.rows]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.title.textContent = m.kind === 'none' || m.kind === 'missing' ? t('panels.inspector.title') : m.title;
    this.body.replaceChildren();
    if (m.kind === 'none') {
      const p = el(doc, 'p', 'panel-empty'); p.textContent = t('panels.inspector.none');
      this.body.append(p);
      return;
    }
    for (const [k, v] of m.rows) {
      const dt = el(doc, 'dt'); dt.textContent = k;
      const dd = el(doc, 'dd'); dd.textContent = v;
      this.body.append(dt, dd);
    }
  }
}
