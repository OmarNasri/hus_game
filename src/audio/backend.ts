/** Thin seam over WebAudio so the manager is testable in node. */
import type { BusName, NoteSpec } from './cues';

export interface VoiceSpec {
  readonly bus: Exclude<BusName, 'master'>;
  readonly notes: readonly NoteSpec[];
  /** linear gain multiplier (recipe gain with random variation applied) */
  readonly gain: number;
  /** frequency multiplier (1 = unchanged) */
  readonly pitch: number;
  /** total length in seconds */
  readonly duration: number;
}

export interface VoiceHandle { stop(): void }

const NO_HANDLE: VoiceHandle = { stop() { /* nothing playing */ } };

export interface IAudioBackend {
  /** Create/resume the context. Must be safe to call repeatedly. */
  unlock(): void;
  readonly ready: boolean;
  setBusGain(bus: BusName, v: number): void;
  /** Start a voice; onEnded is called exactly once, when it finishes or after stop(). */
  playVoice(v: VoiceSpec, onEnded: () => void): VoiceHandle;
}

/** Backend that makes no sound. */
export class NullBackend implements IAudioBackend {
  ready = false;
  unlock(): void { this.ready = true; }
  setBusGain(): void { /* none */ }
  playVoice(_v: VoiceSpec, onEnded: () => void): VoiceHandle { onEnded(); return NO_HANDLE; }
}

/** Real WebAudio backend. The AudioContext is created only inside unlock(). */
export class WebAudioBackend implements IAudioBackend {
  private ctx: AudioContext | null = null;
  private buses: Partial<Record<BusName, GainNode>> = {};
  private noise: AudioBuffer | null = null;
  private pending: Partial<Record<BusName, number>> = {};

  get ready(): boolean { return this.ctx !== null && this.ctx.state === 'running'; }

  unlock(): void {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        typeof AudioContext !== 'undefined' ? AudioContext
          : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      let ctx: AudioContext;
      try { ctx = new Ctor(); } catch { return; } // blocked or unsupported: stay silent, retry on next gesture
      this.ctx = ctx;
      const master = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor(); // safety limiter so stacked voices never clip
      master.connect(limiter); limiter.connect(ctx.destination);
      this.buses.master = master;
      for (const b of ['music', 'sfx', 'ui'] as const) {
        const g = ctx.createGain();
        g.connect(master);
        this.buses[b] = g;
      }
      for (const [b, v] of Object.entries(this.pending) as [BusName, number][]) this.setBusGain(b, v);
    }
    if (this.ctx.state === 'suspended') {
      try { this.ctx.resume().catch(() => { /* stays suspended until next gesture */ }); } catch { /* same */ }
    }
  }

  setBusGain(bus: BusName, v: number): void {
    const g = this.buses[bus];
    if (g) g.gain.value = v;
    else this.pending[bus] = v;
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let s = 1;
      for (let i = 0; i < d.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = s / 2147483648 - 1; } // fixed LCG, deterministic
      this.noise = buf;
    }
    return this.noise;
  }

  playVoice(v: VoiceSpec, onEnded: () => void): VoiceHandle {
    const ctx = this.ctx;
    const out = this.buses[v.bus];
    if (!ctx || !out || ctx.state !== 'running') { onEnded(); return NO_HANDLE; }
    const t0 = ctx.currentTime;
    let last: AudioScheduledSourceNode | null = null;
    const nodes: AudioNode[] = [];
    for (const note of v.notes) {
      const start = t0 + note.start;
      const end = start + note.dur;
      const env = ctx.createGain();
      const peak = Math.max(0.0002, note.gain * v.gain);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(peak, start + Math.min(0.02, note.dur / 4));
      env.gain.exponentialRampToValueAtTime(0.0001, end);
      let src: AudioScheduledSourceNode;
      if (note.wave === 'noise') {
        const s = ctx.createBufferSource();
        s.buffer = this.noiseBuffer(ctx);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = note.freq * v.pitch;
        s.connect(f); f.connect(env);
        nodes.push(f); // disconnected with the rest in finish()
        src = s;
      } else {
        const o = ctx.createOscillator();
        o.type = note.wave;
        o.frequency.setValueAtTime(note.freq * v.pitch, start);
        if (note.freqEnd !== undefined) o.frequency.exponentialRampToValueAtTime(note.freqEnd * v.pitch, end);
        o.connect(env);
        src = o;
      }
      env.connect(out);
      nodes.push(src, env);
      src.start(start);
      src.stop(end + 0.02);
      if (!last || end >= t0 + v.duration - 1e-6) last = src;
    }
    const sources = nodes.filter((nd): nd is AudioScheduledSourceNode => 'stop' in nd);
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      for (const nd of nodes) { try { nd.disconnect(); } catch { /* already disconnected */ } }
      onEnded();
    };
    if (!last) { finish(); return NO_HANDLE; }
    last.onended = finish;
    return {
      stop: () => {
        if (done) return;
        for (const src of sources) { try { src.stop(); } catch { /* not started or already stopped */ } }
        finish();
      },
    };
  }
}
