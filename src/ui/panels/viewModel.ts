/** Pure view-model functions for the queue, staff and action panels. No DOM, no gameplay rules. */
import type {
  Acuity, EntityId, Lang, PatientView, Policy, Role, Selection, SlotKind, StaffView, Translate, WorldSnapshot, Zone,
} from '../../engine/contracts';
import { formatDuration, formatMoney, formatNumber, formatPct } from '../i18n/format';

/** Costs the actions panel shows. The app derives them from config (units: EUR). */
export interface PanelCosts {
  /** EUR for one supply batch (supplyUnitCost * supplyBatchSize) */
  supplyBatch: number;
  /** supply units in one batch, for the label */
  supplyBatchSize: number;
  /** EUR to call in a temporary member, per role */
  callIn: Readonly<Partial<Record<Role, number>>>;
}

export const POLICIES: readonly Policy[] = ['manual', 'fifo', 'acuity'];
/** Roles that can be called in at tier 1. */
export const CALL_IN_ROLES: readonly Role[] = ['doctor', 'nurse'];
/** Display order of posts; unknown future zones go last in this order. */
export const POST_ORDER: readonly Zone[] = ['emergency', 'ward', 'diagnostics', 'theatre', 'clinic'];

/** Zone a slot kind belongs to, for discovering which posts exist. */
const SLOT_ZONE: Partial<Record<SlotKind, Zone>> = {
  bay: 'emergency', bed: 'ward', hdu: 'ward', rehab: 'ward',
  imaging: 'diagnostics', lab: 'diagnostics', pharmacy: 'diagnostics', theatre: 'theatre', clinicRoom: 'clinic',
};

/** Translate with a fallback when the key is missing (Translate returns the key itself then). */
export function tOr(t: Translate, key: string, fallback: string, params?: Record<string, string | number>): string {
  const s = t(key, params);
  return s === key ? fallback : s;
}

/** Waiting patients, ordered for display by the admission policy. Does not mutate the input. */
export function sortWaiting(patients: readonly PatientView[], policy: Policy): PatientView[] {
  const waiting = patients.filter((p) => p.phase === 'waiting');
  const byWait = (a: PatientView, b: PatientView): number => b.waitedMin - a.waitedMin || a.id - b.id;
  switch (policy) {
    case 'fifo': return waiting.sort(byWait);
    case 'acuity': return waiting.sort((a, b) => a.acuity - b.acuity || byWait(a, b));
    default: return waiting.sort((a, b) => a.id - b.id); // manual: arrival order
  }
}

/** Patient the Admit button/hotkey acts on: the selected waiting patient, else the head of the queue. */
export function admitTarget(queue: readonly PatientView[], sel: Selection | null): PatientView | null {
  if (sel?.kind === 'patient') {
    const hit = queue.find((p) => p.id === sel.id);
    if (hit) return hit;
  }
  return queue[0] ?? null;
}

/** Next selection when cycling the queue with Tab. Wraps; starts at the first (or last when backwards). */
export function cycleQueue(queue: readonly PatientView[], sel: Selection | null, backwards: boolean): EntityId | null {
  if (queue.length === 0) return null;
  const cur = sel?.kind === 'patient' ? queue.findIndex((p) => p.id === sel.id) : -1;
  if (cur < 0) return (backwards ? queue[queue.length - 1] : queue[0])!.id;
  const next = (cur + (backwards ? -1 : 1) + queue.length) % queue.length;
  return queue[next]!.id;
}

export type Level = 'ok' | 'warn' | 'critical';
/** Stability: low is bad. Thresholds are display-only. */
export function stabilityLevel(v: number): Level { return v < 30 ? 'critical' : v < 60 ? 'warn' : 'ok'; }
/** Fatigue: high is bad. */
export function fatigueLevel(v: number): Level { return v >= 85 ? 'critical' : v >= 60 ? 'warn' : 'ok'; }
export function clampPct(v: number): number { return Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0)); }

/** Glyphs make acuity readable without colour: circle, triangle, square. */
export const ACUITY_GLYPH: Readonly<Record<Acuity, string>> = { 1: '●', 2: '▲', 3: '■' };

export interface QueueRowModel {
  id: EntityId;
  acuity: Acuity;
  glyph: string;
  acuityLabel: string;
  condition: string;
  stability: number;
  stabilityLevel: Level;
  stabilityText: string;
  wait: string;
  selected: boolean;
}

export function conditionName(t: Translate, id: string): string {
  return tOr(t, `condition.${id}`, id);
}

export function buildQueueRows(
  snap: Pick<WorldSnapshot, 'patients' | 'policy'>, sel: Selection | null, t: Translate, lang: Lang,
): QueueRowModel[] {
  return sortWaiting(snap.patients, snap.policy).map((p) => ({
    id: p.id,
    acuity: p.acuity,
    glyph: ACUITY_GLYPH[p.acuity],
    acuityLabel: t(`panels.acuity.${p.acuity}`),
    condition: conditionName(t, p.conditionId),
    stability: clampPct(p.stability),
    stabilityLevel: stabilityLevel(p.stability),
    stabilityText: formatPct(clampPct(p.stability), lang),
    wait: formatDuration(p.waitedMin, lang),
    selected: sel?.kind === 'patient' && sel.id === p.id,
  }));
}

/** Zones a staff member can be posted to: the tier-1 pair plus any zone present in the snapshot. */
export function availablePosts(snap: Pick<WorldSnapshot, 'staff' | 'slots'>): Zone[] {
  const set = new Set<Zone>(['emergency', 'ward']);
  for (const s of snap.staff) set.add(s.post);
  for (const sl of snap.slots) {
    const z = SLOT_ZONE[sl.kind];
    if (z && !sl.locked) set.add(z);
  }
  return POST_ORDER.filter((z) => set.has(z));
}

export interface StaffGroup { post: Zone; members: StaffView[] }

const ROLE_ORDER: readonly Role[] = ['doctor', 'nurse', 'specialist', 'technician'];

/** Staff grouped by post (in POST_ORDER, empty groups for available posts omitted), by role then name inside. */
export function groupStaff(staff: readonly StaffView[]): StaffGroup[] {
  const groups = new Map<Zone, StaffView[]>();
  for (const s of staff) {
    const g = groups.get(s.post);
    if (g) g.push(s); else groups.set(s.post, [s]);
  }
  const cmp = (a: StaffView, b: StaffView): number =>
    ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name) || a.id - b.id;
  return POST_ORDER.filter((z) => groups.has(z)).map((post) => ({ post, members: groups.get(post)!.sort(cmp) }));
}

/** Display-only mirror of the sim rule (staffing module): rest is only accepted for idle staff. The sim stays authoritative. */
export function canRest(s: Pick<StaffView, 'state'>): boolean {
  return s.state === 'idle';
}

/** Display-only mirror of the sim rule: a post change is only accepted for idle staff. */
export function canReassign(s: Pick<StaffView, 'state'>): boolean {
  return s.state === 'idle';
}

export type ActionId = 'orderSupplies' | 'callInDoctor' | 'callInNurse';
export interface ActionModel {
  id: ActionId;
  cost: number;
  costText: string;
  enabled: boolean;
  /** i18n key explaining why it is disabled, or null */
  disabledReason: 'panels.reason.funds' | 'panels.reason.state' | 'panels.reason.unavailable' | null;
}

/** Enable/disable rules for the actions. Affordability only; the sim stays authoritative. */
export function buildActions(
  snap: Pick<WorldSnapshot, 'funds' | 'status'>, costs: PanelCosts, lang: Lang,
): ActionModel[] {
  const mk = (id: ActionId, cost: number | undefined): ActionModel => {
    if (cost === undefined) return { id, cost: 0, costText: '', enabled: false, disabledReason: 'panels.reason.unavailable' };
    const reason = snap.status !== 'running' ? 'panels.reason.state' : snap.funds < cost ? 'panels.reason.funds' : null;
    return { id, cost, costText: formatMoney(cost, lang), enabled: reason === null, disabledReason: reason };
  };
  return [
    mk('orderSupplies', costs.supplyBatch),
    mk('callInDoctor', costs.callIn.doctor),
    mk('callInNurse', costs.callIn.nurse),
  ];
}

export interface InspectorModel {
  kind: 'none' | 'patient' | 'staff' | 'slot' | 'missing';
  title: string;
  rows: ReadonlyArray<readonly [label: string, value: string]>;
}

/** Details for the current selection. */
export function buildInspector(snap: WorldSnapshot, sel: Selection | null, t: Translate, lang: Lang): InspectorModel {
  if (!sel) return { kind: 'none', title: t('panels.inspector.title'), rows: [] };
  const missing: InspectorModel = { kind: 'missing', title: t('panels.inspector.title'), rows: [[t('panels.inspector.gone'), '']] };
  const name = (id: EntityId): string => snap.staff.find((s) => s.id === id)?.name ?? `#${id}`;
  if (sel.kind === 'patient') {
    const p = snap.patients.find((x) => x.id === sel.id);
    if (!p) return missing;
    const rows: Array<[string, string]> = [
      [t('panels.inspector.condition'), conditionName(t, p.conditionId)],
      [t('panels.inspector.acuity'), `${ACUITY_GLYPH[p.acuity]} ${t(`panels.acuity.${p.acuity}`)}`],
      [t('panels.inspector.phase'), t(`panels.phase.${p.phase}`)],
      [t('panels.inspector.stability'), formatPct(clampPct(p.stability), lang)],
      [t('panels.inspector.wait'), formatDuration(p.waitedMin, lang)],
    ];
    if (p.stepIndex >= 0) {
      rows.push([t('panels.inspector.step'), t('panels.inspector.stepValue', { n: p.stepIndex + 1, pct: formatPct(p.stepProgress * 100, lang) })]);
    }
    if (p.slotId) rows.push([t('panels.inspector.slot'), p.slotId]);
    if (p.staffIds.length) rows.push([t('panels.inspector.staff'), p.staffIds.map(name).join(', ')]);
    return { kind: 'patient', title: `${t('panels.inspector.patient')} #${p.id}`, rows };
  }
  if (sel.kind === 'staff') {
    const s = snap.staff.find((x) => x.id === sel.id);
    if (!s) return missing;
    const rows: Array<[string, string]> = [
      [t('panels.inspector.role'), t(`role.${s.role}`)],
      [t('panels.inspector.post'), t(`post.${s.post}`)],
      [t('panels.inspector.state'), t(`panels.state.${s.state}`)],
      [t('panels.inspector.fatigue'), formatPct(clampPct(s.fatigue), lang)],
      [t('panels.inspector.wage'), t('panels.inspector.wageValue', { amount: formatMoney(s.wagePerDay, lang) })],
    ];
    if (s.patientId !== null) rows.push([t('panels.inspector.patient'), `#${s.patientId}`]);
    if (s.temporary && s.shiftEndsInMin !== null) rows.push([t('panels.inspector.shiftEnds'), formatDuration(s.shiftEndsInMin, lang)]);
    if (s.skillLevel > 1) rows.push([t('panels.inspector.skill'), formatNumber(s.skillLevel, lang)]);
    return { kind: 'staff', title: s.name, rows };
  }
  const sl = snap.slots.find((x) => x.id === sel.id);
  if (!sl) return missing;
  const rows: Array<[string, string]> = [
    [t('panels.inspector.kind'), tOr(t, `panels.slot.${sl.kind}`, sl.kind)],
    [t('panels.inspector.room'), tOr(t, `room.${sl.roomId}`, sl.roomId)],
    [t('panels.inspector.occupant'), sl.occupantId === null ? t('panels.inspector.free') : `#${sl.occupantId}`],
  ];
  if (sl.kind === 'bed') rows.push([t('panels.inspector.covered'), t(sl.covered ? 'common.yes' : 'common.no')]);
  if (sl.locked) rows.push([t('panels.inspector.locked'), t('common.yes')]);
  return { kind: 'slot', title: `${t('panels.inspector.slotTitle')} ${sl.id}`, rows };
}
