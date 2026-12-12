import test from 'node:test';
import assert from 'node:assert/strict';
import { COSMETICS, isCosmeticOwned } from '../content/cosmetics';
import { ACHIEVEMENTS, evaluateAchievements } from '../content/achievements';
import { applyRunToBoard, dayKey, generateBoard, refreshBoards, weekKey } from '../content/missions';
import { PASS_LEVELS, PASS_TRACK, passLevelFromXp } from '../content/pass';
import { MODES, MODE_ORDER, dailySeed } from '../content/modes';
import { BOSSES, MINIBOSS_ORDER, nextBossAfter } from '../systems/bosses';
import { BIOMES } from '../core/biomes';
import { EVOLUTIONS } from '../content/evolutions';
import { BONUS_IDS } from '../content/bonuses';
import { SECRET_PLACES } from '../content/secrets';
import { ENEMY_FAMILIES } from '../core/worldGen';
import { applyRunToProfile, claimMission, claimPassLevel, levelFromXp } from './progression';
import { createRunSummary } from './runSummary';
import { createDefaultMetaProfile } from './metaStore';

test('M8 CONTENT: all content targets of the plan are met', () => {
  assert.equal(BIOMES.length - 1, 6, '6 biomes + final zone');
  assert.equal(Object.keys(EVOLUTIONS).length, 3, '3 evolutions');
  assert.equal(ENEMY_FAMILIES.length, 12, '12 enemy families');
  assert.equal(MINIBOSS_ORDER.length, 6, '6 minibosses');
  assert.ok(BOSSES.leviathan, '1 final boss');
  assert.equal(BONUS_IDS.length, 20, '20 bonuses');
  assert.equal(SECRET_PLACES.length, 15, '15 secret places');
  assert.equal(COSMETICS.length, 30, '30 cosmetics');
  assert.equal(new Set(COSMETICS.map((c) => c.id)).size, 30);
  assert.equal(ACHIEVEMENTS.length, 40, '40 achievements');
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, 40);
  assert.equal(PASS_TRACK.length, PASS_LEVELS);
  assert.equal(PASS_LEVELS, 30, '30 pass levels');
  assert.equal(MODE_ORDER.length, 5, '5 game modes');
});

test('M8 CONTENT: cosmetic sources reference real achievements and pass levels', () => {
  for (const c of COSMETICS) {
    if (c.source.kind === 'achievement') {
      const id = c.source.id;
      assert.ok(ACHIEVEMENTS.some((a) => a.id === id), `${c.id} → ${id}`);
    }
    if (c.source.kind === 'pass') {
      const lv = PASS_TRACK[c.source.level - 1];
      const r = c.source.premium ? lv.premium : lv.free;
      assert.ok(r.kind === 'cosmetic' && r.id === c.id, `${c.id} on pass level ${c.source.level}`);
    }
  }
  const input = { level: 1, unlocked: [], achievements: {}, relics: 0 };
  assert.ok(isCosmeticOwned(COSMETICS[0], input), 'defaults are owned');
  const lvl3 = COSMETICS.find((c) => c.id === 'skin_coral')!;
  assert.equal(isCosmeticOwned(lvl3, input), false);
  assert.equal(isCosmeticOwned(lvl3, { ...input, level: 3 }), true);
});

test('M9 PROGRESSION: levels, run merge, achievements, missions and evolutions', () => {
  assert.equal(levelFromXp(0).level, 1);
  assert.equal(levelFromXp(200).level, 2);
  assert.ok(levelFromXp(1e9).level <= 50);

  const p = createDefaultMetaProfile();
  const now = new Date(Date.UTC(2026, 11, 12));
  refreshBoards(p.missions, now);
  assert.equal(p.missions.daily.items.length, 3);
  const run = createRunSummary('endless', 'larva');
  run.depth = 1200;
  run.score = 1700;
  run.plankton = 80;
  run.pulses = 30;
  run.secrets = 1;
  run.secretTypes = ['wreck'];
  run.revealed = { angler: 3, eel: 1 };
  run.livesLeft = 2;
  const r = applyRunToProfile(p, run, now);
  assert.ok(r.xp > 0 && r.pearls > 0);
  assert.equal(p.stats.runs, 1);
  assert.equal(p.modeRecords.endless.bestDepth, 1200);
  assert.ok(r.isNewBest);
  assert.ok(r.achievements.includes('depth_1000'));
  assert.ok(r.achievements.includes('secret_wreck'));
  assert.ok(p.achievements.first_dive);
  assert.equal(p.bestiary.angler.revealed, 3);
  assert.equal(p.checkpoint, null, 'checkpoint cleared when the run ends');
  // Second evaluation never repeats unlocked achievements
  assert.deepEqual(evaluateAchievements(p, run).filter((id) => r.achievements.includes(id)), []);
  // Nautilus unlocks at 1000 m best depth
  assert.ok(p.unlocks.evolutions.includes('nautilus'));
});

test('M9 MISSIONS: deterministic boards, cumulative vs single metrics, claiming', () => {
  const a = generateBoard('2026-12-12', false);
  const b = generateBoard('2026-12-12', false);
  assert.deepEqual(a, b);
  assert.equal(new Set(a.items.map((i) => i.id)).size, 3);
  assert.match(weekKey(new Date(Date.UTC(2026, 0, 1))), /^20(25|26)-W\d\d$/);
  assert.equal(dayKey(new Date(Date.UTC(2026, 4, 3))), '2026-05-03');
  const board = { key: 'x', items: [{ id: 'd_total_1500', progress: 0, claimed: false }, { id: 'd_depth_800', progress: 0, claimed: false }] };
  const run = createRunSummary();
  run.depth = 700;
  applyRunToBoard(board, run);
  applyRunToBoard(board, run);
  assert.equal(board.items[0].progress, 1400, 'cumulative');
  assert.equal(board.items[1].progress, 700, 'single best');
  run.depth = 900;
  const done = applyRunToBoard(board, run);
  assert.deepEqual(done.sort(), ['d_depth_800', 'd_total_1500']);
  const p = createDefaultMetaProfile();
  p.missions.daily = board;
  const pearls = p.account.pearls;
  assert.equal(claimMission(p, 'd_depth_800'), true);
  assert.equal(claimMission(p, 'd_depth_800'), false, 'only once');
  assert.ok(p.account.pearls > pearls);
});

test('M9 PASS: free track claimable by level, premium requires purchase', () => {
  const p = createDefaultMetaProfile();
  assert.equal(claimPassLevel(p, 1, false), false, 'level not reached');
  p.pass.xp = 400 * 10;
  assert.equal(passLevelFromXp(p.pass.xp), 10);
  assert.equal(claimPassLevel(p, 10, false), true);
  assert.ok(p.unlocks.cosmetics.includes('skin_void'));
  assert.equal(claimPassLevel(p, 7, true), false, 'premium locked');
  p.pass.premium = true;
  assert.equal(claimPassLevel(p, 7, true), true);
  assert.ok(p.unlocks.cosmetics.includes('trail_ember'));
});

test('M9 MODES: rules differ per mode; daily seed is stable per day', () => {
  assert.equal(MODES.expedition.goalDepth, 3000);
  assert.equal(MODES.timeattack.timeLimit, 180);
  assert.equal(MODES.zen.noDamage, true);
  assert.equal(MODES.daily.seed, 'daily');
  const d = new Date(Date.UTC(2026, 11, 12, 3));
  assert.equal(dailySeed(d), dailySeed(new Date(Date.UTC(2026, 11, 12, 22))));
  assert.notEqual(dailySeed(d), dailySeed(new Date(Date.UTC(2026, 11, 13))));
});

test('M8 BOSSES: schedule places a miniboss per biome and the Leviathan at 3000 m', () => {
  assert.deepEqual(nextBossAfter(0), { depth: 380, id: 'coral_warden' });
  assert.equal(nextBossAfter(380).id, 'kelp_strangler');
  assert.deepEqual(nextBossAfter(2900), { depth: 3000, id: 'leviathan' });
  assert.equal(nextBossAfter(3000).id, 'coral_warden');
  assert.equal(nextBossAfter(3000).depth, 3380);
});
