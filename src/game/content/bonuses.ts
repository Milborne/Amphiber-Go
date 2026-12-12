/**
 * Roguelite bonuses (Phase 5).
 *
 * Every bonus exists in two forms:
 * - **Pickup** (timed, found as glowing capsules in the tunnel) — only for `timed > 0` bonuses.
 * - **Perk** (chosen from three cards every 400 m / after events) — stacks for the whole run
 *   and disappears when the expedition ends.
 */
export type BonusId =
  | 'magnet'
  | 'infinite_echo'
  | 'ghost'
  | 'bubble'
  | 'favorable_current'
  | 'deep_time'
  | 'ancestral_sight'
  | 'overcharge'
  | 'double_light'
  | 'regeneration'
  | 'wide_echo'
  | 'quick_charge'
  | 'deep_stealth'
  | 'golden_plankton'
  | 'abyssal_heart'
  | 'swift_fin'
  | 'stun_echo'
  | 'double_pulse'
  | 'secret_radar'
  | 'energy_well';

export type BonusRarity = 'common' | 'rare' | 'epic';

export interface BonusDefinition {
  readonly id: BonusId;
  readonly rarity: BonusRarity;
  /** Pickup duration in seconds (0 = instant or perk-only). */
  readonly timed: number;
  /** Instant pickup effect (bubble, regeneration). */
  readonly instant?: boolean;
  readonly maxStacks: number;
  readonly rgb: readonly [number, number, number];
  readonly glyph: string;
}

const B = (
  id: BonusId,
  rarity: BonusRarity,
  timed: number,
  maxStacks: number,
  rgb: readonly [number, number, number],
  glyph: string,
  instant = false
): BonusDefinition => ({ id, rarity, timed, maxStacks, rgb, glyph, instant });

export const BONUSES: Readonly<Record<BonusId, BonusDefinition>> = Object.freeze({
  magnet: B('magnet', 'common', 12, 3, [255, 217, 112], 'M'),
  infinite_echo: B('infinite_echo', 'rare', 8, 3, [72, 240, 255], '∞'),
  ghost: B('ghost', 'epic', 6, 2, [200, 220, 255], 'G'),
  bubble: B('bubble', 'common', 0, 3, [140, 230, 255], 'O', true),
  favorable_current: B('favorable_current', 'common', 10, 3, [94, 255, 194], '»'),
  deep_time: B('deep_time', 'rare', 6, 3, [168, 180, 255], 'T'),
  ancestral_sight: B('ancestral_sight', 'rare', 8, 2, [255, 236, 160], '◉'),
  overcharge: B('overcharge', 'rare', 12, 3, [255, 160, 90], '⚡'),
  double_light: B('double_light', 'rare', 10, 3, [255, 246, 204], '×2'),
  regeneration: B('regeneration', 'epic', 0, 2, [255, 114, 146], '+', true),
  wide_echo: B('wide_echo', 'common', 0, 4, [96, 200, 255], 'W'),
  quick_charge: B('quick_charge', 'common', 0, 3, [240, 110, 255], 'Q'),
  deep_stealth: B('deep_stealth', 'common', 0, 3, [255, 224, 124], 'S'),
  golden_plankton: B('golden_plankton', 'common', 0, 4, [255, 200, 80], 'P'),
  abyssal_heart: B('abyssal_heart', 'epic', 0, 2, [255, 80, 120], '♥'),
  swift_fin: B('swift_fin', 'common', 0, 3, [120, 255, 230], 'F'),
  stun_echo: B('stun_echo', 'rare', 0, 2, [255, 236, 140], '✦'),
  double_pulse: B('double_pulse', 'epic', 0, 1, [180, 160, 255], '◎'),
  secret_radar: B('secret_radar', 'rare', 0, 2, [240, 110, 255], '?'),
  energy_well: B('energy_well', 'common', 0, 4, [72, 240, 255], 'E')
});

export const BONUS_IDS: readonly BonusId[] = Object.keys(BONUSES) as BonusId[];
export const PICKUP_BONUS_IDS: readonly BonusId[] = BONUS_IDS.filter(
  (id) => BONUSES[id].timed > 0 || BONUSES[id].instant
);

/** Aggregated modifiers from perk stacks + active timed pickups. */
export interface RunModifiers {
  magnetRadius: number;
  sonarCostMult: number;
  ghost: boolean;
  scoreMult: number;
  scrollMult: number;
  timeScale: number;
  revealAll: boolean;
  revealMult: number;
  abilityRechargeMult: number;
  planktonPointsMult: number;
  planktonEnergyMult: number;
  sonarRadiusMult: number;
  chargeSpeedMult: number;
  stealthWindowMult: number;
  extraLives: number;
  moveMult: number;
  stunPulses: boolean;
  doublePulse: boolean;
  secretRadar: number;
  regenMult: number;
  invulnBonus: number;
}

export function baseRunModifiers(): RunModifiers {
  return {
    magnetRadius: 0,
    sonarCostMult: 1,
    ghost: false,
    scoreMult: 1,
    scrollMult: 1,
    timeScale: 1,
    revealAll: false,
    revealMult: 1,
    abilityRechargeMult: 1,
    planktonPointsMult: 1,
    planktonEnergyMult: 1,
    sonarRadiusMult: 1,
    chargeSpeedMult: 1,
    stealthWindowMult: 1,
    extraLives: 0,
    moveMult: 1,
    stunPulses: false,
    doublePulse: false,
    secretRadar: 0,
    regenMult: 1,
    invulnBonus: 0
  };
}

/**
 * Pure aggregation of perks (stack counts) and timed pickups (remaining seconds).
 * Writes into `out` to avoid per-frame allocations.
 */
export function computeRunModifiers(
  perks: Readonly<Partial<Record<BonusId, number>>>,
  timed: Readonly<Partial<Record<BonusId, number>>>,
  out: RunModifiers = baseRunModifiers()
): RunModifiers {
  const base = baseRunModifiers();
  Object.assign(out, base);
  const p = (id: BonusId) => Math.max(0, Math.min(BONUSES[id].maxStacks, perks[id] ?? 0));
  const t = (id: BonusId) => (timed[id] ?? 0) > 0;

  out.magnetRadius = p('magnet') * 60 + (t('magnet') ? 150 : 0);
  out.sonarCostMult = t('infinite_echo') ? 0 : Math.max(0.4, 1 - p('infinite_echo') * 0.2);
  out.ghost = t('ghost');
  out.invulnBonus = p('ghost') * 0.4;
  out.scoreMult = (1 + p('favorable_current') * 0.1) * (t('favorable_current') ? 1.5 : 1) * (t('double_light') ? 2 : 1);
  out.scrollMult = (t('favorable_current') ? 1.15 : 1) * (t('deep_time') ? 0.75 : 1);
  out.timeScale = (t('deep_time') ? 0.6 : 1) * Math.max(0.7, 1 - p('deep_time') * 0.08);
  out.revealAll = t('ancestral_sight');
  out.revealMult = 1 + p('ancestral_sight') * 0.25;
  out.abilityRechargeMult = (1 + p('overcharge') * 0.3) * (t('overcharge') ? 2 : 1);
  out.planktonPointsMult = (1 + p('double_light') * 0.25 + p('golden_plankton') * 0.1) * (t('double_light') ? 2 : 1);
  out.planktonEnergyMult = 1 + p('golden_plankton') * 0.5;
  out.sonarRadiusMult = 1 + p('wide_echo') * 0.12;
  out.chargeSpeedMult = 1 + p('quick_charge') * 0.35;
  out.stealthWindowMult = Math.max(0.4, 1 - p('deep_stealth') * 0.18);
  out.extraLives = p('abyssal_heart');
  out.moveMult = 1 + p('swift_fin') * 0.08;
  out.stunPulses = p('stun_echo') > 0;
  out.doublePulse = p('double_pulse') > 0;
  out.secretRadar = p('secret_radar');
  out.regenMult = 1 + p('energy_well') * 0.3;
  return out;
}

const RARITY_WEIGHT: Record<BonusRarity, number> = { common: 1, rare: 0.55, epic: 0.25 };

/** Draws `count` distinct perk offers, skipping maxed perks. Deterministic for a given rng. */
export function drawPerkOffers(
  perks: Readonly<Partial<Record<BonusId, number>>>,
  rng: () => number,
  count = 3
): BonusId[] {
  const pool = BONUS_IDS.filter((id) => (perks[id] ?? 0) < BONUSES[id].maxStacks);
  const out: BonusId[] = [];
  while (out.length < count && pool.length > 0) {
    let total = 0;
    for (const id of pool) total += RARITY_WEIGHT[BONUSES[id].rarity];
    let r = rng() * total;
    let idx = 0;
    for (; idx < pool.length; idx++) {
      r -= RARITY_WEIGHT[BONUSES[pool[idx]].rarity];
      if (r <= 0) break;
    }
    idx = Math.min(idx, pool.length - 1);
    out.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return out;
}

/** Picks a pickup bonus for a capsule. */
export function drawPickup(rng: () => number): BonusId {
  return drawPerkOffers({}, rng, PICKUP_BONUS_IDS.length).find((id) => PICKUP_BONUS_IDS.includes(id)) ?? 'magnet';
}
