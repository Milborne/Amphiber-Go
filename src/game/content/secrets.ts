/**
 * Secret places (Phase 4).
 *
 * Seven secret archetypes, fifteen named places spread over the six main biomes.
 * Entrances hide in the tunnel walls ("false walls") and only become visible with a
 * charged sonar pulse (or Ancestral Sight / Secret Radar). Once revealed they stay open
 * for a few seconds; swimming into the glowing breach enters the secret zone.
 */
export type SecretType = 'cave' | 'sanctuary' | 'wreck' | 'garden' | 'rift' | 'chamber' | 'eye';

export interface SecretTypeRules {
  readonly type: SecretType;
  /** Seconds spent inside the zone. */
  readonly duration: number;
  /** Tint of the secret zone (screen overlay + walls). */
  readonly rgb: readonly [number, number, number];
  /** Music BPM of the secret layer (secret zones share the calm 75 BPM theme). */
  readonly bpm: number;
  /** Minimum depth at which this archetype may appear. */
  readonly minDepth: number;
}

export const SECRET_TYPES: Readonly<Record<SecretType, SecretTypeRules>> = Object.freeze({
  cave: { type: 'cave', duration: 11, rgb: [94, 255, 194], bpm: 75, minDepth: 0 },
  sanctuary: { type: 'sanctuary', duration: 12, rgb: [255, 217, 112], bpm: 75, minDepth: 150 },
  wreck: { type: 'wreck', duration: 12, rgb: [255, 170, 110], bpm: 75, minDepth: 300 },
  garden: { type: 'garden', duration: 10, rgb: [214, 130, 255], bpm: 75, minDepth: 400 },
  rift: { type: 'rift', duration: 7, rgb: [130, 120, 255], bpm: 75, minDepth: 600 },
  chamber: { type: 'chamber', duration: 13, rgb: [168, 220, 255], bpm: 75, minDepth: 900 },
  eye: { type: 'eye', duration: 12, rgb: [255, 90, 120], bpm: 75, minDepth: 1400 }
});

export interface SecretPlace {
  readonly id: string;
  readonly type: SecretType;
  /** Main biome index (0–5) where the place can appear. */
  readonly biome: number;
  readonly nameKey: string;
}

const P = (id: string, type: SecretType, biome: number): SecretPlace => ({
  id,
  type,
  biome,
  nameKey: `secret.place.${id}`
});

export const SECRET_PLACES: readonly SecretPlace[] = Object.freeze([
  P('coral_cave', 'cave', 0),
  P('sand_sanctuary', 'sanctuary', 0),
  P('albatross_wreck', 'wreck', 1),
  P('floating_garden', 'garden', 1),
  P('spore_cave', 'cave', 1),
  P('magma_rift', 'rift', 2),
  P('obsidian_chamber', 'chamber', 2),
  P('igneous_wreck', 'wreck', 2),
  P('abyss_eye', 'eye', 3),
  P('violet_garden', 'garden', 3),
  P('void_rift', 'rift', 3),
  P('quartz_sanctuary', 'sanctuary', 4),
  P('prism_chamber', 'chamber', 4),
  P('sunken_vault', 'wreck', 5),
  P('city_eye', 'eye', 5)
]);

export const SECRET_PLACE_COUNT = SECRET_PLACES.length;

export function getSecretPlace(id: string): SecretPlace | undefined {
  return SECRET_PLACES.find((p) => p.id === id);
}

/**
 * Picks a place for the current biome. Undiscovered places are three times as likely,
 * so the permanent secret log fills up naturally over several expeditions.
 */
export function pickSecretPlace(
  biome: number,
  depth: number,
  discovered: Readonly<Record<string, unknown>>,
  rng: () => number
): SecretPlace | null {
  const main = ((biome % 6) + 6) % 6;
  const pool = SECRET_PLACES.filter((p) => p.biome === main && depth >= SECRET_TYPES[p.type].minDepth);
  const candidates = pool.length > 0 ? pool : SECRET_PLACES.filter((p) => p.biome === main);
  if (candidates.length === 0) return null;
  let total = 0;
  const weights = candidates.map((p) => (discovered[p.id] ? 1 : 3));
  for (const w of weights) total += w;
  let r = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

/** Relics found inside wrecks / eyes (permanent collection). */
export const RELICS: readonly string[] = Object.freeze([
  'relic_compass',
  'relic_bell',
  'relic_anchor',
  'relic_lantern',
  'relic_coin',
  'relic_figurehead',
  'relic_spyglass',
  'relic_pearl_idol',
  'relic_star_map',
  'relic_leviathan_scale',
  'relic_crystal_heart',
  'relic_city_key'
]);

export function pickRelic(owned: readonly string[], rng: () => number): string | null {
  const missing = RELICS.filter((r) => !owned.includes(r));
  if (missing.length === 0) return null;
  return missing[Math.floor(rng() * missing.length) % missing.length];
}
