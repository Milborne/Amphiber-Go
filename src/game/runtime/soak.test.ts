import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameEngine } from './gameEngine';
import { SaveManager, type KeyValueStorage } from '../../platform/saveManager';
import { SoundEngine } from '../../audio/soundEngine';
import { AdaptiveQuality } from '../../render/adaptiveQuality';

class MemoryStorage implements KeyValueStorage {
  readonly data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeEngine(seed: number) {
  const storage = new MemoryStorage();
  const engine = createGameEngine({
    random: rng(seed),
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (o) => new SoundEngine({ ...o, createAudioContext: () => null })
  });
  engine.initialize({ viewW: 720, viewH: 1280 });
  return engine;
}

test('SOAK: 10 simulated minutes of zen play keep entity counts bounded and steps fast', () => {
  const engine = makeEngine(7);
  engine.selectMode('zen');
  engine.startDive(false, 777);
  const pick = rng(99);
  const dt = 1 / 60;
  let worst = 0;
  let total = 0;
  const frames = 60 * 600;
  let maxParticles = 0;
  let maxHazards = 0;
  for (let i = 0; i < frames; i++) {
    { const o = engine.getSnapshot().run?.offers; if (o && o.length) engine.choosePerk(o[0]); }
    if (i % 90 === 0) engine.beginSonarButton();
    if (i % 90 === 20) engine.endSonarButton();
    if (i % 600 === 300 && pick() < 0.5) engine.activateAbility();
    const t0 = performance.now();
    engine.update(dt);
    const el = performance.now() - t0;
    total += el;
    if (i > 120) worst = Math.max(worst, el);
    const rs = engine.getRenderState();
    if (rs) {
      maxParticles = Math.max(maxParticles, rs.particles.length);
      maxHazards = Math.max(maxHazards, rs.hazards.length);
    }
  }
  const snap = engine.getSnapshot();
  assert.equal(engine.getMode(), 'playing', 'zen run should never end');
  assert.ok(snap.depth > 1000, `expected deep progress, got ${snap.depth}`);
  assert.ok(maxParticles < 2000, `particles bounded (${maxParticles})`);
  assert.ok(maxHazards < 400, `hazards bounded (${maxHazards})`);
  const avg = total / frames;
  // Generous budgets so CI machines pass; the real target is ≪ 4 ms per step.
  assert.ok(avg < 4, `average step ${avg.toFixed(3)} ms`);
  assert.ok(worst < 120, `worst step ${worst.toFixed(1)} ms`);
  engine.dispose();
});

test('SOAK: repeated dive/endRun cycles do not leak listeners or grow saves', () => {
  const engine = makeEngine(3);
  let events = 0;
  const off = engine.subscribeEvents(() => events++);
  for (let r = 0; r < 25; r++) {
    engine.startDive(false, 1000 + r);
    for (let i = 0; i < 300; i++) engine.update(1 / 60);
    engine.endRun();
    engine.returnToTitle();
  }
  off();
  assert.ok(events > 0);
  const diag = engine.getDiagnostics();
  assert.equal(diag.saveManagerCreateCount, 1);
  assert.equal(diag.audioCreateCount, 1);
  engine.dispose();
});

test('ADAPTIVE QUALITY: steps down on slow frames, recovers on fast ones, honours manual setting', () => {
  const q = new AdaptiveQuality();
  assert.equal(q.getInfo().level, 0);
  let changes = 0;
  for (let i = 0; i < 60 * 6; i++) if (q.sample(1 / 28)) changes++;
  assert.equal(q.getInfo().level, 2);
  assert.equal(q.getInfo().lowEffects, true);
  assert.equal(changes, 2);
  for (let i = 0; i < 60 * 20; i++) q.sample(1 / 60);
  assert.equal(q.getInfo().level, 0);
  q.setSetting('low');
  assert.equal(q.getInfo().dprCap, 1);
  for (let i = 0; i < 600; i++) q.sample(1 / 60);
  assert.equal(q.getInfo().level, 2, 'manual low is sticky');
  assert.equal(q.sample(5), false, 'ignores hitches > 250ms');
});
