/**
 * Build target detection. Set at build time with VITE_PLATFORM:
 * - "web"     : plain web build (PWA, service worker)
 * - "itch"    : itch.io HTML5 / downloadable build — no Google dependencies
 * - "android" : Capacitor Android build (Google Play: AdMob rewarded ads + Play Billing)
 */
export type PlatformId = 'web' | 'itch' | 'android';

export function getPlatform(): PlatformId {
  let v: string | undefined;
  try {
    v = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_PLATFORM;
  } catch {
    v = undefined;
  }
  return v === 'itch' || v === 'android' ? v : 'web';
}

export function getEnv(name: string): string | undefined {
  try {
    return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  } catch {
    return undefined;
  }
}

export function isNativeCapacitor(): boolean {
  const g = globalThis as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  return !!g.Capacitor?.isNativePlatform?.();
}
