import { CONFIG } from './config';
import { clamp, lerp, normalizeAngleDelta } from './math';

/**
 * Multidirectional currents.
 *
 * The simulation always runs in a *canonical* frame where the world scrolls toward −Y
 * (obstacles arrive from the bottom). Each flow direction is a camera rotation that maps
 * the canonical frame onto the screen, so every gameplay system works unchanged while the
 * player experiences descending, horizontal, ascending, diagonal and whirlpool sections.
 *
 * screen = C_screen + R(camAngle) · (p − C_logical)
 */
export type FlowDirection = 'down' | 'right' | 'left' | 'up' | 'diagRight' | 'diagLeft' | 'vortex';

export const FLOW_DIRECTIONS: readonly FlowDirection[] = [
  'down',
  'right',
  'left',
  'up',
  'diagRight',
  'diagLeft',
  'vortex'
];

/** Camera angle such that canonical "downstream" (0, 1) points where obstacles come FROM on screen. */
export const FLOW_ANGLE: Readonly<Record<FlowDirection, number>> = Object.freeze({
  down: 0,
  right: -Math.PI / 2,
  left: Math.PI / 2,
  up: Math.PI,
  diagRight: -Math.PI / 4,
  diagLeft: Math.PI / 4,
  vortex: 0
});

/** Where obstacles come from on screen (unit vector), used for HUD arrows. */
export function flowOriginVector(dir: FlowDirection): { x: number; y: number } {
  const a = FLOW_ANGLE[dir];
  return { x: -Math.sin(a), y: Math.cos(a) };
}

export interface LogicalFrame {
  readonly width: number;
  readonly height: number;
  /** Width of the corridor generation band (keeps diagonal corridors on screen). */
  readonly usableWidth: number;
  readonly usableOffset: number;
}

/** Logical (canonical) viewport covering the whole screen for a camera angle. */
export function computeLogicalFrame(dir: FlowDirection, screenW: number, screenH: number): LogicalFrame {
  const w = Math.max(1, screenW);
  const h = Math.max(1, screenH);
  if (dir === 'vortex') {
    // Open arena: the corridor spans the whole rotating square so walls stay near the edges
    const side = Math.hypot(w, h);
    return { width: side, height: side, usableWidth: side, usableOffset: 0 };
  }
  const a = FLOW_ANGLE[dir];
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const lw = Math.round((w * c + h * s) * 1000) / 1000;
  const lh = Math.round((w * s + h * c) * 1000) / 1000;
  if (dir === 'diagRight' || dir === 'diagLeft') {
    const usable = Math.min(w, h) * 0.86;
    return { width: lw, height: lh, usableWidth: usable, usableOffset: (lw - usable) * 0.5 };
  }
  return { width: lw, height: lh, usableWidth: lw, usableOffset: 0 };
}

/** Canonical → screen. */
export function canonicalToScreen(
  x: number,
  y: number,
  camAngle: number,
  frame: { width: number; height: number },
  screenW: number,
  screenH: number,
  out: { x: number; y: number }
): { x: number; y: number } {
  const dx = x - frame.width * 0.5;
  const dy = y - frame.height * 0.5;
  const c = Math.cos(camAngle);
  const s = Math.sin(camAngle);
  out.x = screenW * 0.5 + dx * c - dy * s;
  out.y = screenH * 0.5 + dx * s + dy * c;
  return out;
}

/** Screen → canonical. */
export function screenToCanonical(
  x: number,
  y: number,
  camAngle: number,
  frame: { width: number; height: number },
  screenW: number,
  screenH: number,
  out: { x: number; y: number }
): { x: number; y: number } {
  const dx = x - screenW * 0.5;
  const dy = y - screenH * 0.5;
  const c = Math.cos(-camAngle);
  const s = Math.sin(-camAngle);
  out.x = frame.width * 0.5 + dx * c - dy * s;
  out.y = frame.height * 0.5 + dx * s + dy * c;
  return out;
}

/* ---------------------------------------------------------------------
   PACE / RHYTHM TABLE (Phase 3 progression, tuned by playtesting)
   --------------------------------------------------------------------- */

export interface PaceTier {
  readonly depth: number;
  readonly pace: number;
  readonly labelKey: string;
}

export const PACE_TIERS: readonly PaceTier[] = Object.freeze([
  { depth: 0, pace: 1.0, labelKey: 'pace.learning' },
  { depth: 250, pace: 1.1, labelKey: 'pace.firstCurrents' },
  { depth: 500, pace: 1.25, labelKey: 'pace.horizontal' },
  { depth: 1000, pace: 1.4, labelKey: 'pace.dynamic' },
  { depth: 1500, pace: 1.55, labelKey: 'pace.shifts' },
  { depth: 2000, pace: 1.7, labelKey: 'pace.complex' },
  { depth: 2500, pace: 1.9, labelKey: 'pace.tension' }
]);

/** Rhythm multiplier with short smooth ramps between tiers (no sudden speed jumps). */
export function getPace(depthMeters: number): number {
  const d = Math.max(0, depthMeters);
  let idx = 0;
  for (let i = 0; i < PACE_TIERS.length; i++) if (d >= PACE_TIERS[i].depth) idx = i;
  const tier = PACE_TIERS[idx];
  const prev = PACE_TIERS[Math.max(0, idx - 1)];
  const ramp = clamp((d - tier.depth) / 40, 0, 1);
  return idx === 0 ? tier.pace : lerp(prev.pace, tier.pace, ramp);
}

export function getPaceTier(depthMeters: number): PaceTier {
  let tier = PACE_TIERS[0];
  for (const t of PACE_TIERS) if (depthMeters >= t.depth) tier = t;
  return tier;
}

/** Paced scroll speed in canonical px/s. */
export function getPacedScrollSpeed(depthMeters: number, extraMult = 1): number {
  return CONFIG.BASE_SCROLL_SPEED * getPace(depthMeters) * extraMult;
}

/* ---------------------------------------------------------------------
   FLOW SCHEDULER (deterministic per run seed)
   --------------------------------------------------------------------- */

export type FlowEventKind = 'none' | 'secret' | 'surge' | 'swarm';

/** Directions allowed to be chosen at a given depth. */
export function allowedFlowDirections(depthMeters: number): FlowDirection[] {
  if (depthMeters < 250) return [];
  if (depthMeters < 500) return ['right', 'left'];
  if (depthMeters < 1000) return ['right', 'left'];
  if (depthMeters < 1500) return ['right', 'left', 'up'];
  if (depthMeters < 2000) return ['right', 'left', 'up', 'diagRight', 'diagLeft', 'vortex'];
  return ['right', 'left', 'up', 'diagRight', 'diagLeft', 'vortex'];
}

/** Picks the next flow direction. Non-descending sections usually return to descent. */
export function pickNextFlow(current: FlowDirection, depthMeters: number, roll: number, roll2: number): FlowDirection {
  const allowed = allowedFlowDirections(depthMeters);
  if (allowed.length === 0) return 'down';
  if (current !== 'down') {
    const backChance = depthMeters < 1500 ? 0.75 : 0.5;
    if (roll < backChance) return 'down';
    const others = allowed.filter((d) => d !== current);
    return others.length ? others[Math.floor(roll2 * others.length) % others.length] : 'down';
  }
  return allowed[Math.floor(roll2 * allowed.length) % allowed.length];
}

/** Length (m) of the next flow segment. */
export function flowSegmentLength(dir: FlowDirection, depthMeters: number, roll: number): number {
  if (dir === 'down') {
    const base = depthMeters < 1000 ? 170 : depthMeters < 2000 ? 130 : 105;
    return base + roll * 80;
  }
  if (dir === 'vortex') return 60 + roll * 30;
  return 75 + roll * 60;
}

export function pickFlowEvent(depthMeters: number, roll: number): FlowEventKind {
  if (depthMeters < 300) return 'none';
  if (roll < 0.3) return 'secret';
  if (roll < 0.55) return 'surge';
  if (roll < 0.8) return 'swarm';
  return 'none';
}

/** Shortest signed rotation between two camera angles. */
export function angleDelta(from: number, to: number): number {
  return normalizeAngleDelta(to - from);
}

/** Smooth ease for camera transitions. */
export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}
