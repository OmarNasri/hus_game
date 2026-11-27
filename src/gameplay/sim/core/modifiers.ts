/** Modifier registry: global tuning values contributed by sources (upgrades, research, events). Removing a source undoes it. */
import { KNOWN_MODIFIERS } from '../../../engine/contracts';
import type { SimState } from './state';

const known = new Set<string>(KNOWN_MODIFIERS);
/** Per-modifiers-object lookup cache, invalidated by set/clear (restore replaces the object, so the cache resets). */
const cache = new WeakMap<object, Map<string, number>>();

/** Base key without a ':<slotKind>' suffix. */
function baseKey(id: string): string {
  const i = id.indexOf(':');
  return i < 0 ? id : id.slice(0, i);
}

/** Multipliers (key ends with 'Mult') combine by product and default to 1; additive keys sum and default to 0. */
export function isMultiplier(id: string): boolean {
  return baseKey(id).endsWith('Mult');
}

/** True for a documented modifier id (optionally 'stepDurationMult:<slotKind>'). */
export function isKnownModifier(id: string): boolean {
  const i = id.indexOf(':');
  if (i >= 0 && id.slice(0, i) !== 'stepDurationMult') return false;
  return known.has(baseKey(id));
}

function compute(state: SimState, id: string): number {
  const mult = isMultiplier(id);
  let v = mult ? 1 : 0;
  const keys = [id];
  // a suffixed lookup also applies the generic key ('stepDurationMult:bed' includes 'stepDurationMult')
  if (id.includes(':')) keys.push(baseKey(id));
  for (const src of Object.keys(state.modifiers)) {
    const eff = state.modifiers[src]!;
    for (const k of keys) {
      const e = eff[k];
      if (e === undefined) continue;
      v = mult ? v * e : v + e;
    }
  }
  return v;
}

/** Current combined value of a modifier. */
export function getMod(state: SimState, id: string): number {
  let c = cache.get(state.modifiers);
  if (!c) { c = new Map(); cache.set(state.modifiers, c); }
  let v = c.get(id);
  if (v === undefined) { v = compute(state, id); c.set(id, v); }
  return v;
}

/** Sets (replaces) all effects of a source. Throws on unknown modifier ids or non-finite values. */
export function setModifierSource(state: SimState, sourceId: string, effects: Readonly<Record<string, number>>): void {
  for (const k of Object.keys(effects)) {
    if (!isKnownModifier(k)) throw new Error(`unknown modifier id: ${k}`);
    if (!Number.isFinite(effects[k]!)) throw new Error(`modifier ${k} must be finite`);
  }
  state.modifiers[sourceId] = { ...effects };
  cache.delete(state.modifiers);
}

/** Removes a source and all of its effects. */
export function clearModifierSource(state: SimState, sourceId: string): void {
  delete state.modifiers[sourceId];
  cache.delete(state.modifiers);
}
