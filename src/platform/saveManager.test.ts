import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_STORAGE_KEYS,
  PROFILE_CORRUPT_BACKUP_KEY,
  PROFILE_LAST_GOOD_BACKUP_KEY,
  PROFILE_SCHEMA_VERSION,
  PROFILE_STORAGE_KEY,
  SaveManager,
  attachSaveLifecycleListeners,
  createDefaultProfile,
  isValidProfile,
  type AmphiberProfile,
  type KeyValueStorage,
  type SaveDocumentLike,
  type SaveWindowLike
} from './saveManager';
import { AUDIO_STORAGE_KEY, SoundEngine } from '../audio/soundEngine';

class MockStorage implements KeyValueStorage {
  private readonly store = new Map<string, string>();
  readonly setCalls: Array<{ key: string; value: string }> = [];
  readonly getCalls: string[] = [];
  readonly removeCalls: string[] = [];
  throwOnSet: Error | null = null;
  throwOnSetByKey = new Map<string, Error>();
  throwOnGet: Error | null = null;

  constructor(initial?: Record<string, string>) {
    if (initial) {
      for (const [k, v] of Object.entries(initial)) {
        this.store.set(k, v);
      }
    }
  }

  getItem(key: string): string | null {
    this.getCalls.push(key);
    if (this.throwOnGet) {
      throw this.throwOnGet;
    }
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.setCalls.push({ key, value });
    const keyError = this.throwOnSetByKey.get(key);
    if (keyError) {
      throw keyError;
    }
    if (this.throwOnSet) {
      throw this.throwOnSet;
    }
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.removeCalls.push(key);
    this.store.delete(key);
  }

  has(key: string): boolean {
    return this.store.has(key);
  }

  peek(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setRaw(key: string, value: string): void {
    this.store.set(key, value);
  }

  deleteRaw(key: string): void {
    this.store.delete(key);
  }

  setCallsFor(key: string): Array<{ key: string; value: string }> {
    return this.setCalls.filter((entry) => entry.key === key);
  }

  resetCounts(): void {
    this.setCalls.length = 0;
    this.getCalls.length = 0;
    this.removeCalls.length = 0;
  }
}

class FakeTimerController {
  private nextId = 1;
  private readonly timers = new Map<number, { callback: () => void; delayMs: number }>();
  scheduleCalls = 0;
  cancelCalls = 0;

  schedule = (callback: () => void, delayMs: number): number => {
    this.scheduleCalls++;
    const id = this.nextId++;
    this.timers.set(id, { callback, delayMs });
    return id;
  };

  cancel = (handle: unknown): void => {
    const id = Number(handle);
    if (this.timers.delete(id)) {
      this.cancelCalls++;
    }
  };

  get pendingCount(): number {
    return this.timers.size;
  }

  runAll(): void {
    const entries = Array.from(this.timers.entries());
    this.timers.clear();
    for (const [, entry] of entries) {
      entry.callback();
    }
  }
}

// ============================================================================
// PROFILE TESTS
// ============================================================================

test('PROFILE: default profile creation and missing localStorage data produce valid defaults without writing', () => {
  const created = createDefaultProfile(1700000000000);
  assert.deepEqual(created, {
    schemaVersion: 2,
    updatedAt: 1700000000000,
    progress: {
      bestDepth: 0,
      bestScore: 0,
      planktonBank: 0
    },
    upgrades: {
      sonar: 0,
      regen: 0,
      armor: 0
    },
    settings: {
      muted: false
    }
  });

  // Empty mock storage
  const storage = new MockStorage();
  const manager = new SaveManager({ storage, now: () => 1700000001000 });
  assert.equal(manager.getLoadStatus(), 'default');
  assert.deepEqual(manager.getProfile(), createDefaultProfile(1700000001000));
  assert.equal(storage.setCalls.length, 0);

  // Completely unavailable storage (null)
  const memoryOnly = new SaveManager({ storage: null, now: () => 1700000002000 });
  assert.equal(memoryOnly.getLoadStatus(), 'default');
  assert.equal(memoryOnly.addPlankton(30), 30);
  assert.equal(memoryOnly.flush(), false);
  assert.equal(memoryOnly.getPlanktonBank(), 30);
});

test('PROFILE: valid v2 profile loads and restores all fields accurately without mutating internal state', () => {
  const stored: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 1712345678901,
    progress: {
      bestDepth: 1245,
      bestScore: 1890,
      planktonBank: 340
    },
    upgrades: {
      sonar: 4,
      regen: 3,
      armor: 2
    },
    settings: {
      muted: true
    }
  };

  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify(stored)
  });

  const manager = new SaveManager({ storage });
  assert.equal(manager.getLoadStatus(), 'loaded');
  assert.deepEqual(manager.getProfile(), stored);
  assert.equal(manager.getBestDepth(), 1245);
  assert.equal(manager.getBestScore(), 1890);
  assert.equal(manager.getPlanktonBank(), 340);
  assert.deepEqual(manager.getUpgrades(), { sonar: 4, regen: 3, armor: 2 });
  assert.equal(manager.getMuted(), true);
  // Primary profile is never rewritten; missing last-good backup is initialized once
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
  assert.deepEqual(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!), stored);

  // Returned profile snapshot is defensive and cannot corrupt internal state
  const copy = manager.getProfile();
  copy.progress.planktonBank = 99999;
  copy.upgrades.sonar = 0;
  assert.equal(manager.getPlanktonBank(), 340);
  assert.equal(manager.getUpgrades().sonar, 4);
});

test('PROFILE: invalid numeric values and missing upgrade fields default safely without resetting valid progress', () => {
  const partialV2 = {
    schemaVersion: 2,
    updatedAt: 'not-a-number',
    progress: {
      bestDepth: 840,
      bestScore: -999,
      planktonBank: 'NaN'
    },
    upgrades: {
      sonar: 3,
      regen: Number.POSITIVE_INFINITY
      // armor intentionally missing
    },
    settings: {
      muted: true
    }
  };

  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify(partialV2)
  });

  const manager = new SaveManager({ storage, now: () => 5000 });
  assert.equal(manager.getLoadStatus(), 'loaded');

  const profile = manager.getProfile();
  assert.equal(profile.schemaVersion, PROFILE_SCHEMA_VERSION);
  assert.equal(profile.updatedAt, 5000);
  assert.equal(profile.progress.bestDepth, 840);
  assert.equal(profile.progress.bestScore, 0);
  assert.equal(profile.progress.planktonBank, 0);
  assert.deepEqual(profile.upgrades, { sonar: 3, regen: 0, armor: 0 });
  assert.equal(profile.settings.muted, true);

  // Out-of-range upgrade levels clamp cleanly and invalid numeric mutations are ignored
  manager.updateUpgrades({ sonar: 99, regen: -4, armor: 3 });
  assert.deepEqual(manager.getUpgrades(), { sonar: 5, regen: 0, armor: 3 });
  assert.equal(manager.updateBestDepth(Number.NaN), false);
  assert.equal(manager.updateBestDepth(-10), false);
  assert.equal(manager.addPlankton(-50), 0);
  assert.equal(manager.addPlankton(Number.POSITIVE_INFINITY), 0);
  assert.equal(manager.getBestDepth(), 840);
});

test('PROFILE: schema version validation distinguishes v2, invalid/older schema, and future schema', () => {
  // Invalid older schemaVersion (v1) -> backed up & recovered
  const oldStorage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify({ schemaVersion: 1, progress: { bestDepth: 100 } }),
    [LEGACY_STORAGE_KEYS.bestDepth]: '222'
  });
  const oldManager = new SaveManager({ storage: oldStorage });
  assert.equal(oldManager.getLoadStatus(), 'recovered-from-corrupt');
  assert.equal(oldManager.getBestDepth(), 222);
  assert.ok(oldStorage.peek(PROFILE_CORRUPT_BACKUP_KEY)?.includes('"schemaVersion":1'));

  // Missing schemaVersion -> backed up & recovered
  const missingVerStorage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify({ progress: { bestDepth: 100 } }),
    [LEGACY_STORAGE_KEYS.bestScore]: '510'
  });
  const missingVerManager = new SaveManager({ storage: missingVerStorage });
  assert.equal(missingVerManager.getLoadStatus(), 'recovered-from-corrupt');
  assert.equal(missingVerManager.getBestScore(), 510);

  // Future schemaVersion (v3) -> read-only protection
  const futurePayload = JSON.stringify({
    schemaVersion: 3,
    updatedAt: 1999999999,
    progress: { bestDepth: 999, bestScore: 2222, planktonBank: 500 },
    upgrades: { sonar: 5, regen: 4, armor: 3 },
    settings: { muted: true },
    evolutionTier: 'abyssal-leviathan'
  });
  const futureStorage = new MockStorage({ [PROFILE_STORAGE_KEY]: futurePayload });
  const futureManager = new SaveManager({ storage: futureStorage });
  assert.equal(futureManager.getLoadStatus(), 'future-schema-readonly');
  assert.equal(futureManager.isWriteLocked(), true);
  assert.equal(futureManager.getDetectedSchemaVersion(), 3);
  assert.equal(futureStorage.peek(PROFILE_STORAGE_KEY), futurePayload);
});

// ============================================================================
// MIGRATION TESTS
// ============================================================================

test('MIGRATION: migrates all five legacy keys with exact progress, upgrades, and mute state while preserving legacy keys', () => {
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '675',
    [LEGACY_STORAGE_KEYS.bestScore]: '1140',
    [LEGACY_STORAGE_KEYS.planktonBank]: '285',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 3, regen: 2, armor: 1 }),
    [LEGACY_STORAGE_KEYS.muted]: '1'
  });

  const manager = new SaveManager({ storage, now: () => 1700100000000 });
  assert.equal(manager.getLoadStatus(), 'migrated');

  assert.deepEqual(manager.getProfile(), {
    schemaVersion: 2,
    updatedAt: 1700100000000,
    progress: {
      bestDepth: 675,
      bestScore: 1140,
      planktonBank: 285
    },
    upgrades: {
      sonar: 3,
      regen: 2,
      armor: 1
    },
    settings: {
      muted: true
    }
  });

  // Authoritative v2 profile persisted
  const persistedRaw = storage.peek(PROFILE_STORAGE_KEY);
  assert.ok(persistedRaw);
  assert.deepEqual(JSON.parse(persistedRaw), manager.getProfile());

  // All 5 legacy keys remain preserved and undeleted
  assert.equal(storage.removeCalls.length, 0);
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.bestDepth), '675');
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.bestScore), '1140');
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.planktonBank), '285');
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.upgrades), JSON.stringify({ sonar: 3, regen: 2, armor: 1 }));
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.muted), '1');
});

test('MIGRATION: defaults only individual invalid or missing legacy fields while preserving valid ones', () => {
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '410',
    [LEGACY_STORAGE_KEYS.bestScore]: 'corrupted',
    [LEGACY_STORAGE_KEYS.planktonBank]: '-25',
    [LEGACY_STORAGE_KEYS.upgrades]: '{"sonar":2,"regen":"bad"}',
    [LEGACY_STORAGE_KEYS.muted]: '0'
  });

  const manager = new SaveManager({ storage, now: () => 100 });
  assert.equal(manager.getLoadStatus(), 'migrated');
  assert.equal(manager.getBestDepth(), 410);
  assert.equal(manager.getBestScore(), 0);
  assert.equal(manager.getPlanktonBank(), 0);
  assert.deepEqual(manager.getUpgrades(), { sonar: 2, regen: 0, armor: 0 });
  assert.equal(manager.getMuted(), false);
});

test('MIGRATION: repeated initialization is idempotent and never duplicates rewards or resets progress', () => {
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '300',
    [LEGACY_STORAGE_KEYS.bestScore]: '450',
    [LEGACY_STORAGE_KEYS.planktonBank]: '120',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 1, regen: 1, armor: 0 }),
    [LEGACY_STORAGE_KEYS.muted]: '0'
  });

  const first = new SaveManager({ storage, now: () => 1000 });
  assert.equal(first.getLoadStatus(), 'migrated');
  assert.equal(first.getPlanktonBank(), 120);

  // Second initialization loads existing v2 without re-migrating or adding bank again
  storage.resetCounts();
  const second = new SaveManager({ storage, now: () => 2000 });
  assert.equal(second.getLoadStatus(), 'loaded');
  assert.equal(second.getPlanktonBank(), 120);
  assert.equal(second.getBestDepth(), 300);
  assert.deepEqual(second.getUpgrades(), { sonar: 1, regen: 1, armor: 0 });
  assert.equal(storage.setCalls.length, 0);

  // Explicit reload call is also idempotent
  second.loadProfile();
  assert.equal(second.getPlanktonBank(), 120);
  assert.equal(storage.setCalls.length, 0);
});

test('MIGRATION: valid v2 profile takes precedence over stale legacy values', () => {
  const v2Profile: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 999999,
    progress: {
      bestDepth: 1500,
      bestScore: 2400,
      planktonBank: 610
    },
    upgrades: {
      sonar: 5,
      regen: 4,
      armor: 3
    },
    settings: {
      muted: false
    }
  };

  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify(v2Profile),
    // Stale legacy values
    [LEGACY_STORAGE_KEYS.bestDepth]: '120',
    [LEGACY_STORAGE_KEYS.bestScore]: '180',
    [LEGACY_STORAGE_KEYS.planktonBank]: '15',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 0, regen: 0, armor: 0 }),
    [LEGACY_STORAGE_KEYS.muted]: '1'
  });

  const manager = new SaveManager({ storage });
  assert.equal(manager.getLoadStatus(), 'loaded');
  assert.deepEqual(manager.getProfile(), v2Profile);
  // Primary profile and legacy keys are not rewritten; missing last-good backup is initialized once
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
  assert.deepEqual(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!), v2Profile);
});

test('MIGRATION: corrupted v2 profile is backed up and safely recovered from legacy data', () => {
  const corruptRaw = '{"schemaVersion":2,"progress":{"bestDepth":';
  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: corruptRaw,
    [LEGACY_STORAGE_KEYS.bestDepth]: '530',
    [LEGACY_STORAGE_KEYS.bestScore]: '890',
    [LEGACY_STORAGE_KEYS.planktonBank]: '175',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 2, regen: 1, armor: 1 }),
    [LEGACY_STORAGE_KEYS.muted]: '1'
  });

  const manager = new SaveManager({ storage, now: () => 424242 });
  assert.equal(manager.getLoadStatus(), 'recovered-from-corrupt');

  // Corrupted raw payload was preserved verbatim for recovery
  assert.equal(storage.peek(PROFILE_CORRUPT_BACKUP_KEY), corruptRaw);

  // Player progress was recovered from legacy keys
  assert.deepEqual(manager.getProfile(), {
    schemaVersion: 2,
    updatedAt: 424242,
    progress: {
      bestDepth: 530,
      bestScore: 890,
      planktonBank: 175
    },
    upgrades: {
      sonar: 2,
      regen: 1,
      armor: 1
    },
    settings: {
      muted: true
    }
  });

  // Recovered profile was written back cleanly so subsequent reloads load normally
  const reloaded = new SaveManager({ storage });
  assert.equal(reloaded.getLoadStatus(), 'loaded');
  assert.equal(reloaded.getBestDepth(), 530);
  assert.equal(reloaded.getPlanktonBank(), 175);
  assert.equal(reloaded.getMuted(), true);
  // Original legacy keys still untouched
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.bestDepth), '530');
});

test('MIGRATION: unsupported future schema is preserved and never overwritten by older schema', () => {
  const futureRaw = JSON.stringify({
    schemaVersion: 4,
    updatedAt: 1800000000000,
    progress: { bestDepth: 2500, bestScore: 5000, planktonBank: 900 },
    upgrades: { sonar: 5, regen: 5, armor: 3 },
    settings: { muted: false },
    futureField: { biomeUnlock: 'hadal-trench' }
  });

  const storage = new MockStorage({ [PROFILE_STORAGE_KEY]: futureRaw });
  const timers = new FakeTimerController();
  const manager = new SaveManager({
    storage,
    scheduleTimer: timers.schedule,
    cancelTimer: timers.cancel
  });

  assert.equal(manager.getLoadStatus(), 'future-schema-readonly');
  assert.equal(manager.isWriteLocked(), true);

  // Attempting mutations, scheduled saves, flushes, or normal reset must NOT overwrite future schema
  manager.addPlankton(50);
  manager.updateBestDepth(3000, { immediate: true });
  manager.setMuted(true);
  manager.scheduleSave();
  assert.equal(manager.flush(), false);
  manager.resetProfile({ confirm: true });
  timers.runAll();

  assert.equal(storage.setCalls.length, 0);
  assert.equal(storage.peek(PROFILE_STORAGE_KEY), futureRaw);
});

// ============================================================================
// PERSISTENCE TESTS
// ============================================================================

test('PERSISTENCE: deferred save scheduling coalesces multiple rapid plankton updates into a single write', () => {
  const storage = new MockStorage();
  const timers = new FakeTimerController();
  let clock = 1000;

  const manager = new SaveManager({
    storage,
    debounceMs: 400,
    now: () => clock,
    scheduleTimer: timers.schedule,
    cancelTimer: timers.cancel
  });

  // Simulate 10 plankton pickups inside gameplay loop
  for (let i = 0; i < 10; i++) {
    manager.addPlankton(10);
  }

  // In-memory profile updated immediately, but ZERO synchronous storage writes occurred
  assert.equal(manager.getPlanktonBank(), 100);
  assert.equal(manager.hasPendingChanges(), true);
  assert.equal(storage.setCalls.length, 0);
  assert.equal(timers.scheduleCalls, 1);
  assert.equal(timers.pendingCount, 1);

  // When deferred timer executes, all 10 pickups flush in ONE single save cycle (primary + last-good backup)
  clock = 1400;
  timers.runAll();
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
  assert.equal(storage.setCalls.length, 2);
  assert.equal(storage.setCalls[0].key, PROFILE_STORAGE_KEY);
  assert.equal(storage.setCalls[1].key, PROFILE_LAST_GOOD_BACKUP_KEY);
  assert.equal(storage.setCalls[0].value, storage.setCalls[1].value);
  assert.equal(manager.hasPendingChanges(), false);

  const saved = JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!) as AmphiberProfile;
  assert.equal(saved.progress.planktonBank, 100);
  assert.equal(saved.updatedAt, 1400);

  // Redundant flush with no changes performs zero additional writes
  assert.equal(manager.flush(), false);
  assert.equal(storage.setCalls.length, 2);
});

test('PERSISTENCE: immediate flush triggers on run completion, upgrades, and audio setting changes', () => {
  const storage = new MockStorage();
  const timers = new FakeTimerController();
  const manager = new SaveManager({
    storage,
    scheduleTimer: timers.schedule,
    cancelTimer: timers.cancel
  });

  // Collect plankton (deferred -> 0 writes)
  manager.addPlankton(120);
  assert.equal(storage.setCalls.length, 0);
  assert.equal(timers.pendingCount, 1);

  // Run completion flushes immediately (cancels pending timer and writes primary + backup once)
  const run = manager.recordRunResult(350, 470);
  assert.equal(run.isNewBestDepth, true);
  assert.equal(run.isNewBestScore, true);
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
  assert.equal(timers.pendingCount, 0);
  assert.equal(manager.hasPendingChanges(), false);

  // Upgrade purchase flushes immediately
  manager.applyUpgradePurchase(75, { sonar: 1, regen: 0, armor: 0 });
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 2);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 2);
  assert.equal(manager.getPlanktonBank(), 75);
  assert.equal(manager.getUpgrades().sonar, 1);

  // Audio mute setting change flushes immediately
  manager.setMuted(true);
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 3);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 3);
  assert.equal(manager.getMuted(), true);

  // Setting same mute value again avoids unnecessary write
  manager.setMuted(true);
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 3);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 3);
});

test('PERSISTENCE: pagehide and visibilitychange(hidden) flush pending saves and detach cleanly', () => {
  const storage = new MockStorage();
  const timers = new FakeTimerController();
  const manager = new SaveManager({
    storage,
    scheduleTimer: timers.schedule,
    cancelTimer: timers.cancel
  });

  const winListeners: Record<string, Array<() => void>> = {};
  const docListeners: Record<string, Array<() => void>> = {};

  const fakeWin: SaveWindowLike = {
    addEventListener(type, listener) {
      (winListeners[type] ||= []).push(listener);
    },
    removeEventListener(type, listener) {
      winListeners[type] = (winListeners[type] || []).filter((fn) => fn !== listener);
    }
  };

  let hidden = false;
  const fakeDoc: SaveDocumentLike = {
    get hidden() {
      return hidden;
    },
    addEventListener(type, listener) {
      (docListeners[type] ||= []).push(listener);
    },
    removeEventListener(type, listener) {
      docListeners[type] = (docListeners[type] || []).filter((fn) => fn !== listener);
    }
  };

  const detach = attachSaveLifecycleListeners(manager, fakeWin, fakeDoc);

  // Queue deferred plankton update
  manager.addPlankton(30);
  assert.equal(storage.setCalls.length, 0);

  // visibilitychange while visible does NOT flush prematurely
  hidden = false;
  docListeners.visibilitychange.forEach((fn) => fn());
  assert.equal(storage.setCalls.length, 0);

  // visibilitychange when hidden flushes immediately (primary + backup)
  hidden = true;
  docListeners.visibilitychange.forEach((fn) => fn());
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
  assert.equal(manager.hasPendingChanges(), false);

  // Queue another deferred update and trigger pagehide
  manager.addPlankton(20);
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  winListeners.pagehide.forEach((fn) => fn());
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 2);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 2);
  assert.equal(JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!).progress.planktonBank, 50);

  // Detach removes listeners
  detach();
  assert.equal(winListeners.pagehide.length, 0);
  assert.equal(docListeners.visibilitychange.length, 0);
});

test('PERSISTENCE: handles storage quota errors gracefully without crashing and retries cleanly once space is available', () => {
  const storage = new MockStorage();
  const errors: Array<{ operation: string; message: string }> = [];
  const manager = new SaveManager({
    storage,
    onStorageError: (err, operation) => {
      errors.push({ operation, message: err instanceof Error ? err.message : String(err) });
    }
  });

  const quotaError = new Error('QuotaExceededError');
  quotaError.name = 'QuotaExceededError';
  storage.throwOnSet = quotaError;

  // Must not throw on quota failure
  assert.doesNotThrow(() => {
    manager.addPlankton(90, { immediate: true });
  });

  // In-memory state stays intact, dirty remains true for future retry, error recorded
  assert.equal(manager.getPlanktonBank(), 90);
  assert.equal(manager.hasPendingChanges(), true);
  assert.equal(manager.getLastError(), quotaError);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].operation, 'write');

  // Once storage quota is freed, subsequent flush succeeds cleanly
  storage.throwOnSet = null;
  assert.equal(manager.flush(), true);
  assert.equal(manager.hasPendingChanges(), false);
  assert.equal(manager.getLastError(), null);
  assert.equal(JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!).progress.planktonBank, 90);
});

test('PERSISTENCE: reload restores saved profile completely and duplicate reward transactions are prevented', () => {
  const storage = new MockStorage();
  const timers = new FakeTimerController();

  const session1 = new SaveManager({
    storage,
    now: () => 555555,
    scheduleTimer: timers.schedule,
    cancelTimer: timers.cancel
  });

  // Idempotent transaction prevents duplicate reward credit
  assert.equal(session1.addPlankton(40, { transactionId: 'pickup-1' }), 40);
  assert.equal(session1.addPlankton(40, { transactionId: 'pickup-1' }), 40);
  assert.equal(session1.addPlankton(60, { transactionId: 'pickup-2' }), 100);

  session1.recordRunResult(720, 820);
  session1.applyUpgradePurchase(55, { sonar: 1, regen: 0, armor: 0 });
  session1.setMuted(true);

  // Simulate full browser reload with a brand new SaveManager instance
  const session2 = new SaveManager({ storage });
  assert.equal(session2.getLoadStatus(), 'loaded');
  assert.deepEqual(session2.getProfile(), {
    schemaVersion: 2,
    updatedAt: 555555,
    progress: {
      bestDepth: 720,
      bestScore: 820,
      planktonBank: 55
    },
    upgrades: {
      sonar: 1,
      regen: 0,
      armor: 0
    },
    settings: {
      muted: true
    }
  });
});

test('PERSISTENCE: explicit profile reset requires confirmation and never deletes legacy keys', () => {
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '400',
    [LEGACY_STORAGE_KEYS.planktonBank]: '100'
  });

  const manager = new SaveManager({ storage, now: () => 777 });
  assert.equal(manager.getBestDepth(), 400);

  // Invalid reset call without confirm: true throws
  assert.throws(() => {
    manager.resetProfile({ confirm: false as unknown as true });
  });
  assert.equal(manager.getBestDepth(), 400);

  // Explicit reset clears v2 profile while keeping legacy keys untouched
  const reset = manager.resetProfile({ confirm: true });
  assert.equal(reset.progress.bestDepth, 0);
  assert.equal(reset.progress.planktonBank, 0);
  assert.equal(storage.removeCalls.length, 0);
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.bestDepth), '400');

  // Reloading after explicit reset loads the clean v2 profile (does NOT re-migrate legacy)
  const reloaded = new SaveManager({ storage });
  assert.equal(reloaded.getLoadStatus(), 'loaded');
  assert.equal(reloaded.getBestDepth(), 0);
  assert.equal(reloaded.getPlanktonBank(), 0);
});

test('INTEGRATION: SoundEngine uses SaveManager as authoritative mute preference without writing legacy audio key', () => {
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.muted]: '1'
  });

  const saveManager = new SaveManager({ storage });
  assert.equal(saveManager.getMuted(), true);
  storage.resetCounts();

  const audio = new SoundEngine({
    createAudioContext: () => null,
    initialMuted: saveManager.getMuted(),
    onMuteChange: (muted) => {
      saveManager.setMuted(muted);
    },
    storage: null
  });

  assert.equal(audio.muted, true);

  // Toggle mute through SoundEngine -> persists into amphiber_profile_v2 + last-good backup, never abyssal_echo_muted
  audio.toggleMuted();
  assert.equal(audio.muted, false);
  assert.equal(saveManager.getMuted(), false);
  assert.equal(storage.setCalls.length, 2);
  assert.equal(storage.setCalls[0].key, PROFILE_STORAGE_KEY);
  assert.equal(storage.setCalls[1].key, PROFILE_LAST_GOOD_BACKUP_KEY);
  assert.equal(storage.setCalls[0].value, storage.setCalls[1].value);
  assert.equal(storage.peek(AUDIO_STORAGE_KEY), '1'); // Original legacy key left untouched

  // Reload both SaveManager and SoundEngine -> authoritative v2 false state wins over stale legacy '1'
  const reloadedSave = new SaveManager({ storage });
  const reloadedAudio = new SoundEngine({
    createAudioContext: () => null,
    initialMuted: reloadedSave.getMuted(),
    onMuteChange: (muted) => {
      reloadedSave.setMuted(muted);
    },
    storage: null
  });
  assert.equal(reloadedSave.getMuted(), false);
  assert.equal(reloadedAudio.muted, false);
});

// ============================================================================
// PHASE 0.2C.1: LAST-KNOWN-GOOD PROFILE BACKUP & RECOVERY TESTS
// ============================================================================

test('BACKUP: initial migration creates a valid last-known-good backup after primary write succeeds', () => {
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '420',
    [LEGACY_STORAGE_KEYS.bestScore]: '760',
    [LEGACY_STORAGE_KEYS.planktonBank]: '195',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 2, regen: 1, armor: 1 }),
    [LEGACY_STORAGE_KEYS.muted]: '1'
  });

  const manager = new SaveManager({ storage, now: () => 1700500000000 });
  assert.equal(manager.getLoadStatus(), 'migrated');

  // Primary is written first, then last-known-good backup with the exact same serialized string
  assert.equal(storage.setCalls.length, 2);
  assert.equal(storage.setCalls[0].key, PROFILE_STORAGE_KEY);
  assert.equal(storage.setCalls[1].key, PROFILE_LAST_GOOD_BACKUP_KEY);
  assert.equal(storage.setCalls[0].value, storage.setCalls[1].value);

  const primary = JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!) as AmphiberProfile;
  const backup = JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!) as AmphiberProfile;
  assert.equal(isValidProfile(backup), true);
  assert.deepEqual(backup, primary);
  assert.deepEqual(backup.progress, { bestDepth: 420, bestScore: 760, planktonBank: 195 });
  assert.deepEqual(backup.upgrades, { sonar: 2, regen: 1, armor: 1 });
  assert.equal(backup.settings.muted, true);

  // Legacy keys remain completely untouched
  assert.equal(storage.removeCalls.length, 0);
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.planktonBank), '195');

  // Idempotent reload performs zero writes
  storage.resetCounts();
  const reloaded = new SaveManager({ storage, now: () => 1700500005000 });
  assert.equal(reloaded.getLoadStatus(), 'loaded');
  assert.equal(storage.setCalls.length, 0);
});

test('BACKUP: successful saves update the last-known-good backup with the identical serialized profile', () => {
  const storage = new MockStorage();
  let clock = 2000;
  const manager = new SaveManager({ storage, now: () => clock });

  manager.addPlankton(150, { immediate: true });
  assert.equal(storage.setCalls.length, 2);
  assert.equal(storage.setCalls[0].key, PROFILE_STORAGE_KEY);
  assert.equal(storage.setCalls[1].key, PROFILE_LAST_GOOD_BACKUP_KEY);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), storage.peek(PROFILE_STORAGE_KEY));

  const parsedBackup = JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!) as AmphiberProfile;
  assert.equal(isValidProfile(parsedBackup), true);
  assert.equal(parsedBackup.progress.planktonBank, 150);
  assert.equal(parsedBackup.updatedAt, 2000);
});

test('BACKUP: multiple progress updates preserve the latest valid backup', () => {
  const storage = new MockStorage();
  let clock = 1000;
  const manager = new SaveManager({ storage, now: () => clock });

  // Update 1: earn plankton
  clock = 1100;
  manager.addPlankton(120, { immediate: true });
  assert.equal(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!).progress.planktonBank, 120);

  // Update 2: record run result
  clock = 1200;
  manager.recordRunResult(640, 1180);
  assert.equal(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!).progress.bestDepth, 640);
  assert.equal(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!).progress.bestScore, 1180);

  // Update 3: purchase upgrades
  clock = 1300;
  manager.applyUpgradePurchase(75, { sonar: 1, regen: 0, armor: 0 });
  clock = 1400;
  manager.addPlankton(200, { immediate: true });
  clock = 1500;
  manager.applyUpgradePurchase(160, { sonar: 2, regen: 1, armor: 1 });
  clock = 1600;
  manager.setMuted(true);

  const latestBackup = JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!) as AmphiberProfile;
  assert.deepEqual(latestBackup, {
    schemaVersion: 2,
    updatedAt: 1600,
    progress: {
      bestDepth: 640,
      bestScore: 1180,
      planktonBank: 160
    },
    upgrades: {
      sonar: 2,
      regen: 1,
      armor: 1
    },
    settings: {
      muted: true
    }
  });
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), storage.peek(PROFILE_STORAGE_KEY));
});

test('BACKUP: corrupted primary recovers from last-known-good data instead of stale legacy snapshot', () => {
  // Start with legacy v1 data
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '150',
    [LEGACY_STORAGE_KEYS.bestScore]: '240',
    [LEGACY_STORAGE_KEYS.planktonBank]: '60',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 0, regen: 0, armor: 0 }),
    [LEGACY_STORAGE_KEYS.muted]: '0'
  });

  let clock = 5000;
  const session1 = new SaveManager({ storage, now: () => clock });
  assert.equal(session1.getLoadStatus(), 'migrated');

  // Earn significant post-migration progress across multiple updates
  clock = 6000;
  session1.addPlankton(340, { immediate: true }); // bank: 400
  clock = 7000;
  session1.recordRunResult(1480, 2950);
  clock = 8000;
  session1.applyUpgradePurchase(215, { sonar: 3, regen: 2, armor: 1 });
  clock = 9000;
  session1.setMuted(true);

  const expectedLatest = session1.getProfile();
  const corruptPrimary = '{"schemaVersion":2,"progress":{"bestDepth":CORRUPT';
  storage.setRaw(PROFILE_STORAGE_KEY, corruptPrimary);
  storage.resetCounts();

  // Reload with corrupted primary -> must recover post-migration progress from last_good
  clock = 10000;
  const recovered = new SaveManager({ storage, now: () => clock });
  assert.equal(recovered.getLoadStatus(), 'recovered-from-backup');
  assert.equal(storage.peek(PROFILE_CORRUPT_BACKUP_KEY), corruptPrimary);

  // Restored exact plankton, upgrade levels, records, and mute state
  assert.deepEqual(recovered.getProfile(), expectedLatest);
  assert.equal(recovered.getPlanktonBank(), 215);
  assert.deepEqual(recovered.getUpgrades(), { sonar: 3, regen: 2, armor: 1 });
  assert.equal(recovered.getBestDepth(), 1480);
  assert.equal(recovered.getBestScore(), 2950);
  assert.equal(recovered.getMuted(), true);

  // Clean primary profile written back; identical backup was NOT unnecessarily rewritten
  assert.equal(storage.setCallsFor(PROFILE_CORRUPT_BACKUP_KEY).length, 1);
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 0);
  assert.deepEqual(JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!), expectedLatest);

  // Legacy keys remain untouched and undeleted
  assert.equal(storage.removeCalls.length, 0);
  assert.equal(storage.peek(LEGACY_STORAGE_KEYS.planktonBank), '60');

  // Subsequent reload loads cleanly from repaired primary with zero writes
  storage.resetCounts();
  const nextReload = new SaveManager({ storage, now: () => 11000 });
  assert.equal(nextReload.getLoadStatus(), 'loaded');
  assert.deepEqual(nextReload.getProfile(), expectedLatest);
  assert.equal(storage.setCalls.length, 0);
});

test('BACKUP: recovery restores exact plankton bank and all upgrade levels accurately', () => {
  const backupProfile: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 888888,
    progress: {
      bestDepth: 1920,
      bestScore: 4110,
      planktonBank: 545
    },
    upgrades: {
      sonar: 5,
      regen: 4,
      armor: 3
    },
    settings: {
      muted: false
    }
  };

  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: 'not-valid-json{{{',
    [PROFILE_LAST_GOOD_BACKUP_KEY]: JSON.stringify(backupProfile),
    [LEGACY_STORAGE_KEYS.planktonBank]: '10',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 1, regen: 0, armor: 0 })
  });

  const manager = new SaveManager({ storage });
  assert.equal(manager.getLoadStatus(), 'recovered-from-backup');
  assert.equal(manager.getPlanktonBank(), 545);
  assert.deepEqual(manager.getUpgrades(), { sonar: 5, regen: 4, armor: 3 });
  assert.equal(manager.getBestDepth(), 1920);
  assert.equal(manager.getBestScore(), 4110);
  assert.equal(manager.getMuted(), false);
});

test('BACKUP: corrupt or invalid backup falls back to legacy recovery and defaults when no legacy exists', () => {
  // Case 1: corrupt primary + corrupt JSON backup + valid legacy keys -> falls back to legacy
  const corruptPrimary = '{"broken":';
  const storageWithLegacy = new MockStorage({
    [PROFILE_STORAGE_KEY]: corruptPrimary,
    [PROFILE_LAST_GOOD_BACKUP_KEY]: '{corrupt-backup',
    [LEGACY_STORAGE_KEYS.bestDepth]: '510',
    [LEGACY_STORAGE_KEYS.bestScore]: '880',
    [LEGACY_STORAGE_KEYS.planktonBank]: '145',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 2, regen: 2, armor: 1 }),
    [LEGACY_STORAGE_KEYS.muted]: '1'
  });

  const recoveredFromLegacy = new SaveManager({ storage: storageWithLegacy, now: () => 30000 });
  assert.equal(recoveredFromLegacy.getLoadStatus(), 'recovered-from-corrupt');
  assert.equal(storageWithLegacy.peek(PROFILE_CORRUPT_BACKUP_KEY), corruptPrimary);
  assert.equal(recoveredFromLegacy.getBestDepth(), 510);
  assert.equal(recoveredFromLegacy.getBestScore(), 880);
  assert.equal(recoveredFromLegacy.getPlanktonBank(), 145);
  assert.deepEqual(recoveredFromLegacy.getUpgrades(), { sonar: 2, regen: 2, armor: 1 });
  assert.equal(recoveredFromLegacy.getMuted(), true);
  // Both primary and backup were repaired to the clean recovered profile
  assert.equal(
    storageWithLegacy.peek(PROFILE_LAST_GOOD_BACKUP_KEY),
    storageWithLegacy.peek(PROFILE_STORAGE_KEY)
  );

  // Case 2: corrupt primary + structurally invalid v2 backup (missing progress/upgrades/settings) -> falls back to legacy
  const storageWithEmptyV2Backup = new MockStorage({
    [PROFILE_STORAGE_KEY]: 'invalid',
    [PROFILE_LAST_GOOD_BACKUP_KEY]: JSON.stringify({ schemaVersion: 2 }),
    [LEGACY_STORAGE_KEYS.planktonBank]: '95'
  });
  const recoveredStruct = new SaveManager({ storage: storageWithEmptyV2Backup, now: () => 31000 });
  assert.equal(recoveredStruct.getLoadStatus(), 'recovered-from-corrupt');
  assert.equal(recoveredStruct.getPlanktonBank(), 95);

  // Case 3: corrupt primary + corrupt backup + NO legacy data -> safe defaults
  const storageNoLegacy = new MockStorage({
    [PROFILE_STORAGE_KEY]: 'corrupt-primary',
    [PROFILE_LAST_GOOD_BACKUP_KEY]: JSON.stringify({ schemaVersion: 1, progress: { bestDepth: 999 } })
  });
  const recoveredDefaults = new SaveManager({ storage: storageNoLegacy, now: () => 32000 });
  assert.equal(recoveredDefaults.getLoadStatus(), 'recovered-from-corrupt');
  assert.deepEqual(recoveredDefaults.getProfile(), createDefaultProfile(32000));
});

test('BACKUP: failed primary writes do not replace the previous valid backup', () => {
  const storage = new MockStorage();
  const errors: Array<{ operation: string; error: unknown }> = [];
  let clock = 1000;

  const manager = new SaveManager({
    storage,
    now: () => clock,
    onStorageError: (error, operation) => {
      errors.push({ operation, error });
    }
  });

  // Establish a valid primary + valid backup
  clock = 1100;
  manager.addPlankton(180, { immediate: true });
  manager.applyUpgradePurchase(135, { sonar: 1, regen: 0, armor: 0 });
  const previousValidBackupRaw = storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!;
  assert.ok(previousValidBackupRaw);

  // Fail primary writes only
  const quotaErr = new Error('QuotaExceededError on primary');
  quotaErr.name = 'QuotaExceededError';
  storage.throwOnSetByKey.set(PROFILE_STORAGE_KEY, quotaErr);
  storage.resetCounts();

  clock = 1200;
  assert.doesNotThrow(() => {
    manager.addPlankton(90, { immediate: true });
  });

  // Primary write failed, backup was NOT attempted or overwritten
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 0);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), previousValidBackupRaw);
  assert.equal(manager.hasPendingChanges(), true);
  assert.equal(manager.getLastError(), quotaErr);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].operation, 'write');

  // Once primary write succeeds again, both primary and backup update to latest progress
  storage.throwOnSetByKey.delete(PROFILE_STORAGE_KEY);
  clock = 1300;
  assert.equal(manager.flush(), true);
  assert.equal(manager.hasPendingChanges(), false);
  assert.equal(manager.getLastError(), null);
  assert.equal(JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!).progress.planktonBank, 225);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), storage.peek(PROFILE_STORAGE_KEY));
});

test('BACKUP: failed backup writes do not crash gameplay and preserve previous valid backup', () => {
  const storage = new MockStorage();
  const errors: Array<{ operation: string; error: unknown }> = [];
  let clock = 2000;

  const manager = new SaveManager({
    storage,
    now: () => clock,
    onStorageError: (error, operation) => {
      errors.push({ operation, error });
    }
  });

  // Save #1 succeeds for both primary and backup
  clock = 2100;
  manager.addPlankton(100, { immediate: true });
  const firstValidBackupRaw = storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!;
  assert.equal(JSON.parse(firstValidBackupRaw).progress.planktonBank, 100);

  // Fail backup writes ONLY (simulate QuotaExceededError when writing amphiber_profile_v2_last_good)
  const backupQuotaErr = new Error('QuotaExceededError on backup');
  backupQuotaErr.name = 'QuotaExceededError';
  storage.throwOnSetByKey.set(PROFILE_LAST_GOOD_BACKUP_KEY, backupQuotaErr);

  clock = 2200;
  let flushSucceeded = false;
  assert.doesNotThrow(() => {
    manager.addPlankton(75);
    flushSucceeded = manager.flush();
  });

  // Gameplay continues smoothly: primary succeeded, dirty cleared, previous valid backup preserved
  assert.equal(flushSucceeded, true);
  assert.equal(manager.hasPendingChanges(), false);
  assert.equal(manager.getPlanktonBank(), 175);
  assert.equal(JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!).progress.planktonBank, 175);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), firstValidBackupRaw);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].operation, 'backup');
  assert.equal(errors[0].error, backupQuotaErr);

  // Subsequent save once quota frees updates backup cleanly
  storage.throwOnSetByKey.delete(PROFILE_LAST_GOOD_BACKUP_KEY);
  clock = 2300;
  manager.addPlankton(25, { immediate: true });
  assert.equal(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!).progress.planktonBank, 200);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), storage.peek(PROFILE_STORAGE_KEY));
  assert.equal(manager.getLastError(), null);
});

test('BACKUP: unsupported future schemas in primary or backup are never downgraded', () => {
  const futureV3Payload = JSON.stringify({
    schemaVersion: 3,
    updatedAt: 1999999999000,
    progress: { bestDepth: 3200, bestScore: 8400, planktonBank: 1200 },
    upgrades: { sonar: 5, regen: 5, armor: 3 },
    settings: { muted: true },
    futureEvolution: { species: 'abyssal-nautilus' }
  });

  // Case 1: Future schema in primary -> neither primary nor backup is overwritten
  const storageFuturePrimary = new MockStorage({
    [PROFILE_STORAGE_KEY]: futureV3Payload,
    [PROFILE_LAST_GOOD_BACKUP_KEY]: futureV3Payload
  });
  const mgr1 = new SaveManager({ storage: storageFuturePrimary });
  assert.equal(mgr1.getLoadStatus(), 'future-schema-readonly');
  assert.equal(mgr1.isWriteLocked(), true);
  assert.equal(mgr1.getDetectedSchemaVersion(), 3);
  mgr1.addPlankton(100, { immediate: true });
  mgr1.recordRunResult(4000, 9999);
  mgr1.resetProfile({ confirm: true });
  assert.equal(storageFuturePrimary.setCalls.length, 0);
  assert.equal(storageFuturePrimary.peek(PROFILE_STORAGE_KEY), futureV3Payload);
  assert.equal(storageFuturePrimary.peek(PROFILE_LAST_GOOD_BACKUP_KEY), futureV3Payload);

  // Case 2: Corrupted primary + future schema in last_good backup -> backup is never downgraded
  const corruptPrimary = '{"schemaVersion":3,"corrupt';
  const storageFutureBackup = new MockStorage({
    [PROFILE_STORAGE_KEY]: corruptPrimary,
    [PROFILE_LAST_GOOD_BACKUP_KEY]: futureV3Payload
  });
  const mgr2 = new SaveManager({ storage: storageFutureBackup });
  assert.equal(mgr2.getLoadStatus(), 'future-schema-readonly');
  assert.equal(mgr2.isWriteLocked(), true);
  assert.equal(mgr2.getDetectedSchemaVersion(), 3);
  assert.equal(storageFutureBackup.peek(PROFILE_CORRUPT_BACKUP_KEY), corruptPrimary);
  // Neither primary nor last_good was overwritten with a downgraded v2 payload
  assert.equal(storageFutureBackup.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
  assert.equal(storageFutureBackup.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 0);
  assert.equal(storageFutureBackup.peek(PROFILE_LAST_GOOD_BACKUP_KEY), futureV3Payload);
  mgr2.addPlankton(50, { immediate: true });
  assert.equal(storageFutureBackup.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
  assert.equal(storageFutureBackup.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 0);
});

test('BACKUP: repeated recovery never duplicates rewards or mutates progress', () => {
  const storage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '200',
    [LEGACY_STORAGE_KEYS.bestScore]: '300',
    [LEGACY_STORAGE_KEYS.planktonBank]: '50',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 0, regen: 0, armor: 0 }),
    [LEGACY_STORAGE_KEYS.muted]: '0'
  });

  let clock = 1000;
  const session = new SaveManager({ storage, now: () => clock });
  clock = 2000;
  session.addPlankton(100, { immediate: true, transactionId: 'reward-run-1' });
  session.addPlankton(100, { immediate: true, transactionId: 'reward-run-1' }); // duplicate ignored
  clock = 3000;
  session.applyUpgradePurchase(105, { sonar: 1, regen: 0, armor: 0 });
  clock = 4000;
  session.recordRunResult(770, 1290);

  const expectedProfile = session.getProfile();
  assert.equal(expectedProfile.progress.planktonBank, 105);

  // Corrupt primary and recover 3 consecutive times
  for (let attempt = 1; attempt <= 3; attempt++) {
    storage.setRaw(PROFILE_STORAGE_KEY, `corrupted-attempt-${attempt}`);
    const recovered = new SaveManager({ storage, now: () => 5000 + attempt * 100 });
    assert.equal(recovered.getLoadStatus(), 'recovered-from-backup');
    assert.deepEqual(recovered.getProfile(), expectedProfile);
    assert.equal(recovered.getPlanktonBank(), 105);
    assert.deepEqual(recovered.getUpgrades(), { sonar: 1, regen: 0, armor: 0 });
    assert.equal(recovered.getBestDepth(), 770);
    assert.equal(recovered.getBestScore(), 1290);
    assert.equal(storage.peek(PROFILE_CORRUPT_BACKUP_KEY), `corrupted-attempt-${attempt}`);
  }

  // Final clean reload still matches exact expected values with zero writes
  storage.resetCounts();
  const finalSession = new SaveManager({ storage });
  assert.equal(finalSession.getLoadStatus(), 'loaded');
  assert.deepEqual(finalSession.getProfile(), expectedProfile);
  assert.equal(storage.setCalls.length, 0);
});

test('BACKUP: profile validator rejects invalid schema versions, out-of-range upgrades, and malformed numbers', () => {
  const valid = createDefaultProfile(1234);
  assert.equal(isValidProfile(valid), true);

  assert.equal(isValidProfile(null), false);
  assert.equal(isValidProfile({ ...valid, schemaVersion: 1 }), false);
  assert.equal(isValidProfile({ ...valid, schemaVersion: 3 }), false);
  assert.equal(isValidProfile({ ...valid, updatedAt: -1 }), false);
  assert.equal(isValidProfile({ ...valid, progress: { ...valid.progress, planktonBank: -5 } }), false);
  assert.equal(isValidProfile({ ...valid, progress: { ...valid.progress, bestDepth: 12.5 } }), false);
  assert.equal(isValidProfile({ ...valid, upgrades: { ...valid.upgrades, sonar: 99 } }), false);
  assert.equal(isValidProfile({ ...valid, upgrades: { ...valid.upgrades, armor: -1 } }), false);
  assert.equal(isValidProfile({ ...valid, settings: { muted: 'yes' } }), false);
});

// ============================================================================
// PHASE 0.2C.2: EXISTING PROFILE BACKUP INITIALIZATION TESTS
// ============================================================================

test('BACKUP INIT: valid v2 primary profile with no backup initializes backup without rewriting primary', () => {
  const existingProfile: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 1715000000000,
    progress: {
      bestDepth: 880,
      bestScore: 1620,
      planktonBank: 245
    },
    upgrades: {
      sonar: 3,
      regen: 2,
      armor: 1
    },
    settings: {
      muted: true
    }
  };
  const originalPrimaryRaw = JSON.stringify(existingProfile);
  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: originalPrimaryRaw
  });

  const manager = new SaveManager({ storage, now: () => 1716000000000 });
  assert.equal(manager.getLoadStatus(), 'loaded');
  assert.deepEqual(manager.getProfile(), existingProfile);

  // Primary is NEVER rewritten; backup is initialized once from the validated primary
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
  assert.equal(storage.peek(PROFILE_STORAGE_KEY), originalPrimaryRaw);
  assert.deepEqual(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!), existingProfile);

  // Immediate corruption before any new save can now recover full progress from the initialized backup
  storage.setRaw(PROFILE_STORAGE_KEY, '{"schemaVersion":2,"corrupt');
  const recovered = new SaveManager({ storage, now: () => 1716000005000 });
  assert.equal(recovered.getLoadStatus(), 'recovered-from-backup');
  assert.deepEqual(recovered.getProfile(), existingProfile);
});

test('BACKUP INIT: valid v2 primary profile with an invalid backup repairs backup without rewriting primary', () => {
  const validPrimary: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 1715100000000,
    progress: {
      bestDepth: 610,
      bestScore: 1090,
      planktonBank: 190
    },
    upgrades: {
      sonar: 2,
      regen: 1,
      armor: 1
    },
    settings: {
      muted: false
    }
  };

  const invalidBackups = [
    '{corrupt-json',
    '[]',
    JSON.stringify({ schemaVersion: 1, progress: { bestDepth: 50 } }),
    JSON.stringify({ schemaVersion: 2 }),
    JSON.stringify({
      schemaVersion: 2,
      updatedAt: 100,
      progress: { bestDepth: -10, bestScore: 0, planktonBank: 0 },
      upgrades: { sonar: 0, regen: 0, armor: 0 },
      settings: { muted: false }
    })
  ];

  for (const invalidBackup of invalidBackups) {
    const primaryRaw = JSON.stringify(validPrimary);
    const storage = new MockStorage({
      [PROFILE_STORAGE_KEY]: primaryRaw,
      [PROFILE_LAST_GOOD_BACKUP_KEY]: invalidBackup
    });

    const manager = new SaveManager({ storage, now: () => 1716100000000 });
    assert.equal(manager.getLoadStatus(), 'loaded');
    assert.deepEqual(manager.getProfile(), validPrimary);
    assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
    assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
    assert.equal(storage.peek(PROFILE_STORAGE_KEY), primaryRaw);
    assert.deepEqual(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!), validPrimary);
  }
});

test('BACKUP INIT: valid primary and valid backup remain unchanged with zero writes', () => {
  const primaryProfile: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 20000,
    progress: { bestDepth: 950, bestScore: 1740, planktonBank: 310 },
    upgrades: { sonar: 4, regen: 2, armor: 2 },
    settings: { muted: true }
  };
  // Even if an existing valid backup holds an earlier valid v2 snapshot, normal load leaves it untouched
  const olderValidBackup: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 15000,
    progress: { bestDepth: 700, bestScore: 1200, planktonBank: 180 },
    upgrades: { sonar: 3, regen: 2, armor: 1 },
    settings: { muted: false }
  };

  const backupRaw = JSON.stringify(olderValidBackup);
  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify(primaryProfile),
    [PROFILE_LAST_GOOD_BACKUP_KEY]: backupRaw
  });

  const manager = new SaveManager({ storage });
  assert.equal(manager.getLoadStatus(), 'loaded');
  // Primary remains the source of truth
  assert.deepEqual(manager.getProfile(), primaryProfile);
  // Zero storage writes during normal load
  assert.equal(storage.setCalls.length, 0);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), backupRaw);
});

test('BACKUP INIT: unsupported future-schema backup is preserved untouched during load and subsequent v2 saves', () => {
  const validPrimary: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 50000,
    progress: { bestDepth: 520, bestScore: 980, planktonBank: 150 },
    upgrades: { sonar: 2, regen: 1, armor: 0 },
    settings: { muted: false }
  };
  const futureV3BackupRaw = JSON.stringify({
    schemaVersion: 3,
    updatedAt: 99999999,
    progress: { bestDepth: 3500, bestScore: 9100, planktonBank: 1400 },
    upgrades: { sonar: 5, regen: 5, armor: 3 },
    settings: { muted: true },
    futureZone: 'hadal-rift'
  });

  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify(validPrimary),
    [PROFILE_LAST_GOOD_BACKUP_KEY]: futureV3BackupRaw
  });

  const manager = new SaveManager({ storage, now: () => 51000 });
  assert.equal(manager.getLoadStatus(), 'loaded');
  assert.equal(manager.isWriteLocked(), false);
  assert.deepEqual(manager.getProfile(), validPrimary);
  // Neither primary nor future-schema backup written on load
  assert.equal(storage.setCalls.length, 0);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), futureV3BackupRaw);

  // Subsequent v2 primary save still preserves the future-schema backup untouched
  manager.addPlankton(40, { immediate: true });
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 0);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), futureV3BackupRaw);
  assert.equal(JSON.parse(storage.peek(PROFILE_STORAGE_KEY)!).progress.planktonBank, 190);
});

test('BACKUP INIT: handles storage write failure and unavailable storage during backup initialization gracefully', () => {
  const existingProfile: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 70000,
    progress: { bestDepth: 430, bestScore: 790, planktonBank: 125 },
    upgrades: { sonar: 1, regen: 1, armor: 0 },
    settings: { muted: false }
  };
  const primaryRaw = JSON.stringify(existingProfile);
  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: primaryRaw
  });

  const quotaErr = new Error('QuotaExceededError on backup init');
  quotaErr.name = 'QuotaExceededError';
  storage.throwOnSetByKey.set(PROFILE_LAST_GOOD_BACKUP_KEY, quotaErr);

  const errors: Array<{ operation: string; error: unknown }> = [];
  let manager!: SaveManager;
  assert.doesNotThrow(() => {
    manager = new SaveManager({
      storage,
      onStorageError: (error, operation) => {
        errors.push({ operation, error });
      }
    });
  });

  assert.equal(manager.getLoadStatus(), 'loaded');
  assert.deepEqual(manager.getProfile(), existingProfile);
  assert.equal(manager.hasPendingChanges(), false);
  assert.equal(manager.getLastError(), quotaErr);
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
  assert.equal(storage.peek(PROFILE_STORAGE_KEY), primaryRaw);
  assert.equal(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY), null);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].operation, 'backup');

  // Gameplay continues normally after backup initialization failure
  storage.throwOnSetByKey.delete(PROFILE_LAST_GOOD_BACKUP_KEY);
  assert.equal(manager.addPlankton(35, { immediate: true }), 160);
  assert.equal(JSON.parse(storage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)!).progress.planktonBank, 160);
});

test('BACKUP INIT: repeated initialization does not create unnecessary writes', () => {
  const existingProfile: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 80000,
    progress: { bestDepth: 710, bestScore: 1340, planktonBank: 220 },
    upgrades: { sonar: 2, regen: 2, armor: 1 },
    settings: { muted: true }
  };

  const storage = new MockStorage({
    [PROFILE_STORAGE_KEY]: JSON.stringify(existingProfile)
  });

  // First load initializes missing backup (1 backup write, 0 primary writes)
  const first = new SaveManager({ storage });
  assert.equal(first.getLoadStatus(), 'loaded');
  assert.equal(storage.setCallsFor(PROFILE_STORAGE_KEY).length, 0);
  assert.equal(storage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);

  // Repeated loads and explicit loadProfile() perform ZERO writes
  storage.resetCounts();
  const second = new SaveManager({ storage });
  assert.equal(second.getLoadStatus(), 'loaded');
  assert.deepEqual(second.getProfile(), existingProfile);
  second.loadProfile();
  const third = new SaveManager({ storage });
  assert.equal(third.getLoadStatus(), 'loaded');
  assert.equal(storage.setCalls.length, 0);
});

test('BACKUP INIT: existing corrupted-profile recovery priority and legacy migration remain intact', () => {
  // 1) Corrupted primary with valid backup still recovers from backup over stale legacy
  const validBackup: AmphiberProfile = {
    schemaVersion: 2,
    updatedAt: 91000,
    progress: { bestDepth: 1120, bestScore: 2240, planktonBank: 330 },
    upgrades: { sonar: 3, regen: 2, armor: 2 },
    settings: { muted: true }
  };
  const recoveryStorage = new MockStorage({
    [PROFILE_STORAGE_KEY]: '{"schemaVersion":2,"corrupt',
    [PROFILE_LAST_GOOD_BACKUP_KEY]: JSON.stringify(validBackup),
    [LEGACY_STORAGE_KEYS.planktonBank]: '25'
  });
  const recovered = new SaveManager({ storage: recoveryStorage });
  assert.equal(recovered.getLoadStatus(), 'recovered-from-backup');
  assert.deepEqual(recovered.getProfile(), validBackup);
  assert.equal(recoveryStorage.peek(PROFILE_CORRUPT_BACKUP_KEY), '{"schemaVersion":2,"corrupt');

  // 2) First-time legacy migration still creates both primary and backup while keeping legacy keys
  const migrationStorage = new MockStorage({
    [LEGACY_STORAGE_KEYS.bestDepth]: '310',
    [LEGACY_STORAGE_KEYS.bestScore]: '520',
    [LEGACY_STORAGE_KEYS.planktonBank]: '115',
    [LEGACY_STORAGE_KEYS.upgrades]: JSON.stringify({ sonar: 1, regen: 1, armor: 0 }),
    [LEGACY_STORAGE_KEYS.muted]: '0'
  });
  const migrated = new SaveManager({ storage: migrationStorage, now: () => 92000 });
  assert.equal(migrated.getLoadStatus(), 'migrated');
  assert.equal(migrationStorage.setCallsFor(PROFILE_STORAGE_KEY).length, 1);
  assert.equal(migrationStorage.setCallsFor(PROFILE_LAST_GOOD_BACKUP_KEY).length, 1);
  assert.equal(
    migrationStorage.peek(PROFILE_STORAGE_KEY),
    migrationStorage.peek(PROFILE_LAST_GOOD_BACKUP_KEY)
  );
  assert.equal(migrationStorage.removeCalls.length, 0);
});
