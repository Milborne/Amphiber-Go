export type RandomSeed = number | string;

export interface SeededRng {
  /** Normalized 32-bit unsigned integer seed used to initialize this PRNG. */
  readonly seed: number;
  /** Returns a deterministic float in [0, 1). */
  next(): number;
  /** Returns a deterministic float in [min, max). */
  nextFloat(min: number, max: number): number;
  /** Returns a deterministic integer in [min, max] (inclusive). */
  nextInt(min: number, max: number): number;
  /** Returns true with probability p in [0, 1]. */
  chance(probability: number): boolean;
  /** Returns -1 or 1 with equal probability. */
  nextSign(): -1 | 1;
  /** Deterministically picks an element from a non-empty array. */
  pick<T>(items: readonly T[]): T;
}

/**
 * Normalizes a numeric or string seed into a 32-bit unsigned integer.
 * String seeds are hashed using FNV-1a 32-bit; numeric seeds are coerced to uint32.
 */
export function normalizeSeed(seed: RandomSeed): number {
  if (typeof seed === 'string') {
    let hash = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }
  if (!Number.isFinite(seed)) {
    return 0;
  }
  return Math.trunc(seed) >>> 0;
}

/**
 * Generates an independent 32-bit unsigned integer run seed.
 * Uses Web Crypto when available so new runs do not correlate with each other.
 */
export function generateRunSeed(): number {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    return buf[0] >>> 0;
  }
  const timePart = (Date.now() & 0xffffffff) >>> 0;
  const randPart = Math.floor(Math.random() * 0x100000000) >>> 0;
  return (Math.imul(timePart ^ 0x9e3779b9, 0x85ebca6b) ^ randPart) >>> 0;
}

/**
 * Creates a deterministic Mulberry32 PRNG.
 * Mulberry32 uses a single 32-bit integer state, zero external dependencies,
 * and zero per-call object allocations while offering good statistical uniformity.
 */
export function createSeededRng(seed: RandomSeed): SeededRng {
  const normalizedSeed = normalizeSeed(seed);
  let state = normalizedSeed;

  function next(): number {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function nextFloat(min: number, max: number): number {
    if (min === max) return min;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    return lo + next() * (hi - lo);
  }

  function nextInt(min: number, max: number): number {
    const rawLo = Math.min(min, max);
    const rawHi = Math.max(min, max);
    const lo = Math.ceil(rawLo);
    const hi = Math.floor(rawHi);
    if (lo > hi) {
      throw new RangeError(`Invalid integer range [${min}, ${max}]`);
    }
    if (lo === hi) return lo;
    return lo + Math.floor(next() * (hi - lo + 1));
  }

  function chance(probability: number): boolean {
    if (probability <= 0) return false;
    if (probability >= 1) return true;
    return next() < probability;
  }

  function nextSign(): -1 | 1 {
    return next() < 0.5 ? -1 : 1;
  }

  function pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new RangeError('Cannot pick from an empty array');
    }
    return items[Math.floor(next() * items.length)];
  }

  return {
    seed: normalizedSeed,
    next,
    nextFloat,
    nextInt,
    chance,
    nextSign,
    pick
  };
}
