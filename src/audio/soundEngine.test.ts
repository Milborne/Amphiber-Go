import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOMES } from '../game/core/biomes';
import {
  AUDIO_STORAGE_KEY,
  DEFAULT_MASTER_VOLUME,
  SoundEngine,
  attachAudioLifecycleListeners,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type AudioStorageLike,
  type BiquadFilterNodeLike,
  type DelayNodeLike,
  type GainNodeLike,
  type OscillatorNodeLike
} from './soundEngine';

interface ParamCall {
  readonly method: string;
  readonly args: readonly number[];
}

class MockAudioParam implements AudioParamLike {
  value: number;
  readonly calls: ParamCall[] = [];

  constructor(initialValue = 0) {
    this.value = initialValue;
  }

  setValueAtTime(value: number, startTime: number): this {
    this.value = value;
    this.calls.push({ method: 'setValueAtTime', args: [value, startTime] });
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): this {
    this.value = value;
    this.calls.push({ method: 'linearRampToValueAtTime', args: [value, endTime] });
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number): this {
    this.value = value;
    this.calls.push({ method: 'exponentialRampToValueAtTime', args: [value, endTime] });
    return this;
  }

  setTargetAtTime(target: number, startTime: number, timeConstant: number): this {
    this.value = target;
    this.calls.push({ method: 'setTargetAtTime', args: [target, startTime, timeConstant] });
    return this;
  }
}

class MockAudioNode implements AudioNodeLike {
  readonly connections: Array<AudioNodeLike | AudioParamLike> = [];
  disconnected = false;

  connect(destination: AudioNodeLike | AudioParamLike): AudioNodeLike | void {
    this.connections.push(destination);
    return undefined;
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

class MockGainNode extends MockAudioNode implements GainNodeLike {
  readonly gain = new MockAudioParam(1);
}

class MockBiquadFilterNode extends MockAudioNode implements BiquadFilterNodeLike {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockAudioParam(350);
  readonly Q = new MockAudioParam(1);
}

class MockDelayNode extends MockAudioNode implements DelayNodeLike {
  readonly maxDelayTime: number;
  readonly delayTime = new MockAudioParam(0);

  constructor(maxDelayTime = 1) {
    super();
    this.maxDelayTime = maxDelayTime;
  }
}

class MockOscillatorNode extends MockAudioNode implements OscillatorNodeLike {
  type: OscillatorType = 'sine';
  readonly frequency = new MockAudioParam(440);
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class MockAudioContext implements AudioContextLike {
  currentTime = 1.0;
  state: AudioContextState;
  readonly destination = new MockAudioNode();
  readonly gains: MockGainNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly delays: MockDelayNode[] = [];
  readonly oscillators: MockOscillatorNode[] = [];
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  rejectResume = false;
  autoTransitionOnResume = true;

  constructor(initialState: AudioContextState = 'running') {
    this.state = initialState;
  }

  createGain(): GainNodeLike {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }

  createBiquadFilter(): BiquadFilterNodeLike {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createDelay(maxDelayTime = 1): DelayNodeLike {
    const node = new MockDelayNode(maxDelayTime);
    this.delays.push(node);
    return node;
  }

  createOscillator(): OscillatorNodeLike {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  resume(): Promise<void> {
    this.resumeCalls++;
    if (this.rejectResume) {
      return Promise.reject(new Error('Autoplay blocked'));
    }
    if (this.autoTransitionOnResume && this.state === 'suspended') {
      this.state = 'running';
    }
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.suspendCalls++;
    if (this.state === 'running') {
      this.state = 'suspended';
    }
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls++;
    this.state = 'closed';
    return Promise.resolve();
  }
}

class MemoryStorage implements AudioStorageLike {
  private readonly map = new Map<string, string>();

  constructor(initial?: Record<string, string>) {
    if (initial) {
      for (const [k, v] of Object.entries(initial)) {
        this.map.set(k, v);
      }
    }
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

test('safe initialization builds persistent audio graph only on explicit init and is idempotent', () => {
  const created: MockAudioContext[] = [];
  const storage = new MemoryStorage();

  const engine = new SoundEngine({
    createAudioContext: () => {
      const ctx = new MockAudioContext('running');
      created.push(ctx);
      return ctx;
    },
    storage,
    random: () => 0.5
  });

  // Autoplay safety: AudioContext must not be created during construction.
  assert.equal(created.length, 0);
  assert.equal(engine.isUnlocked(), false);
  assert.equal(engine.getState(), 'uninitialized');

  assert.equal(engine.init(), true);
  assert.equal(created.length, 1);
  assert.equal(engine.isUnlocked(), true);
  assert.equal(engine.getState(), 'running');

  // Calling init() again reuses the existing graph without constructing another context.
  assert.equal(engine.init(), true);
  assert.equal(created.length, 1);

  const mockCtx = created[0];
  assert.ok(mockCtx);
  // 3 reverb delay taps preserved ([0.17, 0.31, 0.49])
  assert.deepEqual(
    mockCtx.delays.map((d) => d.delayTime.value),
    [0.17, 0.31, 0.49]
  );
  // Persistent oscillators: droneOsc1, droneOsc2, droneLfo, chargeOsc
  assert.equal(mockCtx.oscillators.length, 4);
  assert.equal(mockCtx.oscillators[0].frequency.value, BIOMES[0].droneFreq);
  assert.equal(mockCtx.oscillators[1].frequency.value, BIOMES[0].droneFreq * 1.498);
  assert.equal(mockCtx.oscillators[2].frequency.value, 0.14);
  assert.equal(mockCtx.oscillators[3].frequency.value, 140);
  assert.equal(mockCtx.gains[0].gain.value, DEFAULT_MASTER_VOLUME);
});

test('mute and unmute persist preference, ramp master gain, and suppress sound triggers while muted', () => {
  const mockCtx = new MockAudioContext('running');
  const storage = new MemoryStorage({ [AUDIO_STORAGE_KEY]: '1' });
  const engine = new SoundEngine({
    createAudioContext: () => mockCtx,
    storage,
    random: () => 0.5
  });

  assert.equal(engine.muted, true);
  engine.init();
  const masterGain = mockCtx.gains[0];
  assert.equal(masterGain.gain.value, 0);

  // Triggering effects while muted must not create transient oscillators.
  const baseOscCount = mockCtx.oscillators.length;
  engine.playSonarPing(0);
  engine.playPlankton(2);
  engine.playDamage(false);
  engine.playCoralScreech();
  engine.playEmptyClick();
  engine.playUpgrade();
  assert.equal(mockCtx.oscillators.length, baseOscCount);

  // Unmuting persists '0' and restores master volume.
  engine.setMuted(false);
  assert.equal(engine.muted, false);
  assert.equal(storage.getItem(AUDIO_STORAGE_KEY), '0');
  const unmuteCall = masterGain.gain.calls.at(-1);
  assert.ok(unmuteCall);
  assert.equal(unmuteCall.method, 'setTargetAtTime');
  assert.equal(unmuteCall.args[0], DEFAULT_MASTER_VOLUME);

  // Effects now synthesize when unmuted.
  engine.playSonarPing(0);
  assert.equal(mockCtx.oscillators.length, baseOscCount + 2);

  // toggleMuted flips state back to muted and silences active charge hum.
  engine.updateChargeHum(true, 0.6);
  const chargeGain = mockCtx.gains.at(-1)!;
  assert.equal(engine.toggleMuted(), true);
  assert.equal(storage.getItem(AUDIO_STORAGE_KEY), '1');
  assert.equal(masterGain.gain.value, 0);
  // Charge hum is silenced on mute
  assert.ok(chargeGain.gain.value <= 0.001);
});

test('volume handling clamps values, preserves mute silence, and updates master gain when unmuted', () => {
  const mockCtx = new MockAudioContext('running');
  const engine = new SoundEngine({
    createAudioContext: () => mockCtx,
    storage: new MemoryStorage()
  });

  engine.init();
  const masterGain = mockCtx.gains[0];

  engine.setVolume(0.5);
  assert.equal(engine.getVolume(), 0.5);
  assert.equal(masterGain.gain.value, 0.5);

  engine.setVolume(2.5);
  assert.equal(engine.getVolume(), 1);
  assert.equal(masterGain.gain.value, 1);

  engine.setVolume(-0.4);
  assert.equal(engine.getVolume(), 0);
  assert.equal(masterGain.gain.value, 0);

  engine.setVolume(Number.NaN);
  assert.equal(engine.getVolume(), DEFAULT_MASTER_VOLUME);

  // Volume changes while muted must keep master gain at 0 until unmuted.
  engine.setMuted(true);
  engine.setVolume(0.4);
  assert.equal(engine.getVolume(), 0.4);
  assert.equal(masterGain.gain.value, 0);

  engine.setMuted(false);
  assert.equal(masterGain.gain.value, 0.4);
});

test('repeated sound triggers preserve synthesis parameters, reuse nodes, and clean up ended nodes', () => {
  const mockCtx = new MockAudioContext('running');
  const engine = new SoundEngine({
    createAudioContext: () => mockCtx,
    storage: new MemoryStorage(),
    random: () => 0.5
  });

  engine.init();
  const baseOscCount = mockCtx.oscillators.length;
  const baseFilterCount = mockCtx.filters.length;

  // Repeated charge hum frames reuse the persistent charge oscillator (zero new nodes).
  for (let i = 0; i < 60; i++) {
    engine.updateChargeHum(false, 0);
  }
  const chargeOsc = mockCtx.oscillators[3];
  assert.equal(chargeOsc.frequency.calls.length, 0);

  engine.updateChargeHum(true, 0.5);
  engine.updateChargeHum(true, 0.5005); // within epsilon, skipped
  assert.equal(chargeOsc.frequency.calls.length, 1);
  assert.equal(chargeOsc.frequency.calls[0].args[0], 140 + 0.5 * 155);
  engine.updateChargeHum(true, 1.0);
  engine.updateChargeHum(false, 0);
  assert.equal(mockCtx.oscillators.length, baseOscCount);

  // Normal vs charged sonar ping
  engine.playSonarPing(0);
  const normalCore = mockCtx.oscillators[baseOscCount];
  assert.equal(normalCore.type, 'sine');
  assert.equal(normalCore.frequency.calls[0].args[0], 320);

  engine.playSonarPing(0.8);
  const chargedCore = mockCtx.oscillators[baseOscCount + 2];
  assert.equal(chargedCore.frequency.calls[0].args[0], 235 - 0.8 * 65);

  // Trigger onended disconnects transient nodes cleanly
  normalCore.onended?.();
  assert.equal(normalCore.disconnected, true);

  // Plankton pentatonic streak chimes
  const beforePlankton = mockCtx.oscillators.length;
  engine.playPlankton(1);
  engine.playPlankton(4);
  engine.playPlankton(10); // clamped to top of scale
  assert.equal(mockCtx.oscillators.length, beforePlankton + 3);
  assert.equal(mockCtx.oscillators[beforePlankton].frequency.calls[0].args[0], 523.25);
  assert.equal(mockCtx.oscillators[beforePlankton + 1].frequency.calls[0].args[0], 783.99);
  assert.equal(mockCtx.oscillators[beforePlankton + 2].frequency.calls[0].args[0], 1046.5);

  // Coral screech reuses the persistent shared bandpass filter
  const beforeCoralFilters = mockCtx.filters.length;
  engine.playCoralScreech();
  engine.playCoralScreech();
  assert.equal(mockCtx.filters.length, beforeCoralFilters);
  assert.equal(beforeCoralFilters, baseFilterCount);

  // Damage (non-fatal & fatal), empty click, and upgrade 4-note arpeggio
  const beforeMisc = mockCtx.oscillators.length;
  engine.playDamage(false);
  engine.playDamage(true);
  engine.playEmptyClick();
  engine.playUpgrade();
  assert.equal(mockCtx.oscillators.length, beforeMisc + 1 + 1 + 1 + 4);

  // Biome-reactive ambient drone transitions
  engine.setAmbientActive(true, 2);
  const droneOsc1 = mockCtx.oscillators[0];
  const droneOsc2 = mockCtx.oscillators[1];
  assert.equal(droneOsc1.frequency.calls.at(-1)?.args[0], BIOMES[2].droneFreq);
  assert.equal(droneOsc2.frequency.calls.at(-1)?.args[0], BIOMES[2].droneFreq * 1.498);
});

test('handles unavailable, throwing, suspended, and closed AudioContexts safely without uncaught errors', async () => {
  // 1. Unavailable browser environment (null AudioContext)
  const unavailable = new SoundEngine({
    createAudioContext: () => null,
    storage: new MemoryStorage()
  });
  assert.equal(unavailable.init(), false);
  assert.equal(unavailable.getState(), 'unavailable');
  assert.doesNotThrow(() => {
    unavailable.setAmbientActive(true, 1);
    unavailable.playSonarPing(0.5);
    unavailable.updateChargeHum(true, 0.5);
    unavailable.playPlankton(3);
    unavailable.playDamage(true);
    unavailable.playCoralScreech();
    unavailable.playEmptyClick();
    unavailable.playUpgrade();
    unavailable.handleVisibilityChange(true);
    unavailable.dispose();
  });

  // 2. Throwing AudioContext constructor
  const throwing = new SoundEngine({
    createAudioContext: () => {
      throw new Error('Hardware audio restricted');
    },
    storage: new MemoryStorage()
  });
  assert.equal(throwing.init(), false);
  assert.equal(throwing.getState(), 'unavailable');

  // 3. Suspended AudioContext (autoplay blocked / explicitly suspended)
  const suspendedCtx = new MockAudioContext('suspended');
  suspendedCtx.rejectResume = true;
  const blockedEngine = new SoundEngine({
    createAudioContext: () => suspendedCtx,
    storage: new MemoryStorage()
  });
  assert.equal(blockedEngine.init(), true);
  assert.equal(suspendedCtx.resumeCalls, 1);
  // Allow rejected resume promise to settle
  await Promise.resolve();
  await Promise.resolve();

  const oscBeforeSuspended = suspendedCtx.oscillators.length;
  blockedEngine.playSonarPing(0);
  blockedEngine.playPlankton(1);
  blockedEngine.playUpgrade();
  assert.equal(suspendedCtx.oscillators.length, oscBeforeSuspended);

  // Once user interaction succeeds and context resumes, effects play normally
  suspendedCtx.rejectResume = false;
  blockedEngine.init();
  await Promise.resolve();
  assert.equal(suspendedCtx.state, 'running');
  blockedEngine.playSonarPing(0);
  assert.equal(suspendedCtx.oscillators.length, oscBeforeSuspended + 2);

  // 4. Closed AudioContext never throws on sound calls
  await suspendedCtx.close();
  assert.doesNotThrow(() => {
    blockedEngine.playSonarPing(0);
    blockedEngine.updateChargeHum(true, 0.5);
    blockedEngine.setAmbientActive(true, 1);
  });
});

test('handles page visibility suspension/resumption, listener detachment, and dispose cleanup cleanly', () => {
  const mockCtx = new MockAudioContext('running');
  const engine = new SoundEngine({
    createAudioContext: () => mockCtx,
    storage: new MemoryStorage()
  });

  const listeners: Record<string, Array<() => void>> = {};
  const fakeDoc = {
    hidden: false,
    addEventListener(type: string, cb: () => void) {
      (listeners[type] ||= []).push(cb);
    },
    removeEventListener(type: string, cb: () => void) {
      listeners[type] = (listeners[type] || []).filter((fn) => fn !== cb);
    }
  };

  const detach = attachAudioLifecycleListeners(engine, fakeDoc);
  engine.init();
  engine.setAmbientActive(true, 0);
  engine.updateChargeHum(true, 0.8);

  // Tab hidden -> suspends AudioContext and silences charge hum
  fakeDoc.hidden = true;
  listeners.visibilitychange.forEach((fn) => fn());
  assert.equal(mockCtx.suspendCalls, 1);
  assert.equal(mockCtx.state, 'suspended');

  const oscWhileHidden = mockCtx.oscillators.length;
  engine.playSonarPing(0);
  assert.equal(mockCtx.oscillators.length, oscWhileHidden);

  // Tab visible -> resumes AudioContext
  fakeDoc.hidden = false;
  listeners.visibilitychange.forEach((fn) => fn());
  assert.equal(mockCtx.resumeCalls, 1);
  assert.equal(mockCtx.state, 'running');

  // Detach removes listener
  detach();
  assert.equal(listeners.visibilitychange.length, 0);

  // Dispose stops persistent oscillators, disconnects nodes, closes AudioContext, and is idempotent
  const persistentOscs = mockCtx.oscillators.slice(0, 4);
  engine.dispose();
  assert.equal(engine.isUnlocked(), false);
  assert.equal(mockCtx.closeCalls, 1);
  assert.equal(mockCtx.state, 'closed');
  for (const osc of persistentOscs) {
    assert.notEqual(osc.stoppedAt, null);
    assert.equal(osc.disconnected, true);
  }
  assert.doesNotThrow(() => engine.dispose());
});
