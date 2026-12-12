import { getBiomeIndex } from './biomes';
import { generateTunnelSlice, getDifficulty } from './difficulty';
import { clamp } from './math';
import type { SeededRng } from './random';
import type { CreatureType, EnemyFamily, HazardType } from './types';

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
  stun?: number;
}

export interface JellyfishHazardEntity {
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
  stun?: number;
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
  stun?: number;
}

export type CreatureState = 'idle' | 'telegraph' | 'attack' | 'recover' | 'flee';

/**
 * Generic entity shared by the nine extended creature families. Behaviour lives in
 * `src/game/systems/creatures.ts`, artwork in `src/render/art/creatureArt.ts`.
 */
export interface CreatureEntity {
  type: CreatureType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  baseRadius: number;
  reveal: number;
  revealDur: number;
  phase: number;
  angle: number;
  side: -1 | 1;
  state: CreatureState;
  timer: number;
  telegraph: number;
  cooldown: number;
  aggression: number;
  homeX: number;
  homeY: number;
  targetX: number;
  targetY: number;
  /** Family-specific scalar: eel strike length, puffer inflation, sentinel sweep, ray amplitude. */
  extend: number;
  reach: number;
  stun?: number;
}

export type HazardEntity = CoralHazardEntity | JellyfishHazardEntity | SleeperHazardEntity | CreatureEntity;

export const CREATURE_TYPES: readonly CreatureType[] = Object.freeze([
  'angler',
  'eel',
  'puffer',
  'squid',
  'shrimp',
  'ray',
  'stalker',
  'wraith',
  'sentinel'
]);

export const ENEMY_FAMILIES: readonly EnemyFamily[] = Object.freeze([
  'jellyfish',
  'sleeper',
  'coral',
  ...CREATURE_TYPES
]);

export function isCreature(h: HazardEntity): h is CreatureEntity {
  return h.type !== 'jellyfish' && h.type !== 'sleeper' && h.type !== 'coral';
}

/** Per-biome spawn weights (index = biome index incl. lair). */
export const SPAWN_TABLES: readonly (readonly [EnemyFamily, number][])[] = Object.freeze([
  [['jellyfish', 0.4], ['coral', 0.18], ['sleeper', 0.14], ['puffer', 0.14], ['ray', 0.08], ['shrimp', 0.06]],
  [['sleeper', 0.26], ['jellyfish', 0.18], ['coral', 0.1], ['eel', 0.18], ['puffer', 0.1], ['squid', 0.1], ['ray', 0.08]],
  [['coral', 0.22], ['sleeper', 0.18], ['jellyfish', 0.1], ['shrimp', 0.2], ['eel', 0.14], ['angler', 0.16]],
  [['jellyfish', 0.18], ['sleeper', 0.14], ['angler', 0.2], ['squid', 0.16], ['stalker', 0.18], ['wraith', 0.14]],
  [['wraith', 0.24], ['jellyfish', 0.14], ['coral', 0.12], ['ray', 0.14], ['shrimp', 0.12], ['stalker', 0.12], ['puffer', 0.12]],
  [['sentinel', 0.3], ['eel', 0.14], ['stalker', 0.16], ['shrimp', 0.12], ['angler', 0.12], ['sleeper', 0.16]],
  [['stalker', 0.3], ['wraith', 0.2], ['angler', 0.2], ['jellyfish', 0.3]]
]);

/** Selects any of the 12 enemy families using the biome's spawn table. */
export function selectEnemyFamily(biomeIdx: number, roll: number): EnemyFamily {
  const table = SPAWN_TABLES[Math.max(0, Math.min(SPAWN_TABLES.length - 1, biomeIdx))];
  let total = 0;
  for (const [, w] of table) total += w;
  let acc = 0;
  const r = Math.max(0, Math.min(0.999999, roll)) * total;
  for (const [family, w] of table) {
    acc += w;
    if (r < acc) return family;
  }
  return table[table.length - 1][0];
}

export interface SliceGeometryLike {
  readonly leftX: number;
  readonly rightX: number;
  readonly centerX: number;
  readonly gapWidth: number;
}

/** Deterministically creates an extended creature inside a tunnel slice. */
export function createCreature(
  type: CreatureType,
  geom: SliceGeometryLike,
  sliceY: number,
  rng: SeededRng
): CreatureEntity {
  const onLeft = rng.next() < 0.5;
  const side: -1 | 1 = onLeft ? -1 : 1;
  const inner = (pad: number) =>
    clamp(
      geom.centerX + (rng.next() - 0.5) * geom.gapWidth * 0.6,
      geom.leftX + pad,
      geom.rightX - pad
    );
  let x = inner(36);
  let radius = 15;
  let reach = 0;
  let extend = 0;
  switch (type) {
    case 'angler':
      radius = 16;
      x = onLeft ? geom.leftX + 30 : geom.rightX - 30;
      break;
    case 'eel':
      radius = 9;
      x = onLeft ? geom.leftX + 4 : geom.rightX - 4;
      reach = geom.gapWidth * 0.55;
      break;
    case 'puffer':
      radius = 13;
      break;
    case 'squid':
      radius = 14;
      break;
    case 'shrimp':
      radius = 11;
      x = onLeft ? geom.leftX + 10 : geom.rightX - 10;
      break;
    case 'ray':
      radius = 19;
      extend = geom.gapWidth * (0.22 + rng.next() * 0.14);
      x = geom.centerX;
      break;
    case 'stalker':
      radius = 17;
      break;
    case 'wraith':
      radius = 16;
      break;
    case 'sentinel':
      radius = 14;
      extend = -Math.PI / 2;
      break;
  }
  return {
    type,
    x,
    y: sliceY,
    vx: 0,
    vy: 0,
    radius,
    baseRadius: radius,
    reveal: 0,
    revealDur: 2.8,
    phase: rng.next() * Math.PI * 2,
    angle: onLeft ? 0 : Math.PI,
    side,
    state: 'idle',
    timer: 0,
    telegraph: 0,
    cooldown: 0,
    aggression: 0,
    homeX: x,
    homeY: sliceY,
    targetX: x,
    targetY: sliceY,
    extend,
    reach
  };
}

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
  /** Horizontal offset of the generation band inside the logical frame (diagonal flows). */
  readonly usableOffset?: number;
  /** Extra corridor width ratio (flow transitions, whirlpools, safe routes). */
  readonly gapBoost?: number;
  /** Multiplier applied to hazard spawn chance (creature swarm events). */
  readonly hazardDensityMult?: number;
  /** Forces a biome (e.g. the Leviathan lair) instead of depth cycling. */
  readonly biomeOverride?: number;
}

/**
 * Selects a sound-reactive hazard archetype using the exact per-biome distribution weights.
 */
export function selectHazardType(biomeIdx: number, roll: number): HazardType {
  if (biomeIdx === 0) {
    return roll < 0.58 ? 'jellyfish' : roll < 0.80 ? 'coral' : 'sleeper';
  }
  if (biomeIdx === 1) {
    return roll < 0.52 ? 'sleeper' : roll < 0.80 ? 'jellyfish' : 'coral';
  }
  if (biomeIdx === 2) {
    return roll < 0.42 ? 'coral' : roll < 0.76 ? 'sleeper' : 'jellyfish';
  }
  return roll < 0.45 ? 'jellyfish' : roll < 0.80 ? 'sleeper' : 'coral';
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
  const offset = params.usableOffset ?? 0;
  const rawGeom = generateTunnelSlice(lastCenterX - offset, viewW, projectedDepth, rng.next(), params.gapBoost ?? 0);
  const geom =
    offset !== 0
      ? {
          leftX: rawGeom.leftX + offset,
          rightX: rawGeom.rightX + offset,
          centerX: rawGeom.centerX + offset,
          gapWidth: rawGeom.gapWidth
        }
      : rawGeom;
  const biomeIdx = params.biomeOverride ?? getBiomeIndex(projectedDepth);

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
    hasKelp: (biomeIdx === 1 && sliceCounter % 2 === 0) || (biomeIdx === 4 && sliceCounter % 3 === 0)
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
  if (projectedDepth > 75 && sliceCounter % 4 === 0 && rng.next() < diff.hazardDensity * 0.72 * (params.hazardDensityMult ?? 1)) {
    const type = selectEnemyFamily(biomeIdx, rng.next());

    if (type !== 'coral' && type !== 'jellyfish' && type !== 'sleeper') {
      world.hazards.push(createCreature(type, geom, sliceY, rng));
    } else if (type === 'coral') {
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
      const sideBias =
        (rng.next() < 0.5 ? -1 : 1) * (geom.gapWidth * (0.18 + rng.next() * 0.24));
      const jx = clamp(geom.centerX + sideBias, geom.leftX + 36, geom.rightX - 36);
      world.hazards.push({
        type: 'jellyfish',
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
      const sideBias =
        (rng.next() < 0.5 ? -1 : 1) * (geom.gapWidth * (0.2 + rng.next() * 0.22));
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
