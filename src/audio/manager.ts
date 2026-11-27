import type { AudioCue, IAudio, ISettings, SimEvent } from '../engine/contracts';
import { type IAudioBackend, NullBackend, type VoiceHandle, WebAudioBackend } from './backend';
import { CUE_RECIPES, type BusName, eventToCue } from './cues';

export type VolumeBus = Exclude<BusName, never>;

export interface AudioOptions {
  /** defaults to the real WebAudio backend */
  backend?: IAudioBackend;
  /** returns [0,1); inject for determinism. Defaults to Math.random. */
  random?: () => number;
  /** persisted volumes (keys vol.master, vol.sfx, vol.music, vol.ui) */
  settings?: ISettings;
  /** concurrent voice cap (default 8) */
  maxVoices?: number;
  /** same cue is ignored if replayed within this many ms (default 60) */
  minRepeatMs?: number;
  /** clock in ms; inject for tests */
  now?: () => number;
  /** called when a cue is played (captions/subtitles hook) */
  onCue?: (cue: AudioCue) => void;
}

const DEFAULT_VOL: Record<VolumeBus, number> = { master: 0.8, sfx: 1, music: 0.6, ui: 1 };
/** +-4% pitch (about +-70 cents) and +-10% volume */
const PITCH_VAR = 0.04;
const GAIN_VAR = 0.1;

export class WebAudioManager implements IAudio {
  private readonly backend: IAudioBackend;
  private readonly rnd: () => number;
  private readonly settings: ISettings | undefined;
  private readonly maxVoices: number;
  private readonly minRepeatMs: number;
  private readonly now: () => number;
  private readonly onCue: ((cue: AudioCue) => void) | undefined;
  private readonly vol: Record<VolumeBus, number> = { ...DEFAULT_VOL };
  private readonly active: { priority: number; handle: VoiceHandle | null }[] = [];
  private readonly lastGroup = new Map<string, { t: number; priority: number }>();
  private readonly lastPlayed = new Map<AudioCue, number>();
  private unlocked = false;

  constructor(opts: AudioOptions = {}) {
    this.backend = opts.backend ?? new WebAudioBackend();
    this.rnd = opts.random ?? Math.random;
    this.settings = opts.settings;
    this.maxVoices = opts.maxVoices ?? 8;
    this.minRepeatMs = opts.minRepeatMs ?? 60;
    this.now = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.onCue = opts.onCue;
    for (const b of Object.keys(this.vol) as VolumeBus[]) {
      const v = this.settings?.get<number>(`vol.${b}`, this.vol[b]) ?? this.vol[b];
      if (typeof v === 'number' && Number.isFinite(v)) this.vol[b] = clamp01(v); // corrupt stored value: keep default
    }
  }

  /** Call from a user gesture. Idempotent. */
  unlock(): void {
    this.backend.unlock();
    if (!this.unlocked) {
      this.unlocked = true;
      for (const b of Object.keys(this.vol) as VolumeBus[]) this.backend.setBusGain(b, this.vol[b]);
    }
  }

  /** Registers one-shot listeners that unlock on the first pointer/key/touch gesture. Returns a remover. */
  attachUnlockListeners(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = document): () => void {
    const evs = ['pointerdown', 'keydown', 'touchend'];
    const remove = (): void => { for (const e of evs) target.removeEventListener(e, handler); };
    const handler = (): void => { this.unlock(); if (this.backend.ready) remove(); };
    for (const e of evs) target.addEventListener(e, handler);
    return remove;
  }

  handleEvent(e: SimEvent): void {
    const cue = eventToCue(e);
    if (cue) this.play(cue);
  }

  play(cue: AudioCue): void {
    if (!this.unlocked) return;
    const r = CUE_RECIPES[cue];
    const t = this.now();
    const prev = this.lastPlayed.get(cue);
    if (prev !== undefined && t - prev < Math.max(this.minRepeatMs, r.cooldownMs)) return;
    if (r.group && r.cooldownMs > 0) {
      // shared throttle: a strictly higher-priority cue (e.g. alarm over arrival) breaks through
      const g = this.lastGroup.get(r.group);
      if (g && t - g.t < r.cooldownMs && r.priority <= g.priority) return;
    }
    if (this.active.length >= this.maxVoices) {
      // steal the lowest-priority voice only if the new cue outranks it, otherwise drop
      let lowest = 0;
      for (let i = 1; i < this.active.length; i++) if (this.active[i]!.priority < this.active[lowest]!.priority) lowest = i;
      if (this.active[lowest]!.priority >= r.priority) return;
      const [victim] = this.active.splice(lowest, 1);
      victim!.handle?.stop(); // actually cut the stolen voice
    }
    this.lastPlayed.set(cue, t);
    if (r.group) this.lastGroup.set(r.group, { t, priority: r.priority });
    const pitch = 1 + (this.rnd() * 2 - 1) * PITCH_VAR;
    const gain = r.gain * (1 + (this.rnd() * 2 - 1) * GAIN_VAR);
    const duration = r.notes.reduce((m, nn) => Math.max(m, nn.start + nn.dur), 0);
    const slot: { priority: number; handle: VoiceHandle | null } = { priority: r.priority, handle: null };
    this.active.push(slot);
    this.onCue?.(cue);
    const handle = this.backend.playVoice({ bus: r.bus, notes: r.notes, gain, pitch, duration }, () => {
      const i = this.active.indexOf(slot);
      if (i >= 0) this.active.splice(i, 1);
    });
    slot.handle = handle;
  }

  setVolume(bus: VolumeBus, v: number): void {
    const c = clamp01(v);
    this.vol[bus] = c;
    this.settings?.set(`vol.${bus}`, c);
    if (this.unlocked) this.backend.setBusGain(bus, c);
  }

  getVolume(bus: VolumeBus): number { return this.vol[bus]; }
  get activeVoices(): number { return this.active.length; }
}

function clamp01(v: number): number { return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0; }

/** Silent IAudio for tests and headless runs. Records cues for assertions. */
export class NullAudio implements IAudio {
  readonly played: AudioCue[] = [];
  readonly volumes: Partial<Record<VolumeBus, number>> = {};
  unlocked = false;
  unlock(): void { this.unlocked = true; }
  handleEvent(e: SimEvent): void { const c = eventToCue(e); if (c) this.played.push(c); }
  play(cue: AudioCue): void { this.played.push(cue); }
  setVolume(bus: VolumeBus, v: number): void { this.volumes[bus] = v; }
}

export { NullBackend };
