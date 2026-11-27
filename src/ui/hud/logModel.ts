/**
 * Event log model: maps SimEvents to translatable templates (ids and numbers only, text is resolved at
 * render time so a language switch re-renders correctly), and keeps a bounded, deduplicated, throttled list.
 */
import type { SimEvent } from '../../engine/contracts';
import { alertTextKey } from './alerts';

export type LogSeverity = 'info' | 'good' | 'warn' | 'critical';

export interface LogTemplate {
  key: string;
  /** literal params (numbers, ids) */
  params?: Record<string, string | number>;
  /** params that are i18n keys, translated at render time */
  tparams?: Record<string, string>;
  severity: LogSeverity;
  /** frequent, low-value lines merge into the previous matching line (shown as xN) */
  noisy?: boolean;
  /** lines with the same value may merge */
  dedupe: string;
}

export const LOG_GLYPH: Record<LogSeverity, string> = { info: '●', good: '✓', warn: '▲', critical: '■' };

/** Template for an event, or null when the event is not shown in the log. */
export function describeEvent(e: SimEvent): LogTemplate | null {
  switch (e.type) {
    case 'patientArrived':
      if (e.acuity === 1) return { key: 'hud.log.arrived1', tparams: { condition: `condition.${e.conditionId}` }, severity: 'warn', dedupe: `arrived1:${e.conditionId}` };
      return { key: 'hud.log.arrived', severity: 'info', noisy: true, dedupe: 'arrived' };
    case 'patientDischarged': return { key: 'hud.log.discharged', severity: 'good', noisy: true, dedupe: 'discharged' };
    case 'patientDied': return { key: 'hud.log.died', severity: 'critical', dedupe: 'died' };
    case 'patientWalkedOut': return { key: 'hud.log.walkedOut', severity: 'warn', noisy: true, dedupe: 'walkedOut' };
    case 'staffCalledIn': return { key: 'hud.log.staffCalledIn', severity: 'info', dedupe: 'calledIn' };
    case 'staffLeft': return { key: 'hud.log.staffLeft', severity: 'info', dedupe: 'staffLeft' };
    case 'suppliesDelivered': return { key: 'hud.log.supplies', params: { amount: e.amount }, severity: 'info', dedupe: `supplies:${e.amount}` };
    case 'alertRaised': return { key: 'hud.log.alertRaised', tparams: { alert: alertTextKey(e.alert.kind) }, severity: e.alert.severity === 'info' ? 'info' : e.alert.severity, dedupe: `alert:${e.alert.id}` };
    case 'dayEnded': return { key: 'hud.log.dayEnded', params: { day: e.day }, severity: 'info', dedupe: `day:${e.day}` };
    case 'tierUnlocked': return { key: 'hud.log.tierUnlocked', params: { tier: e.tier }, severity: 'good', dedupe: `tier:${e.tier}` };
    case 'collapsed': return { key: `hud.log.collapsed.${e.cause}`, severity: 'critical', dedupe: `collapsed:${e.cause}` };
    case 'rankChanged':
      return { key: e.to < e.from ? 'hud.log.rankUp' : 'hud.log.rankDown', params: { from: e.from, to: e.to }, severity: e.to < e.from ? 'good' : 'warn', dedupe: `rank:${e.from}:${e.to}` };
    case 'roundEnded': return { key: 'hud.log.roundEnded', params: { round: e.round, rank: e.playerRank, top: e.roundsAtTop }, severity: 'info', dedupe: `round:${e.round}` };
    case 'won': return { key: 'hud.log.won', params: { day: e.day, round: e.round }, severity: 'good', dedupe: 'won' };
    case 'auditResult': return { key: e.passed ? 'hud.log.auditPassed' : 'hud.log.auditFailed', params: { level: e.level }, severity: e.passed ? 'good' : 'warn', dedupe: `audit:${e.level}:${e.passed}` };
    default: return null;
  }
}

export interface LogLine extends LogTemplate {
  id: number;
  count: number;
  /** game time when first seen */
  day: number;
  minuteOfDay: number;
  /** wall-clock ms of the latest merge (for throttling only) */
  lastAt: number;
}

export interface EventLogOptions {
  /** lines kept */
  max?: number;
  /** noisy lines within this many ms merge into the previous matching line */
  coalesceMs?: number;
  /** identical non-noisy lines within this many ms merge */
  duplicateMs?: number;
  /** at most this many new info/good lines per burstWindowMs; warn and critical are never dropped */
  burstMax?: number;
  burstWindowMs?: number;
  /** wall-clock ms; injectable for tests (UI throttling only, never sim logic) */
  now?: () => number;
}

export class EventLog {
  private _lines: LogLine[] = [];
  private nextId = 1;
  private recent: number[] = [];
  /** bumped on every visible change */
  version = 0;
  /** low-priority lines dropped by the burst limiter */
  suppressed = 0;
  private readonly o: Required<EventLogOptions>;

  constructor(opts: EventLogOptions = {}) {
    this.o = { max: 50, coalesceMs: 4000, duplicateMs: 1500, burstMax: 6, burstWindowMs: 1000, now: () => Date.now(), ...opts };
  }

  get lines(): readonly LogLine[] { return this._lines; }

  /** Returns true when the visible log changed. */
  push(e: SimEvent, stamp: { day: number; minuteOfDay: number }): boolean {
    const d = describeEvent(e);
    if (!d) return false;
    const now = this.o.now();
    const window = d.noisy ? this.o.coalesceMs : this.o.duplicateMs;
    for (let i = this._lines.length - 1; i >= Math.max(0, this._lines.length - 5); i--) {
      const l = this._lines[i]!;
      if (l.dedupe === d.dedupe && l.key === d.key && now - l.lastAt < window) {
        l.count++;
        l.lastAt = now;
        this.version++;
        return true;
      }
    }
    if (d.severity === 'info' || d.severity === 'good') {
      this.recent = this.recent.filter((t) => now - t < this.o.burstWindowMs);
      if (this.recent.length >= this.o.burstMax) { this.suppressed++; return false; }
    }
    if (this.recent.length < this.o.burstMax) this.recent.push(now); // bounded even under a warn/critical-only stream
    this._lines.push({ ...d, id: this.nextId++, count: 1, day: stamp.day, minuteOfDay: stamp.minuteOfDay, lastAt: now });
    if (this._lines.length > this.o.max) this._lines.splice(0, this._lines.length - this.o.max);
    this.version++;
    return true;
  }

  clear(): void { this._lines = []; this.recent = []; this.version++; }
}
