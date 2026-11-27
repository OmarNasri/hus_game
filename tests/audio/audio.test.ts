import { describe, expect, it } from 'vitest';
import type { AudioCue, SimEvent } from '../../src/engine/contracts';
import { ALL_CUES, CUE_RECIPES, eventToCue, NullAudio, WebAudioManager, type IAudioBackend, type VoiceSpec } from '../../src/audio';

class FakeBackend implements IAudioBackend {
  ready = false;
  unlocks = 0;
  gains: Record<string, number> = {};
  voices: VoiceSpec[] = [];
  enders: (() => void)[] = [];
  unlock(): void { this.unlocks++; this.ready = true; }
  setBusGain(b: string, v: number): void { this.gains[b] = v; }
  playVoice(v: VoiceSpec, e: () => void): void { this.voices.push(v); this.enders.push(e); }
}

const mk = (o: Partial<ConstructorParameters<typeof WebAudioManager>[0]> = {}) => {
  const backend = new FakeBackend();
  let t = 0;
  const m = new WebAudioManager({ backend, random: () => 0.5, now: () => (t += 1000), ...o });
  return { backend, m };
};

describe('eventToCue', () => {
  const alert = (kind: 'suppliesLow' | 'debt') => ({ type: 'alertRaised', alert: { id: 'a', kind, severity: 'warn' } }) as SimEvent;
  const table: [SimEvent, AudioCue | null][] = [
    [{ type: 'patientArrived', patientId: 1, acuity: 1, conditionId: 'c' }, 'alarm'],
    [{ type: 'patientArrived', patientId: 1, acuity: 2, conditionId: 'c' }, 'arrival'],
    [{ type: 'patientArrived', patientId: 1, acuity: 3, conditionId: 'c' }, 'arrival'],
    [{ type: 'patientDischarged', patientId: 1, income: 10 }, 'discharge'],
    [{ type: 'patientDied', patientId: 1 }, 'death'],
    [alert('suppliesLow'), 'suppliesLow'],
    [alert('debt'), null],
    [{ type: 'collapsed', cause: 'strain' } as SimEvent, 'collapse'],
    [{ type: 'rankChanged', from: 3, to: 2 }, 'rankUp'],
    [{ type: 'rankChanged', from: 2, to: 3 }, 'rankDown'],
    [{ type: 'rankChanged', from: 2, to: 2 }, null],
    [{ type: 'tierUnlocked', tier: 2 }, 'rankUp'],
    [{ type: 'won', day: 150, round: 3 }, 'victory'],
    [{ type: 'patientAdmitted', patientId: 1 }, null],
  ];
  it.each(table)('%j -> %s', (e, cue) => expect(eventToCue(e)).toBe(cue));
});

describe('recipes', () => {
  it('every cue has a non-empty recipe', () => {
    expect(ALL_CUES).toHaveLength(10);
    for (const c of ALL_CUES) expect(CUE_RECIPES[c].notes.length).toBeGreaterThan(0);
  });
});

describe('WebAudioManager', () => {
  it('does nothing before unlock and creates no context (backend untouched)', () => {
    const { backend, m } = mk();
    m.play('click');
    expect(backend.unlocks).toBe(0);
    expect(backend.voices).toHaveLength(0);
  });

  it('plays after unlock and applies stored volumes to buses', () => {
    const { backend, m } = mk();
    m.setVolume('sfx', 0.3);
    m.unlock();
    m.unlock();
    expect(backend.gains.sfx).toBe(0.3);
    expect(backend.gains.master).toBeDefined();
    m.play('click');
    expect(backend.voices[0]?.bus).toBe('ui');
    m.handleEvent({ type: 'won', day: 1, round: 1 });
    expect(backend.voices[1]?.bus).toBe('sfx');
    m.setVolume('music', 2);
    expect(backend.gains.music).toBe(1);
  });

  it('applies deterministic variation from the injected rng', () => {
    const lo = mk({ random: () => 0 });
    lo.m.unlock(); lo.m.play('arrival');
    const v = lo.backend.voices[0]!;
    expect(v.pitch).toBeCloseTo(0.96);
    expect(v.gain).toBeCloseTo(CUE_RECIPES.arrival.gain * 0.9);
    const mid = mk({ random: () => 0.5 });
    mid.m.unlock(); mid.m.play('arrival');
    expect(mid.backend.voices[0]!.pitch).toBeCloseTo(1);
  });

  it('limits concurrent voices, steals only for higher priority, frees on end', () => {
    const { backend, m } = mk({ maxVoices: 2 });
    m.unlock();
    m.play('arrival'); m.play('discharge');
    expect(m.activeVoices).toBe(2);
    m.play('click'); // lower priority: dropped
    expect(backend.voices).toHaveLength(2);
    m.play('alarm'); // higher: steals
    expect(backend.voices).toHaveLength(3);
    expect(m.activeVoices).toBe(2);
    backend.enders.forEach((e) => e());
    expect(m.activeVoices).toBe(0);
  });

  it('debounces rapid repeats of the same cue', () => {
    const backend = new FakeBackend();
    let t = 0;
    const m = new WebAudioManager({ backend, random: () => 0.5, now: () => t });
    m.unlock();
    m.play('click'); t = 10; m.play('click'); t = 100; m.play('click');
    expect(backend.voices).toHaveLength(2);
  });

  it('reads and persists volumes via settings', () => {
    const store: Record<string, unknown> = { 'vol.music': 0.2 };
    const settings = { get: <T,>(k: string, f: T) => (k in store ? (store[k] as T) : f), set: <T,>(k: string, v: T) => { store[k] = v; } };
    const { m } = mk({ settings });
    expect(m.getVolume('music')).toBe(0.2);
    m.setVolume('master', 0.5);
    expect(store['vol.master']).toBe(0.5);
  });

  it('attachUnlockListeners unlocks on first gesture and removes itself', () => {
    const { backend, m } = mk();
    const hs = new Map<string, () => void>();
    const target = { addEventListener: (e: string, h: () => void) => hs.set(e, h), removeEventListener: (e: string) => hs.delete(e) } as never;
    m.attachUnlockListeners(target);
    hs.get('pointerdown')!();
    expect(backend.unlocks).toBe(1);
    expect(hs.size).toBe(0);
  });
});

describe('NullAudio', () => {
  it('records cues silently', () => {
    const a = new NullAudio();
    a.unlock(); a.handleEvent({ type: 'patientDied', patientId: 1 }); a.play('click'); a.setVolume('sfx', 0.5);
    expect(a.played).toEqual(['death', 'click']);
    expect(a.unlocked).toBe(true);
  });
});
