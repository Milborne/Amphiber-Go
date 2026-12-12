export type RgbTuple = readonly [number, number, number];

export type BiomeId = 'reef' | 'kelp' | 'rift' | 'abyss' | 'crystal' | 'city' | 'lair';

export type BiomeParticleStyle = 'bubbles' | 'spores' | 'embers' | 'motes' | 'shards' | 'sparks' | 'void';

export interface BiomeDefinition {
  readonly id: BiomeId;
  readonly name: string;
  readonly minDepth: number;
  readonly bgTop: RgbTuple;
  readonly bgBottom: RgbTuple;
  readonly wallColor: RgbTuple;
  readonly accentColor: RgbTuple;
  readonly hazardColor: RgbTuple;
  readonly currentColor: RgbTuple;
  readonly droneFreq: number;
  readonly droneFilter: number;
  /** Base darkness of the biome (0 = bright, 1 = pitch black) before depth scaling. */
  readonly darkness: number;
  readonly particleStyle: BiomeParticleStyle;
  readonly musicBpm: number;
}

export interface GameConfig {
  readonly MAX_LIVES: number;
  readonly MAX_ENERGY: number;
  readonly MIN_PULSE_ENERGY: number;
  readonly TAP_PULSE_COST: number;
  readonly CHARGE_EXTRA_COST: number;
  readonly ENERGY_REGEN_PER_SEC: number;
  readonly PLANKTON_ENERGY: number;
  readonly PLANKTON_BASE_POINTS: number;
  readonly STEALTH_WINDOW_SEC: number;
  readonly MAX_STEALTH_MULT: number;
  readonly CHARGE_THRESHOLD_SEC: number;
  readonly CHARGE_FULL_SEC: number;
  readonly PLAYER_RADIUS: number;
  readonly INVULN_DURATION: number;
  readonly HITSTOP_DURATION: number;
  readonly DEFEAT_BEAT_DURATION: number;
  readonly PIXELS_PER_METER: number;
  readonly BASE_SCROLL_SPEED: number;
  readonly CAMERA_ZOOM: number;
  readonly MAX_SCROLL_SPEED: number;
  readonly BIOME_INTERVAL_METERS: number;
  readonly SLICE_HEIGHT: number;
}

export interface PlayerPhysicsConfig {
  readonly KEYBOARD_ACCEL_X: number;
  readonly KEYBOARD_ACCEL_Y: number;
  readonly POINTER_SPRING_X: number;
  readonly POINTER_SPRING_Y: number;
  readonly POINTER_MAX_ACCEL_X: number;
  readonly POINTER_MAX_ACCEL_Y: number;
  readonly TOUCH_Y_OFFSET: number;
  readonly TOUCH_MIN_Y: number;
  readonly CURRENT_FORCE_MULT: number;
  readonly WATER_DRAG_RATE: number;
  readonly PLAYER_MARGIN_X: number;
  readonly PLAYER_MIN_Y_RATIO: number;
  readonly PLAYER_MAX_Y_RATIO: number;
  readonly ANGLE_FORWARD_BIAS: number;
  readonly ANGLE_LERP_RATE: number;
  readonly SQUASH_LERP_RATE: number;
  readonly WALL_BOUNCE_PAD: number;
}

export type UpgradeId = 'sonar' | 'regen' | 'armor';

export interface UpgradeDefinition {
  readonly id: UpgradeId;
  readonly name: string;
  readonly maxLevel: number;
  readonly costs: readonly number[];
}

export interface UpgradeLevels {
  sonar: number;
  regen: number;
  armor: number;
}

export interface UpgradeModifiers {
  readonly sonarRadiusMult: number;
  readonly sonarRevealMult: number;
  readonly regenPerSec: number;
  readonly planktonEnergy: number;
  readonly maxLives: number;
  readonly invulnDuration: number;
}

export interface UpgradePurchaseResult {
  readonly purchased: boolean;
  readonly bank: number;
  readonly upgrades: UpgradeLevels;
  readonly cost: number | null;
}

export interface DifficultyParams {
  readonly scrollSpeed: number;
  readonly narrowFactor: number;
  readonly hazardDensity: number;
  readonly currentChance: number;
}

export interface PulseParams {
  readonly cost: number;
  readonly isCharged: boolean;
  readonly charge: number;
  readonly maxRadius: number;
  readonly speed: number;
  readonly revealDuration: number;
}

export interface PlanktonReward {
  readonly points: number;
  readonly nextEnergy: number;
  readonly nextStreak: number;
  readonly isStealth: boolean;
}

export interface TunnelSliceGeometry {
  readonly leftX: number;
  readonly rightX: number;
  readonly centerX: number;
  readonly gapWidth: number;
}

export interface TunnelSliceSampleInput {
  readonly y: number;
  readonly leftX: number;
  readonly rightX: number;
  readonly centerX: number;
}

export interface TunnelSample {
  readonly leftX: number;
  readonly rightX: number;
  readonly centerX: number;
}

export type HazardType = 'jellyfish' | 'sleeper' | 'coral';

/** Nine additional sound-reactive creature families (12 total with the classic three). */
export type CreatureType =
  | 'angler'
  | 'eel'
  | 'puffer'
  | 'squid'
  | 'shrimp'
  | 'ray'
  | 'stalker'
  | 'wraith'
  | 'sentinel';

export type EnemyFamily = HazardType | CreatureType;

export interface HazardReactionInput {
  readonly type: HazardType | string;
  readonly x: number;
  readonly y: number;
  readonly cooldown?: number;
}

export interface JellyfishReaction {
  readonly alert: number;
  readonly telegraph: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly agitation: number;
}

export interface SleeperReaction {
  readonly awake: boolean;
  readonly telegraph: number;
  readonly dashVx: number;
  readonly dashVy: number;
}

export interface CoralReaction {
  readonly triggered: boolean;
  readonly telegraph: number;
  readonly cooldown: number;
}

export type HazardReaction = JellyfishReaction | SleeperReaction | CoralReaction;

export interface DamageStateInput {
  readonly invulnTimer: number;
  readonly lives: number;
}

export interface DamageResult {
  readonly tookDamage: boolean;
  readonly lives: number;
  readonly gameOver: boolean;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  squashX: number;
  squashY: number;
  trailTimer: number;
  hitFlash: number;
}

export interface PlayerMovementInput {
  readonly kx: number;
  readonly ky: number;
  readonly pointerActive: boolean;
  readonly pointerIsTouch: boolean;
  readonly pointerX: number;
  readonly pointerY: number;
  readonly currentForceX: number;
  readonly viewW: number;
  readonly viewH: number;
  /** Optional acceleration multiplier (evolution / bonuses). Defaults to 1. */
  readonly accelMult?: number;
  /** Optional lateral/vertical current force on the canonical Y axis. */
  readonly currentForceY?: number;
}

export interface PlayerMovementStepResult {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly angle: number;
  readonly squashX: number;
  readonly squashY: number;
}

export interface WallCollisionResult {
  readonly hit: boolean;
  readonly side: 'left' | 'right' | null;
  readonly clampedX: number;
  readonly knockX: number;
}
