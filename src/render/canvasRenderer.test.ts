import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CanvasRenderer,
  createCanvasRenderer,
  type CanvasRenderFrameState
} from './canvasRenderer';
import { BIOMES, createPlayerState } from '../game/core/index';
import { createEntityPools } from '../game/entities/pools';

interface MockCanvas2DTracker {
  readonly calls: string[];
  readonly canvas: HTMLCanvasElement;
  readonly getContextCalls: number[];
}

function createMockCanvas(contextAvailable = true): MockCanvas2DTracker {
  const calls: string[] = [];
  const getContextCalls: number[] = [];

  const mockCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    save() {
      calls.push('save');
    },
    restore() {
      calls.push('restore');
    },
    scale(x: number, y: number) {
      calls.push(`scale:${x},${y}`);
    },
    translate(x: number, y: number) {
      calls.push(`translate:${x.toFixed(1)},${y.toFixed(1)}`);
    },
    rotate() {
      calls.push('rotate');
    },
    fillRect() {
      calls.push('fillRect');
    },
    beginPath() {
      calls.push('beginPath');
    },
    closePath() {
      calls.push('closePath');
    },
    moveTo() {
      calls.push('moveTo');
    },
    lineTo() {
      calls.push('lineTo');
    },
    quadraticCurveTo() {
      calls.push('quadraticCurveTo');
    },
    bezierCurveTo() {
      calls.push('bezierCurveTo');
    },
    arc() {
      calls.push('arc');
    },
    fill() {
      calls.push('fill');
    },
    stroke() {
      calls.push('stroke');
    },
    fillText(text: string) {
      calls.push(`fillText:${text}`);
    },
    createLinearGradient() {
      calls.push('createLinearGradient');
      return { addColorStop() {} };
    },
    createRadialGradient() {
      calls.push('createRadialGradient');
      return { addColorStop() {} };
    }
  };

  const canvas = {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
    getContext(type: string) {
      getContextCalls.push(type === '2d' ? 1 : 0);
      return contextAvailable && type === '2d' ? mockCtx : null;
    }
  } as unknown as HTMLCanvasElement;

  return { calls, canvas, getContextCalls };
}

function createSampleFrameState(): CanvasRenderFrameState {
  const pools = createEntityPools();
  pools.pulses.spawn(320, 240, 260, 300, 2.8, true, false, [168, 180, 255], () => 0.5);
  pools.particles.spawn(300, 220, 12, -20, 2.2, 0.8, [72, 240, 255], 0.95);
  pools.texts.spawn(310, 210, '+20 STEALTH ×2', '#ffd970');

  const base = BIOMES[0];
  const player = createPlayerState(320, 240);
  player.hitFlash = 0.1;

  return {
    mode: 'playing',
    time: 4.2,
    trauma: 0.5,
    lives: 1,
    invulnTimer: 0.6,
    pendingGameOver: false,
    defeatTimer: 0,
    player,
    slices: [
      {
        y: 120,
        leftX: 120,
        rightX: 520,
        centerX: 320,
        gapWidth: 400,
        revealLeft: 0.9,
        revealRight: 0.8,
        revealMaxDur: 2.8,
        kelpPhase: 0.4,
        hasKelp: true
      },
      {
        y: 220,
        leftX: 130,
        rightX: 510,
        centerX: 320,
        gapWidth: 380,
        revealLeft: 1,
        revealRight: 1,
        revealMaxDur: 2.8,
        kelpPhase: 0.9,
        hasKelp: true
      },
      {
        y: 320,
        leftX: 125,
        rightX: 515,
        centerX: 320,
        gapWidth: 390,
        revealLeft: 0.7,
        revealRight: 0.7,
        revealMaxDur: 2.8,
        kelpPhase: 1.2,
        hasKelp: false
      }
    ],
    currents: [
      {
        y: 180,
        height: 90,
        forceX: 160,
        reveal: 0.9,
        phase: 1.5
      }
    ],
    gapBeacon: {
      x: 320,
      y: 360,
      reveal: 1.2
    },
    plankton: [
      {
        x: 330,
        y: 260,
        phase: 0.8,
        reveal: 0.9,
        collected: false
      }
    ],
    hazards: [
      {
        type: 'jellyfish',
        x: 240,
        y: 260,
        vx: 0,
        vy: 0,
        radius: 16,
        reveal: 1,
        revealDur: 2.8,
        alert: 0.8,
        telegraph: 0.2,
        targetX: 320,
        targetY: 240,
        agitation: 1.2,
        phase: 1.1
      },
      {
        type: 'sleeper',
        x: 410,
        y: 270,
        vx: 0,
        vy: 0,
        dashVx: -120,
        dashVy: 0,
        angle: Math.PI,
        radius: 15,
        reveal: 1,
        revealDur: 2.8,
        awake: true,
        dashing: false,
        telegraph: 0.15,
        dashTimer: 0,
        phase: 0.5
      },
      {
        type: 'coral',
        x: 142,
        y: 290,
        side: -1,
        radius: 17,
        reveal: 1,
        revealDur: 2.8,
        cooldown: 0,
        telegraph: 0.2,
        triggered: true,
        phase: 2.1
      }
    ],
    palette: {
      bgTop: [...base.bgTop] as [number, number, number],
      bgBottom: [...base.bgBottom] as [number, number, number],
      wall: [...base.wallColor] as [number, number, number],
      accent: [...base.accentColor] as [number, number, number],
      hazard: [...base.hazardColor] as [number, number, number],
      current: [...base.currentColor] as [number, number, number]
    },
    snowParticles: [
      { x: 100, y: 120, size: 1.4, speed: 15, drift: 4, phase: 0.5, alpha: 0.25 }
    ],
    pulses: pools.pulses.items,
    particles: pools.particles.items,
    floatingTexts: pools.texts.items,
    input: {
      charging: true,
      chargeRatio: 0.6
    }
  };
}

test('RENDERER INIT: initializes once cleanly and handles unavailable 2D context gracefully', () => {
  const missingCtx = createMockCanvas(false);
  const failedRenderer = new CanvasRenderer();
  assert.equal(failedRenderer.initialize(missingCtx.canvas), false);
  assert.equal(failedRenderer.isInitialized(), false);

  const mock = createMockCanvas(true);
  const renderer = createCanvasRenderer();
  assert.equal(renderer.initialize(mock.canvas), true);
  assert.equal(renderer.isInitialized(), true);
  assert.equal(renderer.isDisposed(), false);

  // Calling initialize with same canvas is idempotent
  assert.equal(renderer.initialize(mock.canvas), true);
  assert.equal(mock.getContextCalls.length, 1);
});

test('RENDERER RESIZE: updates backing buffer and CSS dimensions with DPR capped at maxDpr', () => {
  const mock = createMockCanvas(true);
  const renderer = createCanvasRenderer({ maxDpr: 2 });
  renderer.initialize(mock.canvas);

  const desktop = renderer.resize(1440, 900, 1.5);
  assert.deepEqual(desktop, { width: 1440, height: 900, dpr: 1.5 });
  assert.equal(mock.canvas.width, 2160);
  assert.equal(mock.canvas.height, 1350);
  assert.equal(mock.canvas.style.width, '1440px');
  assert.equal(mock.canvas.style.height, '900px');

  // High-DPI mobile screen caps at 2x
  const mobile = renderer.resize(390, 844, 3);
  assert.deepEqual(mobile, { width: 390, height: 844, dpr: 2 });
  assert.equal(mock.canvas.width, 780);
  assert.equal(mock.canvas.height, 1688);
  assert.equal(mock.canvas.style.width, '390px');
  assert.equal(mock.canvas.style.height, '844px');
});

test('RENDERER IMMUTABILITY: renders complete gameplay frame without mutating engine state', () => {
  const mock = createMockCanvas(true);
  const renderer = createCanvasRenderer({ random: () => 0.5 });
  renderer.initialize(mock.canvas);
  renderer.resize(640, 480, 2);

  const frame = createSampleFrameState();
  const before = JSON.stringify(frame);

  renderer.render(frame);

  const after = JSON.stringify(frame);
  assert.equal(after, before, 'CanvasRenderer.render must never mutate simulation state');
  assert.ok(mock.calls.includes('scale:2,2'), 'Renderer must apply DPR transform');
  assert.ok(mock.calls.includes('createLinearGradient'), 'Renderer must draw abyssal backdrop gradient');
  assert.ok(mock.calls.includes('fillText:+20 STEALTH ×2'), 'Renderer must render pooled floating text');
  assert.equal(
    mock.calls.filter((c) => c === 'save').length,
    mock.calls.filter((c) => c === 'restore').length,
    'Every ctx.save() must have a matching ctx.restore()'
  );
});

test('RENDERER DISPOSAL: dispose releases context cleanly and prevents further drawing', () => {
  const mock = createMockCanvas(true);
  const renderer = createCanvasRenderer({ random: () => 0.5 });
  renderer.initialize(mock.canvas);
  renderer.resize(800, 600, 1);

  renderer.dispose();
  assert.equal(renderer.isDisposed(), true);
  assert.equal(renderer.isInitialized(), false);
  assert.equal(renderer.initialize(mock.canvas), false, 'Disposed renderer must not re-initialize');

  const frame = createSampleFrameState();
  renderer.render(frame);
  assert.equal(mock.calls.length, 0, 'Disposed renderer must perform zero canvas draw calls');
});

test('RENDER CONTRACT: rendering live GameEngine render state never mutates engine-owned gameplay state', async () => {
  const { createGameEngine } = await import('../game/runtime/gameEngine');
  const { SaveManager } = await import('../platform/saveManager');
  const { SoundEngine } = await import('../audio/soundEngine');

  const engine = createGameEngine({
    random: () => 0.42,
    createSaveManager: () => new SaveManager({ storage: null }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });
  engine.initialize({ viewW: 1280, viewH: 720 });
  engine.startDive(false, 2026);
  for (let i = 0; i < 40; i++) {
    engine.update(1 / 60);
  }

  const mock = createMockCanvas(true);
  const renderer = createCanvasRenderer({ random: () => 0.5 });
  renderer.initialize(mock.canvas);
  renderer.resize(1280, 720, 2);

  const frame = engine.getRenderState();
  assert.ok(frame);
  const frameBefore = JSON.stringify(frame);
  const snapBefore = JSON.stringify(engine.getSnapshot());

  renderer.render(frame);

  assert.equal(
    JSON.stringify(frame),
    frameBefore,
    'CanvasRenderer.render() must not modify supplied live render-state values'
  );
  assert.equal(
    JSON.stringify(engine.getSnapshot()),
    snapBefore,
    'CanvasRenderer.render() must not mutate engine-owned gameplay state'
  );

  renderer.dispose();
  engine.dispose();
});

test('RENDER CONTRACT: reused render-state cache never exposes stale entities across world resets and title transitions', async () => {
  const { createGameEngine } = await import('../game/runtime/gameEngine');
  const { SaveManager } = await import('../platform/saveManager');
  const { SoundEngine } = await import('../audio/soundEngine');

  const engine = createGameEngine({
    random: () => 0.5,
    createSaveManager: () => new SaveManager({ storage: null }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });
  engine.initialize({ viewW: 1280, viewH: 720 });

  const mock = createMockCanvas(true);
  const renderer = createCanvasRenderer({ random: () => 0.5 });
  renderer.initialize(mock.canvas);
  renderer.resize(1280, 720, 1);

  // Dive 1 populates slices, plankton, hazards, pulses, particles
  engine.startDive(false, 1111);
  for (let i = 0; i < 60; i++) {
    engine.update(1 / 60);
  }
  const diveFrame = engine.getRenderState()!;
  assert.ok(diveFrame.slices.length > 0, 'Active dive should populate slices');
  assert.ok(diveFrame.plankton.length > 0, 'Active dive should populate plankton');
  renderer.render(diveFrame);

  // Return to title must clear all stale dive entities and pools from the reused cache
  engine.returnToTitle();
  const titleFrame = engine.getRenderState()!;
  assert.equal(titleFrame, diveFrame, 'Cache wrapper is reused without extra allocations');
  assert.equal(titleFrame.mode, 'title');
  assert.equal(titleFrame.slices.length, 0, 'Reused cache must not expose stale tunnel slices on title');
  assert.equal(titleFrame.hazards.length, 0, 'Reused cache must not expose stale hazards on title');
  assert.equal(titleFrame.plankton.length, 0, 'Reused cache must not expose stale plankton on title');
  assert.equal(titleFrame.currents.length, 0, 'Reused cache must not expose stale currents on title');
  assert.equal(
    titleFrame.pulses.some((p) => p.active),
    false,
    'Reused cache must not expose active gameplay sonar pulses after returning to title'
  );
  assert.equal(
    titleFrame.floatingTexts.some((t) => t.active),
    false,
    'Reused cache must not expose stale floating texts after returning to title'
  );
  renderer.render(titleFrame);

  // Dive 2 with different seed replaces entity collections cleanly
  engine.startDive(false, 9999);
  const dive2Frame = engine.getRenderState()!;
  assert.equal(dive2Frame.mode, 'playing');
  assert.ok(dive2Frame.slices.length > 0);
  renderer.render(dive2Frame);

  // Dispose invalidates render state cleanly
  engine.dispose();
  assert.equal(engine.getRenderState(), null, 'Disposed engine must not expose a stale render state');
  renderer.dispose();
});

test('RENDER CONTRACT: renderer handles empty and populated entity collections safely and retains zero frame references', () => {
  const mock = createMockCanvas(true);
  const renderer = createCanvasRenderer({ random: () => 0.5 });
  renderer.initialize(mock.canvas);
  renderer.resize(390, 844, 2);

  const emptyPools = createEntityPools();
  const base = BIOMES[0];
  const emptyFrame: CanvasRenderFrameState = {
    mode: 'playing',
    time: 0,
    trauma: 0,
    lives: 3,
    invulnTimer: 0,
    pendingGameOver: false,
    defeatTimer: 0,
    player: createPlayerState(195, 280),
    slices: [],
    currents: [],
    gapBeacon: { x: 0, y: 0, reveal: 0 },
    plankton: [],
    hazards: [],
    palette: {
      bgTop: [...base.bgTop] as [number, number, number],
      bgBottom: [...base.bgBottom] as [number, number, number],
      wall: [...base.wallColor] as [number, number, number],
      accent: [...base.accentColor] as [number, number, number],
      hazard: [...base.hazardColor] as [number, number, number],
      current: [...base.currentColor] as [number, number, number]
    },
    snowParticles: [],
    pulses: emptyPools.pulses.items,
    particles: emptyPools.particles.items,
    floatingTexts: emptyPools.texts.items,
    input: { charging: false, chargeRatio: 0 }
  };

  const emptyBefore = JSON.stringify(emptyFrame);
  assert.doesNotThrow(() => renderer.render(emptyFrame));
  assert.equal(JSON.stringify(emptyFrame), emptyBefore);
  assert.equal(
    mock.calls.filter((c) => c === 'save').length,
    mock.calls.filter((c) => c === 'restore').length,
    'Empty frame must keep ctx.save/restore balanced'
  );

  // Populated frame renders cleanly immediately after empty frame
  const populatedFrame = createSampleFrameState();
  const populatedBefore = JSON.stringify(populatedFrame);
  assert.doesNotThrow(() => renderer.render(populatedFrame));
  assert.equal(JSON.stringify(populatedFrame), populatedBefore);

  // Verify CanvasRenderer retains no reference to either frame object on its instance
  const instanceValues = Object.values(renderer as unknown as Record<string, unknown>);
  assert.equal(
    instanceValues.includes(emptyFrame),
    false,
    'CanvasRenderer must not retain references to emptyFrame after render() returns'
  );
  assert.equal(
    instanceValues.includes(populatedFrame),
    false,
    'CanvasRenderer must not retain references to populatedFrame after render() returns'
  );

  renderer.dispose();
});

