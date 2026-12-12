import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AmphiberCore,
  BIOMES,
  CONFIG,
  PLAYER_PHYSICS,
  UPGRADES,
  applyDamage,
  checkTunnelWallCollision,
  clamp,
  clampDt,
  computeChargeRatio,
  computePlanktonReward,
  computePulseParams,
  createPlayerState,
  generateTunnelSlice,
  getBiome,
  getBiomeIndex,
  getDifficulty,
  getUpgradeCost,
  getUpgradeModifiers,
  hasAffordableUpgrade,
  lerp,
  normalizeAngleDelta,
  normalizeUpgrades,
  purchaseUpgrade,
  reactHazardToPulse,
  regenerateEnergy,
  sampleTunnelAtY,
  stepPlayerMovement
} from './index';

test('math helpers clamp, lerp, clampDt, and normalize angles accurately', () => {
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(4, 0, 10), 4);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(clampDt(-0.2), 0);
  assert.equal(clampDt(Number.NaN), 0);
  assert.equal(clampDt(0.016), 0.016);
  assert.equal(clampDt(0.5), 0.05);
  assert.ok(Math.abs(normalizeAngleDelta(Math.PI * 1.5) - (-Math.PI * 0.5)) < 1e-12);
  assert.ok(Math.abs(normalizeAngleDelta(-Math.PI * 1.5) - Math.PI * 0.5) < 1e-12);
});

test('biomes transition every 500 meters across all 6 main biomes', () => {
  assert.equal(BIOMES.length, 7);
  assert.equal(getBiomeIndex(-100), 0);
  assert.equal(getBiome(0).name, 'Turquoise Reef');
  assert.equal(getBiome(499).name, 'Turquoise Reef');
  assert.equal(getBiome(500).name, 'Green Kelp Forest');
  assert.equal(getBiome(1000).name, 'Reddish Volcanic Rift');
  assert.equal(getBiome(1500).name, 'Violet Abyss');
  assert.equal(getBiome(2000).name, 'Crystal Cathedral');
  assert.equal(getBiome(2500).name, 'Sunken City');
  assert.equal(getBiome(3000).name, 'Turquoise Reef');
});

test('difficulty ramps up progressively with depth and preserves exact balancing curve', () => {
  const d0 = getDifficulty(0);
  const d600 = getDifficulty(600);
  const d1600 = getDifficulty(1600);
  const d5000 = getDifficulty(5000);

  assert.equal(d0.scrollSpeed, CONFIG.BASE_SCROLL_SPEED);
  assert.equal(d600.scrollSpeed, CONFIG.BASE_SCROLL_SPEED + 600 * 0.085);
  assert.equal(d5000.scrollSpeed, CONFIG.MAX_SCROLL_SPEED);
  assert.ok(d600.scrollSpeed > d0.scrollSpeed);
  assert.ok(d1600.scrollSpeed > d600.scrollSpeed);
  assert.ok(d1600.narrowFactor > d600.narrowFactor);
  assert.ok(d1600.hazardDensity > d0.hazardDensity);
  assert.ok(d1600.currentChance > d0.currentChance);
});

test('procedural tunnel generator guarantees navigable safe gap at all depths and screen widths', () => {
  const widths = [390, 768, 1440];
  const depths = [0, 120, 600, 1400, 3000];
  for (const w of widths) {
    let center = w * 0.5;
    for (const d of depths) {
      for (const r of [0, 0.25, 0.5, 0.75, 1]) {
        const slice = generateTunnelSlice(center, w, d, r);
        center = slice.centerX;
        assert.ok(slice.leftX >= 0, 'Left wall must stay inside viewport');
        assert.ok(slice.rightX <= w, 'Right wall must stay inside viewport');
        assert.ok(slice.rightX - slice.leftX >= 110, 'Gap must remain comfortably navigable');
      }
    }
  }
});

test('sampleTunnelAtY interpolates tunnel boundaries smoothly and falls back cleanly', () => {
  const fallback = sampleTunnelAtY([], 200, 1000);
  assert.deepEqual(fallback, { leftX: 200, rightX: 800, centerX: 500 });

  const slices = [
    { y: 0, leftX: 100, rightX: 500, centerX: 300 },
    { y: CONFIG.SLICE_HEIGHT, leftX: 140, rightX: 540, centerX: 340 }
  ];
  const atStart = sampleTunnelAtY(slices, 0, 600);
  assert.equal(atStart.leftX, 100);
  assert.equal(atStart.rightX, 500);

  const atMid = sampleTunnelAtY(slices, CONFIG.SLICE_HEIGHT * 0.5, 600);
  assert.equal(atMid.leftX, 120);
  assert.equal(atMid.rightX, 520);
  assert.equal(atMid.centerX, 320);

  const atEnd = sampleTunnelAtY(slices, CONFIG.SLICE_HEIGHT * 2, 600);
  assert.equal(atEnd.leftX, 140);
  assert.equal(atEnd.rightX, 540);
});

test('pulse energy cost, charge ratio, charged scaling, and blind threshold behave properly', () => {
  assert.equal(computeChargeRatio(0.1), 0);
  assert.equal(computeChargeRatio(CONFIG.CHARGE_THRESHOLD_SEC), 0);
  assert.equal(computeChargeRatio(CONFIG.CHARGE_FULL_SEC), 1);
  assert.equal(computeChargeRatio(2.0), 1);

  assert.equal(computePulseParams(10, 0, 800), null);

  const tap = computePulseParams(100, 0, 800);
  const charged = computePulseParams(100, 1, 800);
  assert.ok(tap && charged);
  assert.equal(tap.isCharged, false);
  assert.equal(tap.cost, CONFIG.TAP_PULSE_COST);
  assert.equal(tap.maxRadius, 800 * 0.38);
  assert.equal(tap.revealDuration, 2.75);

  assert.equal(charged.isCharged, true);
  assert.equal(charged.cost, CONFIG.TAP_PULSE_COST + CONFIG.CHARGE_EXTRA_COST);
  assert.ok(charged.cost > tap.cost, 'Charged pulse should cost more energy');
  assert.ok(charged.maxRadius > tap.maxRadius, 'Charged pulse should reach farther');
  assert.ok(charged.revealDuration > tap.revealDuration, 'Charged pulse should reveal longer');

  // Partial energy caps charged pulse cost cleanly without going negative
  const partial = computePulseParams(24, 1, 800);
  assert.ok(partial);
  assert.equal(partial.cost, 24);
  assert.ok(partial.charge > 0 && partial.charge < 1);

  const regened = regenerateEnergy(50, 2);
  assert.equal(regened, 50 + CONFIG.ENERGY_REGEN_PER_SEC * 2);
  assert.equal(regenerateEnergy(99, 5), CONFIG.MAX_ENERGY);
});

test('plankton grants energy and stealth bonus multiplier when collected without pulsing', () => {
  const normal = computePlanktonReward(50, 1.0, 3);
  assert.equal(normal.isStealth, false);
  assert.equal(normal.nextStreak, 1);
  assert.equal(normal.points, CONFIG.PLANKTON_BASE_POINTS);
  assert.equal(normal.nextEnergy, 50 + CONFIG.PLANKTON_ENERGY);

  const stealth1 = computePlanktonReward(50, 4.0, 1);
  assert.equal(stealth1.isStealth, true);
  assert.equal(stealth1.nextStreak, 2);
  assert.equal(stealth1.points, CONFIG.PLANKTON_BASE_POINTS * 2);

  const stealthMax = computePlanktonReward(95, 6.0, 5);
  assert.equal(stealthMax.nextStreak, CONFIG.MAX_STEALTH_MULT);
  assert.equal(stealthMax.nextEnergy, CONFIG.MAX_ENERGY);
});

test('sound-reactive hazards respond distinctly to sonar pulses', () => {
  const jelly = reactHazardToPulse({ type: 'jellyfish', x: 100, y: 200 }, 240, 260, false);
  assert.ok(jelly && 'targetX' in jelly);
  assert.equal(jelly.targetX, 240);
  assert.equal(jelly.targetY, 260);
  assert.equal(jelly.agitation, 1.0);
  assert.ok(jelly.telegraph > 0);

  const fish = reactHazardToPulse({ type: 'sleeper', x: 100, y: 200 }, 240, 200, true);
  assert.ok(fish && 'dashVx' in fish);
  assert.equal(fish.awake, true);
  assert.ok(fish.dashVx > 0, 'Woken fish should dart toward pulse side');
  assert.ok(fish.telegraph > 0);

  const coralReady = reactHazardToPulse({ type: 'coral', x: 50, y: 200, cooldown: 0 }, 150, 200, false);
  assert.ok(coralReady && 'triggered' in coralReady);
  assert.equal(coralReady.triggered, true);
  const coralCooling = reactHazardToPulse({ type: 'coral', x: 50, y: 200, cooldown: 2 }, 150, 200, false);
  assert.equal(coralCooling, null);
});

test('player movement physics preserve keyboard inertia, pointer spring, touch offset, currents, and clamping', () => {
  const base = createPlayerState(200, 300);
  assert.equal(base.angle, Math.PI * 0.5);
  assert.equal(base.squashX, 1);

  // Keyboard right acceleration with water drag
  const movedRight = stepPlayerMovement(
    base,
    {
      kx: 1,
      ky: 0,
      pointerActive: false,
      pointerIsTouch: false,
      pointerX: 0,
      pointerY: 0,
      currentForceX: 0,
      viewW: 800,
      viewH: 600
    },
    0.016
  );
  assert.ok(movedRight.vx > 0);
  assert.ok(movedRight.x > base.x);
  assert.equal(movedRight.y, base.y);

  // Touch pointer applies -34px vertical offset above finger
  const touchStep = stepPlayerMovement(
    createPlayerState(200, 300),
    {
      kx: 0,
      ky: 0,
      pointerActive: true,
      pointerIsTouch: true,
      pointerX: 200,
      pointerY: 300,
      currentForceX: 0,
      viewW: 800,
      viewH: 600
    },
    0.016
  );
  assert.ok(touchStep.vy < 0, 'Touch Y offset should pull creature slightly above finger position');

  // Underwater lateral current pushes horizontally
  const currentStep = stepPlayerMovement(
    createPlayerState(200, 300),
    {
      kx: 0,
      ky: 0,
      pointerActive: false,
      pointerIsTouch: false,
      pointerX: 0,
      pointerY: 0,
      currentForceX: 150,
      viewW: 800,
      viewH: 600
    },
    0.016
  );
  assert.ok(currentStep.vx > 0);

  // Clamps to viewport margins and vertical band
  const clamped = stepPlayerMovement(
    createPlayerState(5, 10),
    {
      kx: -1,
      ky: -1,
      pointerActive: false,
      pointerIsTouch: false,
      pointerX: 0,
      pointerY: 0,
      currentForceX: 0,
      viewW: 400,
      viewH: 800
    },
    0.016
  );
  assert.equal(clamped.x, PLAYER_PHYSICS.PLAYER_MARGIN_X);
  assert.equal(clamped.y, 800 * PLAYER_PHYSICS.PLAYER_MIN_Y_RATIO);
});

test('wall collision and damage invulnerability rules work deterministically', () => {
  const safe = checkTunnelWallCollision(250, 100, 400);
  assert.equal(safe.hit, false);
  assert.equal(safe.side, null);

  const hitLeft = checkTunnelWallCollision(105, 100, 400);
  assert.equal(hitLeft.hit, true);
  assert.equal(hitLeft.side, 'left');
  assert.equal(hitLeft.clampedX, 100 + CONFIG.PLAYER_RADIUS + PLAYER_PHYSICS.WALL_BOUNCE_PAD);
  assert.equal(hitLeft.knockX, 1);

  const hitRight = checkTunnelWallCollision(395, 100, 400);
  assert.equal(hitRight.hit, true);
  assert.equal(hitRight.side, 'right');
  assert.equal(hitRight.clampedX, 400 - CONFIG.PLAYER_RADIUS - PLAYER_PHYSICS.WALL_BOUNCE_PAD);
  assert.equal(hitRight.knockX, -1);

  const shielded = applyDamage({ invulnTimer: 1.0, lives: 3 });
  assert.equal(shielded.tookDamage, false);
  assert.equal(shielded.lives, 3);

  const hit1 = applyDamage({ invulnTimer: 0, lives: 3 });
  assert.equal(hit1.tookDamage, true);
  assert.equal(hit1.lives, 2);
  assert.equal(hit1.gameOver, false);

  const hit3 = applyDamage({ invulnTimer: 0, lives: 1 });
  assert.equal(hit3.tookDamage, true);
  assert.equal(hit3.lives, 0);
  assert.equal(hit3.gameOver, true);
});

test('research station upgrades sanitize persisted values, deduct bank points, and apply exact modifiers', () => {
  assert.deepEqual(normalizeUpgrades({ sonar: -3, regen: 99, armor: '2' }), {
    sonar: 0,
    regen: UPGRADES.regen.maxLevel,
    armor: 2
  });
  assert.equal(getUpgradeCost('sonar', 0), 45);
  assert.equal(getUpgradeCost('armor', 3), null);

  const start = { sonar: 0, regen: 0, armor: 0 };
  const failBuy = purchaseUpgrade(30, start, 'sonar');
  assert.equal(failBuy.purchased, false);
  assert.equal(hasAffordableUpgrade(30, start), false);

  assert.equal(hasAffordableUpgrade(120, start), true);
  const buySonar = purchaseUpgrade(120, start, 'sonar');
  assert.equal(buySonar.purchased, true);
  assert.equal(buySonar.bank, 75);
  assert.equal(buySonar.upgrades.sonar, 1);

  const mods = getUpgradeModifiers({ sonar: 2, regen: 2, armor: 2 });
  assert.equal(mods.sonarRadiusMult, 1.24);
  assert.equal(mods.sonarRevealMult, 1.28);
  assert.equal(mods.maxLives, 5);
  assert.equal(mods.invulnDuration, CONFIG.INVULN_DURATION + 0.5);
  assert.equal(AmphiberCore.getUpgradeModifiers({ sonar: 2, regen: 2, armor: 2 }).maxLives, 5);
});
