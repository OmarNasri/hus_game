import { describe, expect, it } from 'vitest';
import type { Alert, SimEvent } from '../../../src/engine/contracts';
import { alertsSignature, sortAlerts } from '../../../src/ui/hud/alerts';
import { describeEvent, EventLog } from '../../../src/ui/hud/logModel';
import { createI18n } from '../../../src/ui/i18n';

const al = (id: string, kind: Alert['kind'], severity: Alert['severity']): Alert => ({ id, kind, severity });
const stamp = { day: 1, minuteOfDay: 480 };

describe('alert ordering', () => {
  it('sorts by severity, then kind priority, then id, without mutating the input', () => {
    const input = [al('s', 'suppliesLow', 'warn'), al('d', 'debt', 'info'), al('a2', 'acuity1Waiting', 'critical'), al('x', 'strainHigh', 'warn'), al('a1', 'acuity1Waiting', 'warn')];
    const out = sortAlerts(input).map((a) => a.id);
    expect(out).toEqual(['a2', 'a1', 'x', 's', 'd']);
    expect(input[0]!.id).toBe('s');
  });
  it('signature changes only with the displayed alerts', () => {
    const a = [al('s', 'suppliesLow', 'warn')];
    expect(alertsSignature(a)).toBe(alertsSignature([al('s', 'suppliesLow', 'warn')]));
    expect(alertsSignature(a)).not.toBe(alertsSignature([al('s', 'suppliesLow', 'critical')]));
  });
});

describe('event templates', () => {
  const ev: SimEvent[] = [
    { type: 'patientArrived', patientId: 1, acuity: 1, conditionId: 'cardiac-event' },
    { type: 'rankChanged', from: 3, to: 2 },
    { type: 'rankChanged', from: 2, to: 3 },
    { type: 'roundEnded', round: 2, playerRank: 1, roundsAtTop: 2 },
    { type: 'won', day: 40, round: 3 },
    { type: 'tierUnlocked', tier: 2 },
    { type: 'collapsed', cause: 'debt' },
    { type: 'alertRaised', alert: al('s', 'suppliesLow', 'warn') },
  ];
  it('every template key exists in both languages and all params resolve', () => {
    for (const lang of ['en', 'fi']) {
      const warnings: string[] = [];
      const i = createI18n({ navigatorLanguage: lang, warn: (m) => warnings.push(m) });
      for (const e of ev) {
        const d = describeEvent(e)!;
        const p: Record<string, string | number> = { ...d.params };
        for (const [k, key] of Object.entries(d.tparams ?? {})) p[k] = i.t(key);
        const text = i.t(d.key, p);
        expect(text, `${lang} ${e.type}`).not.toMatch(/\{\w+\}/);
        expect(text).not.toBe(d.key);
      }
      expect(warnings).toEqual([]);
    }
  });
  it('rank direction picks the key and params', () => {
    expect(describeEvent({ type: 'rankChanged', from: 3, to: 2 })).toMatchObject({ key: 'hud.log.rankUp', params: { from: 3, to: 2 }, severity: 'good' });
    expect(describeEvent({ type: 'rankChanged', from: 2, to: 3 })).toMatchObject({ key: 'hud.log.rankDown', severity: 'warn' });
  });
  it('roundEnded and won carry their numbers', () => {
    expect(describeEvent(ev[3]!)!.params).toEqual({ round: 2, rank: 1, top: 2 });
    expect(describeEvent(ev[4]!)!.params).toEqual({ day: 40, round: 3 });
  });
  it('condition is a translated param; internal events are not logged', () => {
    expect(describeEvent(ev[0]!)!.tparams).toEqual({ condition: 'condition.cardiac-event' });
    expect(describeEvent({ type: 'stepStarted', patientId: 1, stepIndex: 0, slotId: 'bed-1' })).toBeNull();
    expect(describeEvent({ type: 'alertCleared', alert: al('s', 'suppliesLow', 'warn') })).toBeNull();
  });
});

describe('event log dedupe and throttling', () => {
  const arrival = (id: number): SimEvent => ({ type: 'patientArrived', patientId: id, acuity: 3, conditionId: 'infection' });
  it('coalesces noisy lines into one counted line', () => {
    let now = 0;
    const log = new EventLog({ now: () => now });
    for (let k = 0; k < 10; k++) { log.push(arrival(k), stamp); now += 100; }
    expect(log.lines).toHaveLength(1);
    expect(log.lines[0]!.count).toBe(10);
  });
  it('starts a new line after the coalesce window', () => {
    let now = 0;
    const log = new EventLog({ now: () => now, coalesceMs: 1000 });
    log.push(arrival(1), stamp); now += 5000; log.push(arrival(2), stamp);
    expect(log.lines).toHaveLength(2);
  });
  it('merges identical events within the duplicate window only', () => {
    let now = 0;
    const log = new EventLog({ now: () => now, duplicateMs: 1000 });
    const e: SimEvent = { type: 'patientDied', patientId: 1 };
    log.push(e, stamp); now += 500; log.push(e, stamp); now += 2000; log.push(e, stamp);
    expect(log.lines.map((l) => l.count)).toEqual([2, 1]);
  });
  it('drops info lines beyond the burst limit but never warn or critical', () => {
    const log = new EventLog({ now: () => 0, burstMax: 3 });
    for (let k = 0; k < 10; k++) log.push({ type: 'suppliesDelivered', amount: k + 1 }, stamp);
    expect(log.lines).toHaveLength(3);
    expect(log.suppressed).toBe(7);
    log.push({ type: 'patientDied', patientId: 9 }, stamp);
    log.push({ type: 'collapsed', cause: 'strain' }, stamp);
    expect(log.lines.map((l) => l.severity).slice(-2)).toEqual(['critical', 'critical']);
  });
  it('keeps at most max lines and bumps version on change only', () => {
    const log = new EventLog({ now: () => 0, max: 3, burstMax: 99 });
    for (let k = 1; k <= 6; k++) log.push({ type: 'dayEnded', day: k, stats: {} as never, fundsAfter: 0 }, stamp);
    expect(log.lines.map((l) => l.params!.day)).toEqual([4, 5, 6]);
    const v = log.version;
    expect(log.push({ type: 'stepStarted', patientId: 1, stepIndex: 0, slotId: 's' }, stamp)).toBe(false);
    expect(log.version).toBe(v);
  });
});
