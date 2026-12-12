import { getBiomeIndex } from './biomes';
import { generateTunnelSlice, getDifficulty } from './difficulty';
import { clamp } from './math';
import type { SeededRng } from './random';
import type { HazardType } from './types';

export interface WorldSlice {
  y: number;
  leftX: number;
  rightX: number;
  centerX: number;
  gapWidth: number;
  revealLeft: number;
  revealRight: number;
  revealMaxDur: number;
  kelpPhase: number;
  hasKelp: boolean;
}

export interface PlanktonEntity {
  x: number;
  y: number;
  phase: number;
  reveal: number;
  collected: boolean;
}

export interface CurrentEntity {
  y: number;
  height: number;
  forceX: number;
  reveal: number;
  phase: number;
}

export interface CoralHazardEntity {
  type: 'coral';
  x: number;
  y: number;
  side: -1 | 1;
  radius: number;
  reveal: number;
  revealDur: number;
  cooldown: number;
  telegraph: number;
  triggered: boolean;
  phase: number;
}

export interface JellyfishHazardEntity {
  species?: 'urchin' | 'puffer' | 'squid';
  exposed?: number;
  type: 'jellyfish';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  reveal: number;
  revealDur: number;
  alert: number;
  telegraph: number;
  targetX: number;
  targetY: number;
  agitation: number;
  phase: number;
}

export interface SleeperHazardEntity {
  type: 'sleeper';
  x: number;
  y: number;
  vx: number;
  vy: number;
  dashVx: number;
  dashVy: number;
  angle: number;
  radius: number;
  reveal: number;
  revealDur: number;
  awake: boolean;
  dashing: boolean;
  telegraph: number;
  dashTimer: number;
  phase: number;
}

export type HazardEntity = CoralHazardEntity | JellyfishHazardEntity | SleeperHazardEntity;

export interface WorldContainers {
  slices: WorldSlice[];
  plankton: PlanktonEntity[];
  currents: CurrentEntity[];
  hazards: HazardEntity[];
}

export interface AppendWorldSliceParams {
  readonly lastCenterX: number;
  readonly viewW: number;
  readonly sliceY: number;
  readonly projectedDepth: number;
  readonly sliceCounter: number;
  readonly allowSpawns: boolean;
}

/**
 * Selects a sound-reactive hazard archetype using the exact per-biome distribution weights.
 */
export function selectHazardType(biomeIdx: number, roll: number): HazardType {
  if (biomeIdx === 0) {
    return roll < 0.58 ? 'jellyfish' : roll < 0.8 ? 'coral' : 'sleeper';
  }
  if (biomeIdx === 1) {
    return roll < 0.52 ? 'sleeper' : roll < 0.8 ? 'jellyfish' : 'coral';
  }
  if (biomeIdx === 2) {
    return roll < 0.42 ? 'coral' : roll < 0.76 ? 'sleeper' : 'jellyfish';
  }
  return roll < 0.45 ? 'jellyfish' : roll < 0.8 ? 'sleeper' : 'coral';
}

/**
 * Seeds the two welcoming opening plankton motes directly along the safe starting path.
 */
export function appendOpeningPlankton(
  plankton: PlanktonEntity[],
  viewW: number,
  viewH: number,
  rng: SeededRng
): void {
  plankton.push({
    x: viewW * 0.5 + (rng.next() - 0.5) * 40,
    y: viewH * 0.64,
    phase: rng.next() * 6.28,
    reveal: 0.75,
    collected: false
  });
  plankton.push({
    x: viewW * 0.5 + (rng.next() - 0.5) * 60,
    y: viewH * 0.82,
    phase: rng.next() * 6.28,
    reveal: 0.55,
    collected: false
  });
}

/**
 * Deterministically appends one procedural tunnel slice and its associated gameplay
 * encounters (plankton, underwater currents, and sound-reactive hazards) into world containers.
 * Returns the new corridor centerX for chaining to the next slice.
 */
export function appendProceduralWorldSlice(
  world: WorldContainers,
  params: AppendWorldSliceParams,
  rng: SeededRng
): number {
  const { lastCenterX, viewW, sliceY, projectedDepth, sliceCounter, allowSpawns } = params;
  const geom = generateTunnelSlice(lastCenterX, viewW, projectedDepth, rng.next());
  const biomeIdx = getBiomeIndex(projectedDepth);

  world.slices.push({
    y: sliceY,
    leftX: geom.leftX,
    rightX: geom.rightX,
    centerX: geom.centerX,
    gapWidth: geom.gapWidth,
    revealLeft: 0,
    revealRight: 0,
    revealMaxDur: 2.8,
    kelpPhase: rng.next() * Math.PI * 2,
    hasKelp: biomeIdx === 1 && sliceCounter % 2 === 0
  });

  if (!allowSpawns) {
    return geom.centerX;
  }

  const diff = getDifficulty(projectedDepth);

  // 1. Plankton cluster along or slightly offset from safe path
  if (sliceCounter % 5 === 0 && rng.next() < 0.78) {
    const offset = (rng.next() - 0.5) * (geom.gapWidth * 0.55);
    const px = clamp(geom.centerX + offset, geom.leftX + 34, geom.rightX - 34);
    const count = rng.next() < 0.42 ? 2 : 1;
    for (let c = 0; c < count; c++) {
      world.plankton.push({
        x: px + (c === 1 ? (rng.next() - 0.5) * 34 : 0),
        y: sliceY + c * 26,
        phase: rng.next() * Math.PI * 2,
        reveal: 0,
        collected: false
      });
    }
  }

  // 2. Underwater Current Bands
  if (projectedDepth > 130 && sliceCounter % 11 === 0 && rng.next() < diff.currentChance) {
    const dir = rng.next() < 0.5 ? -1 : 1;
    world.currents.push({
      y: sliceY,
      height: 76 + rng.next() * 44,
      forceX: dir * (130 + diff.narrowFactor * 115),
      reveal: 0,
      phase: rng.next() * 10
    });
  }

  // 3. Sound-Reactive Hazards (never blocking entire safe corridor)
  if (projectedDepth > 75 && sliceCounter % 7 === 0 && rng.next() < diff.hazardDensity * 0.72) {
    const type = selectHazardType(biomeIdx, rng.next());

    if (type === 'coral') {
      const onLeft = rng.next() < 0.5;
      world.hazards.push({
        type: 'coral',
        x: onLeft ? geom.leftX + 12 : geom.rightX - 12,
        y: sliceY,
        side: onLeft ? -1 : 1,
        radius: 17,
        reveal: 0,
        revealDur: 2.8,
        cooldown: 0,
        telegraph: 0,
        triggered: false,
        phase: rng.next() * 6.28
      });
    } else if (type === 'jellyfish') {
      const sideBias = (rng.next() < 0.5 ? -1 : 1) * (geom.gapWidth * (0.18 + rng.next() * 0.24));
      const jx = clamp(geom.centerX + sideBias, geom.leftX + 36, geom.rightX - 36);
      world.hazards.push({
        type: 'jellyfish',
        species:
          biomeIdx === 2 ? 'urchin' : biomeIdx === 3 ? 'squid' : biomeIdx === 4 ? 'puffer' : undefined,
        x: jx,
        y: sliceY,
        vx: 0,
        vy: 0,
        radius: 16,
        reveal: 0,
        revealDur: 2.8,
        alert: 0,
        telegraph: 0,
        targetX: jx,
        targetY: sliceY,
        agitation: 1,
        phase: rng.next() * 6.28
      });
    } else {
      const sideBias = (rng.next() < 0.5 ? -1 : 1) * (geom.gapWidth * (0.2 + rng.next() * 0.22));
      const sx = clamp(geom.centerX + sideBias, geom.leftX + 38, geom.rightX - 38);
      world.hazards.push({
        type: 'sleeper',
        x: sx,
        y: sliceY,
        vx: 0,
        vy: 0,
        dashVx: 0,
        dashVy: 0,
        angle: rng.next() < 0.5 ? 0 : Math.PI,
        radius: 15,
        reveal: 0,
        revealDur: 2.8,
        awake: false,
        dashing: false,
        telegraph: 0,
        dashTimer: 0,
        phase: rng.next() * 6.28
      });
    }
  }

  return geom.centerX;
}
