import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from './config';
import { createSeededRng, generateRunSeed, normalizeSeed } from './random';
import {
  appendOpeningPlankton,
  appendProceduralWorldSlice,
  type WorldContainers
} from './worldGen';

function generateWorldRun(seed: number | string, sliceCount = 120, viewW = 800, viewH = 900) {
  const rng = createSeededRng(seed);
  const world: WorldContainers = {
    slices: [],
    plankton: [],
    currents: [],
    hazards: []
  };

  let lastCenterX = viewW * 0.5;
  let nextSliceY = -CONFIG.SLICE_HEIGHT * 2;
  let sliceCounter = 0;

  // Initial safe viewport pre-population (matching resetWorld)
  while (nextSliceY < viewH + CONFIG.SLICE_HEIGHT * 5) {
    sliceCounter++;
    const projectedDepth = Math.max(0, (nextSliceY - viewH * 0.34) / CONFIG.PIXELS_PER_METER);
    lastCenterX = appendProceduralWorldSlice(
      world,
      {
        lastCenterX,
        viewW,
        sliceY: nextSliceY,
        projectedDepth,
        sliceCounter,
        allowSpawns: false
      },
      rng
    );
    nextSliceY += CONFIG.SLICE_HEIGHT;
  }

  appendOpeningPlankton(world.plankton, viewW, viewH, rng);

  // Simulated descent across multiple biomes with active gameplay spawns
  let depthMeters = 0;
  for (let i = 0; i < sliceCount; i++) {
    sliceCounter++;
    depthMeters += 18;
    lastCenterX = appendProceduralWorldSlice(
      world,
      {
        lastCenterX,
        viewW,
        sliceY: nextSliceY,
        projectedDepth: depthMeters,
        sliceCounter,
        allowSpawns: true
      },
      rng
    );
    nextSliceY += CONFIG.SLICE_HEIGHT;
  }

  return world;
}

test('seeded RNG is strictly reproducible with identical numeric and string seeds', () => {
  const a = createSeededRng(133742);
  const b = createSeededRng(133742);
  assert.equal(a.seed, b.seed);

  for (let i = 0; i < 200; i++) {
    assert.equal(a.next(), b.next());
  }

  const sa = createSeededRng('amphiber-reef-run');
  const sb = createSeededRng('amphiber-reef-run');
  assert.equal(sa.seed, sb.seed);
  for (let i = 0; i < 50; i++) {
    assert.equal(sa.nextInt(1, 100), sb.nextInt(1, 100));
    assert.equal(sa.nextFloat(-50, 50), sb.nextFloat(-50, 50));
  }
});

test('different seeds produce distinct sequences', () => {
  const r1 = createSeededRng(101);
  const r2 = createSeededRng(102);
  const r3 = createSeededRng(0);

  const seq1 = Array.from({ length: 20 }, () => r1.next());
  const seq2 = Array.from({ length: 20 }, () => r2.next());
  const seq3 = Array.from({ length: 20 }, () => r3.next());

  assert.notDeepEqual(seq1, seq2);
  assert.notDeepEqual(seq1, seq3);
  assert.notDeepEqual(seq2, seq3);
});

test('seeded RNG floating-point outputs remain strictly within valid ranges', () => {
  const rng = createSeededRng(987654321);
  let sum = 0;
  const samples = 5000;

  for (let i = 0; i < samples; i++) {
    const v = rng.next();
    assert.ok(Number.isFinite(v));
    assert.ok(v >= 0 && v < 1, `Expected [0, 1), got ${v}`);
    sum += v;

    const f = rng.nextFloat(-12.5, 27.5);
    assert.ok(f >= -12.5 && f < 27.5, `Expected [-12.5, 27.5), got ${f}`);
  }

  // Basic uniformity sanity check around 0.5 mean
  const mean = sum / samples;
  assert.ok(mean > 0.46 && mean < 0.54, `Mean ${mean} drifted too far from 0.5`);

  // Equal bounds return exact bound
  assert.equal(rng.nextFloat(42, 42), 42);
});

test('seeded RNG integer range helper respects inclusive boundaries and edge cases', () => {
  const rng = createSeededRng(2026);
  const seen = new Set<number>();

  for (let i = 0; i < 400; i++) {
    const n = rng.nextInt(-2, 3);
    assert.equal(Number.isInteger(n), true);
    assert.ok(n >= -2 && n <= 3, `Expected integer in [-2, 3], got ${n}`);
    seen.add(n);
  }

  for (const expected of [-2, -1, 0, 1, 2, 3]) {
    assert.equal(seen.has(expected), true, `Expected boundary/interior value ${expected} to be produced`);
  }

  assert.equal(rng.nextInt(7, 7), 7);
  assert.throws(() => rng.nextInt(1.2, 1.8), RangeError);
  assert.throws(() => rng.pick([]), RangeError);
});

test('normalizeSeed and generateRunSeed produce valid unsigned 32-bit seeds', () => {
  assert.equal(normalizeSeed(Number.NaN), 0);
  assert.equal(normalizeSeed(-1), 0xffffffff);

  const seeds = new Set<number>();
  for (let i = 0; i < 16; i++) {
    const s = generateRunSeed();
    assert.equal(Number.isInteger(s), true);
    assert.ok(s >= 0 && s <= 0xffffffff);
    seeds.add(s);
  }
  assert.ok(seeds.size > 1, 'Independent run seeds should vary across runs');
});

test('procedural tunnel generation is deterministic for identical seeds and varies across seeds', () => {
  const runA = generateWorldRun(424242, 90);
  const runB = generateWorldRun(424242, 90);
  const runC = generateWorldRun(999999, 90);

  assert.deepEqual(runA.slices, runB.slices, 'Identical seeds must produce identical tunnel geometry');
  assert.notDeepEqual(runA.slices, runC.slices, 'Different seeds must produce different tunnel geometry');

  // Verify every generated tunnel slice remains safely navigable
  for (const slice of runA.slices) {
    assert.ok(slice.leftX >= 0);
    assert.ok(slice.rightX <= 800);
    assert.ok(slice.rightX - slice.leftX >= 118);
  }
});

test('enemy, current, and collectible plankton placement is deterministic per seed and preserves archetypes', () => {
  const runA = generateWorldRun(77777, 160);
  const runB = generateWorldRun(77777, 160);
  const runC = generateWorldRun(88888, 160);

  assert.deepEqual(runA.plankton, runB.plankton);
  assert.deepEqual(runA.currents, runB.currents);
  assert.deepEqual(runA.hazards, runB.hazards);

  assert.notDeepEqual(runA.plankton, runC.plankton);
  assert.notDeepEqual(runA.hazards, runC.hazards);

  // Ensure realistic world population across a 160-slice multi-biome descent
  assert.ok(runA.plankton.length >= 10, 'Should spawn opening and procedural plankton');
  assert.ok(runA.currents.length >= 1, 'Should spawn underwater current bands');
  assert.ok(runA.hazards.length >= 10, 'Should spawn sound-reactive hazards');

  const hazardTypes = new Set(runA.hazards.map((h) => h.type));
  assert.equal(hazardTypes.has('jellyfish'), true, 'Should spawn jellyfish hazards');
  assert.equal(hazardTypes.has('coral'), true, 'Should spawn coral hazards');
  assert.equal(hazardTypes.has('sleeper'), true, 'Should spawn sleeper hazards');
});
