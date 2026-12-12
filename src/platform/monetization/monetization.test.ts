import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEntitlement, applyRestoredPurchases, grantDoublePearls } from './entitlements';
import { createMonetizationProvider, createNullProvider } from './providers';
import { PRODUCTS } from './catalog';
import { createDefaultMetaProfile } from '../../game/meta/metaStore';
import { COSMETICS } from '../../game/content/cosmetics';
import { BONUS_IDS } from '../../game/content/bonuses';

test('M10 MONETIZATION: products are cosmetic only (no pay-to-win)', () => {
  const p = createDefaultMetaProfile();
  const before = JSON.stringify({ stats: p.stats, selection: p.selection, unlocksEvo: p.unlocks.evolutions });
  for (const prod of PRODUCTS) applyEntitlement(p, prod.id);
  assert.equal(p.pass.premium, true);
  const pack = COSMETICS.filter((c) => c.source.kind === 'pack').map((c) => c.id);
  for (const id of pack) assert.ok(p.unlocks.cosmetics.includes(id));
  assert.equal(JSON.stringify({ stats: p.stats, selection: p.selection, unlocksEvo: p.unlocks.evolutions }), before, 'no gameplay state touched');
  // No product id can grant a gameplay bonus
  for (const prod of PRODUCTS) assert.ok(!BONUS_IDS.includes(prod.id as never));
});

test('M10 MONETIZATION: restore re-grants non-consumables idempotently; tips are not restorable', () => {
  const p = createDefaultMetaProfile();
  assert.equal(applyRestoredPurchases(p, ['pass_premium_s1', 'supporter_tip']), 1);
  assert.equal(p.pass.premium, true);
  assert.equal(p.purchases.includes('supporter_tip'), false);
  assert.equal(applyRestoredPurchases(p, ['pass_premium_s1']), 0, 'idempotent');
  grantDoublePearls(p, 12);
  assert.equal(p.account.pearls, 12);
  assert.equal(p.stats.adsWatched, 1);
});

test('M10 MONETIZATION: itch/web builds have no ads, no purchases and no Google dependency', async () => {
  const itch = createMonetizationProvider('itch');
  assert.equal(itch.supportsAds, false);
  assert.equal(itch.supportsPurchases, false);
  assert.ok(itch.supportUrl);
  assert.equal(await itch.showRewarded('double_pearls'), 'unavailable');
  assert.deepEqual(await itch.purchase('pass_premium_s1'), { ok: false, reason: 'unavailable' });
  const web = createNullProvider('web', null);
  assert.equal(await web.requestConsent(), 'not_required');
  // Android provider outside a native container degrades gracefully
  const android = createMonetizationProvider('android');
  await android.init();
  assert.equal(await android.showRewarded('double_pearls'), 'unavailable');
  assert.deepEqual(await android.restore(), []);
});

test('P7 rewarded ads: loading gives up after the timeout and settles early when ready', async () => {
  const { raceTimeout } = await import('./providers');
  const never = new Promise<boolean>(() => {});
  const t0 = Date.now();
  assert.equal(await raceTimeout(never, 30), false);
  assert.ok(Date.now() - t0 < 500);
  assert.equal(await raceTimeout(Promise.resolve(true), 1000), true);
  assert.equal(await raceTimeout(Promise.reject(new Error('x')), 1000), false);
});
