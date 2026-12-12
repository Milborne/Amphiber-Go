import { createLegacyGameRuntime } from './legacyRuntime';
import type {
  GameEngineEventListener,
  GameHostLifecycleState,
  GameRuntimeOptions,
  HudSnapshot,
  HudSnapshotListener,
  LegacyGameRuntime,
  RuntimeDiagnostics,
  SnapshotSubscriptionOptions
} from './contracts';

/**
 * Global active runtime registry ensuring the browser never runs two
 * overlapping AMPHIBER-GO gameplay loops simultaneously.
 */
const activeHosts = new Set<GameHost>();

export function getActiveGameHostCount(): number {
  return activeHosts.size;
}

export interface GameHostOptions extends GameRuntimeOptions {
  /** Optional custom factory for tests. Defaults to `createLegacyGameRuntime`. */
  readonly createRuntime?: (options?: GameRuntimeOptions) => LegacyGameRuntime;
}

/**
 * React-to-Canvas GameHost boundary for AMPHIBER-GO.
 *
 * Responsibilities:
 * - Initializes the legacy Canvas 2D gameplay runtime strictly once per mount,
 *   only after the host DOM tree (`#game-canvas` and overlay nodes) exists.
 * - Guarantees no duplicate `requestAnimationFrame` loops, event listeners,
 *   AudioContext instances, or SaveManager instances.
 * - Supports safe React 19 StrictMode mount -> dispose -> mount cycles without
 *   resetting player progression or save data.
 * - Exposes a typed, throttled snapshot & discrete event subscription boundary
 *   so future React UI components can consume game state without 60 FPS rerenders.
 */
export class GameHost {
  private readonly options: GameHostOptions;
  private readonly createRuntimeFn: (options?: GameRuntimeOptions) => LegacyGameRuntime;
  private readonly snapshotSubscribers = new Set<HudSnapshotListener>();
  private readonly eventSubscribers = new Set<GameEngineEventListener>();

  private runtime: LegacyGameRuntime | null = null;
  private unsubscribeRuntimeSnapshot: (() => void) | null = null;
  private unsubscribeRuntimeEvents: (() => void) | null = null;
  private lifecycleState: GameHostLifecycleState = 'idle';
  private mountCount = 0;

  constructor(options: GameHostOptions = {}) {
    this.options = options;
    this.createRuntimeFn = options.createRuntime ?? createLegacyGameRuntime;
    if (options.onSnapshot) {
      this.snapshotSubscribers.add(options.onSnapshot);
    }
    if (options.onEvent) {
      this.eventSubscribers.add(options.onEvent);
    }
  }

  /**
   * Mounts and starts the gameplay runtime once.
   * Idempotent if already mounted; safe to call again after `dispose()`.
   */
  mount(): boolean {
    if (this.runtime && this.runtime.isRunning()) {
      return false;
    }

    // Defensive guard: if another host on the same document is still active,
    // dispose it before mounting so two animation loops can never coexist.
    const targetDoc = this.options.document ?? (typeof document !== 'undefined' ? document : undefined);
    for (const host of Array.from(activeHosts)) {
      const hostDoc = host.options.document ?? (typeof document !== 'undefined' ? document : undefined);
      if (host !== this && hostDoc === targetDoc) {
        host.dispose();
      }
    }

    if (this.unsubscribeRuntimeSnapshot) {
      this.unsubscribeRuntimeSnapshot();
      this.unsubscribeRuntimeSnapshot = null;
    }
    if (this.unsubscribeRuntimeEvents) {
      this.unsubscribeRuntimeEvents();
      this.unsubscribeRuntimeEvents = null;
    }

    const runtime = this.createRuntimeFn({
      ...this.options,
      onSnapshot: undefined,
      onEvent: undefined
    });

    this.runtime = runtime;
    this.unsubscribeRuntimeSnapshot = runtime.subscribeSnapshot(
      (snapshot) => {
        for (const listener of Array.from(this.snapshotSubscribers)) {
          listener(snapshot);
        }
      },
      { immediate: false }
    );
    this.unsubscribeRuntimeEvents = runtime.subscribeEvents((event) => {
      for (const listener of Array.from(this.eventSubscribers)) {
        listener(event);
      }
    });

    try {
      runtime.start();
    } catch (error) {
      this.unsubscribeRuntimeSnapshot?.();
      this.unsubscribeRuntimeEvents?.();
      this.unsubscribeRuntimeSnapshot = null;
      this.unsubscribeRuntimeEvents = null;
      runtime.dispose();
      this.runtime = null;
      this.lifecycleState = 'idle';
      throw error;
    }

    this.mountCount++;
    this.lifecycleState = 'mounted';
    activeHosts.add(this);
    return true;
  }

  /**
   * Disposes the active gameplay runtime, cancelling its animation loop,
   * removing all event listeners, closing Web Audio, and flushing SaveManager.
   */
  dispose(): void {
    if (this.unsubscribeRuntimeSnapshot) {
      this.unsubscribeRuntimeSnapshot();
      this.unsubscribeRuntimeSnapshot = null;
    }
    if (this.unsubscribeRuntimeEvents) {
      this.unsubscribeRuntimeEvents();
      this.unsubscribeRuntimeEvents = null;
    }

    if (this.runtime) {
      this.runtime.dispose();
      this.runtime = null;
    }

    activeHosts.delete(this);
    this.lifecycleState = 'disposed';
  }

  isMounted(): boolean {
    return this.lifecycleState === 'mounted' && this.runtime !== null && this.runtime.isRunning();
  }

  getLifecycleState(): GameHostLifecycleState {
    return this.lifecycleState;
  }

  getMountCount(): number {
    return this.mountCount;
  }

  getSnapshot(): HudSnapshot | null {
    return this.runtime ? this.runtime.getSnapshot() : null;
  }

  subscribeSnapshot(
    listener: HudSnapshotListener,
    options: SnapshotSubscriptionOptions = {}
  ): () => void {
    this.snapshotSubscribers.add(listener);
    if (options.immediate !== false && this.runtime) {
      listener(this.runtime.getSnapshot());
    }
    return () => {
      this.snapshotSubscribers.delete(listener);
    };
  }

  subscribeEvents(listener: GameEngineEventListener): () => void {
    this.eventSubscribers.add(listener);
    return () => {
      this.eventSubscribers.delete(listener);
    };
  }

  startDive(fromUserGesture = true, customSeed: number | null = null): void {
    this.runtime?.startDive(fromUserGesture, customSeed);
  }

  pauseGame(): void {
    this.runtime?.pauseGame();
  }

  resumeGame(): void {
    this.runtime?.resumeGame();
  }

  returnToTitle(): void {
    this.runtime?.returnToTitle();
  }

  openResearchStation(returnMode: 'title' | 'gameover' = 'title'): void {
    this.runtime?.openResearchStation(returnMode);
  }

  closeResearchStation(): void {
    this.runtime?.closeResearchStation();
  }

  buyUpgrade(upgradeId: 'sonar' | 'regen' | 'armor'): boolean {
    return this.runtime ? this.runtime.buyUpgrade(upgradeId) : false;
  }

  toggleMute(fromUserGesture = true): boolean {
    return this.runtime ? this.runtime.toggleMute(fromUserGesture) : false;
  }

  /** Extended command surface: abilities, settings, evolutions, modes, perks, meta. */
  getEngine(): import('./gameEngine').GameEngine | null {
    return this.runtime && typeof this.runtime.getEngine === 'function' ? this.runtime.getEngine() : null;
  }

  getDiagnostics(): RuntimeDiagnostics | null {
    return this.runtime ? this.runtime.getDiagnostics() : null;
  }
}

export function createGameHost(options: GameHostOptions = {}): GameHost {
  return new GameHost(options);
}
