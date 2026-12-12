import type { CreatureEntity } from '../core/worldGen';

/**
 * Behaviour of the nine extended creature families. Each one answers sound differently,
 * which is what turns the sonar into a tactical decision:
 *
 * | Family   | Silent behaviour                     | When struck by sonar                          |
 * |----------|--------------------------------------|-----------------------------------------------|
 * | angler   | Lure glints like plankton (a trap)   | Body revealed, lunges at Amphi                |
 * | eel      | Strikes from its burrow when passing | Retreats into its burrow (cannot strike)      |
 * | puffer   | Small drifting obstacle              | Inflates into a huge obstacle for a while     |
 * | squid    | Wanders                              | Flees and leaves an ink cloud                 |
 * | shrimp   | Harmless on the wall                 | Fires a shockwave back at the sound source    |
 * | ray      | Glides across the corridor           | Flinches and reverses direction               |
 * | stalker  | Slowly closes in                     | Hunts the sound origin, angrier each ping     |
 * | wraith   | Solid and drifting toward Amphi      | Becomes intangible while revealed             |
 * | sentinel | Sweeps a detection cone, fires bolts | Disrupted (stunned) for 3 seconds             |
 */
export interface CreatureContext {
  readonly dt: number;
  readonly playerX: number;
  readonly playerY: number;
  readonly viewW: number;
  readonly viewH: number;
  readonly narrow: number;
  readonly random: () => number;
  spawnProjectile(x: number, y: number, vx: number, vy: number, rgb: readonly [number, number, number]): void;
  spawnInk(x: number, y: number): void;
  onTelegraph(h: CreatureEntity): void;
}

export interface PulseLike {
  readonly x: number;
  readonly y: number;
  readonly isCharged: boolean;
  readonly isCoral: boolean;
}

function beginTelegraph(h: CreatureEntity, seconds: number, ctx: CreatureContext): void {
  h.state = 'telegraph';
  h.telegraph = seconds;
  h.timer = seconds;
  ctx.onTelegraph(h);
}

function approach(h: CreatureEntity, tx: number, ty: number, speed: number, rate: number, dt: number): number {
  const dx = tx - h.x;
  const dy = ty - h.y;
  const d = Math.hypot(dx, dy) || 1;
  const k = 1 - Math.exp(-rate * dt);
  h.vx += ((dx / d) * speed - h.vx) * k;
  h.vy += ((dy / d) * speed - h.vy) * k;
  return d;
}

/** Advances one creature by `ctx.dt`. World scrolling is applied by the engine beforehand. */
export function stepCreature(h: CreatureEntity, ctx: CreatureContext): void {
  const dt = ctx.dt;
  h.phase += dt * 2.4;
  if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - dt);
  if (h.telegraph > 0) h.telegraph = Math.max(0, h.telegraph - dt);
  const pdx = ctx.playerX - h.x;
  const pdy = ctx.playerY - h.y;
  const pdist = Math.hypot(pdx, pdy);

  switch (h.type) {
    case 'angler': {
      if (h.state === 'idle') {
        h.vx = Math.sin(h.phase * 0.5) * 10;
        h.vy = Math.cos(h.phase * 0.4) * 8;
        if (pdist < 118 && h.cooldown <= 0) beginTelegraph(h, 0.5, ctx);
      } else if (h.state === 'telegraph') {
        h.vx *= 0.9;
        h.vy *= 0.9;
        h.timer -= dt;
        h.targetX = ctx.playerX;
        h.targetY = ctx.playerY;
        if (h.timer <= 0) {
          h.state = 'attack';
          h.timer = 0.6;
          const d = Math.hypot(h.targetX - h.x, h.targetY - h.y) || 1;
          h.vx = ((h.targetX - h.x) / d) * 340;
          h.vy = ((h.targetY - h.y) / d) * 340;
          h.angle = Math.atan2(h.vy, h.vx);
        }
      } else if (h.state === 'attack') {
        h.timer -= dt;
        if (h.timer <= 0) {
          h.state = 'recover';
          h.timer = 1.6;
        }
      } else {
        h.vx *= Math.exp(-3 * dt);
        h.vy *= Math.exp(-3 * dt);
        h.timer -= dt;
        if (h.timer <= 0) {
          h.state = 'idle';
          h.cooldown = 1.2;
        }
      }
      break;
    }
    case 'eel': {
      // Burrowed in the wall; strikes across the corridor when Amphi passes silently nearby
      const strikeDir = -h.side;
      if (h.state === 'idle') {
        h.extend = Math.max(0, h.extend - dt * 120);
        if (Math.abs(pdy) < 70 && pdist < h.reach + 40 && h.cooldown <= 0) beginTelegraph(h, 0.38, ctx);
      } else if (h.state === 'telegraph') {
        h.extend = 10 + Math.sin(h.phase * 18) * 4;
        h.timer -= dt;
        if (h.timer <= 0) {
          h.state = 'attack';
          h.timer = 0.7;
        }
      } else if (h.state === 'attack') {
        h.extend = Math.min(h.reach, h.extend + dt * h.reach * 6);
        h.timer -= dt;
        if (h.timer <= 0) {
          h.state = 'recover';
          h.timer = 0.6;
        }
      } else {
        h.extend = Math.max(0, h.extend - dt * h.reach * 2.4);
        h.timer -= dt;
        if (h.timer <= 0) {
          h.state = 'idle';
          h.cooldown = 1.4;
        }
      }
      h.angle = strikeDir > 0 ? 0 : Math.PI;
      h.vx = 0;
      h.vy = 0;
      break;
    }
    case 'puffer': {
      if (h.state === 'attack') {
        h.extend = Math.min(1, h.extend + dt * 5);
        h.timer -= dt;
        if (h.timer <= 0) h.state = 'recover';
      } else {
        h.extend = Math.max(0, h.extend - dt * 0.9);
        if (h.extend <= 0) h.state = 'idle';
      }
      h.radius = h.baseRadius + h.extend * 22;
      h.vx = Math.sin(h.phase * 0.6) * 16;
      h.vy = Math.cos(h.phase * 0.45) * 10;
      break;
    }
    case 'squid': {
      if (h.state === 'flee') {
        h.timer -= dt;
        h.vx *= Math.exp(-1.6 * dt);
        h.vy *= Math.exp(-1.6 * dt);
        if (h.timer <= 0) h.state = 'idle';
      } else {
        const wobble = Math.sin(h.phase * 0.8);
        h.vx += (wobble * 34 - h.vx) * (1 - Math.exp(-2 * dt));
        h.vy += (Math.cos(h.phase * 0.5) * 20 - h.vy) * (1 - Math.exp(-2 * dt));
      }
      break;
    }
    case 'shrimp': {
      if (h.state === 'telegraph') {
        h.timer -= dt;
        if (h.timer <= 0) {
          const d = Math.hypot(h.targetX - h.x, h.targetY - h.y) || 1;
          const sp = 360 + ctx.narrow * 80;
          ctx.spawnProjectile(h.x, h.y, ((h.targetX - h.x) / d) * sp, ((h.targetY - h.y) / d) * sp, [255, 220, 120]);
          h.state = 'recover';
          h.timer = 0.4;
          h.cooldown = 2.2;
          h.angle = Math.atan2(h.targetY - h.y, h.targetX - h.x);
        }
      } else if (h.state === 'recover') {
        h.timer -= dt;
        if (h.timer <= 0) h.state = 'idle';
      }
      h.vx = 0;
      h.vy = 0;
      break;
    }
    case 'ray': {
      const dir = h.aggression >= 0 ? 1 : -1;
      const targetX = h.homeX + Math.sin(h.phase * 0.55 * dir) * h.extend;
      h.vx = (targetX - h.x) * 3;
      h.vy = Math.sin(h.phase * 0.9) * 12;
      h.angle = h.vx >= 0 ? 0 : Math.PI;
      break;
    }
    case 'stalker': {
      if (h.state === 'telegraph') {
        h.timer -= dt;
        h.vx *= 0.92;
        h.vy *= 0.92;
        if (h.timer <= 0) {
          h.state = 'attack';
          h.timer = 2.2;
        }
      } else if (h.state === 'attack') {
        const d = approach(h, h.targetX, h.targetY, 95 + h.aggression * 45, 3.2, dt);
        h.timer -= dt;
        if (d < 18 || h.timer <= 0) h.state = 'idle';
      } else {
        approach(h, ctx.playerX, ctx.playerY, 22 + h.aggression * 6, 1.2, dt);
      }
      h.angle = Math.atan2(h.vy, h.vx);
      break;
    }
    case 'wraith': {
      const solid = h.reveal < 0.25;
      approach(h, ctx.playerX, ctx.playerY, solid ? 46 : 12, 1.4, dt);
      break;
    }
    case 'sentinel': {
      // Sweeping detection cone pointing upstream (toward Amphi)
      h.vx = Math.sin(h.phase * 0.3) * 14;
      h.vy = 0;
      if (h.state === 'telegraph') {
        h.timer -= dt;
        h.extend = Math.atan2(pdy, pdx);
        if (h.timer <= 0) {
          const d = pdist || 1;
          ctx.spawnProjectile(h.x, h.y, (pdx / d) * 300, (pdy / d) * 300, [255, 72, 72]);
          h.state = 'recover';
          h.timer = 0.3;
          h.cooldown = 2.4;
        }
      } else {
        if (h.state === 'recover') {
          h.timer -= dt;
          if (h.timer <= 0) h.state = 'idle';
        }
        h.extend = -Math.PI / 2 + Math.sin(h.phase * 0.7) * 0.95;
        if (h.state === 'idle' && h.cooldown <= 0 && isInSentinelCone(h, ctx.playerX, ctx.playerY)) {
          beginTelegraph(h, 0.6, ctx);
        }
      }
      break;
    }
  }

  h.x += h.vx * dt;
  h.y += h.vy * dt;
}

export const SENTINEL_RANGE = 250;
export const SENTINEL_HALF_ANGLE = 0.34;

export function isInSentinelCone(h: CreatureEntity, px: number, py: number): boolean {
  const dx = px - h.x;
  const dy = py - h.y;
  const d = Math.hypot(dx, dy);
  if (d > SENTINEL_RANGE || d < 1) return false;
  let diff = Math.atan2(dy, dx) - h.extend;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= SENTINEL_HALF_ANGLE;
}

/** Reaction of a creature when a sonar wavefront crosses it. Returns true if it changed state. */
export function reactCreatureToPulse(h: CreatureEntity, wave: PulseLike, ctx: CreatureContext): boolean {
  switch (h.type) {
    case 'angler':
      if (h.state === 'idle') {
        beginTelegraph(h, 0.5, ctx);
        return true;
      }
      return false;
    case 'eel':
      h.state = 'recover';
      h.timer = 0.3;
      h.telegraph = 0;
      h.cooldown = wave.isCharged ? 3.4 : 2.2;
      return true;
    case 'puffer':
      h.state = 'attack';
      h.timer = wave.isCharged ? 4.2 : 3.2;
      ctx.onTelegraph(h);
      return true;
    case 'squid': {
      if (h.state === 'flee') return false;
      const dx = h.x - wave.x;
      const dy = h.y - wave.y;
      const d = Math.hypot(dx, dy) || 1;
      h.state = 'flee';
      h.timer = 1.1;
      h.vx = (dx / d) * 280;
      h.vy = (dy / d) * 280;
      ctx.spawnInk(h.x, h.y);
      return true;
    }
    case 'shrimp':
      if (h.cooldown > 0 || h.state !== 'idle' || wave.isCoral) return false;
      h.targetX = wave.x;
      h.targetY = wave.y;
      beginTelegraph(h, 0.42, ctx);
      return true;
    case 'ray':
      h.aggression = h.aggression >= 0 ? -1 : 1;
      return true;
    case 'stalker':
      h.aggression = Math.min(4, h.aggression + (wave.isCharged ? 1.5 : 1));
      h.targetX = wave.x;
      h.targetY = wave.y;
      beginTelegraph(h, 0.4, ctx);
      return true;
    case 'wraith': {
      const dx = h.x - wave.x;
      const dy = h.y - wave.y;
      const d = Math.hypot(dx, dy) || 1;
      h.vx = (dx / d) * 120;
      h.vy = (dy / d) * 120;
      return true;
    }
    case 'sentinel':
      h.stun = wave.isCharged ? 4 : 3;
      h.state = 'idle';
      h.telegraph = 0;
      return true;
  }
  return false;
}

/** True when touching the creature hurts Amphi right now. */
export function isCreatureHarmful(h: CreatureEntity): boolean {
  if (h.stun !== undefined && h.stun > 0) return false;
  if (h.type === 'wraith') return h.reveal < 0.25;
  if (h.type === 'shrimp') return false; // only its shockwaves hurt
  if (h.type === 'eel') return h.extend > 6;
  return true;
}

/** Circle/capsule collision between Amphi and a creature body. */
export function creatureCollides(h: CreatureEntity, px: number, py: number, pr: number): boolean {
  if (h.type === 'eel') {
    const dir = -h.side;
    const x0 = h.homeX;
    const x1 = h.homeX + dir * h.extend;
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const cx = Math.max(minX, Math.min(maxX, px));
    return Math.hypot(px - cx, py - h.y) < pr + h.radius - 2;
  }
  if (h.type === 'ray') {
    // Wide flat body: ellipse approximation
    const ex = (px - h.x) / (h.radius * 1.6 + pr);
    const ey = (py - h.y) / (h.radius * 0.6 + pr);
    return ex * ex + ey * ey < 1;
  }
  return Math.hypot(px - h.x, py - h.y) < pr + h.radius - 3;
}

/** True while a creature is visibly preparing an attack (drives the 40–60 % visibility tier). */
export function isCreatureTelegraphing(h: CreatureEntity): boolean {
  return h.telegraph > 0 || (h.type === 'puffer' && h.state === 'attack' && h.extend < 0.9);
}
