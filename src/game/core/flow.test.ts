import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOW_ANGLE,
  FLOW_DIRECTIONS,
  allowedFlowDirections,
  canonicalToScreen,
  computeLogicalFrame,
  flowOriginVector,
  getPace,
  pickNextFlow,
  screenToCanonical
} from './flow';
import { createTestEngine } from '../../test/helpers';

test('M3 FLOW: origin vectors match the design table', () => {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  let v = flowOriginVector('down');
  assert.ok(near(v.x, 0) && near(v.y, 1), 'descending: obstacles from below');
  v = flowOriginVector('right');
  assert.ok(near(v.x, 1) && near(v.y, 0), 'right current: obstacles from the right');
  v = flowOriginVector('left');
  assert.ok(near(v.x, -1) && near(v.y, 0));
  v = flowOriginVector('up');
  assert.ok(near(v.x, 0) && near(v.y, -1), 'ascending: obstacles from above');
  v = flowOriginVector('diagRight');
  assert.ok(v.x > 0.6 && v.y > 0.6, 'diagonal');
});

test('M3 FLOW: logical frames cover the screen and transforms round-trip', () => {
  for (const dir of FLOW_DIRECTIONS) {
    const f = computeLogicalFrame(dir, 400, 800);
    assert.ok(f.usableOffset >= 0 && f.usableOffset + f.usableWidth <= f.width + 1e-6);
    const out = { x: 0, y: 0 };
    const a = FLOW_ANGLE[dir];
    canonicalToScreen(123, 456, a, f, 400, 800, out);
    screenToCanonical(out.x, out.y, a, f, 400, 800, out);
    assert.ok(Math.abs(out.x - 123) < 1e-6 && Math.abs(out.y - 456) < 1e-6, dir);
  }
  const right = computeLogicalFrame('right', 400, 800);
  assert.equal(right.width, 800);
  assert.equal(right.height, 400);
});

test('M3 PACE: rhythm table 1.0× → 1.9× rises monotonically with depth', () => {
  assert.equal(getPace(0), 1);
  assert.ok(Math.abs(getPace(300) - 1.1) < 1e-9);
  assert.ok(Math.abs(getPace(700) - 1.25) < 1e-9);
  assert.ok(Math.abs(getPace(2900) - 1.9) < 1e-9);
  let prev = 0;
  for (let d = 0; d <= 3200; d += 10) {
    const p = getPace(d);
    assert.ok(p >= prev - 1e-12);
    prev = p;
  }
});

test('M3 SCHEDULE: no shifts while learning; horizontal first; non-descent returns to descent', () => {
  assert.deepEqual(allowedFlowDirections(100), []);
  assert.deepEqual(allowedFlowDirections(300), ['right', 'left']);
  assert.ok(allowedFlowDirections(1800).includes('vortex'));
  assert.equal(pickNextFlow('down', 100, 0.5, 0.5), 'down');
  assert.equal(pickNextFlow('right', 600, 0.1, 0.5), 'down');
  assert.ok(['right', 'left'].includes(pickNextFlow('down', 600, 0.9, 0.7)));
});

test('M3 ENGINE: a run warns, rotates the camera and rebuilds the world in the new current', () => {
  const { engine } = createTestEngine(400, 800, 3);
  engine.startDive(false, 4242);
  const st = (engine as unknown as { state: { invulnTimer: number; flow: { phase: string; dir: string }; camAngle: number; slices: unknown[] } }).state;
  const events: string[] = [];
  engine.subscribeEvents((e) => events.push(e.type));
  let sawWarning = false;
  let sawTurning = false;
  for (let i = 0; i < 60 * 120 && !events.includes('flowShift'); i++) {
    st.invulnTimer = 5;
    engine.update(1 / 60);
    if (st.flow.phase === 'warning') sawWarning = true;
    if (st.flow.phase === 'turning') sawTurning = true;
  }
  assert.ok(sawWarning && sawTurning, 'warning then camera transition');
  assert.ok(events.includes('flowWarning') && events.includes('flowShift'));
  assert.notEqual(st.flow.dir, 'down');
  assert.ok(Math.abs(st.camAngle) > 1, 'camera rotated to a horizontal current');
  assert.equal(engine.getViewport().width, 800, 'logical frame swapped to landscape');
  assert.ok(st.slices.length > 10, 'world rebuilt');
  const p = engine.getRenderState()!.player;
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  engine.dispose();
});
