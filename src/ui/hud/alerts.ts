/** Pure alert helpers: ordering, text keys, glyphs and a change signature. */
import type { Alert } from '../../engine/contracts';

export type AlertSeverity = Alert['severity'];

const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, warn: 1, info: 2 };
const KIND_ORDER: readonly Alert['kind'][] = ['acuity1Waiting', 'strainHigh', 'debt', 'staffExhausted', 'suppliesLow'];

/** Non-colour cue per severity (shape differs: circle, triangle, square). */
export const SEVERITY_GLYPH: Record<AlertSeverity, string> = { info: '●', warn: '▲', critical: '■' };

export function alertTextKey(kind: Alert['kind']): string { return `hud.alert.${kind}`; }
export function severityKey(sev: AlertSeverity): string { return `hud.sev.${sev}`; }

/** Most severe first, then by kind priority, then id. Returns a new array. */
export function sortAlerts(alerts: readonly Alert[]): Alert[] {
  const kindRank = (k: Alert['kind']): number => { const i = KIND_ORDER.indexOf(k); return i < 0 ? KIND_ORDER.length : i; };
  return [...alerts].sort((a, b) =>
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || kindRank(a.kind) - kindRank(b.kind) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Changes only when the displayed alerts change. */
export function alertsSignature(alerts: readonly Alert[]): string {
  return alerts.map((a) => `${a.id}|${a.kind}|${a.severity}`).join(';');
}
