import { CONFIG } from './config';
import type { BiomeDefinition } from './types';

export const BIOMES: readonly BiomeDefinition[] = Object.freeze([
  {
    id: 'reef',
    name: 'Arrecife Turquesa',
    minDepth: 0,
    bgTop: [2, 9, 18],
    bgBottom: [5, 24, 34],
    wallColor: [56, 242, 255],
    accentColor: [94, 255, 194],
    hazardColor: [240, 110, 255],
    currentColor: [82, 232, 255],
    droneFreq: 55,
    droneFilter: 210
  },
  {
    id: 'kelp',
    name: 'Bosque de Kelp',
    minDepth: 500,
    bgTop: [2, 12, 11],
    bgBottom: [6, 30, 24],
    wallColor: [78, 255, 184],
    accentColor: [184, 255, 110],
    hazardColor: [255, 196, 86],
    currentColor: [94, 255, 194],
    droneFreq: 49,
    droneFilter: 185
  },
  {
    id: 'rift',
    name: 'Fisura Volcánica',
    minDepth: 1000,
    bgTop: [12, 3, 7],
    bgBottom: [28, 8, 12],
    wallColor: [255, 102, 124],
    accentColor: [255, 184, 92],
    hazardColor: [255, 84, 152],
    currentColor: [255, 138, 102],
    droneFreq: 43.65,
    droneFilter: 245
  },
  {
    id: 'abyss',
    name: 'Abismo Violeta',
    minDepth: 1500,
    bgTop: [5, 2, 14],
    bgBottom: [18, 6, 36],
    wallColor: [192, 132, 252],
    accentColor: [88, 234, 255],
    hazardColor: [255, 94, 212],
    currentColor: [176, 126, 255],
    droneFreq: 38.89,
    droneFilter: 165
  },
  {
    id: 'crystal',
    name: 'Catedral de Cristal',
    minDepth: 2000,
    bgTop: [7, 10, 38],
    bgBottom: [39, 25, 71],
    wallColor: [132, 204, 255],
    accentColor: [255, 167, 233],
    hazardColor: [255, 102, 131],
    currentColor: [171, 162, 255],
    droneFreq: 73.42,
    droneFilter: 340
  },
  {
    id: 'city',
    name: 'Ciudad Sumergida',
    minDepth: 2500,
    bgTop: [1, 14, 20],
    bgBottom: [12, 45, 49],
    wallColor: [244, 187, 88],
    accentColor: [85, 253, 221],
    hazardColor: [255, 113, 88],
    currentColor: [105, 200, 170],
    droneFreq: 32.7,
    droneFilter: 150
  }
]);

export function getBiomeIndex(depthMeters: number): number {
  const idx = Math.floor(Math.max(0, depthMeters) / CONFIG.BIOME_INTERVAL_METERS);
  return idx % BIOMES.length;
}

export function getBiome(depthMeters: number): BiomeDefinition {
  return BIOMES[getBiomeIndex(depthMeters)];
}
