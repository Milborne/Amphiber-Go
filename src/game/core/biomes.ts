import { CONFIG } from './config';
import type { BiomeDefinition } from './types';

/**
 * Six main biomes (500 m each, 0–3000 m) plus the Leviathan's lair final zone.
 * Index 6 (`lair`) is never returned by depth cycling; it is entered explicitly
 * by the expedition boss encounter.
 */
export const BIOMES: readonly BiomeDefinition[] = Object.freeze([
  {
    id: 'reef',
    name: 'Turquoise Reef',
    minDepth: 0,
    bgTop: [2, 9, 18],
    bgBottom: [5, 24, 34],
    wallColor: [56, 242, 255],
    accentColor: [94, 255, 194],
    hazardColor: [240, 110, 255],
    currentColor: [82, 232, 255],
    droneFreq: 55,
    droneFilter: 210,
    darkness: 0.34,
    particleStyle: 'bubbles',
    musicBpm: 85
  },
  {
    id: 'kelp',
    name: 'Green Kelp Forest',
    minDepth: 500,
    bgTop: [2, 12, 11],
    bgBottom: [6, 30, 24],
    wallColor: [78, 255, 184],
    accentColor: [184, 255, 110],
    hazardColor: [255, 196, 86],
    currentColor: [94, 255, 194],
    droneFreq: 49,
    droneFilter: 185,
    darkness: 0.44,
    particleStyle: 'spores',
    musicBpm: 100
  },
  {
    id: 'rift',
    name: 'Reddish Volcanic Rift',
    minDepth: 1000,
    bgTop: [12, 3, 7],
    bgBottom: [28, 8, 12],
    wallColor: [255, 102, 124],
    accentColor: [255, 184, 92],
    hazardColor: [255, 84, 152],
    currentColor: [255, 138, 102],
    droneFreq: 43.65,
    droneFilter: 245,
    darkness: 0.52,
    particleStyle: 'embers',
    musicBpm: 120
  },
  {
    id: 'abyss',
    name: 'Violet Abyss',
    minDepth: 1500,
    bgTop: [5, 2, 14],
    bgBottom: [18, 6, 36],
    wallColor: [192, 132, 252],
    accentColor: [88, 234, 255],
    hazardColor: [255, 94, 212],
    currentColor: [176, 126, 255],
    droneFreq: 38.89,
    droneFilter: 165,
    darkness: 0.64,
    particleStyle: 'motes',
    musicBpm: 95
  },
  {
    id: 'crystal',
    name: 'Crystal Cathedral',
    minDepth: 2000,
    bgTop: [3, 8, 20],
    bgBottom: [10, 22, 46],
    wallColor: [160, 220, 255],
    accentColor: [255, 255, 255],
    hazardColor: [120, 255, 236],
    currentColor: [180, 210, 255],
    droneFreq: 41.2,
    droneFilter: 320,
    darkness: 0.6,
    particleStyle: 'shards',
    musicBpm: 110
  },
  {
    id: 'city',
    name: 'Sunken City',
    minDepth: 2500,
    bgTop: [6, 6, 8],
    bgBottom: [18, 20, 24],
    wallColor: [255, 196, 96],
    accentColor: [96, 255, 214],
    hazardColor: [255, 72, 72],
    currentColor: [255, 214, 140],
    droneFreq: 36.7,
    droneFilter: 260,
    darkness: 0.7,
    particleStyle: 'sparks',
    musicBpm: 130
  },
  {
    id: 'lair',
    name: "Leviathan's Lair",
    minDepth: 3000,
    bgTop: [1, 1, 4],
    bgBottom: [14, 2, 10],
    wallColor: [255, 64, 120],
    accentColor: [255, 214, 120],
    hazardColor: [255, 40, 90],
    currentColor: [255, 90, 140],
    droneFreq: 32.7,
    droneFilter: 140,
    darkness: 0.8,
    particleStyle: 'void',
    musicBpm: 160
  }
]);

/** Number of biomes that cycle by depth (the lair is entered explicitly). */
export const MAIN_BIOME_COUNT = 6;
export const LAIR_BIOME_INDEX = 6;
export const LEVIATHAN_DEPTH = MAIN_BIOME_COUNT * 500;

export function getBiomeIndex(depthMeters: number): number {
  const idx = Math.floor(Math.max(0, depthMeters) / CONFIG.BIOME_INTERVAL_METERS);
  return idx % MAIN_BIOME_COUNT;
}

export function getBiome(depthMeters: number): BiomeDefinition {
  return BIOMES[getBiomeIndex(depthMeters)];
}
