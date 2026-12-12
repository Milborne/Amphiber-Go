/**
 * Account progression (Phase 9): XP & levels, pearls, missions, achievements, season
 * pass, bestiary, mode records and evolution unlocks — all applied atomically when a
 * run ends.
 */
import { ACHIEVEMENTS, evaluateAchievements, profileBestDepth } from '../content/achievements';
import { EVOLUTION_ORDER, isEvolutionUnlockable } from '../content/evolutions';
import { applyRunToBoard, getMissionTemplate, refreshBoards } from '../content/missions';
import { MODES } from '../content/modes';
import { PASS_TRACK, passLevelFromXp, type PassReward } from '../content/pass';
import type { EvolutionId, MetaProfile } from './metaStore';
import type { RunSummary } from './runSummary';

export const MAX_ACCOUNT_LEVEL = 50;

/** XP needed to go from `level` to `level + 1` (level starts at 1). */
export function xpForNextLevel(level: number): number {
  return 200 + (Math.max(1, level) - 1) * 120;
}

export function levelFromXp(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (level < MAX_ACCOUNT_LEVEL && rest >= xpForNextLevel(level)) {
    rest -= xpForNextLevel(level);
    level++;
  }
  return { level, into: rest, need: xpForNextLevel(level) };
}

export function computeRunXp(run: Readonly<RunSummary>): number {
  const mult = MODES[run.mode]?.rewardMult ?? 1;
  const base =
    run.depth / 4 +
    run.plankton * 0.5 +
    run.secrets * 40 +
    run.secretsCompleted * 30 +
    run.minibosses * 120 +
    (run.leviathan ? 600 : 0) +
    (run.completed ? 300 : 0);
  return Math.max(5, Math.round(base * mult));
}

export function computeRunPearls(run: Readonly<RunSummary>): number {
  const mult = MODES[run.mode]?.rewardMult ?? 1;
  return Math.max(1, Math.round((run.depth / 100 + run.secrets * 3 + run.minibosses * 10 + (run.leviathan ? 50 : 0)) * mult));
}

export interface RunRewards {
  xp: number;
  pearls: number;
  levelBefore: number;
  levelAfter: number;
  achievements: string[];
  missionsCompleted: string[];
  evolutionsUnlocked: EvolutionId[];
  passLevelBefore: number;
  passLevelAfter: number;
  isNewBest: boolean;
}

export function createEmptyRewards(): RunRewards {
  return {
    xp: 0,
    pearls: 0,
    levelBefore: 1,
    levelAfter: 1,
    achievements: [],
    missionsCompleted: [],
    evolutionsUnlocked: [],
    passLevelBefore: 0,
    passLevelAfter: 0,
    isNewBest: false
  };
}

/**
 * Merges a finished run into the profile (mutates `p`, meant to run inside
 * `MetaStore.update`). Returns the rewards summary for the results screen.
 */
export function applyRunToProfile(p: MetaProfile, run: Readonly<RunSummary>, now: Date): RunRewards {
  const rewards = createEmptyRewards();
  rewards.levelBefore = levelFromXp(p.account.xp).level;
  rewards.passLevelBefore = passLevelFromXp(p.pass.xp);

  // Stats
  const s = p.stats;
  s.runs++;
  s.totalDepth += Math.floor(run.depth);
  s.totalPlankton += run.plankton;
  s.pulses += run.pulses;
  s.chargedPulses += run.chargedPulses;
  s.hits += run.hits;
  s.flowShifts += run.flowShifts;
  s.playSeconds += Math.floor(run.seconds);
  s.bestStealth = Math.max(s.bestStealth, run.bestStealth);
  s.stealthPickups += run.stealthPickups;
  s.abilitiesUsed += run.abilities;
  s.bossesDefeated += run.minibosses;
  if (run.leviathan) s.leviathanDefeated++;
  // secretsEntered / bonusesCollected / perksChosen are counted live by RunExtras

  // Bestiary
  for (const [type, n] of Object.entries(run.revealed)) {
    const b = p.bestiary[type] ?? { seen: 0, revealed: 0, defeated: 0 };
    b.seen += n;
    b.revealed += n;
    p.bestiary[type] = b;
  }

  // Mode record
  const rec = p.modeRecords[run.mode];
  const prevBest = profileBestDepth(p);
  rec.plays++;
  if (run.completed) rec.wins++;
  if (run.score > rec.bestScore) rec.bestScore = run.score;
  if (run.depth > rec.bestDepth) rec.bestDepth = Math.floor(run.depth);
  rewards.isNewBest = run.depth > prevBest;
  if (run.mode === 'daily') {
    p.daily.attempts++;
    p.daily.bestScore = Math.max(p.daily.bestScore, run.score);
  }

  // Missions
  refreshBoards(p.missions, now);
  rewards.missionsCompleted.push(...applyRunToBoard(p.missions.daily, run), ...applyRunToBoard(p.missions.weekly, run));

  // XP & pearls
  rewards.xp = computeRunXp(run);
  rewards.pearls = computeRunPearls(run);
  p.account.xp += rewards.xp;
  p.account.pearls += rewards.pearls;
  p.pass.xp += rewards.xp;

  // Achievements (evaluated after stats are merged)
  const unlocked = evaluateAchievements(p, run);
  const ts = now.getTime();
  for (const id of unlocked) {
    p.achievements[id] = ts;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) p.account.pearls += def.pearls;
  }
  rewards.achievements = unlocked;

  // Evolutions
  const level = levelFromXp(p.account.xp).level;
  const bestDepth = profileBestDepth(p);
  for (const id of EVOLUTION_ORDER) {
    if (!p.unlocks.evolutions.includes(id) && isEvolutionUnlockable(id, bestDepth, level, s.bossesDefeated)) {
      p.unlocks.evolutions.push(id);
      rewards.evolutionsUnlocked.push(id);
    }
  }
  rewards.levelAfter = level;
  rewards.passLevelAfter = passLevelFromXp(p.pass.xp);
  p.checkpoint = null;
  return rewards;
}

/** Claims a completed mission's reward. Returns false if not claimable. */
export function claimMission(p: MetaProfile, id: string): boolean {
  for (const board of [p.missions.daily, p.missions.weekly]) {
    const item = board.items.find((i) => i.id === id);
    if (!item) continue;
    const t = getMissionTemplate(id);
    if (!t || item.claimed || item.progress < t.target) return false;
    item.claimed = true;
    p.account.pearls += t.pearls;
    p.account.xp += t.xp;
    p.pass.xp += t.xp;
    return true;
  }
  return false;
}

function grantPassReward(p: MetaProfile, r: PassReward): void {
  if (r.kind === 'pearls') p.account.pearls += r.amount;
  else if (!p.unlocks.cosmetics.includes(r.id)) p.unlocks.cosmetics.push(r.id);
}

/** Claims a pass level reward on the free or premium track. */
export function claimPassLevel(p: MetaProfile, level: number, premium: boolean): boolean {
  const def = PASS_TRACK[level - 1];
  if (!def || passLevelFromXp(p.pass.xp) < level) return false;
  if (premium && !p.pass.premium) return false;
  const claimed = premium ? p.pass.claimedPremium : p.pass.claimedFree;
  if (claimed.includes(level)) return false;
  claimed.push(level);
  grantPassReward(p, premium ? def.premium : def.free);
  return true;
}
