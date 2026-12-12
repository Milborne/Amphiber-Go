import test from 'node:test';
import assert from 'node:assert/strict';
import { freshProfile, parseProfile, settle, routeSeed, seasonLevel, goalReached } from './campaign';
import { Leviathan } from './leviathan';
import { getBiome } from './biomes';

test('Six zones and loop boundary', () => {
  assert.equal(getBiome(2499).id, 'crystal');
  assert.equal(getBiome(2500).id, 'city');
  assert.equal(getBiome(2999).id, 'city');
  assert.equal(getBiome(3000).id, 'reef');
});
test('Weekly changes on Monday UTC, daily at midnight UTC', () => {
  const monday = Date.UTC(2026, 11, 7);
  assert.notEqual(routeSeed(2, monday), routeSeed(2, monday - 1));
  assert.equal(routeSeed(2, monday), routeSeed(2, monday + 86400000));
  assert.notEqual(routeSeed(4, monday), routeSeed(4, monday + 86400000));
  assert.equal(routeSeed(0), null);
});
test('No duplicate daily reward, weekly record resets independently', () => {
  const p = freshProfile();
  assert.equal(settle(p, 4, 123, 1000, 1200, 0, true).xp, 200);
  assert.equal(settle(p, 4, 123, 1000, 1200, 0, true).xp, 100);
  settle(p, 2, 23, 300, 600, 0, false);
  settle(p, 2, 23, 200, 400, 0, false);
  assert.equal(p.weeklyBest, 600);
  settle(p, 2, 24, 200, 400, 0, false);
  assert.equal(p.weeklyBest, 400);
});
test('Pass caps and corrupt cosmetics do not unlock rewards', () => {
  const p = parseProfile('{"tint":5,"xp":2990,"route":8,"form":-1}');
  assert.deepEqual(p, { ...freshProfile(), tint: 5, xp: 2990 });
  assert.equal(settle(p, 0, 0, 500, 500, 0, false).points, 50);
  assert.equal(settle(p, 0, 0, 500, 500, 0, false).points, 0);
  assert.equal(seasonLevel(p.xp), 30);
  assert.equal(parseProfile('{"tint":6}').tint, 0);
  assert.deepEqual(parseProfile('{'), freshProfile());
});
test('Timed, relaxed and daily finish on their own thresholds', () => {
  assert.equal(goalReached(2, 900, 119.99, 15), false);
  assert.equal(goalReached(2, 900, 120, 15), true);
  assert.equal(goalReached(3, 900, 119, 15), true);
  assert.equal(goalReached(4, 999, 120, 16), false);
  assert.equal(goalReached(4, 1000, 1, 1), true);
  assert.equal(goalReached(0, 5000, 200, 40), false);
});
test('Leviathan telegraphs, tracks once and takes only one charged hit per opening', () => {
  const b = new Leviathan();
  for (let i = 0; i < 3; i++) {
    assert.equal(b.pulse(true), false);
    b.advance(1, 120);
    assert.equal(b.advance(1, i === 0 ? 120 : 220), i === 0);
    assert.equal(b.pulse(false), false);
    assert.equal(b.pulse(true), true);
    assert.equal(b.pulse(true), false);
    b.advance(3, 220);
  }
  assert.equal(b.health, 0);
});
