/**
 * Optional haptic feedback adapter.
 * Prefers the Capacitor Haptics plugin on Android when present, falls back to
 * `navigator.vibrate`, and is a silent no-op elsewhere (desktop, iOS Safari, tests).
 */
export type HapticPattern = 'light' | 'medium' | 'heavy' | 'warning';

const PATTERNS: Record<HapticPattern, number | number[]> = {
  light: 12,
  medium: 28,
  heavy: [40, 30, 60],
  warning: [18, 40, 18]
};

interface CapacitorHapticsLike {
  impact?(opts: { style: string }): Promise<void>;
  vibrate?(opts: { duration: number }): Promise<void>;
}

export class Haptics {
  private enabled = true;
  private lastAt = 0;

  constructor(private readonly now: () => number = () => Date.now()) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Fires a pattern, rate-limited to avoid buzzing continuously. Returns true when dispatched. */
  pulse(pattern: HapticPattern, minGapMs = 90): boolean {
    if (!this.enabled) return false;
    const t = this.now();
    if (t - this.lastAt < minGapMs) return false;
    this.lastAt = t;
    try {
      const g = globalThis as unknown as {
        Capacitor?: { Plugins?: { Haptics?: CapacitorHapticsLike } };
        navigator?: { vibrate?: (p: number | number[]) => boolean };
      };
      const cap = g.Capacitor?.Plugins?.Haptics;
      if (cap?.impact) {
        const style = pattern === 'heavy' ? 'HEAVY' : pattern === 'medium' ? 'MEDIUM' : 'LIGHT';
        void cap.impact({ style }).catch(() => undefined);
        return true;
      }
      if (g.navigator && typeof g.navigator.vibrate === 'function') {
        g.navigator.vibrate(PATTERNS[pattern]);
        return true;
      }
    } catch {
      // Vibration is best-effort only.
    }
    return false;
  }
}
