import {
  drawVariant,
  drawLeviathan,
  drawEnvironment,
  drawEvolution,
  type VoyageFrame
} from './art/voyageArt';
import type { PlayerState } from '../game/core/types';
import type { CurrentEntity, HazardEntity, PlanktonEntity, WorldSlice } from '../game/core/worldGen';
import type { FloatingTextEntry, ParticleEntry, PulseWaveEntry } from '../game/entities/pools';
import type { GameMode } from '../game/input/inputController';
import { createAmphiVisualState, drawAmphiLarva, type AmphiVisualState } from './art/characterArt';
import {
  drawHazard,
  evaluateHazardVisualLighting,
  type MutableHazardRenderContext
} from './art/hazardArt';

export interface MarineSnowParticle {
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  phase: number;
  alpha: number;
}

export interface ActiveBiomePalette {
  bgTop: [number, number, number];
  bgBottom: [number, number, number];
  wall: [number, number, number];
  accent: [number, number, number];
  hazard: [number, number, number];
  current: [number, number, number];
}

export interface GapBeaconState {
  x: number;
  y: number;
  reveal: number;
}

export interface RenderPlayerInput {
  readonly charging: boolean;
  readonly chargeRatio: number;
}

export interface CanvasViewportMetrics {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

/**
 * Read-only frame state consumed by CanvasRenderer on each animation frame.
 *
 * Ownership & lifetime contract (Phase 0.3C):
 * - `GameEngine` is the sole owner of the underlying cached frame object and arrays.
 * - Valid synchronously for the duration of a single `CanvasRenderer.render(frame)` call.
 * - `CanvasRenderer` must never mutate this object or any nested entity/array.
 * - `CanvasRenderer` must never retain references to this object or its arrays after `render()` returns.
 */
export interface CanvasRenderFrameState extends VoyageFrame {
  readonly mode: GameMode;
  readonly time: number;
  readonly trauma: number;
  readonly lives: number;
  readonly invulnTimer: number;
  readonly pendingGameOver: boolean;
  readonly defeatTimer: number;
  readonly player: Readonly<PlayerState>;
  readonly slices: readonly Readonly<WorldSlice>[];
  readonly currents: readonly Readonly<CurrentEntity>[];
  readonly gapBeacon: Readonly<GapBeaconState>;
  readonly plankton: readonly Readonly<PlanktonEntity>[];
  readonly hazards: readonly Readonly<HazardEntity>[];
  readonly palette: Readonly<{
    readonly bgTop: readonly [number, number, number];
    readonly bgBottom: readonly [number, number, number];
    readonly wall: readonly [number, number, number];
    readonly accent: readonly [number, number, number];
    readonly hazard: readonly [number, number, number];
    readonly current: readonly [number, number, number];
  }>;
  readonly snowParticles: readonly Readonly<MarineSnowParticle>[];
  readonly pulses: readonly Readonly<PulseWaveEntry>[];
  readonly particles: readonly Readonly<ParticleEntry>[];
  readonly floatingTexts: readonly Readonly<FloatingTextEntry>[];
  readonly input: RenderPlayerInput;
  /** Optional existing simulation energy for blind/low-energy expression (safe fallback if omitted). */
  readonly energy?: number;
  /** Optional existing simulation stealth streak for smug-stealth expression (safe fallback if omitted). */
  readonly stealthStreak?: number;
  /** Optional existing elapsed seconds since last player sonar pulse for ping-pop expression. */
  readonly timeSincePulse?: number;
}

export interface CanvasRendererOptions {
  /** Maximum devicePixelRatio cap to preserve mobile fill-rate performance. Defaults to 2. */
  readonly maxDpr?: number;
  /** Optional random source for visual-only camera shake and telegraph quiver (injectable for tests). */
  readonly random?: () => number;
}

const PULSE_SEGMENTS = 56;
const MARINE_SNOW_FILL = 'rgba(180, 232, 255, 0.28)';
const FLOATING_TEXT_FONT = '600 13px "Avenir Next", "Trebuchet MS", system-ui, sans-serif';

function rgbStr(arr: readonly [number, number, number], alpha: number): string {
  return `rgba(${Math.round(arr[0])},${Math.round(arr[1])},${Math.round(arr[2])},${alpha.toFixed(3)})`;
}

/**
 * Independent Canvas 2D Bioluminescent Renderer for AMPHIBER-GO (Phase 0.3B.1 / 0.4B).
 *
 * Architectural contract:
 * - Owns canvas context acquisition, backing-buffer resizing, DPR scaling, and all 2D drawing calls.
 * - Consumes a typed read-only `CanvasRenderFrameState` without mutating simulation entities.
 * - Renders procedural cartoon character & hazard artwork with zero per-frame entity allocations
 *   and zero retained references to simulation frames after `render()` returns.
 */
export class CanvasRenderer {
  private readonly maxDpr: number;
  private readonly random: () => number;
  private readonly amphiVisualState: AmphiVisualState = createAmphiVisualState();
  private readonly hazardRenderCtx: MutableHazardRenderContext;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;
  private initialized = false;
  private disposed = false;

  constructor(options: CanvasRendererOptions = {}) {
    this.maxDpr =
      typeof options.maxDpr === 'number' && Number.isFinite(options.maxDpr) && options.maxDpr > 0
        ? options.maxDpr
        : 2;
    this.random = options.random ?? Math.random;
    this.hazardRenderCtx = {
      palette: undefined,
      time: 0,
      random: this.random,
      echoStrength: 0,
      sonarHit: 0,
      pulseR: 72,
      pulseG: 240,
      pulseB: 255,
      topBandBoost: 0
    };
  }

  /**
   * Attaches the renderer to a canvas element and acquires its 2D context.
   * Returns true if initialized cleanly, false if already disposed or context unavailable.
   */
  initialize(canvas: HTMLCanvasElement): boolean {
    if (this.disposed) return false;
    if (this.initialized && this.canvas === canvas && this.ctx) {
      return true;
    }

    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      return false;
    }

    this.canvas = canvas;
    this.ctx = context;
    this.initialized = true;
    return true;
  }

  /**
   * Resizes the canvas backing buffer and CSS viewport dimensions.
   * Caps DPR at `maxDpr` (default 2) to maintain smooth mobile performance.
   */
  resize(width: number, height: number, devicePixelRatio = 1): CanvasViewportMetrics {
    const safeW = Number.isFinite(width) && width > 0 ? width : 1280;
    const safeH = Number.isFinite(height) && height > 0 ? height : 720;
    const rawDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    const clampedDpr = Math.min(rawDpr, this.maxDpr);

    this.viewW = safeW;
    this.viewH = safeH;
    this.dpr = clampedDpr;

    if (this.canvas && !this.disposed) {
      this.canvas.width = Math.round(safeW * clampedDpr);
      this.canvas.height = Math.round(safeH * clampedDpr);
      if (this.canvas.style) {
        this.canvas.style.width = `${safeW}px`;
        this.canvas.style.height = `${safeH}px`;
      }
    }

    return {
      width: this.viewW,
      height: this.viewH,
      dpr: this.dpr
    };
  }

  getViewport(): CanvasViewportMetrics {
    return {
      width: this.viewW,
      height: this.viewH,
      dpr: this.dpr
    };
  }

  isInitialized(): boolean {
    return this.initialized && !this.disposed && this.ctx !== null;
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Renders one complete frame from the provided read-only simulation state.
   * Synchronously reads from `frame`, never mutates it, and retains zero references after return.
   */
  render(frame: CanvasRenderFrameState): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed || !frame) return;

    const viewW = this.viewW;
    const viewH = this.viewH;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Decaying trauma^2 camera shake
    if (frame.trauma > 0.001) {
      const shake = frame.trauma * frame.trauma * 12;
      ctx.translate((this.random() - 0.5) * 2 * shake, (this.random() - 0.5) * 2 * shake);
    }

    // 1. Deep Abyssal Gradient Backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, viewH);
    bgGrad.addColorStop(0, rgbStr(frame.palette.bgTop, 1));
    bgGrad.addColorStop(1, rgbStr(frame.palette.bgBottom, 1));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(-20, -20, viewW + 40, viewH + 40);

    // 2. Floating Marine Snow
    ctx.fillStyle = MARINE_SNOW_FILL;
    const snow = frame.snowParticles;
    for (let i = 0; i < snow.length; i++) {
      const s = snow[i];
      ctx.globalAlpha = s.alpha;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (frame.mode !== 'title') {
      if (frame.boss) drawLeviathan(ctx, frame.boss, viewW, this.viewH);
      else {
        this.renderCurrents(ctx, frame, viewW);
        this.renderTunnelWalls(ctx, frame);
        drawEnvironment(ctx, frame, viewW, this.viewH);
        this.renderSafeGapBeacon(ctx, frame);
        this.renderPlankton(ctx, frame);
      }
    }

    // Sonar Waves illuminate the corridor behind creatures so rings never slice across hazard or player silhouettes
    this.renderSonarPulses(ctx, frame);

    if (frame.mode !== 'title') {
      this.renderHazards(ctx, frame);
    }

    // Pooled Particles
    this.renderParticles(ctx, frame);

    // Player Bioluminescent Creature
    if (frame.mode !== 'title' && (!frame.pendingGameOver || frame.defeatTimer > 0.25)) {
      this.renderPlayer(ctx, frame);
    }

    // Floating Stealth / Pickup Texts
    this.renderFloatingTexts(ctx, frame);

    // Subtle peripheral vignette when at 1 life
    if (frame.mode === 'playing' && frame.lives === 1) {
      const pulse = 0.14 + 0.07 * Math.sin(frame.time * 4.5);
      const vig = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.5,
        Math.min(viewW, viewH) * 0.34,
        viewW * 0.5,
        viewH * 0.5,
        Math.max(viewW, viewH) * 0.72
      );
      vig.addColorStop(0, 'rgba(255, 60, 96, 0)');
      vig.addColorStop(1, `rgba(255, 48, 88, ${pulse.toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    ctx.restore();
  }

  /**
   * Releases references to the DOM canvas and 2D rendering context.
   * Safe to call multiple times.
   */
  dispose(): void {
    this.disposed = true;
    this.initialized = false;
    this.ctx = null;
    this.canvas = null;
    this.hazardRenderCtx.palette = undefined;
    this.amphiVisualState.initialized = false;
  }

  private renderTunnelWalls(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    const slices = frame.slices;
    if (slices.length < 3) return;

    const px = frame.player.x;
    const py = frame.player.y;
    const wallColor = frame.palette.wall;
    const accentColor = frame.palette.accent;
    const time = frame.time;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < slices.length - 1; i++) {
      const prev = slices[i - 1];
      const curr = slices[i];
      const next = slices[i + 1];

      // Subtle core proximity reveal (only within ~88px of creature)
      const proxL = Math.max(0, 1 - Math.hypot(curr.leftX - px, curr.y - py) / 92) * 0.36;
      const proxR = Math.max(0, 1 - Math.hypot(curr.rightX - px, curr.y - py) / 92) * 0.36;

      const visL = Math.max(curr.revealLeft, proxL);
      const visR = Math.max(curr.revealRight, proxR);

      if (visL > 0.02) {
        const p0x = (prev.leftX + curr.leftX) * 0.5;
        const p0y = (prev.y + curr.y) * 0.5;
        const p1x = (curr.leftX + next.leftX) * 0.5;
        const p1y = (curr.y + next.y) * 0.5;

        ctx.fillStyle = rgbStr(wallColor, visL * 0.075);
        ctx.beginPath();
        ctx.moveTo(p0x - 34, p0y);
        ctx.lineTo(p0x, p0y);
        ctx.quadraticCurveTo(curr.leftX, curr.y, p1x, p1y);
        ctx.lineTo(p1x - 34, p1y);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(p0x, p0y);
        ctx.quadraticCurveTo(curr.leftX, curr.y, p1x, p1y);
        ctx.strokeStyle = rgbStr(wallColor, visL * 0.22);
        ctx.lineWidth = 12;
        ctx.stroke();

        ctx.strokeStyle = rgbStr(wallColor, visL * 0.92);
        ctx.lineWidth = 2.6;
        ctx.stroke();

        if (curr.hasKelp && visL > 0.12) {
          const sway = Math.sin(time * 2.2 + curr.kelpPhase) * 9;
          ctx.strokeStyle = rgbStr(accentColor, visL * 0.55);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(curr.leftX, curr.y);
          ctx.quadraticCurveTo(curr.leftX + 18, curr.y - 10 + sway, curr.leftX + 26, curr.y - 24 + sway);
          ctx.stroke();
        }
      }

      if (visR > 0.02) {
        const p0x = (prev.rightX + curr.rightX) * 0.5;
        const p0y = (prev.y + curr.y) * 0.5;
        const p1x = (curr.rightX + next.rightX) * 0.5;
        const p1y = (curr.y + next.y) * 0.5;

        ctx.fillStyle = rgbStr(wallColor, visR * 0.075);
        ctx.beginPath();
        ctx.moveTo(p0x + 34, p0y);
        ctx.lineTo(p0x, p0y);
        ctx.quadraticCurveTo(curr.rightX, curr.y, p1x, p1y);
        ctx.lineTo(p1x + 34, p1y);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(p0x, p0y);
        ctx.quadraticCurveTo(curr.rightX, curr.y, p1x, p1y);
        ctx.strokeStyle = rgbStr(wallColor, visR * 0.22);
        ctx.lineWidth = 12;
        ctx.stroke();

        ctx.strokeStyle = rgbStr(wallColor, visR * 0.92);
        ctx.lineWidth = 2.6;
        ctx.stroke();

        if (curr.hasKelp && visR > 0.12) {
          const sway = Math.sin(time * 2.2 + curr.kelpPhase) * 9;
          ctx.strokeStyle = rgbStr(accentColor, visR * 0.55);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(curr.rightX, curr.y);
          ctx.quadraticCurveTo(
            curr.rightX - 18,
            curr.y - 10 + sway,
            curr.rightX - 26,
            curr.y - 24 + sway
          );
          ctx.stroke();
        }
      }
    }
  }

  private renderCurrents(
    ctx: CanvasRenderingContext2D,
    frame: CanvasRenderFrameState,
    viewW: number
  ): void {
    const currents = frame.currents;
    const py = frame.player.y;
    const currentColor = frame.palette.current;
    const time = frame.time;

    for (let i = 0; i < currents.length; i++) {
      const c = currents[i];
      const prox = Math.max(0, 1 - Math.abs(c.y + c.height * 0.5 - py) / 110) * 0.25;
      const vis = Math.max(c.reveal, prox);
      if (vis <= 0.02) continue;

      ctx.fillStyle = rgbStr(currentColor, vis * 0.07);
      ctx.fillRect(0, c.y, viewW, c.height);

      ctx.strokeStyle = rgbStr(currentColor, vis * 0.48);
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      const dir = c.forceX > 0 ? 1 : -1;
      for (let row = 0; row < 4; row++) {
        const ry = c.y + 14 + row * ((c.height - 28) / 3);
        const offset = (((c.phase * 48 + row * 70) % 160) + 160) % 160;
        const waveY = Math.sin(time * 3 + row) * 4;
        for (let x = -160 + offset; x < viewW + 80; x += 160) {
          ctx.beginPath();
          ctx.moveTo(x, ry);
          ctx.quadraticCurveTo(x + dir * 24, ry + waveY, x + dir * 48, ry);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x + dir * 48, ry);
          ctx.lineTo(x + dir * 42, ry - 3.5);
          ctx.moveTo(x + dir * 48, ry);
          ctx.lineTo(x + dir * 42, ry + 3.5);
          ctx.stroke();
        }
      }
    }
  }

  private renderSafeGapBeacon(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    const b = frame.gapBeacon;
    if (b.reveal <= 0.02) return;

    const accent = frame.palette.accent;
    const alpha = Math.min(1, b.reveal / 0.8) * 0.58;
    const grad = ctx.createRadialGradient(b.x, b.y, 2, b.x, b.y, 44);
    grad.addColorStop(0, rgbStr(accent, alpha * 0.55));
    grad.addColorStop(1, rgbStr(accent, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 44, 0, Math.PI * 2);
    ctx.fill();

    const bob = Math.sin(frame.time * 5) * 3;
    ctx.strokeStyle = rgbStr(accent, alpha * 0.92);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(b.x - 10, b.y - 4 + bob);
    ctx.lineTo(b.x, b.y + 6 + bob);
    ctx.lineTo(b.x + 10, b.y - 4 + bob);
    ctx.stroke();
  }

  private renderPlankton(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    const plankton = frame.plankton;
    const px = frame.player.x;
    const py = frame.player.y;

    for (let i = 0; i < plankton.length; i++) {
      const p = plankton[i];
      if (p.collected) continue;
      const dist = Math.hypot(p.x - px, p.y - py);
      const naturalGlint = 0.12 + 0.07 * Math.sin(p.phase * 1.4);
      const prox = Math.max(0, 1 - dist / 95) * 0.55;
      const vis = Math.max(p.reveal, prox, naturalGlint);

      const gx = p.x + Math.cos(p.phase) * 3.5;
      const gy = p.y + Math.sin(p.phase * 1.3) * 3.5;

      const haloR = 16 + vis * 10;
      const grad = ctx.createRadialGradient(gx, gy, 1, gx, gy, haloR);
      grad.addColorStop(0, `rgba(255, 232, 145, ${(vis * 0.85).toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(255, 206, 86, ${(vis * 0.34).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255, 206, 86, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, haloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(255, 246, 204, ${Math.min(1, vis * 1.1).toFixed(3)})`;
      for (let m = 0; m < 3; m++) {
        const a = p.phase + m * 2.1;
        ctx.beginPath();
        ctx.arc(gx + Math.cos(a) * 4.2, gy + Math.sin(a) * 4.2, m === 0 ? 2.8 : 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private renderHazards(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    const hazards = frame.hazards;
    if (!hazards || hazards.length === 0) return;

    const px = frame.player.x;
    const py = frame.player.y;
    const pulses = frame.pulses;
    const viewH = this.viewH;

    this.hazardRenderCtx.palette = frame.palette;
    this.hazardRenderCtx.time = frame.time;

    try {
      for (let i = 0; i < hazards.length; i++) {
        const h = hazards[i];
        if (!h) continue;
        const vis = evaluateHazardVisualLighting(h, px, py, viewH, pulses, this.hazardRenderCtx);
        if (vis <= 0.02) continue;

        if (h.type === 'jellyfish' && h.species) drawVariant(ctx, h, vis);
        else drawHazard(ctx, h, vis, this.hazardRenderCtx);
      }
    } finally {
      // Never retain a reference to frame.palette after render() returns
      this.hazardRenderCtx.palette = undefined;
    }
  }

  private renderSonarPulses(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    const pulses = frame.pulses;
    const time = frame.time;

    for (let i = 0; i < pulses.length; i++) {
      const w = pulses[i];
      if (!w.active) continue;
      const safeRadius = Math.max(1, w.radius);
      const progress = safeRadius / Math.max(1, w.maxRadius);
      const fade = Math.pow(Math.max(0, 1 - progress), 1.35);
      if (fade <= 0.01) continue;

      ctx.beginPath();
      const distortAmp = (w.isCharged ? 4.2 : 2.6) * (0.35 + progress * 0.65);
      for (let s = 0; s <= PULSE_SEGMENTS; s++) {
        const ang = (s / PULSE_SEGMENTS) * Math.PI * 2;
        const wobble =
          Math.sin(ang * 5 + time * 4.2 + w.seed) * distortAmp +
          Math.cos(ang * 3 - time * 2.8) * (distortAmp * 0.45);
        const r = safeRadius + wobble;
        const px = w.x + Math.cos(ang) * r;
        const py = w.y + Math.sin(ang) * r;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      ctx.strokeStyle = `rgba(${w.r},${w.g},${w.b},${(fade * (w.isCharged ? 0.14 : 0.09)).toFixed(3)})`;
      ctx.lineWidth = w.isCharged ? 26 : 16;
      ctx.stroke();

      ctx.strokeStyle = `rgba(${w.r},${w.g},${w.b},${(fade * 0.34).toFixed(3)})`;
      ctx.lineWidth = w.isCharged ? 7.5 : 5;
      ctx.stroke();

      ctx.strokeStyle = `rgba(${Math.min(255, w.r + 60)},${Math.min(255, w.g + 40)},${Math.min(255, w.b + 40)},${(fade * 0.92).toFixed(3)})`;
      ctx.lineWidth = w.isCharged ? 2.4 : 1.7;
      ctx.stroke();

      if (w.isCharged && safeRadius > 28) {
        ctx.strokeStyle = `rgba(${w.r},${w.g},${w.b},${(fade * 0.42).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(w.x, w.y, safeRadius * 0.86, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private renderPlayer(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    drawEvolution(ctx, frame);
    drawAmphiLarva(ctx, frame, this.amphiVisualState);
  }

  private renderParticles(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    const particles = frame.particles;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.active) continue;
      const radius = Math.max(0, p.size * (0.45 + Math.max(0, p.alpha) * 0.55));
      if (radius <= 0) continue;
      ctx.fillStyle = `rgba(${p.r},${p.g},${p.b},${(Math.max(0, p.alpha) * 0.85).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderFloatingTexts(ctx: CanvasRenderingContext2D, frame: CanvasRenderFrameState): void {
    const texts = frame.floatingTexts;
    ctx.font = FLOATING_TEXT_FONT;
    ctx.textAlign = 'center';
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      if (!t.active) continue;
      const lifeRatio = t.maxLife > 0 ? t.life / t.maxLife : 0;
      const a = Math.max(0, Math.min(1, lifeRatio * 1.4));
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(2, 8, 18, 0.75)';
      ctx.fillText(t.text, t.x + 1, t.y + 1);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }
}

export function createCanvasRenderer(options: CanvasRendererOptions = {}): CanvasRenderer {
  return new CanvasRenderer(options);
}
