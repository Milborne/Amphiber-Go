import { CONFIG } from '../../game/core/config';
import type { PlayerState } from '../../game/core/types';
import type { HazardEntity, PlanktonEntity } from '../../game/core/worldGen';
import type { PulseWaveEntry } from '../../game/entities/pools';
import type { GameMode } from '../../game/input/inputController';
import {
  FALLBACK_ART_PALETTE,
  blendRgbRgba,
  clamp01,
  clampRange,
  drawBiolumHalo,
  drawCartoonEye,
  drawCartoonStar,
  drawCheekBlush,
  drawSpiralEye,
  drawSweatDrop,
  drawWavingStrand,
  lerpScalar,
  rgbToRgba,
  safeColorTriple,
  traceEllipsePath,
  type BiomeArtPalette,
  type ColorTriple
} from './artPrimitives';

export type AmphiExpressionId =
  | 'curious'
  | 'puffing'
  | 'ping_pop'
  | 'smug_stealth'
  | 'startled'
  | 'bonked'
  | 'blind_nervous';

export const AMPHI_EXPRESSIONS: readonly AmphiExpressionId[] = Object.freeze([
  'curious',
  'puffing',
  'ping_pop',
  'smug_stealth',
  'startled',
  'bonked',
  'blind_nervous'
]);

/**
 * Minimal read-only frame slice needed to derive and render Amphi Larva.
 * Compatible with `CanvasRenderFrameState` and safe when optional fields are omitted.
 */
export interface AmphiRenderInput {
  readonly mode?: GameMode;
  readonly time?: number;
  readonly invulnTimer?: number;
  readonly pendingGameOver?: boolean;
  readonly defeatTimer?: number;
  readonly energy?: number;
  readonly stealthStreak?: number;
  readonly timeSincePulse?: number;
  readonly player: Readonly<PlayerState>;
  readonly palette?: BiomeArtPalette;
  readonly input?: {
    readonly charging?: boolean;
    readonly chargeRatio?: number;
  };
  readonly hazards?: readonly Readonly<HazardEntity>[];
  readonly plankton?: readonly Readonly<PlanktonEntity>[];
  readonly pulses?: readonly Readonly<PulseWaveEntry>[];
  /** Evolution form (adds shell / fins) and cosmetic overrides. */
  readonly evolution?: 'larva' | 'nautilus' | 'phantom';
  readonly bodyTint?: ColorTriple;
  readonly hat?: string;
}

const EVOLUTION_TINTS: Record<string, ColorTriple> = {
  larva: [96, 242, 255],
  nautilus: [255, 200, 132],
  phantom: [196, 150, 255]
};

/**
 * Pre-allocated visual smoothing state owned by `CanvasRenderer`.
 * Stores ONLY scalar animation blends (zero references to simulation frames or entities)
 * so expressions transition fluidly with zero per-frame allocations.
 */
export interface AmphiVisualState {
  lastTime: number;
  initialized: boolean;
  expression: AmphiExpressionId;
  cheekPuff: number;
  eyeScale: number;
  mouthPop: number;
  smugBlend: number;
  startledBlend: number;
  bonkBlend: number;
  blindBlend: number;
  gazeX: number;
  gazeY: number;
}

export function createAmphiVisualState(): AmphiVisualState {
  return {
    lastTime: 0,
    initialized: false,
    expression: 'curious',
    cheekPuff: 0,
    eyeScale: 1,
    mouthPop: 0,
    smugBlend: 0,
    startledBlend: 0,
    bonkBlend: 0,
    blindBlend: 0,
    gazeX: 0,
    gazeY: 0.25
  };
}

// Static base color tuples for Amphi Larva (zero per-frame array allocations).
const AMPHI_BODY_CORE: ColorTriple = [96, 242, 255];
const AMPHI_BODY_DEEP: ColorTriple = [26, 152, 198];
const AMPHI_BODY_HIT: ColorTriple = [255, 114, 146];
const AMPHI_BODY_HIT_DEEP: ColorTriple = [192, 54, 96];
const AMPHI_BODY_BLIND: ColorTriple = [110, 176, 198];
const AMPHI_OUTLINE: ColorTriple = [6, 26, 44];
const AMPHI_CHEEK_WARM: ColorTriple = [255, 134, 186];
const AMPHI_CHEEK_PUFF: ColorTriple = [226, 128, 255];
const AMPHI_STEALTH_GLOW: ColorTriple = [255, 224, 124];
const AMPHI_RIM_BRIGHT: ColorTriple = [208, 254, 255];

const PING_POP_WINDOW_SEC = 0.32;
const PING_POP_PULSE_RADIUS_MAX = 68;
const PING_POP_PULSE_DIST_MAX = 52;
const BONK_INVULN_THRESHOLD_SEC = 0.75;
const STARTLED_JELLY_DIST = 155;
const STARTLED_SLEEPER_DIST = 195;
const STARTLED_CORAL_DIST = 175;
const STARTLED_ANY_CLOSE_DIST = 82;
const PLANKTON_GAZE_DIST = 210;

// Reusable internal scratch target for threat/gaze lookup (zero per-frame allocations).
const gazeScratch = {
  foundThreat: false,
  threatX: 0,
  threatY: 0,
  gazeX: 0,
  gazeY: 0.25
};

/**
 * Inspects existing hazards, plankton, and velocity to determine whether a nearby
 * danger should startle Amphi and where Amphi's pupils should glance.
 * Strictly read-only: never mutates input collections and allocates zero objects.
 */
function analyzeNearbyContext(frame: AmphiRenderInput): void {
  const player = frame.player;
  const px = Number.isFinite(player.x) ? player.x : 0;
  const py = Number.isFinite(player.y) ? player.y : 0;
  const mode = frame.mode ?? 'playing';

  gazeScratch.foundThreat = false;
  gazeScratch.threatX = 0;
  gazeScratch.threatY = 0;

  let nearestThreatDist = Infinity;
  const hazards = frame.hazards;
  if (mode === 'playing' && hazards && hazards.length > 0) {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!h) continue;
      const dx = h.x - px;
      const dy = h.y - py;
      const dist = Math.hypot(dx, dy);
      if (dist > STARTLED_SLEEPER_DIST) continue;

      const visibleEnough = h.reveal > 0.08 || dist < 90;
      if (!visibleEnough) continue;

      let isThreat = dist <= STARTLED_ANY_CLOSE_DIST;
      if (!isThreat && h.type === 'jellyfish') {
        isThreat = (h.alert > 0.1 || h.telegraph > 0) && dist <= STARTLED_JELLY_DIST;
      } else if (!isThreat && h.type === 'sleeper') {
        isThreat = h.awake && (h.telegraph > 0 || h.dashing) && dist <= STARTLED_SLEEPER_DIST;
      } else if (!isThreat && h.type === 'coral') {
        isThreat = h.triggered && dist <= STARTLED_CORAL_DIST;
      }

      if (isThreat && dist < nearestThreatDist) {
        nearestThreatDist = dist;
        gazeScratch.foundThreat = true;
        gazeScratch.threatX = dx;
        gazeScratch.threatY = dy;
      }
    }
  }

  // Convert world look vector into Amphi's local rotated frame
  const angle = Number.isFinite(player.angle) ? player.angle : Math.PI * 0.5;
  const rot = angle - Math.PI * 0.5;
  const cosR = Math.cos(-rot);
  const sinR = Math.sin(-rot);

  if (gazeScratch.foundThreat) {
    const d = Math.max(1, nearestThreatDist);
    const wx = gazeScratch.threatX / d;
    const wy = gazeScratch.threatY / d;
    gazeScratch.gazeX = clampRange(wx * cosR - wy * sinR, -1, 1);
    gazeScratch.gazeY = clampRange(wx * sinR + wy * cosR, -1, 1);
    return;
  }

  // Otherwise glance gently toward nearest visible uncollected plankton
  const plankton = frame.plankton;
  let bestPlanktonDist = PLANKTON_GAZE_DIST;
  let lookWorldX = 0;
  let lookWorldY = 0;
  let foundPlankton = false;

  if (mode === 'playing' && plankton && plankton.length > 0) {
    for (let i = 0; i < plankton.length; i++) {
      const p = plankton[i];
      if (!p || p.collected) continue;
      const dx = p.x - px;
      const dy = p.y - py;
      const dist = Math.hypot(dx, dy);
      if (dist < bestPlanktonDist && (p.reveal > 0.12 || dist < 110)) {
        bestPlanktonDist = dist;
        lookWorldX = dx / Math.max(1, dist);
        lookWorldY = dy / Math.max(1, dist);
        foundPlankton = true;
      }
    }
  }

  if (foundPlankton) {
    gazeScratch.gazeX = clampRange((lookWorldX * cosR - lookWorldY * sinR) * 0.85, -0.85, 0.85);
    gazeScratch.gazeY = clampRange((lookWorldX * sinR + lookWorldY * cosR) * 0.85, -0.75, 0.85);
    return;
  }

  // Fallback subtle gaze in movement direction
  const vx = Number.isFinite(player.vx) ? player.vx : 0;
  const vy = Number.isFinite(player.vy) ? player.vy : 0;
  const velX = clampRange(vx / 220, -0.65, 0.65);
  const velY = clampRange(0.22 + vy / 260, -0.45, 0.65);
  gazeScratch.gazeX = velX;
  gazeScratch.gazeY = velY;
}

/**
 * Detects whether a fresh player/title sonar pulse has just been emitted near Amphi.
 */
function hasFreshLocalPulse(frame: AmphiRenderInput): boolean {
  const mode = frame.mode ?? 'playing';
  if (
    mode === 'playing' &&
    typeof frame.timeSincePulse === 'number' &&
    Number.isFinite(frame.timeSincePulse) &&
    frame.timeSincePulse >= 0 &&
    frame.timeSincePulse < PING_POP_WINDOW_SEC
  ) {
    return true;
  }

  const pulses = frame.pulses;
  if (!pulses || pulses.length === 0) return false;
  const px = Number.isFinite(frame.player.x) ? frame.player.x : 0;
  const py = Number.isFinite(frame.player.y) ? frame.player.y : 0;

  for (let i = 0; i < pulses.length; i++) {
    const w = pulses[i];
    if (!w || !w.active || w.isCoral) continue;
    if (w.radius < PING_POP_PULSE_RADIUS_MAX) {
      const dist = Math.hypot(w.x - px, w.y - py);
      if (dist <= PING_POP_PULSE_DIST_MAX) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pure expression resolver using strictly existing engine / render-frame state.
 * Priority order ensures dramatic combat/sonar feedback reads clearly over ambient states.
 */
export function resolveAmphiExpression(frame: AmphiRenderInput): AmphiExpressionId {
  const mode = frame.mode ?? 'playing';
  const player = frame.player;
  const hitFlash = Number.isFinite(player.hitFlash) ? player.hitFlash : 0;
  const invuln = typeof frame.invulnTimer === 'number' && Number.isFinite(frame.invulnTimer)
    ? frame.invulnTimer
    : 0;
  const defeatActive = Boolean(
    frame.pendingGameOver &&
      typeof frame.defeatTimer === 'number' &&
      frame.defeatTimer > 0
  );

  // 1. Dizzy Bonk — damage or collision reaction
  if (hitFlash > 0 || invuln > BONK_INVULN_THRESHOLD_SEC || defeatActive) {
    return 'bonked';
  }

  // 2. Ping-Pop — immediate sonar pulse release reaction
  if (hasFreshLocalPulse(frame)) {
    return 'ping_pop';
  }

  // 3. Puffing Cheeks — actively charging sonar
  if (mode === 'playing' && Boolean(frame.input && frame.input.charging)) {
    return 'puffing';
  }

  // 4. Startled — nearby threatening hazard
  analyzeNearbyContext(frame);
  if (mode === 'playing' && gazeScratch.foundThreat) {
    return 'startled';
  }

  // 5. Blind-Nervous — low energy below sonar threshold
  if (
    mode === 'playing' &&
    typeof frame.energy === 'number' &&
    Number.isFinite(frame.energy) &&
    frame.energy < CONFIG.MIN_PULSE_ENERGY
  ) {
    return 'blind_nervous';
  }

  // 6. Smug Stealth — active silent collection streak
  if (
    mode === 'playing' &&
    typeof frame.stealthStreak === 'number' &&
    Number.isFinite(frame.stealthStreak) &&
    frame.stealthStreak >= 2
  ) {
    return 'smug_stealth';
  }

  // 7. Curious — default exploration & title state
  return 'curious';
}

/**
 * Smoothly updates the pre-allocated scalar visual blend state for fluid transitions.
 */
function updateVisualState(
  vs: AmphiVisualState,
  expression: AmphiExpressionId,
  chargeRatio: number,
  time: number
): void {
  const rawDt = vs.initialized ? time - vs.lastTime : 0;
  const snap = !vs.initialized || !Number.isFinite(rawDt) || rawDt < 0 || rawDt > 0.25;
  const dt = snap ? 1 : rawDt;
  const fastRate = snap ? 1 : 1 - Math.exp(-16 * dt);
  const smoothRate = snap ? 1 : 1 - Math.exp(-10 * dt);

  vs.lastTime = time;
  vs.initialized = true;
  vs.expression = expression;

  const targetCheekPuff = expression === 'puffing' ? 0.35 + clamp01(chargeRatio) * 0.65 : 0;
  const targetEyeScale =
    expression === 'ping_pop'
      ? 1.16
      : expression === 'startled'
        ? 1.14
        : expression === 'puffing'
          ? 0.92
          : 1.0;
  const targetMouthPop = expression === 'ping_pop' ? 1 : 0;
  const targetSmug = expression === 'smug_stealth' ? 1 : 0;
  const targetStartled = expression === 'startled' ? 1 : 0;
  const targetBonk = expression === 'bonked' ? 1 : 0;
  const targetBlind = expression === 'blind_nervous' ? 1 : 0;

  vs.cheekPuff = lerpScalar(vs.cheekPuff, targetCheekPuff, fastRate);
  vs.eyeScale = lerpScalar(vs.eyeScale, targetEyeScale, fastRate);
  vs.mouthPop = lerpScalar(vs.mouthPop, targetMouthPop, fastRate);
  vs.smugBlend = lerpScalar(vs.smugBlend, targetSmug, smoothRate);
  vs.startledBlend = lerpScalar(vs.startledBlend, targetStartled, fastRate);
  vs.bonkBlend = lerpScalar(vs.bonkBlend, targetBonk, fastRate);
  vs.blindBlend = lerpScalar(vs.blindBlend, targetBlind, smoothRate);
  vs.gazeX = lerpScalar(vs.gazeX, gazeScratch.gazeX, smoothRate);
  vs.gazeY = lerpScalar(vs.gazeY, gazeScratch.gazeY, smoothRate);
}

// Stateless fallback scratch object used only when caller omits `visualState` (e.g. unit tests).
const statelessVisualScratch: AmphiVisualState = createAmphiVisualState();

/**
 * Renders Amphi Larva (starter character) in world space with expressive cartoon silhouette,
 * waving cilia, fluttering gill-frills, asymmetric glossy eyes, and 7 smooth expression states.
 *
 * Preserves exact position, rotation, squash-and-stretch, and 11px gameplay collision footprint.
 */
export function drawAmphiLarva(
  ctx: CanvasRenderingContext2D,
  frame: AmphiRenderInput,
  visualState?: AmphiVisualState,
  expressionOverride?: AmphiExpressionId
): AmphiExpressionId {
  const player = frame.player;
  if (!player) return 'curious';

  const mode = frame.mode ?? 'playing';
  const time = typeof frame.time === 'number' && Number.isFinite(frame.time) ? frame.time : 0;
  const invulnTimer =
    typeof frame.invulnTimer === 'number' && Number.isFinite(frame.invulnTimer)
      ? frame.invulnTimer
      : 0;
  const hitFlash = Number.isFinite(player.hitFlash) ? player.hitFlash : 0;
  const charging = Boolean(frame.input && frame.input.charging);
  const chargeRatio = clamp01(
    frame.input && typeof frame.input.chargeRatio === 'number' ? frame.input.chargeRatio : 0
  );

  // Resolve expression & gaze (strictly read-only)
  analyzeNearbyContext(frame);
  const expression = expressionOverride ?? resolveAmphiExpression(frame);

  const vs = visualState ?? statelessVisualScratch;
  if (!visualState) {
    vs.initialized = false;
  }
  updateVisualState(vs, expression, chargeRatio, time);

  const accentColor = safeColorTriple(frame.palette?.accent, FALLBACK_ART_PALETTE.accent);
  const bodyCore: ColorTriple = frame.bodyTint ?? EVOLUTION_TINTS[frame.evolution ?? 'larva'] ?? AMPHI_BODY_CORE;
  const px = Number.isFinite(player.x) ? player.x : 0;
  const py = Number.isFinite(player.y) ? player.y : 0;
  const angle = Number.isFinite(player.angle) ? player.angle : Math.PI * 0.5;
  const squashX = Number.isFinite(player.squashX) && player.squashX > 0 ? player.squashX : 1;
  const squashY = Number.isFinite(player.squashY) && player.squashY > 0 ? player.squashY : 1;

  const blinkOff = invulnTimer > 0 && Math.floor(time * 18) % 2 === 0;
  const bodyAlpha = blinkOff ? 0.52 : 1.0;

  ctx.save();
  ctx.translate(px, py);

  // 1. Existing sonar charge progress ring (kept crisp & concentric around Amphi)
  if (charging && mode === 'playing') {
    const ringR = 21 + chargeRatio * 14;
    ctx.strokeStyle = `rgba(240, 118, 255, ${(0.38 + chargeRatio * 0.54).toFixed(3)})`;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * chargeRatio);
    ctx.stroke();
  }

  // 2. Restrained bioluminescent ambient aura (dimmed subtly when blind/low-energy)
  const blindDim = 1 - vs.blindBlend * 0.42;
  const auraR = (50 + (charging ? chargeRatio * 18 : 0)) * (0.86 + 0.14 * blindDim);
  const auraRgb: ColorTriple =
    hitFlash > 0
      ? AMPHI_BODY_HIT
      : vs.smugBlend > 0.5
        ? AMPHI_STEALTH_GLOW
        : bodyCore;
  drawBiolumHalo(
    ctx,
    0,
    0,
    3,
    auraR,
    auraRgb,
    (blinkOff ? 0.2 : 0.34) * blindDim,
    (blinkOff ? 0.06 : 0.11) * blindDim
  );

  // 3. Apply player orientation, squash-stretch, and subtle cartoon expression recoil
  const bonkWobble = vs.bonkBlend > 0.02 ? Math.sin(time * 24) * 0.14 * vs.bonkBlend : 0;
  const puffScaleX = 1 + vs.cheekPuff * 0.13;
  const puffScaleY = 1 - vs.cheekPuff * 0.08;
  const popScale = 1 + vs.mouthPop * 0.06;

  ctx.rotate(angle - Math.PI * 0.5 + bonkWobble);
  ctx.scale(squashX * puffScaleX * popScale, squashY * puffScaleY * popScale);
  if (blinkOff) {
    ctx.globalAlpha = 0.58;
  }

  // 4. Characteristic twin waving cilia (trailing behind crown at -y) with crisp outline backing
  const ciliaSpeed = 9.5 + vs.cheekPuff * 6 + vs.startledBlend * 7 - vs.blindBlend * 3.5;
  const ciliaAmp = 3.4 + vs.startledBlend * 1.4 - vs.blindBlend * 1.0;
  const velDrag = clampRange((Number.isFinite(player.vx) ? player.vx : 0) * 0.012, -3.5, 3.5);
  const waveL = Math.sin(time * ciliaSpeed) * ciliaAmp - velDrag;
  const waveR = Math.sin(time * ciliaSpeed + 1.15) * ciliaAmp - velDrag;
  const ciliaLift = vs.mouthPop * 2.4 + vs.startledBlend * 2.0;

  const outlineStr = rgbToRgba(AMPHI_OUTLINE, 0.96);
  const ciliaStroke =
    hitFlash > 0
      ? rgbToRgba(AMPHI_BODY_HIT, 0.92)
      : blendRgbRgba(bodyCore, accentColor, 0.35, 0.9 * blindDim + 0.1);
  const ciliaTip =
    hitFlash > 0
      ? 'rgba(255,214,224,0.96)'
      : blendRgbRgba(AMPHI_RIM_BRIGHT, accentColor, 0.25, 0.98);

  // Subtle dark ink outline backing so cilia stay readable even across bright sonar waves
  drawWavingStrand(
    ctx,
    -4.2,
    -9.2,
    -8.4 + waveL * 0.55,
    -15.5 - ciliaLift * 0.5,
    -4.4 + waveL,
    -22.2 - ciliaLift,
    3.6,
    outlineStr,
    2.6,
    outlineStr
  );
  drawWavingStrand(
    ctx,
    4.2,
    -9.2,
    8.4 + waveR * 0.55,
    -15.5 - ciliaLift * 0.5,
    4.4 + waveR,
    -22.2 - ciliaLift,
    3.6,
    outlineStr,
    2.6,
    outlineStr
  );

  drawWavingStrand(
    ctx,
    -4.2,
    -9.2,
    -8.4 + waveL * 0.55,
    -15.5 - ciliaLift * 0.5,
    -4.4 + waveL,
    -22.2 - ciliaLift,
    2.0,
    ciliaStroke,
    1.8,
    ciliaTip
  );
  drawWavingStrand(
    ctx,
    4.2,
    -9.2,
    8.4 + waveR * 0.55,
    -15.5 - ciliaLift * 0.5,
    4.4 + waveR,
    -22.2 - ciliaLift,
    2.0,
    ciliaStroke,
    1.8,
    ciliaTip
  );

  // 5. Cute translucent dual-lobed amphibian gill-frills & stubby paddle flippers
  const gillFlutter = Math.sin(time * 7.5) * 1.1 + vs.startledBlend * 2.2 + vs.mouthPop * 1.8;
  const gillFill =
    hitFlash > 0
      ? 'rgba(255,146,174,0.86)'
      : blendRgbRgba(bodyCore, accentColor, 0.44, 0.82 * blindDim + 0.14);

  ctx.fillStyle = gillFill;
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 1.45;
  ctx.lineJoin = 'round';

  // Left organic dual-frond gill-frill
  ctx.beginPath();
  ctx.moveTo(-8.2, -5.6);
  ctx.bezierCurveTo(-13.8 - gillFlutter * 0.6, -9.8 - gillFlutter * 0.3, -15.4 - gillFlutter * 0.6, -5.2, -11.4 - gillFlutter * 0.25, -3.4);
  ctx.bezierCurveTo(-15.2 - gillFlutter * 0.5, -2.4, -14.6 - gillFlutter * 0.4, 1.4, -9.6, 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Right organic dual-frond gill-frill
  ctx.beginPath();
  ctx.moveTo(8.2, -5.6);
  ctx.bezierCurveTo(13.8 + gillFlutter * 0.6, -9.8 - gillFlutter * 0.3, 15.4 + gillFlutter * 0.6, -5.2, 11.4 + gillFlutter * 0.25, -3.4);
  ctx.bezierCurveTo(15.2 + gillFlutter * 0.5, -2.4, 14.6 + gillFlutter * 0.4, 1.4, 9.6, 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tiny paddling lower side flippers (tucked close to 11px hitbox)
  const flipperBob = Math.sin(time * 8.2) * 1.0;
  ctx.beginPath();
  ctx.moveTo(-9.5, 4.2);
  ctx.quadraticCurveTo(-13.4, 6.2 + flipperBob, -9.2, 8.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(9.5, 4.2);
  ctx.quadraticCurveTo(13.4, 6.2 - flipperBob, 9.2, 8.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 6. Main Amphi Larva body silhouette (distinctive plump sea-critter within ~11.5px radius)
  const bodyGrad = ctx.createRadialGradient(-2.4, -2.5, 1.8, 0, 2, 15.5);
  if (hitFlash > 0) {
    bodyGrad.addColorStop(0, 'rgba(255,214,224,0.96)');
    bodyGrad.addColorStop(0.55, rgbToRgba(AMPHI_BODY_HIT, 0.9));
    bodyGrad.addColorStop(1, rgbToRgba(AMPHI_BODY_HIT_DEEP, 0.92));
  } else if (vs.blindBlend > 0.5) {
    bodyGrad.addColorStop(0, 'rgba(176,222,236,0.9)');
    bodyGrad.addColorStop(0.55, rgbToRgba(AMPHI_BODY_BLIND, 0.88));
    bodyGrad.addColorStop(1, 'rgba(24,72,102,0.94)');
  } else {
    bodyGrad.addColorStop(0, blendRgbRgba(AMPHI_RIM_BRIGHT, accentColor, 0.18, 0.96));
    bodyGrad.addColorStop(0.48, blendRgbRgba(bodyCore, accentColor, 0.16, 0.9));
    bodyGrad.addColorStop(1, rgbToRgba(AMPHI_BODY_DEEP, 0.94));
  }

  const cheekBulge = vs.cheekPuff * 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -11.4);
  ctx.bezierCurveTo(6.8, -11.4, 10.6, -6.2, 10.8 + cheekBulge * 0.35, 0.4);
  ctx.bezierCurveTo(11.6 + cheekBulge, 6.6, 7.6 + cheekBulge * 0.5, 12.6, 0, 12.8);
  ctx.bezierCurveTo(-(7.6 + cheekBulge * 0.5), 12.6, -(11.6 + cheekBulge), 6.6, -(10.8 + cheekBulge * 0.35), 0.4);
  ctx.bezierCurveTo(-10.6, -6.2, -6.8, -11.4, 0, -11.4);
  ctx.closePath();

  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Subtle internal bioluminescent belly glow (warm gold-mint shimmer on smug stealth!)
  const bellyGrad = ctx.createRadialGradient(0, 4.2, 0.8, 0, 4.2, 7.5);
  if (vs.smugBlend > 0.35) {
    bellyGrad.addColorStop(0, rgbToRgba(AMPHI_STEALTH_GLOW, 0.42 * vs.smugBlend));
    bellyGrad.addColorStop(1, rgbToRgba(AMPHI_STEALTH_GLOW, 0));
  } else {
    bellyGrad.addColorStop(0, blendRgbRgba(AMPHI_RIM_BRIGHT, accentColor, 0.25, 0.34 * blindDim));
    bellyGrad.addColorStop(1, 'rgba(200,255,255,0)');
  }
  ctx.fillStyle = bellyGrad;
  ctx.beginPath();
  ctx.arc(0, 4.2, 7.5, 0, Math.PI * 2);
  ctx.fill();

  // Inner translucent rim highlight along crown for storybook depth
  ctx.strokeStyle =
    hitFlash > 0
      ? 'rgba(255,222,232,0.75)'
      : blendRgbRgba(AMPHI_RIM_BRIGHT, accentColor, 0.2, 0.68 * blindDim + 0.14);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-6.2, -7.2);
  ctx.quadraticCurveTo(0, -10.2, 6.2, -7.2);
  ctx.stroke();

  // Thick, crisp dark outer cartoon ink outline
  ctx.beginPath();
  ctx.moveTo(0, -11.4);
  ctx.bezierCurveTo(6.8, -11.4, 10.6, -6.2, 10.8 + cheekBulge * 0.35, 0.4);
  ctx.bezierCurveTo(11.6 + cheekBulge, 6.6, 7.6 + cheekBulge * 0.5, 12.6, 0, 12.8);
  ctx.bezierCurveTo(-(7.6 + cheekBulge * 0.5), 12.6, -(11.6 + cheekBulge), 6.6, -(10.8 + cheekBulge * 0.35), 0.4);
  ctx.bezierCurveTo(-10.6, -6.2, -6.8, -11.4, 0, -11.4);
  ctx.closePath();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 2.15;
  ctx.stroke();

  // 7. Expressive Cheek Blush (inflates prominently during Puffing Cheeks!)
  const blushRx = 2.3 + vs.cheekPuff * 2.2;
  const blushRy = 1.45 + vs.cheekPuff * 1.45;
  const blushAlpha = 0.28 + vs.cheekPuff * 0.48 + vs.bonkBlend * 0.24 + vs.smugBlend * 0.16;
  const blushStyle =
    vs.cheekPuff > 0.2
      ? blendRgbRgba(AMPHI_CHEEK_WARM, AMPHI_CHEEK_PUFF, vs.cheekPuff, blushAlpha)
      : rgbToRgba(AMPHI_CHEEK_WARM, blushAlpha);
  drawCheekBlush(ctx, -7.2 - vs.cheekPuff * 1.1, 5.5, blushRx, blushRy, blushStyle);
  drawCheekBlush(ctx, 7.2 + vs.cheekPuff * 1.1, 5.5, blushRx, blushRy, blushStyle);

  // 8. Large Oversized Slightly Asymmetrical Eyes (emotional anchor!)
  const leftEyeX = -4.65;
  const leftEyeY = 1.25;
  const rightEyeX = 4.45;
  const rightEyeY = 0.85;
  const leftRx = 4.05 * vs.eyeScale;
  const leftRy = 4.45 * vs.eyeScale;
  const rightRx = 3.55 * vs.eyeScale;
  const rightRy = 3.95 * vs.eyeScale;

  const irisColor = blendRgbRgba([38, 178, 224], accentColor, 0.25, 0.9);
  const lidColor =
    hitFlash > 0
      ? rgbToRgba(AMPHI_BODY_HIT, 0.95)
      : vs.blindBlend > 0.5
        ? rgbToRgba(AMPHI_BODY_BLIND, 0.95)
        : blendRgbRgba(bodyCore, accentColor, 0.18, 0.95);

  // Subtle natural blink in curious mode (deterministic on `time`, zero timers)
  const blinkCycle = ((time % 4.1) + 4.1) % 4.1;
  const naturalBlink =
    expression === 'curious' && blinkCycle > 3.96 ? 1 : 0;

  if (vs.bonkBlend > 0.5) {
    // Dizzy Bonk: counter-rotating spiral eyes!
    drawSpiralEye(ctx, leftEyeX, leftEyeY, 3.85, time * 8.5, outlineStr, bodyAlpha);
    drawSpiralEye(ctx, rightEyeX, rightEyeY, 3.45, -time * 8.5, outlineStr, bodyAlpha);
  } else if (vs.cheekPuff > 0.45) {
    // Puffing Cheeks: playful concentrated squint (one tight '>' squint, one focused half-squint)
    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Left tight cartoon '>' squint + concentrated brow
    ctx.beginPath();
    ctx.moveTo(leftEyeX - 2.9, leftEyeY - 1.9);
    ctx.lineTo(leftEyeX + 1.8, leftEyeY + 0.1);
    ctx.lineTo(leftEyeX - 2.6, leftEyeY + 2.1);
    ctx.moveTo(leftEyeX - 2.4, leftEyeY - 3.9);
    ctx.lineTo(leftEyeX + 2.0, leftEyeY - 2.7);
    ctx.stroke();

    // Right focused narrowed eye with lower cheek push
    drawCartoonEye(
      ctx,
      rightEyeX,
      rightEyeY,
      rightRx,
      rightRy,
      vs.gazeX * 0.4,
      0.1,
      0.52,
      0.32,
      0.34 * vs.cheekPuff,
      outlineStr,
      irisColor,
      lidColor,
      bodyAlpha
    );
  } else {
    // Curious, Ping-Pop, Smug Stealth, Startled, or Blind-Nervous
    const nervousDart = vs.blindBlend > 0.25 ? Math.sin(time * 5.4) * 0.85 * vs.blindBlend : 0;
    const finalGazeX = clampRange(vs.gazeX * (1 - vs.blindBlend) + nervousDart, -1, 1);
    const finalGazeY = vs.blindBlend > 0.25 ? -0.1 * vs.blindBlend : vs.gazeY;

    const pupilScale =
      vs.startledBlend > 0.4
        ? 0.28
        : vs.blindBlend > 0.4
          ? 0.36
          : vs.mouthPop > 0.4
            ? 0.54
            : 0.48;

    const lidTopLeft =
      naturalBlink > 0
        ? 0.95
        : clampRange(vs.smugBlend * 0.48 + vs.blindBlend * 0.32, 0, 0.95);
    const lidTopRight =
      naturalBlink > 0
        ? 0.95
        : clampRange(vs.smugBlend * 0.38 + vs.blindBlend * 0.36, 0, 0.95);
    const lidBot = clampRange(vs.blindBlend * 0.26 + vs.cheekPuff * 0.3, 0, 0.6);

    drawCartoonEye(
      ctx,
      leftEyeX,
      leftEyeY,
      leftRx,
      leftRy,
      finalGazeX,
      finalGazeY,
      pupilScale,
      lidTopLeft,
      lidBot,
      outlineStr,
      irisColor,
      lidColor,
      bodyAlpha
    );
    drawCartoonEye(
      ctx,
      rightEyeX,
      rightEyeY,
      rightRx,
      rightRy,
      finalGazeX,
      finalGazeY,
      pupilScale,
      lidTopRight,
      lidBot,
      outlineStr,
      irisColor,
      lidColor,
      bodyAlpha
    );

    // Expressive micro-eyebrows for Startled, Smug Stealth, or Blind-Nervous
    if (vs.startledBlend > 0.35) {
      ctx.strokeStyle = outlineStr;
      ctx.lineWidth = 1.45;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(leftEyeX - 2.6, leftEyeY - leftRy - 1.3);
      ctx.quadraticCurveTo(leftEyeX, leftEyeY - leftRy - 2.8, leftEyeX + 2.4, leftEyeY - leftRy - 1.2);
      ctx.moveTo(rightEyeX - 2.2, rightEyeY - rightRy - 1.2);
      ctx.quadraticCurveTo(rightEyeX, rightEyeY - rightRy - 2.6, rightEyeX + 2.4, rightEyeY - rightRy - 1.3);
      ctx.stroke();
    } else if (vs.smugBlend > 0.35) {
      // One sly arched brow!
      ctx.strokeStyle = outlineStr;
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rightEyeX - 2.4, rightEyeY - rightRy - 0.6);
      ctx.quadraticCurveTo(rightEyeX + 0.3, rightEyeY - rightRy - 2.1, rightEyeX + 2.6, rightEyeY - rightRy - 0.5);
      ctx.stroke();
    } else if (vs.blindBlend > 0.35) {
      // Worried slanted inner brows
      ctx.strokeStyle = outlineStr;
      ctx.lineWidth = 1.35;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(leftEyeX - 2.6, leftEyeY - leftRy - 0.2);
      ctx.lineTo(leftEyeX + 2.1, leftEyeY - leftRy - 1.5);
      ctx.moveTo(rightEyeX - 2.1, rightEyeY - rightRy - 1.5);
      ctx.lineTo(rightEyeX + 2.5, rightEyeY - rightRy - 0.2);
      ctx.stroke();
    }
  }

  // 9. Small Expressive Cartoon Mouth (below eyes at y ≈ +7.6)
  drawAmphiMouth(ctx, vs, outlineStr, time);

  // 10. Secondary Expression Accents (Sweat drop / Dizzy Stars — restrained & clean)
  if (vs.bonkBlend > 0.35) {
    // 2 tiny golden stars orbiting above crown
    const orbitA = time * 4.4;
    const sx1 = Math.cos(orbitA) * 9.5;
    const sy1 = -13.5 + Math.sin(orbitA) * 2.6;
    const sx2 = Math.cos(orbitA + Math.PI) * 9.5;
    const sy2 = -13.5 + Math.sin(orbitA + Math.PI) * 2.6;
    drawCartoonStar(ctx, sx1, sy1, 3.2, 1.3, orbitA, '#ffe87a', outlineStr);
    drawCartoonStar(ctx, sx2, sy2, 2.5, 1.0, -orbitA, '#fff5b8', outlineStr);
  } else if (vs.startledBlend > 0.35 || vs.blindBlend > 0.35) {
    const dropAlpha = Math.max(vs.startledBlend, vs.blindBlend);
    const dropBob = Math.sin(time * 7) * 0.9;
    drawSweatDrop(ctx, 10.6, -5.2 + dropBob, 0.9, dropAlpha);
  }

  // 11. Evolution features & cosmetic hat
  drawEvolutionFeatures(ctx, frame.evolution ?? 'larva', bodyCore, outlineStr, time);
  if (frame.hat && frame.hat !== 'hat_none') drawHat(ctx, frame.hat, outlineStr, time);

  ctx.restore();
  return expression;
}

function drawEvolutionFeatures(
  ctx: CanvasRenderingContext2D,
  evolution: string,
  core: ColorTriple,
  outline: string,
  time: number
): void {
  if (evolution === 'nautilus') {
    // Spiral nacre shell on the crown
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.6;
    ctx.fillStyle = 'rgba(255,226,180,0.92)';
    ctx.beginPath();
    ctx.arc(0, -12, 7.5, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,120,70,0.9)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const a = Math.PI + (i / 18) * Math.PI * 1.6;
      const r = 6.5 * (1 - i / 24);
      const x = Math.cos(a) * r;
      const y = -12.5 + Math.sin(a) * r * 0.8;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (evolution === 'phantom') {
    // Wispy translucent side fins
    for (const side of [-1, 1]) {
      const flap = Math.sin(time * 7 + side) * 3;
      ctx.fillStyle = `rgba(${core[0]},${core[1]},${core[2]},0.42)`;
      ctx.beginPath();
      ctx.moveTo(side * 9, -2);
      ctx.quadraticCurveTo(side * 22, -8 + flap, side * 20, 6 + flap);
      ctx.quadraticCurveTo(side * 14, 4, side * 9, 4);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** Cosmetic hats drawn on Amphi's crown (procedural, no raster assets). */
export function drawHat(ctx: CanvasRenderingContext2D, hat: string, outline: string, time: number): void {
  ctx.save();
  ctx.translate(0, -14);
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.3;
  switch (hat) {
    case 'hat_coral_crown':
      ctx.fillStyle = '#ff8fb1';
      ctx.beginPath();
      ctx.moveTo(-7, 2);
      for (let i = 0; i < 5; i++) ctx.lineTo(-7 + i * 3.5 + 1.75, -5 - (i % 2) * 2);
      ctx.lineTo(7, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'hat_snorkel':
      ctx.fillStyle = '#ffd970';
      ctx.fillRect(5, -10, 3, 12);
      ctx.strokeRect(5, -10, 3, 12);
      break;
    case 'hat_kelp_bow':
      ctx.fillStyle = '#7dff9e';
      ctx.beginPath();
      ctx.ellipse(-4, 0, 4, 2.6, -0.4, 0, Math.PI * 2);
      ctx.ellipse(4, 0, 4, 2.6, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'hat_captain':
      ctx.fillStyle = '#1d3b6b';
      ctx.fillRect(-7, -4, 14, 5);
      ctx.strokeRect(-7, -4, 14, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-8, 0, 16, 2);
      break;
    case 'hat_halo':
      ctx.strokeStyle = `rgba(255,236,140,${(0.7 + Math.sin(time * 3) * 0.2).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, -4, 7, 2.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'hat_antenna':
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.quadraticCurveTo(3, -6, 0, -10);
      ctx.stroke();
      ctx.fillStyle = '#5effc2';
      ctx.beginPath();
      ctx.arc(0, -10, 2.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'hat_crystal':
      ctx.fillStyle = 'rgba(180,230,255,0.9)';
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(4, 0);
      ctx.lineTo(-4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'hat_pirate':
      ctx.fillStyle = '#141414';
      ctx.beginPath();
      ctx.moveTo(-9, 2);
      ctx.quadraticCurveTo(0, -9, 9, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(0, -2, 1.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    default:
      ctx.fillStyle = '#ffd970';
      ctx.beginPath();
      ctx.arc(0, -2, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
  }
  ctx.restore();
}

function drawAmphiMouth(
  ctx: CanvasRenderingContext2D,
  vs: AmphiVisualState,
  outlineStr: string,
  time: number
): void {
  const my = 7.4;
  ctx.strokeStyle = outlineStr;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (vs.bonkBlend > 0.45) {
    // Wobbly stunned '~' squiggle mouth
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(-3.2, my + 0.4);
    ctx.quadraticCurveTo(-1.6, my - 1.3, 0, my + 0.3);
    ctx.quadraticCurveTo(1.6, my + 1.8, 3.2, my - 0.1);
    ctx.stroke();
    return;
  }

  if (vs.mouthPop > 0.35) {
    // Ping-Pop: crisp excited cartoon 'O' mouth!
    const rX = 2.0 + vs.mouthPop * 0.9;
    const rY = 2.2 + vs.mouthPop * 1.1;
    traceEllipsePath(ctx, 0, my + 0.4, rX, rY);
    ctx.fillStyle = 'rgba(18,38,68,0.92)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Cute tiny coral tongue/echo glint inside 'O'
    ctx.fillStyle = 'rgba(255,156,192,0.85)';
    ctx.beginPath();
    ctx.arc(0, my + 1.35, rX * 0.48, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (vs.cheekPuff > 0.35) {
    // Puffing Cheeks: tight pinched '3' / pursed puff mouth
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(-1.9, my - 0.6);
    ctx.quadraticCurveTo(0, my + 0.9, 1.9, my - 0.6);
    ctx.moveTo(-1.1, my + 0.8);
    ctx.quadraticCurveTo(0, my + 1.9, 1.1, my + 0.8);
    ctx.stroke();
    return;
  }

  if (vs.startledBlend > 0.4) {
    // Startled: small startled open 'o' gasp
    traceEllipsePath(ctx, 0, my + 0.5, 1.9, 2.3);
    ctx.fillStyle = 'rgba(14,32,58,0.92)';
    ctx.fill();
    ctx.lineWidth = 1.45;
    ctx.stroke();
    return;
  }

  if (vs.blindBlend > 0.4) {
    // Blind-Nervous: trembling worried wavy mouth
    const shiver = Math.sin(time * 18) * 0.35;
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    ctx.moveTo(-2.9, my + 1.0 + shiver);
    ctx.quadraticCurveTo(-1.4, my - 0.4, 0, my + 0.8 - shiver);
    ctx.quadraticCurveTo(1.4, my + 1.8, 2.9, my + 0.4 + shiver);
    ctx.stroke();
    return;
  }

  if (vs.smugBlend > 0.4) {
    // Smug Stealth: cheeky asymmetric tilted grin!
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(-2.8, my + 0.7);
    ctx.quadraticCurveTo(0.8, my + 2.1, 3.6, my - 0.9);
    ctx.stroke();
    return;
  }

  // Curious default: warm gentle little smile
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-2.5, my - 0.1);
  ctx.quadraticCurveTo(0, my + 2.2, 2.5, my - 0.1);
  ctx.stroke();
}
