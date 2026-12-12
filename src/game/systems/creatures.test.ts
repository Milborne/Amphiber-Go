import test from 'node:test';
import assert from 'node:assert/strict';
import { createCreature, CREATURE_TYPES, ENEMY_FAMILIES, SPAWN_TABLES, selectEnemyFamily, type CreatureEntity } from '../core/worldGen';
import { createSeededRng } from '../core/random';
import {
  creatureCollides,
  isCreatureHarmful,
  reactCreatureToPulse,
  stepCreature,
  type CreatureContext
} from './creatures';
import { evaluateHazardVisualLighting, type MutableHazardRenderContext } from '../../render/art/hazardArt';

const geom = { leftX: 100, rightX: 500, centerX: 300, gapWidth: 400 };

function ctx(overrides: Partial<CreatureContext> = {}) {
  const projectiles: number[][] = [];
  const inks: number[][] = [];
  let telegraphs = 0;
  const c: CreatureContext = {
    dt: 1 / 60,
    playerX: 300,
    playerY: 200,
    viewW: 600,
    viewH: 1000,
    narrow: 0.3,
    random: () => 0.5,
    spawnProjectile: (x, y, vx, vy) => projectiles.push([x, y, vx, vy]),
    spawnInk: (x, y) => inks.push([x, y]),
    onTelegraph: () => telegraphs++,
    ...overrides
  };
  return { c, projectiles, inks, telegraphs: () => telegraphs };
}

function make(type: CreatureEntity['type']): CreatureEntity {
  return createCreature(type, geom, 600, createSeededRng(type));
}

function run(h: CreatureEntity, c: CreatureContext, seconds: number) {
  for (let t = 0; t < seconds; t += c.dt) stepCreature(h, c);
}

test('M2 FAMILIES: 12 enemy families exist and every biome table spawns valid families', () => {
  assert.equal(ENEMY_FAMILIES.length, 12);
  assert.equal(CREATURE_TYPES.length, 9);
  for (let b = 0; b < SPAWN_TABLES.length; b++) {
    for (let r = 0; r < 1; r += 0.05) {
      assert.ok(ENEMY_FAMILIES.includes(selectEnemyFamily(b, r)));
    }
  }
});

test('M2 SOUND: puffer inflates, squid flees with ink, eel retreats when pinged', () => {
  const { c, inks } = ctx();
  const puffer = make('puffer');
  const r0 = puffer.radius;
  reactCreatureToPulse(puffer, { x: 300, y: 200, isCharged: false, isCoral: false }, c);
  run(puffer, c, 0.5);
  assert.ok(puffer.radius > r0 + 15, 'puffer inflated into a big obstacle');

  const squid = make('squid');
  reactCreatureToPulse(squid, { x: squid.x, y: squid.y - 100, isCharged: false, isCoral: false }, c);
  assert.equal(squid.state, 'flee');
  assert.ok(squid.vy > 0, 'squid flees away from the sound');
  assert.equal(inks.length, 1);

  const eel = make('eel');
  eel.state = 'attack';
  eel.extend = 100;
  reactCreatureToPulse(eel, { x: 300, y: 600, isCharged: true, isCoral: false }, c);
  assert.equal(eel.state, 'recover');
  assert.ok(eel.cooldown > 3);
});

test('M2 SOUND: pistol shrimp fires back at the sound source; sentinel is disrupted', () => {
  const { c, projectiles } = ctx();
  const shrimp = make('shrimp');
  assert.equal(isCreatureHarmful(shrimp), false);
  reactCreatureToPulse(shrimp, { x: 300, y: 200, isCharged: false, isCoral: false }, c);
  run(shrimp, c, 0.6);
  assert.equal(projectiles.length, 1);
  assert.ok(projectiles[0][3] < 0, 'shockwave travels toward the pulse origin (upward)');

  const sentinel = make('sentinel');
  reactCreatureToPulse(sentinel, { x: 300, y: 200, isCharged: false, isCoral: false }, c);
  assert.ok((sentinel.stun ?? 0) >= 3);
  assert.equal(isCreatureHarmful(sentinel), false);
});

test('M2 SOUND: stalker gets angrier with each ping; wraith becomes intangible while revealed', () => {
  const { c } = ctx();
  const stalker = make('stalker');
  reactCreatureToPulse(stalker, { x: 300, y: 200, isCharged: false, isCoral: false }, c);
  reactCreatureToPulse(stalker, { x: 300, y: 200, isCharged: true, isCoral: false }, c);
  assert.equal(stalker.aggression, 2.5);
  const wraith = make('wraith');
  assert.equal(isCreatureHarmful(wraith), true);
  wraith.reveal = 1;
  assert.equal(isCreatureHarmful(wraith), false);
});

test('M2 SILENCE: angler and eel attack an Amphi that sneaks close without sonar', () => {
  const angler = make('angler');
  const { c, telegraphs } = ctx({ playerX: angler.x + 40, playerY: angler.y });
  run(angler, c, 0.2);
  assert.equal(angler.state, 'telegraph');
  run(angler, c, 0.5);
  assert.equal(angler.state, 'attack');
  assert.ok(telegraphs() >= 1, 'attack is announced with a warning');

  const eel = make('eel');
  const e = ctx({ playerX: 300, playerY: eel.y + 10 });
  run(eel, e.c, 1.0);
  assert.ok(eel.extend > 60, 'eel struck across the corridor');
  assert.equal(creatureCollides(eel, eel.homeX - eel.side * eel.extend * 0.5, eel.y, 11), true);
});

test('M2 VISIBILITY TIERS: near 10–20 %, telegraph 40–60 %, sonar 100 %', () => {
  const out: MutableHazardRenderContext = {
    palette: undefined, time: 0, random: () => 0.5, echoStrength: 0, sonarHit: 0,
    pulseR: 72, pulseG: 240, pulseB: 255, topBandBoost: 0
  };
  const h = make('stalker');
  h.x = 300; h.y = 500;
  const far = evaluateHazardVisualLighting(h, 300, 100, 1000, [], out);
  assert.ok(far <= 0.05, `unknown ${far}`);
  const near = evaluateHazardVisualLighting(h, 300, 440, 1000, [], out);
  assert.ok(near >= 0.1 && near <= 0.2, `near ${near}`);
  h.telegraph = 0.3;
  // A telegraph is readable inside Amphi's light…
  const tele = evaluateHazardVisualLighting(h, 300, 400, 1000, [], out);
  assert.ok(tele >= 0.4 && tele <= 0.6, `telegraph ${tele}`);
  // …but a far, unrevealed creature stays dark even while preparing an attack
  assert.ok(evaluateHazardVisualLighting(h, 300, 100, 1000, [], out) <= 0.01, 'far telegraph hidden');
  h.reveal = 0.4;
  assert.ok(evaluateHazardVisualLighting(h, 300, 100, 1000, [], out) >= 0.4, 'revealed telegraph visible');
  h.telegraph = 0;
  h.reveal = 1;
  assert.equal(evaluateHazardVisualLighting(h, 300, 100, 1000, [], out), 1);
});
