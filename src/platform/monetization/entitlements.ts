/**
 * Pure entitlement logic: what owning a product or watching a rewarded ad grants.
 * Applied inside MetaStore.update so it is persisted atomically and survives restores.
 */
import { COSMETICS } from '../../game/content/cosmetics';
import type { MetaProfile } from '../../game/meta/metaStore';
import type { ProductId } from './catalog';

export function applyEntitlement(p: MetaProfile, productId: ProductId | string): void {
  if (productId !== 'supporter_tip' && !p.purchases.includes(productId)) p.purchases.push(productId);
  if (productId === 'pass_premium_s1') p.pass.premium = true;
  for (const c of COSMETICS) {
    if (c.source.kind === 'pack' && c.source.productId === productId && !p.unlocks.cosmetics.includes(c.id)) {
      p.unlocks.cosmetics.push(c.id);
    }
  }
  if (productId === 'supporter_tip') p.account.pearls += 50;
}

/** Restores every owned non-consumable (e.g. after reinstalling). */
export function applyRestoredPurchases(p: MetaProfile, owned: readonly string[]): number {
  let n = 0;
  for (const id of owned) {
    if (id === 'supporter_tip') continue;
    const before = p.purchases.length + (p.pass.premium ? 1 : 0) + p.unlocks.cosmetics.length;
    applyEntitlement(p, id);
    if (p.purchases.length + (p.pass.premium ? 1 : 0) + p.unlocks.cosmetics.length !== before) n++;
  }
  return n;
}

/** Voluntary rewarded ad: doubles the pearls of the last run (once per run). */
export function grantDoublePearls(p: MetaProfile, pearls: number): void {
  p.account.pearls += Math.max(0, Math.floor(pearls));
  p.stats.adsWatched++;
}
