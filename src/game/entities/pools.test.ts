import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CircularObjectPool,
  FloatingTextPool,
  MAX_PARTICLES,
  MAX_PULSES,
  MAX_TEXTS,
  ParticlePool,
  PulseWavePool,
  createEntityPools
} from './pools';

test('object pools initialize with exact fixed capacities and inactive entries', () => {
  const pools = createEntityPools();

  assert.equal(MAX_PARTICLES, 420);
  assert.equal(MAX_TEXTS, 18);
  assert.equal(MAX_PULSES, 14);

  assert.equal(pools.particles.capacity, 420);
  assert.equal(pools.particles.items.length, 420);
  assert.equal(pools.particles.countActive(), 0);

  assert.equal(pools.texts.capacity, 18);
  assert.equal(pools.texts.items.length, 18);
  assert.equal(pools.texts.countActive(), 0);

  assert.equal(pools.pulses.capacity, 14);
  assert.equal(pools.pulses.items.length, 14);
  assert.equal(pools.pulses.countActive(), 0);

  // Invalid capacity is rejected
  assert.throws(() => new CircularObjectPool(0, () => ({ active: false })), RangeError);
  assert.throws(() => new CircularObjectPool(-5, () => ({ active: false })), RangeError);
});

test('entry activation, simulation updates, and pre-allocated object reference reuse', () => {
  const particles = new ParticlePool();
  const initialRef0 = particles.items[0];
  const initialRef1 = particles.items[1];

  const p0 = particles.spawn(100, 200, 40, -20, 2.5, 0.5, [255, 217, 112], 0.92);
  const p1 = particles.spawn(150, 250, -10, 30, 1.8, 1.0, [72, 240, 255]);

  assert.equal(p0, initialRef0);
  assert.equal(p1, initialRef1);
  assert.equal(p0.active, true);
  assert.equal(p0.r, 255);
  assert.equal(p0.g, 217);
  assert.equal(p0.b, 112);
  assert.equal(p1.drag, 0.95);
  assert.equal(particles.countActive(), 2);

  particles.update(0.25, 10);
  assert.equal(p0.active, true);
  assert.ok(Math.abs(p0.alpha - 0.5) < 1e-6);
  assert.ok(p0.x > 100);
  assert.ok(p0.y < 200);

  // Non-positive life does not activate or produce NaN alpha
  const dead = particles.spawn(0, 0, 0, 0, 2, 0, [72, 240, 255]);
  assert.equal(dead.active, false);
  assert.equal(dead.alpha, 0);
  assert.equal(Number.isNaN(dead.alpha), false);

  // Floating text activation and upward drift
  const texts = new FloatingTextPool();
  const tRef = texts.items[0];
  const t0 = texts.spawn(80, 120, '+20 STEALTH ×2');
  assert.equal(t0, tRef);
  assert.equal(t0.active, true);
  assert.equal(t0.color, '#ffd970');
  assert.equal(t0.vy, -44);
  texts.update(0.5);
  assert.ok(Math.abs(t0.y - (120 - 22)) < 1e-6);

  // Pulse wave activation, expansion, callback invocation, and scroll shift
  const pulses = new PulseWavePool();
  const wRef = pulses.items[0];
  const w0 = pulses.spawn(300, 400, 200, 100, 3.0, true, false, [168, 180, 255], () => 0.42);
  assert.equal(w0, wRef);
  assert.equal(w0.radius, 6);
  assert.equal(w0.prevRadius, 0);
  assert.equal(w0.seed, 42);

  let callbackHits = 0;
  pulses.update(0.5, 15, (wave) => {
    callbackHits++;
    assert.equal(wave, w0);
  });
  assert.equal(callbackHits, 1);
  assert.equal(w0.prevRadius, 6);
  assert.equal(w0.radius, 56);
  assert.equal(w0.y, 385);
});

test('circular allocation and saturation overwrite oldest slots without capacity growth', () => {
  const texts = new FloatingTextPool(MAX_TEXTS);
  const originalRefs = texts.items.slice();

  // Fill to exact capacity
  for (let i = 0; i < MAX_TEXTS; i++) {
    texts.spawn(i * 10, 100, `msg-${i}`, '#5effc2');
  }
  assert.equal(texts.countActive(), MAX_TEXTS);
  assert.equal(texts.getCursor(), 0);
  assert.equal(texts.items.length, MAX_TEXTS);

  // Overflow beyond capacity wraps around cleanly and reuses slot 0 & slot 1 in place
  const wrapped0 = texts.spawn(999, 50, 'wrapped-0', '#ff7b93');
  const wrapped1 = texts.spawn(998, 50, 'wrapped-1', '#ff7b93');
  assert.equal(wrapped0, originalRefs[0]);
  assert.equal(wrapped1, originalRefs[1]);
  assert.equal(texts.items[0].text, 'wrapped-0');
  assert.equal(texts.items[1].text, 'wrapped-1');
  assert.equal(texts.items[2].text, 'msg-2');
  assert.equal(texts.getCursor(), 2);
  assert.equal(texts.countActive(), MAX_TEXTS);
  assert.equal(texts.items.length, MAX_TEXTS);

  // Saturate particle pool (420) and pulse pool (14) past 2x capacity
  const particles = new ParticlePool(MAX_PARTICLES);
  const particleSlot0 = particles.items[0];
  for (let i = 0; i < MAX_PARTICLES * 2 + 7; i++) {
    particles.spawn(i, i, 1, 1, 2, 1, [72, 240, 255]);
  }
  assert.equal(particles.items.length, MAX_PARTICLES);
  assert.equal(particles.countActive(), MAX_PARTICLES);
  assert.equal(particles.getCursor(), 7);
  assert.equal(particles.items[0], particleSlot0);
  assert.equal(particles.items[0].x, MAX_PARTICLES * 2);

  const pulses = new PulseWavePool(MAX_PULSES);
  const pulseSlot0 = pulses.items[0];
  for (let i = 0; i < MAX_PULSES * 3 + 3; i++) {
    pulses.spawn(i, 50, 250, 300, 2.5, false, false, [72, 240, 255], () => 0.1);
  }
  assert.equal(pulses.items.length, MAX_PULSES);
  assert.equal(pulses.countActive(), MAX_PULSES);
  assert.equal(pulses.getCursor(), 3);
  assert.equal(pulses.items[0], pulseSlot0);
  assert.equal(pulses.items[0].x, MAX_PULSES * 3);
});

test('expired entries deactivate safely, remain untouched while inactive, and are cleanly reused', () => {
  const pools = createEntityPools();

  // Spawn 1 particle, 1 text, 1 pulse and step past expiration
  const p = pools.particles.spawn(10, 20, 5, 5, 2, 0.3, [72, 240, 255]);
  const t = pools.texts.spawn(10, 20, '+10');
  const w = pools.pulses.spawn(10, 20, 100, 200, 2.0, false, false, [72, 240, 255], () => 0.25);

  pools.particles.update(0.5, 12);
  pools.texts.update(1.5);
  pools.pulses.update(0.6);

  assert.equal(p.active, false);
  assert.equal(t.active, false);
  assert.equal(w.active, false);
  assert.equal(pools.particles.countActive(), 0);
  assert.equal(pools.texts.countActive(), 0);
  assert.equal(pools.pulses.countActive(), 0);

  // Subsequent updates over inactive entries do not mutate them or invoke wave callbacks
  const staleY = t.y;
  let stepped = 0;
  pools.particles.update(0.1, 20);
  pools.texts.update(0.1);
  pools.pulses.update(0.1, 10, () => {
    stepped++;
  });
  assert.equal(t.y, staleY);
  assert.equal(stepped, 0);

  // Wrap cursor back around to slot 0 and verify expired entry is cleanly reused
  for (let i = 1; i < MAX_PULSES; i++) {
    pools.pulses.spawn(i, 0, 100, 100, 2, false, false, [72, 240, 255], () => 0);
  }
  const reusedWave = pools.pulses.spawn(555, 666, 320, 280, 3.2, true, true, [255, 146, 108], () => 0.5);
  assert.equal(reusedWave, w);
  assert.equal(reusedWave.active, true);
  assert.equal(reusedWave.x, 555);
  assert.equal(reusedWave.radius, 6);
  assert.equal(reusedWave.prevRadius, 0);
  assert.equal(reusedWave.isCoral, true);
});

test('resetAll deactivates all entries, clears cursors, and preserves fixed sealed capacities', () => {
  const pools = createEntityPools();

  for (let i = 0; i < 25; i++) {
    pools.particles.spawn(i, i, 1, 1, 2, 1, [255, 97, 125]);
  }
  for (let i = 0; i < 5; i++) {
    pools.texts.spawn(i, i, `T${i}`);
    pools.pulses.spawn(i, i, 200, 250, 2, false, false, [72, 240, 255]);
  }

  pools.resetAll();

  assert.equal(pools.particles.countActive(), 0);
  assert.equal(pools.particles.getCursor(), 0);
  assert.equal(pools.particles.items.length, MAX_PARTICLES);
  assert.equal(pools.particles.items[0].x, 0);

  assert.equal(pools.texts.countActive(), 0);
  assert.equal(pools.texts.getCursor(), 0);
  assert.equal(pools.texts.items.length, MAX_TEXTS);
  assert.equal(pools.texts.items[0].text, '');

  assert.equal(pools.pulses.countActive(), 0);
  assert.equal(pools.pulses.getCursor(), 0);
  assert.equal(pools.pulses.items.length, MAX_PULSES);
  assert.equal(pools.pulses.items[0].radius, 0);

  // Underlying storage arrays are sealed against dynamic growth
  assert.throws(() => {
    (pools.particles.items as unknown as unknown[]).push({});
  }, TypeError);
  assert.throws(() => {
    (pools.texts.items as unknown as unknown[]).push({});
  }, TypeError);
  assert.throws(() => {
    (pools.pulses.items as unknown as unknown[]).push({});
  }, TypeError);
});
