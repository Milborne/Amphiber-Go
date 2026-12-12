/** Minimal Web Audio fake recording scheduled oscillators (for music / SFX tests). */
import type { AudioContextLike } from '../audio/soundEngine';

class Param {
  value = 0;
  readonly events: Array<{ kind: string; v: number; t: number }> = [];
  setValueAtTime(v: number, t: number) {
    this.events.push({ kind: 'set', v, t });
    this.value = v;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.events.push({ kind: 'lin', v, t });
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    this.events.push({ kind: 'exp', v, t });
  }
  setTargetAtTime(v: number, t: number) {
    this.events.push({ kind: 'target', v, t });
    this.value = v;
  }
}

class Node {
  connect() {
    return undefined;
  }
  disconnect() {}
}

export class FakeAudioContext implements AudioContextLike {
  currentTime = 0;
  state: AudioContextState = 'running';
  readonly destination = new Node();
  readonly started: Array<{ type: string; freq: number; t: number }> = [];
  createGain() {
    return Object.assign(new Node(), { gain: new Param() });
  }
  createBiquadFilter() {
    return Object.assign(new Node(), { type: 'lowpass' as BiquadFilterType, frequency: new Param(), Q: new Param() });
  }
  createDelay() {
    return Object.assign(new Node(), { delayTime: new Param() });
  }
  createStereoPanner() {
    return Object.assign(new Node(), { pan: new Param() });
  }
  createOscillator() {
    const freq = new Param();
    const started = this.started;
    const osc = Object.assign(new Node(), {
      type: 'sine' as OscillatorType,
      frequency: freq,
      onended: null as (() => void) | null,
      start(t = 0) {
        started.push({ type: osc.type, freq: freq.events[0]?.v ?? freq.value, t });
      },
      stop() {}
    });
    return osc;
  }
  resume() {}
}
