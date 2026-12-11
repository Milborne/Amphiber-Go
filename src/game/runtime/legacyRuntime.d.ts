import type { GameRuntimeOptions, LegacyGameRuntime } from './contracts';

/**
 * Creates an isolated instance of the AMPHIBER-GO browser runtime orchestrator.
 *
 * Phase 0.3C Boundary:
 * - Defaults to `uiMode: 'react'`, requiring only `#game-canvas` and performing zero
 *   imperative HUD/modal DOM queries or legacy UI button listener bindings.
 * - Opt-in `uiMode: 'legacy-dom'` delegates imperative DOM synchronization strictly to
 *   the isolated `legacyDomAdapter.ts` module for backward-compatibility tests.
 * - Owns the single `requestAnimationFrame` loop with hidden-tab and large-delta guards.
 * - Cleans up RAF, window/document/canvas listeners, timers, AudioContext, CanvasRenderer,
 *   and SaveManager deterministically when `dispose()` is called.
 */
export declare function createLegacyGameRuntime(options?: GameRuntimeOptions): LegacyGameRuntime;

/**
 * All 64 DOM element IDs validated by the opt-in `'legacy-dom'` compatibility adapter
 * (1 `#game-canvas` viewport ID + 63 UI/overlay DOM IDs).
 */
export declare const REQUIRED_LEGACY_DOM_IDS: readonly string[];
