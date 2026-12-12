import { DEFAULT_SETTINGS } from '../meta/metaStore';
import {
  creatureCollides,
  isCreatureHarmful,
  reactCreatureToPulse,
  stepCreature,
  type CreatureContext
} from '../systems/creatures';
import { isCreature, type CreatureEntity } from '../core/worldGen';
import {
  FLOW_ANGLE,
  angleDelta,
  canonicalToScreen,
  computeLogicalFrame,
  easeInOutCubic,
  flowSegmentLength,
  getPacedScrollSpeed,
  getPaceTier,
  PACE_TIERS,
  pickFlowEvent,
  pickNextFlow,
  screenToCanonical,
  type FlowDirection,
  type FlowEventKind,
  type LogicalFrame
} from '../core/flow';
import { deepEqual } from './deepEqual';
import {
  BIOMES,
  CONFIG,
  PLAYER_PHYSICS,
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
import {
  InputController,
  type GameMode,
  type InputState
} from '../input/inputController';
import {
  SoundEngine,
  type SoundEngineOptions
} from '../../audio/soundEngine';
import {
  createEntityPools,
  type EntityPools,
  type PulseWaveEntry
} from '../entities/pools';
import {
  SaveManager,
  type SaveManagerOptions
} from '../../platform/saveManager';
import type {
  ActiveBiomePalette,
  CanvasRenderFrameState,
  GapBeaconState,
  MarineSnowParticle
} from '../../render/canvasRenderer';
import { MetaStore, type MetaProfile, type MetaSettings, type MetaStoreOptions, type EvolutionId } from '../meta/metaStore';
import { EVOLUTIONS, type AbilityKind } from '../content/evolutions';
import { Haptics, type HapticPattern } from '../../platform/haptics';
import { MusicEngine, selectMusicTheme } from '../../audio/musicEngine';
import { RunExtras, createEmptyRunExtrasSnapshot, type ExtrasEvent, type ExtrasSound } from '../systems/runExtras';
import type { BonusId } from '../content/bonuses';
import { BossSystem, type BossState } from '../systems/bosses';
import { MODES, dailySeed, type ModeRules } from '../content/modes';
import { createRunSummary, type RunSummary } from '../meta/runSummary';
import { applyRunToProfile, levelFromXp, type RunRewards } from '../meta/progression';
import { refreshBoards } from '../content/missions';
import { getCosmetic } from '../content/cosmetics';
import { LAIR_BIOME_INDEX } from '../core/biomes';
import type { GameModeId, RunCheckpoint } from '../meta/metaStore';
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
    lastRun: null,
    evolution: 'larva',
    abilityKind: 'prism_echo',
    abilityCharge: 1,
    abilityReady: true,
    shieldActive: false,
    settings: DEFAULT_SETTINGS,
    flow: { dir: 'down', phase: 'stable', next: 'down', event: 'none' },
    run: createEmptyRunExtrasSnapshot(),
    runMode: 'endless',
    timeLeft: null,
    boss: null,
    rewards: null,
    completed: false,
    account: { level: 1, xpInto: 0, xpNeed: 200, pearls: 0, mode: 'endless', checkpointDepth: null }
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
  readonly createMetaStore?: (options?: MetaStoreOptions) => MetaStore;
  readonly haptics?: Haptics;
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
  /** Relative-steering target in canonical (simulation) space. */
  steerTargetX: number;
  steerTargetY: number;
  steerTargetActive: boolean;
  /** Seconds left of the post-turn glide toward the far side in lateral currents. */
  visionAnchorTimer: number;
  /** Visual camera rotation (radians) mapping canonical space onto the screen. */
  camAngle: number;
  evolution: EvolutionId;
  abilityCharge: number;
  shieldTimer: number;
  dashTimer: number;
  dashVx: number;
  dashVy: number;
  abilityFlash: number;
  projectiles: ProjectileEntity[];
  inks: InkCloudEntity[];
  /** Highest danger level observed this frame (0..3) for adaptive music & HUD. */
  danger: number;
  flow: FlowState;
}

export type FlowPhase = 'stable' | 'warning' | 'turning';

export interface FlowState {
  dir: FlowDirection;
  phase: FlowPhase;
  timer: number;
  next: FlowDirection;
  fromAngle: number;
  toAngle: number;
  swapped: boolean;
  segmentLeft: number;
  veil: number;
  event: FlowEventKind;
  eventTimer: number;
  surgeMult: number;
  swarmMult: number;
  rng: SeededRng;
  shifts: number;
  enabled: boolean;
}

export const FLOW_WARNING_SEC = 2.2;
/** Sonar revelations of creatures last 30 % longer (darkness is total without sonar). */
export const CREATURE_REVEAL_HOLD = 1.3;
/** Lateral currents: Amphi glides to this canonical Y ratio (far from incoming obstacles). */
export const VISION_ANCHOR_Y = 0.18;
export const VISION_ANCHOR_SEC = 1.4;
/** Where Amphi starts each dive (and returns to after a turn) in descending / ascending currents. */
export const PLAYER_START_Y = 0.13;

export function isLateralFlow(dir: FlowDirection): boolean {
  return dir === 'left' || dir === 'right' || dir === 'diagLeft' || dir === 'diagRight';
}
export const FLOW_TURN_SEC = 1.5;

function createFlowState(): FlowState {
  return {
    dir: 'down',
    phase: 'stable',
    timer: 0,
    next: 'down',
    fromAngle: 0,
    toAngle: 0,
    swapped: false,
    segmentLeft: 300,
    veil: 0,
    event: 'none',
    eventTimer: 0,
    surgeMult: 1,
    swarmMult: 1,
    rng: createSeededRng(1),
    shifts: 0,
    enabled: true
  };
}

export interface ProjectileEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  radius: number;
  rgb: readonly [number, number, number];
}

export interface InkCloudEntity {
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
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
  private readonly createMetaStoreFn: (options?: MetaStoreOptions) => MetaStore;
  private readonly haptics: Haptics;
  private metaStore: MetaStore | null = null;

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
  /** While true (e.g. a rewarded ad is loading) no dive can start and the menus cannot be left. */
  private actionLock = false;
  private titleShowcaseY = 0.2;
  private lastRunSummary: RunSummarySnapshot | null = null;

  private viewW = 1280;
  private viewH = 720;
  private screenW = 1280;
  private screenH = 720;
  private logicalFrame: LogicalFrame = { width: 1280, height: 720, usableWidth: 1280, usableOffset: 0 };
  private readonly tmpVec = { x: 0, y: 0 };

  // Pre-allocated mutable wrapper returned as read-only CanvasRenderFrameState (zero per-frame GC).
  private renderFrameCache: {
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
    camAngle: number;
    evolution: EvolutionId;
    shieldTimer: number;
    dashTimer: number;
    abilityFlash: number;
    projectiles: ProjectileEntity[];
    inks: InkCloudEntity[];
    darkness: number;
    depth: number;
    biomeIdx: number;
    danger: number;
    reducedFlashes: boolean;
    screenShake: boolean;
    quality: 'auto' | 'high' | 'low';
    logicalW: number;
    logicalH: number;
    flowVeil: number;
    flowDir: FlowDirection;
    entrances: RunExtras['entrances'];
    extraObjects: RunExtras['objects'];
    islands: RunExtras['islands'];
    secretTint: readonly [number, number, number] | null;
    secretStrength: number;
    bubbles: number;
    ghost: boolean;
    boss: BossState | null;
    bodyTint: readonly [number, number, number] | undefined;
    hat: string | undefined;
  } | null = null;
  private cosmeticKey = '';
  private trailRgb: readonly [number, number, number] | null = null;
  private darknessSmoothed = 0.34;
  private echoTimer = 0;
  /** Adaptive original music (Phase 6), shares the SFX AudioContext once unlocked. */
  readonly music = new MusicEngine();
  private bossActive = false;
  private bossPhase = 0;

  /* Phase 8–9: modes, run summary, progression, checkpoints, bosses */
  private runMode: GameModeId = 'endless';
  private modeRules: ModeRules = MODES.endless;
  runSummary: RunSummary = createRunSummary();
  private lastRewards: RunRewards | null = null;
  private checkpointTimer = 0;
  private victoryTimer = 0;
  private readonly revealedSet = new WeakSet<object>();

  readonly bosses: BossSystem = new BossSystem({
    viewW: () => this.viewW,
    viewH: () => this.viewH,
    playerX: () => (this.state ? this.state.player.x : 0),
    playerY: () => (this.state ? this.state.player.y : 0),
    playerRadius: () => (this.state ? EVOLUTIONS[this.state.evolution].radius : CONFIG.PLAYER_RADIUS),
    spawnProjectile: (x, y, vx, vy, r, rgb) => {
      if (this.state && this.state.projectiles.length < 120) {
        this.state.projectiles.push({ x, y, vx, vy, radius: r, life: 6, rgb });
      }
    },
    hurtPlayer: (nx, ny) => this.hurtPlayer(nx, ny),
    warn: (x, y) => this.warnTelegraph(x, y),
    onPhase: (phase) => {
      this.setBossMusic(true, phase);
      this.audio?.playBossRoar();
      this.vibrate('heavy', 0);
      this.state && (this.state.trauma = Math.max(this.state.trauma, 0.6));
      this.emitEvent({ type: 'bossPhase', bossId: this.bosses.boss?.def.id ?? 'leviathan', phase });
      this.publishSnapshot(true);
    },
    onHit: (b) => {
      this.audio?.playBossHit();
      this.vibrate('medium', 0);
      this.spawnBurst(b.x, b.y, b.def.rgb, 18);
      this.publishSnapshot(true);
    },
    onDefeated: (b) => this.onBossDefeated(b),
    onRetreat: (b) => {
      this.setBossMusic(false);
      this.emitEvent({ type: 'bossRetreat', bossId: b.def.id });
      this.publishSnapshot(true);
    }
  });
  private echoRadius = 0;

  /** Secrets, forks, bonus capsules and the roguelite perk draft (Phases 4–5). */
  readonly extras: RunExtras = new RunExtras({
    rng: () => (this.state ? this.state.worldRng.next() : this.randomFn()),
    viewW: () => this.viewW,
    viewH: () => this.viewH,
    playerX: () => (this.state ? this.state.player.x : 0),
    playerY: () => (this.state ? this.state.player.y : 0),
    playerRadius: () => (this.state ? EVOLUTIONS[this.state.evolution].radius : CONFIG.PLAYER_RADIUS),
    depth: () => (this.state ? this.state.depthMeters : 0),
    biome: () => (this.state ? this.state.biomeIdx : 0),
    sampleTunnel: (y) => this.sampleTunnelAtY(y),
    addScore: (points, x, y, color) => this.addRunScore(points, x, y, color),
    addEnergy: (amount) => {
      if (this.state) this.state.energy = Math.min(CONFIG.MAX_ENERGY, this.state.energy + amount);
    },
    heal: () => {
      if (!this.state) return false;
      const max = this.getRunMaxLives();
      if (this.state.lives >= max) return false;
      this.state.lives++;
      this.publishSnapshot(true);
      return true;
    },
    clearHazards: () => {
      if (!this.state) return;
      this.state.hazards.length = 0;
      this.state.projectiles.length = 0;
    },
    skipDepth: (meters) => {
      if (this.state) this.state.depthMeters += meters;
    },
    burst: (x, y, rgb, count) => this.spawnBurst(x, y, rgb, count),
    text: (x, y, label, color) => this.pools?.texts.spawn(x, y, label, color),
    sound: (kind) => this.playExtrasSound(kind),
    hurt: (nx, ny) => this.hurtPlayer(nx, ny),
    fillAbility: () => {
      if (this.state) this.state.abilityCharge = 1;
    },
    meta: () => this.metaStore,
    emit: (event) => this.onExtrasEvent(event)
  });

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
    this.createMetaStoreFn = options.createMetaStore ?? ((opts) => new MetaStore(opts));
    this.haptics = options.haptics ?? new Haptics(this.nowFn);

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
    this.metaStore = this.createMetaStoreFn();
    {
      const now = new Date(this.nowFn());
      const ms = this.metaStore;
      if (refreshBoards({ ...ms.get().missions }, now)) {
        ms.update((p) => {
          refreshBoards(p.missions, now);
        });
      }
    }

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
      player: createPlayerState(this.viewW * 0.5, this.viewH * PLAYER_START_Y),
      slices: [],
      nextSliceY: 0,
      lastCenterX: this.viewW * 0.5,
      sliceCounter: 0,
      hazards: [],
      plankton: [],
      currents: [],
      gapBeacon: { x: 0, y: 0, reveal: 0 },
      steerTargetX: this.viewW * 0.5,
      steerTargetY: this.viewH * 0.34,
      steerTargetActive: false,
      visionAnchorTimer: 0,
      camAngle: 0,
      evolution: this.metaStore.get().selection.evolution,
      abilityCharge: 1,
      shieldTimer: 0,
      dashTimer: 0,
      dashVx: 0,
      dashVy: 0,
      abilityFlash: 0,
      projectiles: [],
      inks: [],
      danger: 0,
      flow: createFlowState()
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
      onCloseShop: () => this.closeResearchStation(),
      onAbility: () => this.activateAbility()
    });
    this.input = this.inputController.getState();
    this.applySettings(this.metaStore.get().settings);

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
      timeSincePulse: this.state.timeSincePulse,
      camAngle: 0,
      evolution: this.state.evolution,
      shieldTimer: 0,
      dashTimer: 0,
      abilityFlash: 0,
      projectiles: this.state.projectiles,
      inks: this.state.inks,
      darkness: this.darknessSmoothed,
      depth: 0,
      biomeIdx: 0,
      danger: 0,
      reducedFlashes: false,
      screenShake: true,
      quality: 'auto',
      logicalW: this.viewW,
      logicalH: this.viewH,
      flowVeil: 0,
      flowDir: 'down',
      entrances: this.extras.entrances,
      extraObjects: this.extras.objects,
      islands: this.extras.islands,
      secretTint: null,
      secretStrength: 0,
      bubbles: 0,
      ghost: false,
      boss: null,
      bodyTint: undefined,
      hat: undefined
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
    const rawW = Number.isFinite(width) && width > 0 ? width : 1280;
    const rawH = Number.isFinite(height) && height > 0 ? height : 720;
    this.screenW = rawW;
    this.screenH = rawH;
    const flowDir: FlowDirection = this.state ? this.state.flow.dir : 'down';
    this.logicalFrame = computeLogicalFrame(flowDir, rawW, rawH);
    const safeW = this.logicalFrame.width;
    const safeH = this.logicalFrame.height;
    this.viewW = safeW;
    this.viewH = safeH;
    this.creatureCtx.viewW = safeW;
    this.creatureCtx.viewH = safeH;

    if (!this.state) return;

    if (this.state.mode === 'title') {
      this.state.player.x = this.viewW * 0.5;
      this.state.player.y = this.viewH * this.titleShowcaseY;
    } else {
      this.state.player.x = AmphiberCore.clamp(this.state.player.x, 24, this.viewW - 24);
      this.state.player.y = AmphiberCore.clamp(
        this.state.player.y,
        this.viewH * PLAYER_PHYSICS.PLAYER_MIN_Y_RATIO,
        this.viewH * PLAYER_PHYSICS.PLAYER_MAX_Y_RATIO
      );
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
   * Vertical slot (0..1 of the screen) where the title screen's ambient Amphi swims, chosen by
   * the menu layout so it never covers the logo or buttons. Values > 1 park it off-screen.
   */
  setTitleShowcaseY(ratio: number): void {
    if (Number.isFinite(ratio)) this.titleShowcaseY = Math.max(0.05, Math.min(1.3, ratio));
  }

  /** Camera scale used by the host: the canvas shows (CSS size ÷ zoom) logical pixels. */
  getCameraZoom(): number {
    return CONFIG.CAMERA_ZOOM;
  }

  /** Blocks or unblocks every screen transition (used while a rewarded ad loads or plays). */
  setActionLock(locked: boolean): void {
    this.actionLock = locked;
    if (locked) this.clearInputs();
  }

  isActionLocked(): boolean {
    return this.actionLock;
  }

  /**
   * Starts a fresh dive with either an explicit deterministic seed or a generated run seed.
   */
  startDive(fromUserGesture = true, customSeed: number | null = null): void {
    if (this.actionLock) return;
    if (!this.initialized || this.disposed || !this.state || !this.stationData || !this.saveManager || !this.audio) {
      return;
    }

    this.saveManager.flush();
    if (fromUserGesture) {
      this.ensureAudioUnlocked();
    }
    this.clearInputs();
    this.runMode = this.metaStore ? this.metaStore.get().selection.mode : 'endless';
    this.modeRules = MODES[this.runMode] ?? MODES.endless;
    let seed = customSeed;
    if (seed === null && this.modeRules.seed === 'daily') seed = dailySeed(new Date(this.nowFn()));
    this.lastRewards = null;
    this.resetWorld(seed);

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
      this.actionLock ||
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
    this.clearInputs();

    // Clear all transient world entities and pooled effects so no stale entities linger on title
    this.state.slices.length = 0;
    this.state.hazards.length = 0;
    this.state.plankton.length = 0;
    this.state.currents.length = 0;
    this.state.projectiles.length = 0;
    this.state.inks.length = 0;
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
    this.state.lives = this.getRunMaxLives();
    this.state.energy = CONFIG.MAX_ENERGY;
    this.state.energyGhost = CONFIG.MAX_ENERGY;
    this.state.biomeIdx = 0;
    this.state.gapBeacon.reveal = 0;
    this.state.titlePulseTimer = 1.1;

    this.state.flow.dir = 'down';
    this.state.flow.phase = 'stable';
    this.state.flow.veil = 0;
    this.state.camAngle = 0;
    this.resize(this.screenW, this.screenH);
    this.state.player.x = this.viewW * 0.5;
    this.state.player.y = this.viewH * PLAYER_START_Y;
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
    if (!this.initialized || this.disposed || !this.state || !this.bestRecord || !this.stationData || !this.saveManager || !this.audio) {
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
    const runResult = this.saveManager.recordRunResult(finalDepth, finalScore);
    const isNewBest = runResult.isNewBestDepth && finalDepth > 0;

    this.bestRecord.depth = runResult.profile.progress.bestDepth;
    this.bestRecord.score = runResult.profile.progress.bestScore;

    const summary = this.runSummary;
    summary.depth = finalDepth;
    summary.score = finalScore;
    summary.plankton = this.state.planktonCount;
    summary.seconds = this.state.runTime;
    summary.livesLeft = this.state.lives;
    summary.biomeIdx = this.state.biomeIdx;
    summary.evolution = this.state.evolution;
    if (this.metaStore) {
      let rewards: RunRewards | null = null;
      const now = new Date(this.nowFn());
      this.metaStore.update((p) => {
        rewards = applyRunToProfile(p, summary, now);
      }, true);
      this.lastRewards = rewards;
    }
    this.setBossMusic(false);
    if (summary.completed) this.music.playStinger('victory');

    const biome = BIOMES[this.state.biomeIdx];
    this.lastRunSummary = {
      depth: finalDepth,
      score: finalScore,
      bestDepth: this.bestRecord.depth,
      isNewBestDepth: isNewBest,
      planktonCount: this.state.planktonCount,
      bonusPoints: this.state.bonusPoints,
      biomeId: biome.id,
      biomeName: biome.name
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
    if (this.actionLock) return;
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
    if (!this.initialized || this.disposed || !this.state || !this.stationData || !this.activePalette || !this.pools || !this.inputController || !this.input || !this.audio || !this.saveManager) {
      return;
    }

    const state = this.state;
    this.stepMusic();
    // Pause must completely freeze simulation updates, including elapsed animation time.
    if (state.mode === 'paused') {
      return;
    }

    const dt = AmphiberCore.clampDt(rawDt);
    state.time += dt;

    // Always animate marine snow softly in title & playing
    if (state.mode === 'title' || state.mode === 'playing') {
      const snowScroll =
        state.mode === 'playing'
          ? AmphiberCore.getDifficulty(state.depthMeters).scrollSpeed * 0.28
          : 24;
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
      const targetY = this.viewH * this.titleShowcaseY + Math.cos(state.time * 1.2) * 14;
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

    // Expedition victory beat after the Leviathan falls
    if (this.victoryTimer > 0) {
      this.victoryTimer -= dt;
      this.pools.particles.update(dt, 20);
      this.pools.texts.update(dt);
      if (this.victoryTimer <= 0) this.endRun();
      return;
    }

    // Roguelite draft: the world freezes until one of the three perks is chosen
    if (this.extras.hasOffers()) {
      this.pools.particles.update(dt, 0);
      this.pools.texts.update(dt);
      this.publishSnapshot(false);
      return;
    }

    state.runTime += dt;
    state.timeSincePulse += dt;
    const mods = this.extras.mods;
    const hdt = dt * mods.timeScale;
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
    state.energy = AmphiberCore.regenerateEnergy(state.energy, dt * mods.regenMult, this.stationData.upgrades);
    if (state.energyGhost > state.energy) {
      state.energyGhost = Math.max(state.energy, state.energyGhost - 28 * dt);
    } else {
      state.energyGhost = state.energy;
    }

    // Handle charge timer (pointer hold or spacebar hold)
    this.inputController.step(dt * mods.chargeSpeedMult, state.energy);

    // Scroll speed & depth progression
    const diff = AmphiberCore.getDifficulty(state.depthMeters);
    this.stepFlow(dt);
    const scrollDy = this.getEffectiveScrollSpeed() * dt;
    state.depthMeters += scrollDy / CONFIG.PIXELS_PER_METER;

    // Check biome transition every 500m
    const currentBiomeIdx =
      this.bosses.boss && this.bosses.boss.def.id === 'leviathan' ? LAIR_BIOME_INDEX : AmphiberCore.getBiomeIndex(state.depthMeters);
    if (state.mode === 'playing') this.stepModeRules(dt);
    if (state.mode !== 'playing') return;
    if (currentBiomeIdx !== state.biomeIdx) {
      state.biomeIdx = currentBiomeIdx;
      const b = BIOMES[currentBiomeIdx];
      this.audio.setAmbientActive(true, currentBiomeIdx);
      const milestone =
        Math.floor(state.depthMeters / CONFIG.BIOME_INTERVAL_METERS) * CONFIG.BIOME_INTERVAL_METERS;
      state.biomeToastDepthLabel = `${milestone} m`;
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
      this.music.playStinger('biome');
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
    let currentForceY = 0;
    if (state.flow.dir === 'vortex' && state.flow.phase === 'stable') {
      // Whirlpool: orbital push around the arena centre
      const ox = state.player.x - this.viewW * 0.5;
      const oy = state.player.y - this.viewH * 0.5;
      const od = Math.hypot(ox, oy) || 1;
      currentForceX += (-oy / od) * 150 - (ox / od) * 25;
      currentForceY += (ox / od) * 150 - (oy / od) * 25;
    }
    for (let i = 0; i < state.currents.length; i++) {
      const cur = state.currents[i];
      if (state.player.y >= cur.y && state.player.y <= cur.y + cur.height) {
        currentForceX += cur.forceX;
      }
    }

    // Relative steering: finger displacement moves a target that Amphi follows with inertia.
    // Amphi never chases the absolute finger position, so the finger never covers the action.
    const steer = this.inputController.consumeSteerDelta();
    if (this.inputController.isSteering()) {
      if (!state.steerTargetActive) {
        state.steerTargetActive = true;
        state.steerTargetX = state.player.x;
        state.steerTargetY = state.player.y;
      }
      if (steer.dx !== 0 || steer.dy !== 0) {
        // Screen-space displacement → canonical simulation space (inverse camera rotation)
        // Finger moves in CSS px; divide by the camera zoom so Amphi tracks the finger 1:1 on screen
        const z = 1 / this.getCameraZoom();
        const ca = Math.cos(-state.camAngle);
        const sa = Math.sin(-state.camAngle);
        state.steerTargetX += (steer.dx * ca - steer.dy * sa) * z;
        state.steerTargetY += (steer.dx * sa + steer.dy * ca) * z;
      }
      state.steerTargetX = AmphiberCore.clamp(
        state.steerTargetX,
        PLAYER_PHYSICS.PLAYER_MARGIN_X,
        this.viewW - PLAYER_PHYSICS.PLAYER_MARGIN_X
      );
      const yBand = this.playerYBand();
      // Steering always wins: any finger movement cancels the post-turn glide
      if (state.visionAnchorTimer > 0) {
        if (steer.dx !== 0 || steer.dy !== 0) state.visionAnchorTimer = 0;
        else state.steerTargetY = state.player.y;
      }
      state.steerTargetY = AmphiberCore.clamp(state.steerTargetY, this.viewH * yBand.min, this.viewH * yBand.max);
    } else {
      state.steerTargetActive = false;
    }

    if (kx !== 0 || ky !== 0) state.visionAnchorTimer = 0;
    // Keyboard axes are screen-relative; rotate into canonical space as well
    let ckx = kx;
    let cky = ky;
    if (state.camAngle !== 0 && (kx !== 0 || ky !== 0)) {
      const ca = Math.cos(-state.camAngle);
      const sa = Math.sin(-state.camAngle);
      ckx = kx * ca - ky * sa;
      cky = kx * sa + ky * ca;
    }

    const evo = EVOLUTIONS[state.evolution];
    const moved = stepPlayerMovement(
      state.player,
      {
        kx: ckx,
        ky: cky,
        pointerActive: state.steerTargetActive,
        pointerIsTouch: false,
        pointerX: state.steerTargetX,
        pointerY: state.steerTargetY,
        currentForceX,
        currentForceY,
        viewW: this.viewW,
        viewH: this.viewH,
        accelMult: evo.speedMult * mods.moveMult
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

    this.stepVisionAnchor(dt);
    this.stepAbility(dt);
    this.clampPlayerToScreen();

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
        this.trailRgb ?? this.activePalette.accent,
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
      state.gapBeacon.x = AmphiberCore.lerp(
        state.gapBeacon.x,
        samp.centerX,
        1 - Math.exp(-6 * dt)
      );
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
    if (wallHit.hit && this.extras.tryEnterThroughWall(state.player.x, state.player.y)) {
      // An open breach in a false wall: swim into the secret zone instead of crashing
      state.player.x = wallHit.clampedX;
      state.player.vx *= -0.2;
      this.publishSnapshot(true);
    } else if (wallHit.hit) {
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

      let dist = Math.hypot(p.x - state.player.x, p.y - state.player.y);
      if (mods.magnetRadius > 0 && dist < mods.magnetRadius && dist > 1) {
        const pull = Math.min(dist, 300 * dt);
        p.x += ((state.player.x - p.x) / dist) * pull;
        p.y += ((state.player.y - p.y) / dist) * pull;
        dist = Math.hypot(p.x - state.player.x, p.y - state.player.y);
      }
      if (!p.collected && dist < CONFIG.PLAYER_RADIUS + 18) {
        p.collected = true;
        state.planktonCount++;
        const reward = AmphiberCore.computePlanktonReward(
          state.energy,
          state.timeSincePulse / mods.stealthWindowMult,
          state.stealthStreak,
          this.stationData.upgrades
        );
        const gainedEnergy = Math.max(0, reward.nextEnergy - state.energy);
        state.energy = Math.min(CONFIG.MAX_ENERGY, state.energy + gainedEnergy * mods.planktonEnergyMult);
        state.stealthStreak = reward.nextStreak;
        const points = Math.round(reward.points * mods.planktonPointsMult * mods.scoreMult);
        state.bonusPoints += points;
        this.stationData.bank = this.saveManager.addPlankton(reward.points);

        if (reward.isStealth) {
          this.runSummary.stealthPickups++;
          this.runSummary.bestStealth = Math.max(this.runSummary.bestStealth, reward.nextStreak);
        }
        const label = reward.isStealth
          ? `+${points} ${this.metaStore?.get().settings.locale === 'en' ? 'STEALTH' : 'SIGILO'} ×${reward.nextStreak}`
          : `+${points}`;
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

    // Secrets, forks, capsules and timed bonuses
    this.extras.draftBlocked = this.bosses.isActive();
    this.extras.step(dt, scrollDy, mods.ghost);

    // Boss encounters
    if (this.bosses.checkSpawn(state.depthMeters, state.flow.phase === 'stable' && !this.extras.isInSecret())) {
      this.onBossSpawn();
    }
    if (this.bosses.boss) {
      this.bosses.step(hdt);
      if (state.dashTimer > 0) this.bosses.onDashContact(state.player.x, state.player.y, EVOLUTIONS[state.evolution].radius);
    }

    // Update Sound-Reactive Hazards
    for (let i = state.hazards.length - 1; i >= 0; i--) {
      const h = state.hazards[i];
      h.y -= scrollDy;
      h.phase += hdt * 2.6;
      if (h.reveal > 0) h.reveal = Math.max(0, h.reveal - hdt / ((h.revealDur || 2.8) * CREATURE_REVEAL_HOLD));

      // Stunned creatures (Prism Echo) drift harmlessly until they recover
      if (h.stun !== undefined && h.stun > 0) {
        h.stun = Math.max(0, h.stun - hdt);
        if (isCreature(h)) {
          h.homeY -= scrollDy;
          h.targetY -= scrollDy;
        } else if (h.type === 'jellyfish') {
          h.targetY -= scrollDy;
        }
        if (h.y < -80 || h.y > this.viewH + 220) state.hazards.splice(i, 1);
        continue;
      }

      if (h.type === 'jellyfish') {
        h.targetY -= scrollDy;
        if (h.telegraph > 0) {
          h.telegraph -= hdt;
        } else if (h.alert > 0) {
          h.alert = Math.max(0, h.alert - hdt * 0.24);
          const dx = h.targetX - h.x;
          const dy = h.targetY - h.y;
          const d = Math.hypot(dx, dy);
          if (d > 10) {
            const pulseThrust = 0.65 + 0.55 * Math.max(0, Math.sin(h.phase * 2.2));
            const spd = (88 + diff.narrowFactor * 42) * h.agitation * pulseThrust;
            h.vx = AmphiberCore.lerp(h.vx, (dx / d) * spd, 1 - Math.exp(-3.5 * hdt));
            h.vy = AmphiberCore.lerp(h.vy, (dy / d) * spd, 1 - Math.exp(-3.5 * hdt));
          }
        } else {
          h.vx = AmphiberCore.lerp(h.vx, Math.sin(h.phase * 0.7) * 18, 1 - Math.exp(-2 * hdt));
          h.vy = AmphiberCore.lerp(h.vy, Math.cos(h.phase * 0.5) * 12, 1 - Math.exp(-2 * hdt));
        }
        h.x += h.vx * hdt;
        h.y += h.vy * hdt;
      } else if (h.type === 'sleeper') {
        if (h.awake) {
          if (h.telegraph > 0) {
            h.telegraph -= hdt;
            h.reveal = Math.max(h.reveal, 0.9);
            if (h.telegraph <= 0) {
              h.dashing = true;
              h.dashTimer = 1.45;
              h.vx = h.dashVx;
              h.vy = h.dashVy;
            }
          } else if (h.dashing) {
            h.dashTimer -= hdt;
            h.x += h.vx * hdt;
            h.y += h.vy * hdt;
            h.reveal = Math.max(h.reveal, 0.75);
            if (h.dashTimer <= 0) {
              h.vx *= Math.exp(-4 * hdt);
              h.vy *= Math.exp(-4 * hdt);
            }
          }
        }
      } else if (h.type === 'coral') {
        if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - hdt);
        if (h.triggered) {
          h.telegraph -= hdt;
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

      if (isCreature(h)) {
        h.homeY -= scrollDy;
        h.targetY -= scrollDy;
        this.creatureCtx.dt = hdt;
        this.creatureCtx.playerX = state.player.x;
        this.creatureCtx.playerY = state.player.y;
        this.creatureCtx.narrow = diff.narrowFactor;
        stepCreature(h, this.creatureCtx);
      }

      // Collision with Player
      const distToPlayer = Math.hypot(h.x - state.player.x, h.y - state.player.y);
      const playerR = EVOLUTIONS[state.evolution].radius;
      const collides = mods.ghost
        ? false
        : isCreature(h)
        ? isCreatureHarmful(h) && creatureCollides(h, state.player.x, state.player.y, playerR)
        : distToPlayer < playerR + h.radius - 3;
      if (collides) {
        h.reveal = 1;
        const nx = (state.player.x - h.x) / (distToPlayer || 1);
        const ny = (state.player.y - h.y) / (distToPlayer || 1);
        this.hurtPlayer(nx, ny);
      }

      if (h.y < -80 || h.y > this.viewH + 220) {
        state.hazards.splice(i, 1);
      }
    }

    // Shockwave projectiles (pistol shrimp, sentinels, bosses)
    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      const pr = state.projectiles[i];
      pr.x += pr.vx * hdt;
      pr.y += pr.vy * hdt - scrollDy;
      pr.life -= hdt;
      if (!mods.ghost && Math.hypot(pr.x - state.player.x, pr.y - state.player.y) < pr.radius + EVOLUTIONS[state.evolution].radius) {
        this.hurtPlayer(Math.sign(pr.vx) || 0, Math.sign(pr.vy) || 0);
        pr.life = 0;
      }
      if (pr.life <= 0 || pr.y < -60 || pr.y > this.viewH + 60 || pr.x < -60 || pr.x > this.viewW + 60) {
        state.projectiles.splice(i, 1);
      }
    }
    for (let i = state.inks.length - 1; i >= 0; i--) {
      const ink = state.inks[i];
      ink.y -= scrollDy;
      ink.life -= hdt;
      ink.r += hdt * 18;
      if (ink.life <= 0 || ink.y < -ink.r) state.inks.splice(i, 1);
    }

    state.danger = this.computeDanger();

    if (this.echoTimer > 0) {
      this.echoTimer -= dt;
      if (this.echoTimer <= 0) {
        this.spawnPulseWave(state.player.x, state.player.y, this.echoRadius, 230, 2.2, false, false, [180, 160, 255]);
      }
    }

    // Update Active Sonar Pulses
    this.pools.pulses.update(dt, scrollDy * 0.55, this.boundApplyPulseToWorld);

    this.pools.particles.update(dt, scrollDy * 0.35);
    this.pools.texts.update(dt);

    this.publishSnapshot(discreteUiTransition);
  }

  /* =====================================================================
     MULTIDIRECTIONAL FLOW (Phase 3)
     ===================================================================== */

  getScreenSize(): { readonly width: number; readonly height: number } {
    return { width: this.screenW, height: this.screenH };
  }

  /** Effective scroll speed: pace table × surge × flow fairness × transition slow-down. */
  protected getEffectiveScrollSpeed(): number {
    const state = this.state;
    if (!state) return CONFIG.BASE_SCROLL_SPEED;
    const flow = state.flow;
    // Horizontal sections on portrait screens get less look-ahead: keep reaction time fair
    const fairness = Math.max(0.72, Math.min(1, this.viewH / Math.max(this.screenW, this.screenH)));
    const transition = flow.phase === 'turning' ? 0.4 : flow.phase === 'warning' ? 0.85 : 1;
    return getPacedScrollSpeed(state.depthMeters, flow.surgeMult * this.getScrollMult()) * fairness * transition;
  }

  /** Extension hooks for modes / bonuses. */
  protected getScrollMult(): number {
    return this.extras.getScrollMult() * (this.bosses.isActive() ? 0.55 : 1);
  }

  protected getHazardDensityMult(): number {
    return this.extras.getDensityMult() * this.modeRules.hazardMult * (this.bosses.isActive() ? 0.25 : 1);
  }

  protected getBiomeOverride(): number | undefined {
    return undefined;
  }

  protected isFlowEnabled(): boolean {
    return this.state ? this.state.flow.enabled && !this.bosses.isActive() : false;
  }

  protected getSliceGapBoost(): number {
    const state = this.state;
    if (!state) return 0;
    const extra = this.extras.getGapBoost();
    if (state.flow.phase !== 'stable') return 0.22 + extra;
    if (state.flow.dir === 'vortex') return 0.5 + extra;
    return extra;
  }

  private stepFlow(dt: number): void {
    const state = this.state;
    if (!state) return;
    const flow = state.flow;

    // Timed underwater events after a shift
    if (flow.eventTimer > 0) {
      flow.eventTimer = Math.max(0, flow.eventTimer - dt);
      if (flow.eventTimer === 0) {
        flow.surgeMult = 1;
        flow.swarmMult = 1;
        flow.event = 'none';
        this.publishSnapshot(true);
      }
    }

    if (flow.phase === 'stable') {
      if (flow.dir === 'vortex') state.camAngle += dt * 0.32;
      if (!this.isFlowEnabled()) return;
      const metersThisFrame = (this.getEffectiveScrollSpeed() * dt) / CONFIG.PIXELS_PER_METER;
      flow.segmentLeft -= metersThisFrame;
      if (flow.segmentLeft <= 0) {
        const next = pickNextFlow(flow.dir, state.depthMeters, flow.rng.next(), flow.rng.next());
        if (next === flow.dir) {
          flow.segmentLeft = flowSegmentLength(next, state.depthMeters, flow.rng.next());
          return;
        }
        flow.next = next;
        flow.phase = 'warning';
        flow.timer = FLOW_WARNING_SEC;
        this.audio?.playFlowWarning();
        this.vibrate('warning', 0);
        this.emitEvent({ type: 'flowWarning', from: flow.dir, to: next, depth: Math.floor(state.depthMeters) });
        this.publishSnapshot(true);
      }
      return;
    }

    if (flow.phase === 'warning') {
      flow.timer -= dt;
      if (flow.timer <= 0) {
        flow.phase = 'turning';
        flow.timer = FLOW_TURN_SEC;
        flow.swapped = false;
        flow.fromAngle = state.camAngle;
        const target = FLOW_ANGLE[flow.next];
        flow.toAngle = flow.fromAngle + angleDelta(flow.fromAngle, target);
        this.audio?.playFlowWhoosh();
        this.publishSnapshot(true);
      }
      return;
    }

    // Turning: ease camera, swap logical frame at the midpoint under a current veil
    flow.timer -= dt;
    const t = 1 - Math.max(0, flow.timer) / FLOW_TURN_SEC;
    state.camAngle = flow.fromAngle + (flow.toAngle - flow.fromAngle) * easeInOutCubic(t);
    flow.veil = Math.sin(Math.min(1, t) * Math.PI) * 0.85;
    if (!flow.swapped && t >= 0.5) {
      flow.swapped = true;
      this.swapFlowFrame(flow.next);
    }
    if (flow.timer <= 0) {
      state.camAngle = flow.toAngle;
      if (flow.dir !== 'vortex') {
        // Normalize to keep angles bounded
        state.camAngle = FLOW_ANGLE[flow.dir];
      }
      flow.phase = 'stable';
      flow.veil = 0;
      flow.segmentLeft = flowSegmentLength(flow.dir, state.depthMeters, flow.rng.next());
      flow.shifts++;
      this.runSummary.flowShifts++;
      const ev = flow.dir === 'down' ? 'none' : pickFlowEvent(state.depthMeters, flow.rng.next());
      this.startFlowEvent(ev);
      this.emitEvent({
        type: 'flowShift',
        dir: flow.dir,
        event: ev,
        depth: Math.floor(state.depthMeters),
        paceKey: getPaceTier(state.depthMeters).labelKey
      });
      this.publishSnapshot(true);
    }
  }

  private startFlowEvent(ev: FlowEventKind): void {
    const state = this.state;
    if (!state) return;
    const flow = state.flow;
    flow.event = ev;
    if (ev === 'surge') {
      flow.surgeMult = 1.35;
      flow.eventTimer = 8;
    } else if (ev === 'swarm') {
      flow.swarmMult = 1.7;
      flow.eventTimer = 10;
    } else if (ev === 'secret') {
      flow.eventTimer = 6;
      this.onSecretOpportunity();
    } else {
      flow.eventTimer = 0;
    }
  }

  /** Hook used by the secrets system (M4) to place a hidden entrance after a shift. */
  protected onSecretOpportunity(): void {
    this.extras.queueEntrance();
  }

  /**
   * Rebuilds the world in the new logical frame. The camera angle is identical before and
   * after, so Amphi keeps its exact on-screen position while the new currents rotate in.
   */
  private swapFlowFrame(next: FlowDirection): void {
    const state = this.state;
    if (!state || !this.pools) return;
    const oldW = this.viewW;
    const oldH = this.viewH;
    const oldPX = state.player.x;
    const oldPY = state.player.y;
    state.flow.dir = next;
    this.resize(this.screenW, this.screenH);
    const shiftX = (this.viewW - oldW) * 0.5;
    const shiftY = (this.viewH - oldH) * 0.5;
    state.player.x = oldPX + shiftX;
    state.player.y = oldPY + shiftY;
    state.player.vx *= 0.3;
    state.player.vy *= 0.3;
    state.steerTargetX += shiftX;
    state.steerTargetY += shiftY;
    state.visionAnchorTimer = next === 'vortex' ? 0 : VISION_ANCHOR_SEC;
    this.clampPlayerToScreen();

    state.slices.length = 0;
    state.hazards.length = 0;
    state.plankton.length = 0;
    state.currents.length = 0;
    state.projectiles.length = 0;
    state.inks.length = 0;
    const band = this.logicalFrame;
    state.lastCenterX = AmphiberCore.clamp(
      state.player.x,
      band.usableOffset + band.usableWidth * 0.3,
      band.usableOffset + band.usableWidth * 0.7
    );
    state.nextSliceY = -CONFIG.SLICE_HEIGHT * 3;
    while (state.nextSliceY < this.viewH + CONFIG.SLICE_HEIGHT * 5) {
      this.appendWorldSlice(false);
    }
    this.initMarineSnow();
  }

  /** Allowed canonical Y band for Amphi: the whole playfield (free movement). */
  private playerYBand(): { min: number; max: number } {
    return { min: PLAYER_PHYSICS.PLAYER_MIN_Y_RATIO, max: PLAYER_PHYSICS.PLAYER_MAX_Y_RATIO };
  }

  /**
   * Right after a current turn, Amphi glides once toward the side far from incoming obstacles
   * (near the top in descending currents, the far edge in lateral ones). Afterwards the player
   * moves freely; nothing keeps pulling.
   */
  private stepVisionAnchor(dt: number): void {
    const state = this.state;
    if (!state || state.visionAnchorTimer <= 0) return;
    if (state.flow.dir === 'vortex') {
      state.visionAnchorTimer = 0;
      return;
    }
    state.visionAnchorTimer = Math.max(0, state.visionAnchorTimer - dt);
    const target = this.viewH * (isLateralFlow(state.flow.dir) ? VISION_ANCHOR_Y : PLAYER_START_Y);
    const k = 1 - Math.exp(-3.2 * dt);
    state.player.y += (target - state.player.y) * k;
    state.player.vy *= 1 - k;
  }

  /** Keeps Amphi inside the visible screen even when the logical frame is larger (diagonal / vortex). */
  private clampPlayerToScreen(): void {
    const state = this.state;
    if (!state) return;
    if (state.camAngle === 0 && this.viewW === this.screenW && this.viewH === this.screenH) return;
    const frame = { width: this.viewW, height: this.viewH };
    const sp = canonicalToScreen(state.player.x, state.player.y, state.camAngle, frame, this.screenW, this.screenH, this.tmpVec);
    const m = 26;
    const cx = AmphiberCore.clamp(sp.x, m, this.screenW - m);
    const cy = AmphiberCore.clamp(sp.y, m + 40, this.screenH - m - 60);
    if (cx !== sp.x || cy !== sp.y) {
      const back = screenToCanonical(cx, cy, state.camAngle, frame, this.screenW, this.screenH, this.tmpVec);
      state.player.x = back.x;
      state.player.y = back.y;
    }
  }

  /* =====================================================================
     CREATURES, WARNINGS & DANGER
     ===================================================================== */

  private readonly creatureCtx: CreatureContext & {
    dt: number;
    playerX: number;
    playerY: number;
    narrow: number;
    viewW: number;
    viewH: number;
  } = {
    dt: 0,
    playerX: 0,
    playerY: 0,
    viewW: 1280,
    viewH: 720,
    narrow: 0,
    random: () => this.randomFn(),
    spawnProjectile: (x, y, vx, vy, rgb) => {
      if (!this.state || this.state.projectiles.length > 40) return;
      this.state.projectiles.push({ x, y, vx, vy, life: 2.4, radius: 7, rgb });
    },
    spawnInk: (x, y) => {
      if (!this.state || this.state.inks.length > 8) return;
      this.state.inks.push({ x, y, r: 40, life: 4.5, maxLife: 4.5 });
    },
    onTelegraph: (h: CreatureEntity) => {
      this.warnTelegraph(h.x, h.y);
    }
  };

  /** Audible + optional haptic warning when a creature starts preparing an attack. */
  protected warnTelegraph(x: number, y: number): void {
    if (!this.state || !this.audio) return;
    const dist = Math.hypot(x - this.state.player.x, y - this.state.player.y);
    if (dist > Math.max(this.viewW, this.viewH) * 0.8) return;
    // Directional audio follows the SCREEN, so rotate the offset by the camera angle
    const dx = x - this.state.player.x;
    const dy = y - this.state.player.y;
    const sx = dx * Math.cos(this.state.camAngle) - dy * Math.sin(this.state.camAngle);
    const pan = Math.max(-1, Math.min(1, sx / (this.screenW * 0.5)));
    const audio = this.audio as unknown as { playWarning?: (pan: number, intensity: number) => void };
    if (typeof audio.playWarning === 'function') {
      audio.playWarning(pan, Math.max(0.2, 1 - dist / 600));
    }
    if (dist < 240) this.vibrate('warning', 350);
  }

  /** 0 = calm, 1 = creatures near, 2 = attack being prepared nearby, 3 = boss / imminent threat. */
  protected computeDanger(): number {
    const state = this.state;
    if (!state) return 0;
    let danger = 0;
    const px = state.player.x;
    const py = state.player.y;
    for (let i = 0; i < state.hazards.length; i++) {
      const h = state.hazards[i];
      const d = Math.hypot(h.x - px, h.y - py);
      if (d > 320) continue;
      const tele = isCreature(h)
        ? h.telegraph > 0 || h.state === 'attack'
        : h.type === 'jellyfish'
          ? h.alert > 0.3
          : h.type === 'sleeper'
            ? h.awake && (h.telegraph > 0 || h.dashing)
            : h.triggered;
      danger = Math.max(danger, tele ? (d < 200 ? 2 : 1) : d < 180 ? 1 : 0);
    }
    if (state.projectiles.length > 0) danger = Math.max(danger, 2);
    return danger;
  }

  /* =====================================================================
     SETTINGS, META & SPECIAL ABILITIES
     ===================================================================== */

  getMetaStore(): MetaStore | null {
    return this.metaStore;
  }

  getMeta(): Readonly<MetaProfile> | null {
    return this.metaStore ? this.metaStore.get() : null;
  }

  /** Applies persisted player settings to input, audio and haptics subsystems. */
  applySettings(settings: Readonly<MetaSettings>): void {
    this.inputController?.setSteerSettings(settings.sensitivity, settings.deadzone);
    this.haptics.setEnabled(settings.vibration);
    if (this.audio && typeof (this.audio as unknown as { setSfxVolume?: (v: number) => void }).setSfxVolume === 'function') {
      (this.audio as unknown as { setSfxVolume: (v: number) => void }).setSfxVolume(settings.sfxVolume);
    }
    this.music.setVolume(settings.musicVolume);
  }

  updateSettings(patch: Partial<MetaSettings>): void {
    if (!this.metaStore || this.disposed) return;
    const next = this.metaStore.updateSettings(patch);
    this.applySettings(next.settings);
    this.publishSnapshot(true);
  }

  /** Selects the evolution used for the next dive (must be unlocked). */
  selectEvolution(id: EvolutionId): boolean {
    if (!this.metaStore || !this.state || this.disposed) return false;
    if (!this.metaStore.get().unlocks.evolutions.includes(id)) return false;
    this.metaStore.update((d) => {
      d.selection.evolution = id;
    });
    if (this.state.mode !== 'playing' && this.state.mode !== 'paused') {
      this.state.evolution = id;
      this.state.lives = this.getRunMaxLives();
    }
    this.publishSnapshot(true);
    return true;
  }

  beginSonarButton(): void {
    this.inputController?.beginSonarButton();
  }

  endSonarButton(): void {
    this.inputController?.endSonarButton();
  }

  /** Maximum lives for the current run: research armor + evolution modifier (min 1). */
  protected getRunMaxLives(): number {
    if (!this.stationData) return CONFIG.MAX_LIVES;
    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    const evo = this.state ? EVOLUTIONS[this.state.evolution] : EVOLUTIONS.larva;
    return Math.max(1, mods.maxLives + evo.bonusLives + this.getExtraLives());
  }

  /** Extension hook for run-scoped extra lives (roguelite perks). */
  protected getExtraLives(): number {
    return this.extras.mods.extraLives;
  }

  protected vibrate(pattern: HapticPattern, minGapMs = 90): void {
    this.haptics.pulse(pattern, minGapMs);
  }

  getAbilityKind(): AbilityKind {
    return EVOLUTIONS[this.state ? this.state.evolution : 'larva'].ability;
  }

  /** Activates the evolution's special ability when fully charged. Returns true on success. */
  activateAbility(): boolean {
    const state = this.state;
    if (!state || !this.pools || !this.audio || !this.stationData || this.disposed) return false;
    if (state.mode !== 'playing' || state.pendingGameOver) return false;
    if (state.abilityCharge < 1) {
      this.audio.playEmptyClick();
      return false;
    }
    const evo = EVOLUTIONS[state.evolution];
    state.abilityCharge = 0;
    state.abilityFlash = 1;
    const p = state.player;
    if (evo.ability === 'prism_echo') {
      const minDim = Math.min(this.viewW, this.viewH);
      this.spawnPulseWave(p.x, p.y, minDim * 0.95, 420, 5.2, true, false, [255, 236, 140]);
      for (let i = 0; i < state.hazards.length; i++) {
        const h = state.hazards[i];
        if (Math.hypot(h.x - p.x, h.y - p.y) < minDim * 0.42) {
          h.stun = 2.4;
          h.reveal = 1;
        }
      }
      this.audio.playSonarPing(1);
    } else if (evo.ability === 'nacre_shield') {
      state.shieldTimer = 3.6;
      this.audio.playUpgrade();
    } else {
      // Phantom dash in the current swim direction (or straight down the current)
      const sp = Math.hypot(p.vx, p.vy);
      const dirX = sp > 30 ? p.vx / sp : 0;
      const dirY = sp > 30 ? p.vy / sp : 1;
      state.dashTimer = 0.42;
      state.dashVx = dirX * 720;
      state.dashVy = dirY * 520;
      this.audio.playSonarPing(0.4);
    }
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2;
      this.pools.particles.spawn(
        p.x, p.y, Math.cos(ang) * 150, Math.sin(ang) * 150, 2.4, 0.6,
        evo.bodyRgb, 0.92
      );
    }
    this.vibrate('light', 0);
    this.runSummary.abilities++;
    this.emitEvent({
      type: 'abilityActivated',
      abilityId: evo.ability,
      chargeRatio: 1,
      energyCost: 0,
      depth: Math.floor(state.depthMeters)
    });
    this.publishSnapshot(true);
    return true;
  }

  private stepAbility(dt: number): void {
    const state = this.state;
    if (!state) return;
    const evo = EVOLUTIONS[state.evolution];
    const before = state.abilityCharge;
    state.abilityCharge = Math.min(1, state.abilityCharge + (dt / evo.abilityCooldown) * this.getAbilityRechargeMult());
    if (before < 1 && state.abilityCharge >= 1) this.publishSnapshot(true);
    if (state.abilityFlash > 0) state.abilityFlash = Math.max(0, state.abilityFlash - dt * 2.2);
    if (state.shieldTimer > 0) state.shieldTimer = Math.max(0, state.shieldTimer - dt);
    if (state.dashTimer > 0) {
      state.dashTimer = Math.max(0, state.dashTimer - dt);
      const k = state.dashTimer > 0.12 ? 1 : state.dashTimer / 0.12;
      state.player.x = AmphiberCore.clamp(
        state.player.x + state.dashVx * k * dt,
        PLAYER_PHYSICS.PLAYER_MARGIN_X,
        this.viewW - PLAYER_PHYSICS.PLAYER_MARGIN_X
      );
      state.player.y = AmphiberCore.clamp(
        state.player.y + state.dashVy * k * dt,
        this.viewH * PLAYER_PHYSICS.PLAYER_MIN_Y_RATIO,
        this.viewH * PLAYER_PHYSICS.PLAYER_MAX_Y_RATIO
      );
      state.steerTargetX = state.player.x;
      state.steerTargetY = state.player.y;
      if (this.pools && Math.random() < 0.9) {
        this.pools.particles.spawn(state.player.x, state.player.y, 0, 0, 3.2, 0.35, evo.bodyRgb, 0.9);
      }
    }
  }

  /** Extension hook for ability recharge speed (perks / bonuses). */
  /* =====================================================================
     MODES, BOSSES, PROGRESSION & CHECKPOINTS (Phases 8–9)
     ===================================================================== */

  /** Selects a game mode (persisted) — takes effect on the next dive. */
  selectMode(mode: GameModeId): void {
    if (!MODES[mode]) return;
    this.metaStore?.update((p) => {
      p.selection.mode = mode;
    }, true);
    this.publishSnapshot(true);
  }

  getRunMode(): GameModeId {
    return this.runMode;
  }

  getLastRewards(): RunRewards | null {
    return this.lastRewards;
  }

  /** Resumes an interrupted expedition from the saved checkpoint. */
  resumeCheckpoint(fromUserGesture = true): boolean {
    const meta = this.metaStore;
    const cp = meta?.get().checkpoint;
    if (!meta || !cp || !this.initialized || this.disposed) return false;
    meta.update((p) => {
      p.selection.mode = cp.mode;
      p.selection.evolution = cp.evolution;
    }, true);
    this.startDive(fromUserGesture, cp.seed);
    const state = this.state;
    if (!state) return false;
    state.depthMeters = cp.depth;
    state.bonusPoints = Math.max(0, cp.score - Math.round(cp.depth));
    state.planktonCount = cp.plankton;
    for (const [id, n] of Object.entries(cp.perks)) {
      (this.extras.perks as Record<string, number>)[id] = n;
    }
    this.extras.refreshMods();
    this.extras.syncToDepth(cp.depth);
    this.bosses.reset(cp.depth);
    state.lives = Math.max(1, Math.min(this.getRunMaxLives(), cp.lives));
    state.tutorialTimer = 0;
    this.publishSnapshot(true);
    return true;
  }

  hasCheckpoint(): boolean {
    return !!this.metaStore?.get().checkpoint;
  }

  private saveCheckpoint(): void {
    const state = this.state;
    if (!state || !this.metaStore || !this.modeRules.checkpoints) return;
    if (state.depthMeters < 150 || this.bosses.isActive() || this.extras.isInSecret()) return;
    const cp: RunCheckpoint = {
      mode: this.runMode,
      evolution: state.evolution,
      seed: state.runSeed,
      depth: Math.floor(state.depthMeters),
      score: Math.floor(state.depthMeters) + state.bonusPoints,
      lives: state.lives,
      plankton: state.planktonCount,
      perks: { ...(this.extras.perks as Record<string, number>) },
      savedAt: this.nowFn()
    };
    this.metaStore.update((p) => {
      p.checkpoint = cp;
    });
  }

  private stepModeRules(dt: number): void {
    const state = this.state;
    if (!state) return;
    const rules = this.modeRules;
    if (rules.timeLimit !== null && state.runTime >= rules.timeLimit) {
      this.runSummary.completed = true;
      this.endRun();
      return;
    }
    this.checkpointTimer += dt;
    if (this.checkpointTimer >= 5) {
      this.checkpointTimer = 0;
      this.saveCheckpoint();
    }
  }

  private onBossSpawn(): void {
    const b = this.bosses.boss;
    const state = this.state;
    if (!b || !state) return;
    state.hazards.length = 0;
    this.setBossMusic(true, 1);
    this.audio?.playBossRoar();
    this.vibrate('heavy', 0);
    state.trauma = Math.max(state.trauma, 0.5);
    this.emitEvent({ type: 'bossSpawn', bossId: b.def.id, hp: b.maxHp });
    this.publishSnapshot(true);
  }

  private onBossDefeated(b: BossState): void {
    const state = this.state;
    this.setBossMusic(false);
    this.music.playStinger('victory');
    this.vibrate('heavy', 0);
    if (state) {
      this.addRunScore(b.def.score, b.x, b.y - b.def.radius, '#ffd970');
      state.trauma = Math.max(state.trauma, 0.8);
    }
    this.spawnBurst(b.x, b.y, b.def.rgb, 40);
    if (b.def.id === 'leviathan') {
      this.runSummary.leviathan = true;
      if (this.modeRules.goalDepth !== null) {
        this.runSummary.completed = true;
        this.victoryTimer = 2.8;
      }
    } else {
      this.runSummary.minibosses++;
    }
    this.emitEvent({ type: 'bossDefeated', bossId: b.def.id });
    if (this.victoryTimer <= 0) this.extras.requestPerkChoice();
    this.publishSnapshot(true);
  }

  /** Applies equipped cosmetics (purely visual) to the render cache when they change. */
  private refreshCosmetics(cache: { bodyTint: readonly [number, number, number] | undefined; hat: string | undefined }): void {
    const sel = this.metaStore?.get().selection;
    if (!sel) return;
    const key = `${sel.skin}|${sel.hat}|${sel.trail}`;
    if (key === this.cosmeticKey) return;
    this.cosmeticKey = key;
    const skin = getCosmetic(sel.skin);
    cache.bodyTint = skin && skin.id !== 'skin_default' ? skin.rgb : undefined;
    cache.hat = sel.hat && sel.hat !== 'hat_none' ? sel.hat : undefined;
    const trail = getCosmetic(sel.trail);
    this.trailRgb = trail && trail.id !== 'trail_default' ? trail.rgb : null;
  }

  private getBossSnapshot(): HudSnapshot['boss'] {
    const b = this.bosses.boss;
    if (!b || b.defeated || b.retreating) return null;
    return { id: b.def.id, hp: b.hp, maxHp: b.maxHp, phase: b.phase, exposed: b.exposed > 0 };
  }

  private getAccountSnapshot(): HudSnapshot['account'] {
    const meta = this.metaStore?.get();
    if (!meta) return { level: 1, xpInto: 0, xpNeed: 200, pearls: 0, mode: 'endless', checkpointDepth: null };
    const lv = levelFromXp(meta.account.xp);
    return {
      level: lv.level,
      xpInto: lv.into,
      xpNeed: lv.need,
      pearls: meta.account.pearls,
      mode: meta.selection.mode,
      checkpointDepth: meta.checkpoint ? meta.checkpoint.depth : null
    };
  }

  /* =====================================================================
     ADAPTIVE MUSIC (Phase 6)
     ===================================================================== */

  /** Set by the boss system: switches to the Leviathan theme and its phase layers. */
  setBossMusic(active: boolean, phase = 1): void {
    this.bossActive = active;
    this.bossPhase = active ? phase : 0;
    this.music.setBossPhase(this.bossPhase);
  }

  playMusicStinger(kind: 'victory' | 'defeat' | 'secret' | 'biome'): void {
    this.music.playStinger(kind);
  }

  private stepMusic(): void {
    const state = this.state;
    const audio = this.audio;
    if (!state || !audio) return;
    if (!this.music.isAttached()) {
      const ctx = audio.getContext();
      if (!ctx || !this.music.attach(ctx)) return;
      const settings = this.metaStore ? this.metaStore.get().settings : DEFAULT_SETTINGS;
      this.music.setVolume(settings.musicVolume);
    }
    this.music.setMuted(audio.muted);
    const theme = selectMusicTheme({
      mode: state.mode === 'gameover' || state.mode === 'shop' ? 'title' : state.mode,
      biomeIdx: state.biomeIdx,
      inSecret: this.extras.isInSecret(),
      flowEvent: state.flow.event,
      boss: this.bossActive
    });
    this.music.setTheme(theme);
    if (state.mode === 'playing') {
      const tierIdx = PACE_TIERS.indexOf(getPaceTier(state.depthMeters));
      this.music.setIntensity(0.25 + (Math.max(0, tierIdx) / Math.max(1, PACE_TIERS.length - 1)) * 0.75);
      this.music.setDanger(Math.min(1, state.danger / 2.5));
    } else {
      this.music.setIntensity(0.2);
      this.music.setDanger(0);
    }
    this.music.update();
  }

  protected getAbilityRechargeMult(): number {
    return this.extras.mods.abilityRechargeMult;
  }

  /* =====================================================================
     RUN EXTRAS (Phases 4–5)
     ===================================================================== */

  /** Chooses one of the three offered perks; resumes the dive. */
  choosePerk(id: BonusId): boolean {
    const ok = this.extras.choosePerk(id);
    if (ok) this.publishSnapshot(true);
    return ok;
  }

  /** Test / debug helper: starts a current shift toward `dir` right now. */
  forceFlowShift(dir: FlowDirection): void {
    const state = this.state;
    if (!state || state.mode !== 'playing' || state.flow.phase !== 'stable' || state.flow.dir === dir) return;
    state.flow.next = dir;
    state.flow.phase = 'warning';
    state.flow.timer = FLOW_WARNING_SEC;
    this.publishSnapshot(true);
  }

  /** Test / debug helper: Amphi's on-screen position and the screen size. */
  getPlayerScreenPosition(): { x: number; y: number; screenW: number; screenH: number } | null {
    const state = this.state;
    if (!state) return null;
    const p = canonicalToScreen(state.player.x, state.player.y, state.camAngle, { width: this.viewW, height: this.viewH }, this.screenW, this.screenH, { x: 0, y: 0 });
    return { x: p.x, y: p.y, screenW: this.screenW, screenH: this.screenH };
  }

  /** Test / debug helper: forces a perk draft now. */
  requestPerkChoice(): void {
    this.extras.requestPerkChoice();
    this.publishSnapshot(true);
  }

  private addRunScore(points: number, x: number, y: number, color: string): void {
    if (!this.state) return;
    const pts = Math.round(points * this.extras.mods.scoreMult);
    this.state.bonusPoints += pts;
    this.pools?.texts.spawn(x, y - 10, `+${pts}`, color);
  }

  private spawnBurst(x: number, y: number, rgb: readonly [number, number, number], count: number): void {
    if (!this.pools) return;
    for (let k = 0; k < count; k++) {
      const ang = this.randomFn() * Math.PI * 2;
      const spd = 40 + this.randomFn() * 110;
      this.pools.particles.spawn(x, y, Math.cos(ang) * spd, Math.sin(ang) * spd, 2.2, 0.55, rgb, 0.93);
    }
  }

  private playExtrasSound(kind: ExtrasSound): void {
    const audio = this.audio;
    if (!audio) return;
    if (kind === 'bonus') audio.playBonus();
    else if (kind === 'secret') audio.playSecret();
    else if (kind === 'choice') audio.playChoice();
    else audio.playWarning(0, 0.6);
  }

  private onExtrasEvent(event: ExtrasEvent): void {
    if (event.type === 'secretFound' || event.type === 'perkOffer') this.vibrate('light', 0);
    if (event.type === 'secretFound') {
      this.music.playStinger('secret');
      this.runSummary.secrets++;
      if (!this.runSummary.secretTypes.includes(event.secretType)) this.runSummary.secretTypes.push(event.secretType);
    } else if (event.type === 'secretComplete' && event.success) {
      this.runSummary.secretsCompleted++;
    } else if (event.type === 'bonusCollected') {
      this.runSummary.bonuses++;
    } else if (event.type === 'perkChosen') {
      this.runSummary.perks++;
    }
    this.emitEvent(event);
    this.publishSnapshot(true);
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
    cache.camAngle = this.state.camAngle;
    cache.evolution = this.state.evolution;
    cache.shieldTimer = this.state.shieldTimer;
    cache.dashTimer = this.state.dashTimer;
    cache.abilityFlash = this.state.abilityFlash;
    cache.projectiles = this.state.projectiles;
    cache.inks = this.state.inks;
    const targetDark =
      this.state.mode === 'title'
        ? 0.2
        : Math.min(0.92, (BIOMES[this.state.biomeIdx] || BIOMES[0]).darkness + Math.min(0.14, this.state.depthMeters / 22000));
    this.darknessSmoothed += (targetDark - this.darknessSmoothed) * 0.02;
    cache.darkness = this.darknessSmoothed;
    cache.depth = this.state.depthMeters;
    cache.biomeIdx = this.state.biomeIdx;
    cache.danger = this.state.danger;
    const settings = this.metaStore ? this.metaStore.get().settings : DEFAULT_SETTINGS;
    cache.reducedFlashes = settings.reducedFlashes;
    cache.screenShake = settings.screenShake;
    cache.quality = settings.quality;
    cache.logicalW = this.viewW;
    cache.logicalH = this.viewH;
    cache.flowVeil = this.state.flow.veil;
    cache.flowDir = this.state.flow.dir;
    cache.secretTint = this.extras.getSecretTint();
    cache.secretStrength = this.extras.getSecretStrength();
    cache.bubbles = this.extras.bubbles;
    cache.ghost = this.extras.mods.ghost;
    cache.boss = this.bosses.boss;
    this.refreshCosmetics(cache);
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
      maxLives: this.getRunMaxLives(),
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
      lastRun: this.lastRunSummary,
      evolution: this.state.evolution,
      abilityKind: EVOLUTIONS[this.state.evolution].ability,
      abilityCharge: Math.floor(this.state.abilityCharge * 20) / 20,
      abilityReady: this.state.abilityCharge >= 1,
      shieldActive: this.state.shieldTimer > 0,
      settings: this.metaStore ? this.metaStore.get().settings : DEFAULT_SETTINGS,
      flow: {
        dir: this.state.flow.dir,
        phase: this.state.flow.phase,
        next: this.state.flow.next,
        event: this.state.flow.event
      },
      run: this.extras.getSnapshot(),
      runMode: this.runMode,
      timeLeft: this.modeRules.timeLimit !== null ? Math.max(0, Math.ceil(this.modeRules.timeLimit - this.state.runTime)) : null,
      boss: this.getBossSnapshot(),
      rewards: this.lastRewards,
      completed: this.runSummary.completed,
      account: this.getAccountSnapshot()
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
    this.music.dispose();
    if (this.audio) {
      this.audio.dispose();
    }
    if (this.saveManager) {
      this.saveManager.dispose();
    }
    if (this.metaStore) {
      this.metaStore.dispose();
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
    this.state.projectiles.length = 0;
    this.state.inks.length = 0;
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
    this.state.lives = this.getRunMaxLives();
    this.state.energy = CONFIG.MAX_ENERGY;
    this.state.energyGhost = CONFIG.MAX_ENERGY;
    this.state.invulnTimer = 0;
    this.state.hitstopTimer = 0;
    this.state.defeatTimer = 0;
    this.state.pendingGameOver = false;
    this.state.trauma = 0;

    this.state.evolution = this.metaStore ? this.metaStore.get().selection.evolution : 'larva';
    this.state.lives = this.getRunMaxLives();
    this.state.abilityCharge = 0.5;
    this.state.shieldTimer = 0;
    this.state.dashTimer = 0;
    this.state.abilityFlash = 0;
    this.state.steerTargetActive = false;
    this.state.camAngle = 0;
    this.extras.reset();
    this.echoTimer = 0;
    this.extras.perksEnabled = this.modeRules.perks;
    this.extras.secretsEnabled = this.modeRules.secrets;
    this.bosses.enabled = this.modeRules.bosses;
    this.bosses.reset(0);
    this.setBossMusic(false);
    this.runSummary = createRunSummary(this.runMode, this.state.evolution);
    this.checkpointTimer = 0;
    this.victoryTimer = 0;

    this.state.player.x = this.viewW * 0.5;
    this.state.player.y = this.viewH * PLAYER_START_Y;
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

    // Reset palette immediately to Turquoise Reef
    for (let c = 0; c < 3; c++) {
      this.activePalette.bgTop[c] = BIOMES[0].bgTop[c];
      this.activePalette.bgBottom[c] = BIOMES[0].bgBottom[c];
      this.activePalette.wall[c] = BIOMES[0].wallColor[c];
      this.activePalette.accent[c] = BIOMES[0].accentColor[c];
      this.activePalette.hazard[c] = BIOMES[0].hazardColor[c];
      this.activePalette.current[c] = BIOMES[0].currentColor[c];
    }

    // Reset multidirectional flow to a plain descent with a deterministic schedule
    const flow = this.state.flow;
    flow.dir = 'down';
    flow.phase = 'stable';
    flow.timer = 0;
    flow.next = 'down';
    flow.fromAngle = 0;
    flow.toAngle = 0;
    flow.swapped = false;
    flow.veil = 0;
    flow.event = 'none';
    flow.eventTimer = 0;
    flow.surgeMult = 1;
    flow.swarmMult = 1;
    flow.shifts = 0;
    flow.rng = createSeededRng((this.state.runSeed ^ 0x9e3779b9) >>> 0);
    flow.segmentLeft = 280 + flow.rng.next() * 60;
    flow.enabled = this.modeRules.flows;
    this.resize(this.screenW, this.screenH);
    // resize() still sees the title mode here and would park Amphi at the menu showcase slot
    this.state.player.x = this.viewW * 0.5;
    this.state.player.y = this.viewH * PLAYER_START_Y;
    this.state.steerTargetX = this.state.player.x;
    this.state.steerTargetY = this.state.player.y;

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
        viewW: this.logicalFrame.usableWidth,
        usableOffset: this.logicalFrame.usableOffset,
        sliceY: this.state.nextSliceY,
        projectedDepth,
        sliceCounter: this.state.sliceCounter,
        allowSpawns: allowSpawns && this.state.flow.phase === 'stable',
        gapBoost: this.getSliceGapBoost(),
        hazardDensityMult: this.state.flow.swarmMult * this.getHazardDensityMult(),
        biomeOverride: this.getBiomeOverride()
      },
      this.state.worldRng
    );
    const last = this.state.slices[this.state.slices.length - 1];
    if (last) {
      this.extras.onSliceAppended(last, allowSpawns && this.state.flow.phase === 'stable', projectedDepth);
    }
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
      this.pools.texts.spawn(this.state.player.x, this.state.player.y - 24, this.metaStore?.get().settings.locale === 'en' ? 'Low Echo' : 'Eco bajo', '#ff7b93');
      return;
    }

    const xm = this.extras.mods;
    this.state.energy = Math.max(0, this.state.energy - params.cost * xm.sonarCostMult);
    this.state.timeSincePulse = 0;
    this.extras.onPlayerPulse();
    this.runSummary.pulses++;
    if (params.isCharged) this.runSummary.chargedPulses++;
    if (xm.doublePulse) {
      this.echoTimer = 0.32;
      this.echoRadius = params.maxRadius * xm.sonarRadiusMult * 0.8;
    }
    this.state.stealthStreak = 1;

    this.state.player.squashX = params.isCharged ? 1.32 : 1.18;
    this.state.player.squashY = params.isCharged ? 0.74 : 0.85;

    const rgb: readonly [number, number, number] = params.isCharged
      ? [168, 180, 255]
      : [72, 240, 255];
    this.spawnPulseWave(
      this.state.player.x,
      this.state.player.y,
      params.maxRadius * xm.sonarRadiusMult,
      params.speed,
      params.revealDuration * xm.revealMult,
      params.isCharged,
      false,
      rgb
    );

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
    this.music.duck(params.isCharged ? 0.6 : 0.4, params.isCharged ? 0.9 : 0.5);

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
    if (!wave.isCoral) {
      this.extras.onPulseWave(wave.x, wave.y, rMin, rMax, wave.isCharged);
      if (this.extras.mods.stunPulses && state.mode === 'playing') {
        for (let i = 0; i < state.hazards.length; i++) {
          const h = state.hazards[i];
          const d = Math.hypot(h.x - wave.x, h.y - wave.y);
          if (d >= rMin && d <= rMax) h.stun = Math.max(h.stun ?? 0, 1.1);
        }
      }
    }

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

    // Bosses: sound is the weapon
    if (!wave.isCoral && this.bosses.boss) {
      const prism = wave.isCharged && wave.r === 255 && wave.g === 236;
      this.bosses.onWave(wave.seed, wave.x, wave.y, rMin, rMax, prism ? 2 : wave.isCharged ? 1 : 0);
    }

    // 4. Illuminate and wake/attract sound-reactive hazards
    for (let i = 0; i < state.hazards.length; i++) {
      const h = state.hazards[i];
      const d = Math.hypot(h.x - wave.x, h.y - wave.y);
      if (d >= rMin && d <= rMax) {
        if (!wave.isCoral && state.mode === 'playing' && !this.revealedSet.has(h)) {
          this.revealedSet.add(h);
          this.runSummary.revealed[h.type] = (this.runSummary.revealed[h.type] ?? 0) + 1;
        }
        h.reveal = 1;
        h.revealDur = Math.max(h.revealDur, wave.revealDuration);

        if (wave.isCoral && h.type === 'coral') continue;

        if (isCreature(h)) {
          if (h.stun !== undefined && h.stun > 0 && h.type !== 'sentinel') continue;
          reactCreatureToPulse(h, wave, this.creatureCtx);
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
          if (h.telegraph <= 0) {
            h.telegraph = reaction.telegraph;
            this.warnTelegraph(h.x, h.y);
          }
          h.targetX = reaction.targetX;
          h.targetY = reaction.targetY;
          h.agitation = reaction.agitation;
        } else if (h.type === 'sleeper' && !h.awake && 'dashVx' in reaction) {
          h.awake = true;
          h.telegraph = reaction.telegraph;
          this.warnTelegraph(h.x, h.y);
          h.dashVx = reaction.dashVx;
          h.dashVy = reaction.dashVy;
          h.angle = Math.atan2(h.dashVy, h.dashVx);
        } else if (h.type === 'coral' && 'triggered' in reaction && reaction.triggered) {
          h.triggered = true;
          h.telegraph = reaction.telegraph;
          h.cooldown = reaction.cooldown;
          this.warnTelegraph(h.x, h.y);
        }
      }
    }
  }

  private hurtPlayer(knockX: number, knockY: number): void {
    if (!this.state || !this.stationData || !this.pools || !this.audio) return;
    if (this.state.shieldTimer > 0 || this.state.dashTimer > 0) {
      // Nacre shield / phantom dash absorb the impact with a soft bounce
      if (this.state.shieldTimer > 0) {
        this.state.player.vx = knockX * 180;
        this.state.player.vy = knockY * 120;
      }
      return;
    }

    if (this.modeRules.noDamage) {
      // Tranquil reef: gentle bounce, no damage
      this.state.player.vx = knockX * 160;
      this.state.player.vy = knockY * 110;
      return;
    }
    if (this.state.invulnTimer <= 0 && this.extras.consumeBubble()) {
      this.state.invulnTimer = 0.8;
      this.state.player.vx = knockX * 200;
      this.state.player.vy = knockY * 140;
      this.publishSnapshot(true);
      return;
    }

    const res = AmphiberCore.applyDamage({
      invulnTimer: this.state.invulnTimer,
      lives: this.state.lives
    });
    if (!res.tookDamage) return;

    const mods = AmphiberCore.getUpgradeModifiers(this.stationData.upgrades);
    this.extras.onPlayerHurt();
    this.runSummary.hits++;
    this.state.lives = res.lives;
    this.state.invulnTimer = mods.invulnDuration + this.extras.mods.invulnBonus;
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
      const rgb: readonly [number, number, number] =
        i % 3 === 0 ? [255, 97, 125] : [72, 240, 255];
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
    this.vibrate(res.gameOver ? 'heavy' : 'medium', 0);
    this.emitEvent({
      type: 'damage',
      livesRemaining: res.lives,
      lostLifeIndex: res.lives,
      isFatal: res.gameOver
    });
    this.publishSnapshot(true);

    if (res.gameOver) {
      this.state.pendingGameOver = true;
      this.music.playStinger('defeat');
      this.state.defeatTimer = CONFIG.DEFEAT_BEAT_DURATION;
      this.audio.updateChargeHum(false, 0);
    }
  }

  private snapshotsEqual(a: HudSnapshot | null, b: HudSnapshot | null): boolean {
    if (!a || !b) return false;
    return deepEqual(a, b);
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
