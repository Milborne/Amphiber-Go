import type { KeyValueStorage } from '../../platform/saveManager';

/**
 * Persistent meta-progression & settings store (schema v1).
 *
 * Lives beside the battle-tested `SaveManager` (plankton bank, upgrades, records, mute)
 * so that the original v2 profile contract stays untouched. Everything added by the
 * commercial roadmap (settings, account level, missions, achievements, pass, cosmetics,
 * bestiary, secrets, mode records, checkpoints, consent) is stored here.
 */
export const META_SCHEMA_VERSION = 1 as const;
export const META_STORAGE_KEY = 'amphiber_meta_v1';
export const META_BACKUP_KEY = 'amphiber_meta_v1_last_good';

export type Handedness = 'right' | 'left';
export type QualityPreset = 'auto' | 'high' | 'low';
export type LocaleSetting = 'es' | 'en';
export type GameModeId = 'endless' | 'expedition' | 'timeattack' | 'zen' | 'daily';
export type EvolutionId = 'larva' | 'nautilus' | 'phantom';
export type ConsentState = 'unknown' | 'granted' | 'denied';

export interface MetaSettings {
  locale: LocaleSetting;
  /** Relative drag multiplier: finger px → Amphi px. */
  sensitivity: number;
  /** Finger travel (px) ignored before steering engages. */
  deadzone: number;
  handedness: Handedness;
  vibration: boolean;
  musicVolume: number;
  sfxVolume: number;
  quality: QualityPreset;
  showControlZone: boolean;
  reducedFlashes: boolean;
  screenShake: boolean;
  /** Web / itch.io: request browser full screen when a dive starts (Android is always immersive). */
  fullscreen: boolean;
}

export interface MissionProgress {
  id: string;
  progress: number;
  claimed: boolean;
}

export interface MissionBoard {
  key: string;
  items: MissionProgress[];
}

export interface ModeRecord {
  bestScore: number;
  bestDepth: number;
  plays: number;
  wins: number;
}

export interface RunCheckpoint {
  mode: GameModeId;
  evolution: EvolutionId;
  seed: number;
  depth: number;
  score: number;
  lives: number;
  plankton: number;
  perks: Record<string, number>;
  savedAt: number;
}

export interface MetaStats {
  runs: number;
  totalDepth: number;
  totalPlankton: number;
  pulses: number;
  chargedPulses: number;
  hits: number;
  secretsEntered: number;
  bossesDefeated: number;
  leviathanDefeated: number;
  flowShifts: number;
  bonusesCollected: number;
  perksChosen: number;
  playSeconds: number;
  bestStealth: number;
  stealthPickups: number;
  abilitiesUsed: number;
  adsWatched: number;
}

export interface MetaProfile {
  schemaVersion: typeof META_SCHEMA_VERSION;
  updatedAt: number;
  settings: MetaSettings;
  account: { xp: number; pearls: number };
  selection: { mode: GameModeId; evolution: EvolutionId; skin: string; hat: string; trail: string };
  unlocks: { evolutions: EvolutionId[]; cosmetics: string[] };
  stats: MetaStats;
  bestiary: Record<string, { seen: number; revealed: number; defeated: number }>;
  secrets: Record<string, { found: number; firstAt: number }>;
  relics: string[];
  achievements: Record<string, number>;
  missions: { daily: MissionBoard; weekly: MissionBoard };
  pass: { season: number; xp: number; premium: boolean; claimedFree: number[]; claimedPremium: number[] };
  purchases: string[];
  modeRecords: Record<GameModeId, ModeRecord>;
  daily: { dayKey: string; bestScore: number; attempts: number; rewardClaimed: boolean };
  checkpoint: RunCheckpoint | null;
  consent: { ads: ConsentState; askedAt: number };
  tutorialDone: boolean;
  firstLaunchAt: number;
}

export const DEFAULT_SETTINGS: Readonly<MetaSettings> = Object.freeze({
  locale: 'es',
  sensitivity: 1.4,
  deadzone: 6,
  handedness: 'right',
  vibration: true,
  musicVolume: 0.7,
  sfxVolume: 0.85,
  quality: 'auto',
  showControlZone: true,
  reducedFlashes: false,
  screenShake: true,
  fullscreen: true
});

export const SETTING_LIMITS = Object.freeze({
  sensitivity: [0.5, 3] as const,
  deadzone: [0, 24] as const,
  volume: [0, 1] as const
});

const MODE_IDS: readonly GameModeId[] = ['endless', 'expedition', 'timeattack', 'zen', 'daily'];
const EVOLUTION_IDS: readonly EvolutionId[] = ['larva', 'nautilus', 'phantom'];

function emptyStats(): MetaStats {
  return {
    runs: 0,
    totalDepth: 0,
    totalPlankton: 0,
    pulses: 0,
    chargedPulses: 0,
    hits: 0,
    secretsEntered: 0,
    bossesDefeated: 0,
    leviathanDefeated: 0,
    flowShifts: 0,
    bonusesCollected: 0,
    perksChosen: 0,
    playSeconds: 0,
    bestStealth: 1,
    stealthPickups: 0,
    abilitiesUsed: 0,
    adsWatched: 0
  };
}

function emptyModeRecords(): Record<GameModeId, ModeRecord> {
  const out = {} as Record<GameModeId, ModeRecord>;
  for (const id of MODE_IDS) out[id] = { bestScore: 0, bestDepth: 0, plays: 0, wins: 0 };
  return out;
}

export function createDefaultMetaProfile(now = Date.now()): MetaProfile {
  return {
    schemaVersion: META_SCHEMA_VERSION,
    updatedAt: now,
    settings: { ...DEFAULT_SETTINGS },
    account: { xp: 0, pearls: 0 },
    selection: { mode: 'endless', evolution: 'larva', skin: 'skin_default', hat: 'hat_none', trail: 'trail_default' },
    unlocks: { evolutions: ['larva'], cosmetics: ['skin_default', 'hat_none', 'trail_default'] },
    stats: emptyStats(),
    bestiary: {},
    secrets: {},
    relics: [],
    achievements: {},
    missions: { daily: { key: '', items: [] }, weekly: { key: '', items: [] } },
    pass: { season: 1, xp: 0, premium: false, claimedFree: [], claimedPremium: [] },
    purchases: [],
    modeRecords: emptyModeRecords(),
    daily: { dayKey: '', bestScore: 0, attempts: 0, rewardClaimed: false },
    checkpoint: null,
    consent: { ads: 'unknown', askedAt: 0 },
    tutorialDone: false,
    firstLaunchAt: now
  };
}

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function int(v: unknown, fallback = 0, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return Math.floor(num(v, fallback, min, max));
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function strArray(v: unknown, maxLen = 512): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item === 'string' && item.length > 0 && item.length < 64 && !out.includes(item)) {
      out.push(item);
      if (out.length >= maxLen) break;
    }
  }
  return out;
}

function intArray(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const item of v) {
    const n = int(item, -1, -1, 1000);
    if (n >= 0 && !out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => a - b);
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function normalizeBoard(v: unknown): MissionBoard {
  const src = obj(v);
  const items: MissionProgress[] = [];
  if (Array.isArray(src.items)) {
    for (const raw of src.items) {
      const it = obj(raw);
      if (typeof it.id === 'string') {
        items.push({ id: it.id, progress: num(it.progress, 0, 0), claimed: bool(it.claimed, false) });
      }
    }
  }
  return { key: typeof src.key === 'string' ? src.key : '', items };
}

function normalizeCheckpoint(v: unknown): RunCheckpoint | null {
  if (!v || typeof v !== 'object') return null;
  const src = obj(v);
  const perksSrc = obj(src.perks);
  const perks: Record<string, number> = {};
  for (const k of Object.keys(perksSrc)) perks[k] = int(perksSrc[k], 0, 0, 20);
  const depth = num(src.depth, -1);
  if (depth < 0) return null;
  return {
    mode: pick(src.mode, MODE_IDS, 'endless'),
    evolution: pick(src.evolution, EVOLUTION_IDS, 'larva'),
    seed: int(src.seed, 0, 0, 0xffffffff),
    depth,
    score: int(src.score),
    lives: int(src.lives, 1, 1, 12),
    plankton: int(src.plankton),
    perks,
    savedAt: int(src.savedAt)
  };
}

/** Sanitizes any parsed JSON into a valid MetaProfile, keeping every valid field. */
export function normalizeMetaProfile(raw: unknown, now = Date.now()): MetaProfile {
  const base = createDefaultMetaProfile(now);
  const src = obj(raw);
  const s = obj(src.settings);
  base.settings = {
    locale: pick(s.locale, ['es', 'en'] as const, DEFAULT_SETTINGS.locale),
    sensitivity: num(s.sensitivity, DEFAULT_SETTINGS.sensitivity, ...SETTING_LIMITS.sensitivity),
    deadzone: num(s.deadzone, DEFAULT_SETTINGS.deadzone, ...SETTING_LIMITS.deadzone),
    handedness: pick(s.handedness, ['right', 'left'] as const, DEFAULT_SETTINGS.handedness),
    vibration: bool(s.vibration, DEFAULT_SETTINGS.vibration),
    musicVolume: num(s.musicVolume, DEFAULT_SETTINGS.musicVolume, 0, 1),
    sfxVolume: num(s.sfxVolume, DEFAULT_SETTINGS.sfxVolume, 0, 1),
    quality: pick(s.quality, ['auto', 'high', 'low'] as const, DEFAULT_SETTINGS.quality),
    showControlZone: bool(s.showControlZone, DEFAULT_SETTINGS.showControlZone),
    reducedFlashes: bool(s.reducedFlashes, DEFAULT_SETTINGS.reducedFlashes),
    screenShake: bool(s.screenShake, DEFAULT_SETTINGS.screenShake),
    fullscreen: bool(s.fullscreen, DEFAULT_SETTINGS.fullscreen)
  };
  const acc = obj(src.account);
  base.account = { xp: int(acc.xp), pearls: int(acc.pearls) };

  const unl = obj(src.unlocks);
  const evos = strArray(unl.evolutions).filter((e): e is EvolutionId =>
    (EVOLUTION_IDS as readonly string[]).includes(e)
  );
  base.unlocks = {
    evolutions: evos.includes('larva') ? evos : ['larva', ...evos],
    cosmetics: Array.from(new Set([...base.unlocks.cosmetics, ...strArray(unl.cosmetics)]))
  };

  const sel = obj(src.selection);
  const evo = pick(sel.evolution, EVOLUTION_IDS, 'larva');
  const cos = base.unlocks.cosmetics;
  base.selection = {
    mode: pick(sel.mode, MODE_IDS, 'endless'),
    evolution: base.unlocks.evolutions.includes(evo) ? evo : 'larva',
    skin: typeof sel.skin === 'string' && cos.includes(sel.skin) ? sel.skin : 'skin_default',
    hat: typeof sel.hat === 'string' && cos.includes(sel.hat) ? sel.hat : 'hat_none',
    trail: typeof sel.trail === 'string' && cos.includes(sel.trail) ? sel.trail : 'trail_default'
  };

  const st = obj(src.stats);
  const stats = emptyStats();
  for (const k of Object.keys(stats) as (keyof MetaStats)[]) {
    stats[k] = num(st[k], stats[k], 0);
  }
  base.stats = stats;

  const best = obj(src.bestiary);
  for (const k of Object.keys(best)) {
    const e = obj(best[k]);
    base.bestiary[k] = { seen: int(e.seen), revealed: int(e.revealed), defeated: int(e.defeated) };
  }
  const sec = obj(src.secrets);
  for (const k of Object.keys(sec)) {
    const e = obj(sec[k]);
    base.secrets[k] = { found: int(e.found), firstAt: int(e.firstAt) };
  }
  base.relics = strArray(src.relics);
  const ach = obj(src.achievements);
  for (const k of Object.keys(ach)) {
    const t = int(ach[k], -1, -1);
    if (t >= 0) base.achievements[k] = t;
  }
  const ms = obj(src.missions);
  base.missions = { daily: normalizeBoard(ms.daily), weekly: normalizeBoard(ms.weekly) };

  const ps = obj(src.pass);
  base.pass = {
    season: int(ps.season, 1, 1),
    xp: int(ps.xp),
    premium: bool(ps.premium, false),
    claimedFree: intArray(ps.claimedFree),
    claimedPremium: intArray(ps.claimedPremium)
  };
  base.purchases = strArray(src.purchases);

  const mr = obj(src.modeRecords);
  for (const id of MODE_IDS) {
    const r = obj(mr[id]);
    base.modeRecords[id] = {
      bestScore: int(r.bestScore),
      bestDepth: int(r.bestDepth),
      plays: int(r.plays),
      wins: int(r.wins)
    };
  }
  const dl = obj(src.daily);
  base.daily = {
    dayKey: typeof dl.dayKey === 'string' ? dl.dayKey : '',
    bestScore: int(dl.bestScore),
    attempts: int(dl.attempts),
    rewardClaimed: bool(dl.rewardClaimed, false)
  };
  base.checkpoint = normalizeCheckpoint(src.checkpoint);
  const cs = obj(src.consent);
  base.consent = {
    ads: pick(cs.ads, ['unknown', 'granted', 'denied'] as const, 'unknown'),
    askedAt: int(cs.askedAt)
  };
  base.tutorialDone = bool(src.tutorialDone, false);
  base.firstLaunchAt = int(src.firstLaunchAt, now);
  base.updatedAt = int(src.updatedAt, now);
  return base;
}

export interface MetaStoreOptions {
  readonly storage?: KeyValueStorage | null;
  readonly now?: () => number;
  readonly debounceMs?: number;
}

function resolveDefaultStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Storage blocked (privacy mode / sandboxed iframe)
  }
  return null;
}

export type MetaListener = (profile: Readonly<MetaProfile>) => void;

/**
 * Debounced, crash-safe persistent store for `MetaProfile`.
 * Writes primary + last-known-good backup; recovers from backup when primary is corrupt.
 */
export class MetaStore {
  private readonly storage: KeyValueStorage | null;
  private readonly now: () => number;
  private readonly debounceMs: number;
  private readonly listeners = new Set<MetaListener>();
  private profile: MetaProfile;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private disposed = false;

  constructor(options: MetaStoreOptions = {}) {
    this.storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
    this.now = options.now ?? (() => Date.now());
    this.debounceMs = options.debounceMs ?? 500;
    this.profile = this.load();
  }

  private readKey(key: string): unknown {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private load(): MetaProfile {
    const primary = this.readKey(META_STORAGE_KEY);
    if (primary && typeof primary === 'object') {
      return normalizeMetaProfile(primary, this.now());
    }
    const backup = this.readKey(META_BACKUP_KEY);
    if (backup && typeof backup === 'object') {
      return normalizeMetaProfile(backup, this.now());
    }
    return createDefaultMetaProfile(this.now());
  }

  get(): Readonly<MetaProfile> {
    return this.profile;
  }

  /** Applies a mutation to the live profile, notifies listeners, and schedules a save. */
  update(mutator: (draft: MetaProfile) => void, immediate = false): Readonly<MetaProfile> {
    if (this.disposed) return this.profile;
    const draft = structuredCloneSafe(this.profile);
    mutator(draft);
    this.profile = normalizeMetaProfile(draft, this.now());
    this.profile.updatedAt = this.now();
    this.dirty = true;
    for (const l of Array.from(this.listeners)) l(this.profile);
    if (immediate) this.flush();
    else this.schedule();
    return this.profile;
  }

  updateSettings(patch: Partial<MetaSettings>): Readonly<MetaProfile> {
    return this.update((d) => {
      Object.assign(d.settings, patch);
    });
  }

  subscribe(listener: MetaListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private schedule(): void {
    if (this.timer !== null || !this.storage) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.debounceMs);
  }

  hasPendingChanges(): boolean {
    return this.dirty;
  }

  flush(): boolean {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty || !this.storage) return false;
    try {
      const serialized = JSON.stringify(this.profile);
      this.storage.setItem(META_STORAGE_KEY, serialized);
      this.storage.setItem(META_BACKUP_KEY, serialized);
      this.dirty = false;
      return true;
    } catch {
      return false;
    }
  }

  /** Clears all meta progression (used by "reset progress" in settings). */
  reset(): Readonly<MetaProfile> {
    const settings = { ...this.profile.settings };
    this.profile = createDefaultMetaProfile(this.now());
    this.profile.settings = settings;
    this.dirty = true;
    this.flush();
    for (const l of Array.from(this.listeners)) l(this.profile);
    return this.profile;
  }

  dispose(): void {
    if (this.disposed) return;
    this.flush();
    this.disposed = true;
    this.listeners.clear();
  }
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
