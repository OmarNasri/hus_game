/** Pure data: SimEvent -> cue table and synthesis recipes for each cue. No WebAudio here. */
import type { AudioCue, SimEvent } from '../engine/contracts';

export type BusName = 'master' | 'music' | 'sfx' | 'ui';

/** One synthesised note (oscillator with an attack/decay envelope), or filtered noise. */
export interface NoteSpec {
  readonly wave: OscillatorType | 'noise';
  /** Hz (noise: filter centre) */
  readonly freq: number;
  /** optional glide target in Hz */
  readonly freqEnd?: number;
  /** seconds from cue start */
  readonly start: number;
  /** seconds, including decay */
  readonly dur: number;
  /** 0..1 peak */
  readonly gain: number;
}

export interface CueRecipe {
  readonly bus: Exclude<BusName, 'master'>;
  /** relative loudness, 0..1 */
  readonly gain: number;
  /** higher wins when the voice limit is reached */
  readonly priority: number;
  readonly notes: readonly NoteSpec[];
  /** min ms between plays of this cue (0 = only the global repeat guard) */
  readonly cooldownMs: number;
  /** cues sharing a group share one cooldown; a higher-priority cue may break through */
  readonly group?: string;
}

const n = (wave: NoteSpec['wave'], freq: number, start: number, dur: number, gain: number, freqEnd?: number): NoteSpec =>
  freqEnd === undefined ? { wave, freq, start, dur, gain } : { wave, freq, freqEnd, start, dur, gain };

/** Soft, calm placeholder sounds (sine/triangle, slow-ish attacks, no harsh tones). */
export const CUE_RECIPES: Readonly<Record<AudioCue, CueRecipe>> = {
  click: { bus: 'ui', gain: 0.5, priority: 0, cooldownMs: 0, notes: [n('sine', 660, 0, 0.07, 0.6, 520)] },
  arrival: { bus: 'sfx', gain: 0.5, priority: 1, cooldownMs: 2000, group: 'arrival', notes: [n('sine', 523.25, 0, 0.3, 0.5), n('sine', 659.25, 0.12, 0.4, 0.5)] },
  // urgent but gentle: two soft repeating triangle pings
  alarm: {
    bus: 'sfx', gain: 0.6, priority: 4, cooldownMs: 2000, group: 'arrival',
    notes: [n('triangle', 880, 0, 0.25, 0.5), n('triangle', 880, 0.3, 0.25, 0.5), n('triangle', 740, 0.6, 0.4, 0.45)],
  },
  discharge: {
    bus: 'sfx', gain: 0.5, priority: 2, cooldownMs: 800,
    notes: [n('sine', 523.25, 0, 0.35, 0.45), n('sine', 659.25, 0.1, 0.35, 0.45), n('sine', 783.99, 0.2, 0.6, 0.45)],
  },
  death: { bus: 'sfx', gain: 0.4, priority: 3, cooldownMs: 1500, notes: [n('sine', 220, 0, 1.0, 0.5, 196), n('sine', 261.63, 0, 1.0, 0.3, 233)] },
  suppliesLow: { bus: 'sfx', gain: 0.5, priority: 3, cooldownMs: 5000, notes: [n('triangle', 440, 0, 0.2, 0.5), n('triangle', 392, 0.22, 0.35, 0.5)] },
  collapse: {
    bus: 'sfx', gain: 0.55, priority: 5, cooldownMs: 3000,
    notes: [n('sine', 196, 0, 1.6, 0.55, 98), n('sine', 147, 0.1, 1.5, 0.4, 73), n('noise', 300, 0, 0.8, 0.12)],
  },
  rankUp: {
    bus: 'sfx', gain: 0.5, priority: 3, cooldownMs: 1000,
    notes: [n('sine', 392, 0, 0.3, 0.45), n('sine', 523.25, 0.14, 0.3, 0.45), n('sine', 659.25, 0.28, 0.5, 0.45)],
  },
  rankDown: { bus: 'sfx', gain: 0.45, priority: 3, cooldownMs: 1000, notes: [n('sine', 523.25, 0, 0.3, 0.4), n('sine', 392, 0.16, 0.5, 0.4)] },
  victory: {
    bus: 'sfx', gain: 0.55, priority: 5, cooldownMs: 3000,
    notes: [
      n('sine', 523.25, 0, 0.5, 0.45), n('sine', 659.25, 0.18, 0.5, 0.45),
      n('sine', 783.99, 0.36, 0.5, 0.45), n('sine', 1046.5, 0.54, 1.2, 0.5),
    ],
  },
};

export const ALL_CUES = Object.keys(CUE_RECIPES) as AudioCue[];

/**
 * Pure mapping from a sim event to a cue, or null for events with no sound.
 * Rank 1 is best, so `to < from` is an improvement.
 */
export function eventToCue(e: SimEvent): AudioCue | null {
  switch (e.type) {
    case 'patientArrived': return e.acuity === 1 ? 'alarm' : 'arrival';
    case 'patientDischarged': return 'discharge';
    case 'patientDied': return 'death';
    case 'alertRaised': return e.alert.kind === 'suppliesLow' ? 'suppliesLow' : null;
    case 'collapsed': return 'collapse';
    // patientWalkedOut, staffCalledIn/Left, patientAdmitted, step*, day/market/contract events: silent by design (calm mix, UI log covers them)
    case 'rankChanged': return e.to < e.from ? 'rankUp' : e.to > e.from ? 'rankDown' : null;
    case 'tierUnlocked': return 'rankUp';
    case 'won': return 'victory';
    default: return null;
  }
}
