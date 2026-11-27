// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Command, CommandResult, Lang, Selection, WorldSnapshot } from '../../../src/engine/contracts';
import { createI18n } from '../../../src/ui/i18n';
import { createBus } from '../../../src/ui/bus';
import { mountPanels, type Panels } from '../../../src/ui/panels';
import { patient, staff } from './helpers';

const costs = { supplyBatch: 100, supplyBatchSize: 10, callIn: { doctor: 400, nurse: 250 } };

function snap(over: Partial<WorldSnapshot> = {}): WorldSnapshot {
  return {
    funds: 300, status: 'running', policy: 'acuity',
    patients: [patient(1, { acuity: 3, waitedMin: 50 }), patient(2, { acuity: 1, waitedMin: 5 })],
    staff: [staff(1, { post: 'emergency', role: 'doctor' }), staff(2), staff(3, { state: 'resting' })],
    slots: [], ...over,
  } as WorldSnapshot;
}

let host: HTMLElement, left: HTMLElement, right: HTMLElement;
let cmds: Command[], selects: (Selection | null)[], result: CommandResult;
let panels: Panels, i18n: ReturnType<typeof createI18n>;
const bus = createBus<Lang>();

beforeEach(() => {
  document.body.innerHTML = '';
  host = document.createElement('div'); left = document.createElement('div'); right = document.createElement('div');
  host.append(left, right); document.body.append(host);
  cmds = []; selects = []; result = { ok: true };
  i18n = createI18n({ navigatorLanguage: 'en' });
  panels = mountPanels({
    left, right, t: i18n.t, getLang: () => i18n.lang, onLanguageChange: bus, costs,
    api: { dispatch: (c) => { cmds.push(c); return result; }, select: (s) => { selects.push(s); } },
  });
  panels.update(snap());
});

const q = (root: ParentNode, sel: string): HTMLElement => root.querySelector<HTMLElement>(sel)!;

describe('queue panel', () => {
  it('lists waiting patients sorted by policy and selects on click', () => {
    const rows = [...left.querySelectorAll('.queue-row')];
    expect(rows.map((r) => r.getAttribute('data-id'))).toEqual(['2', '1']);
    expect(rows[0]!.textContent).toContain('●1');
    (rows[1] as HTMLElement).click();
    expect(selects).toEqual([{ kind: 'patient', id: 1 }]);
  });
  it('admit button and hotkey dispatch admit for target; failure is shown', () => {
    q(left, '[data-fk="admit"]').click();
    expect(cmds.at(-1)).toEqual({ type: 'admit', patientId: 2 });
    panels.setSelection({ kind: 'patient', id: 1 });
    expect(panels.handleAction({ type: 'admit' })).toBe(true);
    expect(cmds.at(-1)).toEqual({ type: 'admit', patientId: 1 });
    result = { ok: false, reason: 'noSlot' };
    q(left, '[data-fk="admit"]').click();
    expect(q(left, '.panel-status').textContent).toContain('no free place');
  });
  it('admit is disabled with an empty queue', () => {
    panels.update(snap({ patients: [] }));
    const b = q(left, '[data-fk="admit"]');
    expect(b.getAttribute('aria-disabled')).toBe('true');
    const n = cmds.length;
    b.click();
    expect(cmds.length).toBe(n);
    expect(panels.handleAction({ type: 'admit' })).toBe(false);
  });
  it('cycles selection and changes policy', () => {
    expect(panels.handleAction({ type: 'cycleWaiting', backwards: false })).toBe(true);
    expect(selects.at(-1)).toEqual({ kind: 'patient', id: 2 });
    const sel = q(left, 'select') as HTMLSelectElement;
    sel.value = 'fifo';
    sel.dispatchEvent(new Event('change'));
    expect(cmds.at(-1)).toEqual({ type: 'setPolicy', policy: 'fifo' });
  });
  it('updates in place without replacing rows or losing focus', () => {
    const row = q(left, '[data-id="2"]');
    row.focus();
    panels.update(snap({ patients: [patient(1, { waitedMin: 60 }), patient(2, { acuity: 1, waitedMin: 15 })] }));
    expect(q(left, '[data-id="2"]')).toBe(row);
    expect(document.activeElement).toBe(row);
    expect(row.textContent).toContain('15');
  });
});

describe('staff and actions', () => {
  it('groups the roster and dispatches setPost / restStaff', () => {
    const titles = [...right.querySelectorAll('.group-title')].map((e) => e.textContent);
    expect(titles).toEqual(['Emergency (1)', 'Ward (2)']);
    const post = q(right, '[data-fk="post2"]') as HTMLSelectElement;
    post.value = 'emergency';
    post.dispatchEvent(new Event('change'));
    expect(cmds.at(-1)).toEqual({ type: 'setPost', staffId: 2, post: 'emergency' });
    q(right, '[data-fk="rest2"]').click();
    expect(cmds.at(-1)).toEqual({ type: 'restStaff', staffId: 2 });
    const n = cmds.length;
    q(right, '[data-fk="rest3"]').click(); // resting: disabled
    expect(cmds.length).toBe(n);
  });
  it('surfaces failed setPost/restStaff and reverts the select', () => {
    result = { ok: false, reason: 'notAllowed' };
    const post = q(right, '[data-fk="post2"]') as HTMLSelectElement;
    post.focus();
    post.value = 'emergency';
    post.dispatchEvent(new Event('change'));
    expect(post.value).toBe('ward');
    expect(q(right, '.staff-panel .panel-status').textContent).toContain('not allowed');
    q(right, '[data-fk="rest2"]').click();
    expect(q(right, '.staff-panel .panel-status').textContent).toContain('not allowed');
  });
  it('non-idle staff: controls stay focusable (aria-disabled + reason) and ignore input', () => {
    panels.update(snap({ staff: [staff(1, { state: 'busy' })] }));
    const post = q(right, '[data-fk="post1"]') as HTMLSelectElement;
    const rest = q(right, '[data-fk="rest1"]');
    for (const c of [post, rest]) {
      expect(c.getAttribute('aria-disabled')).toBe('true');
      expect(c.getAttribute('title')).toBeTruthy();
      expect(c.hasAttribute('disabled')).toBe(false);
    }
    const n = cmds.length;
    post.value = 'emergency';
    post.dispatchEvent(new Event('change'));
    rest.click();
    expect(cmds.length).toBe(n);
    expect(post.value).toBe('ward');
  });
  it('an identical 40-staff snapshot causes zero DOM mutations', () => {
    const big = snap({
      patients: Array.from({ length: 5 }, (_, i) => patient(i + 1, { acuity: ((i % 3) + 1) as 1 | 2 | 3 })),
      staff: Array.from({ length: 40 }, (_, i) => staff(i + 1, { post: i % 3 ? 'ward' : 'emergency', state: i % 4 ? 'idle' : 'busy' })),
    });
    panels.update(big);
    panels.setSelection({ kind: 'patient', id: 2 });
    panels.update(big);
    const mo = new MutationObserver(() => {});
    mo.observe(host, { subtree: true, childList: true, attributes: true, characterData: true });
    panels.update(big);
    panels.update({ ...big } as WorldSnapshot);
    expect(mo.takeRecords().length).toBe(0);
    mo.disconnect();
  });
  it('renders 40 staff', () => {
    panels.update(snap({ staff: Array.from({ length: 40 }, (_, i) => staff(i + 1, { post: i % 3 ? 'ward' : 'emergency' })) }));
    expect(right.querySelectorAll('.staff-row').length).toBe(40);
  });
  it('actions show costs, disable when unaffordable, and dispatch', () => {
    const doc = q(right, '[data-fk="callInDoctor"]');
    expect(doc.textContent).toContain('€400');
    expect(doc.getAttribute('aria-disabled')).toBe('true');
    q(right, '[data-fk="callInNurse"]').click();
    expect(cmds.at(-1)).toEqual({ type: 'callInStaff', role: 'nurse' });
    q(right, '[data-fk="orderSupplies"]').click();
    expect(cmds.at(-1)).toEqual({ type: 'orderSupplies', batches: 1 });
    const n = cmds.length;
    doc.click();
    expect(cmds.length).toBe(n);
    panels.update(snap({ funds: 1000 }));
    expect(doc.getAttribute('aria-disabled')).toBe('false');
  });
  it('every control is a native focusable element', () => {
    for (const c of [...left.querySelectorAll('button, select'), ...right.querySelectorAll('button, select')]) {
      expect(c.hasAttribute('disabled') || (c as HTMLElement).tabIndex >= 0).toBe(true);
    }
  });
});

describe('inspector and language', () => {
  it('shows selection details and updates on language change', () => {
    expect(q(right, '.inspector-panel').textContent).toContain('Select a patient');
    panels.setSelection({ kind: 'staff', id: 1 });
    expect(q(right, '.inspector-panel').textContent).toContain('Doctor');
    i18n.setLang('fi');
    bus.emit('fi');
    expect(q(right, '.inspector-panel').textContent).toContain('Lääkäri');
    expect(q(left, '.panel-title').textContent).toBe('Odotuslista');
    expect(q(left, '[data-fk="admit"]').textContent).toBe('Ota sisään');
  });
  it('dispose removes the panels', () => {
    panels.dispose();
    expect(left.children.length + right.children.length).toBe(0);
  });
});
