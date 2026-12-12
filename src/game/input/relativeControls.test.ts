import test from 'node:test';
import assert from 'node:assert/strict';
import { InputController, type GameMode } from './inputController';
import { createTestEngine, stepFrames } from '../../test/helpers';

function harness(opts = { sensitivity: 2, deadzonePx: 6 }) {
  let mode: GameMode = 'playing';
  const pulses: number[] = [];
  let abilities = 0;
  const c = new InputController(
    {
      getMode: () => mode,
      onPulse: (r) => pulses.push(r),
      onAbility: () => abilities++
    },
    opts
  );
  return { c, pulses, abilityCount: () => abilities, setMode: (m: GameMode) => (mode = m) };
}

test('M1 RELATIVE: finger displacement inside the dead zone produces no steering', () => {
  const { c } = harness();
  c.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 300, y: 900 });
  c.handlePointerMove({ pointerId: 1, pointerType: 'touch', x: 304, y: 903 });
  const d = c.consumeSteerDelta();
  assert.equal(d.dx, 0);
  assert.equal(d.dy, 0);
  assert.equal(c.getState().steerEngaged, false);
});

test('M1 RELATIVE: displacement beyond the dead zone scales by sensitivity and ignores absolute position', () => {
  const { c } = harness();
  c.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 300, y: 900 });
  c.handlePointerMove({ pointerId: 1, pointerType: 'touch', x: 316, y: 900 }); // 16px → 10 beyond dz
  let d = c.consumeSteerDelta();
  assert.ok(Math.abs(d.dx - 20) < 1e-9, `expected 20, got ${d.dx}`);
  c.handlePointerMove({ pointerId: 1, pointerType: 'touch', x: 326, y: 880 });
  d = c.consumeSteerDelta();
  assert.ok(Math.abs(d.dx - 20) < 1e-9);
  assert.ok(Math.abs(d.dy + 40) < 1e-9);
  // consumed deltas reset to zero
  d = c.consumeSteerDelta();
  assert.equal(d.dx, 0);
});

test('M1 RELATIVE: lifting and re-placing the finger elsewhere causes no jump', () => {
  const { c } = harness();
  c.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 100, y: 100 });
  c.handlePointerMove({ pointerId: 1, pointerType: 'touch', x: 140, y: 100 });
  c.consumeSteerDelta();
  c.handlePointerUp({ pointerId: 1 });
  c.handlePointerDown({ pointerId: 2, pointerType: 'touch', x: 600, y: 1100 });
  const d = c.consumeSteerDelta();
  assert.equal(d.dx, 0);
  assert.equal(d.dy, 0);
});

test('M1 CONTROLS: Shift and on-screen sonar button map to ability and latched/charged sonar', () => {
  const { c, pulses, abilityCount } = harness();
  c.handleKeyDown({ code: 'ShiftLeft' });
  assert.equal(abilityCount(), 1);
  // Quick tap latches a charge; a second tap fires it (P5)
  c.beginSonarButton();
  c.endSonarButton();
  assert.deepEqual(pulses, []);
  c.beginSonarButton();
  c.endSonarButton();
  assert.deepEqual(pulses, [0]);
  c.beginSonarButton();
  c.step(1.2, 100);
  c.endSonarButton();
  assert.equal(pulses.length, 2);
  assert.ok(pulses[1] > 0.9, 'long hold on sonar button emits charged pulse');
});

test('M1 ENGINE: Amphi follows the relative target and stays offset from the finger', () => {
  const { engine } = createTestEngine(720, 1280);
  engine.startDive(false, 1234);
  const ic = engine.getInputController()!;
  const startX = engine.getRenderState()!.player.x;
  // Finger placed at the bottom of the screen, far from Amphi
  ic.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 360, y: 1200 });
  for (let i = 0; i < 10; i++) {
    ic.handlePointerMove({ pointerId: 1, pointerType: 'touch', x: 360 + i * 6, y: 1200 });
    engine.update(1 / 60);
  }
  stepFrames(engine, 30);
  const p = engine.getRenderState()!.player;
  assert.ok(p.x > startX + 40, 'Amphi moved right with the swipe');
  assert.ok(Math.abs(p.y - 1200) > 500, 'Amphi never jumps under the finger');
  engine.dispose();
});

test('M1 ENGINE: special ability requires full charge, consumes it and recharges over time', () => {
  const { engine } = createTestEngine();
  engine.startDive(false, 99);
  assert.equal(engine.activateAbility(), false, 'starts half charged');
  stepFrames(engine, 60 * 10);
  assert.equal(engine.getSnapshot().abilityReady, true);
  assert.equal(engine.activateAbility(), true);
  assert.equal(engine.getSnapshot().abilityCharge, 0);
  engine.dispose();
});

test('M1 SETTINGS: sensitivity and dead zone persist and are applied to the input controller', () => {
  const { engine, meta } = createTestEngine();
  engine.updateSettings({ sensitivity: 2.2, deadzone: 10, handedness: 'left' });
  assert.deepEqual(engine.getInputController()!.getSteerSettings(), { sensitivity: 2.2, deadzonePx: 10 });
  assert.equal(meta.get().settings.handedness, 'left');
  assert.equal(engine.getSnapshot().settings.handedness, 'left');
  engine.dispose();
});
