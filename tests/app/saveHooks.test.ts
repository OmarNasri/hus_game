import { describe, expect, it } from 'vitest';
import { loadBundledConfig } from '../../src/app/configSource';
import { SaveHooks } from '../../src/app/saveHooks';
import { LocalSaveStore, MemoryStorage } from '../../src/engine/save';
import { simFactory } from '../../src/gameplay/sim';

function make(clock: { t: number }) {
  const { config, contentHash } = loadBundledConfig();
  const store = new LocalSaveStore(new MemoryStorage());
  const hooks = new SaveHooks({ store, config, contentHash, factory: simFactory, now: () => clock.t });
  return { config, hooks, store };
}

describe('SaveHooks', () => {
  it('rotates the 3-slot autosave ring and keeps the clock monotonic when it steps back', () => {
    const clock = { t: 1_800_000_000_000 };
    const { config, hooks, store } = make(clock);
    const sim = simFactory.create(config, 5, { hospitalName: 'Test' });
    const slots: string[] = [];
    for (let i = 0; i < 4; i++) {
      expect(hooks.autosave(sim, 1 + i).ok).toBe(true);
      clock.t -= 5000; // wall clock goes backwards
      slots.push(store.newest()!.slot);
    }
    expect(slots).toEqual(['auto-0', 'auto-1', 'auto-2', 'auto-0']);
    expect(hooks.newestLoadable()!.playTimeMin).toBe(4);
  });

  it('restores a saved sim with its play time, and reports a missing slot', () => {
    const { config, hooks } = make({ t: 1_800_000_000_000 });
    const sim = simFactory.create(config, 9, { hospitalName: 'Roundtrip' });
    for (let i = 0; i < 200; i++) sim.step();
    expect(hooks.save('manual-2', sim, 12.5).ok).toBe(true);
    const r = hooks.load('manual-2');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.playTimeMin).toBe(12.5);
      expect(r.sim.serialize()).toBe(sim.serialize());
    }
    expect(hooks.load('manual-3').ok).toBe(false);
  });

  it('milestone saves go to the milestone ring by tier', () => {
    const { config, hooks, store } = make({ t: 1_800_000_000_000 });
    const sim = simFactory.create(config, 1);
    hooks.milestone(sim, 0, 2);
    expect(store.list().map((s) => s.slot)).toEqual(['milestone-0']);
  });
});
