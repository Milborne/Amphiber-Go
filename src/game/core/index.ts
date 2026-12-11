import { BIOMES, getBiome, getBiomeIndex } from './biomes';
import { CONFIG, PLAYER_PHYSICS } from './config';
import { generateTunnelSlice, getDifficulty, sampleTunnelAtY } from './difficulty';
import { reactHazardToPulse } from './hazards';
import { clamp, clampDt, lerp, normalizeAngleDelta } from './math';
import {
  applyDamage,
  checkTunnelWallCollision,
  createPlayerState,
  stepPlayerMovement
} from './player';
import { createSeededRng, generateRunSeed, normalizeSeed } from './random';
import {
  computeChargeRatio,
  computePlanktonReward,
  computePulseParams,
  regenerateEnergy
} from './sonar';
import {
  getUpgradeCost,
  getUpgradeModifiers,
  hasAffordableUpgrade,
  normalizeUpgrades,
  purchaseUpgrade,
  UPGRADES
} from './upgrades';
import {
  appendOpeningPlankton,
  appendProceduralWorldSlice,
  selectHazardType
} from './worldGen';

export * from './types';
export type { RandomSeed, SeededRng } from './random';
export type {
  AppendWorldSliceParams,
  CoralHazardEntity,
  CurrentEntity,
  HazardEntity,
  JellyfishHazardEntity,
  PlanktonEntity,
  SleeperHazardEntity,
  WorldContainers,
  WorldSlice
} from './worldGen';
export {
  BIOMES,
  CONFIG,
  PLAYER_PHYSICS,
  UPGRADES,
  clamp,
  clampDt,
  lerp,
  normalizeAngleDelta,
  getBiomeIndex,
  getBiome,
  normalizeUpgrades,
  getUpgradeCost,
  getUpgradeModifiers,
  purchaseUpgrade,
  hasAffordableUpgrade,
  getDifficulty,
  generateTunnelSlice,
  sampleTunnelAtY,
  normalizeSeed,
  generateRunSeed,
  createSeededRng,
  selectHazardType,
  appendOpeningPlankton,
  appendProceduralWorldSlice,
  computeChargeRatio,
  computePulseParams,
  regenerateEnergy,
  computePlanktonReward,
  createPlayerState,
  stepPlayerMovement,
  checkTunnelWallCollision,
  applyDamage,
  reactHazardToPulse
};

/**
 * Facade aggregating the extracted pure core modules for runtime consumption.
 * Preserves the exact API surface previously defined inline in index.html.
 */
export const AmphiberCore = {
  BIOMES,
  CONFIG,
  PLAYER_PHYSICS,
  UPGRADES,
  normalizeUpgrades,
  getUpgradeCost,
  getUpgradeModifiers,
  purchaseUpgrade,
  hasAffordableUpgrade,
  clamp,
  clampDt,
  lerp,
  normalizeAngleDelta,
  getBiomeIndex,
  getBiome,
  getDifficulty,
  computeChargeRatio,
  computePulseParams,
  regenerateEnergy,
  computePlanktonReward,
  generateTunnelSlice,
  sampleTunnelAtY,
  normalizeSeed,
  generateRunSeed,
  createSeededRng,
  selectHazardType,
  appendOpeningPlankton,
  appendProceduralWorldSlice,
  createPlayerState,
  stepPlayerMovement,
  checkTunnelWallCollision,
  reactHazardToPulse,
  applyDamage
} as const;
