import { AdaptiveQuality } from '../../render/adaptiveQuality';
import { AmphiberCore } from '../core/index';
import { attachInputListeners } from '../input/inputController';
import { attachAudioLifecycleListeners } from '../../audio/soundEngine';
import { attachSaveLifecycleListeners } from '../../platform/saveManager';
import { createCanvasRenderer } from '../../render/canvasRenderer';
import { createDefaultHudSnapshot, createGameEngine } from './gameEngine';
import {
  CORE_VIEWPORT_DOM_ID,
  REQUIRED_LEGACY_DOM_IDS,
  createLegacyDomAdapter
} from './legacyDomAdapter';

export { REQUIRED_LEGACY_DOM_IDS };

/**
 * Threshold (in seconds) above which a raw frame delta is treated as a browser
 * tab-switch, OS sleep, or suspension gap. Instead of advancing simulation by
 * the clamped maximum (50ms) on return, the frame clock resynchronizes cleanly
 * with 0 simulation delta on the wake-up frame so no sudden jump occurs.
 */
const MAX_FRAME_GAP_SEC = 0.25;

/**
 * Thin browser orchestration runtime composing:
 * - `GameEngine` (`src/game/runtime/gameEngine.ts`) for simulation, entities, audio & persistence.
 * - `CanvasRenderer` (`src/render/canvasRenderer.ts`) for read-only Canvas 2D drawing.
 * - Single `requestAnimationFrame` loop independent of React reconciliation, with hidden-tab
 *   and large frame-time delta protection.
 * - Browser lifecycle listeners (resize, orientationchange, visibilitychange, input, audio, save flush).
 * - Strictly opt-in legacy imperative DOM adapter (`uiMode: 'legacy-dom'`), never instantiated
 *   in the default production `'react'` UI architecture.
 */
export function createLegacyGameRuntime(options = {}) {
  const doc = options.document ?? document;
  const win = options.window ?? window;
  const requestFrame = options.requestAnimationFrame ?? ((cb) => win.requestAnimationFrame(cb));
  const cancelFrame = options.cancelAnimationFrame ?? ((id) => win.cancelAnimationFrame(id));
  const uiMode = options.uiMode === 'legacy-dom' ? 'legacy-dom' : 'react';

  let started = false;
  let running = false;
  let disposed = false;
  let rafId = null;
  let activeRafCount = 0;
  let startCount = 0;
  let attachedListenerCount = 0;
  let lastFrameTime = null;
  let orientationTimeoutId = null;

  const cleanupFns = [];
  const pendingTimeouts = new Set();
  const pendingSnapshotSubs = new Set();
  const pendingEventSubs = new Set();

  let canvas = null;
  let legacyAdapter = null;
  let engine = null;
  let renderer = null;
  let lastSnapshotCache = null;

  function trackTimeout(fn, delayMs) {
    const id = setTimeout(() => {
      pendingTimeouts.delete(id);
      if (!disposed) {
        fn();
      }
    }, delayMs);
    pendingTimeouts.add(id);
    return id;
  }

  function clearTrackedTimeout(id) {
    if (id === null) return;
    clearTimeout(id);
    pendingTimeouts.delete(id);
  }

  function addTrackedListener(target, type, handler, listenerOptions) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, listenerOptions);
    attachedListenerCount++;
    cleanupFns.push(() => {
      target.removeEventListener(type, handler, listenerOptions);
      attachedListenerCount = Math.max(0, attachedListenerCount - 1);
    });
  }

  function addTrackedDetach(detachFn, count = 1) {
    if (typeof detachFn !== 'function') return;
    attachedListenerCount += count;
    cleanupFns.push(() => {
      detachFn();
      attachedListenerCount = Math.max(0, attachedListenerCount - count);
    });
  }

  function blurActiveElement() {
    if (doc.activeElement && typeof doc.activeElement.blur === 'function') {
      doc.activeElement.blur();
    }
  }

  /* =====================================================================
     LOOP, VIEWPORT & LIFECYCLE ORCHESTRATION
     ===================================================================== */
  const adaptiveQuality = new AdaptiveQuality();

  function resizeViewport() {
    if (!renderer || !engine || disposed) return;
    const width = win.innerWidth || 1280;
    const height = win.innerHeight || 720;
    const q = adaptiveQuality.getInfo();
    const dpr = Math.min(win.devicePixelRatio || 1, q.dprCap);
    // Camera zoom: the simulation sees a larger logical screen that the renderer scales down
    const zoom = typeof engine.getCameraZoom === 'function' ? engine.getCameraZoom() : 1;
    renderer.resize(width, height, dpr, zoom);
    if (typeof renderer.setAutoLowQuality === 'function') renderer.setAutoLowQuality(q.lowEffects);
    engine.resize(width / zoom, height / zoom);
  }

  function handleVisibilityChange() {
    // Resynchronize frame clock whenever tab visibility toggles so returning
    // from a background tab never triggers a large simulation jump.
    lastFrameTime = null;
  }

  function frame(now) {
    if (!running || disposed || !engine || !renderer) {
      activeRafCount = 0;
      rafId = null;
      return;
    }
    activeRafCount = Math.max(0, activeRafCount - 1);

    if (doc.hidden) {
      // Do not advance simulation while tab is hidden; keep frame clock reset for clean resume.
      lastFrameTime = null;
    } else {
      let effectiveDt = 0;
      if (lastFrameTime === null) {
        effectiveDt = 0.016;
      } else {
        const rawDt = (now - lastFrameTime) / 1000;
        if (Number.isFinite(rawDt) && rawDt > 0 && rawDt <= MAX_FRAME_GAP_SEC) {
          effectiveDt = AmphiberCore.clampDt(rawDt);
        } else {
          // Large suspension gap (>250ms) or non-monotonic timestamp -> resync without jumping simulation.
          effectiveDt = 0;
        }
      }
      lastFrameTime = now;

      // Adaptive resolution: step DPR / effects down on slow devices, back up when smooth
      if (effectiveDt > 0) {
        const meta = typeof engine.getMeta === 'function' ? engine.getMeta() : null;
        const settingChanged = meta ? adaptiveQuality.setSetting(meta.settings.quality) : false;
        if (adaptiveQuality.sample(effectiveDt) || settingChanged) resizeViewport();
      }

      if (effectiveDt > 0) {
        engine.update(effectiveDt);
      }

      if (legacyAdapter && engine.getMode() === 'playing') {
        legacyAdapter.syncHud();
      }

      const renderFrame = engine.getRenderState();
      if (renderFrame) {
        renderer.render(renderFrame);
      }
    }

    if (running && !disposed) {
      activeRafCount++;
      rafId = requestFrame(frame);
    }
  }

  function startDive(fromUserGesture = true, customSeed = null) {
    if (!started || disposed || !engine) return;
    blurActiveElement();
    engine.startDive(fromUserGesture, customSeed);
  }

  function pauseGame() {
    if (!started || disposed || !engine) return;
    engine.pause();
  }

  function resumeGame() {
    if (!started || disposed || !engine) return;
    blurActiveElement();
    lastFrameTime = null;
    engine.resume();
  }

  function returnToTitle() {
    if (!started || disposed || !engine) return;
    engine.returnToTitle();
  }

  function openResearchStation(returnMode = 'title') {
    if (!started || disposed || !engine) return;
    engine.openResearchStation(returnMode);
  }

  function closeResearchStation() {
    if (!started || disposed || !engine) return;
    engine.closeResearchStation();
  }

  function buyUpgrade(upgradeId) {
    if (!started || disposed || !engine) return false;
    return engine.buyUpgrade(upgradeId);
  }

  function toggleMute(fromUserGesture = true) {
    if (!started || disposed || !engine) return false;
    const muted = engine.toggleMute(fromUserGesture);
    if (legacyAdapter) {
      legacyAdapter.syncShopAndTitle(engine.getSnapshot());
    }
    return muted;
  }

  function start() {
    if (started || disposed) return;

    const resolvedCanvas = doc.getElementById(CORE_VIEWPORT_DOM_ID);
    if (!resolvedCanvas) {
      throw new Error('AMPHIBER-GO runtime cannot start: #game-canvas element not found.');
    }
    canvas = resolvedCanvas;

    renderer = createCanvasRenderer();
    renderer.initialize(canvas);

    engine = createGameEngine({
      now: options.now,
      snapshotThrottleMs: options.snapshotThrottleMs,
      createSaveManager: options.createSaveManager,
      createSoundEngine: options.createSoundEngine,
      createMetaStore: options.createMetaStore,
      onSnapshot: options.onSnapshot,
      onEvent: options.onEvent,
      onModeChange: (nextMode) => {
        if (doc.body && doc.body.dataset) {
          doc.body.dataset.state = nextMode;
        }
      },
      onSeedChange: (seed) => {
        if (doc.body && doc.body.dataset) {
          doc.body.dataset.seed = String(seed);
        }
      }
    });

    for (const sub of pendingSnapshotSubs) {
      sub.unsub = engine.subscribeSnapshot(sub.listener, sub.options);
    }
    for (const sub of pendingEventSubs) {
      sub.unsub = engine.subscribeEvents(sub.listener);
    }

    const initialW = win.innerWidth || 1280;
    const initialH = win.innerHeight || 720;
    const search = win.location && typeof win.location.search === 'string' ? win.location.search : '';
    const params = new URLSearchParams(search);
    const autostart = params.get('autostart') === '1';

    if (doc.body && doc.body.dataset) {
      doc.body.dataset.state = 'title';
    }

    engine.initialize({
      viewW: initialW,
      viewH: initialH,
      autostart: false
    });
    resizeViewport();

    // Activate opt-in legacy DOM compatibility adapter ONLY when explicitly requested.
    // React mode executes zero legacy HUD/modal DOM queries and binds zero legacy UI button listeners.
    if (uiMode === 'legacy-dom') {
      legacyAdapter = createLegacyDomAdapter({
        doc,
        engine,
        commands: {
          startDive,
          pauseGame,
          resumeGame,
          returnToTitle,
          openResearchStation,
          closeResearchStation,
          buyUpgrade,
          toggleMute
        },
        trackTimeout,
        addTrackedListener
      });
      cleanupFns.push(() => {
        legacyAdapter?.dispose();
        legacyAdapter = null;
      });
    }

    started = true;
    running = true;
    startCount++;

    // Window resize, orientation, and tab-visibility frame-clock listeners
    addTrackedListener(win, 'resize', resizeViewport);
    addTrackedListener(win, 'orientationchange', () => {
      clearTrackedTimeout(orientationTimeoutId);
      orientationTimeoutId = trackTimeout(() => {
        orientationTimeoutId = null;
        resizeViewport();
      }, 120);
    });
    addTrackedListener(doc, 'visibilitychange', handleVisibilityChange);

    // Attach Unified Input Controller, Audio & Save Lifecycle Listeners (with cleanup)
    const inputCtrl = engine.getInputController();
    const audio = engine.getAudio();
    const saveManager = engine.getSaveManager();
    if (inputCtrl) {
      addTrackedDetach(attachInputListeners(inputCtrl, canvas, win, doc), 9);
    }
    if (audio) {
      addTrackedDetach(attachAudioLifecycleListeners(audio, doc), 1);
    }
    if (saveManager) {
      addTrackedDetach(attachSaveLifecycleListeners(saveManager, win, doc), 2);
    }

    if (autostart) {
      startDive(false);
    }

    lastFrameTime = null;
    activeRafCount = 1;
    rafId = requestFrame(frame);
  }

  function dispose() {
    if (disposed) return;
    if (engine) {
      lastSnapshotCache = engine.getSnapshot();
    }
    disposed = true;
    running = false;
    lastFrameTime = null;

    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
    activeRafCount = 0;

    orientationTimeoutId = null;
    for (const id of pendingTimeouts) {
      clearTimeout(id);
    }
    pendingTimeouts.clear();

    for (let i = cleanupFns.length - 1; i >= 0; i--) {
      try {
        cleanupFns[i]();
      } catch {
        // Ensure every cleanup callback executes even if a target is detached.
      }
    }
    cleanupFns.length = 0;
    attachedListenerCount = 0;

    if (renderer) {
      renderer.dispose();
      renderer = null;
    }
    if (engine) {
      engine.dispose();
    }
    canvas = null;
    legacyAdapter = null;
  }

  return {
    start,
    dispose() {
      pendingSnapshotSubs.clear();
      pendingEventSubs.clear();
      dispose();
    },
    isRunning: () => running && !disposed,
    getSnapshot: () => {
      if (engine && !disposed) {
        return engine.getSnapshot();
      }
      return lastSnapshotCache ?? createDefaultHudSnapshot();
    },
    subscribeSnapshot(listener, subOptions = {}) {
      if (disposed || typeof listener !== 'function') {
        return () => {};
      }
      if (engine) {
        return engine.subscribeSnapshot(listener, subOptions);
      }
      const entry = { listener, options: subOptions, unsub: null };
      pendingSnapshotSubs.add(entry);
      return () => {
        pendingSnapshotSubs.delete(entry);
        if (entry.unsub) entry.unsub();
      };
    },
    subscribeEvents(listener) {
      if (disposed || typeof listener !== 'function') {
        return () => {};
      }
      if (engine) {
        return engine.subscribeEvents(listener);
      }
      const entry = { listener, unsub: null };
      pendingEventSubs.add(entry);
      return () => {
        pendingEventSubs.delete(entry);
        if (entry.unsub) entry.unsub();
      };
    },
    startDive,
    pauseGame,
    resumeGame,
    returnToTitle,
    openResearchStation,
    closeResearchStation,
    buyUpgrade,
    toggleMute,
    getEngine: () => (engine && !disposed ? engine : null),
    getDiagnostics: () => {
      const engineDiag = engine
        ? engine.getDiagnostics()
        : {
            audioCreateCount: 0,
            audioInitCount: 0,
            saveManagerCreateCount: 0,
            snapshotEmitCount: 0
          };
      return {
        isRunning: running && !disposed,
        isDisposed: disposed,
        uiMode,
        legacyAdapterActive: legacyAdapter !== null,
        activeRafCount,
        startCount,
        audioCreateCount: engineDiag.audioCreateCount,
        audioInitCount: engineDiag.audioInitCount,
        saveManagerCreateCount: engineDiag.saveManagerCreateCount,
        attachedListenerCount,
        snapshotEmitCount: engineDiag.snapshotEmitCount
      };
    }
  };
}
