import type { EvolutionId } from '../meta/metaStore';

export type AbilityKind = 'prism_echo' | 'nacre_shield' | 'phantom_dash';

export interface EvolutionDefinition {
  readonly id: EvolutionId;
  readonly nameKey: string;
  readonly descKey: string;
  readonly ability: AbilityKind;
  readonly abilityNameKey: string;
  /** Seconds to fully recharge the special ability. */
  readonly abilityCooldown: number;
  readonly bonusLives: number;
  readonly speedMult: number;
  readonly sonarRadiusMult: number;
  readonly stealthWindowMult: number;
  readonly radius: number;
  /** Body tint (rgb) used by the renderer. */
  readonly bodyRgb: readonly [number, number, number];
  readonly rimRgb: readonly [number, number, number];
  readonly unlock: { readonly bestDepth?: number; readonly level?: number; readonly bosses?: number };
}

export const EVOLUTIONS: Readonly<Record<EvolutionId, EvolutionDefinition>> = Object.freeze({
  larva: {
    id: 'larva',
    nameKey: 'evo.larva.name',
    descKey: 'evo.larva.desc',
    ability: 'prism_echo',
    abilityNameKey: 'ability.prism_echo',
    abilityCooldown: 16,
    bonusLives: 0,
    speedMult: 1,
    sonarRadiusMult: 1,
    stealthWindowMult: 1,
    radius: 11,
    bodyRgb: [72, 240, 255],
    rimRgb: [232, 255, 255],
    unlock: {}
  },
  nautilus: {
    id: 'nautilus',
    nameKey: 'evo.nautilus.name',
    descKey: 'evo.nautilus.desc',
    ability: 'nacre_shield',
    abilityNameKey: 'ability.nacre_shield',
    abilityCooldown: 20,
    bonusLives: 1,
    speedMult: 0.9,
    sonarRadiusMult: 0.95,
    stealthWindowMult: 1.1,
    radius: 12,
    bodyRgb: [255, 196, 120],
    rimRgb: [255, 240, 214],
    unlock: { bestDepth: 1000, level: 5 }
  },
  phantom: {
    id: 'phantom',
    nameKey: 'evo.phantom.name',
    descKey: 'evo.phantom.desc',
    ability: 'phantom_dash',
    abilityNameKey: 'ability.phantom_dash',
    abilityCooldown: 9,
    bonusLives: -1,
    speedMult: 1.12,
    sonarRadiusMult: 1.05,
    stealthWindowMult: 0.7,
    radius: 10,
    bodyRgb: [192, 132, 252],
    rimRgb: [240, 224, 255],
    unlock: { bestDepth: 2000, level: 10, bosses: 2 }
  }
});

export const EVOLUTION_ORDER: readonly EvolutionId[] = ['larva', 'nautilus', 'phantom'];

/** True when an evolution's unlock requirement is satisfied (any listed condition suffices). */
export function isEvolutionUnlockable(
  id: EvolutionId,
  bestDepth: number,
  level: number,
  bossesDefeated: number
): boolean {
  const u = EVOLUTIONS[id].unlock;
  if (u.bestDepth === undefined && u.level === undefined && u.bosses === undefined) return true;
  if (u.bestDepth !== undefined && bestDepth >= u.bestDepth) return true;
  if (u.level !== undefined && level >= u.level) return true;
  if (u.bosses !== undefined && bossesDefeated >= u.bosses) return true;
  return false;
}
