import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine, createGameEngine } from './gameEngine';
import type { GameEngineEvent, HudSnapshot } from './contracts';
import { SaveManager, type KeyValueStorage } from '../../platform/saveManager';
import { SoundEngine } from '../../audio/soundEngine';

class MemoryStorage implements KeyValueStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function createDeterministicRandom(seed = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('ENGINE INIT: initializes cleanly, creates SaveManager/SoundEngine once, and returns zero-GC render view', () => {
  const storage = new MemoryStorage();
  const engine = createGameEngine({
    random: createDeterministicRandom(1),
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });

  assert.equal(engine.isInitialized(), false);
  assert.equal(engine.initialize({ viewW: 1280, viewH: 720 }), true);
  assert.equal(engine.isInitialized(), true);
  assert.equal(engine.getMode(), 'title');

  // Idempotent second initialize()
  assert.equal(engine.initialize({ viewW: 1280, viewH: 720 }), true);
  const diag = engine.getDiagnostics();
  assert.equal(diag.saveManagerCreateCount, 1);
  assert.equal(diag.audioCreateCount, 1);

  // Zero-GC render state view reuses exact same object reference across frames
  const frameA = engine.getRenderState();
  engine.update(0.016);
  const frameB = engine.getRenderState();
  assert.ok(frameA && frameB);
  assert.equal(frameA, frameB, 'getRenderState() should reuse a pre-allocated view object');
  assert.ok(frameB.time > 0);

  engine.dispose();
});

test('ENGINE DETERMINISM: identical run seeds and dt steps produce identical simulation states', () => {
  const runSimulation = (): {
    depth: number;
    score: number;
    playerX: number;
    playerY: number;
    sliceCount: number;
    firstSliceLeft: number;
    firstSliceRight: number;
    planktonCount: number;
    hazardCount: number;
  } => {
    const storage = new MemoryStorage();
    const engine = new GameEngine({
      random: createDeterministicRandom(9001),
      createSaveManager: () => new SaveManager({ storage }),
      createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
    });
    engine.initialize({ viewW: 1024, viewH: 768 });
    engine.startDive(false, 424242);

    const input = engine.getInputController()!;
    input.handleKeyDown({ code: 'ArrowRight' });
    for (let i = 0; i < 90; i++) {
      engine.update(1 / 60);
      if (i === 30) {
        input.handleKeyUp('ArrowRight');
        input.handleKeyDown({ code: 'Space' });
        input.handleKeyUp('Space');
      }
      if (i === 50) {
        input.handleKeyDown({ code: 'ArrowLeft' });
      }
    }

    const snap = engine.getSnapshot();
    const render = engine.getRenderState()!;
    const result = {
      depth: snap.depth,
      score: snap.score,
      playerX: render.player.x,
      playerY: render.player.y,
      sliceCount: render.slices.length,
      firstSliceLeft: render.slices[0]?.leftX ?? 0,
      firstSliceRight: render.slices[0]?.rightX ?? 0,
      planktonCount: render.plankton.length,
      hazardCount: render.hazards.length
    };
    engine.dispose();
    return result;
  };

  const runA = runSimulation();
  const runB = runSimulation();
  assert.deepEqual(runA, runB, 'Same seed and inputs must simulate identically');
  assert.ok(runA.depth > 0, 'Simulation must descend and accumulate depth');
  assert.ok(runA.sliceCount > 5, 'Procedural slices must populate');
});

test('ENGINE PAUSE/RESUME & ENDRUN: freezes simulation when paused, resumes cleanly, and persists records on endRun', () => {
  const storage = new MemoryStorage();
  const events: GameEngineEvent[] = [];
  const engine = createGameEngine({
    random: createDeterministicRandom(77),
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null }),
    onEvent: (evt) => events.push(evt)
  });

  engine.initialize({ viewW: 1280, viewH: 720 });
  engine.startDive(false, 1234);

  for (let i = 0; i < 45; i++) {
    engine.update(1 / 60);
  }
  const depthBeforePause = engine.getSnapshot().depth;
  const playerBeforePause = { ...engine.getRenderState()!.player };
  assert.ok(depthBeforePause > 0);

  // Pause freezes depth & player movement
  engine.pause();
  assert.equal(engine.getMode(), 'paused');
  for (let i = 0; i < 30; i++) {
    engine.update(1 / 60);
  }
  assert.equal(engine.getSnapshot().depth, depthBeforePause);
  assert.equal(engine.getRenderState()!.player.x, playerBeforePause.x);
  assert.equal(engine.getRenderState()!.player.y, playerBeforePause.y);

  // Resume advances simulation again
  engine.resume();
  assert.equal(engine.getMode(), 'playing');
  for (let i = 0; i < 45; i++) {
    engine.update(1 / 60);
  }
  assert.ok(engine.getSnapshot().depth > depthBeforePause);

  // End run persists best depth and emits runComplete
  engine.endRun();
  assert.equal(engine.getMode(), 'gameover');
  const finalSnap = engine.getSnapshot();
  assert.ok(finalSnap.lastRun);
  assert.equal(finalSnap.bestDepth, finalSnap.lastRun.depth);
  assert.equal(events.some((e) => e.type === 'pause'), true);
  assert.equal(events.some((e) => e.type === 'resume'), true);
  assert.equal(events.some((e) => e.type === 'runComplete'), true);

  engine.dispose();
});

test('ENGINE RESEARCH STATION & DISPOSAL: handles upgrades cleanly and becomes inert after dispose', () => {
  const storage = new MemoryStorage();
  const save = new SaveManager({ storage });
  save.addPlankton(120, { immediate: true });

  const snapshots: HudSnapshot[] = [];
  const engine = createGameEngine({
    random: createDeterministicRandom(5),
    createSaveManager: () => save,
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });

  engine.initialize({ viewW: 1280, viewH: 720 });
  engine.subscribeSnapshot((s) => snapshots.push(s), { immediate: false });

  engine.openResearchStation('title');
  assert.equal(engine.getMode(), 'shop');
  assert.equal(engine.buyUpgrade('sonar'), true);
  assert.equal(engine.getSnapshot().upgrades.sonar, 1);
  assert.equal(engine.getSnapshot().planktonBank, 75);

  engine.closeResearchStation();
  assert.equal(engine.getMode(), 'title');

  // Dispose stops updates and clears listeners
  const countBeforeDispose = snapshots.length;
  engine.dispose();
  assert.equal(engine.isDisposed(), true);
  assert.equal(engine.isInitialized(), false);
  assert.equal(engine.initialize(), false);
  engine.startDive(false);
  engine.update(0.016);
  assert.equal(snapshots.length, countBeforeDispose, 'Disposed engine must emit no further snapshots');
  assert.equal(engine.getRenderState(), null, 'Disposed engine must return null from getRenderState()');
});

test('ENGINE PAUSE & RETURN TO TITLE: pause freezes simulation time completely and returnToTitle clears transient combat/defeat state', () => {
  const storage = new MemoryStorage();
  const engine = createGameEngine({
    random: createDeterministicRandom(19),
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });

  engine.initialize({ viewW: 1280, viewH: 720 });
  engine.startDive(false, 5555);
  for (let i = 0; i < 30; i++) {
    engine.update(1 / 60);
  }

  engine.pause();
  const timeAtPause = engine.getRenderState()!.time;
  const depthAtPause = engine.getSnapshot().depth;
  for (let i = 0; i < 60; i++) {
    engine.update(1 / 60);
  }
  assert.equal(engine.getRenderState()!.time, timeAtPause, 'Pause must freeze elapsed simulation time');
  assert.equal(engine.getSnapshot().depth, depthAtPause, 'Pause must freeze depth progression');

  engine.resume();
  engine.update(1 / 60);
  assert.ok(engine.getRenderState()!.time > timeAtPause, 'Resume must restore simulation time progression');

  // Force wall collisions until player takes damage and verify returnToTitle clears all stale combat/world state
  const input = engine.getInputController()!;
  input.handleKeyDown({ code: 'ArrowLeft' });
  for (let i = 0; i < 120 && engine.getSnapshot().lives === 3; i++) {
    engine.update(1 / 60);
  }
  engine.returnToTitle();

  const titleState = engine.getRenderState()!;
  assert.equal(titleState.mode, 'title');
  assert.equal(titleState.slices.length, 0);
  assert.equal(titleState.hazards.length, 0);
  assert.equal(titleState.plankton.length, 0);
  assert.equal(titleState.currents.length, 0);
  assert.equal(titleState.pendingGameOver, false);
  assert.equal(titleState.defeatTimer, 0);
  assert.equal(titleState.trauma, 0);
  assert.equal(titleState.invulnTimer, 0);
  assert.equal(titleState.player.hitFlash, 0);

  // Calling endRun outside playing mode is a safe no-op
  engine.endRun();
  assert.equal(engine.getMode(), 'title');

  engine.dispose();
});

test('ENGINE SNAPSHOT & EVENT RELIABILITY: preserves event order, isolates subscribers, and avoids sync storage writes in gameplay loop', () => {
  let setItemCount = 0;
  const innerStorage = new MemoryStorage();
  const trackedStorage: KeyValueStorage = {
    getItem: (key) => innerStorage.getItem(key),
    setItem: (key, value) => {
      setItemCount++;
      innerStorage.setItem(key, value);
    },
    removeItem: (key) => innerStorage.removeItem(key)
  };

  let fakeNow = 1000;
  const scheduledTimers: Array<() => void> = [];
  const save = new SaveManager({
    storage: trackedStorage,
    scheduleTimer: (cb) => {
      scheduledTimers.push(cb);
      return scheduledTimers.length;
    },
    cancelTimer: () => {}
  });
  save.addPlankton(100, { immediate: true });

  const engine = createGameEngine({
    now: () => fakeNow,
    snapshotThrottleMs: 100,
    random: createDeterministicRandom(707),
    createSaveManager: () => save,
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });

  engine.initialize({ viewW: 1280, viewH: 720 });

  const snapA: HudSnapshot[] = [];
  const snapB: HudSnapshot[] = [];
  const eventsA: GameEngineEvent[] = [];
  const eventsB: GameEngineEvent[] = [];

  const unsubSnapA = engine.subscribeSnapshot((s) => snapA.push(s));
  const unsubEventsA = engine.subscribeEvents((e) => eventsA.push(e));
  const unsubEventsB = engine.subscribeEvents((e) => eventsB.push(e));

  // Verify upgrade purchase event + snapshot order
  engine.openResearchStation('title');
  assert.equal(engine.buyUpgrade('sonar'), true);
  engine.closeResearchStation();

  // Start dive and verify zero synchronous localStorage writes during 60 FPS gameplay updates
  engine.startDive(false, 8888);
  const writesAfterStart = setItemCount;

  // Step 3 frames (48ms < 100ms throttle); depth advances internally
  for (let i = 0; i < 3; i++) {
    fakeNow += 16;
    engine.update(1 / 60);
  }

  // Subscribe a second listener mid-throttle window: must NOT suppress pending update for snapA
  const unsubSnapB = engine.subscribeSnapshot((s) => snapB.push(s), { immediate: true });
  assert.equal(snapB.length, 1);

  // Advance past throttle window -> both snapA and snapB must receive updated depth
  for (let i = 0; i < 12; i++) {
    fakeNow += 16;
    engine.update(1 / 60);
  }
  assert.ok(snapA[snapA.length - 1].depth > 0, 'Earlier subscriber must still receive throttled updates');
  assert.equal(
    setItemCount,
    writesAfterStart,
    'Active gameplay update() loop must perform zero synchronous storage writes'
  );

  // Unsubscribe listener B and confirm it receives zero further snapshots or events
  const snapBCountBeforeUnsub = snapB.length;
  const eventsBCountBeforeUnsub = eventsB.length;
  unsubSnapB();
  unsubEventsB();

  // Trigger fatal damage sequence by steering into left wall until defeat completes
  const input = engine.getInputController()!;
  input.handleKeyDown({ code: 'ArrowLeft' });
  for (let i = 0; i < 600 && engine.getMode() === 'playing'; i++) {
    fakeNow += 50;
    engine.update(0.05);
  }
  input.handleKeyUp('ArrowLeft');

  assert.equal(engine.getMode(), 'gameover', 'Three hits + defeat beat must transition to gameover');
  assert.equal(snapB.length, snapBCountBeforeUnsub, 'Unsubscribed snapshot listener must receive no further updates');
  assert.equal(eventsB.length, eventsBCountBeforeUnsub, 'Unsubscribed event listener must receive no further events');

  // Verify strict discrete event ordering: damage(fatal) -> modeChange(gameover) -> runComplete
  const fatalIdx = eventsA.findIndex((e) => e.type === 'damage' && e.isFatal);
  const gameOverModeIdx = eventsA.findIndex((e) => e.type === 'modeChange' && e.mode === 'gameover');
  const runCompleteIdx = eventsA.findIndex((e) => e.type === 'runComplete');
  assert.ok(fatalIdx >= 0, 'Fatal damage event must be emitted');
  assert.ok(gameOverModeIdx > fatalIdx, 'modeChange(gameover) must occur after fatal damage');
  assert.ok(runCompleteIdx > gameOverModeIdx, 'runComplete must occur after modeChange(gameover)');

  // Calling endRun() again in gameover mode must not emit a duplicate runComplete
  const runCompleteCountBefore = eventsA.filter((e) => e.type === 'runComplete').length;
  engine.endRun();
  assert.equal(
    eventsA.filter((e) => e.type === 'runComplete').length,
    runCompleteCountBefore,
    'Repeated endRun() must not emit duplicate runComplete events'
  );

  unsubSnapA();
  unsubEventsA();
  engine.dispose();
});


test('ENGINE ACTION LOCK: while a rewarded ad loads no dive can start and the results screen cannot be left', () => {
  const storage = new MemoryStorage();
  const engine = createGameEngine({
    random: createDeterministicRandom(7),
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });
  engine.initialize({ viewW: 400, viewH: 800 });
  engine.startDive(true, 99);
  engine.endRun();
  assert.equal(engine.getMode(), 'gameover');

  engine.setActionLock(true);
  assert.equal(engine.isActionLocked(), true);
  engine.startDive(true, 100);
  assert.equal(engine.getMode(), 'gameover', 'Dive must not start while locked');
  engine.returnToTitle();
  engine.openResearchStation('gameover');
  assert.equal(engine.getMode(), 'gameover', 'Menus must stay put while locked');

  engine.setActionLock(false);
  engine.startDive(true, 100);
  assert.equal(engine.getMode(), 'playing');
  engine.dispose();
});

for (const dir of ['right', 'left'] as const) {
  test(`VISION ANCHOR: after a turn to the ${dir}, Amphi sits on the far side and sees ≥70 % of the screen ahead`, () => {
    const storage = new MemoryStorage();
    const engine = createGameEngine({
      random: createDeterministicRandom(3),
      createSaveManager: () => new SaveManager({ storage }),
      createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
    });
    engine.initialize({ viewW: 360, viewH: 800 });
    engine.startDive(true, 42);
    // Make Amphi invulnerable-ish for the check: we only care about position
    engine.forceFlowShift(dir);
    for (let i = 0; i < 60 * 6; i++) engine.update(1 / 60);
    const p = engine.getPlayerScreenPosition()!;
    assert.ok(p);
    // Obstacles arrive from the side named by the flow: 'right' → from the right edge
    const ahead = dir === 'right' ? p.screenW - p.x : p.x;
    assert.ok(ahead / p.screenW >= 0.7, `visible path ahead ${(ahead / p.screenW).toFixed(2)} of width`);
    engine.dispose();
  });
}

test('START POSITION: a dive always starts near the top, wherever the menu showcase Amphi was swimming', () => {
  const storage = new MemoryStorage();
  const engine = createGameEngine({
    random: createDeterministicRandom(5),
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });
  engine.initialize({ viewW: 450, viewH: 1000 });
  engine.setTitleShowcaseY(0.75);
  for (let i = 0; i < 30; i++) engine.update(1 / 60);
  engine.startDive(true, 11);
  for (let i = 0; i < 120; i++) engine.update(1 / 60);
  const p = engine.getPlayerScreenPosition()!;
  assert.ok(p.y / p.screenH <= 0.16, `Amphi starts at ${(p.y / p.screenH).toFixed(2)} of the screen height`);
  engine.dispose();
});
