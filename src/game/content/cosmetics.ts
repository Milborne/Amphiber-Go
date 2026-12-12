/**
 * Cosmetics (Phase 8): 30 purely visual items — 10 skins, 10 hats, 10 trails.
 * None of them changes gameplay (no pay-to-win). Unlock sources: account level,
 * achievements, the season pass (free or premium track), pearls (soft currency)
 * or optional customization packs.
 */
export type CosmeticSlot = 'skin' | 'hat' | 'trail';

export type CosmeticSource =
  | { readonly kind: 'default' }
  | { readonly kind: 'level'; readonly level: number }
  | { readonly kind: 'pearls'; readonly price: number }
  | { readonly kind: 'achievement'; readonly id: string }
  | { readonly kind: 'pass'; readonly level: number; readonly premium: boolean }
  | { readonly kind: 'pack'; readonly productId: string }
  | { readonly kind: 'relics'; readonly count: number };

export interface CosmeticDefinition {
  readonly id: string;
  readonly slot: CosmeticSlot;
  /** Primary colour (skins tint the body, trails colour the particles). */
  readonly rgb: readonly [number, number, number];
  readonly source: CosmeticSource;
}

const C = (id: string, slot: CosmeticSlot, rgb: readonly [number, number, number], source: CosmeticSource): CosmeticDefinition => ({
  id,
  slot,
  rgb,
  source
});

export const COSMETICS: readonly CosmeticDefinition[] = Object.freeze([
  // Skins
  C('skin_default', 'skin', [72, 240, 255], { kind: 'default' }),
  C('skin_coral', 'skin', [255, 140, 120], { kind: 'level', level: 3 }),
  C('skin_kelp', 'skin', [110, 230, 140], { kind: 'pearls', price: 120 }),
  C('skin_magma', 'skin', [255, 110, 60], { kind: 'achievement', id: 'depth_1000' }),
  C('skin_void', 'skin', [150, 110, 255], { kind: 'pass', level: 10, premium: false }),
  C('skin_crystal', 'skin', [190, 240, 255], { kind: 'pass', level: 20, premium: true }),
  C('skin_gold', 'skin', [255, 215, 90], { kind: 'achievement', id: 'leviathan' }),
  C('skin_ghost', 'skin', [230, 240, 255], { kind: 'pack', productId: 'pack_abyssal_style' }),
  C('skin_neon', 'skin', [255, 90, 220], { kind: 'pass', level: 28, premium: true }),
  C('skin_ancient', 'skin', [210, 190, 140], { kind: 'relics', count: 8 }),
  // Hats
  C('hat_none', 'hat', [255, 255, 255], { kind: 'default' }),
  C('hat_coral_crown', 'hat', [255, 120, 150], { kind: 'level', level: 2 }),
  C('hat_snorkel', 'hat', [255, 210, 80], { kind: 'pearls', price: 80 }),
  C('hat_kelp_bow', 'hat', [110, 230, 140], { kind: 'pass', level: 4, premium: false }),
  C('hat_captain', 'hat', [240, 240, 255], { kind: 'achievement', id: 'secret_wreck' }),
  C('hat_halo', 'hat', [255, 246, 204], { kind: 'pass', level: 15, premium: true }),
  C('hat_antenna', 'hat', [94, 255, 194], { kind: 'level', level: 8 }),
  C('hat_crystal', 'hat', [190, 240, 255], { kind: 'pearls', price: 260 }),
  C('hat_pirate', 'hat', [40, 40, 50], { kind: 'pack', productId: 'pack_abyssal_style' }),
  C('hat_lantern', 'hat', [255, 220, 120], { kind: 'pass', level: 25, premium: false }),
  // Trails
  C('trail_default', 'trail', [72, 240, 255], { kind: 'default' }),
  C('trail_bubbles', 'trail', [180, 235, 255], { kind: 'level', level: 4 }),
  C('trail_plankton', 'trail', [255, 217, 112], { kind: 'pearls', price: 150 }),
  C('trail_ember', 'trail', [255, 140, 60], { kind: 'pass', level: 7, premium: true }),
  C('trail_aurora', 'trail', [120, 255, 200], { kind: 'achievement', id: 'secrets_10' }),
  C('trail_void', 'trail', [140, 110, 255], { kind: 'pass', level: 18, premium: false }),
  C('trail_prism', 'trail', [255, 255, 255], { kind: 'pass', level: 30, premium: true }),
  C('trail_hearts', 'trail', [255, 110, 150], { kind: 'pearls', price: 200 }),
  C('trail_stars', 'trail', [255, 246, 160], { kind: 'level', level: 12 }),
  C('trail_ink', 'trail', [60, 40, 90], { kind: 'pack', productId: 'pack_abyssal_style' })
]);

export const DEFAULT_COSMETICS = Object.freeze({ skin: 'skin_default', hat: 'hat_none', trail: 'trail_default' });

export function getCosmetic(id: string): CosmeticDefinition | undefined {
  return COSMETICS.find((c) => c.id === id);
}

export function cosmeticsBySlot(slot: CosmeticSlot): CosmeticDefinition[] {
  return COSMETICS.filter((c) => c.slot === slot);
}

export interface CosmeticOwnershipInput {
  readonly level: number;
  readonly unlocked: readonly string[];
  readonly achievements: Readonly<Record<string, number>>;
  readonly relics: number;
}

/** True when the cosmetic is owned (explicitly unlocked or satisfied automatically). */
export function isCosmeticOwned(def: CosmeticDefinition, input: CosmeticOwnershipInput): boolean {
  if (input.unlocked.includes(def.id)) return true;
  const s = def.source;
  switch (s.kind) {
    case 'default':
      return true;
    case 'level':
      return input.level >= s.level;
    case 'achievement':
      return input.achievements[s.id] !== undefined;
    case 'relics':
      return input.relics >= s.count;
    default:
      return false;
  }
}
