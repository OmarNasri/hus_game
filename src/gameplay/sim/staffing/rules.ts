/** Pure staffing rules: queries, coverage and fatigue maths. No module state, no side effects. */
import type { EntityId, GameConfig, Role, SpecialtyId, Zone } from '../../../engine/contracts';
import { getMod } from '../core/modifiers';
import type { SimState, StaffRec } from '../core/state';

const EPS = 1e-9;

/** Idle staff of a role at a post (and with the specialty, when given), ordered by id. Used by treatment. */
export function findIdle(state: SimState, role: Role, zone: Zone, specialty?: SpecialtyId | null): StaffRec[] {
  const out: StaffRec[] = [];
  for (const s of state.staff) {
    if (s.state !== 'idle' || s.role !== role || s.post !== zone) continue;
    if (specialty != null && s.specialty !== specialty) continue;
    out.push(s);
  }
  return out.sort((a, b) => a.id - b.id);
}

/** Beds one ward nurse covers: sim.wardCoverage plus the wardCoverageBonus modifier (whole beds). */
export function bedsPerNurse(state: SimState, cfg: GameConfig): number {
  return Math.max(0, Math.floor(cfg.sim.wardCoverage + getMod(state, 'wardCoverageBonus') + EPS));
}

/** Nurses that count for coverage: ward post, idle or busy (not moving, resting, off shift or training). */
export function coveringNurses(state: SimState): StaffRec[] {
  return state.staff
    .filter((s) => s.role === 'nurse' && s.post === 'ward' && (s.state === 'idle' || s.state === 'busy'))
    .sort((a, b) => a.id - b.id);
}

/**
 * Ids of covered beds. Occupied, unlocked beds in slot order are covered until the covering nurses' capacity
 * (nurses x bedsPerNurse) is used up. A ward step's nurse entry means coverage, not exclusive occupation.
 */
export function coveredBeds(state: SimState, cfg: GameConfig): Set<string> {
  let capacity = coveringNurses(state).length * bedsPerNurse(state, cfg);
  const covered = new Set<string>();
  for (const sl of state.slots) {
    if (sl.kind !== 'bed' || sl.locked || sl.occupantId === null) continue;
    if (capacity <= 0) break;
    covered.add(sl.id);
    capacity--;
  }
  return covered;
}

/** True when the staff member works slower because of fatigue (above fatigueSlowAt). */
export function isFatigueSlowed(s: Pick<StaffRec, 'fatigue'>, cfg: GameConfig): boolean {
  return s.fatigue > cfg.staff.fatigueSlowAt + EPS;
}

/** Speed multiplier from fatigue alone (1 or staff.fatigueSpeedMult). T-032 composes it into staffSpeedMult. */
export function fatigueSpeed(s: Pick<StaffRec, 'fatigue'>, cfg: GameConfig): number {
  return isFatigueSlowed(s, cfg) ? cfg.staff.fatigueSpeedMult : 1;
}

/** Fatigue after `minutes` of the given activity, clamped to 0..100. Busy staff gain, idle or resting staff recover. */
export function advanceFatigue(state: SimState, cfg: GameConfig, s: StaffRec, minutes: number): number {
  let f = s.fatigue;
  if (s.state === 'busy') f += cfg.staff.fatiguePerMinBusy * getMod(state, 'fatigueRateMult') * minutes;
  else if (s.state === 'idle' || s.state === 'resting') f -= cfg.staff.fatigueRecoverPerMin * minutes;
  return Math.min(100, Math.max(0, f));
}

/** Current call-in price of a role in EUR (config cost x callInCostMult). */
export function callInPrice(state: SimState, cfg: GameConfig, role: Role): number {
  return Math.round(cfg.staff.callInCostByRole[role] * getMod(state, 'callInCostMult'));
}

/** Posts the player may assign: every zone used by a condition step or a starting post. */
export function validPosts(cfg: GameConfig): Set<Zone> {
  const z = new Set<Zone>();
  for (const c of cfg.conditions) for (const st of c.steps) z.add(st.zone);
  for (const s of cfg.staff.startStaff) z.add(s.post);
  return z;
}

/** Id helper kept for tests and callers that need a stable order. */
export const byId = (a: { id: EntityId }, b: { id: EntityId }): number => a.id - b.id;
