import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AMPHI_EXPRESSIONS,
  createAmphiVisualState,
  drawAmphiLarva,
  resolveAmphiExpression,
  type AmphiExpressionId,
  type AmphiRenderInput
} from './characterArt';
import {
  drawCuriousJellyfish,
  drawHazard,
  drawSleeperFish,
  drawTrumpetCoral,
  evaluateHazardVisualLighting,
  type MutableHazardRenderContext
} from './hazardArt';
import {
  FALLBACK_ART_PALETTE,
  blendRgbRgba,
  drawCartoonEye,
  drawSpiralEye,
  rgbToRgba
} from './artPrimitives';
import {
  CanvasRenderer,
  createCanvasRenderer,
  type CanvasRenderFrameState
} from '../canvasRenderer';
import { BIOMES, CONFIG, createPlayerState } from '../../game/core/index';
import type {
  CoralHazardEntity,
  HazardEntity,
  JellyfishHazardEntity,
  SleeperHazardEntity
} from '../../game/core/worldGen';
import { createEntityPools } from '../../game/entities/pools';
import { createGameEngine } from '../../game/runtime/gameEngine';
import { SaveManager } from '../../platform/saveManager';
import { SoundEngine } from '../../audio/soundEngine';

interface Mock2DRecorder {
  readonly calls: string[];
  readonly ctx: CanvasRenderingContext2D;
  readonly canvas: HTMLCanvasElement;
  readonly stats: {
    saveCount: number;
    restoreCount: number;
    gradientCount: number;
    drawOps: number;
  };
}

function createMock2DRecorder(): Mock2DRecorder {
  const calls: string[] = [];
  const stats = {
    saveCount: 0,
    restoreCount: 0,
    gradientCount: 0,
    drawOps: 0
  };

  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    save() {
      stats.saveCount++;
      calls.push('save');
    },
    restore() {
      stats.restoreCount++;
      calls.push('restore');
    },
    scale() {
      calls.push('scale');
    },
    translate() {
      calls.push('translate');
    },
    rotate() {
      calls.push('rotate');
    },
    fillRect() {
      stats.drawOps++;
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
      stats.drawOps++;
      calls.push('fill');
    },
    stroke() {
      stats.drawOps++;
      calls.push('stroke');
    },
    fillText() {
      stats.drawOps++;
      calls.push('fillText');
    },
    createLinearGradient() {
      stats.gradientCount++;
      calls.push('createLinearGradient');
      return { addColorStop() {} };
    },
    createRadialGradient() {
      stats.gradientCount++;
      calls.push('createRadialGradient');
      return { addColorStop() {} };
    }
  } as unknown as CanvasRenderingContext2D;

  const canvas = {
    width: 1280,
    height: 720,
    style: { width: '1280px', height: '720px' },
    getContext(type: string) {
      return type === '2d' ? ctx : null;
    }
  } as unknown as HTMLCanvasElement;

  return { calls, ctx, canvas, stats };
}

function makeBaseInput(overrides: Partial<AmphiRenderInput> = {}): AmphiRenderInput {
  const player = createPlayerState(320, 260);
  const base = BIOMES[0];
  return {
    mode: 'playing',
    time: 2.5,
    invulnTimer: 0,
    pendingGameOver: false,
    defeatTimer: 0,
    energy: CONFIG.MAX_ENERGY,
    stealthStreak: 1,
    timeSincePulse: 5,
    player,
    palette: {
      bgTop: base.bgTop,
      bgBottom: base.bgBottom,
      wall: base.wallColor,
      accent: base.accentColor,
      hazard: base.hazardColor,
      current: base.currentColor
    },
    input: { charging: false, chargeRatio: 0 },
    hazards: [],
    plankton: [],
    pulses: [],
    ...overrides
  };
}

function makeSampleHazards(): [JellyfishHazardEntity, SleeperHazardEntity, CoralHazardEntity] {
  return [
    {
      type: 'jellyfish',
      x: 240,
      y: 260,
      vx: 0,
      vy: 0,
      radius: 16,
      reveal: 1,
      revealDur: 2.8,
      alert: 0,
      telegraph: 0,
      targetX: 320,
      targetY: 260,
      agitation: 1,
      phase: 1.2
    },
    {
      type: 'sleeper',
      x: 420,
      y: 260,
      vx: 0,
      vy: 0,
      dashVx: -220,
      dashVy: 0,
      angle: Math.PI,
      radius: 15,
      reveal: 1,
      revealDur: 2.8,
      awake: false,
      dashing: false,
      telegraph: 0,
      dashTimer: 0,
      phase: 0.7
    },
    {
      type: 'coral',
      x: 120,
      y: 280,
      side: -1,
      radius: 17,
      reveal: 1,
      revealDur: 2.8,
      cooldown: 0,
      telegraph: 0,
      triggered: false,
      phase: 1.9
    }
  ];
}

test('CHARACTER EXPRESSIONS: resolves all 7 expression states from existing engine/render state', () => {
  // 1. Curious (default)
  assert.equal(resolveAmphiExpression(makeBaseInput()), 'curious');

  // 2. Puffing Cheeks (charging sonar)
  assert.equal(
    resolveAmphiExpression(makeBaseInput({ input: { charging: true, chargeRatio: 0.7 } })),
    'puffing'
  );

  // 3. Ping-Pop (sonar pulse release via timeSincePulse or fresh local pulse)
  assert.equal(resolveAmphiExpression(makeBaseInput({ timeSincePulse: 0.08 })), 'ping_pop');
  const pools = createEntityPools();
  pools.pulses.spawn(320, 260, 260, 300, 2.8, false, false, [72, 240, 255], () => 0.5);
  assert.equal(
    resolveAmphiExpression(makeBaseInput({ timeSincePulse: undefined, pulses: pools.pulses.items })),
    'ping_pop'
  );

  // 4. Smug Stealth (silent collection streak >= 2)
  assert.equal(resolveAmphiExpression(makeBaseInput({ stealthStreak: 3 })), 'smug_stealth');

  // 5. Startled (nearby awakened hazard)
  const [jelly] = makeSampleHazards();
  jelly.alert = 0.9;
  jelly.x = 320 + 90;
  jelly.y = 260;
  assert.equal(resolveAmphiExpression(makeBaseInput({ hazards: [jelly] })), 'startled');

  // 6. Dizzy Bonk (hitFlash, high invulnTimer, or pendingGameOver defeat beat)
  const bonkedPlayer = createPlayerState(320, 260);
  bonkedPlayer.hitFlash = 0.18;
  assert.equal(resolveAmphiExpression(makeBaseInput({ player: bonkedPlayer })), 'bonked');
  assert.equal(resolveAmphiExpression(makeBaseInput({ invulnTimer: 1.2 })), 'bonked');
  assert.equal(
    resolveAmphiExpression(makeBaseInput({ pendingGameOver: true, defeatTimer: 0.4 })),
    'bonked'
  );

  // 7. Blind-Nervous (energy below MIN_PULSE_ENERGY)
  assert.equal(
    resolveAmphiExpression(makeBaseInput({ energy: CONFIG.MIN_PULSE_ENERGY - 2 })),
    'blind_nervous'
  );
});

test('CHARACTER RENDER: renders all 7 expressions cleanly with balanced save/restore and zero state mutation', () => {
  const visualState = createAmphiVisualState();
  let t = 1.0;

  for (const expr of AMPHI_EXPRESSIONS) {
    const rec = createMock2DRecorder();
    const input = makeBaseInput({
      time: t,
      input: expr === 'puffing' ? { charging: true, chargeRatio: 0.8 } : { charging: false, chargeRatio: 0 },
      energy: expr === 'blind_nervous' ? 6 : 80,
      stealthStreak: expr === 'smug_stealth' ? 4 : 1,
      timeSincePulse: expr === 'ping_pop' ? 0.05 : 4.5,
      invulnTimer: expr === 'bonked' ? 1.1 : 0
    });
    const before = JSON.stringify(input);

    const renderedExpr: AmphiExpressionId = drawAmphiLarva(rec.ctx, input, visualState, expr);
    assert.equal(renderedExpr, expr);
    assert.equal(JSON.stringify(input), before, `drawAmphiLarva must not mutate input for ${expr}`);
    assert.equal(
      rec.stats.saveCount,
      rec.stats.restoreCount,
      `ctx.save/restore must stay balanced for ${expr}`
    );
    assert.ok(rec.stats.drawOps >= 10, `Expected rich cartoon drawing ops for ${expr}`);
    t += 0.05;
  }
});

test('CHARACTER FALLBACK: handles missing optional visual fields and unusual values safely', () => {
  const rec = createMock2DRecorder();
  const minimal: AmphiRenderInput = {
    player: createPlayerState(100, 120)
  };
  assert.doesNotThrow(() => drawAmphiLarva(rec.ctx, minimal));
  assert.equal(rec.stats.saveCount, rec.stats.restoreCount);

  // Non-finite numbers and partial palette must fall back without throwing
  const strangePlayer = createPlayerState(Number.NaN, Number.POSITIVE_INFINITY);
  strangePlayer.squashX = 0;
  strangePlayer.squashY = -1;
  const strange: AmphiRenderInput = {
    time: Number.NaN,
    energy: Number.NaN,
    stealthStreak: Number.NaN,
    timeSincePulse: Number.NaN,
    player: strangePlayer,
    palette: { accent: undefined, hazard: undefined }
  };
  const rec2 = createMock2DRecorder();
  assert.doesNotThrow(() => drawAmphiLarva(rec2.ctx, strange));
  assert.equal(rec2.stats.saveCount, rec2.stats.restoreCount);

  // Direct primitives fallback safety
  assert.equal(rgbToRgba(FALLBACK_ART_PALETTE.accent, Number.NaN), 'rgba(94,255,194,0.000)');
  assert.equal(
    blendRgbRgba(FALLBACK_ART_PALETTE.accent, FALLBACK_ART_PALETTE.hazard, 0.5, 1),
    'rgba(167,183,225,1.000)'
  );
  const rec3 = createMock2DRecorder();
  assert.doesNotThrow(() => {
    drawCartoonEye(rec3.ctx, 0, 0, 4, 4, 0, 0, 0.45, 0.95, 0, '#000', '#0ff', '#09f', 1);
    drawSpiralEye(rec3.ctx, 0, 0, 4, 1.2, '#000', 1);
  });
});

test('HAZARD ART: renders all 3 hazards across idle, telegraph, active, cooldown, and all 4 biome palettes without mutation', () => {
  const [jelly, sleeper, coral] = makeSampleHazards();

  for (const biome of BIOMES) {
    const renderCtx = {
      palette: {
        bgTop: biome.bgTop,
        bgBottom: biome.bgBottom,
        wall: biome.wallColor,
        accent: biome.accentColor,
        hazard: biome.hazardColor,
        current: biome.currentColor
      },
      time: 3.4,
      random: () => 0.5
    };

    // Jellyfish: idle + telegraph + alert
    const jellyStates: JellyfishHazardEntity[] = [
      { ...jelly, alert: 0, telegraph: 0 },
      { ...jelly, alert: 1, telegraph: 0.2 },
      { ...jelly, alert: 0.7, telegraph: 0 }
    ];
    for (const j of jellyStates) {
      const rec = createMock2DRecorder();
      const before = JSON.stringify(j);
      drawHazard(rec.ctx, j, 0.95, renderCtx);
      assert.equal(JSON.stringify(j), before, 'Jellyfish render must never mutate entity');
      assert.equal(rec.stats.saveCount, rec.stats.restoreCount);
      assert.ok(rec.stats.drawOps >= 12);
    }

    // Sleeper: sleeping left/right + telegraph quiver + dashing
    const sleeperStates: SleeperHazardEntity[] = [
      { ...sleeper, angle: 0, awake: false, dashing: false, telegraph: 0 },
      { ...sleeper, angle: Math.PI, awake: false, dashing: false, telegraph: 0 },
      { ...sleeper, angle: -0.4, awake: true, dashing: false, telegraph: 0.25 },
      { ...sleeper, angle: Math.PI - 0.3, awake: true, dashing: true, telegraph: 0 }
    ];
    for (const s of sleeperStates) {
      const rec = createMock2DRecorder();
      const before = JSON.stringify(s);
      drawHazard(rec.ctx, s, 0.9, renderCtx);
      assert.equal(JSON.stringify(s), before, 'Sleeper render must never mutate entity');
      assert.equal(rec.stats.saveCount, rec.stats.restoreCount);
      assert.ok(rec.stats.drawOps >= 10);
    }

    // Coral: left/right wall idle + triggered inhale + cooldown sheepish
    const coralStates: CoralHazardEntity[] = [
      { ...coral, side: -1, triggered: false, cooldown: 0 },
      { ...coral, side: 1, triggered: true, telegraph: 0.11, cooldown: 4.5 },
      { ...coral, side: -1, triggered: false, cooldown: 2.1 }
    ];
    for (const c of coralStates) {
      const rec = createMock2DRecorder();
      const before = JSON.stringify(c);
      drawHazard(rec.ctx, c, 0.95, renderCtx);
      assert.equal(JSON.stringify(c), before, 'Coral render must never mutate entity');
      assert.equal(rec.stats.saveCount, rec.stats.restoreCount);
      assert.ok(rec.stats.drawOps >= 10);
    }
  }

  // Direct helper calls with omitted optional renderCtx must fall back safely
  const fallbackRec = createMock2DRecorder();
  assert.doesNotThrow(() => {
    drawCuriousJellyfish(fallbackRec.ctx, jelly, 0.8);
    drawSleeperFish(fallbackRec.ctx, sleeper, 0.8);
    drawTrumpetCoral(fallbackRec.ctx, coral, 0.8);
  });
  assert.equal(fallbackRec.stats.saveCount, fallbackRec.stats.restoreCount);
});

test('HAZARD ART EDGE CASES: ignores hidden visibility and handles non-finite coordinates cleanly', () => {
  const [jelly] = makeSampleHazards();
  const hiddenRec = createMock2DRecorder();
  drawHazard(hiddenRec.ctx, jelly, 0.01);
  assert.equal(hiddenRec.calls.length, 0, 'Hidden hazards below visibility threshold should skip draw');

  const brokenHazard: HazardEntity = {
    ...jelly,
    x: Number.NaN,
    y: Number.NaN,
    phase: Number.NaN
  };
  const safeRec = createMock2DRecorder();
  assert.doesNotThrow(() => drawHazard(safeRec.ctx, brokenHazard, 0.9));
  assert.equal(safeRec.stats.saveCount, safeRec.stats.restoreCount);
});

test('RENDERER & ENGINE INTEGRATION: cached render state stays zero-alloc-ref and never retains frame references', () => {
  const engine = createGameEngine({
    random: () => 0.42,
    createSaveManager: () => new SaveManager({ storage: null }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });
  engine.initialize({ viewW: 1280, viewH: 720 });
  engine.startDive(false, 2026);

  const rec = createMock2DRecorder();
  const renderer: CanvasRenderer = createCanvasRenderer({ random: () => 0.5 });
  renderer.initialize(rec.canvas);
  renderer.resize(1280, 720, 2);

  const firstRef = engine.getRenderState();
  assert.ok(firstRef);
  assert.equal(typeof firstRef.energy, 'number');
  assert.equal(typeof firstRef.stealthStreak, 'number');
  assert.equal(typeof firstRef.timeSincePulse, 'number');

  // Render 120 simulated frames and confirm cache identity and zero frame retention
  for (let i = 0; i < 120; i++) {
    engine.update(1 / 60);
    const frame = engine.getRenderState();
    assert.equal(frame, firstRef, 'getRenderState() must keep reusing the same cached frame wrapper');
    renderer.render(frame!);
  }

  // Verify CanvasRenderer does not retain frame or frame.palette after render() returns
  const rendererFields = Object.values(renderer as unknown as Record<string, unknown>);
  assert.equal(rendererFields.includes(firstRef), false);
  const hazardCtx = (renderer as unknown as { hazardRenderCtx?: { palette?: unknown } }).hazardRenderCtx;
  assert.equal(hazardCtx?.palette, undefined, 'hazardRenderCtx must release palette reference after render()');

  // Also test full CanvasRenderFrameState with all 6 biomes & zero-allocation stability
  const pools = createEntityPools();
  const [j, s, c] = makeSampleHazards();
  for (const biome of BIOMES) {
    const fixture: CanvasRenderFrameState = {
      mode: 'playing',
      time: 5.0,
      trauma: 0,
      lives: 3,
      invulnTimer: 0,
      pendingGameOver: false,
      defeatTimer: 0,
      energy: 10,
      stealthStreak: 1,
      timeSincePulse: 4,
      player: createPlayerState(320, 260),
      slices: [],
      currents: [],
      gapBeacon: { x: 0, y: 0, reveal: 0 },
      plankton: [],
      hazards: [j, s, c],
      palette: {
        bgTop: biome.bgTop,
        bgBottom: biome.bgBottom,
        wall: biome.wallColor,
        accent: biome.accentColor,
        hazard: biome.hazardColor,
        current: biome.currentColor
      },
      snowParticles: [],
      pulses: pools.pulses.items,
      particles: pools.particles.items,
      floatingTexts: pools.texts.items,
      input: { charging: false, chargeRatio: 0 }
    };
    const before = JSON.stringify(fixture);
    renderer.render(fixture);
    assert.equal(JSON.stringify(fixture), before);
  }

  renderer.dispose();
  engine.dispose();
});

test('HAZARD VISIBILITY (PRE-ECHO): unknown creatures are invisible beyond Amphi\'s light, 0–5 % at its edge, and off-screen hazards are skipped', () => {
  const [jelly, sleeper, coral] = makeSampleHazards();
  const outCtx: MutableHazardRenderContext = {
    palette: undefined,
    time: 2.0,
    random: () => 0.5,
    echoStrength: 0,
    sonarHit: 0,
    pulseR: 72,
    pulseG: 240,
    pulseB: 255,
    topBandBoost: 0
  };

  for (const h of [jelly, sleeper, coral]) {
    const ambientHazard: HazardEntity = { ...h, x: 520, y: 420, reveal: 0 };
    const before = JSON.stringify(ambientHazard);
    // Far away (beyond Amphi's light): completely dark, only the sonar can reveal it
    const farVis = evaluateHazardVisualLighting(ambientHazard, 520, 60, 900, [], outCtx);
    assert.ok(farVis <= 0.01, `Expected invisible far creature, got ${farVis}`);
    // At the edge of Amphi's light (between proximity range and the light's core): faint shimmer
    const vis = Math.max(0.03, evaluateHazardVisualLighting(ambientHazard, 520, 270, 900, [], outCtx));
    assert.equal(JSON.stringify(ambientHazard), before, 'evaluateHazardVisualLighting must not mutate hazard');
    assert.ok(vis > 0.02 && vis <= 0.05, `Expected near-invisible unknown creature (0–5 %), got ${vis}`);
    assert.equal(outCtx.echoStrength, 0, 'Pre-Echo hazard should have echoStrength === 0');
    assert.equal(outCtx.sonarHit, 0, 'Pre-Echo hazard without active pulses should have sonarHit === 0');

    // Renders cleanly in ambient state with balanced save/restore
    const rec = createMock2DRecorder();
    drawHazard(rec.ctx, ambientHazard, vis, outCtx);
    assert.equal(rec.stats.saveCount, rec.stats.restoreCount);
    assert.ok(rec.stats.drawOps >= 4, `Ambient ${ambientHazard.type} should draw a faint silhouette`);
  }

  // Far off-screen hazards above or below viewport margins must skip drawing
  const offTop: HazardEntity = { ...jelly, y: -90, reveal: 0 };
  const offBottom: HazardEntity = { ...sleeper, y: 1020, reveal: 0 };
  assert.equal(evaluateHazardVisualLighting(offTop, 520, 300, 900, [], outCtx), 0);
  assert.equal(evaluateHazardVisualLighting(offBottom, 520, 300, 900, [], outCtx), 0);
});

test('HAZARD VISIBILITY (ECHO REVELATION): elevates full-body visibility on sonar wavefront contact and holds post-Echo clarity smoothly', () => {
  const [jelly, sleeper, coral] = makeSampleHazards();
  const pools = createEntityPools();
  const wave = pools.pulses.spawn(720, 480, 420, 310, 2.8, true, false, [168, 180, 255], () => 0.5);
  assert.ok(wave);
  wave.radius = 200;
  wave.prevRadius = 190;

  const outCtx: MutableHazardRenderContext = {
    palette: undefined,
    time: 4.0,
    random: () => 0.5,
    echoStrength: 0,
    sonarHit: 0,
    pulseR: 72,
    pulseG: 240,
    pulseB: 255,
    topBandBoost: 0
  };

  // Hazard sitting directly at wavefront (dist = 200)
  const hitHazard: HazardEntity = { ...sleeper, x: 720, y: 280, reveal: 1, awake: true, telegraph: 0.25 };
  const hitVis = evaluateHazardVisualLighting(hitHazard, 720, 480, 900, pools.pulses.items, outCtx);
  assert.ok(hitVis >= 0.95, `Expected full revelation visibility during Echo contact, got ${hitVis}`);
  assert.ok(outCtx.echoStrength >= 0.95, `Expected high echoStrength during Echo contact, got ${outCtx.echoStrength}`);
  assert.ok(outCtx.sonarHit >= 0.5, `Expected strong sonarHit on wavefront contact, got ${outCtx.sonarHit}`);
  assert.equal(outCtx.pulseR, 168);
  assert.equal(outCtx.pulseG, 180);
  assert.equal(outCtx.pulseB, 255);

  // Post-Echo decaying reveal (0.3) retains readable body clarity above ambient floor
  const decayingCoral: HazardEntity = { ...coral, x: 1080, y: 620, reveal: 0.3, cooldown: 2.0 };
  const decayVis = evaluateHazardVisualLighting(decayingCoral, 720, 480, 900, [], outCtx);
  assert.ok(decayVis > 0.45 && decayVis < 0.75, `Expected smooth post-Echo hold, got ${decayVis}`);
  assert.ok(outCtx.echoStrength > 0.45, 'Decaying Echo should still preserve elevated echoStrength');
  assert.equal(outCtx.sonarHit, 0);

  // Rendering all 3 hazards during Echo contact across all 6 biomes succeeds with balanced context & zero mutation
  for (const biome of BIOMES) {
    outCtx.palette = {
      bgTop: biome.bgTop,
      bgBottom: biome.bgBottom,
      wall: biome.wallColor,
      accent: biome.accentColor,
      hazard: biome.hazardColor,
      current: biome.currentColor
    };
    for (const h of [
      { ...jelly, x: 520, y: 480, reveal: 1, alert: 1, telegraph: 0.16 },
      { ...sleeper, x: 720, y: 280, reveal: 1, awake: true, dashing: true },
      { ...coral, x: 920, y: 480, reveal: 1, triggered: true, telegraph: 0.1 }
    ] as HazardEntity[]) {
      const before = JSON.stringify(h);
      const vis = evaluateHazardVisualLighting(h, 720, 480, 900, pools.pulses.items, outCtx);
      const rec = createMock2DRecorder();
      drawHazard(rec.ctx, h, vis, outCtx);
      assert.equal(JSON.stringify(h), before);
      assert.equal(rec.stats.saveCount, rec.stats.restoreCount);
      assert.ok(rec.stats.drawOps >= 14);
    }
  }
});

test('UPPER VIEWPORT & LAYERING: keeps unknown hazards hidden near the top boundary at exact coordinates and draws sonar waves behind hazards', () => {
  const [jelly, sleeper, coral] = makeSampleHazards();
  const outCtx: MutableHazardRenderContext = {
    palette: undefined,
    time: 1.5,
    random: () => 0.5,
    echoStrength: 0,
    sonarHit: 0,
    pulseR: 72,
    pulseG: 240,
    pulseB: 255,
    topBandBoost: 0
  };

  // Near upper boundary (y = 28 in a 900px viewport)
  const topJelly: HazardEntity = { ...jelly, x: 540, y: 28, reveal: 0 };
  const topVis = evaluateHazardVisualLighting(topJelly, 720, 320, 900, [], outCtx);
  assert.ok(topVis <= 0.02, `Unknown top-boundary hazard beyond Amphi's light stays hidden until Echo, got ${topVis}`);
  assert.equal(outCtx.topBandBoost, 0, 'Top-band contrast assist never betrays an unrevealed creature');
  const revealedTop = evaluateHazardVisualLighting({ ...topJelly, reveal: 1 }, 720, 320, 900, [], outCtx);
  assert.ok(revealedTop > 0.9);
  assert.ok(outCtx.topBandBoost > 0.7, `Expected topBandBoost near top edge once revealed, got ${outCtx.topBandBoost}`);

  // Verify CanvasRenderer draws hazards at exact gameplay coordinates and AFTER sonar pulses
  const translateCoords: string[] = [];
  const strokeOrder: string[] = [];
  const mockCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    save() {},
    restore() {},
    scale() {},
    translate(x: number, y: number) {
      translateCoords.push(`${Math.round(x)},${Math.round(y)}`);
      strokeOrder.push(`translate:${Math.round(x)},${Math.round(y)}`);
    },
    rotate() {},
    fillRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    fill() {},
    stroke() {
      if (mockCtx.lineWidth === 16 || mockCtx.lineWidth === 26) {
        strokeOrder.push('sonar-ring');
      }
    },
    fillText() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    }
  };
  const ctx = mockCtx as unknown as CanvasRenderingContext2D;

  const canvas = {
    width: 1440,
    height: 900,
    style: { width: '1440px', height: '900px' },
    getContext: (t: string) => (t === '2d' ? ctx : null)
  } as unknown as HTMLCanvasElement;

  const renderer = createCanvasRenderer({ random: () => 0.5 });
  renderer.initialize(canvas);
  renderer.resize(1440, 900, 1);

  const pools = createEntityPools();
  const wave = pools.pulses.spawn(720, 306, 400, 310, 2.8, false, false, [72, 240, 255], () => 0.5);
  if (wave) wave.radius = 180;

  const base = BIOMES[2]; // Volcanic Rift
  const frame: CanvasRenderFrameState = {
    mode: 'playing',
    time: 6.0,
    trauma: 0,
    lives: 3,
    invulnTimer: 0,
    pendingGameOver: false,
    defeatTimer: 0,
    energy: 80,
    stealthStreak: 1,
    timeSincePulse: 0.4,
    player: createPlayerState(720, 306),
    slices: [],
    currents: [],
    gapBeacon: { x: 720, y: 500, reveal: 0 },
    plankton: [],
    hazards: [
      { ...topJelly, x: 540, y: 28, reveal: 0.3 },
      { ...sleeper, x: 720, y: 42, reveal: 1, awake: true },
      { ...coral, x: 1088, y: 36, side: 1, reveal: 0.3 }
    ],
    palette: {
      bgTop: base.bgTop,
      bgBottom: base.bgBottom,
      wall: base.wallColor,
      accent: base.accentColor,
      hazard: base.hazardColor,
      current: base.currentColor
    },
    snowParticles: [],
    pulses: pools.pulses.items,
    particles: pools.particles.items,
    floatingTexts: pools.texts.items,
    input: { charging: false, chargeRatio: 0 }
  };

  const before = JSON.stringify(frame);
  renderer.render(frame);
  assert.equal(JSON.stringify(frame), before, 'Renderer must not mutate frame or hazard coordinates');

  // Confirm exact gameplay coordinates were translated to for all 3 top-boundary hazards
  assert.ok(translateCoords.includes('540,28'), 'Jellyfish must draw at exact gameplay coordinate (540, 28)');
  assert.ok(translateCoords.includes('720,42'), 'Sleeper must draw at exact gameplay coordinate (720, 42)');
  assert.ok(translateCoords.includes('1088,36'), 'Coral must draw at exact gameplay coordinate (1088, 36)');

  // Confirm sonar wave draws BEFORE hazards, and Amphi Larva draws AFTER hazards
  const sonarIdx = strokeOrder.indexOf('sonar-ring');
  const firstHazardIdx = strokeOrder.indexOf('translate:540,28');
  const playerIdx = strokeOrder.indexOf('translate:720,306');
  assert.ok(sonarIdx >= 0, 'Sonar ring must be drawn');
  assert.ok(firstHazardIdx > sonarIdx, 'Hazards must render after sonar waves so rings do not obscure them');
  assert.ok(playerIdx > firstHazardIdx, 'Amphi Larva must render after hazards');

  renderer.dispose();
});
