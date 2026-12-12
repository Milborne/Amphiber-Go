import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import App from '../../App';
import { GameHost, createGameHost, getActiveGameHostCount } from './gameHost';
import { REQUIRED_LEGACY_DOM_IDS } from './legacyRuntime';
import { CORE_VIEWPORT_DOM_ID, REQUIRED_LEGACY_UI_DOM_IDS } from './legacyDomAdapter';
import type { GameEngineEvent, HudSnapshot } from './contracts';
import { SoundEngine, type AudioContextLike, type AudioParamLike } from '../../audio/soundEngine';
import {
  SaveManager,
  PROFILE_STORAGE_KEY,
  LEGACY_STORAGE_KEYS,
  type KeyValueStorage
} from '../../platform/saveManager';

/* =====================================================================
   MINIMAL DETERMINISTIC DOM / AUDIO / STORAGE HARNESS FOR NODE TESTS
   ===================================================================== */

class MockClassList {
  private readonly set = new Set<string>();

  add(...tokens: string[]): void {
    for (const token of tokens) {
      if (token) this.set.add(token);
    }
  }

  remove(...tokens: string[]): void {
    for (const token of tokens) {
      this.set.delete(token);
    }
  }

  contains(token: string): boolean {
    return this.set.has(token);
  }

  toggle(token: string, force?: boolean): boolean {
    if (force === true) {
      this.set.add(token);
      return true;
    }
    if (force === false) {
      this.set.delete(token);
      return false;
    }
    if (this.set.has(token)) {
      this.set.delete(token);
      return false;
    }
    this.set.add(token);
    return true;
  }
}

class MockEventTarget {
  readonly listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  addEventListener(type: string, listener: (...args: unknown[]) => void): void {
    let bucket = this.listeners.get(type);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type: string, listener: (...args: unknown[]) => void): void {
    const bucket = this.listeners.get(type);
    if (!bucket) return;
    bucket.delete(listener);
    if (bucket.size === 0) {
      this.listeners.delete(type);
    }
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    const bucket = this.listeners.get(type);
    if (!bucket) return;
    for (const fn of Array.from(bucket)) {
      fn({
        currentTarget: this,
        target: this,
        stopPropagation: () => {},
        preventDefault: () => {},
        ...event
      });
    }
  }

  totalListenerCount(): number {
    let total = 0;
    for (const set of this.listeners.values()) {
      total += set.size;
    }
    return total;
  }
}

class MockElement extends MockEventTarget {
  readonly tagName: string;
  id = '';
  className = '';
  textContent = '';
  innerHTML = '';
  disabled = false;
  width = 0;
  height = 0;
  readonly style: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  readonly classList = new MockClassList();
  readonly attributes = new Map<string, string>();
  readonly children: MockElement[] = [];

  constructor(tagName: string, id = '') {
    super();
    this.tagName = tagName.toUpperCase();
    this.id = id;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }

  appendChild(child: MockElement): MockElement {
    this.children.push(child);
    return child;
  }

  blur(): void {
    // no-op in headless harness
  }

  closest(selector: string): MockElement | null {
    if (selector === 'button' && this.tagName === 'BUTTON') {
      return this;
    }
    return null;
  }

  querySelector(selector: string): MockElement | null {
    const all = this.querySelectorAll(selector);
    return all.length > 0 ? all[0] : null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const visit = (node: MockElement): void => {
      for (const child of node.children) {
        if (matchesSimpleSelector(child, selector)) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: this.width || 1280, height: this.height || 720 };
  }

  getContext(type: string): Record<string, unknown> | null {
    if (type !== '2d') return null;
    const noop = (): void => {};
    const gradient = { addColorStop: noop };
    return {
      save: noop,
      restore: noop,
      scale: noop,
      translate: noop,
      rotate: noop,
      fillRect: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      font: '',
      textAlign: 'left'
    };
  }
}

function matchesSimpleSelector(el: MockElement, selector: string): boolean {
  if (selector.startsWith('.')) {
    const cls = selector.slice(1);
    return el.className.split(/\s+/).includes(cls) || el.classList.contains(cls);
  }
  const attrMatch = selector.match(/^\[([^=]+)="([^"]+)"\]$/);
  if (attrMatch) {
    const [, attr, val] = attrMatch;
    if (attr.startsWith('data-')) {
      const key = attr
        .slice(5)
        .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      if (el.dataset[key] === val) return true;
    }
    return el.getAttribute(attr) === val;
  }
  return false;
}

class MockDocument extends MockEventTarget {
  readonly body = new MockElement('body');
  readonly elementsById = new Map<string, MockElement>();
  readonly allElements: MockElement[] = [];
  hidden = false;
  activeElement: MockElement | null = null;

  register(el: MockElement): MockElement {
    this.allElements.push(el);
    if (el.id) {
      this.elementsById.set(el.id, el);
    }
    return el;
  }

  createElement(tagName: string): MockElement {
    return new MockElement(tagName);
  }

  getElementById(id: string): MockElement | null {
    return this.elementsById.get(id) ?? null;
  }

  querySelector(selector: string): MockElement | null {
    const list = this.querySelectorAll(selector);
    return list.length > 0 ? list[0] : null;
  }

  querySelectorAll(selector: string): MockElement[] {
    if (selector === '#hud-lives .life-dot') {
      const lives = this.getElementById('hud-lives');
      return lives ? lives.querySelectorAll('.life-dot') : [];
    }
    return this.allElements.filter((el) => matchesSimpleSelector(el, selector));
  }

  totalRegisteredElementListeners(): number {
    let total = this.totalListenerCount();
    for (const el of this.allElements) {
      total += el.totalListenerCount();
    }
    return total;
  }
}

class MockWindow extends MockEventTarget {
  innerWidth = 1280;
  innerHeight = 720;
  devicePixelRatio = 1;
  location = { search: '' };
}

function createMockHostEnvironment(initialSearch = ''): {
  doc: MockDocument;
  win: MockWindow;
  rafQueue: Map<number, FrameRequestCallback>;
  canceledRafIds: number[];
  requestAnimationFrame: (cb: FrameRequestCallback) => number;
  cancelAnimationFrame: (id: number) => void;
  stepFrame: (nowMs: number) => void;
} {
  const doc = new MockDocument();
  const win = new MockWindow();
  win.location.search = initialSearch;

  for (const id of REQUIRED_LEGACY_DOM_IDS) {
    const tag = id === 'game-canvas' ? 'canvas' : id.startsWith('btn-') ? 'button' : 'div';
    const el = doc.register(new MockElement(tag, id));
    if (id === 'btn-mute-hud' || id === 'btn-mute-title') {
      const waves = new MockElement('path');
      waves.className = 'snd-waves';
      const off = new MockElement('path');
      off.className = 'snd-off';
      el.appendChild(waves);
      el.appendChild(off);
    }
    if (id === 'hud-lives') {
      for (let i = 0; i < 3; i++) {
        const dot = new MockElement('span');
        dot.className = 'life-dot';
        dot.dataset.life = String(i);
        el.appendChild(dot);
      }
    }
    if (id === 'btn-buy-sonar' || id === 'btn-buy-regen' || id === 'btn-buy-armor') {
      el.className = 'shop-buy-btn';
      el.dataset.upgrade = id.replace('btn-buy-', '');
    }
  }

  // Upgrade rows queried via [data-upgrade-row="..."]
  for (const upgradeId of ['sonar', 'regen', 'armor']) {
    const row = new MockElement('div');
    row.dataset.upgradeRow = upgradeId;
    row.setAttribute('data-upgrade-row', upgradeId);
    doc.register(row);
  }

  let nextRafId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  const canceledRafIds: number[] = [];

  const requestAnimationFrame = (cb: FrameRequestCallback): number => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };

  const cancelAnimationFrame = (id: number): void => {
    canceledRafIds.push(id);
    rafQueue.delete(id);
  };

  const stepFrame = (nowMs: number): void => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(nowMs);
    }
  };

  return {
    doc,
    win,
    rafQueue,
    canceledRafIds,
    requestAnimationFrame,
    cancelAnimationFrame,
    stepFrame
  };
}

class MemoryStorage implements KeyValueStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function createFakeAudioContextFactory(): {
  createdCount: () => number;
  closedCount: () => number;
  factory: () => AudioContextLike;
} {
  let created = 0;
  let closed = 0;

  const makeParam = (): AudioParamLike => ({
    value: 0,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
    setTargetAtTime: () => {}
  });

  const factory = (): AudioContextLike => {
    created++;
    let ctxState: AudioContextState = 'running';
    const ctx: AudioContextLike = {
      get currentTime() {
        return 0;
      },
      get state() {
        return ctxState;
      },
      destination: { connect: () => {}, disconnect: () => {} },
      createGain: () => ({
        gain: makeParam(),
        connect: () => {},
        disconnect: () => {}
      }),
      createBiquadFilter: () => ({
        type: 'lowpass',
        frequency: makeParam(),
        Q: makeParam(),
        connect: () => {},
        disconnect: () => {}
      }),
      createDelay: () => ({
        delayTime: makeParam(),
        connect: () => {},
        disconnect: () => {}
      }),
      createOscillator: () => ({
        type: 'sine',
        frequency: makeParam(),
        onended: null,
        start: () => {},
        stop: () => {},
        connect: () => {},
        disconnect: () => {}
      }),
      resume: () => {
        ctxState = 'running';
      },
      suspend: () => {
        ctxState = 'suspended';
      },
      close: () => {
        if (ctxState !== 'closed') {
          ctxState = 'closed';
          closed++;
        }
      }
    };
    return ctx;
  };

  return {
    createdCount: () => created,
    closedCount: () => closed,
    factory
  };
}

/* =====================================================================
   PHASE 0.3A INTEGRATION & LIFECYCLE TESTS
   ===================================================================== */

test('REACT MOUNT: index.html is a thin Vite entry document and App renders canvas + all legacy DOM IDs', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.equal(html.includes('<div id="root"></div>'), true, 'index.html must expose single React #root');
  assert.equal(html.includes('src="/src/main.tsx"'), true, 'index.html must boot /src/main.tsx');
  assert.equal(html.includes('<title>Amphiber · Echo del Abismo</title>'), true, 'index.html must preserve Amphiber · Echo del Abismo title');
  assert.equal(html.includes('<style>'), false, 'Game CSS must be moved out of index.html into src/index.css');
  assert.equal(html.includes('requestAnimationFrame'), false, 'Gameplay loop must not live inline in index.html');

  const markup = renderToStaticMarkup(React.createElement(App));
  assert.equal(markup.includes('<canvas'), true, 'React App must render the gameplay canvas');
  assert.equal(markup.includes('id="game-canvas"'), true, 'Canvas must preserve #game-canvas ID');
  assert.equal(markup.includes('data-testid="game-canvas"'), true, 'Canvas must preserve testid');

  // Verify every single legacy DOM ID is preserved in the React host markup
  for (const id of REQUIRED_LEGACY_DOM_IDS) {
    assert.equal(
      markup.includes(`id="${id}"`),
      true,
      `React host markup must preserve legacy DOM ID #${id}`
    );
  }

  // Verify key structural selectors relied on by the legacy runtime
  assert.equal(markup.includes('data-upgrade-row="sonar"'), true);
  assert.equal(markup.includes('data-upgrade-row="regen"'), true);
  assert.equal(markup.includes('data-upgrade-row="armor"'), true);
  assert.equal(markup.includes('class="shop-buy-btn"'), true);
  assert.equal(markup.includes('class="life-dot"'), true);
  assert.equal(markup.includes('class="snd-waves"'), true);
  assert.equal(markup.includes('class="snd-off"'), true);
  assert.equal(markup.includes('data-locale-ready="es"'), true, 'Localization boundary should default to Spanish-first architecture');
});

test('HOST LIFECYCLE: initializes once, prevents duplicate animation loops, and fails cleanly if canvas is missing', () => {
  // Missing canvas guard
  const emptyDoc = new MockDocument();
  const emptyWin = new MockWindow();
  const brokenHost = createGameHost({
    document: emptyDoc as unknown as Document,
    window: emptyWin as unknown as Window
  });
  assert.throws(() => brokenHost.mount(), /#game-canvas/);
  assert.equal(brokenHost.isMounted(), false);

  // Valid host mount + idempotency
  const env = createMockHostEnvironment();
  const storage = new MemoryStorage();
  const host = createGameHost({
    document: env.doc as unknown as Document,
    window: env.win as unknown as Window,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    createSaveManager: () => new SaveManager({ storage })
  });

  assert.equal(host.mount(), true);
  assert.equal(host.isMounted(), true);
  assert.equal(getActiveGameHostCount(), 1);

  // Repeated mount() must be a safe no-op with zero duplicate RAFs
  assert.equal(host.mount(), false);
  const diag = host.getDiagnostics();
  assert.ok(diag);
  assert.equal(diag.startCount, 1);
  assert.equal(diag.activeRafCount, 1);
  assert.equal(env.rafQueue.size, 1);

  // Advancing frames keeps exactly one active RAF scheduled
  env.stepFrame(16);
  env.stepFrame(32);
  env.stepFrame(48);
  assert.equal(env.rafQueue.size, 1);
  assert.equal(host.getDiagnostics()?.activeRafCount, 1);

  // Creating a second GameHost on the same document disposes the first automatically
  const secondHost = createGameHost({
    document: env.doc as unknown as Document,
    window: env.win as unknown as Window,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    createSaveManager: () => new SaveManager({ storage })
  });
  assert.equal(secondHost.mount(), true);
  assert.equal(host.isMounted(), false);
  assert.equal(secondHost.isMounted(), true);
  assert.equal(getActiveGameHostCount(), 1);
  assert.equal(env.rafQueue.size, 1, 'Only one RAF loop may be active across hosts');

  secondHost.dispose();
  assert.equal(getActiveGameHostCount(), 0);
  assert.equal(env.rafQueue.size, 0);
});

test('CLEANUP & REMOUNT: StrictMode mount -> dispose -> mount cleans all listeners/RAFs and preserves player progress', () => {
  const env = createMockHostEnvironment();
  const storage = new MemoryStorage();

  // Seed existing legacy v1 player data to verify non-destructive migration & preservation across remounts
  storage.setItem(LEGACY_STORAGE_KEYS.bestDepth, '640');
  storage.setItem(LEGACY_STORAGE_KEYS.bestScore, '890');
  storage.setItem(LEGACY_STORAGE_KEYS.planktonBank, '135');
  storage.setItem(LEGACY_STORAGE_KEYS.upgrades, JSON.stringify({ sonar: 2, regen: 1, armor: 1 }));
  storage.setItem(LEGACY_STORAGE_KEYS.muted, '1');

  const audioCtxHarness = createFakeAudioContextFactory();
  let saveCreateCalls = 0;
  let audioCreateCalls = 0;

  const makeHost = (): GameHost =>
    createGameHost({
      uiMode: 'legacy-dom',
      document: env.doc as unknown as Document,
      window: env.win as unknown as Window,
      requestAnimationFrame: env.requestAnimationFrame,
      cancelAnimationFrame: env.cancelAnimationFrame,
      createSaveManager: () => {
        saveCreateCalls++;
        return new SaveManager({ storage });
      },
      createSoundEngine: (opts) => {
        audioCreateCalls++;
        return new SoundEngine({
          ...opts,
          createAudioContext: audioCtxHarness.factory
        });
      }
    });

  // First mount (StrictMode pass 1)
  const host1 = makeHost();
  host1.mount();

  assert.equal(saveCreateCalls, 1, 'SaveManager must initialize exactly once on mount');
  assert.equal(audioCreateCalls, 1, 'SoundEngine must initialize exactly once on mount');
  assert.equal(env.rafQueue.size, 1);

  const listenersAfterMount1 =
    env.win.totalListenerCount() + env.doc.totalRegisteredElementListeners();
  assert.ok(listenersAfterMount1 > 10, 'Host should attach canvas, window, document, and UI listeners');

  // Verify migrated player progress was loaded intact
  const snap1 = host1.getSnapshot();
  assert.ok(snap1);
  assert.equal(snap1.bestDepth, 640);
  assert.equal(snap1.planktonBank, 135);
  assert.equal(snap1.upgrades.sonar, 2);
  assert.equal(snap1.upgrades.regen, 1);
  assert.equal(snap1.upgrades.armor, 1);
  assert.equal(snap1.muted, true);

  // Trigger user gestures multiple times -> AudioContext must initialize only once
  host1.startDive(true, 12345);
  env.doc.getElementById('btn-mute-hud')?.dispatch('click');
  env.doc.getElementById('btn-mute-hud')?.dispatch('click');
  assert.equal(audioCtxHarness.createdCount(), 1, 'AudioContext must not initialize twice in one mount');
  assert.equal(host1.getDiagnostics()?.audioInitCount, 1);

  // Capture a stale RAF callback before disposing
  const staleRaf = Array.from(env.rafQueue.values())[0];

  // Unmount (StrictMode cleanup)
  host1.dispose();
  assert.equal(host1.isMounted(), false);
  assert.equal(getActiveGameHostCount(), 0);
  assert.equal(env.rafQueue.size, 0, 'RAF queue must be empty after dispose');
  assert.equal(env.win.totalListenerCount(), 0, 'All window listeners must be removed on dispose');
  assert.equal(
    env.doc.totalRegisteredElementListeners(),
    0,
    'All document, canvas, and button listeners must be removed on dispose'
  );
  assert.equal(audioCtxHarness.closedCount(), 1, 'AudioContext must close cleanly on dispose');

  // Stale RAF invocation after dispose must not reschedule another frame
  staleRaf(100);
  assert.equal(env.rafQueue.size, 0);

  // Second mount (StrictMode pass 2 / remount)
  const host2 = makeHost();
  host2.mount();

  assert.equal(saveCreateCalls, 2, 'Remount initializes SaveManager once for the new lifecycle');
  assert.equal(audioCreateCalls, 2, 'Remount initializes SoundEngine once for the new lifecycle');
  assert.equal(env.rafQueue.size, 1, 'Exactly one RAF loop after remount');
  assert.equal(getActiveGameHostCount(), 1);

  const listenersAfterRemount =
    env.win.totalListenerCount() + env.doc.totalRegisteredElementListeners();
  assert.equal(
    listenersAfterRemount,
    listenersAfterMount1,
    'Remount must attach the exact same listener count with zero duplicates'
  );

  // Player progress and v2 profile must remain completely intact after remount
  const snap2 = host2.getSnapshot();
  assert.ok(snap2);
  assert.equal(snap2.bestDepth, 640);
  assert.equal(snap2.planktonBank, 135);
  assert.equal(snap2.upgrades.sonar, 2);
  assert.equal(snap2.upgrades.regen, 1);
  assert.equal(snap2.upgrades.armor, 1);
  assert.equal(snap2.muted, true);
  assert.ok(storage.getItem(PROFILE_STORAGE_KEY), 'v2 profile must remain persisted');

  host2.dispose();
  assert.equal(env.win.totalListenerCount(), 0);
  assert.equal(env.doc.totalRegisteredElementListeners(), 0);
});

test('BOUNDARY: emits discrete engine events and throttled HUD snapshots without 60 FPS updates', () => {
  const env = createMockHostEnvironment();
  const storage = new MemoryStorage();
  let fakeClockMs = 1000;

  const host = createGameHost({
    document: env.doc as unknown as Document,
    window: env.win as unknown as Window,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    now: () => fakeClockMs,
    snapshotThrottleMs: 120,
    createSaveManager: () => new SaveManager({ storage })
  });

  const snapshots: HudSnapshot[] = [];
  const events: GameEngineEvent[] = [];

  const unsubSnap = host.subscribeSnapshot((snap) => snapshots.push(snap), { immediate: false });
  const unsubEvents = host.subscribeEvents((evt) => events.push(evt));

  host.mount();
  host.startDive(false, 4242);

  // Simulate 10 rapid 16ms frames (160ms total) -> snapshots must be throttled, not emitted every frame
  const countBeforeFrames = snapshots.length;
  for (let i = 1; i <= 10; i++) {
    fakeClockMs += 16;
    env.stepFrame(fakeClockMs);
  }
  const emittedDuringFrames = snapshots.length - countBeforeFrames;
  assert.ok(
    emittedDuringFrames < 10,
    `Expected throttled snapshot updates (< 10), received ${emittedDuringFrames}`
  );

  // Trigger sonar ability via Space keydown + keyup -> emits discrete abilityActivated event
  env.win.dispatch('keydown', { code: 'Space', repeat: false });
  env.win.dispatch('keyup', { code: 'Space' });
  const abilityEvent = events.find((e) => e.type === 'abilityActivated');
  assert.ok(abilityEvent, 'Sonar emission should emit a discrete abilityActivated event');
  assert.equal(abilityEvent.abilityId, 'sonar_tap');

  // Pause & resume emit discrete lifecycle events
  host.pauseGame();
  host.resumeGame();
  assert.equal(events.some((e) => e.type === 'pause'), true);
  assert.equal(events.some((e) => e.type === 'resume'), true);
  assert.equal(
    events.some((e) => e.type === 'modeChange' && e.mode === 'paused'),
    true
  );

  unsubSnap();
  unsubEvents();
  host.dispose();
});

test('PHASE 0.3B REACT UI MODE: mounts with only #game-canvas, attaches zero imperative UI DOM listeners, and routes commands cleanly', () => {
  const minimalDoc = new MockDocument();
  const minimalWin = new MockWindow();
  minimalDoc.register(new MockElement('canvas', 'game-canvas'));

  let nextRafId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  const storage = new MemoryStorage();
  const save = new SaveManager({ storage });
  save.addPlankton(120, { immediate: true });

  const snapshots: HudSnapshot[] = [];
  const events: GameEngineEvent[] = [];

  const host = createGameHost({
    uiMode: 'react',
    document: minimalDoc as unknown as Document,
    window: minimalWin as unknown as Window,
    requestAnimationFrame: (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => {
      rafQueue.delete(id);
    },
    createSaveManager: () => save,
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });

  host.subscribeSnapshot((s) => snapshots.push(s), { immediate: false });
  host.subscribeEvents((e) => events.push(e));

  assert.equal(host.mount(), true, 'React UI mode must mount cleanly with only #game-canvas present');
  assert.equal(rafQueue.size, 1, 'Exactly one RAF loop must run');

  // Verify GameHost commands update engine state and emit snapshots/events cleanly
  host.openResearchStation('title');
  assert.equal(host.getSnapshot()?.mode, 'shop');
  assert.equal(minimalDoc.body.dataset.state, 'shop');

  assert.equal(host.buyUpgrade('sonar'), true);
  assert.equal(host.getSnapshot()?.upgrades.sonar, 1);
  assert.equal(host.getSnapshot()?.planktonBank, 75);
  assert.equal(events.some((e) => e.type === 'upgradePurchased' && e.upgradeId === 'sonar'), true);

  host.closeResearchStation();
  assert.equal(host.getSnapshot()?.mode, 'title');

  assert.equal(host.toggleMute(false), true);
  assert.equal(host.getSnapshot()?.muted, true);

  host.startDive(false, 9988);
  assert.equal(host.getSnapshot()?.mode, 'playing');
  assert.equal(minimalDoc.body.dataset.state, 'playing');
  assert.equal(minimalDoc.body.dataset.seed, '9988');

  // Step frames -> single RAF preserved, canvas receives render without errors
  for (let i = 1; i <= 5; i++) {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(i * 16);
  }
  assert.equal(rafQueue.size, 1);

  host.dispose();
  assert.equal(rafQueue.size, 0);
  assert.equal(minimalWin.totalListenerCount(), 0);
  assert.equal(minimalDoc.totalRegisteredElementListeners(), 0);
  assert.ok(snapshots.length > 0);
});

/* =====================================================================
   PHASE 0.3C RUNTIME BOUNDARY HARDENING & LEGACY CONTAINMENT TESTS
   ===================================================================== */

test('PHASE 0.3C DEFAULT REACT MODE: defaults to uiMode=react, activates zero legacy DOM queries or button listeners even when legacy nodes exist', () => {
  const env = createMockHostEnvironment();
  const storage = new MemoryStorage();

  // Spy on document.getElementById to verify React mode queries ONLY #game-canvas
  const queriedIds: string[] = [];
  const origGetById = env.doc.getElementById.bind(env.doc);
  env.doc.getElementById = (id: string) => {
    queriedIds.push(id);
    return origGetById(id);
  };

  // Omit uiMode -> must default to 'react' (legacy-dom is strictly opt-in)
  const host = createGameHost({
    document: env.doc as unknown as Document,
    window: env.win as unknown as Window,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });

  assert.equal(host.mount(), true);
  const diag = host.getDiagnostics();
  assert.ok(diag);
  assert.equal(diag.uiMode, 'react', 'Default uiMode must be react');
  assert.equal(diag.legacyAdapterActive, false, 'Legacy DOM adapter must stay inactive in React mode');
  assert.deepEqual(
    queriedIds,
    ['game-canvas'],
    'React mode must not perform imperative HUD or modal DOM queries'
  );

  // Confirm zero legacy UI button listeners were attached to any button element
  for (const id of REQUIRED_LEGACY_UI_DOM_IDS) {
    const el = origGetById(id);
    assert.equal(
      el?.totalListenerCount() ?? 0,
      0,
      `React mode must not attach legacy listeners to #${id}`
    );
  }

  // Repeated dispose() calls are safe no-ops
  host.dispose();
  assert.doesNotThrow(() => host.dispose());
  assert.equal(env.rafQueue.size, 0);
  assert.equal(env.win.totalListenerCount(), 0);
  assert.equal(env.doc.totalRegisteredElementListeners(), 0);
});

test('PHASE 0.3C HIDDEN-TAB & LARGE DELTA: hidden tab skips simulation updates and large wake-up delta never causes a jump', () => {
  const env = createMockHostEnvironment();
  const storage = new MemoryStorage();

  const host = createGameHost({
    uiMode: 'react',
    document: env.doc as unknown as Document,
    window: env.win as unknown as Window,
    requestAnimationFrame: env.requestAnimationFrame,
    cancelAnimationFrame: env.cancelAnimationFrame,
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });

  host.mount();
  host.startDive(false, 7777);

  // Advance normally for 10 frames (16ms each)
  for (let i = 1; i <= 10; i++) {
    env.stepFrame(1000 + i * 16);
  }
  const depthBeforeHide = host.getSnapshot()!.depth;
  assert.ok(depthBeforeHide >= 1);

  // Simulate browser tab hidden: RAF ticks while hidden must NOT advance simulation
  env.doc.hidden = true;
  env.doc.dispatch('visibilitychange');
  env.stepFrame(5000);
  env.stepFrame(10000);
  assert.equal(
    host.getSnapshot()!.depth,
    depthBeforeHide,
    'Simulation must not advance while document is hidden'
  );

  // Return to tab 30 seconds later -> clock resyncs cleanly without a large jump
  env.doc.hidden = false;
  env.doc.dispatch('visibilitychange');
  env.stepFrame(40000);
  const depthAfterWake = host.getSnapshot()!.depth;
  assert.ok(
    depthAfterWake - depthBeforeHide <= 1,
    `Expected clean resync after hidden tab (delta <= 1m), observed +${depthAfterWake - depthBeforeHide}m`
  );

  // Also test a large 15-second frame gap without visibilitychange (e.g., OS sleep / debugger pause)
  const depthBeforeStall = host.getSnapshot()!.depth;
  env.stepFrame(55000);
  assert.equal(
    host.getSnapshot()!.depth,
    depthBeforeStall,
    'Large >250ms frame gap must resync clock with zero simulation jump'
  );

  // Subsequent normal 16ms frame resumes smoothly
  env.stepFrame(55016);
  assert.equal(env.rafQueue.size, 1);

  host.dispose();
});

test('PHASE 0.3C STRICTMODE REACT LIFECYCLE: remounts cleanly with exact single command execution and zero duplicated events or resize listeners', () => {
  const env = createMockHostEnvironment();
  const storage = new MemoryStorage();
  const save0 = new SaveManager({ storage });
  save0.addPlankton(120, { immediate: true });
  const audioHarness = createFakeAudioContextFactory();

  const makeReactHost = (): GameHost =>
    createGameHost({
      uiMode: 'react',
      document: env.doc as unknown as Document,
      window: env.win as unknown as Window,
      requestAnimationFrame: env.requestAnimationFrame,
      cancelAnimationFrame: env.cancelAnimationFrame,
      createSaveManager: () => new SaveManager({ storage }),
      createSoundEngine: (opts) =>
        new SoundEngine({ ...opts, createAudioContext: audioHarness.factory })
    });

  // Pass 1 mount -> resize & orientation events -> dispose
  const host1 = makeReactHost();
  const events1: GameEngineEvent[] = [];
  const unsub1 = host1.subscribeEvents((e) => events1.push(e));
  host1.mount();
  const listenersPass1 = env.win.totalListenerCount() + env.doc.totalRegisteredElementListeners();
  env.win.dispatch('resize');
  env.win.dispatch('orientationchange');
  host1.startDive(true, 1010);
  assert.equal(audioHarness.createdCount(), 1);
  host1.dispose();
  unsub1();

  assert.equal(env.win.totalListenerCount(), 0);
  assert.equal(env.doc.totalRegisteredElementListeners(), 0);
  assert.equal(audioHarness.closedCount(), 1);

  // Pass 2 remount -> listener count identical, commands fire exactly once
  const host2 = makeReactHost();
  const events2: GameEngineEvent[] = [];
  const unsub2 = host2.subscribeEvents((e) => events2.push(e));
  host2.mount();
  const listenersPass2 = env.win.totalListenerCount() + env.doc.totalRegisteredElementListeners();
  assert.equal(listenersPass2, listenersPass1, 'Remount must attach exact same listener count');

  host2.startDive(true, 2020);
  host2.pauseGame();
  host2.resumeGame();
  host2.returnToTitle();
  host2.openResearchStation('title');
  assert.equal(host2.buyUpgrade('sonar'), true);
  host2.closeResearchStation();
  assert.equal(host2.toggleMute(true), true);

  assert.equal(events2.filter((e) => e.type === 'pause').length, 1, 'pause command must fire exactly once');
  assert.equal(events2.filter((e) => e.type === 'resume').length, 1, 'resume command must fire exactly once');
  assert.equal(
    events2.filter((e) => e.type === 'upgradePurchased').length,
    1,
    'buyUpgrade command must fire exactly once'
  );
  assert.equal(
    events1.filter((e) => e.type === 'upgradePurchased').length,
    0,
    'Disposed host1 subscriber must receive zero events from host2'
  );

  unsub2();
  host2.dispose();
  assert.equal(env.win.totalListenerCount(), 0);
  assert.equal(env.doc.totalRegisteredElementListeners(), 0);
  assert.equal(audioHarness.closedCount(), 2);
});

test('PHASE 0.3C DOM INVENTORY RECONCILIATION: verifies 64 total IDs (1 canvas + 63 UI IDs) and detects missing legacy identifiers', () => {
  assert.equal(CORE_VIEWPORT_DOM_ID, 'game-canvas');
  assert.equal(REQUIRED_LEGACY_UI_DOM_IDS.length, 63, 'Reconciled UI/overlay legacy ID count must be 63');
  assert.equal(
    REQUIRED_LEGACY_DOM_IDS.length,
    64,
    'Total required legacy DOM IDs (1 canvas + 63 UI/overlay) must be 64'
  );
  assert.equal(
    new Set(REQUIRED_LEGACY_DOM_IDS).size,
    REQUIRED_LEGACY_DOM_IDS.length,
    'REQUIRED_LEGACY_DOM_IDS must contain no duplicate entries'
  );

  // Confirm React markup renders all 64 required IDs without missing any
  const markup = renderToStaticMarkup(React.createElement(App));
  const missingInReact = REQUIRED_LEGACY_DOM_IDS.filter((id) => !markup.includes(`id="${id}"`));
  assert.deepEqual(missingInReact, [], 'React markup must preserve every required legacy DOM ID');

  // Confirm legacy-dom mode explicitly detects and throws when a required legacy ID is missing
  const partialEnv = createMockHostEnvironment();
  partialEnv.doc.elementsById.delete('shop-bank-val');
  const legacyHost = createGameHost({
    uiMode: 'legacy-dom',
    document: partialEnv.doc as unknown as Document,
    window: partialEnv.win as unknown as Window,
    requestAnimationFrame: partialEnv.requestAnimationFrame,
    cancelAnimationFrame: partialEnv.cancelAnimationFrame,
    createSaveManager: () => new SaveManager({ storage: null }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null })
  });
  assert.throws(
    () => legacyHost.mount(),
    /shop-bank-val/,
    'Legacy DOM adapter must report missing required legacy DOM identifiers'
  );
  assert.equal(legacyHost.isMounted(), false);
  assert.equal(partialEnv.rafQueue.size, 0, 'Failed legacy mount must not leak an active RAF');
});


