import { describe, expect, it } from 'vitest';
import { KNOWN_MODIFIERS, SAVE_VERSION, SIM_VERSION } from './index';
import type { Command, SimEvent, WorldSnapshot } from './index';

describe('contracts barrel', () => {
  it('exposes the version constants and modifier list', () => {
    expect(SIM_VERSION).toBe(1);
    expect(SAVE_VERSION).toBe(1);
    expect(KNOWN_MODIFIERS).toContain('arrivalRateMult');
  });

  it('discriminates commands and events by type', () => {
    const c: Command = { type: 'setSpeed', speed: 2 };
    const e: SimEvent = { type: 'rankChanged', from: 2, to: 1 };
    const label = (x: Command | SimEvent): string => x.type;
    expect(label(c)).toBe('setSpeed');
    expect(label(e)).toBe('rankChanged');
    const snap = null as unknown as WorldSnapshot | null;
    expect(snap).toBeNull();
  });
});
