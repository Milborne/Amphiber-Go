/**
 * Game modes (Phase 9). Each mode has its own rules, goal, score and rewards.
 */
import type { GameModeId } from '../meta/metaStore';
import { hashString, dayKey } from './missions';

export interface ModeRules {
  readonly id: GameModeId;
  /** Depth (m) at which the run is won; null = endless. */
  readonly goalDepth: number | null;
  /** Time limit in seconds; null = none. */
  readonly timeLimit: number | null;
  /** Creatures / hazards density multiplier. */
  readonly hazardMult: number;
  /** Damage is ignored (relaxing reef). */
  readonly noDamage: boolean;
  readonly flows: boolean;
  readonly secrets: boolean;
  readonly perks: boolean;
  readonly bosses: boolean;
  /** Fixed seed source. */
  readonly seed: 'random' | 'daily';
  /** XP / pearl multiplier. */
  readonly rewardMult: number;
  /** Interrupted runs can be resumed from a checkpoint. */
  readonly checkpoints: boolean;
  readonly unlockLevel: number;
}

export const MODES: Readonly<Record<GameModeId, ModeRules>> = Object.freeze({
  endless: {
    id: 'endless', goalDepth: null, timeLimit: null, hazardMult: 1, noDamage: false, flows: true, secrets: true,
    perks: true, bosses: true, seed: 'random', rewardMult: 1, checkpoints: true, unlockLevel: 0
  },
  expedition: {
    id: 'expedition', goalDepth: 3000, timeLimit: null, hazardMult: 1.05, noDamage: false, flows: true, secrets: true,
    perks: true, bosses: true, seed: 'random', rewardMult: 1.25, checkpoints: true, unlockLevel: 3
  },
  timeattack: {
    id: 'timeattack', goalDepth: null, timeLimit: 180, hazardMult: 0.9, noDamage: false, flows: true, secrets: false,
    perks: true, bosses: false, seed: 'random', rewardMult: 1, checkpoints: false, unlockLevel: 2
  },
  zen: {
    id: 'zen', goalDepth: null, timeLimit: null, hazardMult: 0.35, noDamage: true, flows: false, secrets: true,
    perks: false, bosses: false, seed: 'random', rewardMult: 0.4, checkpoints: false, unlockLevel: 0
  },
  daily: {
    id: 'daily', goalDepth: null, timeLimit: null, hazardMult: 1.1, noDamage: false, flows: true, secrets: true,
    perks: true, bosses: true, seed: 'daily', rewardMult: 1.5, checkpoints: false, unlockLevel: 1
  }
});

export const MODE_ORDER: readonly GameModeId[] = ['endless', 'expedition', 'timeattack', 'zen', 'daily'];

/** Same seed for every player on the same UTC day. */
export function dailySeed(date: Date): number {
  return hashString(`amphiber-daily-${dayKey(date)}`) || 1;
}

export function isModeUnlocked(id: GameModeId, accountLevel: number): boolean {
  return accountLevel >= MODES[id].unlockLevel;
}
