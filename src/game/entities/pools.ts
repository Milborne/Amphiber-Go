import type { RgbTuple } from '../core/types';

export const MAX_PARTICLES = 420;
export const MAX_TEXTS = 18;
export const MAX_PULSES = 14;

export interface PoolEntry {
  active: boolean;
}

export interface ParticleEntry extends PoolEntry {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  drag: number;
}

export interface FloatingTextEntry extends PoolEntry {
  x: number;
  y: number;
  vy: number;
  text: string;
  life: number;
  maxLife: number;
  color: string;
}

export interface PulseWaveEntry extends PoolEntry {
  x: number;
  y: number;
  originYWorld: number;
  radius: number;
  prevRadius: number;
  maxRadius: number;
  speed: number;
  revealDuration: number;
  isCharged: boolean;
  isCoral: boolean;
  r: number;
  g: number;
  b: number;
  seed: number;
}

/**
 * Fixed-capacity circular object pool with zero dynamic allocations in hot gameplay paths.
 * Uses sealed storage so pool capacity remains invariant after construction.
 */
export class CircularObjectPool<T extends PoolEntry> {
  readonly capacity: number;
  readonly items: readonly T[];
  private cursor = 0;

  constructor(capacity: number, createEntry: () => T) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(`Pool capacity must be a positive integer, received ${capacity}`);
    }
    this.capacity = capacity;
    const storage = new Array<T>(capacity);
    for (let i = 0; i < capacity; i++) {
      storage[i] = createEntry();
    }
    // Prevent accidental structural growth/shrink while allowing in-place mutation of entries.
    this.items = Object.seal(storage);
  }

  /** Returns the current circular allocation cursor index. */
  getCursor(): number {
    return this.cursor;
  }

  /**
   * Acquires the next reusable entry in circular order without allocating.
   * Overwrites the oldest slot cleanly when saturated.
   */
  acquire(): T {
    const entry = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;
    return entry;
  }

  /** Resets all entries in-place and restores the allocation cursor to 0. */
  resetAll(resetEntry: (entry: T) => void): void {
    for (let i = 0; i < this.capacity; i++) {
      resetEntry(this.items[i]);
    }
    this.cursor = 0;
  }

  /** Counts currently active entries without allocating temporary arrays. */
  countActive(): number {
    let activeCount = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.items[i].active) activeCount++;
    }
    return activeCount;
  }
}

function createDefaultParticle(): ParticleEntry {
  return {
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 1,
    size: 2,
    r: 72,
    g: 240,
    b: 255,
    alpha: 1,
    drag: 0.96
  };
}

function resetParticleEntry(p: ParticleEntry): void {
  p.active = false;
  p.x = 0;
  p.y = 0;
  p.vx = 0;
  p.vy = 0;
  p.life = 0;
  p.maxLife = 1;
  p.size = 2;
  p.r = 72;
  p.g = 240;
  p.b = 255;
  p.alpha = 1;
  p.drag = 0.96;
}

function createDefaultFloatingText(): FloatingTextEntry {
  return {
    active: false,
    x: 0,
    y: 0,
    vy: -32,
    text: '',
    life: 0,
    maxLife: 1,
    color: '#ffd970'
  };
}

function resetFloatingTextEntry(t: FloatingTextEntry): void {
  t.active = false;
  t.x = 0;
  t.y = 0;
  t.vy = -32;
  t.text = '';
  t.life = 0;
  t.maxLife = 1;
  t.color = '#ffd970';
}

function createDefaultPulseWave(): PulseWaveEntry {
  return {
    active: false,
    x: 0,
    y: 0,
    originYWorld: 0,
    radius: 0,
    prevRadius: 0,
    maxRadius: 300,
    speed: 300,
    revealDuration: 2.8,
    isCharged: false,
    isCoral: false,
    r: 72,
    g: 240,
    b: 255,
    seed: 0
  };
}

function resetPulseWaveEntry(w: PulseWaveEntry): void {
  w.active = false;
  w.x = 0;
  w.y = 0;
  w.originYWorld = 0;
  w.radius = 0;
  w.prevRadius = 0;
  w.maxRadius = 300;
  w.speed = 300;
  w.revealDuration = 2.8;
  w.isCharged = false;
  w.isCoral = false;
  w.r = 72;
  w.g = 240;
  w.b = 255;
  w.seed = 0;
}

export type RgbLike = RgbTuple | readonly number[];

/** Fixed-capacity circular pool for ambient trails, sonar sparks, plankton and damage particles. */
export class ParticlePool extends CircularObjectPool<ParticleEntry> {
  constructor(capacity: number = MAX_PARTICLES) {
    super(capacity, createDefaultParticle);
  }

  spawn(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    life: number,
    rgb: RgbLike,
    drag: number = 0.95
  ): ParticleEntry {
    const p = this.acquire();
    const safeLife = Number.isFinite(life) && life > 0 ? life : 0;
    p.active = safeLife > 0;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.life = safeLife;
    p.maxLife = safeLife > 0 ? safeLife : 1;
    p.r = rgb[0] ?? 72;
    p.g = rgb[1] ?? 240;
    p.b = rgb[2] ?? 255;
    p.alpha = safeLife > 0 ? 1 : 0;
    p.drag = drag;
    return p;
  }

  update(dt: number, scrollShift: number): void {
    const items = this.items;
    const len = this.capacity;
    for (let i = 0; i < len; i++) {
      const p = items[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.life = 0;
        p.alpha = 0;
        continue;
      }
      const d = Math.pow(p.drag, dt * 60);
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt - scrollShift;
      p.alpha = p.life / p.maxLife;
    }
  }

  reset(): void {
    this.resetAll(resetParticleEntry);
  }
}

/** Fixed-capacity circular pool for floating score, stealth bonus, and status texts. */
export class FloatingTextPool extends CircularObjectPool<FloatingTextEntry> {
  constructor(capacity: number = MAX_TEXTS) {
    super(capacity, createDefaultFloatingText);
  }

  spawn(x: number, y: number, text: string, color?: string): FloatingTextEntry {
    const t = this.acquire();
    t.active = true;
    t.x = x;
    t.y = y;
    t.vy = -44;
    t.text = text;
    t.life = 1.05;
    t.maxLife = 1.05;
    t.color = color || '#ffd970';
    return t;
  }

  update(dt: number): void {
    const items = this.items;
    const len = this.capacity;
    for (let i = 0; i < len; i++) {
      const t = items[i];
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.life = 0;
        continue;
      }
      t.y += t.vy * dt;
    }
  }

  reset(): void {
    this.resetAll(resetFloatingTextEntry);
  }
}

/** Fixed-capacity circular pool for player sonar waves and coral screech waves. */
export class PulseWavePool extends CircularObjectPool<PulseWaveEntry> {
  constructor(capacity: number = MAX_PULSES) {
    super(capacity, createDefaultPulseWave);
  }

  spawn(
    x: number,
    y: number,
    maxRadius: number,
    speed: number,
    revealDuration: number,
    isCharged: boolean,
    isCoral: boolean,
    rgb: RgbLike,
    randomFn: () => number = Math.random
  ): PulseWaveEntry {
    const w = this.acquire();
    w.active = true;
    w.x = x;
    w.y = y;
    w.originYWorld = 0;
    w.radius = 6;
    w.prevRadius = 0;
    w.maxRadius = maxRadius;
    w.speed = speed;
    w.revealDuration = revealDuration;
    w.isCharged = isCharged;
    w.isCoral = isCoral;
    w.r = rgb[0] ?? 72;
    w.g = rgb[1] ?? 240;
    w.b = rgb[2] ?? 255;
    w.seed = randomFn() * 100;
    return w;
  }

  update(
    dt: number,
    scrollShift: number = 0,
    onWaveStep?: (wave: PulseWaveEntry) => void
  ): void {
    const items = this.items;
    const len = this.capacity;
    for (let i = 0; i < len; i++) {
      const w = items[i];
      if (!w.active) continue;
      w.prevRadius = w.radius;
      if (scrollShift !== 0) {
        w.y -= scrollShift;
      }
      w.radius += w.speed * dt;
      if (onWaveStep) {
        onWaveStep(w);
      }
      if (w.radius >= w.maxRadius) {
        w.active = false;
      }
    }
  }

  reset(): void {
    this.resetAll(resetPulseWaveEntry);
  }
}

export interface EntityPools {
  readonly particles: ParticlePool;
  readonly texts: FloatingTextPool;
  readonly pulses: PulseWavePool;
  resetAll(): void;
}

/** Creates the complete fixed-capacity object pool suite with original capacities (420 / 18 / 14). */
export function createEntityPools(): EntityPools {
  const particles = new ParticlePool(MAX_PARTICLES);
  const texts = new FloatingTextPool(MAX_TEXTS);
  const pulses = new PulseWavePool(MAX_PULSES);

  return {
    particles,
    texts,
    pulses,
    resetAll(): void {
      pulses.reset();
      particles.reset();
      texts.reset();
    }
  };
}
