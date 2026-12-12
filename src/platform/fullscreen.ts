/**
 * Browser full screen for the web / itch.io builds. The Android build is always immersive
 * (handled natively in MainActivity), so these helpers do nothing there.
 */
declare const __AMPHIBER_PLATFORM__: string;

function isAndroidBuild(): boolean {
  return typeof __AMPHIBER_PLATFORM__ !== 'undefined' && __AMPHIBER_PLATFORM__ === 'android';
}

/** True where the player can usefully switch browser full screen on or off. */
export function canToggleFullscreen(): boolean {
  if (isAndroidBuild() || typeof document === 'undefined') return false;
  return !!document.fullscreenEnabled;
}

/** Requests full screen; must run inside a user gesture. Failures (iframe without permission…) are ignored. */
export function enterFullscreen(): void {
  if (!canToggleFullscreen() || document.fullscreenElement) return;
  try {
    const p = document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (p && typeof p.catch === 'function') p.catch(() => undefined);
  } catch {
    // ignore
  }
}

export function exitFullscreen(): void {
  if (typeof document === 'undefined' || !document.fullscreenElement) return;
  try {
    const p = document.exitFullscreen();
    if (p && typeof p.catch === 'function') p.catch(() => undefined);
  } catch {
    // ignore
  }
}
