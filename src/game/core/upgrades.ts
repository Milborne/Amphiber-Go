import { CONFIG } from './config';
import { clamp } from './math';
import type {
  UpgradeDefinition,
  UpgradeId,
  UpgradeLevels,
  UpgradeModifiers,
  UpgradePurchaseResult
} from './types';

export const UPGRADES: Readonly<Record<UpgradeId, UpgradeDefinition>> = Object.freeze({
  sonar: {
    id: 'sonar',
    name: 'Sonar Power',
    maxLevel: 5,
    costs: [45, 95, 165, 260, 390]
  },
  regen: {
    id: 'regen',
    name: 'Energy Regen',
    maxLevel: 5,
    costs: [40, 85, 150, 240, 360]
  },
  armor: {
    id: 'armor',
    name: 'Hull Armor',
    maxLevel: 3,
    costs: [75, 180, 340]
  }
});

const UPGRADE_KEYS: readonly UpgradeId[] = ['sonar', 'regen', 'armor'];

export function normalizeUpgrades(raw: unknown): UpgradeLevels {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    sonar: clamp(Math.floor(Number(src.sonar) || 0), 0, UPGRADES.sonar.maxLevel),
    regen: clamp(Math.floor(Number(src.regen) || 0), 0, UPGRADES.regen.maxLevel),
    armor: clamp(Math.floor(Number(src.armor) || 0), 0, UPGRADES.armor.maxLevel)
  };
}

export function getUpgradeCost(upgradeId: UpgradeId | string, currentLevel: number): number | null {
  const def = UPGRADES[upgradeId as UpgradeId];
  if (!def || currentLevel < 0 || currentLevel >= def.maxLevel) return null;
  return def.costs[currentLevel];
}

export function getUpgradeModifiers(upgrades?: Partial<UpgradeLevels> | null): UpgradeModifiers {
  const u = normalizeUpgrades(upgrades);
  return {
    sonarRadiusMult: 1 + u.sonar * 0.12,
    sonarRevealMult: 1 + u.sonar * 0.14,
    regenPerSec: CONFIG.ENERGY_REGEN_PER_SEC * (1 + u.regen * 0.22),
    planktonEnergy: CONFIG.PLANKTON_ENERGY + u.regen * 2,
    maxLives: CONFIG.MAX_LIVES + u.armor,
    invulnDuration: CONFIG.INVULN_DURATION + u.armor * 0.25
  };
}

export function purchaseUpgrade(
  bankPoints: number,
  upgrades: Partial<UpgradeLevels> | null | undefined,
  upgradeId: UpgradeId | string
): UpgradePurchaseResult {
  const normalized = normalizeUpgrades(upgrades);
  const bank = Math.max(0, Math.floor(Number(bankPoints) || 0));
  const def = UPGRADES[upgradeId as UpgradeId];
  if (!def) {
    return { purchased: false, bank, upgrades: normalized, cost: null };
  }
  const key = def.id;
  const currentLevel = normalized[key];
  const cost = getUpgradeCost(key, currentLevel);
  if (cost === null || bank < cost) {
    return { purchased: false, bank, upgrades: normalized, cost };
  }
  const nextUpgrades: UpgradeLevels = { ...normalized, [key]: currentLevel + 1 };
  return {
    purchased: true,
    bank: bank - cost,
    upgrades: nextUpgrades,
    cost
  };
}

export function hasAffordableUpgrade(
  bankPoints: number,
  upgrades?: Partial<UpgradeLevels> | null
): boolean {
  const normalized = normalizeUpgrades(upgrades);
  const bank = Math.max(0, Math.floor(Number(bankPoints) || 0));
  for (let i = 0; i < UPGRADE_KEYS.length; i++) {
    const key = UPGRADE_KEYS[i];
    const cost = getUpgradeCost(key, normalized[key]);
    if (cost !== null && bank >= cost) return true;
  }
  return false;
}
