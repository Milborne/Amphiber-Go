import { CONFIG, PLAYER_PHYSICS } from './config';
import { clamp, lerp, normalizeAngleDelta } from './math';
import type {
  DamageResult,
  DamageStateInput,
  PlayerMovementInput,
  PlayerMovementStepResult,
  PlayerState,
  WallCollisionResult
} from './types';

export function createPlayerState(x = 0, y = 0): PlayerState {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    angle: Math.PI * 0.5,
    squashX: 1,
    squashY: 1,
    trailTimer: 0,
    hitFlash: 0
  };
}

export function stepPlayerMovement(
  player: Readonly<PlayerState>,
  input: PlayerMovementInput,
  dt: number
): PlayerMovementStepResult {
  let ax = 0;
  let ay = 0;

  if (input.kx !== 0 || input.ky !== 0) {
    const mag = Math.hypot(input.kx, input.ky);
    ax += (input.kx / mag) * PLAYER_PHYSICS.KEYBOARD_ACCEL_X;
    ay += (input.ky / mag) * PLAYER_PHYSICS.KEYBOARD_ACCEL_Y;
  } else if (input.pointerActive) {
    const targetX = input.pointerX;
    const targetY = input.pointerIsTouch
      ? Math.max(PLAYER_PHYSICS.TOUCH_MIN_Y, input.pointerY - PLAYER_PHYSICS.TOUCH_Y_OFFSET)
      : input.pointerY;
    const dx = targetX - player.x;
    const dy = targetY - player.y;
    ax += clamp(
      dx * PLAYER_PHYSICS.POINTER_SPRING_X,
      -PLAYER_PHYSICS.POINTER_MAX_ACCEL_X,
      PLAYER_PHYSICS.POINTER_MAX_ACCEL_X
    );
    ay += clamp(
      dy * PLAYER_PHYSICS.POINTER_SPRING_Y,
      -PLAYER_PHYSICS.POINTER_MAX_ACCEL_Y,
      PLAYER_PHYSICS.POINTER_MAX_ACCEL_Y
    );
  }

  const accelMult = input.accelMult !== undefined && Number.isFinite(input.accelMult) ? input.accelMult : 1;
  ax *= accelMult;
  ay *= accelMult;
  ax += input.currentForceX * PLAYER_PHYSICS.CURRENT_FORCE_MULT;
  if (input.currentForceY) ay += input.currentForceY * PLAYER_PHYSICS.CURRENT_FORCE_MULT;

  let vx = player.vx + ax * dt;
  let vy = player.vy + ay * dt;

  // Fluid water drag
  const drag = Math.exp(-PLAYER_PHYSICS.WATER_DRAG_RATE * dt);
  vx *= drag;
  vy *= drag;

  const x = clamp(
    player.x + vx * dt,
    PLAYER_PHYSICS.PLAYER_MARGIN_X,
    input.viewW - PLAYER_PHYSICS.PLAYER_MARGIN_X
  );
  const y = clamp(
    player.y + vy * dt,
    input.viewH * PLAYER_PHYSICS.PLAYER_MIN_Y_RATIO,
    input.viewH * PLAYER_PHYSICS.PLAYER_MAX_Y_RATIO
  );

  // Smooth orientation and squash-stretch recovery
  let angle = player.angle;
  const speedMag = Math.hypot(vx, vy + PLAYER_PHYSICS.ANGLE_FORWARD_BIAS);
  if (speedMag > 10) {
    const desiredAng = Math.atan2(vy + PLAYER_PHYSICS.ANGLE_FORWARD_BIAS, vx);
    const deltaAng = normalizeAngleDelta(desiredAng - angle);
    angle += deltaAng * (1 - Math.exp(-PLAYER_PHYSICS.ANGLE_LERP_RATE * dt));
  }

  const squashRate = 1 - Math.exp(-PLAYER_PHYSICS.SQUASH_LERP_RATE * dt);
  const squashX = lerp(player.squashX, 1, squashRate);
  const squashY = lerp(player.squashY, 1, squashRate);

  return { x, y, vx, vy, angle, squashX, squashY };
}

export function checkTunnelWallCollision(
  playerX: number,
  tunnelLeftX: number,
  tunnelRightX: number,
  playerRadius: number = CONFIG.PLAYER_RADIUS
): WallCollisionResult {
  if (playerX - playerRadius < tunnelLeftX) {
    return {
      hit: true,
      side: 'left',
      clampedX: tunnelLeftX + playerRadius + PLAYER_PHYSICS.WALL_BOUNCE_PAD,
      knockX: 1
    };
  }
  if (playerX + playerRadius > tunnelRightX) {
    return {
      hit: true,
      side: 'right',
      clampedX: tunnelRightX - playerRadius - PLAYER_PHYSICS.WALL_BOUNCE_PAD,
      knockX: -1
    };
  }
  return {
    hit: false,
    side: null,
    clampedX: playerX,
    knockX: 0
  };
}

export function applyDamage(state: DamageStateInput): DamageResult {
  if (state.invulnTimer > 0 || state.lives <= 0) {
    return { tookDamage: false, lives: state.lives, gameOver: state.lives <= 0 };
  }
  const nextLives = Math.max(0, state.lives - 1);
  return {
    tookDamage: true,
    lives: nextLives,
    gameOver: nextLives === 0
  };
}
