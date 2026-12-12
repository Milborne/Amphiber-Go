/**
 * Run extras (Phases 4–5): secret entrances & zones, risk/benefit forks, bonus capsules
 * and the roguelite "choose 1 of 3" perk draft.
 *
 * The system lives beside the engine and talks to it through the narrow {@link ExtrasHost}
 * interface, so it can be unit-tested with a fake host and never touches rendering.
 * All positions are in the canonical (logical) simulation frame and scroll with the world.
 */
import {
  BONUSES,
  PICKUP_BONUS_IDS,
  baseRunModifiers,
  computeRunModifiers,
  drawPerkOffers,
  type BonusId,
  type RunModifiers
} from '../content/bonuses';
import {
  SECRET_TYPES,
  pickRelic,
  pickSecretPlace,
  type SecretPlace,
  type SecretType
} from '../content/secrets';
import type { MetaStore } from '../meta/metaStore';

export interface ExtrasTunnelSample {
  readonly leftX: number;
  readonly rightX: number;
  readonly centerX: number;
}

export type ExtrasSound = 'bonus' | 'secret' | 'choice' | 'warning';

export type ExtrasEvent =
  | { readonly type: 'secretFound'; readonly placeId: string; readonly secretType: SecretType; readonly firstTime: boolean }
  | { readonly type: 'secretComplete'; readonly placeId: string; readonly secretType: SecretType; readonly success: boolean }
  | { readonly type: 'bonusCollected'; readonly bonusId: BonusId }
  | { readonly type: 'perkOffer'; readonly offers: readonly BonusId[] }
  | { readonly type: 'perkChosen'; readonly bonusId: BonusId; readonly stacks: number }
  | { readonly type: 'relicFound'; readonly relicId: string };

export interface ExtrasHost {
  rng(): number;
  viewW(): number;
  viewH(): number;
  playerX(): number;
  playerY(): number;
  playerRadius(): number;
  depth(): number;
  biome(): number;
  sampleTunnel(y: number): ExtrasTunnelSample;
  addScore(points: number, x: number, y: number, color: string): void;
  addEnergy(amount: number): void;
  /** Restores one life; returns false when already at max. */
  heal(): boolean;
  clearHazards(): void;
  skipDepth(meters: number): void;
  burst(x: number, y: number, rgb: readonly [number, number, number], count: number): void;
  text(x: number, y: number, label: string, color: string): void;
  sound(kind: ExtrasSound): void;
  hurt(nx: number, ny: number): void;
  fillAbility(): void;
  meta(): MetaStore | null;
  emit(event: ExtrasEvent): void;
}

export interface SecretEntrance {
  x: number;
  y: number;
  side: -1 | 1;
  placeId: string;
  type: SecretType;
  /** 0–1 visibility. */
  reveal: number;
  /** Seconds the breach stays open after being revealed. */
  open: number;
  phase: number;
}

export type ExtraObjectKind = 'capsule' | 'orb' | 'symbol' | 'chest' | 'rune';

export interface ExtraObject {
  kind: ExtraObjectKind;
  x: number;
  y: number;
  bonus: BonusId | null;
  order: number;
  taken: boolean;
  lit: number;
  phase: number;
}

export interface ForkIsland {
  x: number;
  y: number;
  halfLen: number;
  r: number;
  reveal: number;
}

export interface ActiveSecret {
  place: SecretPlace;
  timer: number;
  duration: number;
  progress: number;
  goal: number;
  failed: boolean;
  nextRune: number;
}

export interface SecretSnapshot {
  readonly placeId: string;
  readonly type: SecretType;
  readonly left: number;
  readonly progress: number;
  readonly goal: number;
  readonly failed: boolean;
}

export interface RunExtrasSnapshot {
  readonly perks: ReadonlyArray<{ readonly id: BonusId; readonly stacks: number }>;
  readonly timed: ReadonlyArray<{ readonly id: BonusId; readonly left: number }>;
  readonly offers: readonly BonusId[] | null;
  readonly secret: SecretSnapshot | null;
  readonly bubbles: number;
  readonly secretsThisRun: number;
}

export const PERK_INTERVAL_M = 400;
export const ENTRANCE_INTERVAL_MIN = 260;
export const ENTRANCE_INTERVAL_VAR = 180;
export const FORK_INTERVAL_M = 340;
export const CAPSULE_INTERVAL_M = 170;
export const ENTRANCE_OPEN_SEC = 4.5;

const ORB_POINTS = 35;

export class RunExtras {
  readonly entrances: SecretEntrance[] = [];
  readonly objects: ExtraObject[] = [];
  readonly islands: ForkIsland[] = [];
  readonly perks: Partial<Record<BonusId, number>> = {};
  readonly timed: Partial<Record<BonusId, number>> = {};
  readonly mods: RunModifiers = baseRunModifiers();

  secret: ActiveSecret | null = null;
  offers: BonusId[] | null = null;
  bubbles = 0;
  secretsThisRun = 0;
  pulsesThisRun = 0;
  /** Mode rules (zen disables perks, time attack disables secrets). */
  perksEnabled = true;
  /** Set by the engine while a boss fight is running: periodic drafts wait until it ends. */
  draftBlocked = false;
  secretsEnabled = true;

  private nextPerkDepth = PERK_INTERVAL_M;
  private nextEntranceDepth = ENTRANCE_INTERVAL_MIN;
  private nextForkDepth = FORK_INTERVAL_M;
  private nextCapsuleDepth = 90;
  private entranceQueued = false;
  private hitsInSecret = 0;
  private queuedOffers = 0;

  constructor(private readonly host: ExtrasHost) {}

  reset(): void {
    this.entrances.length = 0;
    this.objects.length = 0;
    this.islands.length = 0;
    for (const k of Object.keys(this.perks)) delete this.perks[k as BonusId];
    for (const k of Object.keys(this.timed)) delete this.timed[k as BonusId];
    this.secret = null;
    this.offers = null;
    this.bubbles = 0;
    this.secretsThisRun = 0;
    this.pulsesThisRun = 0;
    this.nextPerkDepth = PERK_INTERVAL_M;
    this.nextEntranceDepth = ENTRANCE_INTERVAL_MIN;
    this.nextForkDepth = FORK_INTERVAL_M;
    this.nextCapsuleDepth = 90;
    this.entranceQueued = false;
    this.hitsInSecret = 0;
    this.queuedOffers = 0;
    this.refreshMods();
  }

  /** Re-aligns the spawn / draft schedule after jumping to a depth (checkpoint resume). */
  syncToDepth(depth: number): void {
    this.nextPerkDepth = (Math.floor(depth / PERK_INTERVAL_M) + 1) * PERK_INTERVAL_M;
    this.nextEntranceDepth = depth + ENTRANCE_INTERVAL_MIN;
    this.nextForkDepth = depth + FORK_INTERVAL_M * 0.5;
    this.nextCapsuleDepth = depth + 60;
  }

  refreshMods(): void {
    computeRunModifiers(this.perks, this.timed, this.mods);
  }

  /* --------------------------------------------------------------- queries */

  hasOffers(): boolean {
    return this.offers !== null && this.offers.length > 0;
  }

  isInSecret(): boolean {
    return this.secret !== null;
  }

  /** Extra gap ratio to apply to freshly generated slices. */
  getGapBoost(): number {
    return this.secret ? 0.35 : 0;
  }

  getDensityMult(): number {
    if (!this.secret) return 1;
    return this.secret.place.type === 'eye' ? 1.9 : 0;
  }

  getScrollMult(): number {
    let m = this.mods.scrollMult;
    if (this.secret) m *= this.secret.place.type === 'rift' ? 1.8 : 0.85;
    return m;
  }

  getSecretTint(): readonly [number, number, number] | null {
    return this.secret ? SECRET_TYPES[this.secret.place.type].rgb : null;
  }

  /** Seconds left of the active secret zone as 0–1 fade-in/out factor for rendering. */
  getSecretStrength(): number {
    const s = this.secret;
    if (!s) return 0;
    const elapsed = s.duration - s.timer;
    return Math.min(1, elapsed / 0.6, s.timer / 0.6);
  }

  /* --------------------------------------------------------------- world hooks */

  /** Called by the engine when the flow system rolls a "secret tunnel" event. */
  queueEntrance(): void {
    if (!this.secret) this.entranceQueued = true;
  }

  /**
   * Called for every freshly generated slice (bottom of the screen). Places queued
   * entrances, fork islands and bonus capsules.
   */
  onSliceAppended(
    slice: { readonly y: number; readonly leftX: number; readonly rightX: number; readonly centerX: number; readonly gapWidth: number },
    allowSpawns: boolean,
    depth: number
  ): void {
    if (!allowSpawns) return;
    const rng = () => this.host.rng();

    if (!this.secretsEnabled) this.entranceQueued = false;
    if (this.secretsEnabled && !this.secret && depth >= this.nextEntranceDepth) {
      this.entranceQueued = true;
      this.nextEntranceDepth = depth + ENTRANCE_INTERVAL_MIN + rng() * ENTRANCE_INTERVAL_VAR;
    }
    if (this.entranceQueued && !this.secret && this.entrances.length === 0) {
      const meta = this.host.meta();
      const place = pickSecretPlace(this.host.biome(), depth, meta ? meta.get().secrets : {}, rng);
      if (place) {
        const side: -1 | 1 = rng() < 0.5 ? -1 : 1;
        this.entrances.push({
          x: side < 0 ? slice.leftX : slice.rightX,
          y: slice.y,
          side,
          placeId: place.id,
          type: place.type,
          reveal: 0,
          open: 0,
          phase: rng() * Math.PI * 2
        });
      }
      this.entranceQueued = false;
      return;
    }

    if (!this.secret && depth >= this.nextForkDepth && slice.gapWidth > 210) {
      this.nextForkDepth = depth + FORK_INTERVAL_M + rng() * 160;
      const narrowSide = rng() < 0.5 ? -1 : 1;
      // Island sits off-centre: the narrow side is risky but rewarding, the wide side is safe
      const x = slice.centerX + narrowSide * slice.gapWidth * 0.14;
      const r = Math.max(18, slice.gapWidth * 0.13);
      this.islands.push({ x, y: slice.y + 66, halfLen: 66, r, reveal: 0.6 });
      const laneX = (x + (narrowSide < 0 ? slice.leftX : slice.rightX)) * 0.5;
      for (let i = 0; i < 3; i++) {
        this.objects.push(this.makeObject('orb', laneX, slice.y + 22 + i * 44));
      }
      const cap = this.makeObject('capsule', laneX, slice.y + 154);
      cap.bonus = PICKUP_BONUS_IDS[Math.floor(rng() * PICKUP_BONUS_IDS.length) % PICKUP_BONUS_IDS.length];
      this.objects.push(cap);
      return;
    }

    if (!this.secret && depth >= this.nextCapsuleDepth) {
      this.nextCapsuleDepth = depth + CAPSULE_INTERVAL_M + rng() * 90;
      const cap = this.makeObject('capsule', slice.leftX + slice.gapWidth * (0.3 + rng() * 0.4), slice.y);
      cap.bonus = PICKUP_BONUS_IDS[Math.floor(rng() * PICKUP_BONUS_IDS.length) % PICKUP_BONUS_IDS.length];
      this.objects.push(cap);
    }
  }

  /** A sonar wave front swept through [rMin, rMax] around (x, y). */
  onPulseWave(x: number, y: number, rMin: number, rMax: number, charged: boolean): void {
    const canReveal = charged || this.mods.secretRadar > 0;
    for (const e of this.entrances) {
      const d = Math.hypot(e.x - x, e.y - y);
      if (d >= rMin && d <= rMax && canReveal) {
        if (e.open <= 0) {
          this.host.sound('secret');
          this.host.burst(e.x, e.y, SECRET_TYPES[e.type].rgb, 14);
        }
        e.reveal = 1;
        e.open = ENTRANCE_OPEN_SEC + this.mods.secretRadar * 1.5;
      }
    }
    for (const isl of this.islands) {
      const d = Math.hypot(isl.x - x, isl.y - y);
      if (d >= rMin - isl.halfLen && d <= rMax + isl.halfLen) isl.reveal = 1;
    }
    for (const o of this.objects) {
      const d = Math.hypot(o.x - x, o.y - y);
      if (d >= rMin && d <= rMax) o.lit = Math.max(o.lit, 1);
    }
  }

  /** The player emitted a pulse (garden secrets require silence). */
  onPlayerPulse(): void {
    this.pulsesThisRun++;
    const s = this.secret;
    if (s && s.place.type === 'garden' && !s.failed) {
      s.failed = true;
      this.host.text(this.host.playerX(), this.host.playerY() - 30, '✕', '#ff7b93');
      this.host.sound('warning');
    }
  }

  /** The player was hit (eye challenges require a flawless run). */
  onPlayerHurt(): void {
    if (this.secret) this.hitsInSecret++;
  }

  /** Bubble shield: consumes one charge, returns true when the hit is absorbed. */
  consumeBubble(): boolean {
    if (this.bubbles <= 0) return false;
    this.bubbles--;
    this.host.burst(this.host.playerX(), this.host.playerY(), [140, 230, 255], 18);
    this.host.sound('bonus');
    return true;
  }

  /**
   * Called when Amphi touches a tunnel wall: an open breach turns the "false wall" into
   * the entrance of a secret zone instead of a hit. Returns true when the hit is absorbed.
   */
  tryEnterThroughWall(px: number, py: number): boolean {
    for (let i = 0; i < this.entrances.length; i++) {
      const e = this.entrances[i];
      if (e.open > 0 && Math.abs(e.y - py) < 58 && Math.abs(e.x - px) < 60) {
        this.entrances.splice(i, 1);
        this.enterSecret(e.placeId, e.type);
        return true;
      }
    }
    return false;
  }

  /* --------------------------------------------------------------- perks */

  requestPerkChoice(): void {
    if (!this.perksEnabled) return;
    if (this.offers) {
      this.queuedOffers++;
      return;
    }
    const offers = drawPerkOffers(this.perks, () => this.host.rng(), 3);
    if (offers.length === 0) return;
    this.offers = offers;
    this.host.sound('choice');
    this.host.emit({ type: 'perkOffer', offers });
  }

  choosePerk(id: BonusId): boolean {
    if (!this.offers || !this.offers.includes(id)) return false;
    const next = Math.min(BONUSES[id].maxStacks, (this.perks[id] ?? 0) + 1);
    this.perks[id] = next;
    this.offers = null;
    this.refreshMods();
    if (id === 'abyssal_heart') this.host.heal();
    if (id === 'bubble') this.bubbles++;
    if (id === 'regeneration') this.host.heal();
    const meta = this.host.meta();
    meta?.update((m) => {
      m.stats.perksChosen++;
    });
    this.host.emit({ type: 'perkChosen', bonusId: id, stacks: next });
    if (this.queuedOffers > 0) {
      this.queuedOffers--;
      this.requestPerkChoice();
    }
    return true;
  }

  /* --------------------------------------------------------------- pickups */

  applyPickup(id: BonusId, x: number, y: number): void {
    const def = BONUSES[id];
    if (id === 'bubble') {
      this.bubbles = Math.min(3, this.bubbles + 1);
    } else if (id === 'regeneration') {
      if (!this.host.heal()) this.host.addScore(300, x, y, '#ff7296');
    } else if (def.timed > 0) {
      this.timed[id] = Math.max(this.timed[id] ?? 0, def.timed);
    }
    this.refreshMods();
    this.host.burst(x, y, def.rgb, 16);
    this.host.sound('bonus');
    this.host.emit({ type: 'bonusCollected', bonusId: id });
    this.host.meta()?.update((m) => {
      m.stats.bonusesCollected++;
    });
  }

  /* --------------------------------------------------------------- secrets */

  enterSecret(placeId: string, type: SecretType): void {
    const meta = this.host.meta();
    const place = { id: placeId, type, biome: this.host.biome(), nameKey: `secret.place.${placeId}` };
    const rules = SECRET_TYPES[type];
    let firstTime = true;
    meta?.update((m) => {
      const rec = m.secrets[placeId];
      firstTime = !rec;
      m.secrets[placeId] = { found: (rec?.found ?? 0) + 1, firstAt: rec?.firstAt ?? Date.now() };
      m.stats.secretsEntered++;
    });
    this.secretsThisRun++;
    this.hitsInSecret = 0;
    this.secret = {
      place,
      timer: rules.duration,
      duration: rules.duration,
      progress: 0,
      goal: 0,
      failed: false,
      nextRune: 0
    };
    this.entrances.length = 0;
    this.islands.length = 0;
    if (type !== 'eye') this.host.clearHazards();
    this.populateSecret(type);
    this.host.sound('secret');
    this.host.burst(this.host.playerX(), this.host.playerY(), rules.rgb, 26);
    this.host.emit({ type: 'secretFound', placeId, secretType: type, firstTime });
  }

  private populateSecret(type: SecretType): void {
    const s = this.secret;
    if (!s) return;
    const px = this.host.playerX();
    const py = this.host.playerY();
    const rng = () => this.host.rng();
    const spot = (dy: number, spread: number) => {
      const y = py + dy;
      const t = this.host.sampleTunnel(y);
      const half = Math.max(10, (t.rightX - t.leftX) * 0.5 - 34);
      return { x: t.centerX + (rng() * 2 - 1) * Math.min(half, spread), y };
    };
    if (type === 'cave' || type === 'garden') {
      const n = type === 'cave' ? 16 : 10;
      for (let i = 0; i < n; i++) {
        const p = spot(140 + i * 52, 120);
        this.objects.push(this.makeObject('orb', p.x, p.y));
      }
      s.goal = type === 'garden' ? 1 : n;
    } else if (type === 'sanctuary' || type === 'wreck' || type === 'chamber') {
      const kind: ExtraObjectKind = type === 'sanctuary' ? 'symbol' : type === 'wreck' ? 'chest' : 'rune';
      // Runes appear in shuffled order so the puzzle is about reading the sonar glyphs
      const orders = [0, 1, 2];
      if (type === 'chamber') {
        for (let i = orders.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1)) % (i + 1);
          [orders[i], orders[j]] = [orders[j], orders[i]];
        }
      }
      for (let i = 0; i < 3; i++) {
        const p = spot(180 + i * 150, 110);
        const o = this.makeObject(kind, p.x, p.y);
        o.order = orders[i];
        this.objects.push(o);
      }
      s.goal = 3;
    } else if (type === 'rift') {
      for (let i = 0; i < 6; i++) {
        const p = spot(160 + i * 70, 40);
        this.objects.push(this.makeObject('orb', p.x, p.y));
      }
      s.goal = 1;
    } else {
      s.goal = 1;
    }
  }

  private finishSecret(): void {
    const s = this.secret;
    if (!s) return;
    const type = s.place.type;
    const px = this.host.playerX();
    const py = this.host.playerY();
    let success = false;
    if (type === 'garden') {
      success = !s.failed;
      if (success) {
        this.timed.double_light = Math.max(this.timed.double_light ?? 0, 25);
        this.host.text(px, py - 36, '×2', '#ffd970');
      }
    } else if (type === 'rift') {
      success = true;
      this.host.skipDepth(150);
      this.host.addScore(250, px, py - 30, '#8278ff');
    } else if (type === 'eye') {
      success = this.hitsInSecret === 0;
      if (success) {
        this.host.addScore(800, px, py - 30, '#ff5a78');
        this.grantRelic();
        this.requestPerkChoice();
      }
    } else if (type === 'cave') {
      success = s.progress >= Math.ceil(s.goal * 0.6);
    } else {
      success = s.progress >= s.goal;
    }
    // Clear leftover secret objects
    for (let i = this.objects.length - 1; i >= 0; i--) {
      if (this.objects[i].kind !== 'capsule') this.objects.splice(i, 1);
    }
    this.host.emit({ type: 'secretComplete', placeId: s.place.id, secretType: type, success });
    this.secret = null;
    this.refreshMods();
  }

  private grantRelic(): void {
    const meta = this.host.meta();
    if (!meta) return;
    const relic = pickRelic(meta.get().relics, () => this.host.rng());
    if (relic) {
      meta.update((m) => {
        if (!m.relics.includes(relic)) m.relics.push(relic);
      });
      this.host.emit({ type: 'relicFound', relicId: relic });
    } else {
      meta.update((m) => {
        m.account.pearls += 10;
      });
    }
  }

  private onObjectTouched(o: ExtraObject): void {
    const s = this.secret;
    const rng = () => this.host.rng();
    switch (o.kind) {
      case 'capsule':
        o.taken = true;
        if (o.bonus) this.applyPickup(o.bonus, o.x, o.y);
        break;
      case 'orb': {
        o.taken = true;
        const pts = Math.round(ORB_POINTS * this.mods.planktonPointsMult * (s?.place.type === 'cave' ? 2 : 1));
        this.host.addScore(pts, o.x, o.y, '#5effc2');
        this.host.addEnergy(6 * this.mods.planktonEnergyMult);
        if (s && s.place.type === 'cave') s.progress++;
        break;
      }
      case 'symbol':
        o.taken = true;
        if (s) {
          s.progress++;
          this.host.burst(o.x, o.y, [255, 217, 112], 12);
          if (s.progress >= s.goal) {
            // Temporary upgrade: a rare timed bonus for 20 s
            const pool: BonusId[] = ['infinite_echo', 'overcharge', 'ancestral_sight', 'deep_time'];
            const id = pool[Math.floor(rng() * pool.length) % pool.length];
            this.timed[id] = Math.max(this.timed[id] ?? 0, 20);
            this.refreshMods();
            this.host.emit({ type: 'bonusCollected', bonusId: id });
            this.host.sound('bonus');
          }
        }
        break;
      case 'chest':
        o.taken = true;
        if (s) {
          s.progress++;
          const meta = this.host.meta();
          if (s.progress >= s.goal || rng() < 0.25) {
            this.grantRelic();
          } else {
            meta?.update((m) => {
              m.account.pearls += 3;
            });
            this.host.text(o.x, o.y - 14, '+3 ◆', '#ffd970');
          }
          this.host.addScore(120, o.x, o.y, '#ffaa6e');
        }
        break;
      case 'rune':
        if (!s) break;
        if (o.order === s.nextRune) {
          o.taken = true;
          s.nextRune++;
          s.progress = s.nextRune;
          this.host.burst(o.x, o.y, [168, 220, 255], 12);
          if (s.progress >= s.goal) {
            this.host.fillAbility();
            this.host.addScore(400, o.x, o.y, '#a8dcff');
            this.requestPerkChoice();
          }
        } else {
          // Wrong rune: the pattern resets
          for (const r of this.objects) if (r.kind === 'rune') r.taken = false;
          s.nextRune = 0;
          s.progress = 0;
          this.host.sound('warning');
          this.host.text(o.x, o.y - 14, '✕', '#ff7b93');
          o.lit = 0;
          // Push the rune slightly away so it is not re-triggered instantly
          o.y += 26;
        }
        break;
    }
  }

  /* --------------------------------------------------------------- step */

  step(dt: number, scrollDy: number, ghost: boolean): void {
    const host = this.host;
    const depth = host.depth();
    const px = host.playerX();
    const py = host.playerY();
    const pr = host.playerRadius();

    // Timed bonuses
    let changed = false;
    for (const k of Object.keys(this.timed) as BonusId[]) {
      const left = (this.timed[k] ?? 0) - dt;
      if (left <= 0) {
        delete this.timed[k];
        changed = true;
      } else {
        this.timed[k] = left;
      }
    }
    if (changed) this.refreshMods();

    // Periodic perk draft
    if (depth >= this.nextPerkDepth && !this.draftBlocked) {
      this.nextPerkDepth += PERK_INTERVAL_M;
      this.requestPerkChoice();
    }

    // Entrances
    for (let i = this.entrances.length - 1; i >= 0; i--) {
      const e = this.entrances[i];
      e.y -= scrollDy;
      e.phase += dt * 2.4;
      if (this.mods.revealAll && e.open <= 0) {
        e.reveal = 1;
        e.open = ENTRANCE_OPEN_SEC;
      }
      if (e.open > 0) {
        e.open = Math.max(0, e.open - dt);
      } else {
        e.reveal = Math.max(0, e.reveal - dt * 0.8);
      }
      if (e.y < -80) this.entrances.splice(i, 1);
    }

    // Fork islands (capsule collision)
    for (let i = this.islands.length - 1; i >= 0; i--) {
      const isl = this.islands[i];
      isl.y -= scrollDy;
      isl.reveal = Math.max(0.12, isl.reveal - dt * 0.35);
      const cy = Math.max(isl.y - isl.halfLen, Math.min(isl.y + isl.halfLen, py));
      const dx = px - isl.x;
      const dy = py - cy;
      const d = Math.hypot(dx, dy);
      if (d < isl.r + pr - 2) {
        isl.reveal = 1;
        host.hurt(dx / (d || 1), dy / (d || 1));
      }
      if (isl.y + isl.halfLen < -60) this.islands.splice(i, 1);
    }

    // Objects (capsules, orbs, secret props) + magnet
    const magnet = this.mods.magnetRadius;
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const o = this.objects[i];
      o.y -= scrollDy;
      o.phase += dt * 2.8;
      if (o.lit > 0) o.lit = Math.max(0, o.lit - dt * 0.4);
      if (o.taken) {
        if (o.kind !== 'rune') {
          this.objects.splice(i, 1);
          continue;
        }
      } else {
        let dx = px - o.x;
        let dy = py - o.y;
        let d = Math.hypot(dx, dy);
        if (magnet > 0 && (o.kind === 'orb' || o.kind === 'capsule') && d < magnet && d > 1) {
          const pull = Math.min(d, 320 * dt);
          o.x += (dx / d) * pull;
          o.y += (dy / d) * pull;
          dx = px - o.x;
          dy = py - o.y;
          d = Math.hypot(dx, dy);
        }
        if (d < pr + (o.kind === 'orb' ? 16 : 22)) this.onObjectTouched(o);
      }
      if (o.y < -60) this.objects.splice(i, 1);
    }

    // Active secret zone
    const s = this.secret;
    if (s) {
      s.timer -= dt;
      if (s.timer <= 0) this.finishSecret();
    }
    void ghost;
  }

  /* --------------------------------------------------------------- snapshot */

  getSnapshot(): RunExtrasSnapshot {
    const perks: Array<{ id: BonusId; stacks: number }> = [];
    for (const k of Object.keys(this.perks) as BonusId[]) {
      const n = this.perks[k] ?? 0;
      if (n > 0) perks.push({ id: k, stacks: n });
    }
    const timed: Array<{ id: BonusId; left: number }> = [];
    for (const k of Object.keys(this.timed) as BonusId[]) {
      timed.push({ id: k, left: Math.ceil(this.timed[k] ?? 0) });
    }
    const s = this.secret;
    return {
      perks,
      timed,
      offers: this.offers ? [...this.offers] : null,
      secret: s
        ? {
            placeId: s.place.id,
            type: s.place.type,
            left: Math.ceil(s.timer),
            progress: s.progress,
            goal: s.goal,
            failed: s.failed
          }
        : null,
      bubbles: this.bubbles,
      secretsThisRun: this.secretsThisRun
    };
  }

  private makeObject(kind: ExtraObjectKind, x: number, y: number): ExtraObject {
    return { kind, x, y, bonus: null, order: 0, taken: false, lit: 0, phase: this.host.rng() * Math.PI * 2 };
  }
}

export function createEmptyRunExtrasSnapshot(): RunExtrasSnapshot {
  return { perks: [], timed: [], offers: null, secret: null, bubbles: 0, secretsThisRun: 0 };
}
