/**
 * Store catalog (Phase 10). Only cosmetic / convenience-free products: no gameplay power.
 * Product ids must be created with the same identifiers in Google Play Console.
 */
export type ProductId = 'pass_premium_s1' | 'pack_abyssal_style' | 'supporter_tip';

export interface ProductDefinition {
  readonly id: ProductId;
  readonly kind: 'non_consumable' | 'consumable';
  /** Fallback price label shown before the store answers. */
  readonly fallbackPrice: string;
  readonly platforms: readonly ('android' | 'itch' | 'web')[];
}

export const PRODUCTS: readonly ProductDefinition[] = Object.freeze([
  { id: 'pass_premium_s1', kind: 'non_consumable', fallbackPrice: '$3.99', platforms: ['android'] },
  { id: 'pack_abyssal_style', kind: 'non_consumable', fallbackPrice: '$1.99', platforms: ['android'] },
  { id: 'supporter_tip', kind: 'consumable', fallbackPrice: '$0.99', platforms: ['android'] }
]);

export type RewardedPlacement = 'double_pearls' | 'extra_mission_reroll';

/** Official Google AdMob TEST ids — replace via env vars for release builds. */
export const ADMOB_TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';
export const ADMOB_TEST_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
