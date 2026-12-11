import { UPGRADES } from '../game/core/upgrades';
import type { UpgradeLevels } from '../game/core/types';

export const PROFILE_SCHEMA_VERSION = 2 as const;
export const PROFILE_STORAGE_KEY = 'amphiber_profile_v2';
export const PROFILE_LAST_GOOD_BACKUP_KEY = 'amphiber_profile_v2_last_good';
export const PROFILE_CORRUPT_BACKUP_KEY = 'amphiber_profile_v2_corrupt_backup';
export const DEFAULT_SAVE_DEBOUNCE_MS = 400;

export const LEGACY_STORAGE_KEYS = Object.freeze({
  bestDepth: 'abyssal_echo_best_depth_v1',
  bestScore: 'abyssal_echo_best_score_v1',
  planktonBank: 'abyssal_echo_plankton_bank_v1',
  upgrades: 'abyssal_echo_upgrades_v1',
  muted: 'abyssal_echo_muted'
});

export interface AmphiberProfile {
  schemaVersion: 2;
  updatedAt: number;

  progress: {
    bestDepth: number;
    bestScore: number;
    planktonBank: number;
  };

  upgrades: {
    sonar: number;
    regen: number;
    armor: number;
  };

  settings: {
    muted: boolean;
  };
}

/**
 * Synchronous key-value storage contract matching Web Storage (`localStorage`).
 * Future cloud-storage adapters can synchronize snapshots separately without
 * turning local gameplay persistence into fake async calls.
 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type ProfileLoadStatus =
  | 'loaded'
  | 'migrated'
  | 'default'
  | 'recovered-from-backup'
  | 'recovered-from-corrupt'
  | 'future-schema-readonly';

export interface SaveUpdateOptions {
  /** When true, flushes synchronously right away instead of deferring. */
  immediate?: boolean;
}

export interface PlanktonUpdateOptions extends SaveUpdateOptions {
  /** Optional idempotency token to prevent duplicate reward transactions. */
  transactionId?: string;
}

export interface RunRecordResult {
  readonly isNewBestDepth: boolean;
  readonly isNewBestScore: boolean;
  readonly profile: AmphiberProfile;
}

export interface ResetProfileOptions {
  /** Explicit guard preventing accidental wipes of player progress. */
  confirm: true;
  /**
   * By default, resetting will not overwrite a storage payload written by a
   * newer unsupported schema version unless explicitly authorized.
   */
  overrideFutureSchema?: boolean;
}

export interface SaveManagerOptions {
  /** Synchronous storage backend; defaults to `window.localStorage` when available. */
  storage?: KeyValueStorage | null;
  /** Storage key for the authoritative v2 profile. */
  profileKey?: string;
  /** Storage key for the last-known-good valid v2 profile backup. */
  lastGoodBackupKey?: string;
  /** Storage key used to preserve corrupted v2 raw strings before recovery. */
  corruptBackupKey?: string;
  /** Debounce window in milliseconds for coalesced deferred writes. */
  debounceMs?: number;
  /** Clock source used for `updatedAt` timestamps (injectable for deterministic tests). */
  now?: () => number;
  /** Injectable timer scheduler for deterministic deferred-save testing. */
  scheduleTimer?: (callback: () => void, delayMs: number) => unknown;
  /** Injectable timer canceller paired with `scheduleTimer`. */
  cancelTimer?: (handle: unknown) => void;
  /**
   * Optional error callback invoked when storage read/write operations fail
   * (e.g. QuotaExceededError or restricted private browsing).
   */
  onStorageError?: (error: unknown, operation: 'read' | 'write' | 'backup') => void;
}

export interface SaveWindowLike {
  addEventListener(type: 'pagehide', listener: () => void): void;
  removeEventListener(type: 'pagehide', listener: () => void): void;
}

export interface SaveDocumentLike {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

interface LegacyReadResult {
  readonly hasAnyData: boolean;
  readonly profile: AmphiberProfile;
}

type ParsedProfileResult =
  | { readonly kind: 'valid-v2'; readonly profile: AmphiberProfile }
  | { readonly kind: 'future-schema'; readonly version: number; readonly profile: AmphiberProfile }
  | { readonly kind: 'invalid' };

const MAX_TRACKED_TRANSACTIONS = 256;

function resolveDefaultStorage(): KeyValueStorage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Storage access can throw SecurityError in sandboxed or private contexts.
  }
  return null;
}

function defaultScheduleTimer(callback: () => void, delayMs: number): unknown {
  return setTimeout(callback, delayMs);
}

function defaultCancelTimer(handle: unknown): void {
  clearTimeout(handle as ReturnType<typeof setTimeout>);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Sanitizes non-negative integer progress values consistent with the existing
 * gameplay model (depth, score, and plankton bank are persisted as rounded
 * non-negative integers).
 */
function sanitizeProgressInt(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return fallback;
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return fallback;
    return Math.round(parsed);
  }
  return fallback;
}

function sanitizeUpgradeLevel(raw: unknown, maxLevel: number): number {
  if (typeof raw === 'boolean' || raw === null || raw === undefined) return 0;
  let parsed: number;
  if (typeof raw === 'number') {
    parsed = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    parsed = Number(trimmed);
  } else {
    return 0;
  }
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(maxLevel, Math.floor(parsed));
}

function sanitizeUpgradesObject(raw: unknown): UpgradeLevels {
  const src = isPlainRecord(raw) ? raw : {};
  return {
    sonar: sanitizeUpgradeLevel(src.sonar, UPGRADES.sonar.maxLevel),
    regen: sanitizeUpgradeLevel(src.regen, UPGRADES.regen.maxLevel),
    armor: sanitizeUpgradeLevel(src.armor, UPGRADES.armor.maxLevel)
  };
}

function sanitizeBoolean(raw: unknown, fallback = false): boolean {
  if (typeof raw === 'boolean') return raw;
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return fallback;
}

function sanitizeTimestamp(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  if (typeof fallback === 'number' && Number.isFinite(fallback) && fallback >= 0) {
    return Math.floor(fallback);
  }
  return 0;
}

function isValidProgressInt(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function isValidUpgradeLevel(value: unknown, maxLevel: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= maxLevel
  );
}

/**
 * Validates that a profile strictly conforms to the supported v2 AmphiberProfile
 * schema (finite non-negative integer progress, in-range upgrade levels, valid
 * timestamp, and boolean audio setting).
 */
export function isValidProfile(value: unknown): value is AmphiberProfile {
  if (!isPlainRecord(value)) return false;
  if (value.schemaVersion !== PROFILE_SCHEMA_VERSION) return false;
  if (
    typeof value.updatedAt !== 'number' ||
    !Number.isFinite(value.updatedAt) ||
    !Number.isInteger(value.updatedAt) ||
    value.updatedAt < 0
  ) {
    return false;
  }
  if (
    !isPlainRecord(value.progress) ||
    !isPlainRecord(value.upgrades) ||
    !isPlainRecord(value.settings)
  ) {
    return false;
  }
  return (
    isValidProgressInt(value.progress.bestDepth) &&
    isValidProgressInt(value.progress.bestScore) &&
    isValidProgressInt(value.progress.planktonBank) &&
    isValidUpgradeLevel(value.upgrades.sonar, UPGRADES.sonar.maxLevel) &&
    isValidUpgradeLevel(value.upgrades.regen, UPGRADES.regen.maxLevel) &&
    isValidUpgradeLevel(value.upgrades.armor, UPGRADES.armor.maxLevel) &&
    typeof value.settings.muted === 'boolean'
  );
}

function cloneProfile(profile: AmphiberProfile): AmphiberProfile {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    updatedAt: profile.updatedAt,
    progress: {
      bestDepth: profile.progress.bestDepth,
      bestScore: profile.progress.bestScore,
      planktonBank: profile.progress.planktonBank
    },
    upgrades: {
      sonar: profile.upgrades.sonar,
      regen: profile.upgrades.regen,
      armor: profile.upgrades.armor
    },
    settings: {
      muted: profile.settings.muted
    }
  };
}

function profilesDataEqual(a: AmphiberProfile, b: AmphiberProfile): boolean {
  return (
    a.schemaVersion === b.schemaVersion &&
    a.progress.bestDepth === b.progress.bestDepth &&
    a.progress.bestScore === b.progress.bestScore &&
    a.progress.planktonBank === b.progress.planktonBank &&
    a.upgrades.sonar === b.upgrades.sonar &&
    a.upgrades.regen === b.upgrades.regen &&
    a.upgrades.armor === b.upgrades.armor &&
    a.settings.muted === b.settings.muted
  );
}

/**
 * Creates a fresh default v2 AmphiberProfile.
 */
export function createDefaultProfile(updatedAt = Date.now()): AmphiberProfile {
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    updatedAt: sanitizeTimestamp(updatedAt, 0),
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
  };
}

/**
 * Sanitizes a parsed JSON object whose fields match the v2 profile structure,
 * applying safe defaults only to individual missing or malformed fields.
 */
function sanitizeProfileFields(raw: Record<string, unknown>, fallbackNow: number): AmphiberProfile {
  const progress = isPlainRecord(raw.progress) ? raw.progress : {};
  const upgrades = isPlainRecord(raw.upgrades) ? raw.upgrades : {};
  const settings = isPlainRecord(raw.settings) ? raw.settings : {};

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    updatedAt: sanitizeTimestamp(raw.updatedAt, fallbackNow),
    progress: {
      bestDepth: sanitizeProgressInt(progress.bestDepth, 0),
      bestScore: sanitizeProgressInt(progress.bestScore, 0),
      planktonBank: sanitizeProgressInt(progress.planktonBank, 0)
    },
    upgrades: sanitizeUpgradesObject(upgrades),
    settings: {
      muted: sanitizeBoolean(settings.muted, false)
    }
  };
}

/**
 * Centralized, versioned persistence manager for AMPHIBER-GO player profiles.
 *
 * Responsibilities:
 * - Loads and validates the authoritative `amphiber_profile_v2` profile.
 * - Migrates all five legacy v1 keys idempotently without deleting legacy data.
 * - Preserves corrupted payloads for recovery and refuses to downgrade newer schemas.
 * - Coalesces frequent resource updates (such as plankton collection) outside
 *   the animation loop and flushes deterministically on key milestones and page exit.
 */
export class SaveManager {
  private readonly storage: KeyValueStorage | null;
  private readonly profileKey: string;
  private readonly lastGoodBackupKey: string;
  private readonly corruptBackupKey: string;
  private readonly debounceMs: number;
  private readonly now: () => number;
  private readonly scheduleTimerFn: (callback: () => void, delayMs: number) => unknown;
  private readonly cancelTimerFn: (handle: unknown) => void;
  private readonly onStorageError?: (error: unknown, operation: 'read' | 'write' | 'backup') => void;

  private profile: AmphiberProfile;
  private loadStatus: ProfileLoadStatus = 'default';
  private writeLockedByFutureSchema = false;
  private backupLockedByFutureSchema = false;
  private detectedSchemaVersion: number = PROFILE_SCHEMA_VERSION;
  private dirty = false;
  private pendingTimer: unknown = null;
  private lastPersistedProfile: AmphiberProfile | null = null;
  private lastGoodBackupSerialized: string | null = null;
  private lastError: unknown = null;
  private readonly appliedTransactions = new Set<string>();
  private readonly appliedTransactionOrder: string[] = [];

  constructor(options: SaveManagerOptions = {}) {
    this.storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
    this.profileKey = options.profileKey ?? PROFILE_STORAGE_KEY;
    this.lastGoodBackupKey = options.lastGoodBackupKey ?? PROFILE_LAST_GOOD_BACKUP_KEY;
    this.corruptBackupKey = options.corruptBackupKey ?? PROFILE_CORRUPT_BACKUP_KEY;
    this.debounceMs =
      typeof options.debounceMs === 'number' && Number.isFinite(options.debounceMs) && options.debounceMs >= 0
        ? options.debounceMs
        : DEFAULT_SAVE_DEBOUNCE_MS;
    this.now = options.now ?? (() => Date.now());
    this.scheduleTimerFn = options.scheduleTimer ?? defaultScheduleTimer;
    this.cancelTimerFn = options.cancelTimer ?? defaultCancelTimer;
    this.onStorageError = options.onStorageError;

    this.profile = createDefaultProfile(this.now());
    this.loadProfile();
  }

  /**
   * Loads the player profile from storage, performing last-known-good recovery,
   * legacy migration, or corruption recovery when needed. Returns a defensive copy.
   */
  loadProfile(): AmphiberProfile {
    this.cancelScheduledTimer();
    this.dirty = false;
    this.writeLockedByFutureSchema = false;
    this.backupLockedByFutureSchema = false;
    this.detectedSchemaVersion = PROFILE_SCHEMA_VERSION;
    this.lastPersistedProfile = null;
    this.lastGoodBackupSerialized = null;

    const rawProfile = this.safeGetItem(this.profileKey);

    if (rawProfile !== null) {
      const primaryResult = this.parseStoredProfile(rawProfile, this.now());

      // Newer unsupported schema: keep storage untouched and operate read-only in memory.
      if (primaryResult.kind === 'future-schema') {
        this.writeLockedByFutureSchema = true;
        this.detectedSchemaVersion = primaryResult.version;
        this.loadStatus = 'future-schema-readonly';
        this.profile = primaryResult.profile;
        this.lastPersistedProfile = cloneProfile(this.profile);
        return this.getProfile();
      }

      // 1) Valid supported v2 primary profile.
      if (primaryResult.kind === 'valid-v2') {
        this.loadStatus = 'loaded';
        this.detectedSchemaVersion = PROFILE_SCHEMA_VERSION;
        this.profile = primaryResult.profile;
        this.lastPersistedProfile = cloneProfile(this.profile);
        this.ensureLastGoodBackupOnLoad();
        return this.getProfile();
      }

      // 2) Corrupted primary profile: preserve its raw contents before attempting recovery.
      this.preserveCorruptedPayload(rawProfile);

      // 3 & 4) Attempt recovery from last-known-good backup before falling back to legacy.
      if (this.tryRecoverFromLastGoodBackup()) {
        return this.getProfile();
      }

      // 5 & 6) Backup unavailable or invalid -> fall back to legacy migration, or safe defaults.
      const legacy = this.readLegacyData();
      this.profile = legacy.hasAnyData ? legacy.profile : createDefaultProfile(this.now());
      this.loadStatus = 'recovered-from-corrupt';
      this.dirty = true;
      this.flush();
      return this.getProfile();
    }

    // Primary profile missing -> check last-known-good backup before legacy migration
    // (also prevents downgrading a newer unsupported schema stored in backup).
    if (this.tryRecoverFromLastGoodBackup()) {
      return this.getProfile();
    }

    // No v2 profile or valid backup exists yet -> check legacy keys for one-time idempotent migration.
    const legacy = this.readLegacyData();
    if (legacy.hasAnyData) {
      this.profile = legacy.profile;
      this.loadStatus = 'migrated';
      this.dirty = true;
      this.flush();
      return this.getProfile();
    }

    // Fresh player with neither v2, backup, nor legacy storage.
    this.profile = createDefaultProfile(this.now());
    this.loadStatus = 'default';
    return this.getProfile();
  }

  /** Returns a defensive snapshot of the current in-memory profile. */
  getProfile(): AmphiberProfile {
    return cloneProfile(this.profile);
  }

  /** Returns the outcome of the most recent load/migration pass. */
  getLoadStatus(): ProfileLoadStatus {
    return this.loadStatus;
  }

  /** True when persistence is locked to prevent downgrading a newer schema version. */
  isWriteLocked(): boolean {
    return this.writeLockedByFutureSchema;
  }

  /** Returns the schema version observed in storage (useful when future schemas are detected). */
  getDetectedSchemaVersion(): number {
    return this.detectedSchemaVersion;
  }

  /** True when in-memory state has unsaved modifications. */
  hasPendingChanges(): boolean {
    return this.dirty;
  }

  /** Returns the last caught storage error, or null if the last operation succeeded. */
  getLastError(): unknown {
    return this.lastError;
  }

  getBestDepth(): number {
    return this.profile.progress.bestDepth;
  }

  getBestScore(): number {
    return this.profile.progress.bestScore;
  }

  getPlanktonBank(): number {
    return this.profile.progress.planktonBank;
  }

  getUpgrades(): UpgradeLevels {
    return { ...this.profile.upgrades };
  }

  getMuted(): boolean {
    return this.profile.settings.muted;
  }

  /**
   * Updates best depth if the new value exceeds the stored record.
   * Returns true if best depth improved.
   */
  updateBestDepth(depth: number, options: SaveUpdateOptions = {}): boolean {
    const nextDepth = sanitizeProgressInt(depth, -1);
    if (nextDepth < 0 || nextDepth <= this.profile.progress.bestDepth) {
      return false;
    }
    this.profile.progress.bestDepth = nextDepth;
    this.markDirtyAndPersist(options.immediate === true);
    return true;
  }

  /**
   * Updates best score if the new value exceeds the stored record.
   * Returns true if best score improved.
   */
  updateBestScore(score: number, options: SaveUpdateOptions = {}): boolean {
    const nextScore = sanitizeProgressInt(score, -1);
    if (nextScore < 0 || nextScore <= this.profile.progress.bestScore) {
      return false;
    }
    this.profile.progress.bestScore = nextScore;
    this.markDirtyAndPersist(options.immediate === true);
    return true;
  }

  /**
   * Records run completion records (best depth and best score) and flushes
   * any pending resource updates immediately by default.
   */
  recordRunResult(depth: number, score: number, options: SaveUpdateOptions = {}): RunRecordResult {
    const isNewBestDepth = this.updateBestDepth(depth, { immediate: false });
    const isNewBestScore = this.updateBestScore(score, { immediate: false });
    const immediate = options.immediate !== false;
    if (immediate) {
      this.flush();
    } else if (this.dirty) {
      this.scheduleSave();
    }
    return {
      isNewBestDepth,
      isNewBestScore,
      profile: this.getProfile()
    };
  }

  /**
   * Adds positive plankton points to the in-memory bank and schedules a
   * coalesced deferred save (never writes synchronously unless `immediate: true`).
   * Supports an optional `transactionId` to guarantee idempotency.
   */
  addPlankton(delta: number, options: PlanktonUpdateOptions = {}): number {
    if (options.transactionId !== undefined) {
      if (this.appliedTransactions.has(options.transactionId)) {
        return this.profile.progress.planktonBank;
      }
    }

    const sanitizedDelta = sanitizeProgressInt(delta, 0);
    if (sanitizedDelta <= 0) {
      return this.profile.progress.planktonBank;
    }

    if (options.transactionId !== undefined) {
      this.rememberTransaction(options.transactionId);
    }

    this.profile.progress.planktonBank += sanitizedDelta;
    this.markDirtyAndPersist(options.immediate === true);
    return this.profile.progress.planktonBank;
  }

  /**
   * Sets the plankton bank directly (for example after an upgrade deduction).
   */
  setPlanktonBank(amount: number, options: SaveUpdateOptions = {}): number {
    const nextBank = sanitizeProgressInt(amount, -1);
    if (nextBank < 0) {
      return this.profile.progress.planktonBank;
    }
    if (nextBank === this.profile.progress.planktonBank) {
      if (options.immediate === true && this.dirty) {
        this.flush();
      }
      return this.profile.progress.planktonBank;
    }
    this.profile.progress.planktonBank = nextBank;
    this.markDirtyAndPersist(options.immediate === true);
    return this.profile.progress.planktonBank;
  }

  /**
   * Updates Research Station upgrade levels, validating and clamping each field.
   */
  updateUpgrades(upgrades: Partial<UpgradeLevels>, options: SaveUpdateOptions = {}): UpgradeLevels {
    const merged: UpgradeLevels = {
      sonar:
        upgrades.sonar !== undefined
          ? sanitizeUpgradeLevel(upgrades.sonar, UPGRADES.sonar.maxLevel)
          : this.profile.upgrades.sonar,
      regen:
        upgrades.regen !== undefined
          ? sanitizeUpgradeLevel(upgrades.regen, UPGRADES.regen.maxLevel)
          : this.profile.upgrades.regen,
      armor:
        upgrades.armor !== undefined
          ? sanitizeUpgradeLevel(upgrades.armor, UPGRADES.armor.maxLevel)
          : this.profile.upgrades.armor
    };

    const changed =
      merged.sonar !== this.profile.upgrades.sonar ||
      merged.regen !== this.profile.upgrades.regen ||
      merged.armor !== this.profile.upgrades.armor;

    if (changed) {
      this.profile.upgrades = merged;
      this.markDirtyAndPersist(options.immediate === true);
    } else if (options.immediate === true && this.dirty) {
      this.flush();
    }

    return { ...this.profile.upgrades };
  }

  /**
   * Atomically updates plankton bank and upgrade levels after a Research Station
   * purchase and flushes immediately by default.
   */
  applyUpgradePurchase(
    nextBank: number,
    nextUpgrades: UpgradeLevels,
    options: SaveUpdateOptions = {}
  ): AmphiberProfile {
    const sanitizedBank = sanitizeProgressInt(nextBank, this.profile.progress.planktonBank);
    const sanitizedUpgrades = sanitizeUpgradesObject(nextUpgrades);
    const changed =
      sanitizedBank !== this.profile.progress.planktonBank ||
      sanitizedUpgrades.sonar !== this.profile.upgrades.sonar ||
      sanitizedUpgrades.regen !== this.profile.upgrades.regen ||
      sanitizedUpgrades.armor !== this.profile.upgrades.armor;

    if (changed) {
      this.profile.progress.planktonBank = sanitizedBank;
      this.profile.upgrades = sanitizedUpgrades;
      this.dirty = true;
    }

    if (options.immediate !== false) {
      this.flush();
    } else if (this.dirty) {
      this.scheduleSave();
    }

    return this.getProfile();
  }

  /**
   * Updates the audio mute preference. Flushes immediately by default because
   * user settings toggles are infrequent and expected to survive immediate reload.
   */
  setMuted(muted: boolean, options: SaveUpdateOptions = {}): boolean {
    const nextMuted = !!muted;
    const immediate = options.immediate !== false;

    if (nextMuted === this.profile.settings.muted) {
      if (immediate && this.dirty) {
        this.flush();
      }
      return this.profile.settings.muted;
    }

    this.profile.settings.muted = nextMuted;
    this.markDirtyAndPersist(immediate);
    return this.profile.settings.muted;
  }

  /**
   * Schedules a coalesced deferred save outside the gameplay animation loop.
   * Multiple calls within the debounce window collapse into a single write.
   */
  scheduleSave(): void {
    if (!this.dirty || this.writeLockedByFutureSchema || !this.storage) {
      return;
    }
    if (this.pendingTimer !== null) {
      return;
    }
    this.pendingTimer = this.scheduleTimerFn(() => {
      this.pendingTimer = null;
      this.flush();
    }, this.debounceMs);
  }

  /**
   * Synchronously flushes any pending profile changes to storage.
   * Avoids unnecessary JSON serialization or writes when data is unchanged.
   * After a valid primary write succeeds, updates the last-known-good backup
   * using the exact same serialized profile.
   * Returns true if the primary write succeeded, false if skipped, locked, or failed.
   */
  flush(): boolean {
    this.cancelScheduledTimer();

    if (!this.dirty || this.writeLockedByFutureSchema || !this.storage) {
      return false;
    }

    // Avoid unnecessary serialization/storage write when effective profile values match disk.
    if (this.lastPersistedProfile && profilesDataEqual(this.profile, this.lastPersistedProfile)) {
      this.dirty = false;
      return false;
    }

    const nextTimestamp = this.now();
    this.profile.updatedAt = sanitizeTimestamp(nextTimestamp, this.profile.updatedAt);

    // Validate the current profile before persisting and backing it up.
    if (!isValidProfile(this.profile)) {
      const validationError = new Error('SaveManager refused to persist an invalid v2 profile.');
      this.lastError = validationError;
      this.onStorageError?.(validationError, 'write');
      return false;
    }

    let serialized: string;
    try {
      serialized = JSON.stringify(this.profile);
    } catch (error) {
      this.lastError = error;
      this.onStorageError?.(error, 'write');
      return false;
    }

    try {
      this.storage.setItem(this.profileKey, serialized);
    } catch (error) {
      // Handle QuotaExceededError or restricted storage without crashing gameplay
      // and without updating the previous valid last-known-good backup.
      this.lastError = error;
      this.onStorageError?.(error, 'write');
      return false;
    }

    this.lastPersistedProfile = cloneProfile(this.profile);
    this.dirty = false;
    this.lastError = null;

    // Update last-known-good backup with the exact same serialized payload after primary succeeds.
    this.updateLastGoodBackup(serialized);
    return true;
  }

  /**
   * Deliberately resets the v2 profile back to default values.
   * Requires explicit `{ confirm: true }` confirmation.
   * Never deletes legacy v1 storage keys.
   */
  resetProfile(options: ResetProfileOptions): AmphiberProfile {
    if (!options || options.confirm !== true) {
      throw new Error('SaveManager.resetProfile requires explicit { confirm: true } confirmation.');
    }

    this.cancelScheduledTimer();

    if (this.writeLockedByFutureSchema && options.overrideFutureSchema !== true) {
      return this.getProfile();
    }

    this.writeLockedByFutureSchema = false;
    if (options.overrideFutureSchema === true) {
      this.backupLockedByFutureSchema = false;
    }
    this.detectedSchemaVersion = PROFILE_SCHEMA_VERSION;
    this.profile = createDefaultProfile(this.now());
    this.appliedTransactions.clear();
    this.appliedTransactionOrder.length = 0;
    this.lastPersistedProfile = null;
    this.lastGoodBackupSerialized = null;
    this.dirty = true;
    this.flush();
    return this.getProfile();
  }

  /** Flushes any pending changes and releases any scheduled timer. */
  dispose(): void {
    this.flush();
    this.cancelScheduledTimer();
  }

  private markDirtyAndPersist(immediate: boolean): void {
    this.dirty = true;
    if (immediate) {
      this.flush();
    } else {
      this.scheduleSave();
    }
  }

  private cancelScheduledTimer(): void {
    if (this.pendingTimer !== null) {
      const handle = this.pendingTimer;
      this.pendingTimer = null;
      this.cancelTimerFn(handle);
    }
  }

  private rememberTransaction(transactionId: string): void {
    this.appliedTransactions.add(transactionId);
    this.appliedTransactionOrder.push(transactionId);
    if (this.appliedTransactionOrder.length > MAX_TRACKED_TRANSACTIONS) {
      const oldest = this.appliedTransactionOrder.shift();
      if (oldest !== undefined) {
        this.appliedTransactions.delete(oldest);
      }
    }
  }

  private safeGetItem(key: string): string | null {
    if (!this.storage) return null;
    try {
      return this.storage.getItem(key);
    } catch (error) {
      this.lastError = error;
      this.onStorageError?.(error, 'read');
      return null;
    }
  }

  private preserveCorruptedPayload(rawCorrupted: string): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.corruptBackupKey, rawCorrupted);
    } catch (error) {
      this.lastError = error;
      this.onStorageError?.(error, 'backup');
    }
  }

  /**
   * Parses and validates a raw JSON string using unified schema-version and
   * profile-structure rules shared by both the primary profile and last-good backup.
   */
  private parseStoredProfile(raw: string, fallbackNow: number): ParsedProfileResult {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { kind: 'invalid' };
    }

    if (!isPlainRecord(parsed)) {
      return { kind: 'invalid' };
    }

    const version = parsed.schemaVersion;

    if (typeof version === 'number' && Number.isFinite(version) && version > PROFILE_SCHEMA_VERSION) {
      return {
        kind: 'future-schema',
        version,
        profile: sanitizeProfileFields(parsed, fallbackNow)
      };
    }

    if (
      version === PROFILE_SCHEMA_VERSION &&
      isPlainRecord(parsed.progress) &&
      isPlainRecord(parsed.upgrades) &&
      isPlainRecord(parsed.settings)
    ) {
      const profile = sanitizeProfileFields(parsed, fallbackNow);
      if (isValidProfile(profile)) {
        return { kind: 'valid-v2', profile };
      }
    }

    return { kind: 'invalid' };
  }

  /**
   * Attempts recovery from `amphiber_profile_v2_last_good`, applying the same
   * validation and schema-version rules as the primary profile.
   * Returns true if recovery succeeded or a future schema lock was engaged.
   */
  private tryRecoverFromLastGoodBackup(): boolean {
    const rawBackup = this.safeGetItem(this.lastGoodBackupKey);
    if (rawBackup === null) {
      return false;
    }

    const backupResult = this.parseStoredProfile(rawBackup, this.now());

    if (backupResult.kind === 'future-schema') {
      this.writeLockedByFutureSchema = true;
      this.detectedSchemaVersion = backupResult.version;
      this.loadStatus = 'future-schema-readonly';
      this.profile = backupResult.profile;
      this.lastPersistedProfile = cloneProfile(this.profile);
      return true;
    }

    if (backupResult.kind === 'valid-v2') {
      this.profile = backupResult.profile;
      this.detectedSchemaVersion = PROFILE_SCHEMA_VERSION;
      this.loadStatus = 'recovered-from-backup';
      this.persistRecoveredPrimary(rawBackup);
      return true;
    }

    return false;
  }

  /**
   * Writes a clean primary profile after restoring from a valid last-known-good
   * backup. Skips rewriting the backup when its stored JSON already matches.
   */
  private persistRecoveredPrimary(rawBackup: string): void {
    if (!this.storage || this.writeLockedByFutureSchema || !isValidProfile(this.profile)) {
      return;
    }

    let serialized: string;
    try {
      serialized = JSON.stringify(this.profile);
    } catch (error) {
      this.dirty = true;
      this.lastError = error;
      this.onStorageError?.(error, 'write');
      return;
    }

    try {
      this.storage.setItem(this.profileKey, serialized);
      this.lastPersistedProfile = cloneProfile(this.profile);
      this.dirty = false;
      this.lastError = null;
    } catch (error) {
      this.dirty = true;
      this.lastError = error;
      this.onStorageError?.(error, 'write');
      return;
    }

    if (serialized === rawBackup) {
      this.lastGoodBackupSerialized = rawBackup;
    } else {
      this.updateLastGoodBackup(serialized);
    }
  }

  /**
   * Ensures an existing valid v2 primary profile has a valid last-known-good
   * backup without ever rewriting the primary profile.
   *
   * - If the backup already holds a valid v2 profile, leaves it untouched (zero writes).
   * - If the backup holds a newer unsupported future schema, preserves it untouched.
   * - If the backup is missing or structurally invalid, initializes it from the
   *   validated primary profile, handling quota/storage errors without throwing.
   */
  private ensureLastGoodBackupOnLoad(): void {
    if (!this.storage || this.writeLockedByFutureSchema || !isValidProfile(this.profile)) {
      return;
    }

    let rawBackup: string | null;
    try {
      rawBackup = this.storage.getItem(this.lastGoodBackupKey);
    } catch (error) {
      this.lastError = error;
      this.onStorageError?.(error, 'read');
      return;
    }

    if (rawBackup !== null) {
      let parsedBackup: unknown = null;
      try {
        parsedBackup = JSON.parse(rawBackup);
      } catch {
        parsedBackup = null;
      }

      if (isPlainRecord(parsedBackup)) {
        const version = parsedBackup.schemaVersion;
        // Never overwrite an unsupported future-schema backup.
        if (typeof version === 'number' && Number.isFinite(version) && version > PROFILE_SCHEMA_VERSION) {
          this.backupLockedByFutureSchema = true;
          return;
        }
        // Already contains a valid supported v2 profile -> leave untouched during normal loading.
        if (isValidProfile(parsedBackup)) {
          this.lastGoodBackupSerialized = rawBackup;
          return;
        }
      }
    }

    let serialized: string;
    try {
      serialized = JSON.stringify(this.profile);
    } catch (error) {
      this.lastError = error;
      this.onStorageError?.(error, 'backup');
      return;
    }

    this.updateLastGoodBackup(serialized);
  }

  /**
   * Updates `amphiber_profile_v2_last_good` with an already-serialized valid v2
   * profile string. Preserves the previous valid backup if writing fails.
   */
  private updateLastGoodBackup(serialized: string): boolean {
    if (
      !this.storage ||
      this.writeLockedByFutureSchema ||
      this.backupLockedByFutureSchema ||
      !isValidProfile(this.profile)
    ) {
      return false;
    }
    if (this.lastGoodBackupSerialized === serialized) {
      return false;
    }
    try {
      this.storage.setItem(this.lastGoodBackupKey, serialized);
      this.lastGoodBackupSerialized = serialized;
      return true;
    } catch (error) {
      this.lastError = error;
      this.onStorageError?.(error, 'backup');
      return false;
    }
  }

  /**
   * Reads and validates all five legacy v1 localStorage keys without modifying
   * or deleting any of them.
   */
  private readLegacyData(): LegacyReadResult {
    const rawDepth = this.safeGetItem(LEGACY_STORAGE_KEYS.bestDepth);
    const rawScore = this.safeGetItem(LEGACY_STORAGE_KEYS.bestScore);
    const rawBank = this.safeGetItem(LEGACY_STORAGE_KEYS.planktonBank);
    const rawUpgrades = this.safeGetItem(LEGACY_STORAGE_KEYS.upgrades);
    const rawMuted = this.safeGetItem(LEGACY_STORAGE_KEYS.muted);

    const hasAnyData =
      rawDepth !== null ||
      rawScore !== null ||
      rawBank !== null ||
      rawUpgrades !== null ||
      rawMuted !== null;

    let parsedUpgrades: unknown = {};
    if (rawUpgrades !== null) {
      try {
        parsedUpgrades = JSON.parse(rawUpgrades);
      } catch {
        parsedUpgrades = {};
      }
    }

    const profile: AmphiberProfile = {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      updatedAt: sanitizeTimestamp(this.now(), 0),
      progress: {
        bestDepth: sanitizeProgressInt(rawDepth, 0),
        bestScore: sanitizeProgressInt(rawScore, 0),
        planktonBank: sanitizeProgressInt(rawBank, 0)
      },
      upgrades: sanitizeUpgradesObject(parsedUpgrades),
      settings: {
        muted: sanitizeBoolean(rawMuted, false)
      }
    };

    return { hasAnyData, profile };
  }
}

/**
 * Attaches browser lifecycle listeners (`pagehide` and `visibilitychange`)
 * to guarantee pending deferred saves are flushed before tab suspension or exit.
 * Returns a detach function for clean teardown.
 */
export function attachSaveLifecycleListeners(
  saveManager: SaveManager,
  win: SaveWindowLike = window,
  doc: SaveDocumentLike = document
): () => void {
  const onPageHide = (): void => {
    saveManager.flush();
  };

  const onVisibilityChange = (): void => {
    if (doc.hidden) {
      saveManager.flush();
    }
  };

  win.addEventListener('pagehide', onPageHide);
  doc.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    win.removeEventListener('pagehide', onPageHide);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
