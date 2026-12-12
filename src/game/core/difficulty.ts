import { CONFIG } from './config';
import { clamp, lerp } from './math';
import type {
  DifficultyParams,
  TunnelSample,
  TunnelSliceGeometry,
  TunnelSliceSampleInput
} from './types';

export function getDifficulty(depthMeters: number): DifficultyParams {
  const d = Math.max(0, depthMeters);
  const scrollSpeed = Math.min(
    CONFIG.MAX_SCROLL_SPEED,
    CONFIG.BASE_SCROLL_SPEED + d * 0.085
  );
  const narrowFactor = clamp(d / 1800, 0, 1);
  const hazardDensity = clamp(0.24 + (d / 1400) * 0.72, 0.24, 0.96);
  const currentChance = clamp(0.14 + (d / 1500) * 0.42, 0.14, 0.56);
  return { scrollSpeed, narrowFactor, hazardDensity, currentChance };
}

export function generateTunnelSlice(
  prevCenterX: number,
  arenaWidth: number,
  depthMeters: number,
  rand01: number,
  gapBoost = 0
): TunnelSliceGeometry {
  const diff = getDifficulty(depthMeters);
  // Opening 160m stays generously wide so player survives first seconds easily
  const safeOpeningBoost = depthMeters < 160 ? (1 - depthMeters / 160) * 0.16 : 0;
  const minGapPx = Math.max(118, CONFIG.PLAYER_RADIUS * 8.2);
  const targetGapRatio = lerp(0.50, 0.25, diff.narrowFactor) + safeOpeningBoost + Math.max(0, gapBoost);
  const maxRatio = Math.max(0.72, Math.min(0.96, 0.72 + Math.max(0, gapBoost)));
  const gapWidth = Math.max(minGapPx, Math.min(arenaWidth * maxRatio, arenaWidth * targetGapRatio));

  const margin = Math.max(44, arenaWidth * 0.09);
  const halfGap = gapWidth * 0.5;
  const minCenter = margin + halfGap;
  const maxCenter = Math.max(minCenter, arenaWidth - margin - halfGap);

  // Gently meander safe corridor center
  const maxShift = Math.min(arenaWidth * 0.14, 72 + diff.narrowFactor * 52);
  const rawShift = (rand01 - 0.5) * 2 * maxShift;
  // In the first 90m keep center near the middle so no-input start is safe
  const centerPull = depthMeters < 90 ? (arenaWidth * 0.5 - prevCenterX) * 0.35 : 0;
  const centerX = clamp(prevCenterX + rawShift + centerPull, minCenter, maxCenter);

  return {
    leftX: centerX - halfGap,
    rightX: centerX + halfGap,
    centerX,
    gapWidth
  };
}

export function sampleTunnelAtY(
  slices: readonly TunnelSliceSampleInput[],
  y: number,
  viewW: number
): TunnelSample {
  if (slices.length < 2) {
    return { leftX: viewW * 0.2, rightX: viewW * 0.8, centerX: viewW * 0.5 };
  }
  const firstY = slices[0].y;
  const idxFloat = (y - firstY) / CONFIG.SLICE_HEIGHT;
  const idx = clamp(Math.floor(idxFloat), 0, slices.length - 2);
  const t = clamp(idxFloat - idx, 0, 1);
  // Smoothstep interpolation matches rendered organic walls
  const st = t * t * (3 - 2 * t);
  const a = slices[idx];
  const b = slices[idx + 1];
  return {
    leftX: lerp(a.leftX, b.leftX, st),
    rightX: lerp(a.rightX, b.rightX, st),
    centerX: lerp(a.centerX, b.centerX, st)
  };
}
