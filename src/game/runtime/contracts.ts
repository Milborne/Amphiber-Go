import type { BossId } from '../systems/bosses';
import type { RunRewards } from '../meta/progression';
import type { GameModeId } from '../meta/metaStore';
import type { ExtrasEvent, RunExtrasSnapshot } from '../systems/runExtras';
import type { BiomeId, UpgradeId, UpgradeLevels } from '../core/types';
import type { GameMode } from '../input/inputController';
import type { SoundEngine, SoundEngineOptions } from '../../audio/soundEngine';
import type { SaveManager, SaveManagerOptions } from '../../platform/saveManager';
import type { GameEngine } from './gameEngine';
import type { MetaStore, MetaStoreOptions } from '../meta/metaStore';
import type { EvolutionId, MetaSettings } from '../meta/metaStore';
import type { AbilityKind } from '../content/evolutions';
import type { FlowDirection, FlowEventKind } from '../core/flow';

export type { GameMode };

/**
 * Localization readiness contract prepared for Spanish-first UI ('es')
 * with future English ('en') support. Copy migration happens in a later phase.
 */
export type LocaleCode = 'es' | 'en';
export const DEFAULT_LOCALE: LocaleCode = 'es';

/**
 * Lifecycle status of the React-to-Canvas GameHost boundary.
 */
export type GameHostLifecycleState = 'idle' | 'mounted' | 'disposed';

/**
 * Controls whether imperative DOM mutations run inside `legacyRuntime.js`
 * (`'legacy-dom'`) or React UI components drive HUD and overlays directly
 * from throttled snapshots and discrete events (`'react'`).
 */
export type RuntimeUiMode = 'react' | 'legacy-dom';

/**
 * Read-only biome notification toast state emitted via snapshots.
 */
export interface BiomeToastSnapshot {
  readonly visible: boolean;
  readonly depthLabel: string;
  readonly biomeName: string;
}

/**
 * Summary of the most recently completed dive for the Game Over screen.
 */
export interface RunSummarySnapshot {
  readonly depth: number;
  readonly score: number;
  readonly bestDepth: number;
  readonly isNewBestDepth: boolean;
  readonly planktonCount: number;
  readonly bonusPoints: number;
  readonly biomeId: BiomeId;
  readonly biomeName: string;
}

/**
 * Throttled read-only snapshot emitted from the Canvas engine to React UI layers.
 * React must never subscribe at 60 FPS; snapshots are pushed only when discrete
 * display values change and subject to throttling.
 */
export interface HudSnapshot {
  readonly mode: GameMode;
  readonly depth: number;
  readonly biomeId: BiomeId;
  readonly biomeName: string;
  readonly biomeIndex: number;
  readonly score: number;
  readonly energy: number;
  readonly energyGhost: number;
  readonly maxEnergy: number;
  readonly isBlind: boolean;
  readonly isCharging: boolean;
  readonly chargeRatio: number;
  readonly lives: number;
  readonly maxLives: number;
  readonly planktonCount: number;
  readonly planktonBank: number;
  readonly stealthStreak: number;
  readonly bestDepth: number;
  readonly muted: boolean;
  readonly upgrades: Readonly<UpgradeLevels>;
  readonly tutorialVisible: boolean;
  readonly biomeToast: BiomeToastSnapshot;
  readonly shopReturnMode: 'title' | 'gameover';
  readonly hasAffordableUpgrade: boolean;
  readonly lastRun: RunSummarySnapshot | null;
  /** Selected / active evolution. */
  readonly evolution: EvolutionId;
  readonly abilityKind: AbilityKind;
  /** Special ability charge 0..1 (quantized to 0.05). */
  readonly abilityCharge: number;
  readonly abilityReady: boolean;
  readonly shieldActive: boolean;
  /** Persisted player settings (control layout, volumes, locale, quality). */
  readonly settings: Readonly<MetaSettings>;
  /** Multidirectional current state for HUD warnings. */
  readonly flow: {
    readonly dir: FlowDirection;
    readonly phase: 'stable' | 'warning' | 'turning';
    readonly next: FlowDirection;
    readonly event: FlowEventKind;
  };
  /** Roguelite run state: perks, timed bonuses, pending draft, active secret zone. */
  readonly run: RunExtrasSnapshot;
  /** Mode of the current / last dive. */
  readonly runMode: GameModeId;
  /** Seconds left in time-limited modes, else null. */
  readonly timeLeft: number | null;
  readonly boss: {
    readonly id: BossId;
    readonly hp: number;
    readonly maxHp: number;
    readonly phase: number;
    readonly exposed: boolean;
  } | null;
  /** Rewards of the last finished run (results screen). */
  readonly rewards: RunRewards | null;
  /** Mode objective reached in the current / last run. */
  readonly completed: boolean;
  readonly account: {
    readonly level: number;
    readonly xpInto: number;
    readonly xpNeed: number;
    readonly pearls: number;
    readonly mode: GameModeId;
    readonly checkpointDepth: number | null;
  };
}

/**
 * Discrete ability identifiers prepared for sonar and future evolution abilities.
 */
export type AbilityId = 'sonar_tap' | 'sonar_charged' | (string & {});

/**
 * Discrete gameplay events emitted across the engine-to-React boundary.
 */
export type GameEngineEvent =
  | {
      readonly type: 'modeChange';
      readonly mode: GameMode;
      readonly previousMode: GameMode;
    }
  | {
      readonly type: 'pause';
      readonly depth: number;
      readonly biomeId: BiomeId;
      readonly biomeName: string;
    }
  | {
      readonly type: 'resume';
      readonly depth: number;
      readonly biomeId: BiomeId;
      readonly biomeName: string;
    }
  | {
      readonly type: 'damage';
      readonly livesRemaining: number;
      readonly lostLifeIndex: number;
      readonly isFatal: boolean;
    }
  | {
      readonly type: 'upgradePurchased';
      readonly upgradeId: UpgradeId;
      readonly newLevel: number;
      readonly planktonBank: number;
    }
  | {
      readonly type: 'runComplete';
      readonly depth: number;
      readonly score: number;
      readonly bestDepth: number;
      readonly isNewBestDepth: boolean;
      readonly planktonCount: number;
      readonly bonusPoints: number;
      readonly planktonBank: number;
      readonly biomeId: BiomeId;
      readonly biomeName: string;
    }
  | {
      readonly type: 'biomeTransition';
      readonly biomeId: BiomeId;
      readonly biomeName: string;
      readonly biomeIndex: number;
      readonly depth: number;
      readonly milestoneMeters: number;
    }
  | {
      readonly type: 'flowWarning';
      readonly from: FlowDirection;
      readonly to: FlowDirection;
      readonly depth: number;
    }
  | {
      readonly type: 'flowShift';
      readonly dir: FlowDirection;
      readonly event: FlowEventKind;
      readonly depth: number;
      readonly paceKey: string;
    }
  | {
      readonly type: 'abilityActivated';
      readonly abilityId: AbilityId;
      readonly chargeRatio: number;
      readonly energyCost: number;
      readonly depth: number;
    }
  | ExtrasEvent
  | { readonly type: 'bossSpawn'; readonly bossId: BossId; readonly hp: number }
  | { readonly type: 'bossPhase'; readonly bossId: BossId; readonly phase: number }
  | { readonly type: 'bossDefeated'; readonly bossId: BossId }
  | { readonly type: 'bossRetreat'; readonly bossId: BossId };

export type HudSnapshotListener = (snapshot: HudSnapshot) => void;
export type GameEngineEventListener = (event: GameEngineEvent) => void;

export interface SnapshotSubscriptionOptions {
  /** Emit the current snapshot immediately upon subscribing. Defaults to true. */
  immediate?: boolean;
}

/**
 * Diagnostics exposed strictly for automated lifecycle verification tests.
 * Never rendered in user-facing UI.
 */
export interface RuntimeDiagnostics {
  readonly isRunning: boolean;
  readonly isDisposed: boolean;
  readonly uiMode: RuntimeUiMode;
  readonly legacyAdapterActive: boolean;
  readonly activeRafCount: number;
  readonly startCount: number;
  readonly audioCreateCount: number;
  readonly audioInitCount: number;
  readonly saveManagerCreateCount: number;
  readonly attachedListenerCount: number;
  readonly snapshotEmitCount: number;
}

/**
 * Options for constructing the compatibility runtime or GameHost.
 * All host dependencies default to standard browser globals and can be
 * overridden in tests for deterministic lifecycle verification.
 */
export interface GameRuntimeOptions {
  readonly document?: Document;
  readonly window?: Window;
  readonly requestAnimationFrame?: (cb: FrameRequestCallback) => number;
  readonly cancelAnimationFrame?: (id: number) => void;
  readonly now?: () => number;
  readonly snapshotThrottleMs?: number;
  readonly uiMode?: RuntimeUiMode;
  readonly createSaveManager?: (options?: SaveManagerOptions) => SaveManager;
  readonly createSoundEngine?: (options?: SoundEngineOptions) => SoundEngine;
  readonly onSnapshot?: HudSnapshotListener;
  readonly onEvent?: GameEngineEventListener;
  readonly createMetaStore?: (options?: MetaStoreOptions) => MetaStore;
}

/**
 * Controlled interface exposed by the AMPHIBER-GO runtime host boundary.
 *
 * Phase 0.3B boundary:
 * - Simulation is owned by `GameEngine` (`gameEngine.ts`).
 * - Canvas 2D drawing is owned by `CanvasRenderer` (`canvasRenderer.ts`).
 * - `legacyRuntime.js` composes engine + renderer + RAF loop + browser listeners,
 *   while preserving optional legacy DOM synchronization for non-React callers.
 */
export interface LegacyGameRuntime {
  start(): void;
  dispose(): void;
  isRunning(): boolean;
  getSnapshot(): HudSnapshot;
  subscribeSnapshot(listener: HudSnapshotListener, options?: SnapshotSubscriptionOptions): () => void;
  subscribeEvents(listener: GameEngineEventListener): () => void;
  startDive(fromUserGesture?: boolean, customSeed?: number | null): void;
  pauseGame(): void;
  resumeGame(): void;
  returnToTitle(): void;
  openResearchStation(returnMode?: 'title' | 'gameover'): void;
  closeResearchStation(): void;
  buyUpgrade(upgradeId: UpgradeId): boolean;
  toggleMute(fromUserGesture?: boolean): boolean;
  getDiagnostics(): RuntimeDiagnostics;
  /** Direct access to the simulation engine for extended commands (abilities, settings, modes, perks). */
  getEngine(): GameEngine | null;
}
