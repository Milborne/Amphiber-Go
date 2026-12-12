import test from 'node:test';
import assert from 'node:assert/strict';
import { BossSystem, EXPOSE_SEC, type BossHost } from './bosses';
import { createTestEngine, stepFrames } from '../../test/helpers';

function host() {
  const st = { shots: 0, hurts: 0, defeated: 0, phases: [] as number[], retreats: 0, px: 200, py: 200 };
  const h: BossHost = {
    viewW: () => 400,
    viewH: () => 800,
    playerX: () => st.px,
    playerY: () => st.py,
    playerRadius: () => 11,
    spawnProjectile: () => {
      st.shots++;
    },
    hurtPlayer: () => {
      st.hurts++;
    },
    warn: () => {},
    onPhase: (p) => st.phases.push(p),
    onHit: () => {},
    onDefeated: () => {
      st.defeated++;
    },
    onRetreat: () => {
      st.retreats++;
    }
  };
  return { h, st };
}

const runUntilExposed = (sys: BossSystem) => {
  for (let i = 0; i < 2000 && sys.boss!.exposed <= 0; i++) sys.step(1 / 60);
};

test('M8 BOSSES: armoured until exposed; only charged/prism waves damage the core', () => {
  const { h, st } = host();
  const sys = new BossSystem(h);
  const b = sys.spawn('coral_warden');
  assert.equal(sys.onWave(1, b.x, b.y, 0, 60, 1), false, 'armoured while not exposed');
  runUntilExposed(sys);
  assert.ok(st.shots > 0, 'attacked before exposing');
  assert.ok(b.exposed > 0 && b.exposed <= EXPOSE_SEC);
  assert.equal(sys.onWave(2, b.x, b.y, 0, 60, 0), false, 'tap pulse only reveals');
  assert.equal(sys.onWave(3, b.x, b.y, 0, 60, 1), true);
  assert.equal(sys.onWave(3, b.x, b.y, 0, 60, 1), false, 'same wave cannot hit twice');
  assert.equal(b.hp, b.maxHp - 1);
});

test('M8 BOSSES: Leviathan changes phase at 2/3 and 1/3 HP and can be defeated', () => {
  const { h, st } = host();
  const sys = new BossSystem(h);
  const b = sys.spawn('leviathan');
  let wave = 10;
  while (!b.defeated) {
    runUntilExposed(sys);
    sys.onWave(wave++, b.x, b.y, 0, 100, 2);
    for (let i = 0; i < 60; i++) sys.step(1 / 60);
  }
  assert.deepEqual(st.phases, [2, 3]);
  assert.equal(st.defeated, 1);
});

test('M8 BOSSES: minibosses retreat after their timeout', () => {
  const { h, st } = host();
  st.px = -500; // keep the player away from projectiles/body
  const sys = new BossSystem(h);
  sys.spawn('kelp_strangler');
  for (let i = 0; i < 60 * 70; i++) sys.step(1 / 60);
  assert.equal(st.retreats, 1);
});

test('M8–M9 ENGINE: boss spawns at its depth; expedition ends victorious after the Leviathan; checkpoint resume', () => {
  const { engine, meta } = createTestEngine(400, 800, 3);
  engine.selectMode('expedition');
  engine.startDive(false, 77);
  const st = (engine as unknown as { state: { depthMeters: number; invulnTimer: number } }).state;
  st.depthMeters = 2999.5;
  st.invulnTimer = 1e9;
  engine.bosses.reset(2999);
  stepFrames(engine, 120);
  const snap = engine.getSnapshot();
  assert.equal(engine.getRunMode(), 'expedition');
  assert.equal(snap.boss?.id, 'leviathan');
  const boss = engine.bosses.boss!;
  boss.hp = 1;
  boss.exposed = 1;
  engine.bosses.onWave(999, boss.x, boss.y, 0, 200, 1);
  stepFrames(engine, 60 * 4);
  const end = engine.getSnapshot();
  assert.equal(end.mode, 'gameover');
  assert.equal(end.completed, true);
  assert.ok(end.rewards && end.rewards.xp > 0);
  assert.equal(meta.get().modeRecords.expedition.wins, 1);
  assert.equal(meta.get().stats.leviathanDefeated, 1);

  // Interrupted run → checkpoint → resume
  engine.selectMode('endless');
  engine.startDive(false, 55);
  st.depthMeters = 900;
  st.invulnTimer = 1e9;
  engine.bosses.reset(900);
  engine.extras.syncToDepth(900);
  stepFrames(engine, 60 * 6);
  assert.ok(meta.get().checkpoint, 'checkpoint saved during the run');
  const cpDepth = meta.get().checkpoint!.depth;
  engine.returnToTitle();
  assert.equal(engine.resumeCheckpoint(false), true);
  assert.ok(Math.abs(engine.getSnapshot().depth - cpDepth) < 5);
  engine.dispose();
});

test('M9 MODES ENGINE: time attack ends after its limit; zen ignores damage', () => {
  const { engine } = createTestEngine(400, 800, 4);
  engine.selectMode('zen');
  engine.startDive(false, 1);
  const st = (engine as unknown as { state: { lives: number; invulnTimer: number } }).state;
  const lives = st.lives;
  (engine as unknown as { hurtPlayer: (x: number, y: number) => void }).hurtPlayer(1, 0);
  assert.equal(st.lives, lives, 'zen: no damage');
  engine.selectMode('timeattack');
  engine.startDive(false, 2);
  const s2 = (engine as unknown as { state: { runTime: number; invulnTimer: number } }).state;
  s2.invulnTimer = 1e9;
  s2.runTime = 179.9;
  stepFrames(engine, 30);
  assert.equal(engine.getSnapshot().mode, 'gameover');
  assert.equal(engine.getSnapshot().completed, true);
  engine.dispose();
});
