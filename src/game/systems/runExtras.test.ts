import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BONUSES,
  BONUS_IDS,
  computeRunModifiers,
  drawPerkOffers
} from '../content/bonuses';
import { SECRET_PLACES, SECRET_TYPES, pickSecretPlace } from '../content/secrets';
import { RunExtras, type ExtrasEvent, type ExtrasHost } from './runExtras';
import { MetaStore } from '../meta/metaStore';
import { MemoryStorage, createTestEngine, seededRandom, stepFrames } from '../../test/helpers';

function fakeHost(overrides: Partial<ExtrasHost> = {}) {
  const events: ExtrasEvent[] = [];
  const st = { px: 200, py: 300, score: 0, lives: 2, maxLives: 3, hurts: 0, depth: 500, skipped: 0, ability: 0 };
  const meta = new MetaStore({ storage: new MemoryStorage(), debounceMs: 0 });
  const rnd = seededRandom(5);
  const host: ExtrasHost = {
    rng: rnd,
    viewW: () => 400,
    viewH: () => 800,
    playerX: () => st.px,
    playerY: () => st.py,
    playerRadius: () => 11,
    depth: () => st.depth,
    biome: () => 1,
    sampleTunnel: () => ({ leftX: 60, rightX: 340, centerX: 200 }),
    addScore: (n) => {
      st.score += n;
    },
    addEnergy: () => {},
    heal: () => {
      if (st.lives >= st.maxLives) return false;
      st.lives++;
      return true;
    },
    clearHazards: () => {},
    skipDepth: (m) => {
      st.skipped += m;
    },
    burst: () => {},
    text: () => {},
    sound: () => {},
    hurt: () => {
      st.hurts++;
    },
    fillAbility: () => {
      st.ability = 1;
    },
    meta: () => meta,
    emit: (e) => events.push(e),
    ...overrides
  };
  return { host, st, events, meta };
}

test('M5 BONUSES: catalog has 20 bonuses including the 10 from the design', () => {
  assert.equal(BONUS_IDS.length, 20);
  for (const id of ['magnet', 'infinite_echo', 'ghost', 'bubble', 'favorable_current', 'deep_time', 'ancestral_sight', 'overcharge', 'double_light', 'regeneration'] as const) {
    assert.ok(BONUSES[id], id);
  }
});

test('M5 BONUSES: modifiers aggregate perks and timed pickups and clamp stacks', () => {
  const base = computeRunModifiers({}, {});
  assert.equal(base.sonarCostMult, 1);
  assert.equal(base.extraLives, 0);
  const m = computeRunModifiers({ infinite_echo: 99, abyssal_heart: 1, swift_fin: 2 }, { ghost: 3, double_light: 4 });
  assert.ok(m.sonarCostMult >= 0.4 && m.sonarCostMult < 1, 'perk stacks clamp to maxStacks');
  assert.equal(m.extraLives, 1);
  assert.ok(Math.abs(m.moveMult - 1.16) < 1e-9);
  assert.equal(m.ghost, true);
  assert.ok(m.planktonPointsMult >= 2);
  assert.equal(computeRunModifiers({}, { infinite_echo: 1 }).sonarCostMult, 0, 'timed infinite echo = free sonar');
});

test('M5 PERKS: draft offers three distinct non-maxed perks deterministically', () => {
  const a = drawPerkOffers({}, seededRandom(9));
  const b = drawPerkOffers({}, seededRandom(9));
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, 3);
  const maxed: Record<string, number> = {};
  for (const id of BONUS_IDS) maxed[id] = BONUSES[id].maxStacks;
  delete maxed.magnet;
  assert.deepEqual(drawPerkOffers(maxed, seededRandom(1)), ['magnet']);
});

test('M4 SECRETS: 15 places, all 7 archetypes, every main biome has at least two', () => {
  assert.equal(SECRET_PLACES.length, 15);
  assert.equal(new Set(SECRET_PLACES.map((p) => p.id)).size, 15);
  for (const t of Object.keys(SECRET_TYPES)) assert.ok(SECRET_PLACES.some((p) => p.type === t), t);
  for (let b = 0; b < 6; b++) assert.ok(SECRET_PLACES.filter((p) => p.biome === b).length >= 2, `biome ${b}`);
  // Undiscovered places are favoured
  let fresh = 0;
  const rng = seededRandom(3);
  for (let i = 0; i < 300; i++) {
    const p = pickSecretPlace(0, 500, { coral_cave: { found: 1 } }, rng);
    if (p && p.id === 'sand_sanctuary') fresh++;
  }
  assert.ok(fresh > 180, `undiscovered favoured (${fresh}/300)`);
});

test('M4 SECRETS: entrances need a charged pulse, open briefly and turn a wall into a secret', () => {
  const { host, st, events, meta } = fakeHost();
  const x = new RunExtras(host);
  x.reset();
  x.queueEntrance();
  x.onSliceAppended({ y: 300, leftX: 60, rightX: 340, centerX: 200, gapWidth: 280 }, true, 500);
  assert.equal(x.entrances.length, 1);
  const e = x.entrances[0];
  st.px = e.x;
  st.py = e.y;
  assert.equal(x.tryEnterThroughWall(e.x, e.y), false, 'closed breach behaves like a wall');
  x.onPulseWave(e.x, e.y + 100, 80, 120, false);
  assert.equal(e.open, 0, 'normal pulse does not reveal without radar');
  x.onPulseWave(e.x, e.y + 100, 80, 120, true);
  assert.ok(e.open > 0 && e.reveal === 1);
  x.step(5, 0, false);
  assert.equal(e.open, 0, 'entrance closes after a few seconds');
  x.onPulseWave(e.x, e.y + 100, 80, 120, true);
  assert.equal(x.tryEnterThroughWall(e.x, e.y), true);
  assert.ok(x.isInSecret());
  assert.ok(events.some((ev) => ev.type === 'secretFound'));
  assert.ok(Object.keys(meta.get().secrets).length === 1, 'permanent secret log updated');
  assert.equal(meta.get().stats.secretsEntered, 1);
});

test('M4 SECRETS: garden fails on sonar; chamber rune order puzzle; rift skips depth', () => {
  {
    const { host, events } = fakeHost();
    const x = new RunExtras(host);
    x.reset();
    x.enterSecret('floating_garden', 'garden');
    x.onPlayerPulse();
    x.step(20, 0, false);
    const done = events.find((e) => e.type === 'secretComplete');
    assert.ok(done && done.type === 'secretComplete' && done.success === false);
  }
  {
    const { host, st } = fakeHost();
    const x = new RunExtras(host);
    x.reset();
    x.enterSecret('obsidian_chamber', 'chamber');
    const runes = x.objects.filter((o) => o.kind === 'rune');
    assert.equal(runes.length, 3);
    const touch = (order: number) => {
      const r = runes.find((o) => o.order === order)!;
      st.px = r.x;
      st.py = r.y;
      x.step(1 / 60, 0, false);
    };
    touch(1); // wrong first rune resets the pattern
    assert.equal(x.secret!.progress, 0);
    touch(0);
    touch(1);
    touch(2);
    assert.equal(x.secret!.progress, 3);
    assert.equal(st.ability, 1, 'ancestral chamber grants the special ability');
    assert.ok(x.hasOffers(), 'and a perk choice');
  }
  {
    const { host, st } = fakeHost();
    const x = new RunExtras(host);
    x.reset();
    x.enterSecret('void_rift', 'rift');
    st.px = -999;
    x.step(10, 0, false);
    assert.equal(st.skipped, 150);
    assert.equal(x.isInSecret(), false);
  }
});

test('M5 PERKS: draft every 400 m, choice applies and queues further drafts', () => {
  const { host, st, events } = fakeHost();
  const x = new RunExtras(host);
  x.reset();
  st.depth = 399;
  x.step(0.016, 0, false);
  assert.equal(x.hasOffers(), false);
  st.depth = 401;
  x.step(0.016, 0, false);
  assert.ok(x.hasOffers());
  x.requestPerkChoice(); // queued while the first draft is open
  const pick = x.offers![0];
  assert.equal(x.choosePerk(pick), true);
  assert.equal(x.perks[pick], 1);
  assert.ok(events.some((e) => e.type === 'perkChosen'));
  assert.ok(x.hasOffers(), 'queued draft appears next');
  assert.equal(x.choosePerk('magnet' as never) && !x.offers?.includes('magnet'), false);
});

test('M5 PICKUPS: bubble absorbs a hit, regeneration heals, timed bonus expires', () => {
  const { host, st } = fakeHost();
  const x = new RunExtras(host);
  x.reset();
  x.applyPickup('bubble', 0, 0);
  assert.equal(x.consumeBubble(), true);
  assert.equal(x.consumeBubble(), false);
  x.applyPickup('regeneration', 0, 0);
  assert.equal(st.lives, 3);
  x.applyPickup('ghost', 0, 0);
  assert.equal(x.mods.ghost, true);
  x.step(BONUSES.ghost.timed + 0.1, 0, false);
  assert.equal(x.mods.ghost, false);
});

test('M4–M5 ENGINE: perk draft freezes the dive and choosing resumes it; secret events spawn entrances', () => {
  const { engine } = createTestEngine(400, 800, 11);
  engine.startDive(false, 4242);
  stepFrames(engine, 30);
  engine.requestPerkChoice();
  const snap = engine.getSnapshot();
  assert.ok(snap.run.offers && snap.run.offers.length === 3);
  const depth0 = snap.depth;
  stepFrames(engine, 120);
  assert.equal(engine.getSnapshot().depth, depth0, 'frozen while choosing');
  assert.equal(engine.choosePerk(snap.run.offers![0]), true);
  stepFrames(engine, 60);
  assert.ok(engine.getSnapshot().depth > depth0, 'dive resumes');
  assert.equal(engine.getSnapshot().run.perks.length, 1);

  engine.extras.queueEntrance();
  stepFrames(engine, 120);
  assert.ok(engine.extras.entrances.length >= 1, 'entrance placed in a wall');
  const r = engine.getRenderState()!;
  assert.ok(Array.isArray((r as { entrances?: unknown[] }).entrances));
  engine.dispose();
});
