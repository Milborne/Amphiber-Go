import { BIOMES } from '../game/core/biomes';

export const AUDIO_STORAGE_KEY = 'abyssal_echo_muted';
export const DEFAULT_MASTER_VOLUME = 0.72;

const REVERB_DELAYS = [0.17, 0.31, 0.49] as const;
const PLANKTON_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;
const UPGRADE_NOTES = [440, 554.37, 659.25, 880] as const;

const CHARGE_RATIO_EPSILON = 0.002;
const MIN_GAIN_FLOOR = 0.0001;

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): AudioParamLike | void;
  linearRampToValueAtTime(value: number, endTime: number): AudioParamLike | void;
  exponentialRampToValueAtTime(value: number, endTime: number): AudioParamLike | void;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): AudioParamLike | void;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike | AudioParamLike): AudioNodeLike | void;
  disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  readonly frequency: AudioParamLike;
  readonly Q: AudioParamLike;
}

export interface DelayNodeLike extends AudioNodeLike {
  readonly delayTime: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  readonly frequency: AudioParamLike;
  onended: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface StereoPannerNodeLike extends AudioNodeLike {
  readonly pan: AudioParamLike;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: AudioContextState;
  readonly destination: AudioNodeLike;
  createGain(): GainNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createDelay(maxDelayTime?: number): DelayNodeLike;
  createOscillator(): OscillatorNodeLike;
  createStereoPanner?(): StereoPannerNodeLike;
  resume(): Promise<void> | void;
  suspend?(): Promise<void> | void;
  close?(): Promise<void> | void;
}

export interface AudioStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SoundEngineOptions {
  /** Optional AudioContext factory for testing or custom host environments. */
  createAudioContext?: () => AudioContextLike | null;
  /** Optional initial mute preference injected from an authoritative profile store. */
  initialMuted?: boolean;
  /** Optional callback invoked whenever mute preference changes. */
  onMuteChange?: (muted: boolean) => void;
  /** Optional legacy storage adapter used only when onMuteChange/initialMuted are not provided. */
  storage?: AudioStorageLike | null;
  /** Optional RNG source for subtle pitch jitter on sonar pings and plankton chimes. */
  random?: () => number;
  /** Initial master volume in [0, 1]. Defaults to 0.72. */
  volume?: number;
}

export type SoundEngineState = AudioContextState | 'uninitialized' | 'unavailable';

interface ReverbTapNodes {
  readonly delay: DelayNodeLike;
  readonly feedback: GainNodeLike;
  readonly lowpass: BiquadFilterNodeLike;
}

interface WindowWithWebkitAudio {
  AudioContext?: new () => AudioContextLike;
  webkitAudioContext?: new () => AudioContextLike;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MASTER_VOLUME;
  return Math.max(0, Math.min(1, value));
}

function normalizeBiomeIndex(biomeIdx: number): number {
  const count = BIOMES.length;
  const idx = Math.floor(biomeIdx);
  return ((idx % count) + count) % count;
}

function resolveDefaultStorage(): AudioStorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Storage access may be blocked in restricted browser contexts.
  }
  return null;
}

function createDefaultAudioContext(): AudioContextLike | null {
  if (typeof globalThis === 'undefined') return null;
  const host = globalThis as unknown as WindowWithWebkitAudio;
  const AudioCtxCtor = host.AudioContext || host.webkitAudioContext;
  if (typeof AudioCtxCtor !== 'function') return null;
  return new AudioCtxCtor();
}

function safeDisconnect(node: AudioNodeLike | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Node may already be disconnected.
  }
}

function safeStopOscillator(osc: OscillatorNodeLike | null | undefined): void {
  if (!osc) return;
  try {
    osc.stop();
  } catch {
    // Oscillator may already be stopped.
  }
  safeDisconnect(osc);
}

function swallowPromise(result: Promise<void> | void | undefined): void {
  if (result && typeof (result as Promise<void>).catch === 'function') {
    (result as Promise<void>).catch(() => {});
  }
}

/**
 * Standalone procedural Web Audio synthesizer for AMPHIBER-GO.
 *
 * Preserves the original AbyssalAudio sound design (underwater multi-tap reverb,
 * biome-reactive LFO drone, sonar pings, charge hum, plankton pentatonic chimes,
 * coral screech, damage impacts, and upgrade arpeggio) while keeping the audio
 * graph independent of React and Canvas rendering.
 */
export class SoundEngine {
  private readonly createAudioContext: () => AudioContextLike | null;
  private readonly storage: AudioStorageLike | null;
  private readonly onMuteChange?: (muted: boolean) => void;
  private readonly random: () => number;

  private ctx: AudioContextLike | null = null;
  private master: GainNodeLike | null = null;
  private reverbInput: GainNodeLike | null = null;
  private reverbFilter: BiquadFilterNodeLike | null = null;
  private reverbTaps: ReverbTapNodes[] = [];
  private coralFilter: BiquadFilterNodeLike | null = null;

  private droneOsc1: OscillatorNodeLike | null = null;
  private droneOsc2: OscillatorNodeLike | null = null;
  private droneOsc2Gain: GainNodeLike | null = null;
  private droneFilter: BiquadFilterNodeLike | null = null;
  private droneGain: GainNodeLike | null = null;
  private droneLfo: OscillatorNodeLike | null = null;
  private droneLfoGain: GainNodeLike | null = null;

  private chargeOsc: OscillatorNodeLike | null = null;
  private chargeGain: GainNodeLike | null = null;
  private chargeHumActive = false;
  private lastChargeRatio = -1;

  private _muted = false;
  private _volume: number;
  private _unlocked = false;
  private _unavailable = false;
  private _hidden = false;
  private resuming = false;
  private suspendedByVisibility = false;
  private ambientActive = false;
  private currentBiomeIdx = 0;

  constructor(options: SoundEngineOptions = {}) {
    this.createAudioContext = options.createAudioContext ?? createDefaultAudioContext;
    this.onMuteChange = options.onMuteChange;
    this.storage =
      options.storage === undefined
        ? (options.onMuteChange || options.initialMuted !== undefined ? null : resolveDefaultStorage())
        : options.storage;
    this.random = options.random ?? Math.random;
    this._volume = clampVolume(options.volume ?? DEFAULT_MASTER_VOLUME);

    if (options.initialMuted !== undefined) {
      this._muted = !!options.initialMuted;
    } else if (this.storage) {
      try {
        this._muted = this.storage.getItem(AUDIO_STORAGE_KEY) === '1';
      } catch {
        this._muted = false;
      }
    }
  }

  get muted(): boolean {
    return this._muted;
  }

  get unlocked(): boolean {
    return this._unlocked;
  }

  get volume(): number {
    return this._volume;
  }

  isMuted(): boolean {
    return this._muted;
  }

  isUnlocked(): boolean {
    return this._unlocked;
  }

  getVolume(): number {
    return this._volume;
  }

  getState(): SoundEngineState {
    if (this.ctx) return this.ctx.state;
    if (this._unavailable) return 'unavailable';
    return 'uninitialized';
  }

  /**
   * Initializes the persistent Web Audio graph on a valid user gesture,
   * or resumes an already-created suspended AudioContext.
   */
  init(): boolean {
    if (this._unlocked && this.ctx) {
      if (this.ctx.state === 'closed') {
        this.resetGraphReferences();
      } else {
        if (this.ctx.state === 'suspended' && !this._hidden) {
          this.resume();
        }
        return true;
      }
    }

    let ctx: AudioContextLike | null = null;
    try {
      ctx = this.createAudioContext();
    } catch {
      this._unavailable = true;
      return false;
    }

    if (!ctx) {
      this._unavailable = true;
      return false;
    }

    try {
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this._muted ? 0 : this._volume;
      master.connect(ctx.destination);
      this.master = master;

      // Synthesized multi-tap cavernous underwater reverb
      const reverbInput = ctx.createGain();
      reverbInput.gain.value = 0.52;
      const reverbFilter = ctx.createBiquadFilter();
      reverbFilter.type = 'lowpass';
      reverbFilter.frequency.value = 1150;

      const taps: ReverbTapNodes[] = [];
      for (let i = 0; i < REVERB_DELAYS.length; i++) {
        const delay = ctx.createDelay(1.0);
        delay.delayTime.value = REVERB_DELAYS[i];
        const feedback = ctx.createGain();
        feedback.gain.value = 0.36 - i * 0.05;
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 900 - i * 160;

        reverbInput.connect(delay);
        delay.connect(lowpass);
        lowpass.connect(feedback);
        feedback.connect(delay);
        lowpass.connect(reverbFilter);

        taps.push({ delay, feedback, lowpass });
      }
      reverbFilter.connect(master);
      this.reverbInput = reverbInput;
      this.reverbFilter = reverbFilter;
      this.reverbTaps = taps;

      // Shared bandpass resonator for coral screech effects (avoids per-screech filter creation)
      const coralFilter = ctx.createBiquadFilter();
      coralFilter.type = 'bandpass';
      coralFilter.frequency.value = 980;
      coralFilter.Q.value = 3.2;
      coralFilter.connect(master);
      coralFilter.connect(reverbInput);
      this.coralFilter = coralFilter;

      // Continuous underwater ambient drone with biome-reactive filter and slow breathing LFO
      const biome = BIOMES[this.currentBiomeIdx];
      const droneGain = ctx.createGain();
      droneGain.gain.value = MIN_GAIN_FLOOR;

      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = biome.droneFilter;
      droneFilter.Q.value = 2.4;

      const droneOsc1 = ctx.createOscillator();
      droneOsc1.type = 'sine';
      droneOsc1.frequency.value = biome.droneFreq;

      const droneOsc2 = ctx.createOscillator();
      droneOsc2.type = 'triangle';
      droneOsc2.frequency.value = biome.droneFreq * 1.498; // resonant fifth

      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.28;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 48;
      lfo.connect(lfoGain);
      lfoGain.connect(droneFilter.frequency);

      droneOsc1.connect(droneFilter);
      droneOsc2.connect(osc2Gain);
      osc2Gain.connect(droneFilter);
      droneFilter.connect(droneGain);
      droneGain.connect(master);

      droneOsc1.start();
      droneOsc2.start();
      lfo.start();

      this.droneOsc1 = droneOsc1;
      this.droneOsc2 = droneOsc2;
      this.droneOsc2Gain = osc2Gain;
      this.droneFilter = droneFilter;
      this.droneGain = droneGain;
      this.droneLfo = lfo;
      this.droneLfoGain = lfoGain;

      // Persistent charge hum oscillator reused across all charged sonar holds
      const chargeOsc = ctx.createOscillator();
      const chargeGain = ctx.createGain();
      chargeOsc.type = 'sine';
      chargeOsc.frequency.value = 140;
      chargeGain.gain.value = MIN_GAIN_FLOOR;
      chargeOsc.connect(chargeGain);
      chargeGain.connect(master);
      chargeOsc.start();

      this.chargeOsc = chargeOsc;
      this.chargeGain = chargeGain;
      this.chargeHumActive = false;
      this.lastChargeRatio = -1;

      this._unlocked = true;
      this._unavailable = false;

      if (ctx.state === 'suspended' && !this._hidden) {
        this.resume();
      }

      if (this.ambientActive && ctx.state === 'running') {
        droneGain.gain.setTargetAtTime(0.13, ctx.currentTime, 0.45);
      }

      return true;
    } catch {
      this.dispose();
      this._unavailable = true;
      return false;
    }
  }

  /** Resumes a suspended AudioContext safely. */
  resume(): void {
    if (!this.ctx || this.ctx.state !== 'suspended') return;
    try {
      this.resuming = true;
      const result = this.ctx.resume();
      if (result && typeof (result as Promise<void>).then === 'function') {
        (result as Promise<void>).then(
          () => {
            this.resuming = false;
            if (this.ambientActive && !this._hidden && this.droneGain && this.ctx && this.ctx.state === 'running') {
              try {
                this.droneGain.gain.setTargetAtTime(0.13, this.ctx.currentTime, 0.45);
              } catch {
                // Ignore AudioParam errors.
              }
            }
          },
          () => {
            this.resuming = false;
          }
        );
      } else {
        this.resuming = false;
      }
    } catch {
      this.resuming = false;
    }
  }

  /** Suspends a running AudioContext safely. */
  suspend(): void {
    if (!this.ctx || this.ctx.state !== 'running' || typeof this.ctx.suspend !== 'function') return;
    try {
      swallowPromise(this.ctx.suspend());
    } catch {
      // Ignore host suspend rejections.
    }
  }

  /**
   * Handles page visibility changes cleanly: silences charge hum and suspends audio
   * when hidden, and resumes audio when the tab returns to the foreground.
   */
  handleVisibilityChange(hidden: boolean): void {
    this._hidden = !!hidden;
    if (!this._unlocked || !this.ctx || this.ctx.state === 'closed') return;

    if (this._hidden) {
      this.silenceChargeHum();
      if (this.ctx.state === 'running') {
        this.suspendedByVisibility = true;
        this.suspend();
      }
    } else if (this.suspendedByVisibility) {
      this.suspendedByVisibility = false;
      this.resume();
      if (this.droneGain) {
        const now = this.ctx.currentTime;
        this.droneGain.gain.setTargetAtTime(
          this.ambientActive ? 0.13 : MIN_GAIN_FLOOR,
          now,
          this.ambientActive ? 0.45 : 0.15
        );
      }
    }
  }

  setMuted(muted: boolean): void {
    this._muted = !!muted;
    if (this.onMuteChange) {
      try {
        this.onMuteChange(this._muted);
      } catch {
        // Ignore persistence callback errors so audio state stays responsive.
      }
    } else if (this.storage) {
      try {
        this.storage.setItem(AUDIO_STORAGE_KEY, this._muted ? '1' : '0');
      } catch {
        // Ignore storage write errors.
      }
    }
    if (this._muted) {
      this.silenceChargeHum();
    }
    this.applyMasterGain();
  }

  toggleMuted(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  setVolume(volume: number): void {
    this._volume = clampVolume(volume);
    this.applyMasterGain();
  }

  setAmbientActive(active: boolean, biomeIdx?: number): void {
    const nextActive = !!active;
    const prevActive = this.ambientActive;
    this.ambientActive = nextActive;

    const hasBiomeUpdate = typeof biomeIdx === 'number' && Number.isFinite(biomeIdx);
    const nextBiomeIdx = hasBiomeUpdate ? normalizeBiomeIndex(biomeIdx) : this.currentBiomeIdx;
    const biomeChanged = hasBiomeUpdate && nextBiomeIdx !== this.currentBiomeIdx;

    if (biomeChanged) {
      this.currentBiomeIdx = nextBiomeIdx;
    }

    if (!this._unlocked || !this.ctx || !this.droneGain || this.ctx.state === 'closed') {
      return;
    }

    try {
      const now = this.ctx.currentTime;
      if (prevActive !== nextActive || this.ctx.state === 'running') {
        this.droneGain.gain.setTargetAtTime(
          nextActive ? 0.13 : MIN_GAIN_FLOOR,
          now,
          nextActive ? 0.45 : 0.15
        );
      }

      if (biomeChanged && this.droneOsc1 && this.droneOsc2 && this.droneFilter) {
        const biome = BIOMES[nextBiomeIdx];
        this.droneOsc1.frequency.setTargetAtTime(biome.droneFreq, now, 0.9);
        this.droneOsc2.frequency.setTargetAtTime(biome.droneFreq * 1.498, now, 0.9);
        this.droneFilter.frequency.setTargetAtTime(biome.droneFilter, now, 0.9);
      }
    } catch {
      // Ignore AudioParam scheduling failures on interrupted contexts.
    }
  }

  playSonarPing(chargeRatio: number): void {
    if (!this.canPlayEffects()) return;
    const ctx = this.ctx!;
    const master = this.master!;
    const reverbInput = this.reverbInput!;

    try {
      const now = ctx.currentTime;
      const isCharged = chargeRatio > 0.12;
      const baseFreq = isCharged ? 235 - chargeRatio * 65 : 320 + (this.random() - 0.5) * 20;

      // Deep resonant sine core + harmonic triangle shimmer
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      const harmGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.64, now + (isCharged ? 0.85 : 0.42));

      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(baseFreq * 2.01, now);
      harmonic.frequency.exponentialRampToValueAtTime(baseFreq * 1.32, now + 0.35);

      const peak = isCharged ? 0.34 : 0.24;
      gain.gain.setValueAtTime(MIN_GAIN_FLOOR, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, now + (isCharged ? 1.25 : 0.72));

      harmGain.gain.setValueAtTime(MIN_GAIN_FLOOR, now);
      harmGain.gain.linearRampToValueAtTime(peak * 0.28, now + 0.01);
      harmGain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, now + 0.28);

      osc.connect(gain);
      harmonic.connect(harmGain);
      harmGain.connect(gain);
      gain.connect(master);
      gain.connect(reverbInput);

      harmonic.onended = () => {
        safeDisconnect(harmonic);
        safeDisconnect(harmGain);
      };
      osc.onended = () => {
        safeDisconnect(osc);
        safeDisconnect(gain);
      };

      osc.start(now);
      harmonic.start(now);
      osc.stop(now + 1.35);
      harmonic.stop(now + 0.4);
    } catch {
      // Never throw uncaught audio errors during gameplay.
    }
  }

  updateChargeHum(active: boolean, ratio: number): void {
    if (!this._unlocked || !this.ctx || !this.chargeOsc || !this.chargeGain || this.ctx.state === 'closed') {
      return;
    }

    const shouldBeActive = active && !this._muted && !this._hidden && this.ctx.state === 'running';
    if (shouldBeActive) {
      if (this.chargeHumActive && Math.abs(ratio - this.lastChargeRatio) <= CHARGE_RATIO_EPSILON) {
        return;
      }
      try {
        const now = this.ctx.currentTime;
        this.chargeOsc.frequency.setTargetAtTime(140 + ratio * 155, now, 0.04);
        this.chargeGain.gain.setTargetAtTime(0.045 + ratio * 0.06, now, 0.05);
        this.chargeHumActive = true;
        this.lastChargeRatio = ratio;
      } catch {
        // Ignore AudioParam scheduling failures.
      }
    } else if (this.chargeHumActive) {
      this.silenceChargeHum();
    }
  }

  playPlankton(stealthStreak: number): void {
    if (!this.canPlayEffects()) return;
    const ctx = this.ctx!;
    const master = this.master!;
    const reverbInput = this.reverbInput!;

    try {
      const now = ctx.currentTime;
      // Pentatonic ascending chimes for stealth streaks
      const scaleIdx = Math.min(PLANKTON_SCALE.length - 1, Math.max(0, stealthStreak - 1));
      const freq = PLANKTON_SCALE[scaleIdx] * (0.98 + this.random() * 0.04);

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.14);

      gain.gain.setValueAtTime(MIN_GAIN_FLOOR, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, now + 0.28);

      osc.connect(gain);
      gain.connect(master);
      gain.connect(reverbInput);

      osc.onended = () => {
        safeDisconnect(osc);
        safeDisconnect(gain);
      };

      osc.start(now);
      osc.stop(now + 0.32);
    } catch {
      // Never throw uncaught audio errors during gameplay.
    }
  }

  playDamage(isFatal: boolean): void {
    if (!this.canPlayEffects()) return;
    const ctx = this.ctx!;
    const master = this.master!;

    try {
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(isFatal ? 120 : 155, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + (isFatal ? 0.55 : 0.28));

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420, now);
      lp.frequency.exponentialRampToValueAtTime(90, now + 0.3);

      gain.gain.setValueAtTime(MIN_GAIN_FLOOR, now);
      gain.gain.linearRampToValueAtTime(isFatal ? 0.36 : 0.28, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, now + (isFatal ? 0.62 : 0.34));

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(master);

      osc.onended = () => {
        safeDisconnect(osc);
        safeDisconnect(lp);
        safeDisconnect(gain);
      };

      osc.start(now);
      osc.stop(now + 0.66);
    } catch {
      // Never throw uncaught audio errors during gameplay.
    }
  }

  playCoralScreech(): void {
    if (!this.canPlayEffects()) return;
    const ctx = this.ctx!;
    const coralFilter = this.coralFilter!;

    try {
      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(640, now);
      osc1.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
      osc1.frequency.exponentialRampToValueAtTime(490, now + 0.52);

      osc2.frequency.setValueAtTime(910, now);
      osc2.frequency.exponentialRampToValueAtTime(1520, now + 0.18);
      osc2.frequency.exponentialRampToValueAtTime(620, now + 0.52);

      gain.gain.setValueAtTime(MIN_GAIN_FLOOR, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, now + 0.56);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(coralFilter);

      osc1.onended = () => {
        safeDisconnect(osc1);
      };
      osc2.onended = () => {
        safeDisconnect(osc2);
        safeDisconnect(gain);
      };

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.6);
      osc2.stop(now + 0.6);
    } catch {
      // Never throw uncaught audio errors during gameplay.
    }
  }

  playEmptyClick(): void {
    if (!this.canPlayEffects()) return;
    const ctx = this.ctx!;
    const master = this.master!;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.08);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, now + 0.09);

      osc.connect(gain);
      gain.connect(master);

      osc.onended = () => {
        safeDisconnect(osc);
        safeDisconnect(gain);
      };

      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      // Never throw uncaught audio errors during gameplay.
    }
  }

  playUpgrade(): void {
    if (!this.canPlayEffects()) return;
    const ctx = this.ctx!;
    const master = this.master!;
    const reverbInput = this.reverbInput!;

    try {
      const now = ctx.currentTime;
      for (let idx = 0; idx < UPGRADE_NOTES.length; idx++) {
        const freq = UPGRADE_NOTES[idx];
        const t = now + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === UPGRADE_NOTES.length - 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(MIN_GAIN_FLOOR, t);
        gain.gain.linearRampToValueAtTime(0.14, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, t + 0.34);

        osc.connect(gain);
        gain.connect(master);
        gain.connect(reverbInput);

        osc.onended = () => {
          safeDisconnect(osc);
          safeDisconnect(gain);
        };

        osc.start(t);
        osc.stop(t + 0.38);
      }
    } catch {
      // Never throw uncaught audio errors during gameplay.
    }
  }

  /** Sound-effects volume (0..1) from settings; music has its own bus in MusicEngine. */
  setSfxVolume(volume: number): void {
    this.setVolume(volume);
  }

  /** Exposes the live AudioContext (after unlock) so the adaptive MusicEngine can share it. */
  getContext(): AudioContextLike | null {
    return this._unlocked && this.ctx && this.ctx.state !== 'closed' ? this.ctx : null;
  }

  /**
   * Generic synthesized tone with optional stereo panning and reverb send.
   * Used by the expanded SFX set (warnings, bonuses, secrets, flow shifts, bosses).
   */
  private tone(
    freq: number,
    endFreq: number,
    type: OscillatorType,
    duration: number,
    peak: number,
    pan = 0,
    delay = 0,
    reverb = false
  ): void {
    if (!this.canPlayEffects()) return;
    const ctx = this.ctx!;
    const master = this.master!;
    try {
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
      gain.gain.setValueAtTime(MIN_GAIN_FLOOR, t);
      gain.gain.linearRampToValueAtTime(peak, t + Math.min(0.02, duration * 0.2));
      gain.gain.exponentialRampToValueAtTime(MIN_GAIN_FLOOR, t + duration);
      osc.connect(gain);
      let panner: StereoPannerNodeLike | null = null;
      if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
        panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t);
        gain.connect(panner);
        panner.connect(master);
      } else {
        gain.connect(master);
      }
      if (reverb && this.reverbInput) gain.connect(this.reverbInput);
      osc.onended = () => {
        safeDisconnect(osc);
        safeDisconnect(gain);
        if (panner) safeDisconnect(panner);
      };
      osc.start(t);
      osc.stop(t + duration + 0.02);
    } catch {
      // Never throw uncaught audio errors during gameplay.
    }
  }

  /** Directional two-note warning before a creature attacks (pan −1..1 = left..right). */
  playWarning(pan: number, intensity = 1): void {
    const g = 0.05 + 0.07 * Math.max(0, Math.min(1, intensity));
    this.tone(880, 740, 'triangle', 0.12, g, pan);
    this.tone(660, 520, 'triangle', 0.16, g * 0.9, pan, 0.09);
  }

  playBonus(): void {
    this.tone(523, 784, 'sine', 0.18, 0.12, 0, 0, true);
    this.tone(784, 1046, 'triangle', 0.22, 0.1, 0, 0.08, true);
  }

  playSecret(): void {
    [392, 494, 587, 740, 988].forEach((f, i) => this.tone(f, f * 1.01, 'sine', 0.5, 0.08, (i - 2) * 0.3, i * 0.09, true));
  }

  playFlowWarning(): void {
    this.tone(70, 45, 'sawtooth', 0.9, 0.08);
    this.tone(140, 90, 'sine', 0.8, 0.06, 0, 0.1);
  }

  playFlowWhoosh(): void {
    this.tone(200, 900, 'sawtooth', 0.5, 0.05, -0.6);
    this.tone(900, 160, 'sawtooth', 0.6, 0.05, 0.6, 0.25);
  }

  playBossRoar(): void {
    this.tone(90, 38, 'sawtooth', 1.4, 0.14);
    this.tone(60, 30, 'square', 1.2, 0.06, 0, 0.1);
  }

  playBossHit(): void {
    this.tone(300, 120, 'square', 0.18, 0.1);
    this.tone(1200, 600, 'triangle', 0.12, 0.06, 0, 0.02);
  }

  playChoice(): void {
    this.tone(660, 990, 'sine', 0.2, 0.1, 0, 0, true);
  }

  playProjectile(pan: number): void {
    this.tone(1400, 300, 'square', 0.12, 0.04, pan);
  }

  /** Stops all persistent oscillators, disconnects audio nodes, and closes the AudioContext. */
  dispose(): void {
    safeStopOscillator(this.droneOsc1);
    safeStopOscillator(this.droneOsc2);
    safeStopOscillator(this.droneLfo);
    safeStopOscillator(this.chargeOsc);

    safeDisconnect(this.droneOsc2Gain);
    safeDisconnect(this.droneLfoGain);
    safeDisconnect(this.droneFilter);
    safeDisconnect(this.droneGain);
    safeDisconnect(this.chargeGain);
    safeDisconnect(this.coralFilter);

    for (let i = 0; i < this.reverbTaps.length; i++) {
      safeDisconnect(this.reverbTaps[i].delay);
      safeDisconnect(this.reverbTaps[i].feedback);
      safeDisconnect(this.reverbTaps[i].lowpass);
    }
    safeDisconnect(this.reverbFilter);
    safeDisconnect(this.reverbInput);
    safeDisconnect(this.master);

    const ctx = this.ctx;
    this.resetGraphReferences();

    if (ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
      try {
        swallowPromise(ctx.close());
      } catch {
        // Ignore close errors.
      }
    }
  }

  private canPlayEffects(): boolean {
    if (!this._unlocked || this._muted || this._hidden || !this.ctx || !this.master || !this.reverbInput) {
      return false;
    }
    if (this.ctx.state === 'closed') {
      return false;
    }
    if (this.ctx.state === 'suspended' && !this.resuming) {
      return false;
    }
    return true;
  }

  private applyMasterGain(): void {
    if (!this.master || !this.ctx || this.ctx.state === 'closed') return;
    try {
      this.master.gain.setTargetAtTime(
        this._muted ? 0 : this._volume,
        this.ctx.currentTime,
        0.04
      );
    } catch {
      // Ignore AudioParam errors on unavailable/closed contexts.
    }
  }

  private silenceChargeHum(): void {
    this.chargeHumActive = false;
    this.lastChargeRatio = -1;
    if (!this.chargeGain || !this.ctx || this.ctx.state === 'closed') return;
    try {
      this.chargeGain.gain.setTargetAtTime(MIN_GAIN_FLOOR, this.ctx.currentTime, 0.03);
    } catch {
      // Ignore AudioParam errors.
    }
  }

  private resetGraphReferences(): void {
    this.ctx = null;
    this.master = null;
    this.reverbInput = null;
    this.reverbFilter = null;
    this.reverbTaps = [];
    this.coralFilter = null;
    this.droneOsc1 = null;
    this.droneOsc2 = null;
    this.droneOsc2Gain = null;
    this.droneFilter = null;
    this.droneGain = null;
    this.droneLfo = null;
    this.droneLfoGain = null;
    this.chargeOsc = null;
    this.chargeGain = null;
    this.chargeHumActive = false;
    this.lastChargeRatio = -1;
    this.resuming = false;
    this.suspendedByVisibility = false;
    this._unlocked = false;
  }
}

export { SoundEngine as AbyssalAudio };

export interface VisibilityDocumentLike {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Attaches page visibility lifecycle handling to a SoundEngine instance.
 * Returns a detach function to remove the listener cleanly.
 */
export function attachAudioLifecycleListeners(
  engine: SoundEngine,
  doc: VisibilityDocumentLike = document
): () => void {
  const onVisibilityChange = (): void => {
    engine.handleVisibilityChange(doc.hidden);
  };
  doc.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
