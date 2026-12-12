import type {
  CoralHazardEntity,
  HazardEntity,
  JellyfishHazardEntity,
  SleeperHazardEntity
} from '../../game/core/worldGen';
import type { PulseWaveEntry } from '../../game/entities/pools';
import {
  FALLBACK_ART_PALETTE,
  blendRgbRgba,
  clamp01,
  clampRange,
  drawBiolumHalo,
  drawCartoonEye,
  drawCheekBlush,
  drawWavingStrand,
  rgbToRgba,
  safeColorTriple,
  traceEllipsePath,
  type BiomeArtPalette,
  type ColorTriple
} from './artPrimitives';

export interface HazardRenderContext {
  readonly palette?: BiomeArtPalette;
  readonly time?: number;
  readonly random?: () => number;
  /** 0 = ambient pre-Echo silhouette, 1 = full Echo revelation (optional; derived from visibility if omitted). */
  readonly echoStrength?: number;
  /** 0..1 intensity while an active sonar wavefront is sweeping across this hazard. */
  readonly sonarHit?: number;
  /** Incoming sonar wave RGB channels for subtle wavefront rim sheen (zero-alloc scalars). */
  readonly pulseR?: number;
  readonly pulseG?: number;
  readonly pulseB?: number;
  /** 0..1 subtle contrast assist near the darkest upper viewport gradient band (bgTop). */
  readonly topBandBoost?: number;
}

export interface MutableHazardRenderContext {
  palette?: BiomeArtPalette;
  time: number;
  random: () => number;
  echoStrength: number;
  sonarHit: number;
  pulseR: number;
  pulseG: number;
  pulseB: number;
  topBandBoost: number;
}

// Static cartoon hazard color triples (zero per-frame array allocations).
const JELLY_ALERT_COLOR: ColorTriple = [255, 92, 186];
const JELLY_CORE_LIGHT: ColorTriple = [255, 228, 250];
const JELLY_RIM_LIGHT: ColorTriple = [255, 198, 246];
const JELLY_OUTLINE: ColorTriple = [28, 8, 42];
const JELLY_IRIS: ColorTriple = [214, 72, 178];

const SLEEPER_ASLEEP_BODY: ColorTriple = [255, 206, 112];
const SLEEPER_ASLEEP_BELLY: ColorTriple = [255, 240, 196];
const SLEEPER_ASLEEP_RIM: ColorTriple = [255, 234, 172];
const SLEEPER_PAJAMA_STRIPE: ColorTriple = [126, 174, 242];
const SLEEPER_AWAKE_BODY: ColorTriple = [255, 108, 96];
const SLEEPER_AWAKE_BELLY: ColorTriple = [255, 196, 152];
const SLEEPER_AWAKE_RIM: ColorTriple = [255, 204, 156];
const SLEEPER_OUTLINE: ColorTriple = [34, 14, 24];
const SLEEPER_IRIS_AWAKE: ColorTriple = [255, 84, 72];

const CORAL_IDLE_BODY: ColorTriple = [255, 134, 108];
const CORAL_TRIGGERED_BODY: ColorTriple = [255, 214, 116];
const CORAL_COOLDOWN_BODY: ColorTriple = [226, 126, 140];
const CORAL_RIM_LIGHT: ColorTriple = [255, 242, 204];
const CORAL_THROAT_DARK: ColorTriple = [54, 12, 34];
const CORAL_OUTLINE: ColorTriple = [38, 10, 26];
const CORAL_IRIS: ColorTriple = [242, 96, 132];

const DEFAULT_PULSE_R = 72;
const DEFAULT_PULSE_G = 240;
const DEFAULT_PULSE_B = 255;

const TWO_PI = Math.PI * 2;
const HAZARD_VIEWPORT_MARGIN = 44;
const HAZARD_PROXIMITY_RANGE = 148;
/** Amphi's own light: unrevealed creatures beyond LIGHT_OUTER are fully invisible (only sonar reveals them). */
export const HAZARD_LIGHT_INNER = 130;
export const HAZARD_LIGHT_OUTER = 260;
const SONAR_CONTACT_LEAD = 26;
const SONAR_CONTACT_TRAIL = 96;

/**
 * Formats a blended rim rgba string from a base color triple and incoming sonar pulse RGB
 * with zero intermediate array/object allocations.
 */
function blendRimWithPulseRgba(
  base: ColorTriple,
  pulseR: number,
  pulseG: number,
  pulseB: number,
  pulseMix: number,
  alpha: number
): string {
  const k = clamp01(pulseMix);
  const r = Math.round(clampRange(base[0] + (pulseR - base[0]) * k, 0, 255));
  const g = Math.round(clampRange(base[1] + (pulseG - base[1]) * k, 0, 255));
  const b = Math.round(clampRange(base[2] + (pulseB - base[2]) * k, 0, 255));
  return `rgba(${r},${g},${b},${clamp01(alpha).toFixed(3)})`;
}

/**
 * Evaluates restrained ambient visibility, post-Echo revelation hold, active sonar-wave contact,
 * and upper-viewport contrast assist strictly from existing read-only simulation state.
 *
 * Writes lighting scalars directly into `outCtx` (zero per-frame allocations, zero state mutation)
 * and returns the effective visibility scalar (`0..1`) to pass into `drawHazard()`.
 */
export function evaluateHazardVisualLighting(
  hazard: Readonly<HazardEntity>,
  playerX: number,
  playerY: number,
  viewH: number,
  pulses: readonly Readonly<PulseWaveEntry>[] | undefined,
  outCtx: MutableHazardRenderContext
): number {
  const hx = Number.isFinite(hazard.x) ? hazard.x : 0;
  const hy = Number.isFinite(hazard.y) ? hazard.y : 0;
  const safeViewH = Number.isFinite(viewH) && viewH > 0 ? viewH : 720;
  const phase = Number.isFinite(hazard.phase) ? hazard.phase : 0;
  const rawReveal = Number.isFinite(hazard.reveal) ? clamp01(hazard.reveal) : 0;

  // Skip creatures completely outside the visible playfield bounds
  if (hy < -HAZARD_VIEWPORT_MARGIN || hy > safeViewH + HAZARD_VIEWPORT_MARGIN) {
    outCtx.echoStrength = 0;
    outCtx.sonarHit = 0;
    outCtx.topBandBoost = 0;
    return 0;
  }

  // Smooth viewport edge entry/exit fade so creatures near y=0..44 stay fully readable
  const topFade = hy < 0 ? clamp01(1 + hy / HAZARD_VIEWPORT_MARGIN) : 1;
  const bottomFade = hy > safeViewH ? clamp01(1 - (hy - safeViewH) / HAZARD_VIEWPORT_MARGIN) : 1;
  const viewportFade = topFade * bottomFade;

  // Subtle contrast assist near the darkest upper background gradient band (bgTop)
  const upperZoneH = Math.max(120, safeViewH * 0.28);
  const topBandBoost = hy >= 0 && hy < upperZoneH ? clamp01(1 - hy / upperZoneH) : 0;

  const px = Number.isFinite(playerX) ? playerX : 0;
  const py = Number.isFinite(playerY) ? playerY : 0;
  const distToPlayer = Math.hypot(hx - px, hy - py);
  // 0 beyond Amphi's light, 1 inside its core
  const lightT = clamp01(1 - (distToPlayer - HAZARD_LIGHT_INNER) / (HAZARD_LIGHT_OUTER - HAZARD_LIGHT_INNER));

  // 1. Tactical darkness: an unknown creature inside Amphi's light is almost invisible (0–5 %),
  //    only a faint shimmer betrays it. Beyond the light it cannot be seen at all.
  const ambientVis = (0.025 + 0.02 * Math.max(0, Math.sin(phase * 1.15))) * viewportFade * lightT;

  // 2. Nearby creatures emerge slightly from the dark (10–20 %)
  const nearT = Math.max(0, 1 - distToPlayer / HAZARD_PROXIMITY_RANGE);
  const proxVis = nearT > 0 ? (0.1 + nearT * 0.1) * viewportFade : 0;

  // 2b. A creature preparing an attack becomes clearly readable (40–60 %)
  //     Only inside Amphi's light, or once the sonar has revealed it.
  const teleVis = isHazardTelegraphing(hazard)
    ? (0.42 + 0.16 * (0.5 + 0.5 * Math.sin(phase * 9))) * viewportFade * Math.max(lightT, rawReveal > 0.02 ? 1 : 0)
    : 0;

  // 3. Detect active sonar wavefront crossing or having just swept across this hazard
  let bestSonarHit = 0;
  let pulseR = DEFAULT_PULSE_R;
  let pulseG = DEFAULT_PULSE_G;
  let pulseB = DEFAULT_PULSE_B;

  if (pulses && pulses.length > 0) {
    for (let i = 0; i < pulses.length; i++) {
      const w = pulses[i];
      if (!w || !w.active) continue;
      const maxR = Math.max(1, w.maxRadius);
      const progress = clamp01(w.radius / maxR);
      const waveFade = Math.pow(Math.max(0, 1 - progress), 0.7);
      if (waveFade <= 0.02) continue;

      const d = Math.hypot(hx - w.x, hy - w.y);
      const delta = w.radius - d;
      if (delta >= -SONAR_CONTACT_LEAD && delta <= SONAR_CONTACT_TRAIL) {
        const contact =
          delta < 0
            ? clamp01(1 + delta / SONAR_CONTACT_LEAD)
            : Math.pow(clamp01(1 - delta / SONAR_CONTACT_TRAIL), 0.72);
        const strength = contact * waveFade;
        if (strength > bestSonarHit) {
          bestSonarHit = strength;
          pulseR = Number.isFinite(w.r) ? w.r : DEFAULT_PULSE_R;
          pulseG = Number.isFinite(w.g) ? w.g : DEFAULT_PULSE_G;
          pulseB = Number.isFinite(w.b) ? w.b : DEFAULT_PULSE_B;
        }
      }
    }
  }

  // 4. Concave post-Echo revelation curve holds full-body clarity briefly before settling back to dark ambient
  const revealCurve = rawReveal > 0 ? Math.pow(rawReveal, 0.58) : 0;
  const echoStrength = clamp01(Math.max(revealCurve, bestSonarHit));
  const vis = clamp01(Math.max(ambientVis, proxVis, teleVis, revealCurve, bestSonarHit * 0.95));

  outCtx.echoStrength = echoStrength;
  outCtx.sonarHit = bestSonarHit;
  outCtx.pulseR = pulseR;
  outCtx.pulseG = pulseG;
  outCtx.pulseB = pulseB;
  // Extra contrast near the dark top band only helps creatures the player already revealed
  outCtx.topBandBoost = topBandBoost * echoStrength;

  return vis;
}

/**
 * True while a hazard telegraphs an imminent attack (jellyfish homing wind-up, sleeper quiver,
 * coral inhale, or any extended creature wind-up).
 */
export function isHazardTelegraphing(h: Readonly<HazardEntity>): boolean {
  switch (h.type) {
    case 'jellyfish':
      return h.telegraph > 0;
    case 'sleeper':
      return h.awake && h.telegraph > 0;
    case 'coral':
      return h.triggered;
    default:
      return (h as { telegraph?: number }).telegraph !== undefined && ((h as { telegraph: number }).telegraph > 0);
  }
}

function resolveEchoStrength(vis: number, renderCtx: HazardRenderContext): number {
  if (typeof renderCtx.echoStrength === 'number' && Number.isFinite(renderCtx.echoStrength)) {
    return clamp01(renderCtx.echoStrength);
  }
  return clamp01((vis - 0.34) / 0.56);
}

function resolveSonarHit(renderCtx: HazardRenderContext): number {
  return typeof renderCtx.sonarHit === 'number' && Number.isFinite(renderCtx.sonarHit)
    ? clamp01(renderCtx.sonarHit)
    : 0;
}

function resolveTopBandBoost(renderCtx: HazardRenderContext): number {
  return typeof renderCtx.topBandBoost === 'number' && Number.isFinite(renderCtx.topBandBoost)
    ? clamp01(renderCtx.topBandBoost)
    : 0;
}

function drawSonarContactContour(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  baseRadius: number,
  sonarHit: number,
  pulseR: number,
  pulseG: number,
  pulseB: number
): void {
  if (sonarHit <= 0.08) return;
  const ringR = baseRadius + 3 + (1 - sonarHit) * 10;
  const ringAlpha = sonarHit * 0.4;
  ctx.strokeStyle = `rgba(${Math.round(clampRange(pulseR + 40, 0, 255))},${Math.round(clampRange(pulseG + 30, 0, 255))},${Math.round(clampRange(pulseB + 25, 0, 255))},${ringAlpha.toFixed(3)})`;
  ctx.lineWidth = 1.2 + sonarHit * 0.65;
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, 0, TWO_PI);
  ctx.stroke();
}

/**
 * Renders any of the three existing AMPHIBER-GO hazards with Bioluminescent Storybook Cartoon
 * personality while preserving exact gameplay coordinates, collision radii, and state animations.
 */
export function drawHazard(
  ctx: CanvasRenderingContext2D,
  hazard: Readonly<HazardEntity>,
  visibility: number,
  renderCtx: HazardRenderContext = {}
): void {
  const vis = clamp01(visibility);
  if (!hazard || vis <= 0.02) return;

  const hx = Number.isFinite(hazard.x) ? hazard.x : 0;
  const hy = Number.isFinite(hazard.y) ? hazard.y : 0;

  ctx.save();
  ctx.translate(hx, hy);

  if (hazard.type === 'jellyfish') {
    drawCuriousJellyfish(ctx, hazard, vis, renderCtx);
  } else if (hazard.type === 'sleeper') {
    drawSleeperFish(ctx, hazard, vis, renderCtx);
  } else if (hazard.type === 'coral') {
    drawTrumpetCoral(ctx, hazard, vis, renderCtx);
  }

  ctx.restore();
}

/**
 * 1. CURIOUS JELLYFISH (`radius: 16`)
 * - Rounded scalloped translucent dessert-bell dome with crisp bioluminescent rim separation
 * - Oversized slightly asymmetrical curious eyes that snap wide open & track sonar origin
 * - Soft flowing ribbon tentacles with luminous tips that flutter excitedly when alerted
 * - Mischievous / hungry cartoon face
 */
export function drawCuriousJellyfish(
  ctx: CanvasRenderingContext2D,
  h: Readonly<JellyfishHazardEntity>,
  vis: number,
  renderCtx: HazardRenderContext = {}
): void {
  const paletteHazard = safeColorTriple(renderCtx.palette?.hazard, FALLBACK_ART_PALETTE.hazard);
  const paletteAccent = safeColorTriple(renderCtx.palette?.accent, FALLBACK_ART_PALETTE.accent);
  const phase = Number.isFinite(h.phase) ? h.phase : 0;
  const alert = Number.isFinite(h.alert) ? clamp01(h.alert) : 0;
  const telegraph = Number.isFinite(h.telegraph) ? Math.max(0, h.telegraph) : 0;
  const isAlert = alert > 0.1 || telegraph > 0;
  const echo = resolveEchoStrength(vis, renderCtx);
  const sonarHit = resolveSonarHit(renderCtx);
  const topBoost = resolveTopBandBoost(renderCtx);
  const pulseR = renderCtx.pulseR ?? DEFAULT_PULSE_R;
  const pulseG = renderCtx.pulseG ?? DEFAULT_PULSE_G;
  const pulseB = renderCtx.pulseB ?? DEFAULT_PULSE_B;

  const col = isAlert ? JELLY_ALERT_COLOR : paletteHazard;
  const pulseRate = isAlert ? 3.4 : 2.2;
  const bellPulse = Math.sin(phase * pulseRate);
  const bellW = 14.2 + bellPulse * 1.1;
  const bellH = 12.6 - bellPulse * 0.85;

  // Harmonized body, rim, and eye opacities so silhouette reads cleanly before & during Echo
  const bodyVis = clamp01(0.24 + vis * 0.78);
  const eyeVis = clamp01(0.16 + vis * 0.60 + echo * 0.24);
  const rimAlpha = clamp01(0.32 + echo * 0.44 + sonarHit * 0.24 + topBoost * 0.08);
  const outlineStr = rgbToRgba(JELLY_OUTLINE, clamp01(0.48 + bodyVis * 0.50));
  const rimStroke = blendRimWithPulseRgba(
    isAlert ? JELLY_RIM_LIGHT : col,
    pulseR,
    pulseG,
    pulseB,
    0.16 + sonarHit * 0.52,
    rimAlpha
  );

  // 1. Expanding telegraph warning ring (preserves exact sound-reaction timing affordance)
  if (telegraph > 0) {
    const tRing = clamp01(1 - telegraph / 0.32);
    ctx.strokeStyle = `rgba(255, 118, 202, ${((1 - tRing) * 0.92 * bodyVis).toFixed(3)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 17 + tRing * 22, 0, TWO_PI);
    ctx.stroke();
  }

  // 1b. Momentary acoustic contour shimmer when an Echo wave sweeps across this creature
  drawSonarContactContour(ctx, 0, 1, 18.5, sonarHit, pulseR, pulseG, pulseB);

  // 2. Restrained soft bioluminescent halo (compact in ambient, crisp during Echo)
  drawBiolumHalo(
    ctx,
    0,
    -1,
    2,
    25 + echo * 6 + sonarHit * 4,
    col,
    bodyVis * (0.14 + echo * 0.22 + sonarHit * 0.12),
    bodyVis * (0.04 + echo * 0.08)
  );

  // 3. Soft flowing ribbon tentacles trailing below bell (readable before & during Echo)
  const tentacleStroke = blendRgbRgba(col, JELLY_CORE_LIGHT, 0.28 + echo * 0.12, bodyVis * (0.72 + echo * 0.22));
  const tentacleTip = blendRgbRgba(JELLY_CORE_LIGHT, paletteAccent, 0.22, clamp01(bodyVis * (0.82 + echo * 0.16)));
  const swayFreq = isAlert ? 4.4 : 2.6;
  const swayAmp = isAlert ? 5.8 : 4.2;

  for (let i = 0; i < 4; i++) {
    const offsetIdx = i - 1.5;
    const baseX = offsetIdx * 5.2;
    const len = i === 1 || i === 2 ? 22.5 : 18.5;
    const sway = Math.sin(phase * swayFreq + offsetIdx * 1.15) * swayAmp;
    drawWavingStrand(
      ctx,
      baseX,
      4.5,
      baseX + sway * 0.9,
      12.5,
      baseX - sway * 0.45,
      len,
      i === 1 || i === 2 ? 2.15 : 1.8,
      tentacleStroke,
      1.75,
      tentacleTip
    );
  }

  // 4. Translucent scalloped cartoon bell dome with crisp bioluminescent rim separation
  const bellGrad = ctx.createRadialGradient(-3.5, -5.5, 1.5, 0, -1, bellW + 3);
  bellGrad.addColorStop(0, blendRgbRgba(JELLY_CORE_LIGHT, col, 0.26, bodyVis * 0.95));
  bellGrad.addColorStop(0.58, rgbToRgba(col, bodyVis * (0.76 + echo * 0.16)));
  bellGrad.addColorStop(1, blendRgbRgba(col, JELLY_OUTLINE, 0.20, bodyVis * 0.92));

  ctx.beginPath();
  ctx.moveTo(-bellW, 3.2);
  ctx.bezierCurveTo(-bellW * 1.04, -bellH * 0.95, -bellW * 0.48, -bellH * 1.18, 0, -bellH * 1.18);
  ctx.bezierCurveTo(bellW * 0.48, -bellH * 1.18, bellW * 1.04, -bellH * 0.95, bellW, 3.2);
  // 3 cute rounded scalloped bottom lobes
  ctx.quadraticCurveTo(bellW * 0.65, 7.6 - bellPulse * 0.7, bellW * 0.32, 4.4);
  ctx.quadraticCurveTo(0, 7.8 - bellPulse * 0.8, -bellW * 0.32, 4.4);
  ctx.quadraticCurveTo(-bellW * 0.65, 7.6 - bellPulse * 0.7, -bellW, 3.2);
  ctx.closePath();

  // Outer bioluminescent rim light (clean silhouette separation against dark abyssal water)
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 3.9 + sonarHit * 0.9;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.fillStyle = bellGrad;
  ctx.fill();

  // Translucent glossy crescent highlight on upper-left dome
  ctx.strokeStyle = `rgba(255,244,254,${(bodyVis * (0.48 + echo * 0.34)).toFixed(3)})`;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-bellW * 0.62, -4.8);
  ctx.quadraticCurveTo(-bellW * 0.28, -bellH * 0.92, bellW * 0.22, -bellH * 0.84);
  ctx.stroke();

  // Crisp dark cartoon outline on bell
  ctx.beginPath();
  ctx.moveTo(-bellW, 3.2);
  ctx.bezierCurveTo(-bellW * 1.04, -bellH * 0.95, -bellW * 0.48, -bellH * 1.18, 0, -bellH * 1.18);
  ctx.bezierCurveTo(bellW * 0.48, -bellH * 1.18, bellW * 1.04, -bellH * 0.95, bellW, 3.2);
  ctx.quadraticCurveTo(bellW * 0.65, 7.6 - bellPulse * 0.7, bellW * 0.32, 4.4);
  ctx.quadraticCurveTo(0, 7.8 - bellPulse * 0.8, -bellW * 0.32, 4.4);
  ctx.quadraticCurveTo(-bellW * 0.65, 7.6 - bellPulse * 0.7, -bellW, 3.2);
  ctx.closePath();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 1.95;
  ctx.stroke();

  // 5. Large Curious / Mischievous Eyes tracking sonar target when alerted
  let gazeX = Math.sin(phase * 0.8) * 0.55;
  let gazeY = 0.2;
  if (isAlert && Number.isFinite(h.targetX) && Number.isFinite(h.targetY)) {
    const dx = h.targetX - h.x;
    const dy = h.targetY - h.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1) {
      gazeX = clampRange(dx / dist, -1, 1);
      gazeY = clampRange(dy / dist, -1, 1);
    }
  }

  const eyeBoost = isAlert ? 1.15 : 1.0;
  const lidTop = isAlert ? 0 : 0.22;
  const pupilScale = isAlert ? 0.52 : 0.44;
  const irisStr = rgbToRgba(JELLY_IRIS, eyeVis * 0.94);
  const lidStr = blendRgbRgba(col, JELLY_CORE_LIGHT, 0.18, bodyVis * 0.95);

  drawCartoonEye(
    ctx,
    -4.3,
    -2.6,
    3.65 * eyeBoost,
    3.95 * eyeBoost,
    gazeX,
    gazeY,
    pupilScale,
    lidTop,
    0,
    outlineStr,
    irisStr,
    lidStr,
    eyeVis
  );
  drawCartoonEye(
    ctx,
    4.5,
    -3.0,
    3.25 * eyeBoost,
    3.55 * eyeBoost,
    gazeX,
    gazeY,
    pupilScale,
    lidTop,
    0,
    outlineStr,
    irisStr,
    lidStr,
    eyeVis
  );

  // 6. Mischievous eyebrows & mouth
  ctx.strokeStyle = outlineStr;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (isAlert) {
    // Excited/hungry angled brows
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-7.2, -7.8);
    ctx.lineTo(-2.1, -6.7);
    ctx.moveTo(7.1, -8.0);
    ctx.lineTo(2.4, -6.9);
    ctx.stroke();

    // Hungry mischievous open cartoon grin
    ctx.beginPath();
    ctx.moveTo(-3.2, 2.0);
    ctx.quadraticCurveTo(0, 5.2, 3.2, 2.0);
    ctx.quadraticCurveTo(0, 2.8, -3.2, 2.0);
    ctx.closePath();
    ctx.fillStyle = `rgba(68,14,56,${(bodyVis * 0.92).toFixed(3)})`;
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.stroke();
  } else {
    // Cheeky curious cat-like ':3' / wavy smile
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(-2.4, 2.2);
    ctx.quadraticCurveTo(-1.1, 3.4, 0, 2.3);
    ctx.quadraticCurveTo(1.1, 3.4, 2.4, 2.2);
    ctx.stroke();
  }
}

/**
 * 2. SLEEPER FISH (`radius: 15`)
 * - Chubby sleepy cartoon fish with pajama-stripe belly detail & tiny nightcap fin
 * - Heavy droopy closed eyelids + rhythmic snore bubble when asleep
 * - Springs wide-eyed, flares fins, and quivers grumpily during `0.44s` telegraph
 * - Launches into comic angry torpedo dash when dashing
 */
export function drawSleeperFish(
  ctx: CanvasRenderingContext2D,
  h: Readonly<SleeperHazardEntity>,
  vis: number,
  renderCtx: HazardRenderContext = {}
): void {
  const random = renderCtx.random ?? Math.random;
  const paletteAccent = safeColorTriple(renderCtx.palette?.accent, FALLBACK_ART_PALETTE.accent);
  const phase = Number.isFinite(h.phase) ? h.phase : 0;
  const angle = Number.isFinite(h.angle) ? h.angle : 0;
  const telegraph = Number.isFinite(h.telegraph) ? Math.max(0, h.telegraph) : 0;
  const awake = Boolean(h.awake);
  const dashing = Boolean(h.dashing);
  const echo = resolveEchoStrength(vis, renderCtx);
  const sonarHit = resolveSonarHit(renderCtx);
  const topBoost = resolveTopBandBoost(renderCtx);
  const pulseR = renderCtx.pulseR ?? DEFAULT_PULSE_R;
  const pulseG = renderCtx.pulseG ?? DEFAULT_PULSE_G;
  const pulseB = renderCtx.pulseB ?? DEFAULT_PULSE_B;

  const bodyCol = awake ? SLEEPER_AWAKE_BODY : SLEEPER_ASLEEP_BODY;
  const bellyCol = awake ? SLEEPER_AWAKE_BELLY : SLEEPER_ASLEEP_BELLY;
  const rimBase = awake ? SLEEPER_AWAKE_RIM : SLEEPER_ASLEEP_RIM;
  const bodyVis = clamp01(0.24 + vis * 0.78);
  const eyeVis = clamp01(0.18 + vis * 0.58 + echo * 0.24);
  const rimAlpha = clamp01(0.30 + echo * 0.44 + sonarHit * 0.24 + topBoost * 0.08);
  const outlineStr = rgbToRgba(SLEEPER_OUTLINE, clamp01(0.48 + bodyVis * 0.50));
  const rimStroke = blendRimWithPulseRgba(
    rimBase,
    pulseR,
    pulseG,
    pulseB,
    0.12 + sonarHit * 0.50,
    rimAlpha
  );

  // Subtle sleep bob or comic wake-up quiver
  const quiverX = telegraph > 0 ? (random() - 0.5) * 3.6 : 0;
  const quiverY = telegraph > 0 ? (random() - 0.5) * 3.6 : awake ? 0 : Math.sin(phase * 1.5) * 1.6;
  ctx.translate(quiverX, quiverY);

  // Momentary acoustic contour shimmer when an Echo wave sweeps across this fish
  drawSonarContactContour(ctx, 0, 0, 18, sonarHit, pulseR, pulseG, pulseB);

  // Restrained soft bioluminescent aura
  drawBiolumHalo(
    ctx,
    0,
    0,
    2,
    24 + echo * 6 + sonarHit * 4,
    bodyCol,
    bodyVis * (0.14 + echo * 0.20 + sonarHit * 0.12),
    bodyVis * (0.04 + echo * 0.07)
  );

  // Preserve exact dash direction while flipping vertically when facing left so face stays upright!
  const facingLeft = Math.cos(angle) < 0;
  ctx.save();
  ctx.rotate(angle);
  if (facingLeft) {
    ctx.scale(1, -1);
  }

  // Slight comic stretch during dash or breathing expand during sleep
  const sleepBreath = awake ? 0 : Math.sin(phase * 1.8) * 0.05;
  const scaleX = dashing ? 1.12 : 1 - sleepBreath * 0.4;
  const scaleY = dashing ? 0.9 : 1 + sleepBreath;
  ctx.scale(scaleX, scaleY);

  // 1. Tail fin (wags gently while sleeping, rapidly when awake/dashing)
  const tailWag = Math.sin(phase * (dashing ? 11 : telegraph > 0 ? 15 : 2.1)) * (dashing ? 3.4 : 1.8);
  const finFill = blendRgbRgba(bodyCol, paletteAccent, 0.16, bodyVis * 0.92);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-11, 0);
  ctx.quadraticCurveTo(-17.5, -7.8 + tailWag, -19.5, -5.8 + tailWag);
  ctx.quadraticCurveTo(-16.2, 0 + tailWag * 0.4, -19.5, 5.8 + tailWag);
  ctx.quadraticCurveTo(-17.5, 7.8 + tailWag, -11, 0);
  ctx.closePath();
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 3.4 + sonarHit * 0.7;
  ctx.stroke();
  ctx.fillStyle = finFill;
  ctx.fill();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 1.75;
  ctx.stroke();

  // 2. Dorsal & pectoral fins (flare up dramatically when woken!)
  const finFlare = awake ? 2.6 : 0;
  ctx.beginPath();
  ctx.moveTo(-5.5, -8.2);
  ctx.quadraticCurveTo(-1.5, -14.2 - finFlare, 4.8, -8.5);
  ctx.closePath();
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 3.3 + sonarHit * 0.7;
  ctx.stroke();
  ctx.fillStyle = finFill;
  ctx.fill();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 1.75;
  ctx.stroke();

  // 3. Chubby cartoon fish body (wraps 15px collision radius cleanly)
  const fishGrad = ctx.createRadialGradient(3, -3, 2, 0, 0, 16);
  fishGrad.addColorStop(0, rgbToRgba(bellyCol, bodyVis * 0.98));
  fishGrad.addColorStop(0.62, rgbToRgba(bodyCol, bodyVis * 0.95));
  fishGrad.addColorStop(1, blendRgbRgba(bodyCol, SLEEPER_OUTLINE, 0.16, bodyVis * 0.95));

  ctx.beginPath();
  ctx.moveTo(15.2, 0.2);
  ctx.bezierCurveTo(14.6, -8.2, 4.2, -11.4, -5.8, -8.8);
  ctx.bezierCurveTo(-11.4, -7.2, -13.6, -3.2, -13.2, 0);
  ctx.bezierCurveTo(-13.6, 3.6, -11.2, 7.6, -5.4, 9.2);
  ctx.bezierCurveTo(4.4, 11.4, 14.6, 8.2, 15.2, 0.2);
  ctx.closePath();

  // Outer bioluminescent rim light separating plump body silhouette from dark water
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 4.0 + sonarHit * 0.9;
  ctx.stroke();

  ctx.fillStyle = fishGrad;
  ctx.fill();

  // 4. Readable pajama-inspired stripes across plump midsection
  const stripeColor = awake
    ? `rgba(255,226,184,${(bodyVis * 0.62).toFixed(3)})`
    : rgbToRgba(SLEEPER_PAJAMA_STRIPE, bodyVis * 0.78);
  ctx.strokeStyle = stripeColor;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-6.2, -7.0);
  ctx.quadraticCurveTo(-8.2, 0, -6.0, 7.2);
  ctx.moveTo(-1.0, -7.8);
  ctx.quadraticCurveTo(-3.0, 0, -1.0, 8.0);
  ctx.stroke();

  // Subtle dorsal crown sheen for rounded depth
  ctx.strokeStyle = rgbToRgba(bellyCol, bodyVis * (0.34 + echo * 0.34));
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.moveTo(-5.2, -6.8);
  ctx.quadraticCurveTo(3.2, -9.2, 10.6, -5.0);
  ctx.stroke();

  // Crisp outer body ink outline
  ctx.beginPath();
  ctx.moveTo(15.2, 0.2);
  ctx.bezierCurveTo(14.6, -8.2, 4.2, -11.4, -5.8, -8.8);
  ctx.bezierCurveTo(-11.4, -7.2, -13.6, -3.2, -13.2, 0);
  ctx.bezierCurveTo(-13.6, 3.6, -11.2, 7.6, -5.4, 9.2);
  ctx.bezierCurveTo(4.4, 11.4, 14.6, 8.2, 15.2, 0.2);
  ctx.closePath();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Compact pajama nightcap & pom-pom tucked neatly on forehead when sleeping
  if (!awake) {
    ctx.beginPath();
    ctx.moveTo(5.6, -7.8);
    ctx.quadraticCurveTo(0.8, -12.8, -3.2, -10.8);
    ctx.quadraticCurveTo(-1.2, -7.4, 2.0, -7.8);
    ctx.closePath();
    ctx.strokeStyle = rimStroke;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.fillStyle = rgbToRgba(SLEEPER_PAJAMA_STRIPE, bodyVis * 0.94);
    ctx.fill();
    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = `rgba(238,248,255,${(bodyVis * 0.94).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(-3.6, -10.8, 2.2, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
  }

  // Side cheek blush
  drawCheekBlush(
    ctx,
    7.8,
    3.6,
    2.4,
    1.5,
    awake
      ? `rgba(255,90,90,${(bodyVis * 0.45).toFixed(3)})`
      : `rgba(255,146,158,${(bodyVis * 0.42).toFixed(3)})`
  );

  // 5. Expressive Fish Face: Sleepy heavy lids vs. Grumpy wide-awake eyes!
  if (awake) {
    const eyeScale = telegraph > 0 ? 1.18 : 1.05;
    drawCartoonEye(
      ctx,
      6.4,
      -2.2,
      3.8 * eyeScale,
      4.1 * eyeScale,
      0.55,
      -0.05,
      telegraph > 0 ? 0.34 : 0.46,
      0.06,
      0,
      outlineStr,
      rgbToRgba(SLEEPER_IRIS_AWAKE, eyeVis * 0.95),
      rgbToRgba(SLEEPER_AWAKE_BODY, bodyVis * 0.95),
      eyeVis
    );

    // Angry V-shaped furrowed eyebrow
    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2.4, -7.2);
    ctx.lineTo(10.2, -5.1);
    ctx.stroke();

    // Grumpy open yelling / gritted mouth
    ctx.fillStyle = `rgba(74,14,24,${(bodyVis * 0.92).toFixed(3)})`;
    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(10.2, 2.6);
    ctx.quadraticCurveTo(13.8, 1.8, 14.4, 3.8);
    ctx.quadraticCurveTo(12.2, 5.8, 10.2, 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Comic speed lines behind tail while dashing
    if (dashing) {
      ctx.strokeStyle = `rgba(255,214,170,${(bodyVis * 0.72).toFixed(3)})`;
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      ctx.moveTo(-21, -4.5);
      ctx.lineTo(-27, -4.5);
      ctx.moveTo(-22, 4.5);
      ctx.lineTo(-28, 4.5);
      ctx.stroke();
    }
  } else {
    // Heavy relaxed closed sleepy eyelid with cute tiny lashes
    ctx.fillStyle = rgbToRgba(SLEEPER_PAJAMA_STRIPE, bodyVis * 0.44);
    traceEllipsePath(ctx, 6.4, -2.0, 3.4, 3.0);
    ctx.fill();

    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.85;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(3.2, -2.1);
    ctx.quadraticCurveTo(6.4, 0.7, 9.6, -2.1);
    ctx.stroke();

    // Tiny sleepy eyelashes
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(4.6, -0.8);
    ctx.lineTo(4.0, 0.5);
    ctx.moveTo(8.2, -0.8);
    ctx.lineTo(8.8, 0.5);
    ctx.stroke();

    // Relaxed round snoring 'o' mouth pulsing gently
    const snorePulse = 0.75 + 0.35 * Math.sin(phase * 1.8);
    traceEllipsePath(ctx, 12.2, 2.2, 1.5 * snorePulse, 1.8 * snorePulse);
    ctx.fillStyle = `rgba(74,34,42,${(bodyVis * 0.82).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.15;
    ctx.stroke();
  }

  ctx.restore();

  // 6. Subtle rising snore bubble in upright world coordinates while asleep (zero particle alloc)
  if (!awake) {
    const bubbleCycle = ((phase * 0.45) % 1 + 1) % 1;
    const bx = (facingLeft ? -13 : 13) + Math.sin(phase * 2.2) * 2.2;
    const by = -4 - bubbleCycle * 14;
    const br = 1.8 + bubbleCycle * 2.4;
    const ba = (1 - bubbleCycle) * bodyVis * 0.72;
    if (ba > 0.05) {
      ctx.strokeStyle = `rgba(218,244,255,${ba.toFixed(3)})`;
      ctx.fillStyle = `rgba(180,234,255,${(ba * 0.32).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    }
  }
}

/**
 * 3. DRAMA-QUEEN TRUMPET CORAL (`radius: 17`)
 * - Wall-mounted expressive trumpet-horn coral with decorative side buds
 * - Dramatic theatrical face with curved diva brows
 * - Puffs up dramatically with glowing throat during `0.22s` telegraph inhale
 * - Looks sheepish / catching its breath during post-blast cooldown
 */
export function drawTrumpetCoral(
  ctx: CanvasRenderingContext2D,
  h: Readonly<CoralHazardEntity>,
  vis: number,
  renderCtx: HazardRenderContext = {}
): void {
  const paletteHazard = safeColorTriple(renderCtx.palette?.hazard, FALLBACK_ART_PALETTE.hazard);
  const phase = Number.isFinite(h.phase) ? h.phase : 0;
  const side = h.side === 1 ? 1 : -1;
  const dir = -side; // Points inward toward the tunnel corridor
  const triggered = Boolean(h.triggered);
  const telegraph = Number.isFinite(h.telegraph) ? Math.max(0, h.telegraph) : 0;
  const cooldown = Number.isFinite(h.cooldown) ? Math.max(0, h.cooldown) : 0;
  const isCooling = !triggered && cooldown > 0.1;
  const echo = resolveEchoStrength(vis, renderCtx);
  const sonarHit = resolveSonarHit(renderCtx);
  const topBoost = resolveTopBandBoost(renderCtx);
  const pulseR = renderCtx.pulseR ?? DEFAULT_PULSE_R;
  const pulseG = renderCtx.pulseG ?? DEFAULT_PULSE_G;
  const pulseB = renderCtx.pulseB ?? DEFAULT_PULSE_B;

  const inhaleRatio = triggered ? clamp01(1 - telegraph / 0.22) : 0;
  const baseCol: ColorTriple = triggered
    ? CORAL_TRIGGERED_BODY
    : isCooling
      ? CORAL_COOLDOWN_BODY
      : CORAL_IDLE_BODY;
  const bodyVis = clamp01(0.26 + vis * 0.76);
  const eyeVis = clamp01(0.18 + vis * 0.58 + echo * 0.24);
  const rimAlpha = clamp01(0.36 + echo * 0.42 + sonarHit * 0.22 + topBoost * 0.08);
  const outlineStr = rgbToRgba(CORAL_OUTLINE, clamp01(0.52 + bodyVis * 0.46));
  // Warm cream-gold rim separates Trumpet Coral crisply against dark abyss AND Volcanic Rift walls
  const rimStroke = blendRimWithPulseRgba(
    CORAL_RIM_LIGHT,
    pulseR,
    pulseG,
    pulseB,
    0.10 + sonarHit * 0.48,
    rimAlpha
  );

  // Momentary acoustic contour shimmer when an Echo wave sweeps across this coral
  drawSonarContactContour(ctx, dir * 5, 0, 19, sonarHit, pulseR, pulseG, pulseB);

  // 1. Restrained soft bioluminescent aura (flares bright warm amber during dramatic inhale)
  drawBiolumHalo(
    ctx,
    dir * 4,
    0,
    2,
    25 + echo * 6 + inhaleRatio * 7,
    baseCol,
    bodyVis * (0.15 + echo * 0.22 + inhaleRatio * 0.16 + sonarHit * 0.12),
    bodyVis * (0.05 + echo * 0.07)
  );

  // Subtle telegraph expansion halo when about to blast
  if (triggered) {
    ctx.strokeStyle = `rgba(255,224,132,${((1 - inhaleRatio) * 0.9 * bodyVis).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(dir * 6, 0, 15 + inhaleRatio * 14, 0, TWO_PI);
    ctx.stroke();
  }

  // Dramatic puff-up squash/stretch while inhaling; slight tired slump on cooldown
  const puffX = 1 + inhaleRatio * 0.22 - (isCooling ? 0.06 : 0);
  const puffY = 1 + inhaleRatio * 0.18 - (isCooling ? 0.05 : 0);
  const idleSway = Math.sin(phase * 2.0) * 1.1;

  ctx.save();
  ctx.scale(dir, 1); // Work in canonical +x = outward toward corridor (keeps face upright!)
  ctx.scale(puffX, puffY);

  // Subtle dark anchor mask behind coral base so bright revealed tunnel wall lines do not slice through the coral
  traceEllipsePath(ctx, -4.5, 0, 6.2, 10.2);
  ctx.fillStyle = `rgba(5,10,18,${(bodyVis * 0.62).toFixed(3)})`;
  ctx.fill();

  // 2. Flanking decorative mini coral polyp branches (unmistakable reef coral silhouette)
  const budFill = blendRgbRgba(baseCol, paletteHazard, 0.22, bodyVis * 0.94);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Upper coral branch
  ctx.beginPath();
  ctx.moveTo(-6, -4.5);
  ctx.quadraticCurveTo(-2, -14.8 + idleSway * 0.4, 5.2, -15.2 + idleSway * 0.5);
  ctx.quadraticCurveTo(8.2, -14.6 + idleSway * 0.5, 6.8, -11.0 + idleSway * 0.4);
  ctx.quadraticCurveTo(2.4, -10.2, 0.2, -4.5);
  ctx.closePath();
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 3.4 + sonarHit * 0.7;
  ctx.stroke();
  ctx.fillStyle = budFill;
  ctx.fill();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 1.7;
  ctx.stroke();

  // Lower coral branch
  ctx.beginPath();
  ctx.moveTo(-6, 4.8);
  ctx.quadraticCurveTo(-2, 14.5 - idleSway * 0.4, 5.0, 14.8 - idleSway * 0.5);
  ctx.quadraticCurveTo(7.8, 14.0 - idleSway * 0.5, 6.6, 10.6 - idleSway * 0.4);
  ctx.quadraticCurveTo(2.2, 9.8, 0.2, 4.5);
  ctx.closePath();
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 3.4 + sonarHit * 0.7;
  ctx.stroke();
  ctx.fillStyle = budFill;
  ctx.fill();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 1.7;
  ctx.stroke();

  // 3. Main Drama-Queen Trumpet Horn Body (tapered coral neck flaring into dramatic trumpet bell)
  const hornGrad = ctx.createRadialGradient(2.5, -2.5, 1.5, 5, 0, 18);
  hornGrad.addColorStop(0, blendRgbRgba(CORAL_RIM_LIGHT, baseCol, 0.24, bodyVis * 0.98));
  hornGrad.addColorStop(0.58, blendRgbRgba(baseCol, paletteHazard, 0.14, bodyVis * 0.96));
  hornGrad.addColorStop(1, blendRgbRgba(baseCol, CORAL_OUTLINE, 0.18, bodyVis * 0.96));

  const bellFlare = 8.8 + inhaleRatio * 2.4;
  ctx.beginPath();
  ctx.moveTo(-6.5, -7.2);
  ctx.bezierCurveTo(0.2, -9.2, 6.8, -5.2, 12.8, -bellFlare);
  ctx.quadraticCurveTo(17.2, -bellFlare * 0.52, 16.4, 0);
  ctx.quadraticCurveTo(17.2, bellFlare * 0.52, 12.8, bellFlare);
  ctx.bezierCurveTo(6.8, 5.2, 0.2, 9.2, -6.5, 7.2);
  ctx.quadraticCurveTo(-8.6, 0, -6.5, -7.2);
  ctx.closePath();

  // Outer bioluminescent rim separation along the full trumpet silhouette
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 4.1 + sonarHit * 0.9;
  ctx.stroke();

  ctx.fillStyle = hornGrad;
  ctx.fill();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // 4. Flared Trumpet Horn Opening (bright warm blast throat when inhaling!)
  const throatRx = 2.6 + inhaleRatio * 1.4;
  const throatRy = 5.4 + inhaleRatio * 2.4;
  traceEllipsePath(ctx, 13.4, 0, throatRx, throatRy);
  ctx.fillStyle = triggered
    ? `rgba(255,246,192,${(bodyVis * 0.98).toFixed(3)})`
    : rgbToRgba(CORAL_THROAT_DARK, bodyVis * 0.94);
  ctx.fill();
  ctx.strokeStyle = outlineStr;
  ctx.lineWidth = 1.65;
  ctx.stroke();

  // Inner acoustic resonance dot inside throat during dramatic inhale
  if (triggered) {
    ctx.fillStyle = `rgba(255,196,92,${(bodyVis * 0.88).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(13.6, 0, 1.5 + inhaleRatio * 1.1, 0, TWO_PI);
    ctx.fill();
  }

  // Glossy rim highlight along top of the flared trumpet lip
  ctx.strokeStyle = rgbToRgba(CORAL_RIM_LIGHT, bodyVis * (0.58 + echo * 0.30));
  ctx.lineWidth = 1.45;
  ctx.beginPath();
  ctx.moveTo(10.8, -bellFlare + 1.4);
  ctx.quadraticCurveTo(14.6, -bellFlare * 0.34, 14.5, -1.6);
  ctx.stroke();

  // 5. Theatrical Drama-Queen Eyes & Expressive Diva Brows on the coral bulb
  const eyeX1 = -1.6;
  const eyeY1 = -2.2;
  const eyeX2 = 4.2;
  const eyeY2 = -1.8;
  const irisStr = rgbToRgba(CORAL_IRIS, eyeVis * 0.94);
  const lidStr = blendRgbRgba(baseCol, CORAL_RIM_LIGHT, 0.18, bodyVis * 0.96);

  if (triggered) {
    // Dramatic inhale: wide alarmed theatrical eyes + sky-high arched diva brows!
    drawCartoonEye(ctx, eyeX1, eyeY1, 3.1, 3.5, 0.55, -0.05, 0.34, 0, 0, outlineStr, irisStr, lidStr, eyeVis);
    drawCartoonEye(ctx, eyeX2, eyeY2, 2.75, 3.15, 0.55, -0.05, 0.34, 0, 0, outlineStr, irisStr, lidStr, eyeVis);

    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.55;
    ctx.beginPath();
    ctx.moveTo(eyeX1 - 2.4, eyeY1 - 4.4);
    ctx.quadraticCurveTo(eyeX1 + 0.1, eyeY1 - 6.4, eyeX1 + 2.3, eyeY1 - 4.2);
    ctx.moveTo(eyeX2 - 2.0, eyeY2 - 4.1);
    ctx.quadraticCurveTo(eyeX2 + 0.2, eyeY2 - 6.0, eyeX2 + 2.2, eyeY2 - 4.0);
    ctx.stroke();

    drawCheekBlush(ctx, 1.4, 3.6, 3.2, 1.8, `rgba(255,146,162,${(bodyVis * 0.62).toFixed(3)})`);
  } else if (isCooling) {
    // Sheepish post-screech cooldown look: glancing sideways with bashful slanted brows
    drawCartoonEye(ctx, eyeX1, eyeY1, 2.75, 2.95, -0.45, 0.35, 0.46, 0.38, 0, outlineStr, irisStr, lidStr, eyeVis);
    drawCartoonEye(ctx, eyeX2, eyeY2, 2.5, 2.7, -0.45, 0.35, 0.46, 0.38, 0, outlineStr, irisStr, lidStr, eyeVis);

    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(eyeX1 - 2.1, eyeY1 - 3.0);
    ctx.lineTo(eyeX1 + 1.8, eyeY1 - 4.2);
    ctx.moveTo(eyeX2 - 1.6, eyeY2 - 4.0);
    ctx.lineTo(eyeX2 + 2.0, eyeY2 - 2.7);
    ctx.stroke();

    drawCheekBlush(ctx, 1.5, 3.2, 2.3, 1.3, `rgba(255,134,158,${(bodyVis * 0.42).toFixed(3)})`);
  } else {
    // Poised theatrical diva idle: half-lidded sassy eyes with curved diva brows
    drawCartoonEye(ctx, eyeX1, eyeY1, 2.95, 3.15, 0.48, 0.05, 0.46, 0.28, 0, outlineStr, irisStr, lidStr, eyeVis);
    drawCartoonEye(ctx, eyeX2, eyeY2, 2.65, 2.85, 0.48, 0.05, 0.46, 0.22, 0, outlineStr, irisStr, lidStr, eyeVis);

    ctx.strokeStyle = outlineStr;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(eyeX1 - 2.2, eyeY1 - 3.4);
    ctx.quadraticCurveTo(eyeX1 + 0.3, eyeY1 - 4.9, eyeX1 + 2.1, eyeY1 - 3.2);
    ctx.moveTo(eyeX2 - 1.8, eyeY2 - 3.3);
    ctx.quadraticCurveTo(eyeX2 + 0.4, eyeY2 - 4.8, eyeX2 + 2.1, eyeY2 - 3.0);
    ctx.stroke();

    drawCheekBlush(ctx, 1.6, 3.3, 2.2, 1.25, `rgba(255,156,174,${(bodyVis * 0.38).toFixed(3)})`);
  }

  ctx.restore();
}
