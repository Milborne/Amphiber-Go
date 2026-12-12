/**
 * Android (Capacitor) runtime glue, loaded only in the android build:
 * - hides the native splash once React has painted,
 * - exposes the Haptics plugin where the engine's haptics adapter looks for it,
 * - maps the hardware back button: pause/resume during a dive, close the
 *   laboratory, and send the app to the background from the menus.
 */
export async function bootstrapNative(): Promise<void> {
  const g = globalThis as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, unknown> };
  };
  if (!g.Capacitor?.isNativePlatform?.()) return;

  const [{ App }, { Haptics }, { SplashScreen }] = await Promise.all([
    import('@capacitor/app'),
    import('@capacitor/haptics'),
    import('@capacitor/splash-screen')
  ]);

  g.Capacitor.Plugins = g.Capacitor.Plugins ?? {};
  if (!g.Capacitor.Plugins.Haptics) g.Capacitor.Plugins.Haptics = Haptics;

  void App.addListener('backButton', () => {
    // A rewarded ad is loading: ignore back so nothing happens behind it
    if (document.body.dataset.blocking) return;
    const state = document.body.dataset.state ?? 'title';
    if (state === 'playing' || state === 'paused' || state === 'shop') {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
      return;
    }
    void App.minimizeApp();
  });

  requestAnimationFrame(() => {
    void SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => undefined);
  });
}
