/**
 * Season pass (Phases 8 & 10): 30 levels with a free and a premium track.
 * Rewards are cosmetics and pearls only — never gameplay power.
 */
import { COSMETICS } from './cosmetics';

export const PASS_LEVELS = 30;
export const PASS_XP_PER_LEVEL = 400;

export type PassReward =
  | { readonly kind: 'pearls'; readonly amount: number }
  | { readonly kind: 'cosmetic'; readonly id: string };

export interface PassLevel {
  readonly level: number;
  readonly free: PassReward;
  readonly premium: PassReward;
}

function cosmeticFor(level: number, premium: boolean): string | null {
  const c = COSMETICS.find((x) => x.source.kind === 'pass' && x.source.level === level && x.source.premium === premium);
  return c ? c.id : null;
}

export const PASS_TRACK: readonly PassLevel[] = Object.freeze(
  Array.from({ length: PASS_LEVELS }, (_, i) => {
    const level = i + 1;
    const fc = cosmeticFor(level, false);
    const pc = cosmeticFor(level, true);
    return {
      level,
      free: fc ? { kind: 'cosmetic', id: fc } : { kind: 'pearls', amount: 10 + Math.floor(level / 5) * 5 },
      premium: pc ? { kind: 'cosmetic', id: pc } : { kind: 'pearls', amount: 25 + Math.floor(level / 5) * 10 }
    } as PassLevel;
  })
);

export function passLevelFromXp(xp: number): number {
  return Math.max(0, Math.min(PASS_LEVELS, Math.floor(Math.max(0, xp) / PASS_XP_PER_LEVEL)));
}

export function passProgress(xp: number): { level: number; into: number; need: number } {
  const level = passLevelFromXp(xp);
  if (level >= PASS_LEVELS) return { level, into: PASS_XP_PER_LEVEL, need: PASS_XP_PER_LEVEL };
  return { level, into: Math.max(0, xp) - level * PASS_XP_PER_LEVEL, need: PASS_XP_PER_LEVEL };
}
