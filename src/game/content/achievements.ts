/**
 * 40 achievements (Phase 8–9). Each one is a pure predicate over the persisted profile
 * (after the run has been merged) and the run that just ended.
 */
import type { MetaProfile } from '../meta/metaStore';
import type { RunSummary } from '../meta/runSummary';
import { SECRET_PLACES } from './secrets';
import { RELICS } from './secrets';

export type AchievementCategory = 'depth' | 'sonar' | 'secrets' | 'combat' | 'collection' | 'modes' | 'mastery';

export interface AchievementDefinition {
  readonly id: string;
  readonly category: AchievementCategory;
  readonly pearls: number;
  readonly check: (p: Readonly<MetaProfile>, run: Readonly<RunSummary>) => boolean;
}

const A = (
  id: string,
  category: AchievementCategory,
  pearls: number,
  check: AchievementDefinition['check']
): AchievementDefinition => ({ id, category, pearls, check });

const bestDepth = (p: Readonly<MetaProfile>) => Math.max(...Object.values(p.modeRecords).map((r) => r.bestDepth), 0);
const secretsFound = (p: Readonly<MetaProfile>) => Object.keys(p.secrets).length;
const bestiaryRevealed = (p: Readonly<MetaProfile>) => Object.values(p.bestiary).filter((b) => b.revealed > 0).length;

export const ACHIEVEMENTS: readonly AchievementDefinition[] = Object.freeze([
  // Depth (8)
  A('first_dive', 'depth', 5, (p) => p.stats.runs >= 1),
  A('depth_250', 'depth', 10, (_p, r) => r.depth >= 250),
  A('depth_500', 'depth', 15, (_p, r) => r.depth >= 500),
  A('depth_1000', 'depth', 25, (_p, r) => r.depth >= 1000),
  A('depth_1500', 'depth', 30, (_p, r) => r.depth >= 1500),
  A('depth_2000', 'depth', 40, (_p, r) => r.depth >= 2000),
  A('depth_2500', 'depth', 50, (_p, r) => r.depth >= 2500),
  A('total_10k', 'depth', 40, (p) => p.stats.totalDepth >= 10000),
  // Sonar (6)
  A('pulses_100', 'sonar', 10, (p) => p.stats.pulses >= 100),
  A('pulses_1000', 'sonar', 30, (p) => p.stats.pulses >= 1000),
  A('charged_50', 'sonar', 20, (p) => p.stats.chargedPulses >= 50),
  A('silent_500', 'sonar', 35, (_p, r) => r.depth >= 500 && r.pulses <= 3),
  A('stealth_5', 'sonar', 15, (_p, r) => r.bestStealth >= 5),
  A('stealth_10', 'sonar', 30, (_p, r) => r.bestStealth >= 10),
  // Secrets (8)
  A('secret_first', 'secrets', 15, (p) => secretsFound(p) >= 1),
  A('secrets_5', 'secrets', 25, (p) => secretsFound(p) >= 5),
  A('secrets_10', 'secrets', 40, (p) => secretsFound(p) >= 10),
  A('secrets_all', 'secrets', 100, (p) => secretsFound(p) >= SECRET_PLACES.length),
  A('secret_wreck', 'secrets', 20, (_p, r) => r.secretTypes.includes('wreck')),
  A('secret_eye', 'secrets', 30, (_p, r) => r.secretTypes.includes('eye')),
  A('secret_three_run', 'secrets', 35, (_p, r) => r.secrets >= 3),
  A('relics_6', 'secrets', 40, (p) => p.relics.length >= 6),
  // Combat / survival (7)
  A('miniboss_first', 'combat', 25, (p) => p.stats.bossesDefeated >= 1),
  A('miniboss_all', 'combat', 60, (p) => p.stats.bossesDefeated >= 6),
  A('leviathan', 'combat', 100, (p) => p.stats.leviathanDefeated >= 1),
  A('flawless_1000', 'combat', 50, (_p, r) => r.depth >= 1000 && r.hits === 0),
  A('survivor_one_life', 'combat', 20, (_p, r) => r.depth >= 750 && r.livesLeft === 1 && r.hits > 0),
  A('abilities_50', 'combat', 20, (p) => p.stats.abilitiesUsed >= 50),
  A('flow_master', 'combat', 25, (_p, r) => r.flowShifts >= 8),
  // Collection (6)
  A('bestiary_6', 'collection', 20, (p) => bestiaryRevealed(p) >= 6),
  A('bestiary_12', 'collection', 50, (p) => bestiaryRevealed(p) >= 12),
  A('plankton_1000', 'collection', 20, (p) => p.stats.totalPlankton >= 1000),
  A('perks_draft_5', 'collection', 15, (_p, r) => r.perks >= 5),
  A('bonuses_100', 'collection', 25, (p) => p.stats.bonusesCollected >= 100),
  A('relics_all', 'collection', 120, (p) => p.relics.length >= RELICS.length),
  // Modes (3)
  A('expedition_win', 'modes', 60, (p) => p.modeRecords.expedition.wins >= 1),
  A('timeattack_1000', 'modes', 30, (_p, r) => r.mode === 'timeattack' && r.depth >= 1000),
  A('daily_5', 'modes', 30, (p) => p.modeRecords.daily.plays >= 5),
  // Mastery (2)
  A('evolution_all', 'mastery', 50, (p) => p.unlocks.evolutions.length >= 3),
  A('runs_100', 'mastery', 60, (p) => p.stats.runs >= 100)
]);

export function getAchievement(id: string): AchievementDefinition | undefined {
  return ACHIEVEMENTS.find((a) => a.id === id);
}

/** Returns the ids of achievements newly satisfied (not yet in the profile). */
export function evaluateAchievements(p: Readonly<MetaProfile>, run: Readonly<RunSummary>): string[] {
  const out: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (p.achievements[a.id] !== undefined) continue;
    try {
      if (a.check(p, run)) out.push(a.id);
    } catch {
      /* never let a predicate break progression */
    }
  }
  return out;
}

export { bestDepth as profileBestDepth };
