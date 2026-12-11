import { CONFIG } from './config';
import { clamp } from './math';
import { getUpgradeModifiers } from './upgrades';
import type { PlanktonReward, PulseParams, UpgradeLevels } from './types';

export function computeChargeRatio(holdElapsed: number): number {
  if (holdElapsed < CONFIG.CHARGE_THRESHOLD_SEC) return 0;
  return clamp(
    (holdElapsed - CONFIG.CHARGE_THRESHOLD_SEC) /
      (CONFIG.CHARGE_FULL_SEC - CONFIG.CHARGE_THRESHOLD_SEC),
    0,
    1
  );
}

export function computePulseParams(
  energy: number,
  chargeRatio: number,
  viewportMinDim: number,
  upgrades?: Partial<UpgradeLevels> | null
): PulseParams | null {
  const clampedCharge = clamp(chargeRatio, 0, 1);
  if (energy < CONFIG.MIN_PULSE_ENERGY) {
    return null; // Navigating blind: insufficient energy
  }
  const mods = getUpgradeModifiers(upgrades);
  const isCharged = clampedCharge >= 0.12;
  const rawCost = isCharged
    ? CONFIG.TAP_PULSE_COST + clampedCharge * CONFIG.CHARGE_EXTRA_COST
    : CONFIG.TAP_PULSE_COST;
  const cost = Math.min(energy, rawCost);
  const effectiveCharge = isCharged
    ? clamp((cost - CONFIG.TAP_PULSE_COST) / CONFIG.CHARGE_EXTRA_COST, 0, 1)
    : 0;
  const scale = Math.max(360, viewportMinDim || 720);
  const baseRadius = isCharged
    ? scale * (0.46 + effectiveCharge * 0.34)
    : scale * 0.38;
  const maxRadius = baseRadius * mods.sonarRadiusMult;
  const speed =
    (isCharged ? 340 + effectiveCharge * 120 : 310) *
    (1 + (mods.sonarRadiusMult - 1) * 0.45);
  const baseReveal = isCharged ? 3.8 + effectiveCharge * 2.4 : 2.75;
  const revealDuration = baseReveal * mods.sonarRevealMult;
  return {
    cost,
    isCharged,
    charge: effectiveCharge,
    maxRadius,
    speed,
    revealDuration
  };
}

export function regenerateEnergy(
  energy: number,
  dt: number,
  upgrades?: Partial<UpgradeLevels> | null
): number {
  const mods = getUpgradeModifiers(upgrades);
  return Math.min(CONFIG.MAX_ENERGY, energy + mods.regenPerSec * dt);
}

export function computePlanktonReward(
  currentEnergy: number,
  timeSinceLastPulse: number,
  currentStreak: number,
  upgrades?: Partial<UpgradeLevels> | null
): PlanktonReward {
  const mods = getUpgradeModifiers(upgrades);
  const isStealth = timeSinceLastPulse >= CONFIG.STEALTH_WINDOW_SEC;
  const nextStreak = isStealth
    ? Math.min(CONFIG.MAX_STEALTH_MULT, Math.max(2, currentStreak + 1))
    : 1;
  const points = CONFIG.PLANKTON_BASE_POINTS * nextStreak;
  const nextEnergy = Math.min(CONFIG.MAX_ENERGY, currentEnergy + mods.planktonEnergy);
  return {
    points,
    nextEnergy,
    nextStreak,
    isStealth
  };
}
