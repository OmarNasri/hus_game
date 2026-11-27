/** Shape checks for a parsed save (restore). Every failure is SimRestoreError('corrupt') naming the path; never a later TypeError. */
import { SimRestoreError } from './errors';

type Rec = Record<string, unknown>;

const PHASES = ['waiting', 'treating', 'recovering', 'discharged', 'died', 'walkedOut'];
const STAFF_STATES = ['idle', 'moving', 'busy', 'resting', 'offShift', 'training'];
const ROLES = ['doctor', 'nurse', 'specialist', 'technician'];
const ZONES = ['emergency', 'ward', 'diagnostics', 'theatre', 'clinic'];
const SLOT_KINDS = ['seat', 'triageDesk', 'bay', 'bed', 'imaging', 'pharmacy', 'hdu', 'lab', 'theatre', 'rehab', 'clinicRoom'];
const STATUSES = ['running', 'collapsed', 'won'];
const POLICIES = ['manual', 'fifo', 'acuity'];
const SPEEDS = [0, 1, 2, 4];
const DAY_STAT_KEYS = ['treated', 'died', 'walkedOut', 'income', 'costs', 'avgWaitMin', 'arrived', 'seen', 'seenInTime'];
const METRIC_KEYS = ['finance', 'availability', 'quality', 'satisfaction', 'wellbeing'];

function bad(path: string, want: string): never {
  throw new SimRestoreError('corrupt', `${path}: expected ${want}`);
}
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (o: Rec, k: string, path: string): number => {
  const v = o[k];
  if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${path}.${k}`, 'a finite number');
  return v;
};
const numOrNull = (o: Rec, k: string, path: string): void => { if (o[k] !== null) num(o, k, path); };
const int = (o: Rec, k: string, path: string): void => { if (!Number.isInteger(num(o, k, path))) bad(`${path}.${k}`, 'an integer'); };
const str = (o: Rec, k: string, path: string): void => { if (typeof o[k] !== 'string') bad(`${path}.${k}`, 'a string'); };
const strOrNull = (o: Rec, k: string, path: string): void => { if (o[k] !== null) str(o, k, path); };
const bool = (o: Rec, k: string, path: string): void => { if (typeof o[k] !== 'boolean') bad(`${path}.${k}`, 'a boolean'); };
const oneOf = (o: Rec, k: string, path: string, allowed: readonly (string | number)[]): void => {
  if (!allowed.includes(o[k] as string | number)) bad(`${path}.${k}`, `one of ${allowed.join('|')}`);
};
const obj = (o: Rec, k: string, path: string): Rec => {
  const v = o[k];
  if (!isObj(v)) bad(`${path}.${k}`, 'an object');
  return v;
};
const arr = (o: Rec, k: string, path: string): unknown[] => {
  const v = o[k];
  if (!Array.isArray(v)) bad(`${path}.${k}`, 'an array');
  return v;
};
const each = (o: Rec, k: string, path: string, fn: (r: Rec, p: string) => void): void => {
  arr(o, k, path).forEach((r, i) => {
    const p = `${path}.${k}[${i}]`;
    if (!isObj(r)) bad(p, 'an object');
    fn(r, p);
  });
};

function numberList(o: Rec, k: string, path: string): void {
  arr(o, k, path).forEach((v, i) => { if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${path}.${k}[${i}]`, 'a finite number'); });
}

function dayStats(r: Rec, p: string): void {
  for (const k of DAY_STAT_KEYS) num(r, k, p);
}

function patient(r: Rec, p: string): void {
  int(r, 'id', p); str(r, 'conditionId', p); oneOf(r, 'acuity', p, [1, 2, 3]); oneOf(r, 'phase', p, PHASES);
  num(r, 'stability', p); num(r, 'waitedMin', p); int(r, 'stepIndex', p); num(r, 'stepProgress', p);
  strOrNull(r, 'slotId', p); numberList(r, 'staffIds', p); numOrNull(r, 'finishedTick', p);
}

function staff(r: Rec, p: string): void {
  int(r, 'id', p); str(r, 'name', p); oneOf(r, 'role', p, ROLES); oneOf(r, 'post', p, ZONES); oneOf(r, 'state', p, STAFF_STATES);
  num(r, 'fatigue', p); numOrNull(r, 'patientId', p); bool(r, 'temporary', p); numOrNull(r, 'shiftEndsInMin', p);
  num(r, 'skillLevel', p); strOrNull(r, 'specialty', p); num(r, 'wagePerDay', p); numOrNull(r, 'trainingEndsDay', p);
}

function slot(r: Rec, p: string): void {
  str(r, 'id', p); oneOf(r, 'kind', p, SLOT_KINDS); str(r, 'roomId', p); num(r, 'x', p); num(r, 'y', p);
  numOrNull(r, 'occupantId', p); bool(r, 'covered', p); bool(r, 'locked', p);
}

function market(m: Rec, p: string): void {
  each(m, 'rivals', p, (r, rp) => {
    str(r, 'id', rp); num(r, 'score', rp); int(r, 'stageIndex', rp);
    const mt = obj(r, 'metrics', rp);
    for (const k of METRIC_KEYS) num(mt, k, `${rp}.metrics`);
  });
  int(m, 'round', p); int(m, 'roundsAtTop', p); bool(m, 'hasWon', p);
  numOrNull(m, 'playerScore', p); numOrNull(m, 'playerRank', p); numOrNull(m, 'prevPlayerRank', p);
  each(m, 'history', p, dayStats);
}

function modifiers(m: Rec, p: string): void {
  for (const src of Object.keys(m)) {
    const eff = m[src];
    if (!isObj(eff)) bad(`${p}.${src}`, 'an object');
    for (const k of Object.keys(eff)) {
      const v = eff[k];
      if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${p}.${src}.${k}`, 'a finite number');
    }
  }
}

/**
 * Checks the parsed `state` record of a save. ext blocks are module-private: only "is an object" is checked here
 * (modules validate their own block). Extra fields are tolerated.
 */
export function validateSavedState(st: Rec): void {
  const p = 'state';
  for (const k of ['tick', 'day', 'tickOfDay', 'funds', 'supplies', 'reputation', 'tier', 'strain', 'nextEntityId']) num(st, k, p);
  oneOf(st, 'speed', p, SPEEDS); oneOf(st, 'policy', p, POLICIES); oneOf(st, 'status', p, STATUSES);
  str(st, 'hospitalName', p); bool(st, 'awaitingNextDay', p);
  numOrNull(st, 'supplyOrderEta', p); numOrNull(st, 'collapseCountdownMin', p);
  if (st.collapseCause !== null) oneOf(st, 'collapseCause', p, ['strain', 'debt']);
  each(st, 'patients', p, patient);
  each(st, 'staff', p, staff);
  each(st, 'slots', p, slot);
  each(st, 'queue', p, (r, qp) => str(r, 'type', qp));
  dayStats(obj(st, 'dayStats', p), `${p}.dayStats`);
  market(obj(st, 'market', p), `${p}.market`);
  modifiers(obj(st, 'modifiers', p), `${p}.modifiers`);
  obj(st, 'ext', p);
}
