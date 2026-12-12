/**
 * Adaptive procedural music (Phase 6).
 *
 * Every theme is ORIGINAL and generated in real time from small pattern descriptions
 * (scales, chord degrees and 16-step rhythms) with Web Audio oscillators — no samples or
 * third-party compositions are bundled, so there are no licensing concerns.
 *
 * Layers (each with its own gain, cross-faded smoothly):
 * - base   : pad + bass, always on
 * - rhythm : drums, scales with intensity (depth pace)
 * - danger : low pulses + dissonant shimmer when creatures are about to attack
 * - chase  : extra 16th hats + octave arpeggio when danger is high / boss phase 2+
 *
 * Sonar pulses duck the music briefly so the echo is always readable. Theme changes are
 * quantized to the next bar and cross-faded. Scheduling uses a short look-ahead driven by
 * the game loop (`update()`), so the music naturally pauses when the tab is hidden.
 */
import type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  OscillatorNodeLike
} from './soundEngine';

export type MusicThemeId =
  | 'menu'
  | 'reef'
  | 'kelp'
  | 'rift'
  | 'abyss'
  | 'crystal'
  | 'city'
  | 'surge'
  | 'secret'
  | 'leviathan';

export interface MusicTheme {
  readonly id: MusicThemeId;
  readonly bpm: number;
  /** MIDI note of the tonic (octave 3). */
  readonly root: number;
  /** Scale as semitone offsets. */
  readonly scale: readonly number[];
  /** One chord per bar: scale degree of the chord root (0-based). */
  readonly progression: readonly number[];
  readonly kick: string;
  readonly snare: string;
  readonly hat: string;
  /** Bass: digit = chord tone index (0 root, 1 third, 2 fifth), '.' rest. */
  readonly bass: string;
  /** Arpeggio: digit = chord tone index (3+ = octave), '.' rest. */
  readonly arp: string;
  readonly padWave: OscillatorType;
  readonly leadWave: OscillatorType;
  readonly bassWave: OscillatorType;
  /** Lowpass cutoff for the pad/bass bus (darker biomes are lower). */
  readonly cutoff: number;
}

const T = (t: MusicTheme) => t;

export const MUSIC_THEMES: Readonly<Record<MusicThemeId, MusicTheme>> = Object.freeze({
  menu: T({
    id: 'menu', bpm: 70, root: 50, scale: [0, 2, 3, 5, 7, 9, 10], progression: [0, 6, 5, 6],
    kick: 'x...............', snare: '................', hat: '........x.......',
    bass: '0.......2.......', arp: '0...2...4...2...', padWave: 'sine', leadWave: 'sine', bassWave: 'sine', cutoff: 900
  }),
  reef: T({
    id: 'reef', bpm: 85, root: 53, scale: [0, 2, 4, 6, 7, 9, 11], progression: [0, 5, 3, 4],
    kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.',
    bass: '0...0.2.0...2...', arp: '0.2.4.2.3.2.4.2.', padWave: 'triangle', leadWave: 'triangle', bassWave: 'triangle', cutoff: 1500
  }),
  kelp: T({
    id: 'kelp', bpm: 100, root: 55, scale: [0, 2, 4, 5, 7, 9, 10], progression: [0, 6, 3, 4],
    kick: 'x..x....x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
    bass: '0..0..2.0..1..2.', arp: '0..2..4..2..3...', padWave: 'triangle', leadWave: 'square', bassWave: 'sawtooth', cutoff: 1300
  }),
  rift: T({
    id: 'rift', bpm: 120, root: 52, scale: [0, 1, 3, 5, 7, 8, 10], progression: [0, 1, 5, 6],
    kick: 'x...x...x...x...', snare: '....x.......x..x', hat: 'xxx.xxx.xxx.xxx.',
    bass: '00.000.000.000.2', arp: '0.1.2.4.0.1.2.4.', padWave: 'sawtooth', leadWave: 'square', bassWave: 'sawtooth', cutoff: 1100
  }),
  abyss: T({
    id: 'abyss', bpm: 95, root: 48, scale: [0, 2, 3, 5, 7, 8, 10], progression: [0, 5, 3, 4],
    kick: 'x.........x.....', snare: '........x.......', hat: '....x.......x...',
    bass: '0.......0...2...', arp: '0.......2.......', padWave: 'sine', leadWave: 'triangle', bassWave: 'sine', cutoff: 650
  }),
  crystal: T({
    id: 'crystal', bpm: 110, root: 57, scale: [0, 2, 4, 6, 7, 9, 11], progression: [0, 1, 4, 3],
    kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.xxx.xxx.xxx.xx',
    bass: '0.....0...2.....', arp: '0240342403424034', padWave: 'triangle', leadWave: 'sine', bassWave: 'triangle', cutoff: 2200
  }),
  city: T({
    id: 'city', bpm: 130, root: 47, scale: [0, 2, 3, 5, 7, 8, 11], progression: [0, 5, 3, 4],
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '.x.x.x.x.x.x.x.x',
    bass: '0.00.0.00.0.2.1.', arp: '0.2.4.3.0.2.4.3.', padWave: 'sawtooth', leadWave: 'square', bassWave: 'square', cutoff: 1600
  }),
  surge: T({
    id: 'surge', bpm: 150, root: 50, scale: [0, 2, 3, 5, 7, 8, 10], progression: [0, 0, 5, 6],
    kick: 'x.........x.....', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx',
    bass: '0.....0...0.2...', arp: '0.2.4.2.0.2.4.3.', padWave: 'sawtooth', leadWave: 'square', bassWave: 'sawtooth', cutoff: 1800
  }),
  secret: T({
    id: 'secret', bpm: 75, root: 51, scale: [0, 2, 4, 6, 8, 10], progression: [0, 2, 1, 3],
    kick: '................', snare: '................', hat: '......x.......x.',
    bass: '0...............', arp: '0.2.4.3.4.2.0...', padWave: 'sine', leadWave: 'sine', bassWave: 'sine', cutoff: 1800
  }),
  leviathan: T({
    id: 'leviathan', bpm: 160, root: 50, scale: [0, 2, 3, 5, 7, 8, 11], progression: [0, 5, 1, 4],
    kick: 'x..x..x.x..x..x.', snare: '....x.......x.x.', hat: 'x.x.x.x.x.x.x.x.',
    bass: '0000000020000001', arp: '0.1.2.4.3.4.2.1.', padWave: 'sawtooth', leadWave: 'sawtooth', bassWave: 'sawtooth', cutoff: 1400
  })
});

/** Biome index (0–6) → theme. */
export const BIOME_THEMES: readonly MusicThemeId[] = ['reef', 'kelp', 'rift', 'abyss', 'crystal', 'city', 'leviathan'];

export interface MusicSelectInput {
  readonly mode: string;
  readonly biomeIdx: number;
  readonly inSecret: boolean;
  readonly flowEvent: string;
  readonly boss: boolean;
}

/** Pure theme selection used by the engine (priority: boss > secret > surge > biome). */
export function selectMusicTheme(input: MusicSelectInput): MusicThemeId {
  if (input.mode !== 'playing' && input.mode !== 'paused') return 'menu';
  if (input.boss) return 'leviathan';
  if (input.inSecret) return 'secret';
  if (input.flowEvent === 'surge') return 'surge';
  const idx = Math.max(0, Math.min(BIOME_THEMES.length - 1, Math.floor(input.biomeIdx)));
  return BIOME_THEMES[idx];
}

export function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** Chord tones (MIDI) of a bar: triad built on the progression degree, + octave tones. */
export function chordTones(theme: MusicTheme, bar: number, transpose = 0): number[] {
  const deg = theme.progression[((bar % theme.progression.length) + theme.progression.length) % theme.progression.length];
  const sc = theme.scale;
  const n = sc.length;
  const tone = (d: number) => theme.root + transpose + sc[d % n] + 12 * Math.floor(d / n);
  return [tone(deg), tone(deg + 2), tone(deg + 4), tone(deg + 7 > n * 2 ? deg : deg + n), tone(deg + 2 + n)];
}

export function stepDuration(bpm: number): number {
  return 60 / bpm / 4;
}

export type MusicStinger = 'victory' | 'defeat' | 'secret' | 'biome';

export interface MusicEngineStats {
  readonly scheduledNotes: number;
  readonly theme: MusicThemeId | null;
  readonly step: number;
}

const LOOKAHEAD = 0.14;
const FLOOR = 0.0001;

function setTarget(p: AudioParamLike, v: number, t: number, tc: number): void {
  try {
    p.setTargetAtTime(v, t, tc);
  } catch {
    p.value = v;
  }
}

export class MusicEngine {
  private ctx: AudioContextLike | null = null;
  private out: GainNodeLike | null = null;
  private duckGain: GainNodeLike | null = null;
  private themeGain: GainNodeLike | null = null;
  private base: GainNodeLike | null = null;
  private rhythm: GainNodeLike | null = null;
  private danger: GainNodeLike | null = null;
  private chase: GainNodeLike | null = null;
  private echoSend: GainNodeLike | null = null;
  private lowpass: (AudioNodeLike & { frequency: AudioParamLike }) | null = null;

  private theme: MusicTheme | null = null;
  private pending: MusicTheme | null = null;
  private step = 0;
  private bar = 0;
  private nextTime = 0;
  private volume = 0.6;
  private muted = false;
  private intensity = 0.3;
  private dangerLevel = 0;
  private bossPhase = 0;
  private running = false;
  private notes = 0;

  /** Connects to a live AudioContext (shared with the SFX engine). Idempotent. */
  attach(ctx: AudioContextLike | null): boolean {
    if (!ctx || ctx.state === 'closed') return false;
    if (this.ctx === ctx && this.out) return true;
    this.detach();
    try {
      this.ctx = ctx;
      const out = ctx.createGain();
      out.gain.value = this.muted ? 0 : this.volume * 0.55;
      out.connect(ctx.destination);
      const duck = ctx.createGain();
      duck.gain.value = 1;
      duck.connect(out);
      const themeGain = ctx.createGain();
      themeGain.gain.value = FLOOR;
      themeGain.connect(duck);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1200;
      lp.connect(themeGain);
      const mk = (dest: AudioNodeLike, v: number) => {
        const g = ctx.createGain();
        g.gain.value = v;
        g.connect(dest);
        return g;
      };
      this.base = mk(lp, 0.8);
      this.rhythm = mk(themeGain, 0.5);
      this.danger = mk(themeGain, 0);
      this.chase = mk(themeGain, 0);
      // Simple echo for arps
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.28;
      const fb = ctx.createGain();
      fb.gain.value = 0.3;
      const send = ctx.createGain();
      send.gain.value = 0.35;
      send.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(themeGain);
      this.echoSend = send;
      this.out = out;
      this.duckGain = duck;
      this.themeGain = themeGain;
      this.lowpass = lp;
      this.nextTime = ctx.currentTime + 0.05;
      return true;
    } catch {
      this.detach();
      return false;
    }
  }

  detach(): void {
    for (const n of [this.out, this.duckGain, this.themeGain, this.base, this.rhythm, this.danger, this.chase, this.echoSend, this.lowpass]) {
      try {
        n?.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.out = this.duckGain = this.themeGain = this.base = this.rhythm = this.danger = this.chase = this.echoSend = null;
    this.lowpass = null;
    this.ctx = null;
    this.running = false;
  }

  isAttached(): boolean {
    return this.ctx !== null;
  }

  getTheme(): MusicThemeId | null {
    return (this.pending ?? this.theme)?.id ?? null;
  }

  getStats(): MusicEngineStats {
    return { scheduledNotes: this.notes, theme: this.theme?.id ?? null, step: this.step };
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.6));
    this.applyOut();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyOut();
  }

  private applyOut(): void {
    if (this.out && this.ctx) setTarget(this.out.gain, this.muted ? 0 : this.volume * 0.55, this.ctx.currentTime, 0.08);
  }

  /** Requests a theme; applied at the next bar with a cross-fade. */
  setTheme(id: MusicThemeId): void {
    const t = MUSIC_THEMES[id];
    if (this.theme?.id === id && !this.pending) return;
    if (this.pending?.id === id) return;
    if (!this.theme) {
      this.theme = t;
      this.running = true;
      if (this.themeGain && this.ctx) setTarget(this.themeGain.gain, 1, this.ctx.currentTime, 0.6);
      this.applyCutoff();
      return;
    }
    this.pending = t;
    // Fade out the current theme towards the bar line
    if (this.themeGain && this.ctx) setTarget(this.themeGain.gain, 0.25, this.ctx.currentTime, 0.35);
  }

  /** 0–1: drum layer & tempo feel (from depth pace). */
  setIntensity(v: number): void {
    this.intensity = Math.max(0, Math.min(1, v));
    if (this.rhythm && this.ctx) setTarget(this.rhythm.gain, 0.15 + this.intensity * 0.55, this.ctx.currentTime, 0.5);
  }

  /** 0–1: imminent attack danger. Drives the danger and chase layers. */
  setDanger(v: number): void {
    this.dangerLevel = Math.max(0, Math.min(1, v));
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.danger) setTarget(this.danger.gain, this.dangerLevel * 0.55, t, 0.25);
    const chase = this.bossPhase >= 2 ? 0.6 : Math.max(0, (this.dangerLevel - 0.55) * 1.4);
    if (this.chase) setTarget(this.chase.gain, chase, t, 0.3);
  }

  /** Boss phase (0 none, 1–3) — adds layers and transposes the final phase. */
  setBossPhase(phase: number): void {
    this.bossPhase = Math.max(0, Math.min(3, Math.floor(phase)));
    this.setDanger(this.dangerLevel);
  }

  /** Ducks the music (e.g. during a sonar pulse) so the echo stays readable. */
  duck(amount = 0.45, seconds = 0.6): void {
    if (!this.duckGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      this.duckGain.gain.setTargetAtTime(Math.max(0.05, 1 - amount), t, 0.03);
      this.duckGain.gain.setTargetAtTime(1, t + seconds, 0.25);
    } catch {
      /* ignore */
    }
  }

  stop(): void {
    this.running = false;
    if (this.themeGain && this.ctx) setTarget(this.themeGain.gain, FLOOR, this.ctx.currentTime, 0.4);
    this.theme = null;
    this.pending = null;
  }

  /** Scheduler tick — call every frame. */
  update(): void {
    const ctx = this.ctx;
    if (!ctx || !this.running || !this.theme || ctx.state !== 'running') return;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.02; // resumed after a pause
    let guard = 0;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD && guard++ < 64) {
      if (this.step === 0 && this.pending) {
        this.theme = this.pending;
        this.pending = null;
        this.bar = 0;
        if (this.themeGain) setTarget(this.themeGain.gain, 1, this.nextTime, 0.4);
        this.applyCutoff();
      }
      this.scheduleStep(this.theme, this.step, this.bar, this.nextTime);
      this.nextTime += stepDuration(this.theme.bpm * (this.bossPhase >= 3 ? 1.06 : 1));
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
    }
  }

  private applyCutoff(): void {
    if (this.lowpass && this.ctx && this.theme) setTarget(this.lowpass.frequency, this.theme.cutoff, this.ctx.currentTime, 0.8);
  }

  private scheduleStep(th: MusicTheme, step: number, bar: number, t: number): void {
    const transpose = this.bossPhase >= 3 ? 1 : 0;
    const chord = chordTones(th, bar, transpose);
    const sd = stepDuration(th.bpm);
    if (step === 0 && this.base) {
      // Pad: three chord tones held for the bar
      for (let i = 0; i < 3; i++) this.voice(th.padWave, midiToFreq(chord[i]), t, sd * 16, 0.05, sd * 4, this.base);
    }
    const b = th.bass[step];
    if (b && b !== '.' && this.base) {
      this.voice(th.bassWave, midiToFreq(chord[Number(b) % 3] - 12), t, sd * 1.8, 0.11, 0.01, this.base);
    }
    const a = th.arp[step];
    if (a && a !== '.' && this.base) {
      const idx = Number(a);
      const midi = chord[Math.min(4, idx)] + 12;
      this.voice(th.leadWave, midiToFreq(midi), t, sd * 1.4, 0.035, 0.005, this.base, true);
    }
    if (this.rhythm) {
      if (th.kick[step] === 'x') this.kick(t, this.rhythm);
      if (th.snare[step] === 'x') this.snare(t, this.rhythm);
      if (th.hat[step] === 'x') this.hat(t, this.rhythm, 0.02);
    }
    if (this.danger && this.dangerLevel > 0.05 && step % 4 === 0) {
      this.voice('sine', midiToFreq(th.root - 24), t, sd * 3, 0.16, 0.01, this.danger);
      if (step % 8 === 4) this.voice('triangle', midiToFreq(th.root + 6 + 12), t, sd * 2, 0.03, 0.01, this.danger);
    }
    if (this.chase && (this.dangerLevel > 0.55 || this.bossPhase >= 2)) {
      this.hat(t, this.chase, 0.015);
      if (step % 2 === 0) this.voice('square', midiToFreq(chord[step % 3] + 24), t, sd * 0.8, 0.015, 0.003, this.chase);
    }
  }

  private voice(
    wave: OscillatorType,
    freq: number,
    t: number,
    dur: number,
    peak: number,
    attack: number,
    dest: AudioNodeLike,
    echo = false
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const osc: OscillatorNodeLike = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(FLOOR, t);
      g.gain.linearRampToValueAtTime(peak, t + Math.max(0.003, attack));
      g.gain.exponentialRampToValueAtTime(FLOOR, t + dur);
      osc.connect(g);
      g.connect(dest);
      if (echo && this.echoSend) g.connect(this.echoSend);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          /* ignore */
        }
      };
      osc.start(t);
      osc.stop(t + dur + 0.05);
      this.notes++;
    } catch {
      /* never throw from audio */
    }
  }

  private sweep(wave: OscillatorType, f0: number, f1: number, t: number, dur: number, peak: number, dest: AudioNodeLike): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(peak, t);
      g.gain.exponentialRampToValueAtTime(FLOOR, t + dur);
      osc.connect(g);
      g.connect(dest);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          /* ignore */
        }
      };
      osc.start(t);
      osc.stop(t + dur + 0.02);
      this.notes++;
    } catch {
      /* ignore */
    }
  }

  private kick(t: number, dest: AudioNodeLike): void {
    this.sweep('sine', 140, 42, t, 0.2, 0.32, dest);
  }

  private snare(t: number, dest: AudioNodeLike): void {
    this.sweep('triangle', 240, 140, t, 0.1, 0.12, dest);
    this.sweep('square', 3200, 1800, t, 0.06, 0.025, dest);
  }

  private hat(t: number, dest: AudioNodeLike, peak: number): void {
    this.sweep('square', 9000, 7000, t, 0.03, peak, dest);
  }

  /** One-shot musical stinger (victory, defeat, secret discovery, new biome). */
  playStinger(kind: MusicStinger): void {
    const ctx = this.ctx;
    if (!ctx || !this.duckGain) return;
    const t = ctx.currentTime + 0.02;
    const dest = this.duckGain;
    const seq: Array<[number, number]> =
      kind === 'victory'
        ? [[62, 0], [66, 0.12], [69, 0.24], [74, 0.36], [78, 0.6]]
        : kind === 'defeat'
        ? [[62, 0], [60, 0.22], [57, 0.44], [50, 0.7]]
        : kind === 'secret'
        ? [[70, 0], [74, 0.1], [78, 0.2], [82, 0.3]]
        : [[69, 0], [76, 0.18]];
    const wave: OscillatorType = kind === 'defeat' ? 'sine' : 'triangle';
    for (const [m, dt] of seq) this.voice(wave, midiToFreq(m), t + dt, kind === 'defeat' ? 0.9 : 0.6, 0.07, 0.01, dest, true);
  }

  dispose(): void {
    this.stop();
    this.detach();
  }
}
