/** Right panel: supply order and call-in actions with costs. View only. */
import type { Command, Role, WorldSnapshot } from '../../engine/contracts';
import { el, setText } from '../shell/dom';
import { failureText, isEnabled, setAttr, setEnabled, type PanelDeps } from './common';
import { buildActions, type ActionId, type PanelCosts } from './viewModel';

const COMMANDS: Readonly<Record<ActionId, (supplyBatches: number) => Command>> = {
  orderSupplies: (n) => ({ type: 'orderSupplies', batches: n }),
  callInDoctor: () => ({ type: 'callInStaff', role: 'doctor' as Role }),
  callInNurse: () => ({ type: 'callInStaff', role: 'nurse' as Role }),
};

export class ActionsPanel {
  readonly root: HTMLElement;
  private snap: WorldSnapshot | null = null;
  private btns = new Map<ActionId, { btn: HTMLButtonElement; cost: HTMLElement; why: HTMLElement }>();
  private status!: HTMLElement;

  constructor(private readonly d: PanelDeps, host: HTMLElement, private costs: PanelCosts) {
    this.root = el(d.doc, 'section', 'panel actions-panel');
    host.append(this.root);
    this.build();
  }

  setCosts(costs: PanelCosts): void { this.costs = costs; if (this.snap) this.update(this.snap); }

  private build(): void {
    const { doc, t } = this.d;
    this.root.replaceChildren();
    this.btns.clear();
    const h = el(doc, 'h2', 'panel-title'); h.textContent = t('panels.actions.title');
    this.root.append(h);
    const ids: ActionId[] = ['orderSupplies', 'callInDoctor', 'callInNurse'];
    for (const id of ids) {
      const btn = el(doc, 'button', 'btn action-btn', { type: 'button', 'data-fk': id });
      const label = el(doc, 'span', 'action-label');
      label.textContent = t(`panels.actions.${id}`, { units: this.costs.supplyBatchSize });
      const cost = el(doc, 'span', 'action-cost');
      const why = el(doc, 'span', 'action-why');
      btn.append(label, cost, why);
      btn.addEventListener('click', () => {
        if (!isEnabled(btn)) return;
        const r = this.d.api.dispatch(COMMANDS[id](1));
        setText(this.status, r.ok ? '' : failureText(t, r));
      });
      this.root.append(btn);
      this.btns.set(id, { btn, cost, why });
    }
    this.status = el(doc, 'div', 'panel-status', { role: 'status', 'aria-live': 'polite' });
    this.root.append(this.status);
    if (this.snap) this.update(this.snap);
  }

  relocalize(): void { this.build(); }

  setSelection(): void { /* actions do not depend on selection */ }

  update(snap: WorldSnapshot): void {
    this.snap = snap;
    const { t } = this.d;
    for (const a of buildActions(snap, this.costs, this.d.getLang())) {
      const e = this.btns.get(a.id);
      if (!e) continue;
      setEnabled(e.btn, a.enabled);
      setText(e.cost, a.costText ? t('panels.actions.cost', { cost: a.costText }) : '');
      setText(e.why, a.disabledReason ? t(a.disabledReason) : '');
      setAttr(e.btn, 'title', a.disabledReason ? t(a.disabledReason) : '');
    }
  }
}
