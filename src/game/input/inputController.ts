import { CONFIG } from '../core/config';
import { computeChargeRatio } from '../core/sonar';

export type GameMode = 'title' | 'playing' | 'paused' | 'gameover' | 'shop';

export type PointerKind = 'mouse' | 'touch' | 'pen' | string;

/** A latched sonar charge fires by itself after staying full for this long. */
export const LATCH_AUTO_RELEASE_SEC = 1.0;

export interface PointerInputEvent {
  readonly pointerId: number;
  readonly pointerType: PointerKind;
  readonly x: number;
  readonly y: number;
  readonly button?: number;
}

export interface PointerReleaseEvent {
  readonly pointerId?: number | null;
}

export interface KeyboardInputEvent {
  readonly code: string;
  readonly repeat?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
}

export interface KeyDownResult {
  readonly preventDefault: boolean;
}

export interface KeyboardAxes {
  kx: number;
  ky: number;
}

export interface InputState {
  readonly keys: ReadonlySet<string>;
  pointerActive: boolean;
  pointerId: number | null;
  pointerX: number;
  pointerY: number;
  pointerIsTouch: boolean;
  pressActive: boolean;
  pressStartX: number;
  pressStartY: number;
  pressMoved: boolean;
  pressDuration: number;
  chargeCancelled: boolean;
  spaceHeld: boolean;
  spaceDuration: number;
  charging: boolean;
  chargeRatio: number;
  /** Relative steering: true once the primary press travelled beyond the dead zone. */
  steerEngaged: boolean;
  /** Accumulated raw travel (px) of the primary press before engagement. */
  steerTravel: number;
  steerLastX: number;
  steerLastY: number;
  /** Pending relative displacement (screen px, sensitivity applied) not yet consumed by the engine. */
  steerDx: number;
  steerDy: number;
  /** On-screen sonar button currently held (behaves like holding Space). */
  buttonHeld: boolean;
  /** Sonar button tapped once: the echo keeps charging hands-free until a second tap or auto-release. */
  buttonLatched: boolean;
}

export interface SteerDelta {
  dx: number;
  dy: number;
}

export interface InputControllerCallbacks {
  getMode(): GameMode;
  onPulse(chargeRatio: number): void;
  onChargeChange?(charging: boolean, chargeRatio: number): void;
  onUserGesture?(): void;
  onToggleMute?(): void;
  onTogglePause?(): void;
  onRestart?(): void;
  onStartDive?(): void;
  onCloseShop?(): void;
  onAbility?(): void;
}

export interface InputControllerOptions {
  /** Movement distance (px) from press origin that converts a hold into a drag and cancels charging. */
  dragThresholdPx?: number;
  /** Maximum hold duration (sec) for a stationary touch quick-tap sonar pulse. */
  touchTapMaxDurationSec?: number;
  /** Maximum hold duration (sec) for a stationary mouse quick-click sonar pulse. */
  mouseTapMaxDurationSec?: number;
  /** Relative steering multiplier (finger px → Amphi px). */
  sensitivity?: number;
  /** Dead zone (px) before relative steering engages. */
  deadzonePx?: number;
}

export const INPUT_DEFAULTS = Object.freeze({
  DRAG_THRESHOLD_PX: 18,
  TOUCH_TAP_MAX_DURATION_SEC: 0.34,
  MOUSE_TAP_MAX_DURATION_SEC: CONFIG.CHARGE_THRESHOLD_SEC + 0.15,
  SENSITIVITY: 1.4,
  DEADZONE_PX: 6
});

const MOVEMENT_KEY_CODES = new Set<string>([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD'
]);

const PREVENT_DEFAULT_KEY_CODES = new Set<string>([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space'
]);

/**
 * Standalone, zero-allocation-per-frame input state machine for AMPHIBER-GO.
 * Separates pointer/touch/keyboard input processing from rendering and physics simulation.
 */
export class InputController {
  private readonly callbacks: InputControllerCallbacks;
  private readonly dragThresholdPx: number;
  private readonly touchTapMaxDurationSec: number;
  private readonly mouseTapMaxDurationSec: number;
  private readonly keysSet = new Set<string>();
  /** Swallows the pointerup that follows the second (firing) tap on a latched sonar button. */
  private ignoreNextButtonUp = false;
  private readonly axes: KeyboardAxes = { kx: 0, ky: 0 };
  private readonly state: InputState;
  private readonly steerOut: SteerDelta = { dx: 0, dy: 0 };
  private sensitivity: number;
  private deadzonePx: number;

  constructor(callbacks: InputControllerCallbacks, options: InputControllerOptions = {}) {
    this.callbacks = callbacks;
    this.dragThresholdPx = options.dragThresholdPx ?? INPUT_DEFAULTS.DRAG_THRESHOLD_PX;
    this.touchTapMaxDurationSec =
      options.touchTapMaxDurationSec ?? INPUT_DEFAULTS.TOUCH_TAP_MAX_DURATION_SEC;
    this.mouseTapMaxDurationSec =
      options.mouseTapMaxDurationSec ?? INPUT_DEFAULTS.MOUSE_TAP_MAX_DURATION_SEC;
    this.sensitivity = options.sensitivity ?? INPUT_DEFAULTS.SENSITIVITY;
    this.deadzonePx = options.deadzonePx ?? INPUT_DEFAULTS.DEADZONE_PX;

    this.state = {
      keys: this.keysSet,
      pointerActive: false,
      pointerId: null,
      pointerX: 0,
      pointerY: 0,
      pointerIsTouch: false,
      pressActive: false,
      pressStartX: 0,
      pressStartY: 0,
      pressMoved: false,
      pressDuration: 0,
      chargeCancelled: false,
      spaceHeld: false,
      spaceDuration: 0,
      charging: false,
      chargeRatio: 0,
      steerEngaged: false,
      steerTravel: 0,
      steerLastX: 0,
      steerLastY: 0,
      steerDx: 0,
      steerDy: 0,
      buttonHeld: false,
      buttonLatched: false
    };
  }

  /** Updates relative steering tuning (from player settings). */
  setSteerSettings(sensitivity: number, deadzonePx: number): void {
    if (Number.isFinite(sensitivity) && sensitivity > 0) this.sensitivity = sensitivity;
    if (Number.isFinite(deadzonePx) && deadzonePx >= 0) this.deadzonePx = deadzonePx;
  }

  getSteerSettings(): { sensitivity: number; deadzonePx: number } {
    return { sensitivity: this.sensitivity, deadzonePx: this.deadzonePx };
  }

  /**
   * Returns and clears the relative steering displacement accumulated since the last call.
   * Reuses a pre-allocated object (zero per-frame allocations).
   */
  consumeSteerDelta(): Readonly<SteerDelta> {
    this.steerOut.dx = this.state.steerDx;
    this.steerOut.dy = this.state.steerDy;
    this.state.steerDx = 0;
    this.state.steerDy = 0;
    return this.steerOut;
  }

  /** True while a primary press is down (finger or held mouse button) and can steer Amphi. */
  isSteering(): boolean {
    return this.state.pressActive;
  }

  /**
   * On-screen sonar button pressed.
   * - Quick tap: latches a hands-free charge (keep swimming); a second tap fires it, and it
   *   fires on its own once it has been fully charged for {@link LATCH_AUTO_RELEASE_SEC}.
   * - Press and hold: classic hold-to-charge, released on lift.
   */
  beginSonarButton(): void {
    if (this.callbacks.getMode() !== 'playing') return;
    this.callbacks.onUserGesture?.();
    if (this.state.buttonLatched) {
      // Second tap: fire the latched charge now
      this.state.buttonLatched = false;
      this.ignoreNextButtonUp = true;
      this.handleKeyUp('Space');
      return;
    }
    if (this.state.spaceHeld) return;
    this.state.spaceHeld = true;
    this.state.buttonHeld = true;
    this.state.spaceDuration = 0;
    this.state.charging = false;
    this.state.chargeRatio = 0;
    if (this.state.pressActive) this.state.chargeCancelled = true;
  }

  /** On-screen sonar button released: latches after a quick tap, fires after a hold. */
  endSonarButton(): void {
    if (this.ignoreNextButtonUp) {
      this.ignoreNextButtonUp = false;
      return;
    }
    if (!this.state.buttonHeld) return;
    this.state.buttonHeld = false;
    if (this.state.spaceDuration < CONFIG.CHARGE_THRESHOLD_SEC && this.callbacks.getMode() === 'playing') {
      this.state.buttonLatched = true; // keep spaceHeld: charging continues while the player swims
      return;
    }
    this.handleKeyUp('Space');
  }

  /** Triggers the special ability (on-screen button or Shift). */
  triggerAbility(): void {
    if (this.callbacks.getMode() !== 'playing') return;
    this.callbacks.onUserGesture?.();
    this.callbacks.onAbility?.();
  }

  /** Returns the live input state without allocating a new object. */
  getState(): Readonly<InputState> {
    return this.state;
  }

  /** Returns the pre-allocated keyboard movement axes without allocating a new object. */
  getKeyboardAxes(): Readonly<KeyboardAxes> {
    return this.axes;
  }

  private recomputeAxes(): void {
    const right = this.keysSet.has('ArrowRight') || this.keysSet.has('KeyD') ? 1 : 0;
    const left = this.keysSet.has('ArrowLeft') || this.keysSet.has('KeyA') ? 1 : 0;
    const down = this.keysSet.has('ArrowDown') || this.keysSet.has('KeyS') ? 1 : 0;
    const up = this.keysSet.has('ArrowUp') || this.keysSet.has('KeyW') ? 1 : 0;
    this.axes.kx = right - left;
    this.axes.ky = down - up;
  }

  private clearPointerAndPressState(): void {
    this.state.pointerActive = false;
    this.state.pointerId = null;
    this.state.pointerIsTouch = false;
    this.state.pressActive = false;
    this.state.pressMoved = false;
    this.state.pressDuration = 0;
    this.state.chargeCancelled = false;
    this.state.steerEngaged = false;
    this.state.steerTravel = 0;
    this.state.steerDx = 0;
    this.state.steerDy = 0;

    if (!this.state.spaceHeld) {
      this.state.charging = false;
      this.state.chargeRatio = 0;
      this.callbacks.onChargeChange?.(false, 0);
    }
  }

  /** Clears all held keys, pointer tracking, press gestures, and active charge state. */
  reset(): void {
    this.keysSet.clear();
    this.axes.kx = 0;
    this.axes.ky = 0;
    this.state.pointerActive = false;
    this.state.pointerId = null;
    this.state.pointerIsTouch = false;
    this.state.pressActive = false;
    this.state.pressMoved = false;
    this.state.pressDuration = 0;
    this.state.chargeCancelled = false;
    this.state.spaceHeld = false;
    this.state.spaceDuration = 0;
    this.state.charging = false;
    this.state.chargeRatio = 0;
    this.state.steerEngaged = false;
    this.state.steerTravel = 0;
    this.state.steerDx = 0;
    this.state.steerDy = 0;
    this.state.buttonHeld = false;
    this.state.buttonLatched = false;
    this.ignoreNextButtonUp = false;
    this.callbacks.onChargeChange?.(false, 0);
  }

  /** Advances hold timers and updates charge progress once per simulation step. */
  step(dt: number, currentEnergy: number): void {
    if (this.callbacks.getMode() !== 'playing') return;

    let holdingForCharge = false;
    let holdElapsed = 0;

    if (this.state.spaceHeld) {
      this.state.spaceDuration += dt;
      holdingForCharge = true;
      holdElapsed = this.state.spaceDuration;
      if (this.state.buttonLatched && holdElapsed >= CONFIG.CHARGE_FULL_SEC + LATCH_AUTO_RELEASE_SEC) {
        this.state.buttonLatched = false;
        this.handleKeyUp('Space');
        return;
      }
    } else if (this.state.pressActive) {
      this.state.pressDuration += dt;
      // Only a stationary hold (not dragged beyond threshold) may charge sonar.
      if (!this.state.pressMoved && !this.state.chargeCancelled) {
        holdingForCharge = true;
        holdElapsed = this.state.pressDuration;
      }
    }

    if (
      holdingForCharge &&
      holdElapsed >= CONFIG.CHARGE_THRESHOLD_SEC &&
      currentEnergy >= CONFIG.MIN_PULSE_ENERGY
    ) {
      this.state.charging = true;
      this.state.chargeRatio = computeChargeRatio(holdElapsed);
      this.callbacks.onChargeChange?.(true, this.state.chargeRatio);
    } else {
      if (this.state.charging || this.state.chargeRatio !== 0) {
        this.state.charging = false;
        this.state.chargeRatio = 0;
      }
      this.callbacks.onChargeChange?.(false, 0);
    }
  }

  /** Handles pointerdown on the game canvas. Returns true if primary press was accepted. */
  handlePointerDown(event: PointerInputEvent): boolean {
    if (this.callbacks.getMode() !== 'playing') return false;
    if (event.pointerType === 'mouse' && event.button !== undefined && event.button !== 0) {
      return false;
    }

    this.callbacks.onUserGesture?.();

    // Multi-touch support: second finger tap emits instant sonar pulse while primary finger drags.
    if (
      this.state.pressActive &&
      event.pointerType === 'touch' &&
      event.pointerId !== this.state.pointerId
    ) {
      this.callbacks.onPulse(0);
      return false;
    }

    this.state.pointerActive = true;
    this.state.pointerId = event.pointerId;
    this.state.pointerIsTouch = event.pointerType === 'touch';
    this.state.pointerX = event.x;
    this.state.pointerY = event.y;
    this.state.pressActive = true;
    this.state.pressStartX = event.x;
    this.state.pressStartY = event.y;
    this.state.pressMoved = false;
    this.state.pressDuration = 0;
    this.state.chargeCancelled = false;
    this.state.steerEngaged = false;
    this.state.steerTravel = 0;
    this.state.steerLastX = event.x;
    this.state.steerLastY = event.y;
    this.state.steerDx = 0;
    this.state.steerDy = 0;

    if (!this.state.spaceHeld) {
      this.state.charging = false;
      this.state.chargeRatio = 0;
      this.callbacks.onChargeChange?.(false, 0);
    }

    return true;
  }

  /** Handles pointermove events for mouse steering and active touch/mouse drags. */
  handlePointerMove(event: PointerInputEvent): void {
    if (this.callbacks.getMode() !== 'playing') return;

    const isMouse = event.pointerType === 'mouse';
    const isTrackedPress = this.state.pressActive && event.pointerId === this.state.pointerId;
    if (!isMouse && !isTrackedPress) return;

    this.state.pointerActive = true;
    this.state.pointerIsTouch = event.pointerType === 'touch';
    this.state.pointerX = event.x;
    this.state.pointerY = event.y;

    if (isTrackedPress) {
      // Relative steering: accumulate finger displacement (never the absolute finger position)
      const mdx = event.x - this.state.steerLastX;
      const mdy = event.y - this.state.steerLastY;
      this.state.steerLastX = event.x;
      this.state.steerLastY = event.y;
      if (this.state.steerEngaged) {
        this.state.steerDx += mdx * this.sensitivity;
        this.state.steerDy += mdy * this.sensitivity;
      } else {
        const tx = event.x - this.state.pressStartX;
        const ty = event.y - this.state.pressStartY;
        const travel = Math.hypot(tx, ty);
        this.state.steerTravel = travel;
        if (travel > this.deadzonePx) {
          // Engage: apply only the displacement beyond the dead zone so motion starts smoothly
          this.state.steerEngaged = true;
          const k = travel > 0 ? (travel - this.deadzonePx) / travel : 0;
          this.state.steerDx += tx * k * this.sensitivity;
          this.state.steerDy += ty * k * this.sensitivity;
        }
      }

      const dx = event.x - this.state.pressStartX;
      const dy = event.y - this.state.pressStartY;
      if (dx * dx + dy * dy > this.dragThresholdPx * this.dragThresholdPx) {
        this.state.pressMoved = true;
        if (!this.state.chargeCancelled) {
          this.state.chargeCancelled = true;
          if (!this.state.spaceHeld && (this.state.charging || this.state.chargeRatio > 0)) {
            this.state.charging = false;
            this.state.chargeRatio = 0;
            this.callbacks.onChargeChange?.(false, 0);
          }
        }
      }
    }
  }

  /** Handles intentional pointer release (pointerup). Clears pointer tracking and emits pulse if valid. */
  handlePointerUp(event: PointerReleaseEvent = {}): void {
    const eventPointerId = event.pointerId;

    if (!this.state.pressActive) {
      if (
        this.state.pointerActive &&
        (eventPointerId === undefined ||
          eventPointerId === null ||
          this.state.pointerId === null ||
          eventPointerId === this.state.pointerId)
      ) {
        this.state.pointerActive = false;
        this.state.pointerId = null;
        this.state.pointerIsTouch = false;
      }
      return;
    }

    if (
      eventPointerId !== undefined &&
      eventPointerId !== null &&
      this.state.pointerId !== null &&
      eventPointerId !== this.state.pointerId
    ) {
      // Secondary finger release should not disturb the primary drag gesture.
      return;
    }

    const mode = this.callbacks.getMode();
    const shouldEmit = mode === 'playing' && !this.state.spaceHeld;
    const wasCharging = this.state.charging && !this.state.chargeCancelled;
    const chargeRatio = this.state.chargeRatio;
    const wasDragged = this.state.pressMoved || this.state.chargeCancelled;
    const pressDuration = this.state.pressDuration;
    const isTouch = this.state.pointerIsTouch;

    // Clear pointer and press state before firing callbacks so no stale chase remains.
    this.clearPointerAndPressState();

    if (!shouldEmit) return;

    if (wasCharging) {
      this.callbacks.onPulse(chargeRatio);
    } else if (!wasDragged) {
      const maxTapSec = isTouch ? this.touchTapMaxDurationSec : this.mouseTapMaxDurationSec;
      if (pressDuration < maxTapSec) {
        this.callbacks.onPulse(0);
      }
    }
  }

  /** Handles interrupted pointer streams (pointercancel) without emitting a sonar pulse. */
  handlePointerCancel(pointerId?: number | null): void {
    if (
      pointerId !== undefined &&
      pointerId !== null &&
      this.state.pointerId !== null &&
      pointerId !== this.state.pointerId
    ) {
      return;
    }
    if (this.state.pressActive || this.state.pointerActive) {
      this.clearPointerAndPressState();
    }
  }

  /** Handles lostpointercapture without emitting a sonar pulse or leaving stuck state. */
  handleLostPointerCapture(pointerId?: number | null): void {
    this.handlePointerCancel(pointerId);
  }

  /** Handles keydown events for movement, sonar charging, and global shortcuts. */
  handleKeyDown(event: KeyboardInputEvent): KeyDownResult {
    const code = event.code;
    const repeat = !!event.repeat;
    let preventDefault = PREVENT_DEFAULT_KEY_CODES.has(code);

    if (code === 'KeyM' && !repeat) {
      this.callbacks.onUserGesture?.();
      this.callbacks.onToggleMute?.();
      return { preventDefault };
    }

    const mode = this.callbacks.getMode();

    if ((code === 'ShiftLeft' || code === 'ShiftRight') && !repeat) {
      if (mode === 'playing') this.triggerAbility();
      return { preventDefault };
    }

    if (code === 'Escape' && !repeat && mode === 'shop') {
      this.callbacks.onCloseShop?.();
      return { preventDefault };
    }

    if ((code === 'Escape' || code === 'KeyP') && !repeat) {
      if (mode === 'playing' || mode === 'paused') {
        this.callbacks.onTogglePause?.();
      }
      return { preventDefault };
    }

    if (
      code === 'KeyR' &&
      !repeat &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      if (mode === 'playing' || mode === 'paused') {
        preventDefault = true;
        this.callbacks.onRestart?.();
        return { preventDefault };
      }
    }

    if ((code === 'Space' || code === 'Enter') && !repeat) {
      if (mode === 'title' || mode === 'gameover') {
        this.callbacks.onStartDive?.();
        return { preventDefault };
      }
    }

    if (mode !== 'playing') {
      return { preventDefault };
    }

    if (code === 'Space' && !repeat && !this.state.spaceHeld) {
      this.callbacks.onUserGesture?.();
      this.state.spaceHeld = true;
      this.state.spaceDuration = 0;
      this.state.charging = false;
      this.state.chargeRatio = 0;
      if (this.state.pressActive) {
        this.state.chargeCancelled = true;
      }
      return { preventDefault };
    }

    this.keysSet.add(code);
    this.recomputeAxes();

    // Typing a movement key disengages passive mouse cursor override until mouse moves again.
    if (MOVEMENT_KEY_CODES.has(code)) {
      this.state.pointerActive = false;
    }

    return { preventDefault };
  }

  /** Handles keyup events for movement release and spacebar sonar emission. */
  handleKeyUp(code: string): void {
    if (this.keysSet.delete(code)) {
      this.recomputeAxes();
    }

    if (code === 'Space' && this.state.spaceHeld) {
      this.state.buttonLatched = false;
      const wasCharging = this.state.charging;
      const ratio = this.state.chargeRatio;
      this.state.spaceHeld = false;
      this.state.spaceDuration = 0;
      this.state.charging = false;
      this.state.chargeRatio = 0;
      this.callbacks.onChargeChange?.(false, 0);
      if (this.callbacks.getMode() === 'playing') {
        this.callbacks.onPulse(wasCharging ? ratio : 0);
      }
    }
  }

  /** Clears all input state when the window loses focus. */
  handleBlur(): void {
    this.reset();
  }

  /** Clears all input state when the document becomes hidden. */
  handleVisibilityChange(hidden: boolean): void {
    if (hidden) {
      this.reset();
    }
  }
}

/**
 * Attaches browser pointer, keyboard, blur, and visibility listeners to an InputController.
 * Returns a detach function to cleanly remove all listeners.
 */
export function attachInputListeners(
  controller: InputController,
  canvas: HTMLCanvasElement,
  win: Window = window,
  doc: Document = document
): () => void {
  const onPointerDown = (e: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    const accepted = controller.handlePointerDown({
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      button: e.button
    });
    if (accepted && typeof canvas.setPointerCapture === 'function') {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic or detached pointers may reject capture safely.
      }
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    controller.handlePointerMove({
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    });
  };

  const onPointerUp = (e: PointerEvent): void => {
    controller.handlePointerUp({ pointerId: e.pointerId });
  };

  const onPointerCancel = (e: PointerEvent): void => {
    controller.handlePointerCancel(e.pointerId);
  };

  const onLostPointerCapture = (e: PointerEvent): void => {
    controller.handleLostPointerCapture(e.pointerId);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (['SELECT','BUTTON'].includes((e.target as HTMLElement)?.tagName) &&
        ['Space','Enter','ArrowDown','ArrowUp'].includes(e.code)) return;
    const result = controller.handleKeyDown({
      code: e.code,
      repeat: e.repeat,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey
    });
    if (result.preventDefault) {
      e.preventDefault();
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    controller.handleKeyUp(e.code);
  };

  const onBlur = (): void => {
    controller.handleBlur();
  };

  const onVisibilityChange = (): void => {
    controller.handleVisibilityChange(doc.hidden);
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('lostpointercapture', onLostPointerCapture);
  win.addEventListener('pointermove', onPointerMove);
  win.addEventListener('pointerup', onPointerUp);
  win.addEventListener('pointercancel', onPointerCancel);
  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('blur', onBlur);
  doc.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
    win.removeEventListener('pointermove', onPointerMove);
    win.removeEventListener('pointerup', onPointerUp);
    win.removeEventListener('pointercancel', onPointerCancel);
    win.removeEventListener('keydown', onKeyDown);
    win.removeEventListener('keyup', onKeyUp);
    win.removeEventListener('blur', onBlur);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
