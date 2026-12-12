/**
 * Minibosses and the final Leviathan (Phase 8).
 *
 * Core rule — sound is the weapon: a boss is armoured until it EXPOSES its glowing core
 * after an attack. A charged sonar wave (or the Prism Echo ability, or a phantom dash
 * through the core) that hits the exposed core deals damage. Tap pulses only reveal.
 *
 * Six minibosses guard the end of each main biome; the Leviathan waits at 3000 m with
 * three phases. Bosses push from the bottom of the canonical frame (where the current
 * comes from) and attack with projectile patterns handled by the engine.
 */
export type BossId =
  | 'coral_warden'
  | 'kelp_strangler'
  | 'magma_maw'
  | 'abyss_watcher'
  | 'prism_hydra'
  | 'iron_kraken'
  | 'leviathan';

export type BossPattern = 'fan' | 'aimed' | 'ring' | 'spiral' | 'charge' | 'sweep';

export interface BossDefinition {
  readonly id: BossId;
  readonly biome: number;
  readonly hp: number;
  readonly radius: number;
  readonly rgb: readonly [number, number, number];
  readonly patterns: readonly BossPattern[];
  /** Seconds between attacks. */
  readonly cadence: number;
  readonly projectileSpeed: number;
  /** Retreat timeout for minibosses (s); Leviathan never retreats. */
  readonly timeout: number | null;
  readonly score: number;
}

const B = (d: BossDefinition) => d;

export const BOSSES: Readonly<Record<BossId, BossDefinition>> = Object.freeze({
  coral_warden: B({ id: 'coral_warden', biome: 0, hp: 5, radius: 46, rgb: [255, 130, 120], patterns: ['fan', 'aimed'], cadence: 2.6, projectileSpeed: 170, timeout: 55, score: 800 }),
  kelp_strangler: B({ id: 'kelp_strangler', biome: 1, hp: 6, radius: 50, rgb: [110, 230, 140], patterns: ['sweep', 'aimed'], cadence: 2.4, projectileSpeed: 185, timeout: 55, score: 1000 }),
  magma_maw: B({ id: 'magma_maw', biome: 2, hp: 6, radius: 54, rgb: [255, 110, 60], patterns: ['charge', 'ring'], cadence: 2.3, projectileSpeed: 200, timeout: 55, score: 1200 }),
  abyss_watcher: B({ id: 'abyss_watcher', biome: 3, hp: 7, radius: 52, rgb: [150, 110, 255], patterns: ['aimed', 'ring', 'fan'], cadence: 2.2, projectileSpeed: 205, timeout: 60, score: 1400 }),
  prism_hydra: B({ id: 'prism_hydra', biome: 4, hp: 7, radius: 56, rgb: [190, 240, 255], patterns: ['spiral', 'fan'], cadence: 2.0, projectileSpeed: 210, timeout: 60, score: 1600 }),
  iron_kraken: B({ id: 'iron_kraken', biome: 5, hp: 8, radius: 60, rgb: [255, 200, 90], patterns: ['sweep', 'ring', 'charge'], cadence: 1.9, projectileSpeed: 220, timeout: 60, score: 1800 }),
  leviathan: B({ id: 'leviathan', biome: 6, hp: 15, radius: 78, rgb: [72, 240, 255], patterns: ['fan', 'aimed', 'ring', 'spiral', 'charge', 'sweep'], cadence: 1.8, projectileSpeed: 230, timeout: null, score: 5000 })
});

export const MINIBOSS_ORDER: readonly BossId[] = ['coral_warden', 'kelp_strangler', 'magma_maw', 'abyss_watcher', 'prism_hydra', 'iron_kraken'];
export const LEVIATHAN_DEPTH = 3000;
/** Minibosses appear this many metres into each 500 m biome. */
export const MINIBOSS_OFFSET = 380;

/** Depth thresholds of the encounters within a 3000 m cycle. */
export function bossScheduleForCycle(cycle: number): Array<{ depth: number; id: BossId }> {
  const base = cycle * LEVIATHAN_DEPTH;
  const out = MINIBOSS_ORDER.map((id, i) => ({ depth: base + i * 500 + MINIBOSS_OFFSET, id }));
  out.push({ depth: base + LEVIATHAN_DEPTH, id: 'leviathan' });
  return out;
}

/** Next scheduled boss strictly after `afterDepth`. */
export function nextBossAfter(afterDepth: number): { depth: number; id: BossId } {
  const cycle = Math.max(0, Math.floor(afterDepth / LEVIATHAN_DEPTH));
  for (const c of [cycle, cycle + 1]) {
    for (const e of bossScheduleForCycle(c)) if (e.depth > afterDepth) return e;
  }
  return { depth: afterDepth + 500, id: 'coral_warden' };
}

export interface BossState {
  def: BossDefinition;
  hp: number;
  maxHp: number;
  phase: number;
  x: number;
  y: number;
  vx: number;
  /** Seconds to the next attack. */
  attackTimer: number;
  /** >0 while the core is exposed (vulnerable). */
  exposed: number;
  /** >0 telegraph before an attack (visual + audio warning). */
  telegraph: number;
  pattern: BossPattern;
  patternIdx: number;
  spiral: number;
  charging: number;
  hurtFlash: number;
  reveal: number;
  elapsed: number;
  entering: number;
  defeated: boolean;
  retreating: boolean;
  /** Prevents a single wave from hitting twice. */
  lastWaveId: number;
  cycle: number;
}

export interface BossHost {
  viewW(): number;
  viewH(): number;
  playerX(): number;
  playerY(): number;
  playerRadius(): number;
  spawnProjectile(x: number, y: number, vx: number, vy: number, r: number, rgb: readonly [number, number, number]): void;
  hurtPlayer(nx: number, ny: number): void;
  warn(x: number, y: number): void;
  onPhase(phase: number): void;
  onHit(boss: BossState): void;
  onDefeated(boss: BossState): void;
  onRetreat(boss: BossState): void;
}

export const TELEGRAPH_SEC = 0.7;
export const EXPOSE_SEC = 2.4;

export class BossSystem {
  boss: BossState | null = null;
  private nextDepth = 0;
  private nextId: BossId = 'coral_warden';
  enabled = true;

  constructor(private readonly host: BossHost) {
    this.reset(0);
  }

  reset(startDepth: number): void {
    this.boss = null;
    const n = nextBossAfter(startDepth);
    this.nextDepth = n.depth;
    this.nextId = n.id;
  }

  isActive(): boolean {
    return this.boss !== null;
  }

  getNext(): { depth: number; id: BossId } {
    return { depth: this.nextDepth, id: this.nextId };
  }

  /** Called every frame with the current depth; returns true when an encounter starts. */
  checkSpawn(depth: number, canSpawn: boolean): boolean {
    if (!this.enabled || this.boss || !canSpawn || depth < this.nextDepth) return false;
    this.spawn(this.nextId, Math.floor(this.nextDepth / LEVIATHAN_DEPTH - 0.0001));
    const n = nextBossAfter(this.nextDepth);
    this.nextDepth = n.depth;
    this.nextId = n.id;
    return true;
  }

  spawn(id: BossId, cycle = 0): BossState {
    const def = BOSSES[id];
    const hp = def.hp + Math.max(0, cycle) * 2;
    this.boss = {
      def,
      hp,
      maxHp: hp,
      phase: 1,
      x: this.host.viewW() * 0.5,
      y: this.host.viewH() + def.radius * 2,
      vx: 60,
      attackTimer: 2.2,
      exposed: 0,
      telegraph: 0,
      pattern: def.patterns[0],
      patternIdx: 0,
      spiral: 0,
      charging: 0,
      hurtFlash: 0,
      reveal: 0.6,
      elapsed: 0,
      entering: 1.6,
      defeated: false,
      retreating: false,
      lastWaveId: -1,
      cycle
    };
    return this.boss;
  }

  /**
   * A sonar wave front swept [rMin, rMax]. Charged waves damage an exposed core.
   * `power` is 1 for charged pulses and 2 for Prism Echo.
   */
  onWave(waveId: number, x: number, y: number, rMin: number, rMax: number, power: number): boolean {
    const b = this.boss;
    if (!b || b.defeated || b.retreating) return false;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < rMin - b.def.radius || d > rMax + b.def.radius) return false;
    b.reveal = 1;
    if (power <= 0 || b.exposed <= 0 || b.lastWaveId === waveId) return false;
    b.lastWaveId = waveId;
    this.damage(power);
    return true;
  }

  /** Phantom dash through the exposed core. */
  onDashContact(px: number, py: number, pr: number): boolean {
    const b = this.boss;
    if (!b || b.exposed <= 0 || b.defeated) return false;
    if (Math.hypot(px - b.x, py - b.y) > b.def.radius * 0.55 + pr) return false;
    b.exposed = 0;
    this.damage(1);
    return true;
  }

  private damage(n: number): void {
    const b = this.boss!;
    b.hp = Math.max(0, b.hp - n);
    b.hurtFlash = 0.3;
    b.exposed = Math.min(b.exposed, 0.6);
    this.host.onHit(b);
    if (b.hp <= 0) {
      b.defeated = true;
      b.exposed = 0;
      this.host.onDefeated(b);
      return;
    }
    if (b.def.id === 'leviathan') {
      const phase = b.hp <= b.maxHp / 3 ? 3 : b.hp <= (b.maxHp * 2) / 3 ? 2 : 1;
      if (phase !== b.phase) {
        b.phase = phase;
        b.attackTimer = 1.2;
        this.host.onPhase(phase);
      }
    }
  }

  step(dt: number): void {
    const b = this.boss;
    if (!b) return;
    const host = this.host;
    const W = host.viewW();
    const H = host.viewH();
    b.elapsed += dt;
    b.hurtFlash = Math.max(0, b.hurtFlash - dt);
    b.reveal = Math.max(0.35, b.reveal - dt * 0.25);
    // Stay above the bottom control zone so the core is always visible
    // Stay above the on-screen control zone (CSS: clamp(120px, 22vh, 190px)).
    const controlZone = Math.min(190, Math.max(120, H * 0.22));
    const homeY = Math.max(H * 0.4, Math.min(H - b.def.radius * 1.5 - controlZone - 12, H * 0.7));

    if (b.defeated) {
      b.y += 90 * dt;
      if (b.y > H + b.def.radius * 3) this.boss = null;
      return;
    }
    if (b.retreating) {
      b.y += 160 * dt;
      if (b.y > H + b.def.radius * 3) this.boss = null;
      return;
    }
    if (b.def.timeout !== null && b.elapsed > b.def.timeout) {
      b.retreating = true;
      host.onRetreat(b);
      return;
    }
    if (b.entering > 0) {
      b.entering -= dt;
      b.y += (homeY - b.y) * Math.min(1, dt * 2.5);
      return;
    }

    // Movement: patrol side to side, or a charge towards the player's lane
    if (b.charging > 0) {
      b.charging -= dt;
      b.y += (host.playerY() + 40 - b.y) * Math.min(1, dt * 3);
      b.x += (host.playerX() - b.x) * Math.min(1, dt * 1.6);
      if (b.charging <= 0) this.expose(b);
    } else {
      b.x += b.vx * dt * (1 + (b.phase - 1) * 0.35);
      if (b.x < b.def.radius + 20) {
        b.x = b.def.radius + 20;
        b.vx = Math.abs(b.vx);
      } else if (b.x > W - b.def.radius - 20) {
        b.x = W - b.def.radius - 20;
        b.vx = -Math.abs(b.vx);
      }
      b.y += (homeY - b.y) * Math.min(1, dt * 1.5);
    }

    // Body contact
    const pr = host.playerRadius();
    const dx = host.playerX() - b.x;
    const dy = host.playerY() - b.y;
    const d = Math.hypot(dx, dy);
    if (d < b.def.radius * 0.8 + pr) host.hurtPlayer(dx / (d || 1), dy / (d || 1));

    if (b.exposed > 0) {
      b.exposed -= dt;
      return;
    }
    if (b.telegraph > 0) {
      b.telegraph -= dt;
      if (b.telegraph <= 0) this.attack(b);
      return;
    }
    b.attackTimer -= dt;
    if (b.attackTimer <= 0) {
      b.patternIdx = (b.patternIdx + 1) % b.def.patterns.length;
      // Phase 2+ of the Leviathan uses every pattern; minibosses cycle theirs
      b.pattern = b.def.patterns[b.patternIdx];
      b.telegraph = TELEGRAPH_SEC / (b.phase >= 3 ? 1.3 : 1);
      b.reveal = 1;
      host.warn(b.x, b.y);
    }
  }

  private expose(b: BossState): void {
    b.exposed = EXPOSE_SEC / (b.phase >= 3 ? 1.25 : 1);
    b.attackTimer = b.def.cadence / (1 + (b.phase - 1) * 0.25);
  }

  private attack(b: BossState): void {
    const host = this.host;
    const sp = b.def.projectileSpeed * (1 + (b.phase - 1) * 0.12);
    const rgb = b.def.rgb;
    const shoot = (ang: number, speed = sp, r = 8) =>
      host.spawnProjectile(b.x + Math.cos(ang) * b.def.radius * 0.7, b.y + Math.sin(ang) * b.def.radius * 0.7, Math.cos(ang) * speed, Math.sin(ang) * speed, r, rgb);
    const toPlayer = Math.atan2(host.playerY() - b.y, host.playerX() - b.x);
    const extra = b.phase - 1;
    switch (b.pattern) {
      case 'fan': {
        const n = 5 + extra * 2;
        for (let i = 0; i < n; i++) shoot(toPlayer + (i - (n - 1) / 2) * 0.22);
        break;
      }
      case 'aimed':
        for (let i = 0; i < 3 + extra; i++) shoot(toPlayer + (i - 1) * 0.06, sp * (1 + i * 0.12), 9);
        break;
      case 'ring': {
        const n = 10 + extra * 4;
        const off = Math.random() * Math.PI;
        for (let i = 0; i < n; i++) shoot(off + (i / n) * Math.PI * 2, sp * 0.8);
        break;
      }
      case 'spiral':
        for (let i = 0; i < 8 + extra * 3; i++) {
          b.spiral += 0.55;
          shoot(-Math.PI / 2 + Math.sin(b.spiral) * 1.4 - Math.PI / 2 + b.spiral * 0.3, sp * 0.85, 7);
        }
        break;
      case 'sweep': {
        // A wall of slow shots with one gap at a random lane
        const W = host.viewW();
        const gap = Math.floor(Math.random() * 6);
        for (let i = 0; i < 7; i++) {
          if (i === gap || i === gap + 1) continue;
          host.spawnProjectile((W * (i + 0.5)) / 7, b.y - b.def.radius, 0, -sp * 0.7, 11, rgb);
        }
        break;
      }
      case 'charge':
        b.charging = 1.1;
        return; // exposes after the charge
    }
    this.expose(b);
  }
}
