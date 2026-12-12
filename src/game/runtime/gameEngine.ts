import { Leviathan } from '../core/leviathan';
import { profile, routeSeed, goalReached, saveProfile, settle, hints, coatings } from '../core/campaign';
import {
  BIOMES,
  CONFIG,
  AmphiberCore,
  createPlayerState,
  stepPlayerMovement,
  sampleTunnelAtY as sampleTunnelSliceAtY,
  checkTunnelWallCollision,
  createSeededRng,
  generateRunSeed,
  appendOpeningPlankton,
  appendProceduralWorldSlice,
  type PlayerState,
  type SeededRng,
  type TunnelSample,
  type UpgradeId,
  type UpgradeLevels,
  type WorldSlice,
  type HazardEntity,
  type PlanktonEntity,
  type CurrentEntity
} from '../core/index';
import { InputController, type GameMode, type InputState } from '../input/inputController';
import { SoundEngine, type SoundEngineOptions } from '../../audio/soundEngine';
import { createEntityPools, type EntityPools, type PulseWaveEntry } from '../entities/pools';
import { SaveManager, type SaveManagerOptions } from '../../platform/saveManager';
import type {
  ActiveBiomePalette,
  CanvasRenderFrameState,
  GapBeaconState,
  MarineSnowParticle
} from '../../render/canvasRenderer';
import type {
  GameEngineEvent,
  GameEngineEventListener,
  HudSnapshot,
  HudSnapshotListener,
  RunSummarySnapshot,
  SnapshotSubscriptionOptions
} from './contracts';

const DEFAULT_SNAPSHOT_THROTTLE_MS = 100;

/**
 * Pure factory for the initial default HUD snapshot when no engine is active yet.
 * Avoids instantiating a throwaway `GameEngine` just to read default UI values.
 */
export function createDefaultHudSnapshot(): HudSnapshot {
  const baseBiome = BIOMES[0];
  return {
    mode: 'title',
    depth: 0,
    biomeId: baseBiome.id,
    biomeName: baseBiome.name,
    biomeIndex: 0,
    score: 0,
    energy: CONFIG.MAX_ENERGY,
    energyGhost: CONFIG.MAX_ENERGY,
    maxEnergy: CONFIG.MAX_ENERGY,
    isBlind: false,
    isCharging: false,
    chargeRatio: 0,
    lives: CONFIG.MAX_LIVES,
    maxLives: CONFIG.MAX_LIVES,
    planktonCount: 0,
    planktonBank: 0,
    stealthStreak: 1,
    bestDepth: 0,
    muted: false,
    upgrades: { sonar: 0, regen: 0, armor: 0 },
    tutorialVisible: false,
    biomeToast: {
      visible: false,
      depthLabel: '500 METERS',
      biomeName: BIOMES[1].name
    },
    shopReturnMode: 'title',
    hasAffordableUpgrade: false,
    lastRun: null
  };
}

export interface GameEngineOptions {
  readonly now?: () => number;
  readonly random?: () => number;
  readonly snapshotThrottleMs?: number;
  readonly createSaveManager?: (options?: SaveManagerOptions) => SaveManager;
  readonly createSoundEngine?: (options?: SoundEngineOptions) => SoundEngine;
  readonly onSnapshot?: HudSnapshotListener;
  readonly onEvent?: GameEngineEventListener;
  readonly onModeChange?: (nextMode: GameMode, previousMode: GameMode) => void;
  readonly onSeedChange?: (seed: number) => void;
}

export interface GameEngineInitOptions {
  readonly viewW?: number;
  readonly viewH?: number;
  readonly autostart?: boolean;
  readonly customSeed?: number | null;
}

export interface GameEngineDiagnostics {
  readonly initialized: boolean;
  readonly disposed: boolean;
  readonly audioCreateCount: number;
  readonly audioInitCount: number;
  readonly saveManagerCreateCount: number;
  readonly snapshotEmitCount: number;
}

interface InternalSimulationState {
  mode: GameMode;
  time: number;
  runTime: number;
  depthMeters: number;
  bonusPoints: number;
  planktonCount: number;
  stealthStreak: number;
  timeSincePulse: number;
  biomeIdx: number;
  lastAnnouncedBiome: number;
  biomeToastTimer: number;
  biomeToastDepthLabel: string;
  biomeToastName: string;
  tutorialTimer: number;
  lives: number;
  energy: number;
  energyGhost: number;
  invulnTimer: number;
  hitstopTimer: number;
  defeatTimer: number;
  pendingGameOver: boolean;
  trauma: number;
  titlePulseTimer: number;
  runSeed: number;
  worldRng: SeededRng;
  player: PlayerState;
  slices: WorldSlice[];
  nextSliceY: number;
  lastCenterX: number;
  sliceCounter: number;
  hazards: HazardEntity[];
  plankton: PlanktonEntity[];
  currents: CurrentEntity[];
  gapBeacon: GapBeaconState;
}

interface BestRecord {
  depth: number;
  score: number;
}

interface StationData {
  bank: number;
  upgrades: UpgradeLevels;
}

/**
 * Pure simulation & gameplay orchestration engine for AMPHIBER-GO (Phase 0.3B.2).
 *
 * Architectural contract:
 * - Owns gameplay state, procedural world generation, entity simulation, sonar
 *   reactions, collisions, scoring, upgrades, SaveManager, SoundEngine, InputController,
 *   and zero-GC object pools.
 * - Completely decoupled from Canvas 2D rendering, `requestAnimationFrame`, and DOM APIs.
 * - Exposes a zero-allocation `getRenderState()` view for `CanvasRenderer` and
 *   throttled `HudSnapshot` + discrete `GameEngineEvent` subscriptions for React UI.
 */
export class GameEngine {
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private readonly snapshotThrottleMs: number;
  private readonly createSaveManagerFn: (options?: SaveManagerOptions) => SaveManager;
  private readonly createSoundEngineFn: (options?: SoundEngineOptions) => SoundEngine;
  private readonly onModeChangeCb?: (nextMode: GameMode, previousMode: GameMode) => void;
  private readonly onSeedChangeCb?: (seed: number) => void;

  private readonly snapshotListeners = new Set<HudSnapshotListener>();
  private readonly eventListeners = new Set<GameEngineEventListener>();

  private initialized = false;
  private disposed = false;
  private audioCreateCount = 0;
  private audioInitCount = 0;
  private saveManagerCreateCount = 0;
  private snapshotEmitCount = 0;
  private lastSnapshotEmitMs = -Infinity;
  private lastPublishedSnapshot: HudSnapshot | null = null;

  private saveManager: SaveManager | null = null;
  private audio: SoundEngine | null = null;
  private inputController: InputController | null = null;
  private input: Readonly<InputState> | null = null;
  private pools: EntityPools | null = null;

  private state: InternalSimulationState | null = null;
  private bestRecord: BestRecord | null = null;
  private stationData: StationData | null = null;
  private activePalette: ActiveBiomePalette | null = null;
  private snowParticles: MarineSnowParticle[] = [];
  private shopReturnMode: 'title' | 'gameover' = 'title';
  private lastRunSummary: RunSummarySnapshot | null = null;

  private boss?: Leviathan;
  private route = 0;
  private form = 0;
  private shield = false;
  private echoDelay = 0;
  private turbo = 0;
  private gateY = -1;
  private gateOpen = false;
  private nextGate = 0;
  private viewW = 1280;
  private viewH = 720;

  // Pre-allocated mutable wrapper returned as read-only CanvasRenderFrameState (zero per-frame GC).
  private renderFrameCache: {
    boss?: Leviathan;
    form?: number;
    tint?: string;
    zone?: number;
    gateY?: number;
    gateOpen?: boolean;
    phase?: number;
    shield?: boolean;
    mode: GameMode;
    time: number;
    trauma: number;
    lives: number;
    invulnTimer: number;
    pendingGameOver: boolean;
    defeatTimer: number;
    player: PlayerState;
    slices: WorldSlice[];
    currents: CurrentEntity[];
    gapBeacon: GapBeaconState;
    plankton: PlanktonEntity[];
    hazards: HazardEntity[];
    palette: ActiveBiomePalette;
    snowParticles: MarineSnowParticle[];
    pulses: readonly PulseWaveEntry[];
    particles: EntityPools['particles']['items'];
    floatingTexts: EntityPools['texts']['items'];
    input: { charging: boolean; chargeRatio: number };
    energy: number;
    stealthStreak: number;
    timeSincePulse: number;
  } | null = null;

  constructor(options: GameEngineOptions = {}) {
    this.nowFn = options.now ?? (() => Date.now());
    this.randomFn = options.random ?? Math.random;
    this.snapshotThrottleMs =
      typeof options.snapshotThrottleMs === 'number' && options.snapshotThrottleMs >= 0
        ? options.snapshotThrottleMs
        : DEFAULT_SNAPSHOT_THROTTLE_MS;
    this.createSaveManagerFn = options.createSaveManager ?? ((opts) => new SaveManager(opts));
    this.createSoundEngineFn = options.createSoundEngine ?? ((opts) => new SoundEngine(opts));
    this.onModeChangeCb = options.onModeChange;
    this.onSeedChangeCb = options.onSeedChange;

    if (typeof options.onSnapshot === 'function') {
      this.snapshotListeners.add(options.onSnapshot);
    }
    if (typeof options.onEvent === 'function') {
      this.eventListeners.add(options.onEvent);
    }
  }

  /**
   * Initializes simulation state, object pools, SaveManager, SoundEngine, and InputController.
   * Idempotent if already initialized; returns false if already disposed.
   */
  initialize(initOptions: GameEngineInitOptions = {}): boolean {
    if (this.disposed) return false;
    if (this.initialized) return true;

    this.viewW =
      typeof initOptions.viewW === 'number' && initOptions.viewW > 0 ? initOptions.viewW : 1280;
    this.viewH =
      typeof initOptions.viewH === 'number' && initOptions.viewH > 0 ? initOptions.viewH : 720;

    // Zero-GC entity pools
    this.pools = createEntityPools();

    // Centralized versioned persistence
    this.saveManager = this.createSaveManagerFn();
    this.saveManagerCreateCount++;
    const initialProfile = this.saveManager.getProfile();

    // Procedural Web Audio engine
    const sm = this.saveManager;
    this.audio = this.createSoundEngineFn({
      initialMuted: sm.getMuted(),
      onMuteChange: (muted) => sm.setMuted(muted),
      storage: null
    });
    this.audioCreateCount++;

    this.bestRecord = {
      depth: initialProfile.progress.bestDepth,
      score: initialProfile.progress.bestScore
    };
    this.stationData = {
      bank: initialProfile.progress.planktonBank,
      upgrades: { ...initialProfile.upgrades }
    };
    this.shopReturnMode = 'title';
    this.lastRunSummary = null;
    this.snowParticles = [];

    this.activePalette = {
      bgTop: [BIOMES[0].bgTop[0], BIOMES[0].bgTop[1], BIOMES[0].bgTop[2]],
      bgBottom: [BIOMES[0].bgBottom[0], BIOMES[0].bgBottom[1], BIOMES[0].bgBottom[2]],
      wall: [BIOMES[0].wallColor[0], BIOMES[0].wallColor[1], BIOMES[0].wallColor[2]],
      accent: [BIOMES[0].accentColor[0], BIOMES[0].accentColor[1], BIOMES[0].accentColor[2]],
      hazard: [BIOMES[0].hazardColor[0], BIOMES[0].hazardColor[1], BIOMES[0].hazardColor[2]],
      current: [BIOMES[0].currentColor[0], BIOMES[0].currentColor[1], BIOMES[0].currentColor[2]]
    };

    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    this.state = {
      mode: 'title',
      time: 0,
      runTime: 0,
      depthMeters: 0,
      bonusPoints: 0,
      planktonCount: 0,
      stealthStreak: 1,
      timeSincePulse: 10,
      biomeIdx: 0,
      lastAnnouncedBiome: 0,
      biomeToastTimer: 0,
      biomeToastDepthLabel: '500 METERS',
      biomeToastName: BIOMES[1].name,
      tutorialTimer: 0,
      lives: mods.maxLives,
      energy: CONFIG.MAX_ENERGY,
      energyGhost: CONFIG.MAX_ENERGY,
      invulnTimer: 0,
      hitstopTimer: 0,
      defeatTimer: 0,
      pendingGameOver: false,
      trauma: 0,
      titlePulseTimer: 1.1,
      runSeed: 0,
      worldRng: createSeededRng(0),
      player: createPlayerState(this.viewW * 0.5, this.viewH * 0.2),
      slices: [],
      nextSliceY: 0,
      lastCenterX: this.viewW * 0.5,
      sliceCounter: 0,
      hazards: [],
      plankton: [],
      currents: [],
      gapBeacon: { x: 0, y: 0, reveal: 0 }
    };

    this.inputController = new InputController({
      getMode: () => (this.state ? this.state.mode : 'title'),
      onPulse: (chargeRatio) => this.emitPlayerPulse(chargeRatio),
      onChargeChange: (charging, chargeRatio) => this.audio?.updateChargeHum(charging, chargeRatio),
      onUserGesture: () => this.ensureAudioUnlocked(),
      onToggleMute: () => {
        this.toggleMute(false);
      },
      onTogglePause: () => {
        if (!this.state) return;
        if (this.state.mode === 'playing') this.pause();
        else if (this.state.mode === 'paused') this.resume();
      },
      onRestart: () => this.startDive(),
      onStartDive: () => this.startDive(),
      onCloseShop: () => this.closeResearchStation()
    });
    this.input = this.inputController.getState();

    this.renderFrameCache = {
      mode: this.state.mode,
      time: this.state.time,
      trauma: this.state.trauma,
      lives: this.state.lives,
      invulnTimer: this.state.invulnTimer,
      pendingGameOver: this.state.pendingGameOver,
      defeatTimer: this.state.defeatTimer,
      player: this.state.player,
      slices: this.state.slices,
      currents: this.state.currents,
      gapBeacon: this.state.gapBeacon,
      plankton: this.state.plankton,
      hazards: this.state.hazards,
      palette: this.activePalette,
      snowParticles: this.snowParticles,
      pulses: this.pools.pulses.items,
      particles: this.pools.particles.items,
      floatingTexts: this.pools.texts.items,
      input: { charging: false, chargeRatio: 0 },
      energy: this.state.energy,
      stealthStreak: this.state.stealthStreak,
      timeSincePulse: this.state.timeSincePulse
    };

    this.initialized = true;
    this.resize(this.viewW, this.viewH);

    if (initOptions.autostart) {
      this.startDive(false, initOptions.customSeed ?? null);
    } else {
      this.publishSnapshot(true);
    }

    return true;
  }

  isInitialized(): boolean {
    return this.initialized && !this.disposed;
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  getInputController(): InputController | null {
    return this.inputController;
  }

  getAudio(): SoundEngine | null {
    return this.audio;
  }

  getSaveManager(): SaveManager | null {
    return this.saveManager;
  }

  getRunSeed(): number {
    return this.state ? this.state.runSeed : 0;
  }

  getMode(): GameMode {
    return this.state ? this.state.mode : 'title';
  }

  getViewport(): { readonly width: number; readonly height: number } {
    return { width: this.viewW, height: this.viewH };
  }

  /**
   * Updates logical viewport dimensions, clamping player and tunnel corridor bounds
   * and re-seeding marine snow particles.
   */
  resize(width: number, height: number): void {
    const safeW = Number.isFinite(width) && width > 0 ? width : 1280;
    const safeH = Number.isFinite(height) && height > 0 ? height : 720;
    this.viewW = safeW;
    this.viewH = safeH;

    if (!this.state) return;

    if (this.state.mode === 'title') {
      this.state.player.x = this.viewW * 0.5;
      this.state.player.y = this.viewH * 0.2;
    } else {
      this.state.player.x = AmphiberCore.clamp(this.state.player.x, 24, this.viewW - 24);
      this.state.player.y = AmphiberCore.clamp(this.state.player.y, this.viewH * 0.14, this.viewH * 0.8);
      for (let i = 0; i < this.state.slices.length; i++) {
        const s = this.state.slices[i];
        const half = Math.min(s.gapWidth * 0.5, this.viewW * 0.36);
        s.centerX = AmphiberCore.clamp(s.centerX, half + 28, this.viewW - half - 28);
        s.leftX = s.centerX - half;
        s.rightX = s.centerX + half;
      }
    }

    this.initMarineSnow();
  }

  ensureAudioUnlocked(): boolean {
    if (!this.audio) return false;
    const wasUnlocked = this.audio.unlocked;
    const ok = this.audio.init();
    if (!wasUnlocked && ok && this.audio.unlocked) {
      this.audioInitCount++;
    }
    return ok;
  }

  toggleMute(fromUserGesture = true): boolean {
    if (!this.audio || this.disposed) return false;
    if (fromUserGesture) {
      this.ensureAudioUnlocked();
    }
    this.audio.setMuted(!this.audio.muted);
    this.publishSnapshot(true);
    return this.audio.muted;
  }

  setMuted(muted: boolean, fromUserGesture = false): boolean {
    if (!this.audio || this.disposed) return false;
    if (fromUserGesture) {
      this.ensureAudioUnlocked();
    }
    this.audio.setMuted(muted);
    this.publishSnapshot(true);
    return this.audio.muted;
  }

  /**
   * Starts a fresh dive with either an explicit deterministic seed or a generated run seed.
   */
  startDive(fromUserGesture = true, customSeed: number | null = null): void {
    if (
      !this.initialized ||
      this.disposed ||
      !this.state ||
      !this.stationData ||
      !this.saveManager ||
      !this.audio
    ) {
      return;
    }

    this.saveManager.flush();
    if (fromUserGesture) {
      this.ensureAudioUnlocked();
    }
    this.clearInputs();
    this.boss = undefined;
    this.route = profile.route;
    this.form = profile.form;
    this.shield = this.form === 1;
    this.echoDelay = this.turbo = 0;
    this.gateY = -1;
    this.gateOpen = false;
    profile.discovered |= 1;
    saveProfile();
    this.resetWorld(customSeed ?? routeSeed(this.route));

    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    this.setMode('playing');
    if (fromUserGesture) {
      this.audio.setAmbientActive(true, 0);
    }

    // Free welcoming opening echo pulse scaled with Sonar Power
    this.spawnPulseWave(
      this.state.player.x,
      this.state.player.y,
      Math.min(this.viewW, this.viewH) * 0.44 * mods.sonarRadiusMult,
      310 * (1 + (mods.sonarRadiusMult - 1) * 0.45),
      3.1 * mods.sonarRevealMult,
      false,
      false,
      [72, 240, 255]
    );
    const sample = this.sampleTunnelAtY(this.state.player.y + 195);
    this.state.gapBeacon.x = sample.centerX;
    this.state.gapBeacon.y = this.state.player.y + 195;
    this.state.gapBeacon.reveal = 1.8;
    if (fromUserGesture) {
      this.audio.playSonarPing(0);
    }
    this.publishSnapshot(true);
  }

  /**
   * Pauses an active dive cleanly, flushing deferred saves and silencing ambient audio.
   */
  pause(): void {
    if (!this.initialized || this.disposed || !this.state || !this.saveManager || !this.audio) {
      return;
    }
    if (this.state.mode !== 'playing' || this.state.pendingGameOver) return;

    this.saveManager.flush();
    this.clearInputs();
    const biome = BIOMES[this.state.biomeIdx];
    const depthInt = Math.floor(this.state.depthMeters);
    this.setMode('paused');
    this.audio.setAmbientActive(false, this.state.biomeIdx);
    this.emitEvent({
      type: 'pause',
      depth: depthInt,
      biomeId: biome.id,
      biomeName: biome.name
    });
  }

  /**
   * Resumes a paused dive cleanly.
   */
  resume(): void {
    if (!this.initialized || this.disposed || !this.state || !this.audio) return;
    if (this.state.mode !== 'paused') return;

    this.clearInputs();
    const biome = BIOMES[this.state.biomeIdx];
    this.setMode('playing');
    this.audio.setAmbientActive(true, this.state.biomeIdx);
    this.emitEvent({
      type: 'resume',
      depth: Math.floor(this.state.depthMeters),
      biomeId: biome.id,
      biomeName: biome.name
    });
  }

  /**
   * Returns cleanly to the title screen showcase, flushing pending saves and clearing
   * all transient dive entities, object pools, and combat/defeat state so the reused
   * render-state cache never exposes stale entities or active hit/defeat timers.
   */
  returnToTitle(): void {
    if (
      !this.initialized ||
      this.disposed ||
      !this.state ||
      !this.stationData ||
      !this.activePalette ||
      !this.pools ||
      !this.saveManager ||
      !this.audio
    ) {
      return;
    }
    this.saveManager.flush();
    this.boss = undefined;
    this.clearInputs();

    // Clear all transient world entities and pooled effects so no stale entities linger on title
    this.state.slices.length = 0;
    this.state.hazards.length = 0;
    this.state.plankton.length = 0;
    this.state.currents.length = 0;
    this.pools.resetAll();

    // Clear transient combat/defeat/toast timers and restore title presentation state
    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    this.state.tutorialTimer = 0;
    this.state.biomeToastTimer = 0;
    this.state.pendingGameOver = false;
    this.state.defeatTimer = 0;
    this.state.hitstopTimer = 0;
    this.state.invulnTimer = 0;
    this.state.trauma = 0;
    this.state.stealthStreak = 1;
    this.state.lives = mods.maxLives;
    this.state.energy = CONFIG.MAX_ENERGY;
    this.state.energyGhost = CONFIG.MAX_ENERGY;
    this.state.biomeIdx = 0;
    this.state.gapBeacon.reveal = 0;
    this.state.titlePulseTimer = 1.1;

    this.state.player.x = this.viewW * 0.5;
    this.state.player.y = this.viewH * 0.2;
    this.state.player.vx = 0;
    this.state.player.vy = 0;
    this.state.player.angle = Math.PI * 0.5;
    this.state.player.squashX = 1;
    this.state.player.squashY = 1;
    this.state.player.hitFlash = 0;

    for (let c = 0; c < 3; c++) {
      this.activePalette.bgTop[c] = BIOMES[0].bgTop[c];
      this.activePalette.bgBottom[c] = BIOMES[0].bgBottom[c];
      this.activePalette.wall[c] = BIOMES[0].wallColor[c];
      this.activePalette.accent[c] = BIOMES[0].accentColor[c];
      this.activePalette.hazard[c] = BIOMES[0].hazardColor[c];
      this.activePalette.current[c] = BIOMES[0].currentColor[c];
    }

    this.setMode('title');
    this.audio.setAmbientActive(false, 0);
  }

  /**
   * Completes the current run, persists records via SaveManager, and transitions to Game Over.
   * Guarded to run only while in active `'playing'` mode so `runComplete` never fires twice.
   */
  endRun(): void {
    if (
      !this.initialized ||
      this.disposed ||
      !this.state ||
      !this.bestRecord ||
      !this.stationData ||
      !this.saveManager ||
      !this.audio
    ) {
      return;
    }
    if (this.state.mode !== 'playing') {
      return;
    }

    this.clearInputs();
    this.state.pendingGameOver = false;
    this.state.defeatTimer = 0;

    const finalDepth = Math.round(this.state.depthMeters);
    const finalScore = finalDepth + this.state.bonusPoints;
    const won =
      this.route === 1
        ? this.boss?.health === 0
        : goalReached(this.route, this.state.depthMeters, this.state.runTime, this.state.planktonCount);
    const reward = settle(
      profile,
      this.route,
      this.state.runSeed,
      finalDepth,
      finalScore,
      this.state.planktonCount,
      won
    );
    if (reward.points > 0) this.stationData.bank = this.saveManager.addPlankton(reward.points);
    saveProfile();
    let isNewBest = false;
    if (this.route === 0) {
      const result = this.saveManager.recordRunResult(finalDepth, finalScore);
      isNewBest = result.isNewBestDepth && finalDepth > 0;
      this.bestRecord.depth = result.profile.progress.bestDepth;
      this.bestRecord.score = result.profile.progress.bestScore;
    }

    const biome = BIOMES[this.state.biomeIdx];
    this.lastRunSummary = {
      reward,
      depth: finalDepth,
      score: finalScore,
      bestDepth: this.bestRecord.depth,
      isNewBestDepth: isNewBest,
      planktonCount: this.state.planktonCount,
      bonusPoints: this.state.bonusPoints,
      biomeId: biome.id,
      biomeName: this.boss ? 'Corazón Abisal' : biome.name
    };

    this.state.tutorialTimer = 0;
    this.state.biomeToastTimer = 0;
    this.setMode('gameover');
    this.audio.setAmbientActive(false, this.state.biomeIdx);

    this.emitEvent({
      type: 'runComplete',
      depth: finalDepth,
      score: finalScore,
      bestDepth: this.bestRecord.depth,
      isNewBestDepth: isNewBest,
      planktonCount: this.state.planktonCount,
      bonusPoints: this.state.bonusPoints,
      planktonBank: this.stationData.bank,
      biomeId: biome.id,
      biomeName: biome.name
    });
  }

  openResearchStation(returnMode: 'title' | 'gameover' = 'title'): void {
    if (!this.initialized || this.disposed || !this.audio) return;
    this.shopReturnMode = returnMode === 'gameover' ? 'gameover' : 'title';
    this.clearInputs();
    this.setMode('shop');
    this.audio.setAmbientActive(false, 0);
  }

  closeResearchStation(): void {
    if (!this.initialized || this.disposed) return;
    if (this.shopReturnMode === 'gameover') {
      this.setMode('gameover');
    } else {
      this.setMode('title');
    }
  }

  buyUpgrade(upgradeId: UpgradeId): boolean {
    if (!this.initialized || this.disposed || !this.stationData || !this.saveManager || !this.audio) {
      return false;
    }
    this.ensureAudioUnlocked();
    const res = AmphiberCore.purchaseUpgrade(
      this.stationData.bank,
      this.stationData.upgrades,
      upgradeId
    );
    if (!res.purchased) {
      this.audio.playEmptyClick();
      return false;
    }

    const updatedProfile = this.saveManager.applyUpgradePurchase(res.bank, res.upgrades);
    this.stationData.bank = updatedProfile.progress.planktonBank;
    this.stationData.upgrades = { ...updatedProfile.upgrades };
    this.audio.playUpgrade();

    this.emitEvent({
      type: 'upgradePurchased',
      upgradeId,
      newLevel: this.stationData.upgrades[upgradeId],
      planktonBank: this.stationData.bank
    });
    this.publishSnapshot(true);
    return true;
  }

  /**
   * Advances simulation by `rawDt` seconds (clamped via `AmphiberCore.clampDt`).
   */
  update(rawDt: number): void {
    if (
      !this.initialized ||
      this.disposed ||
      !this.state ||
      !this.stationData ||
      !this.activePalette ||
      !this.pools ||
      !this.inputController ||
      !this.input ||
      !this.audio ||
      !this.saveManager
    ) {
      return;
    }

    const state = this.state;
    // Pause must completely freeze simulation updates, including elapsed animation time.
    if (state.mode === 'paused') {
      return;
    }

    const dt = AmphiberCore.clampDt(rawDt);
    state.time += dt;

    // Always animate marine snow softly in title & playing
    if (state.mode === 'title' || state.mode === 'playing') {
      const snowScroll =
        state.mode === 'playing' ? AmphiberCore.getDifficulty(state.depthMeters).scrollSpeed * 0.28 : 24;
      for (let i = 0; i < this.snowParticles.length; i++) {
        const s = this.snowParticles[i];
        s.y -= (s.speed + snowScroll) * dt;
        s.x += Math.sin(state.time * 0.9 + s.phase) * s.drift * dt;
        if (s.y < -8) {
          s.y = this.viewH + 8;
          s.x = this.randomFn() * this.viewW;
        }
        if (s.x < -8) s.x = this.viewW + 8;
        if (s.x > this.viewW + 8) s.x = -8;
      }
    }

    // Title screen ambient showcase (creature gently swimming above the title lockup)
    if (state.mode === 'title') {
      const targetX = this.viewW * 0.5 + Math.sin(state.time * 0.85) * Math.min(95, this.viewW * 0.14);
      const targetY = this.viewH * 0.2 + Math.cos(state.time * 1.2) * 14;
      state.player.x = AmphiberCore.lerp(state.player.x, targetX, 1 - Math.exp(-3 * dt));
      state.player.y = AmphiberCore.lerp(state.player.y, targetY, 1 - Math.exp(-3 * dt));
      state.player.angle = Math.PI * 0.5 - Math.cos(state.time * 0.85) * 0.38;
      state.titlePulseTimer -= dt;
      if (state.titlePulseTimer <= 0) {
        state.titlePulseTimer = 3.1;
        this.spawnPulseWave(
          state.player.x,
          state.player.y,
          Math.min(this.viewW, this.viewH) * 0.44,
          210,
          2.4,
          false,
          false,
          [72, 240, 255]
        );
      }
      this.pools.pulses.update(dt);
      this.pools.particles.update(dt, 28);
      this.pools.texts.update(dt);
      return;
    }

    if (state.mode !== 'playing') {
      return;
    }

    // Real-time decay for shake & hit flash even during hitstop
    state.trauma = Math.max(0, state.trauma - dt * 2.1);
    state.player.hitFlash = Math.max(0, state.player.hitFlash - dt);

    if (state.hitstopTimer > 0) {
      state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
      this.pools.particles.update(dt, 0);
      this.pools.texts.update(dt);
      return;
    }

    // Brief dramatic beat after final hit before Game Over modal
    if (state.pendingGameOver) {
      state.defeatTimer -= dt;
      this.pools.particles.update(dt, 40);
      this.pools.texts.update(dt);
      this.pools.pulses.update(dt);
      if (state.defeatTimer <= 0) {
        this.endRun();
      }
      return;
    }

    state.runTime += dt;
    this.turbo = Math.max(0, this.turbo - dt);
    if (this.echoDelay > 0 && (this.echoDelay -= dt) <= 0) {
      this.spawnPulseWave(
        state.player.x,
        state.player.y,
        Math.max(310, Math.min(this.viewW, this.viewH) * 0.65),
        420,
        5,
        true,
        false,
        [118, 214, 255]
      );
    }
    state.timeSincePulse += dt;
    if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt);

    // 3-second in-game tutorial fade
    let discreteUiTransition = false;
    if (state.tutorialTimer > 0) {
      state.tutorialTimer -= dt;
      if (state.tutorialTimer <= 0) {
        state.tutorialTimer = 0;
        discreteUiTransition = true;
      }
    }

    // Biome toast fade
    if (state.biomeToastTimer > 0) {
      state.biomeToastTimer -= dt;
      if (state.biomeToastTimer <= 0) {
        state.biomeToastTimer = 0;
        discreteUiTransition = true;
      }
    }

    // Energy regeneration & ghost bar smoothing
    state.energy = AmphiberCore.regenerateEnergy(
      state.energy,
      this.route === 4 ? dt * 0.5 : dt,
      this.stationData.upgrades
    );
    if (state.energyGhost > state.energy) {
      state.energyGhost = Math.max(state.energy, state.energyGhost - 28 * dt);
    } else {
      state.energyGhost = state.energy;
    }

    // Handle charge timer (pointer hold or spacebar hold)
    this.inputController.step(dt, state.energy);

    // Scroll speed & depth progression
    const diff = AmphiberCore.getDifficulty(state.depthMeters);
    const pace = this.route === 1 ? 0.44 : this.route === 3 ? 0.55 : 1;
    const scrollDy = this.boss ? 0 : diff.scrollSpeed * dt * pace * (this.turbo > 0 ? 1.55 : 1);
    state.depthMeters += scrollDy / CONFIG.PIXELS_PER_METER;

    // Check biome transition every 500m
    if (
      this.route === 1 &&
      goalReached(this.route, state.depthMeters, state.runTime, state.planktonCount)
    ) {
      if (!this.boss) {
        state.depthMeters = 3000;
        this.boss = new Leviathan();
        state.hazards.length = state.currents.length = state.plankton.length = 0;
        this.gateY = -1;
        state.energy = 100;
        state.biomeToastName = 'Corazón Abisal';
        state.biomeToastDepthLabel = '3000 m';
        state.biomeToastTimer = 1.5;
      }
      if (this.boss.health === 0) {
        this.endRun();
        return;
      }
      if (this.boss.advance(dt, state.player.x)) this.hurtPlayer(0, -1);
      state.energy = Math.min(100, state.energy + dt * 7);
    } else if (goalReached(this.route, state.depthMeters, state.runTime, state.planktonCount)) {
      this.endRun();
      return;
    }
    const currentBiomeIdx = this.boss ? 5 : AmphiberCore.getBiomeIndex(state.depthMeters);
    if (currentBiomeIdx !== state.biomeIdx) {
      state.biomeIdx = currentBiomeIdx;
      this.shield = this.form === 1;
      this.gateY = -1;
      this.nextGate = state.depthMeters + 25;
      profile.discovered |= 1 << currentBiomeIdx;
      saveProfile();
      if (this.route === 1)
        state.lives = Math.min(
          state.lives + 1,
          AmphiberCore.getUpgradeModifiers(this.stationData.upgrades).maxLives
        );
      const b = BIOMES[currentBiomeIdx];
      this.audio.setAmbientActive(true, currentBiomeIdx);
      const milestone =
        Math.floor(state.depthMeters / CONFIG.BIOME_INTERVAL_METERS) * CONFIG.BIOME_INTERVAL_METERS;
      state.biomeToastDepthLabel = `${milestone} m · ${hints[currentBiomeIdx]}`;
      state.biomeToastName = b.name;
      state.biomeToastTimer = 2.8;

      this.emitEvent({
        type: 'biomeTransition',
        biomeId: b.id,
        biomeName: b.name,
        biomeIndex: currentBiomeIdx,
        depth: Math.floor(state.depthMeters),
        milestoneMeters: milestone
      });
      this.publishSnapshot(true);
    }

    // Smoothly interpolate visual biome palette
    const targetBiome = BIOMES[state.biomeIdx];
    const palRate = 1 - Math.exp(-1.5 * dt);
    for (let c = 0; c < 3; c++) {
      this.activePalette.bgTop[c] = AmphiberCore.lerp(
        this.activePalette.bgTop[c],
        targetBiome.bgTop[c],
        palRate
      );
      this.activePalette.bgBottom[c] = AmphiberCore.lerp(
        this.activePalette.bgBottom[c],
        targetBiome.bgBottom[c],
        palRate
      );
      this.activePalette.wall[c] = AmphiberCore.lerp(
        this.activePalette.wall[c],
        targetBiome.wallColor[c],
        palRate
      );
      this.activePalette.accent[c] = AmphiberCore.lerp(
        this.activePalette.accent[c],
        targetBiome.accentColor[c],
        palRate
      );
      this.activePalette.hazard[c] = AmphiberCore.lerp(
        this.activePalette.hazard[c],
        targetBiome.hazardColor[c],
        palRate
      );
      this.activePalette.current[c] = AmphiberCore.lerp(
        this.activePalette.current[c],
        targetBiome.currentColor[c],
        palRate
      );
    }

    // Player Movement (fluid underwater inertia: keyboard + pointer)
    const { kx, ky } = this.inputController.getKeyboardAxes();

    let currentForceX = 0;
    for (let i = 0; i < state.currents.length; i++) {
      const cur = state.currents[i];
      if (state.player.y >= cur.y && state.player.y <= cur.y + cur.height) {
        currentForceX += cur.forceX;
      }
    }

    // Phase follows simulation time, so pausing cannot advance a thermal cycle.
    if (state.biomeIdx === 0) currentForceX *= 0.45;
    if (state.biomeIdx === 1) currentForceX += Math.sin(state.runTime * 2) * 150;
    if (state.biomeIdx === 2 && Math.sin(state.runTime * 2) > 0.55) state.player.vy -= dt * 640;
    if (state.biomeIdx === 5 && !this.boss) {
      if (this.gateY < 0 && state.depthMeters >= this.nextGate) {
        this.gateY = this.viewH + 60;
        this.gateOpen = false;
      }
      if (this.gateY >= 0) {
        this.gateY -= scrollDy;
        if (this.gateY <= state.player.y + 10) {
          if (!this.gateOpen) this.hurtPlayer(0, -1);
          this.gateY = -1;
          this.nextGate = state.depthMeters + 65;
        }
      }
    }
    const moved = stepPlayerMovement(
      state.player,
      {
        acceleration: this.form === 2 ? 1.32 : 1,
        kx,
        ky,
        pointerActive: this.input.pointerActive,
        pointerIsTouch: this.input.pointerIsTouch,
        pointerX: this.input.pointerX,
        pointerY: this.input.pointerY,
        currentForceX,
        viewW: this.viewW,
        viewH: this.viewH
      },
      dt
    );
    state.player.x = moved.x;
    state.player.y = moved.y;
    state.player.vx = moved.vx;
    state.player.vy = moved.vy;
    state.player.angle = moved.angle;
    state.player.squashX = moved.squashX;
    state.player.squashY = moved.squashY;

    // Creature luminous trail particles
    state.player.trailTimer -= dt;
    if (state.player.trailTimer <= 0) {
      state.player.trailTimer = 0.036;
      this.pools.particles.spawn(
        state.player.x + (this.randomFn() - 0.5) * 6,
        state.player.y - 6,
        (this.randomFn() - 0.5) * 18 - state.player.vx * 0.08,
        -55 - this.randomFn() * 25,
        1.6 + this.randomFn() * 1.4,
        0.55 + this.randomFn() * 0.25,
        this.activePalette.accent,
        0.96
      );
    }

    // Scroll tunnel slices upward (world scrolls past descending player)
    for (let i = 0; i < state.slices.length; i++) {
      const s = state.slices[i];
      s.y -= scrollDy;
      if (s.revealLeft > 0) s.revealLeft = Math.max(0, s.revealLeft - dt / s.revealMaxDur);
      if (s.revealRight > 0) s.revealRight = Math.max(0, s.revealRight - dt / s.revealMaxDur);
    }
    state.nextSliceY -= scrollDy;

    // Cull off-screen top slices and generate new bottom slices
    while (state.slices.length > 0 && state.slices[0].y < -CONFIG.SLICE_HEIGHT * 3) {
      state.slices.shift();
    }
    while (state.nextSliceY < this.viewH + CONFIG.SLICE_HEIGHT * 5) {
      this.appendWorldSlice(true);
    }

    // Update safe gap beacon
    if (state.gapBeacon.reveal > 0) {
      state.gapBeacon.y -= scrollDy * 0.45;
      const samp = this.sampleTunnelAtY(
        AmphiberCore.clamp(state.gapBeacon.y, this.viewH * 0.45, this.viewH - 36)
      );
      state.gapBeacon.x = AmphiberCore.lerp(state.gapBeacon.x, samp.centerX, 1 - Math.exp(-6 * dt));
      state.gapBeacon.reveal = Math.max(0, state.gapBeacon.reveal - dt);
    }

    // Wall Collision Check
    const tunnelAtPlayer = this.sampleTunnelAtY(state.player.y);
    const wallHit = checkTunnelWallCollision(
      state.player.x,
      tunnelAtPlayer.leftX,
      tunnelAtPlayer.rightX,
      CONFIG.PLAYER_RADIUS
    );
    if (wallHit.hit && !this.boss) {
      state.player.x = wallHit.clampedX;
      for (let i = 0; i < state.slices.length; i++) {
        if (Math.abs(state.slices[i].y - state.player.y) < 110) {
          if (wallHit.side === 'left') {
            state.slices[i].revealLeft = Math.max(state.slices[i].revealLeft, 0.85);
          } else {
            state.slices[i].revealRight = Math.max(state.slices[i].revealRight, 0.85);
          }
        }
      }
      this.hurtPlayer(wallHit.knockX, 0);
    }

    // Update Currents
    for (let i = state.currents.length - 1; i >= 0; i--) {
      const c = state.currents[i];
      c.y -= scrollDy;
      c.phase += dt * (c.forceX > 0 ? 3.2 : -3.2);
      if (c.reveal > 0) c.reveal = Math.max(0, c.reveal - dt * 0.36);
      if (c.y + c.height < -60) {
        state.currents.splice(i, 1);
      }
    }

    // Update Plankton & Pickup
    for (let i = state.plankton.length - 1; i >= 0; i--) {
      const p = state.plankton[i];
      p.y -= scrollDy;
      p.phase += dt * 3.1;
      if (p.reveal > 0) p.reveal = Math.max(0, p.reveal - dt * 0.34);

      const dist = Math.hypot(p.x - state.player.x, p.y - state.player.y);
      if (this.form === 2 && dist < 85) {
        p.x += (state.player.x - p.x) * dt * 6;
        p.y += (state.player.y - p.y) * dt * 6;
      }
      if (!p.collected && dist < CONFIG.PLAYER_RADIUS + 18) {
        p.collected = true;
        state.planktonCount++;
        if (
          this.route === 1 &&
          state.planktonCount % 5 === 0 &&
          state.lives < AmphiberCore.getUpgradeModifiers(this.stationData.upgrades).maxLives
        ) {
          state.lives++;
          this.pools.texts.spawn(p.x, p.y - 38, '+1 vida', '#78ffbd');
        }
        const reward = AmphiberCore.computePlanktonReward(
          state.energy,
          state.timeSincePulse,
          state.stealthStreak,
          this.stationData.upgrades
        );
        state.energy = reward.nextEnergy;
        state.stealthStreak = reward.nextStreak;
        state.bonusPoints += reward.points;
        this.stationData.bank = this.saveManager.addPlankton(reward.points);

        const label = reward.isStealth
          ? `+${reward.points} SIGILO ×${reward.nextStreak}`
          : `+${reward.points}`;
        this.pools.texts.spawn(p.x, p.y - 10, label, reward.isStealth ? '#ffd970' : '#5effc2');

        for (let k = 0; k < 10; k++) {
          const ang = this.randomFn() * Math.PI * 2;
          const spd = 40 + this.randomFn() * 90;
          this.pools.particles.spawn(
            p.x,
            p.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            2.0,
            0.48,
            [255, 217, 112],
            0.92
          );
        }
        this.audio.playPlankton(reward.nextStreak);
      }

      if (p.collected || p.y < -40) {
        state.plankton.splice(i, 1);
      }
    }

    // Update Sound-Reactive Hazards
    for (let i = state.hazards.length - 1; i >= 0; i--) {
      const h = state.hazards[i];
      h.y -= scrollDy;
      h.phase += dt * 2.6;
      if (h.reveal > 0) h.reveal = Math.max(0, h.reveal - dt / (h.revealDur || 2.8));

      if (h.type === 'jellyfish') {
        if (h.species) {
          h.telegraph = Math.max(0, h.telegraph - dt);
          h.exposed = Math.max(0, (h.exposed ?? 0) - dt);
          if (h.telegraph === 0) h.alert = Math.max(0, h.alert - dt);
          const expanded = h.alert > 0 && h.telegraph === 0;
          const target = h.species === 'squid' ? 16 : expanded ? (h.species === 'puffer' ? 32 : 27) : 12;
          h.radius = AmphiberCore.lerp(h.radius, target, 1 - Math.exp(-10 * dt));
          h.x += Math.sin(h.phase) * dt * (h.species === 'urchin' ? 0 : 16);
        } else {
          h.targetY -= scrollDy;
          if (h.telegraph > 0) {
            h.telegraph -= dt;
          } else if (h.alert > 0) {
            h.alert = Math.max(0, h.alert - dt * 0.24);
            const dx = h.targetX - h.x;
            const dy = h.targetY - h.y;
            const d = Math.hypot(dx, dy);
            if (d > 10) {
              const pulseThrust = 0.65 + 0.55 * Math.max(0, Math.sin(h.phase * 2.2));
              const spd = (88 + diff.narrowFactor * 42) * h.agitation * pulseThrust;
              h.vx = AmphiberCore.lerp(h.vx, (dx / d) * spd, 1 - Math.exp(-3.5 * dt));
              h.vy = AmphiberCore.lerp(h.vy, (dy / d) * spd, 1 - Math.exp(-3.5 * dt));
            }
          } else {
            h.vx = AmphiberCore.lerp(h.vx, Math.sin(h.phase * 0.7) * 18, 1 - Math.exp(-2 * dt));
            h.vy = AmphiberCore.lerp(h.vy, Math.cos(h.phase * 0.5) * 12, 1 - Math.exp(-2 * dt));
          }
          h.x += h.vx * dt;
          h.y += h.vy * dt;
        }
      } else if (h.type === 'sleeper') {
        if (h.awake) {
          if (h.telegraph > 0) {
            h.telegraph -= dt;
            h.reveal = Math.max(h.reveal, 0.9);
            if (h.telegraph <= 0) {
              h.dashing = true;
              h.dashTimer = 1.45;
              h.vx = h.dashVx;
              h.vy = h.dashVy;
            }
          } else if (h.dashing) {
            h.dashTimer -= dt;
            h.x += h.vx * dt;
            h.y += h.vy * dt;
            h.reveal = Math.max(h.reveal, 0.75);
            if (h.dashTimer <= 0) {
              h.vx *= Math.exp(-4 * dt);
              h.vy *= Math.exp(-4 * dt);
            }
          }
        }
      } else if (h.type === 'coral') {
        if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - dt);
        if (h.triggered) {
          h.telegraph -= dt;
          h.reveal = 1;
          if (h.telegraph <= 0) {
            h.triggered = false;
            this.spawnPulseWave(
              h.x,
              h.y,
              Math.min(this.viewW, this.viewH) * 0.62,
              390,
              4.2,
              true,
              true,
              [255, 146, 108]
            );
            this.audio.playCoralScreech();
            for (let k = 0; k < 12; k++) {
              const ang = this.randomFn() * Math.PI * 2;
              this.pools.particles.spawn(
                h.x,
                h.y,
                Math.cos(ang) * 95,
                Math.sin(ang) * 95,
                2.2,
                0.5,
                [255, 146, 108],
                0.93
              );
            }
          }
        }
      }

      // Collision with Player
      const distToPlayer = Math.hypot(h.x - state.player.x, h.y - state.player.y);
      const hitDist = CONFIG.PLAYER_RADIUS + h.radius - 3;
      if (distToPlayer < hitDist) {
        h.reveal = 1;
        const nx = (state.player.x - h.x) / (distToPlayer || 1);
        const ny = (state.player.y - h.y) / (distToPlayer || 1);
        this.hurtPlayer(nx, ny);
      }

      if (h.y < -80 || h.y > this.viewH + 220) {
        state.hazards.splice(i, 1);
      }
    }

    // Update Active Sonar Pulses
    this.pools.pulses.update(dt, scrollDy * 0.55, this.boundApplyPulseToWorld);

    this.pools.particles.update(dt, scrollDy * 0.35);
    this.pools.texts.update(dt);

    this.publishSnapshot(discreteUiTransition);
  }

  /**
   * Returns a read-only frame state view for CanvasRenderer without per-frame allocations.
   *
   * Ownership & lifetime rules (Phase 0.3C):
   * - `GameEngine` is the sole owner of `renderFrameCache` and all referenced entity arrays.
   * - Valid synchronously throughout a single `CanvasRenderer.render(frame)` invocation.
   * - Array and object references are refreshed on every call (pointer sync only, zero allocations)
   *   so reused caches can never expose stale arrays or out-of-sync entity collections.
   * - Returns `null` before `initialize()` or after `dispose()`.
   */
  getRenderState(): CanvasRenderFrameState | null {
    if (
      !this.initialized ||
      this.disposed ||
      !this.state ||
      !this.renderFrameCache ||
      !this.input ||
      !this.activePalette ||
      !this.pools
    ) {
      return null;
    }
    const cache = this.renderFrameCache;
    cache.mode = this.state.mode;
    cache.boss = this.state.mode === 'playing' || this.state.mode === 'paused' ? this.boss : undefined;
    cache.form = this.state.mode === 'title' ? profile.form : this.form;
    cache.tint = coatings[profile.tint];
    cache.shield = this.shield;
    cache.zone = this.state.biomeIdx;
    cache.gateY = this.gateY;
    cache.gateOpen = this.gateOpen;
    cache.phase = this.state.runTime;
    cache.time = this.state.time;
    cache.trauma = this.state.trauma;
    cache.lives = this.state.lives;
    cache.invulnTimer = this.state.invulnTimer;
    cache.pendingGameOver = this.state.pendingGameOver;
    cache.defeatTimer = this.state.defeatTimer;
    cache.player = this.state.player;
    cache.slices = this.state.slices;
    cache.currents = this.state.currents;
    cache.gapBeacon = this.state.gapBeacon;
    cache.plankton = this.state.plankton;
    cache.hazards = this.state.hazards;
    cache.palette = this.activePalette;
    cache.snowParticles = this.snowParticles;
    cache.pulses = this.pools.pulses.items;
    cache.particles = this.pools.particles.items;
    cache.floatingTexts = this.pools.texts.items;
    cache.input.charging = this.input.charging;
    cache.input.chargeRatio = this.input.chargeRatio;
    cache.energy = this.state.energy;
    cache.stealthStreak = this.state.stealthStreak;
    cache.timeSincePulse = this.state.timeSincePulse;
    return cache;
  }

  /**
   * Builds a clean read-only UI snapshot representing current HUD & overlay display values.
   */
  getSnapshot(): HudSnapshot {
    if (!this.state || !this.stationData || !this.bestRecord) {
      return createDefaultHudSnapshot();
    }

    const depthInt = Math.floor(this.state.depthMeters);
    const biome = BIOMES[this.state.biomeIdx] || BIOMES[0];
    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    const energyInt = Math.round(this.state.energy);
    const energyGhostHalf = Math.round(this.state.energyGhost * 2) / 2;

    return {
      mode: this.state.mode,
      boss: !!this.boss,
      seconds: Math.floor(this.state.runTime),
      depth: depthInt,
      biomeId: biome.id,
      biomeName: biome.name,
      biomeIndex: this.state.biomeIdx,
      score: depthInt + this.state.bonusPoints,
      energy: energyInt,
      energyGhost: energyGhostHalf,
      maxEnergy: CONFIG.MAX_ENERGY,
      isBlind: this.state.energy < CONFIG.MIN_PULSE_ENERGY,
      isCharging: Boolean(this.input && this.input.charging),
      chargeRatio: this.input && this.input.charging ? Math.round(this.input.chargeRatio * 20) / 20 : 0,
      lives: this.state.lives,
      maxLives: mods.maxLives,
      planktonCount: this.state.planktonCount,
      planktonBank: this.stationData.bank,
      stealthStreak: this.state.stealthStreak,
      bestDepth: this.bestRecord.depth,
      muted: Boolean(this.audio && this.audio.muted),
      upgrades: {
        sonar: this.stationData.upgrades.sonar,
        regen: this.stationData.upgrades.regen,
        armor: this.stationData.upgrades.armor
      },
      tutorialVisible: this.state.mode === 'playing' && this.state.tutorialTimer > 0,
      biomeToast: {
        visible: this.state.mode === 'playing' && this.state.biomeToastTimer > 0,
        depthLabel: this.state.biomeToastDepthLabel,
        biomeName: this.state.biomeToastName
      },
      shopReturnMode: this.shopReturnMode,
      hasAffordableUpgrade: AmphiberCore.hasAffordableUpgrade(
        this.stationData.bank,
        this.stationData.upgrades
      ),
      lastRun: this.lastRunSummary
    };
  }

  subscribeSnapshot(
    listener: HudSnapshotListener,
    options: SnapshotSubscriptionOptions = {}
  ): () => void {
    if (this.disposed || typeof listener !== 'function') {
      return () => {};
    }
    this.snapshotListeners.add(listener);
    if (options.immediate !== false) {
      const snap = this.getSnapshot();
      // Only seed lastPublishedSnapshot when no prior snapshot has been published to existing subscribers,
      // preventing a newly added subscriber from suppressing a pending throttled update for earlier ones.
      if (this.lastPublishedSnapshot === null && this.snapshotListeners.size === 1) {
        this.lastPublishedSnapshot = snap;
      }
      listener(snap);
    }
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  subscribeEvents(listener: GameEngineEventListener): () => void {
    if (this.disposed || typeof listener !== 'function') {
      return () => {};
    }
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  getDiagnostics(): GameEngineDiagnostics {
    return {
      initialized: this.initialized,
      disposed: this.disposed,
      audioCreateCount: this.audioCreateCount,
      audioInitCount: this.audioInitCount,
      saveManagerCreateCount: this.saveManagerCreateCount,
      snapshotEmitCount: this.snapshotEmitCount
    };
  }

  /**
   * Disposes engine-owned subsystems cleanly: resets input, closes Web Audio,
   * flushes SaveManager, clears entity pools and render cache, and clears subscriber sets.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;

    if (this.inputController) {
      this.inputController.reset();
    }
    if (this.audio) {
      this.audio.dispose();
    }
    if (this.saveManager) {
      this.saveManager.dispose();
    }
    if (this.pools) {
      this.pools.resetAll();
    }
    if (this.state) {
      this.state.slices.length = 0;
      this.state.hazards.length = 0;
      this.state.plankton.length = 0;
      this.state.currents.length = 0;
    }
    this.snowParticles.length = 0;
    this.renderFrameCache = null;

    this.snapshotListeners.clear();
    this.eventListeners.clear();
  }

  /* =====================================================================
     INTERNAL SIMULATION HELPERS
     ===================================================================== */

  private readonly boundApplyPulseToWorld = (wave: PulseWaveEntry): void => {
    this.applyPulseToWorld(wave);
  };

  private clearInputs(): void {
    this.inputController?.reset();
  }

  private setMode(nextMode: GameMode): void {
    if (!this.state) return;
    const previousMode = this.state.mode;
    this.state.mode = nextMode;
    this.onModeChangeCb?.(nextMode, previousMode);
    if (previousMode !== nextMode) {
      this.emitEvent({
        type: 'modeChange',
        mode: nextMode,
        previousMode
      });
    }
    this.publishSnapshot(true);
  }

  private initMarineSnow(): void {
    this.snowParticles.length = 0;
    const count = Math.min(85, Math.max(42, Math.floor((this.viewW * this.viewH) / 14000)));
    for (let i = 0; i < count; i++) {
      this.snowParticles.push({
        x: this.randomFn() * this.viewW,
        y: this.randomFn() * this.viewH,
        size: 0.7 + this.randomFn() * 1.9,
        speed: 10 + this.randomFn() * 28,
        drift: (this.randomFn() - 0.5) * 14,
        phase: this.randomFn() * Math.PI * 2,
        alpha: 0.12 + this.randomFn() * 0.28
      });
    }
  }

  private resetWorld(seed: number | null = null): void {
    if (!this.state || !this.pools || !this.stationData || !this.activePalette) return;

    const nextSeed = seed !== null && seed !== undefined ? seed : generateRunSeed();
    this.state.worldRng = createSeededRng(nextSeed);
    this.state.runSeed = this.state.worldRng.seed;
    this.onSeedChangeCb?.(this.state.runSeed);

    this.state.slices.length = 0;
    this.state.hazards.length = 0;
    this.state.plankton.length = 0;
    this.state.currents.length = 0;
    this.pools.resetAll();

    this.state.depthMeters = 0;
    this.state.bonusPoints = 0;
    this.state.planktonCount = 0;
    this.state.stealthStreak = 1;
    this.state.timeSincePulse = CONFIG.STEALTH_WINDOW_SEC;
    this.state.biomeIdx = 0;
    this.state.lastAnnouncedBiome = 0;
    this.state.biomeToastTimer = 0;
    this.state.runTime = 0;
    this.state.tutorialTimer = 3.2;

    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    this.state.lives = mods.maxLives;
    this.state.energy = CONFIG.MAX_ENERGY;
    this.state.energyGhost = CONFIG.MAX_ENERGY;
    this.state.invulnTimer = 0;
    this.state.hitstopTimer = 0;
    this.state.defeatTimer = 0;
    this.state.pendingGameOver = false;
    this.state.trauma = 0;

    this.state.player.x = this.viewW * 0.5;
    this.state.player.y = this.viewH * 0.34;
    this.state.player.vx = 0;
    this.state.player.vy = 0;
    this.state.player.angle = Math.PI * 0.5;
    this.state.player.squashX = 1;
    this.state.player.squashY = 1;
    this.state.player.hitFlash = 0;

    this.state.lastCenterX = this.viewW * 0.5;
    this.state.sliceCounter = 0;
    this.state.nextSliceY = -CONFIG.SLICE_HEIGHT * 2;
    this.state.gapBeacon.x = this.viewW * 0.5;
    this.state.gapBeacon.y = this.viewH * 0.72;
    this.state.gapBeacon.reveal = 0;

    // Reset palette immediately to Arrecife Turquesa
    for (let c = 0; c < 3; c++) {
      this.activePalette.bgTop[c] = BIOMES[0].bgTop[c];
      this.activePalette.bgBottom[c] = BIOMES[0].bgBottom[c];
      this.activePalette.wall[c] = BIOMES[0].wallColor[c];
      this.activePalette.accent[c] = BIOMES[0].accentColor[c];
      this.activePalette.hazard[c] = BIOMES[0].hazardColor[c];
      this.activePalette.current[c] = BIOMES[0].currentColor[c];
    }

    // Pre-populate slices covering viewport + lookahead buffer
    while (this.state.nextSliceY < this.viewH + CONFIG.SLICE_HEIGHT * 5) {
      this.appendWorldSlice(false);
    }

    // Seed welcoming opening plankton cluster right ahead on safe path
    appendOpeningPlankton(this.state.plankton, this.viewW, this.viewH, this.state.worldRng);
  }

  private appendWorldSlice(allowSpawns: boolean): void {
    if (!this.state) return;
    const projectedDepth =
      this.state.depthMeters +
      Math.max(0, (this.state.nextSliceY - this.state.player.y) / CONFIG.PIXELS_PER_METER);
    this.state.sliceCounter++;
    this.state.lastCenterX = appendProceduralWorldSlice(
      this.state,
      {
        lastCenterX: this.state.lastCenterX,
        viewW: this.viewW,
        sliceY: this.state.nextSliceY,
        projectedDepth,
        sliceCounter: this.state.sliceCounter,
        allowSpawns
      },
      this.state.worldRng
    );
    this.state.nextSliceY += CONFIG.SLICE_HEIGHT;
  }

  private sampleTunnelAtY(y: number): TunnelSample {
    return sampleTunnelSliceAtY(this.state ? this.state.slices : [], y, this.viewW);
  }

  private spawnPulseWave(
    x: number,
    y: number,
    maxRadius: number,
    speed: number,
    revealDuration: number,
    isCharged: boolean,
    isCoral: boolean,
    rgb: readonly [number, number, number]
  ): PulseWaveEntry | null {
    if (!this.pools) return null;
    return this.pools.pulses.spawn(
      x,
      y,
      maxRadius,
      speed,
      revealDuration,
      isCharged,
      isCoral,
      rgb,
      this.randomFn
    );
  }

  private emitPlayerPulse(chargeRatio: number): void {
    if (!this.state || !this.stationData || !this.pools || !this.audio) return;
    if (this.state.mode !== 'playing' || this.state.pendingGameOver) return;

    const minDim = Math.min(this.viewW, this.viewH);
    const params = AmphiberCore.computePulseParams(
      this.state.energy,
      chargeRatio,
      minDim,
      this.stationData.upgrades
    );
    if (!params) {
      this.audio.playEmptyClick();
      this.pools.texts.spawn(this.state.player.x, this.state.player.y - 24, 'Sin energía', '#ff7b93');
      return;
    }

    this.state.energy = Math.max(0, this.state.energy - params.cost);
    this.state.timeSincePulse = 0;
    this.state.stealthStreak = 1;

    this.state.player.squashX = params.isCharged ? 1.32 : 1.18;
    this.state.player.squashY = params.isCharged ? 0.74 : 0.85;

    const rgb: readonly [number, number, number] = params.isCharged ? [168, 180, 255] : [72, 240, 255];
    this.spawnPulseWave(
      this.state.player.x,
      this.state.player.y,
      params.maxRadius,
      params.speed,
      params.revealDuration * (this.form === 0 ? 1.35 : 1),
      params.isCharged,
      false,
      rgb
    );

    const s = this.state;
    if (this.boss?.pulse(params.isCharged && params.charge > 0)) {
      this.pools.texts.spawn(s.player.x, s.player.y - 30, '¡Impacto!', '#72fff1');
    }
    if (s.biomeIdx === 5 && this.gateY >= 0) this.gateOpen = true;
    if (s.biomeIdx === 3) this.echoDelay = 0.68;
    if (s.biomeIdx === 4) {
      const wall = this.sampleTunnelAtY(s.player.y);
      this.spawnPulseWave(
        s.player.x < wall.centerX ? wall.leftX : wall.rightX,
        s.player.y,
        params.maxRadius,
        350,
        4,
        false,
        false,
        [238, 160, 255]
      );
    }
    if (params.isCharged && params.charge > 0) {
      if (this.form === 0) this.echoDelay = 0.32;
      if (this.form === 1) {
        for (const h of s.hazards) {
          if (h.type === 'coral') continue;
          const dx = h.x - s.player.x,
            dy = h.y - s.player.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 150) {
            h.x += (dx / (distance || 1)) * 90;
            h.y += (dy / (distance || 1)) * 90;
          }
        }
        s.invulnTimer = Math.max(s.invulnTimer, 0.45);
      }
      if (this.form === 2) {
        this.turbo = 0.75;
        s.invulnTimer = Math.max(s.invulnTimer, this.turbo);
      }
    }
    const burstCount = params.isCharged ? 16 : 8;
    for (let i = 0; i < burstCount; i++) {
      const ang = (i / burstCount) * Math.PI * 2 + this.randomFn() * 0.2;
      const spd = (params.isCharged ? 115 : 70) + this.randomFn() * 45;
      this.pools.particles.spawn(
        this.state.player.x + Math.cos(ang) * 8,
        this.state.player.y + Math.sin(ang) * 8,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        params.isCharged ? 2.6 : 1.9,
        0.45 + this.randomFn() * 0.25,
        rgb,
        0.93
      );
    }

    const aheadY = Math.min(this.viewH - 42, this.state.player.y + (params.isCharged ? 270 : 195));
    const sample = this.sampleTunnelAtY(aheadY);
    this.state.gapBeacon.x = sample.centerX;
    this.state.gapBeacon.y = aheadY;
    this.state.gapBeacon.reveal = params.isCharged ? 2.2 : 1.5;

    this.audio.playSonarPing(params.charge);

    this.emitEvent({
      type: 'abilityActivated',
      abilityId: params.isCharged ? 'sonar_charged' : 'sonar_tap',
      chargeRatio: params.charge,
      energyCost: params.cost,
      depth: Math.floor(this.state.depthMeters)
    });
    this.publishSnapshot(false);
  }

  private applyPulseToWorld(wave: PulseWaveEntry): void {
    if (!this.state) return;
    const state = this.state;
    const rMin = Math.max(0, wave.prevRadius - 22);
    const rMax = wave.radius + 14;

    // 1. Illuminate tunnel rock slices
    for (let i = 0; i < state.slices.length; i++) {
      const s = state.slices[i];
      const dy = s.y - wave.y;
      if (Math.abs(dy) > rMax + 20) continue;

      const dl = Math.hypot(s.leftX - wave.x, dy);
      if (dl >= rMin && dl <= rMax) {
        s.revealLeft = 1;
        s.revealMaxDur = Math.max(s.revealMaxDur, wave.revealDuration);
      }
      const dr = Math.hypot(s.rightX - wave.x, dy);
      if (dr >= rMin && dr <= rMax) {
        s.revealRight = 1;
        s.revealMaxDur = Math.max(s.revealMaxDur, wave.revealDuration);
      }
    }

    // 2. Illuminate plankton
    for (let i = 0; i < state.plankton.length; i++) {
      const p = state.plankton[i];
      if (p.collected) continue;
      const d = Math.hypot(p.x - wave.x, p.y - wave.y);
      if (d >= rMin && d <= rMax) {
        p.reveal = 1;
      }
    }

    // 3. Illuminate currents
    for (let i = 0; i < state.currents.length; i++) {
      const c = state.currents[i];
      const cy = c.y + c.height * 0.5;
      if (Math.abs(cy - wave.y) <= rMax + c.height * 0.5) {
        c.reveal = Math.max(c.reveal, 1);
      }
    }

    // 4. Illuminate and wake/attract sound-reactive hazards
    for (let i = 0; i < state.hazards.length; i++) {
      const h = state.hazards[i];
      const d = Math.hypot(h.x - wave.x, h.y - wave.y);
      if (d >= rMin && d <= rMax) {
        h.reveal = 1;
        h.revealDur = Math.max(h.revealDur, wave.revealDuration);

        if (wave.isCoral && h.type === 'coral') continue;

        if (h.type === 'jellyfish' && h.species) {
          if (h.species === 'squid') {
            if (wave.isCharged && !wave.isCoral) h.exposed = 4;
          } else if (h.alert <= 0) {
            h.alert = h.species === 'puffer' ? 2.1 : 1.15;
            h.telegraph = 0.5;
          }
          continue;
        }
        const reaction = AmphiberCore.reactHazardToPulse(
          h,
          wave.x,
          wave.y,
          wave.isCharged || wave.isCoral
        );
        if (!reaction) continue;

        if (h.type === 'jellyfish' && 'alert' in reaction) {
          h.alert = reaction.alert;
          if (h.telegraph <= 0) h.telegraph = reaction.telegraph;
          h.targetX = reaction.targetX;
          h.targetY = reaction.targetY;
          h.agitation = reaction.agitation;
        } else if (h.type === 'sleeper' && !h.awake && 'dashVx' in reaction) {
          h.awake = true;
          h.telegraph = reaction.telegraph;
          h.dashVx = reaction.dashVx;
          h.dashVy = reaction.dashVy;
          h.angle = Math.atan2(h.dashVy, h.dashVx);
        } else if (h.type === 'coral' && 'triggered' in reaction && reaction.triggered) {
          h.triggered = true;
          h.telegraph = reaction.telegraph;
          h.cooldown = reaction.cooldown;
        }
      }
    }
  }

  private hurtPlayer(knockX: number, knockY: number): void {
    if (!this.state || !this.stationData || !this.pools || !this.audio) return;

    if (this.route === 3 || this.state.invulnTimer > 0) return;
    if (this.shield) {
      this.shield = false;
      this.state.invulnTimer = 1.6;
      this.pools.texts.spawn(this.state.player.x, this.state.player.y - 25, '¡Protegido!', '#ffc881');
      return;
    }
    const res = AmphiberCore.applyDamage({
      invulnTimer: this.state.invulnTimer,
      lives: this.state.lives
    });
    if (!res.tookDamage) return;

    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    this.state.lives = res.lives;
    this.state.invulnTimer = mods.invulnDuration;
    this.state.hitstopTimer = CONFIG.HITSTOP_DURATION;
    this.state.trauma = 1.0;
    this.state.player.hitFlash = 0.22;
    this.state.stealthStreak = 1;

    this.state.player.vx = knockX * 260;
    this.state.player.vy = knockY * 180;
    this.state.player.squashX = 1.38;
    this.state.player.squashY = 0.68;

    for (let i = 0; i < 24; i++) {
      const ang = this.randomFn() * Math.PI * 2;
      const spd = 70 + this.randomFn() * 190;
      const rgb: readonly [number, number, number] = i % 3 === 0 ? [255, 97, 125] : [72, 240, 255];
      this.pools.particles.spawn(
        this.state.player.x,
        this.state.player.y,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        2.2 + this.randomFn() * 2.4,
        0.55 + this.randomFn() * 0.35,
        rgb,
        0.93
      );
    }

    this.audio.playDamage(res.gameOver);
    this.emitEvent({
      type: 'damage',
      livesRemaining: res.lives,
      lostLifeIndex: res.lives,
      isFatal: res.gameOver
    });
    this.publishSnapshot(true);

    if (res.gameOver) {
      this.state.pendingGameOver = true;
      this.state.defeatTimer = CONFIG.DEFEAT_BEAT_DURATION;
      this.audio.updateChargeHum(false, 0);
    }
  }

  private snapshotsEqual(a: HudSnapshot | null, b: HudSnapshot | null): boolean {
    if (!a || !b) return false;
    return (
      a.mode === b.mode &&
      a.depth === b.depth &&
      a.biomeId === b.biomeId &&
      a.boss === b.boss &&
      a.seconds === b.seconds &&
      a.biomeIndex === b.biomeIndex &&
      a.score === b.score &&
      a.energy === b.energy &&
      a.energyGhost === b.energyGhost &&
      a.isBlind === b.isBlind &&
      a.isCharging === b.isCharging &&
      a.chargeRatio === b.chargeRatio &&
      a.lives === b.lives &&
      a.maxLives === b.maxLives &&
      a.planktonCount === b.planktonCount &&
      a.planktonBank === b.planktonBank &&
      a.stealthStreak === b.stealthStreak &&
      a.bestDepth === b.bestDepth &&
      a.muted === b.muted &&
      a.upgrades.sonar === b.upgrades.sonar &&
      a.upgrades.regen === b.upgrades.regen &&
      a.upgrades.armor === b.upgrades.armor &&
      a.tutorialVisible === b.tutorialVisible &&
      a.biomeToast.visible === b.biomeToast.visible &&
      a.biomeToast.depthLabel === b.biomeToast.depthLabel &&
      a.biomeToast.biomeName === b.biomeToast.biomeName &&
      a.shopReturnMode === b.shopReturnMode &&
      a.hasAffordableUpgrade === b.hasAffordableUpgrade &&
      a.lastRun === b.lastRun
    );
  }

  private publishSnapshot(force = false): void {
    if (this.snapshotListeners.size === 0 || this.disposed) return;
    const now = this.nowFn();
    if (!force && now - this.lastSnapshotEmitMs < this.snapshotThrottleMs) {
      return;
    }
    const next = this.getSnapshot();
    if (this.snapshotsEqual(this.lastPublishedSnapshot, next)) {
      return;
    }
    this.lastPublishedSnapshot = next;
    this.lastSnapshotEmitMs = now;
    this.snapshotEmitCount++;
    for (const listener of this.snapshotListeners) {
      listener(next);
    }
  }

  private emitEvent(event: GameEngineEvent): void {
    if (this.eventListeners.size === 0 || this.disposed) return;
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }
}

export function createGameEngine(options: GameEngineOptions = {}): GameEngine {
  return new GameEngine(options);
}
