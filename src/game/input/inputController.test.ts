import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../core/config';
import { createPlayerState, stepPlayerMovement } from '../core/player';
import {
  INPUT_DEFAULTS,
  InputController,
  type GameMode,
  type InputControllerOptions
} from './inputController';

function createHarness(initialMode: GameMode = 'playing', options?: InputControllerOptions) {
  let mode: GameMode = initialMode;
  const pulses: number[] = [];
  const chargeEvents: Array<{ charging: boolean; ratio: number }> = [];
  let userGestures = 0;
  let muteToggles = 0;
  let pauseToggles = 0;
  let restarts = 0;
  let starts = 0;
  let shopCloses = 0;

  const controller = new InputController(
    {
      getMode: () => mode,
      onPulse: (ratio) => pulses.push(ratio),
      onChargeChange: (charging, ratio) => chargeEvents.push({ charging, ratio }),
      onUserGesture: () => {
        userGestures++;
      },
      onToggleMute: () => {
        muteToggles++;
      },
      onTogglePause: () => {
        pauseToggles++;
      },
      onRestart: () => {
        restarts++;
      },
      onStartDive: () => {
        starts++;
      },
      onCloseShop: () => {
        shopCloses++;
      }
    },
    options
  );

  return {
    controller,
    pulses,
    chargeEvents,
    setMode(next: GameMode) {
      mode = next;
    },
    getCounts() {
      return { userGestures, muteToggles, pauseToggles, restarts, starts, shopCloses };
    }
  };
}

test('pointer movement tracks desktop mouse and active touch drags without untracked touch drift', () => {
  const { controller } = createHarness('playing');

  // Desktop mouse move activates steering immediately
  controller.handlePointerMove({ pointerId: 1, pointerType: 'mouse', x: 320, y: 240 });
  const s = controller.getState();
  assert.equal(s.pointerActive, true);
  assert.equal(s.pointerIsTouch, false);
  assert.equal(s.pointerX, 320);
  assert.equal(s.pointerY, 240);

  // Untracked touch move without pressActive is ignored
  controller.reset();
  controller.handlePointerMove({ pointerId: 9, pointerType: 'touch', x: 111, y: 222 });
  assert.equal(s.pointerActive, false);

  // Active touch drag updates pointer coordinates
  controller.handlePointerDown({ pointerId: 2, pointerType: 'touch', x: 150, y: 400 });
  controller.handlePointerMove({ pointerId: 2, pointerType: 'touch', x: 260, y: 360 });
  assert.equal(s.pointerActive, true);
  assert.equal(s.pointerIsTouch, true);
  assert.equal(s.pointerX, 260);
  assert.equal(s.pointerY, 360);
});

test('pointer release clears pointerActive, pressActive, and prevents chasing stale coordinates', () => {
  const { controller } = createHarness('playing');

  // Touch drag to (400, 500) then release
  controller.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 100, y: 500 });
  controller.handlePointerMove({ pointerId: 1, pointerType: 'touch', x: 400, y: 500 });
  controller.handlePointerUp({ pointerId: 1 });

  const s = controller.getState();
  assert.equal(s.pointerActive, false);
  assert.equal(s.pressActive, false);
  assert.equal(s.pointerId, null);
  assert.equal(s.pressMoved, false);
  assert.equal(s.chargeCancelled, false);
  assert.equal(s.charging, false);
  assert.equal(s.chargeRatio, 0);

  // Verify player simulation receives no artificial movement after pointer release
  const restingPlayer = createPlayerState(100, 300);
  const { kx, ky } = controller.getKeyboardAxes();
  const nextStep = stepPlayerMovement(
    restingPlayer,
    {
      kx,
      ky,
      pointerActive: s.pointerActive,
      pointerIsTouch: s.pointerIsTouch,
      pointerX: s.pointerX,
      pointerY: s.pointerY,
      currentForceX: 0,
      viewW: 800,
      viewH: 600
    },
    0.016
  );
  assert.equal(nextStep.x, 100);
  assert.equal(nextStep.y, 300);
  assert.equal(nextStep.vx, 0);
  assert.equal(nextStep.vy, 0);

  // Mouse pointer release also clears pointerActive
  controller.handlePointerDown({ pointerId: 5, pointerType: 'mouse', x: 200, y: 300, button: 0 });
  controller.handlePointerUp({ pointerId: 5 });
  assert.equal(s.pointerActive, false);
  assert.equal(s.pressActive, false);
});

test('stationary hold activates charged sonar on both touch and desktop mouse', () => {
  const { controller, pulses } = createHarness('playing');

  // Touch stationary hold (tiny 4px natural finger tremor stays under drag threshold)
  controller.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 200, y: 400 });
  controller.handlePointerMove({ pointerId: 1, pointerType: 'touch', x: 203, y: 402 });
  controller.step(CONFIG.CHARGE_THRESHOLD_SEC + 0.35, 100);

  const s = controller.getState();
  assert.equal(s.charging, true);
  assert.ok(s.chargeRatio > 0.4 && s.chargeRatio <= 1);

  controller.handlePointerUp({ pointerId: 1 });
  assert.equal(pulses.length, 1);
  assert.ok(pulses[0] > 0.4, 'Stationary touch hold should emit charged sonar pulse');
  assert.equal(s.charging, false);
  assert.equal(s.pointerActive, false);

  // Desktop mouse stationary hold
  controller.handlePointerDown({ pointerId: 2, pointerType: 'mouse', x: 300, y: 300, button: 0 });
  controller.step(CONFIG.CHARGE_FULL_SEC, 100);
  assert.equal(s.charging, true);
  assert.equal(s.chargeRatio, 1);
  controller.handlePointerUp({ pointerId: 2 });
  assert.equal(pulses.length, 2);
  assert.equal(pulses[1], 1);
});

test('dragging beyond movement threshold cancels pending charge and never emits a pulse', () => {
  const { controller, pulses } = createHarness('playing');

  // Case 1: Drag immediately before charge threshold, then hold finger down for 1 second while dragging
  controller.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 150, y: 400 });
  controller.step(0.05, 100);
  controller.handlePointerMove({
    pointerId: 1,
    pointerType: 'touch',
    x: 150 + INPUT_DEFAULTS.DRAG_THRESHOLD_PX + 10,
    y: 400
  });
  controller.step(0.9, 100);

  const s = controller.getState();
  assert.equal(s.pressMoved, true);
  assert.equal(s.chargeCancelled, true);
  assert.equal(s.charging, false);
  assert.equal(s.chargeRatio, 0);

  controller.handlePointerUp({ pointerId: 1 });
  assert.equal(pulses.length, 0, 'Dragged movement must never consume sonar energy');

  // Case 2: Stationary hold enters charging state, THEN user drags beyond threshold to dodge
  controller.handlePointerDown({ pointerId: 2, pointerType: 'touch', x: 200, y: 400 });
  controller.step(CONFIG.CHARGE_THRESHOLD_SEC + 0.25, 100);
  assert.equal(s.charging, true, 'Should be charging while stationary');

  controller.handlePointerMove({
    pointerId: 2,
    pointerType: 'touch',
    x: 200,
    y: 400 - INPUT_DEFAULTS.DRAG_THRESHOLD_PX - 12
  });
  assert.equal(s.charging, false, 'Dragging after charge starts must immediately cancel charging');
  assert.equal(s.chargeRatio, 0);

  controller.step(0.3, 100);
  assert.equal(s.charging, false, 'Must stay cancelled for remainder of the drag');

  controller.handlePointerUp({ pointerId: 2 });
  assert.equal(pulses.length, 0, 'Cancelled charge drag must not fire tap or charged sonar on release');
});

test('quick tap emits normal sonar pulse and preserves two-finger secondary tap while dragging', () => {
  const { controller, pulses } = createHarness('playing');

  // Mobile quick tap
  controller.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 180, y: 380 });
  controller.step(0.11, 100);
  controller.handlePointerUp({ pointerId: 1 });
  assert.deepEqual(pulses, [0]);

  // Desktop quick click
  controller.handlePointerDown({ pointerId: 2, pointerType: 'mouse', x: 240, y: 300, button: 0 });
  controller.step(0.08, 100);
  controller.handlePointerUp({ pointerId: 2 });
  assert.deepEqual(pulses, [0, 0]);

  // Two-finger interaction: drag with finger 1, tap with finger 2
  controller.handlePointerDown({ pointerId: 10, pointerType: 'touch', x: 100, y: 420 });
  controller.handlePointerMove({ pointerId: 10, pointerType: 'touch', x: 210, y: 420 });
  controller.handlePointerDown({ pointerId: 11, pointerType: 'touch', x: 320, y: 460 });
  assert.deepEqual(pulses, [0, 0, 0], 'Secondary finger tap must emit instant sonar pulse');

  // Lifting second finger must NOT clear primary finger tracking
  controller.handlePointerUp({ pointerId: 11 });
  const s = controller.getState();
  assert.equal(s.pressActive, true);
  assert.equal(s.pointerActive, true);
  assert.equal(s.pointerId, 10);
  assert.equal(s.pointerX, 210);

  // Lifting primary finger ends drag cleanly without firing another pulse
  controller.handlePointerUp({ pointerId: 10 });
  assert.deepEqual(pulses, [0, 0, 0]);
  assert.equal(s.pointerActive, false);
  assert.equal(s.pressActive, false);
});

test('interrupted pointer interactions (pointercancel, lostpointercapture, blur, visibilitychange) leave no stuck state and fire no pulse', () => {
  const { controller, pulses } = createHarness('playing');
  const s = controller.getState();

  // 1. pointercancel during active charge
  controller.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 200, y: 300 });
  controller.step(0.5, 100);
  assert.equal(s.charging, true);
  controller.handlePointerCancel(1);
  assert.equal(s.pointerActive, false);
  assert.equal(s.pressActive, false);
  assert.equal(s.charging, false);
  assert.equal(s.chargeRatio, 0);
  assert.equal(pulses.length, 0, 'pointercancel must never emit an accidental pulse');

  // 2. lostpointercapture during touch drag
  controller.handlePointerDown({ pointerId: 2, pointerType: 'touch', x: 200, y: 300 });
  controller.handlePointerMove({ pointerId: 2, pointerType: 'touch', x: 260, y: 300 });
  controller.handleLostPointerCapture(2);
  assert.equal(s.pointerActive, false);
  assert.equal(s.pressActive, false);
  assert.equal(s.pointerId, null);
  assert.equal(pulses.length, 0);

  // 3. window blur clears held keys, spacebar charge, and pointer state
  controller.handleKeyDown({ code: 'KeyD' });
  controller.handleKeyDown({ code: 'Space' });
  controller.step(0.6, 100);
  assert.equal(controller.getKeyboardAxes().kx, 1);
  assert.equal(s.charging, true);
  controller.handleBlur();
  assert.equal(controller.getKeyboardAxes().kx, 0);
  assert.equal(s.spaceHeld, false);
  assert.equal(s.charging, false);
  assert.equal(s.pointerActive, false);
  assert.equal(pulses.length, 0);

  // 4. document visibilitychange (hidden) clears all active input
  controller.handlePointerDown({ pointerId: 3, pointerType: 'touch', x: 180, y: 320 });
  controller.handleKeyDown({ code: 'ArrowLeft' });
  controller.handleVisibilityChange(true);
  assert.equal(s.pointerActive, false);
  assert.equal(s.pressActive, false);
  assert.equal(controller.getKeyboardAxes().kx, 0);
  assert.equal(pulses.length, 0);
});

test('keyboard movement supports WASD and Arrow keys, overrides passive pointer, and supports Space sonar', () => {
  const { controller, pulses, setMode, getCounts } = createHarness('playing');
  const s = controller.getState();

  // Passive mouse move activates pointer; WASD disengages it
  controller.handlePointerMove({ pointerId: 1, pointerType: 'mouse', x: 500, y: 400 });
  assert.equal(s.pointerActive, true);

  const downA = controller.handleKeyDown({ code: 'KeyA' });
  assert.equal(downA.preventDefault, false);
  assert.equal(s.pointerActive, false);
  assert.equal(controller.getKeyboardAxes().kx, -1);

  const downUp = controller.handleKeyDown({ code: 'ArrowUp' });
  assert.equal(downUp.preventDefault, true);
  assert.equal(controller.getKeyboardAxes().ky, -1);

  // Opposing horizontal keys cancel to 0 cleanly
  controller.handleKeyDown({ code: 'ArrowRight' });
  assert.equal(controller.getKeyboardAxes().kx, 0);

  controller.handleKeyUp('KeyA');
  assert.equal(controller.getKeyboardAxes().kx, 1);

  controller.handleKeyUp('ArrowRight');
  controller.handleKeyUp('ArrowUp');
  assert.equal(controller.getKeyboardAxes().kx, 0);
  assert.equal(controller.getKeyboardAxes().ky, 0);

  // Spacebar tap emits normal pulse; Spacebar hold emits charged pulse
  controller.handleKeyDown({ code: 'Space' });
  controller.step(0.1, 100);
  controller.handleKeyUp('Space');
  assert.deepEqual(pulses, [0]);

  controller.handleKeyDown({ code: 'Space' });
  controller.step(0.65, 100);
  assert.equal(s.charging, true);
  controller.handleKeyUp('Space');
  assert.equal(pulses.length, 2);
  assert.ok(pulses[1] > 0.5);

  // Global shortcuts
  controller.handleKeyDown({ code: 'KeyM' });
  controller.handleKeyDown({ code: 'KeyP' });
  controller.handleKeyDown({ code: 'KeyR' });
  setMode('title');
  controller.handleKeyDown({ code: 'Enter' });
  setMode('shop');
  controller.handleKeyDown({ code: 'Escape' });

  const counts = getCounts();
  assert.equal(counts.muteToggles, 1);
  assert.equal(counts.pauseToggles, 1);
  assert.equal(counts.restarts, 1);
  assert.equal(counts.starts, 1);
  assert.equal(counts.shopCloses, 1);
});

test('prevents unintended charged pulses when energy is below threshold or non-primary mouse button is used', () => {
  const { controller, pulses } = createHarness('playing');
  const s = controller.getState();

  // Low energy prevents entering charging state
  controller.handlePointerDown({ pointerId: 1, pointerType: 'touch', x: 200, y: 300 });
  controller.step(0.8, CONFIG.MIN_PULSE_ENERGY - 1);
  assert.equal(s.charging, false);
  assert.equal(s.chargeRatio, 0);
  controller.handlePointerUp({ pointerId: 1 });
  assert.equal(pulses.length, 0);

  // Secondary mouse button (right click) is ignored
  const accepted = controller.handlePointerDown({
    pointerId: 2,
    pointerType: 'mouse',
    x: 200,
    y: 300,
    button: 2
  });
  assert.equal(accepted, false);
  assert.equal(s.pressActive, false);
});

test('P5 LATCHED ECHO: a quick tap on the sonar button charges hands-free while swiping, second tap fires', () => {
  const { controller, pulses } = createHarness('playing');
  controller.beginSonarButton();
  controller.step(0.05, 100);
  controller.endSonarButton(); // quick tap → latch
  assert.equal(pulses.length, 0, 'A quick tap must not fire a quick echo: it starts a charge');
  // The player keeps swimming with a drag while the charge fills
  controller.handlePointerDown({ pointerId: 4, pointerType: 'touch', x: 100, y: 500 });
  for (let i = 0; i < 40; i++) {
    controller.handlePointerMove({ pointerId: 4, pointerType: 'touch', x: 100 + i * 6, y: 500 });
    controller.step(1 / 60, 100);
  }
  const s = controller.getState();
  assert.equal(s.charging, true, 'Charge keeps filling while dragging');
  assert.ok(s.chargeRatio > 0.5);
  controller.handlePointerUp({ pointerId: 4 });
  assert.equal(pulses.length, 0, 'Releasing the swipe finger does not fire the latched echo');
  controller.beginSonarButton(); // second tap → fire
  controller.endSonarButton();
  assert.equal(pulses.length, 1);
  assert.ok(pulses[0] > 0.5, 'Latched echo fires charged');
  assert.equal(controller.getState().buttonLatched, false);
});

test('P5 LATCHED ECHO: fires by itself after staying fully charged', () => {
  const { controller, pulses } = createHarness('playing');
  controller.beginSonarButton();
  controller.endSonarButton();
  for (let i = 0; i < 60 * 3; i++) controller.step(1 / 60, 100);
  assert.equal(pulses.length, 1);
  assert.equal(pulses[0], 1);
});

test('P5 HOLD STILL WORKS: holding the sonar button and releasing fires a charged echo', () => {
  const { controller, pulses } = createHarness('playing');
  controller.beginSonarButton();
  for (let i = 0; i < 60; i++) controller.step(1 / 60, 100);
  controller.endSonarButton();
  assert.equal(pulses.length, 1);
  assert.ok(pulses[0] > 0.9);
});
