/**
 * Monetization providers (Phase 10).
 *
 * - Android (Google Play): AdMob rewarded ads (always optional, with UMP consent) and
 *   Google Play Billing via Capacitor plugins, loaded lazily only in android builds.
 * - itch.io / web: no ads and no Google dependency. The game is free; players can make a
 *   voluntary contribution on the itch.io page.
 */
import { getEnv, getPlatform, isNativeCapacitor, type PlatformId } from '../platform';
import { ADMOB_TEST_REWARDED_ID, PRODUCTS, type ProductId, type RewardedPlacement } from './catalog';

export type RewardedResult = 'rewarded' | 'dismissed' | 'unavailable';
export type PurchaseResult = { ok: true; productId: ProductId } | { ok: false; reason: 'cancelled' | 'unavailable' | 'error' };
export type ConsentResult = 'granted' | 'denied' | 'not_required' | 'unavailable';

export interface PriceInfo {
  readonly id: ProductId;
  readonly price: string;
}

export interface MonetizationProvider {
  readonly platform: PlatformId;
  readonly supportsAds: boolean;
  readonly supportsPurchases: boolean;
  /** URL for voluntary contributions (itch.io page), if any. */
  readonly supportUrl: string | null;
  init(): Promise<void>;
  requestConsent(forceForm?: boolean): Promise<ConsentResult>;
  showRewarded(placement: RewardedPlacement): Promise<RewardedResult>;
  purchase(id: ProductId): Promise<PurchaseResult>;
  restore(): Promise<string[]>;
  prices(): Promise<PriceInfo[]>;
}

export function createNullProvider(platform: PlatformId, supportUrl: string | null): MonetizationProvider {
  return {
    platform,
    supportsAds: false,
    supportsPurchases: false,
    supportUrl,
    init: async () => {},
    requestConsent: async () => 'not_required',
    showRewarded: async () => 'unavailable',
    purchase: async () => ({ ok: false, reason: 'unavailable' }),
    restore: async () => [],
    prices: async () => []
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function createGooglePlayProvider(): MonetizationProvider {
  let admob: any = null;
  let purchases: any = null;
  let inappType: any = 'inapp';
  let canRequestAds = false;
  const rewardedId = getEnv('VITE_ADMOB_REWARDED_ID') || ADMOB_TEST_REWARDED_ID;
  const testing = !getEnv('VITE_ADMOB_REWARDED_ID');

  const provider: MonetizationProvider = {
    platform: 'android',
    supportsAds: true,
    supportsPurchases: true,
    supportUrl: null,
    async init() {
      if (!isNativeCapacitor()) return;
      try {
        if (getPlatform() === 'android') {
          const a = await import('@capacitor-community/admob');
          admob = a.AdMob;
          await admob.initialize({ initializeForTesting: testing });
          const p = await import('@capgo/native-purchases');
          purchases = p.NativePurchases;
          inappType = p.PURCHASE_TYPE.INAPP;
        }
      } catch {
        admob = null;
        purchases = null;
      }
    },
    async requestConsent(forceForm = false) {
      if (!admob) return 'unavailable';
      try {
        let info = await admob.requestConsentInfo();
        if (forceForm || (info.isConsentFormAvailable && info.status === 'REQUIRED')) {
          info = await admob.showConsentForm();
        }
        canRequestAds = !!info.canRequestAds;
        if (info.status === 'NOT_REQUIRED') return 'not_required';
        return canRequestAds ? 'granted' : 'denied';
      } catch {
        return 'unavailable';
      }
    },
    async showRewarded() {
      if (!admob) return 'unavailable';
      try {
        await admob.prepareRewardVideoAd({ adId: rewardedId, isTesting: testing });
        const reward = await admob.showRewardVideoAd();
        return reward ? 'rewarded' : 'dismissed';
      } catch {
        return 'dismissed';
      }
    },
    async purchase(id) {
      if (!purchases) return { ok: false, reason: 'unavailable' };
      const def = PRODUCTS.find((p) => p.id === id);
      try {
        const tx = await purchases.purchaseProduct({
          productIdentifier: id,
          productType: inappType,
          quantity: 1,
          isConsumable: def?.kind === 'consumable',
          autoAcknowledgePurchases: true
        });
        return tx && tx.productIdentifier ? { ok: true, productId: id } : { ok: false, reason: 'cancelled' };
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).toLowerCase();
        return { ok: false, reason: msg.includes('cancel') ? 'cancelled' : 'error' };
      }
    },
    async restore() {
      if (!purchases) return [];
      try {
        await purchases.restorePurchases();
        const res = await purchases.getPurchases({ productType: inappType });
        return (res?.purchases ?? []).map((t: any) => String(t.productIdentifier));
      } catch {
        return [];
      }
    },
    async prices() {
      if (!purchases) return [];
      try {
        const res = await purchases.getProducts({ productIdentifiers: PRODUCTS.map((p) => p.id), productType: inappType });
        return (res?.products ?? []).map((p: any) => ({ id: p.identifier as ProductId, price: String(p.priceString) }));
      } catch {
        return [];
      }
    }
  };
  return provider;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

declare const __AMPHIBER_PLATFORM__: string;

export function createMonetizationProvider(platform: PlatformId = getPlatform()): MonetizationProvider {
  if ((typeof __AMPHIBER_PLATFORM__ === 'undefined' || __AMPHIBER_PLATFORM__ === 'android') && platform === 'android') return createGooglePlayProvider();
  const url = getEnv('VITE_SUPPORT_URL') || (platform === 'itch' ? 'https://itch.io' : null);
  return createNullProvider(platform, url);
}
