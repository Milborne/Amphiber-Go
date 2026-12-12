/**
 * Adaptive resolution & effects (Phase 11).
 *
 * Tracks an exponential moving average of frame time. When the device cannot hold ~50 FPS
 * for a couple of seconds it steps down (lower canvas DPR, then low-effects mode); when it
 * comfortably holds ~58 FPS for a while it steps back up. Target: 60 FPS on capable
 * devices, a stable 30+ FPS on low-end phones.
 */
export type QualitySetting = 'auto' | 'high' | 'low';

export interface QualityLevelInfo {
  readonly level: 0 | 1 | 2;
  readonly dprCap: number;
  readonly lowEffects: boolean;
}

const LEVELS: readonly QualityLevelInfo[] = [
  { level: 0, dprCap: 2, lowEffects: false },
  { level: 1, dprCap: 1.5, lowEffects: false },
  { level: 2, dprCap: 1, lowEffects: true }
];

export class AdaptiveQuality {
  private ema = 1 / 60;
  private slowFor = 0;
  private fastFor = 0;
  private level: 0 | 1 | 2 = 0;
  private setting: QualitySetting = 'auto';

  constructor(
    private readonly downThreshold = 1 / 50,
    private readonly upThreshold = 1 / 58,
    private readonly downAfter = 2,
    private readonly upAfter = 6
  ) {}

  setSetting(s: QualitySetting): boolean {
    if (s === this.setting) return false;
    this.setting = s;
    const prev = this.level;
    this.level = s === 'high' ? 0 : s === 'low' ? 2 : this.level;
    this.slowFor = this.fastFor = 0;
    return prev !== this.level;
  }

  /** Feeds one frame duration (s). Returns true when the level changed. */
  sample(dt: number): boolean {
    if (!(dt > 0) || dt > 0.25) return false;
    this.ema += (dt - this.ema) * 0.08;
    if (this.setting !== 'auto') return false;
    if (this.ema > this.downThreshold) {
      this.slowFor += dt;
      this.fastFor = 0;
      if (this.slowFor >= this.downAfter && this.level < 2) {
        this.level = (this.level + 1) as 1 | 2;
        this.slowFor = 0;
        return true;
      }
    } else if (this.ema < this.upThreshold) {
      this.fastFor += dt;
      this.slowFor = 0;
      if (this.fastFor >= this.upAfter && this.level > 0) {
        this.level = (this.level - 1) as 0 | 1;
        this.fastFor = 0;
        return true;
      }
    } else {
      this.slowFor = Math.max(0, this.slowFor - dt);
      this.fastFor = Math.max(0, this.fastFor - dt);
    }
    return false;
  }

  getInfo(): QualityLevelInfo {
    return LEVELS[this.level];
  }

  getAverageFps(): number {
    return 1 / this.ema;
  }
}
