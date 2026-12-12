import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GameEngine } from '../../game/runtime/gameEngine';
import { createMonetizationProvider, type MonetizationProvider } from '../../platform/monetization/providers';
import { applyEntitlement, applyRestoredPurchases, grantDoublePearls } from '../../platform/monetization/entitlements';
import type { ProductId } from '../../platform/monetization/catalog';

export interface MonetizationApi {
  readonly provider: MonetizationProvider;
  readonly busy: boolean;
  /** True while a rewarded ad is loading or on screen: the whole UI is blocked. */
  readonly adLoading: boolean;
  readonly message: string | null;
  buy(id: ProductId): Promise<void>;
  restore(): Promise<void>;
  rewardedDoublePearls(pearls: number): Promise<boolean>;
  consent(force?: boolean): Promise<void>;
  clearMessage(): void;
}

/** React glue between the platform monetization provider and the persisted profile. */
export function useMonetization(engine: GameEngine | null): MonetizationApi {
  const provider = useMemo(() => createMonetizationProvider(), []);
  const [busy, setBusy] = useState(false);
  const [adLoading, setAdLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const meta = engine?.getMetaStore() ?? null;

  useEffect(() => {
    let alive = true;
    void provider.init().then(async () => {
      if (!alive || !provider.supportsAds || !meta) return;
      if (meta.get().consent.ads !== 'unknown') provider.preloadRewarded();
      // First launch on Google Play: ask for consent through Google's UMP form when required
      if (meta.get().consent.ads === 'unknown') {
        const r = await provider.requestConsent(false);
        meta.update((p) => {
          p.consent = { ads: r === 'denied' ? 'denied' : 'granted', askedAt: Date.now() };
        }, true);
        provider.preloadRewarded();
      }
    });
    return () => {
      alive = false;
    };
  }, [provider, meta]);

  const buy = useCallback(
    async (id: ProductId) => {
      if (!meta) return;
      setBusy(true);
      const r = await provider.purchase(id);
      setBusy(false);
      if (r.ok) {
        meta.update((p) => applyEntitlement(p, r.productId), true);
        setMessage('shop.thanks');
      } else {
        setMessage(r.reason === 'cancelled' ? null : 'shop.unavailable');
      }
    },
    [meta, provider]
  );

  const restore = useCallback(async () => {
    if (!meta) return;
    setBusy(true);
    const owned = await provider.restore();
    setBusy(false);
    let n = 0;
    meta.update((p) => {
      n = applyRestoredPurchases(p, owned);
    }, true);
    setMessage(provider.supportsPurchases ? (n > 0 || owned.length > 0 ? 'shop.restored' : 'shop.nothingToRestore') : 'shop.unavailable');
  }, [meta, provider]);

  const rewardedDoublePearls = useCallback(
    async (pearls: number) => {
      if (!meta || !engine || !provider.supportsAds || engine.isActionLocked()) return false;
      engine.setActionLock(true);
      setAdLoading(true);
      setBusy(true);
      try {
        if (meta.get().consent.ads === 'unknown') await provider.requestConsent(false);
        const r = await provider.showRewarded('double_pearls', {
          shouldShow: () => engine.getMode() === 'gameover'
        });
        if (r === 'rewarded') {
          meta.update((p) => grantDoublePearls(p, pearls), true);
          return true;
        }
        if (r === 'unavailable') setMessage('ads.unavailable');
        return false;
      } finally {
        engine.setActionLock(false);
        setAdLoading(false);
        setBusy(false);
        provider.preloadRewarded();
      }
    },
    [engine, meta, provider]
  );

  const consent = useCallback(
    async (force = true) => {
      if (!meta) return;
      const r = await provider.requestConsent(force);
      if (r === 'granted' || r === 'denied') {
        meta.update((p) => {
          p.consent = { ads: r, askedAt: Date.now() };
        }, true);
      }
    },
    [meta, provider]
  );

  return { provider, busy, adLoading, message, buy, restore, rewardedDoublePearls, consent, clearMessage: () => setMessage(null) };
}
