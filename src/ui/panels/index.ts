/**
 * Queue, staff, action and inspector panels (T-022).
 *
 * Integration (T-025):
 *   const panels = mountPanels({ left: ui.slot('leftPanel'), right: ui.slot('rightPanel'), api, t: ui.t,
 *     getLang: () => ui.lang, onLanguageChange: ui.onLanguageChange, costs: panelCostsFromConfig(config) });
 *   each frame:  panels.update(snapshot)
 *   selection:   renderer.onPick -> api.select; app.select -> ui.setSelection + panels.setSelection
 *   hotkeys:     DomUi onAction -> panels.handleAction(a)  (admit, cycleWaiting)
 */
import type { GameConfig, IEventBus, Lang, Selection, Translate, UiApi, WorldSnapshot } from '../../engine/contracts';
import type { UiAction } from '../input/keymap';
import { ActionsPanel } from './ActionsPanel';
import type { PanelDeps } from './common';
import { Inspector } from './Inspector';
import { QueuePanel } from './QueuePanel';
import { StaffPanel } from './StaffPanel';
import type { PanelCosts } from './viewModel';
import './panels.css';

export * from './viewModel';
export { QueuePanel, StaffPanel, ActionsPanel, Inspector };

export interface MountPanelsOptions {
  left: HTMLElement;
  right: HTMLElement;
  api: Pick<UiApi, 'dispatch' | 'select'>;
  t: Translate;
  getLang: () => Lang;
  onLanguageChange?: IEventBus<Lang>;
  costs: PanelCosts;
}

export interface Panels {
  update(snapshot: WorldSnapshot): void;
  setSelection(sel: Selection | null): void;
  setCosts(costs: PanelCosts): void;
  /** Resolve a UI action; returns true when handled (admit, cycleWaiting). */
  handleAction(a: UiAction): boolean;
  dispose(): void;
}

/** Derive the panel costs from the game config (BASE values only). The sim applies modifiers such as callInCostMult/supplyCostMult, so T-025 must call
 * `panels.setCosts(...)` with modified costs whenever they change (or the snapshot needs a cost field; flagged as a follow-up). */
export function panelCostsFromConfig(config: Pick<GameConfig, 'economy' | 'staff'>): PanelCosts {
  return {
    supplyBatch: config.economy.supplyUnitCost * config.economy.supplyBatchSize,
    supplyBatchSize: config.economy.supplyBatchSize,
    callIn: config.staff.callInCostByRole,
  };
}

export function mountPanels(o: MountPanelsOptions): Panels {
  const doc = o.left.ownerDocument;
  const deps: PanelDeps = { doc, t: o.t, getLang: o.getLang, api: o.api };
  const queue = new QueuePanel(deps, o.left);
  const actions = new ActionsPanel(deps, o.right, o.costs);
  const inspector = new Inspector(deps, o.right);
  const staff = new StaffPanel(deps, o.right);
  const all = [queue, actions, inspector, staff];
  const off = o.onLanguageChange?.on(() => { for (const p of all) p.relocalize(); });
  return {
    update(s) { for (const p of all) p.update(s); },
    setSelection(sel) { for (const p of all) p.setSelection(sel); },
    setCosts(c) { actions.setCosts(c); },
    handleAction(a) {
      if (a.type === 'admit') return queue.admitSelected();
      if (a.type === 'cycleWaiting') return queue.cycle(a.backwards);
      return false;
    },
    dispose() { off?.(); for (const p of all) p.root.remove(); },
  };
}
