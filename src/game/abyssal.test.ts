import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AmphiberCore as core } from './core';

test('entry HTML has zero external CDN library dependencies and boots React + extracted core module', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const runtimeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/game/runtime/legacyRuntime.js'),
    'utf8'
  );
  assert.equal(
    /<script[^>]+src=["'](?:https?:)?\/\//i.test(html),
    false,
    'Should not load external CDN script tags'
  );
  assert.equal(/<link[^>]+href=["'](?:https?:)?\/\//i.test(html), false, 'Should not load external stylesheet/font links');
  assert.equal(
    html.includes('src="/src/main.tsx"'),
    true,
    'Entry HTML must load React entry point /src/main.tsx'
  );
  assert.equal(
    runtimeSrc.includes('../core/index'),
    true,
    'Extracted gameplay runtime must import extracted TypeScript core'
  );
  assert.equal(html.includes('ABYSSAL_CORE_START'), false, 'Inline core duplication must be removed');
});

test('biomes transition every 500 meters across all 6 main biomes', () => {
  assert.equal(core.getBiome(0).name, 'Turquoise Reef');
  assert.equal(core.getBiome(499).name, 'Turquoise Reef');
  assert.equal(core.getBiome(500).name, 'Green Kelp Forest');
  assert.equal(core.getBiome(1000).name, 'Reddish Volcanic Rift');
  assert.equal(core.getBiome(1500).name, 'Violet Abyss');
  assert.equal(core.getBiome(2000).name, 'Crystal Cathedral');
  assert.equal(core.getBiome(3000).name, 'Turquoise Reef');
});

test('difficulty ramps up progressively with depth', () => {
  const d0 = core.getDifficulty(0);
  const d600 = core.getDifficulty(600);
  const d1600 = core.getDifficulty(1600);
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
        const slice = core.generateTunnelSlice(center, w, d, r);
        center = slice.centerX;
        assert.ok(slice.leftX >= 0, 'Left wall must stay inside viewport');
        assert.ok(slice.rightX <= w, 'Right wall must stay inside viewport');
        assert.ok(slice.rightX - slice.leftX >= 110, 'Gap must remain comfortably navigable');
      }
    }
  }
});

test('pulse energy cost, charged scaling, and blind threshold behave properly', () => {
  // Insufficient energy -> blind navigation (returns null)
  assert.equal(core.computePulseParams(10, 0, 800), null);

  // Tap pulse vs charged pulse
  const tap = core.computePulseParams(100, 0, 800);
  const charged = core.computePulseParams(100, 1, 800);
  assert.ok(tap && charged);
  assert.equal(tap.isCharged, false);
  assert.equal(charged.isCharged, true);
  assert.ok(charged.cost > tap.cost, 'Charged pulse should cost more energy');
  assert.ok(charged.maxRadius > tap.maxRadius, 'Charged pulse should reach farther');
  assert.ok(charged.revealDuration > tap.revealDuration, 'Charged pulse should reveal longer');

  // Energy regenerates smoothly and caps at MAX_ENERGY
  const regened = core.regenerateEnergy(50, 2);
  assert.ok(regened > 50 && regened < 100);
  assert.equal(core.regenerateEnergy(99, 5), core.CONFIG.MAX_ENERGY);
});

test('plankton grants energy and stealth bonus multiplier when collected without pulsing', () => {
  // Recent pulse -> normal reward, streak resets to 1
  const normal = core.computePlanktonReward(50, 1.0, 3);
  assert.equal(normal.isStealth, false);
  assert.equal(normal.nextStreak, 1);
  assert.equal(normal.points, core.CONFIG.PLANKTON_BASE_POINTS);
  assert.equal(normal.nextEnergy, 50 + core.CONFIG.PLANKTON_ENERGY);

  // Silent collection -> stealth bonus increments multiplier
  const stealth1 = core.computePlanktonReward(50, 4.0, 1);
  assert.equal(stealth1.isStealth, true);
  assert.equal(stealth1.nextStreak, 2);
  assert.equal(stealth1.points, core.CONFIG.PLANKTON_BASE_POINTS * 2);

  const stealth2 = core.computePlanktonReward(50, 6.0, 2);
  assert.equal(stealth2.nextStreak, 3);
  assert.equal(stealth2.points, core.CONFIG.PLANKTON_BASE_POINTS * 3);
});

test('sound-reactive hazards respond distinctly to sonar pulses', () => {
  const jelly = core.reactHazardToPulse({ type: 'jellyfish', x: 100, y: 200 }, 240, 260, false);
  assert.ok(jelly && 'targetX' in jelly);
  assert.equal(jelly.targetX, 240);
  assert.equal(jelly.targetY, 260);
  assert.ok(jelly.telegraph > 0);

  const fish = core.reactHazardToPulse({ type: 'sleeper', x: 100, y: 200 }, 240, 200, true);
  assert.ok(fish && 'dashVx' in fish);
  assert.equal(fish.awake, true);
  assert.ok(fish.dashVx > 0, 'Woken fish should dart toward pulse side');
  assert.ok(fish.telegraph > 0);

  const coralReady = core.reactHazardToPulse({ type: 'coral', x: 50, y: 200, cooldown: 0 }, 150, 200, false);
  assert.ok(coralReady && 'triggered' in coralReady);
  assert.equal(coralReady.triggered, true);
  const coralCooling = core.reactHazardToPulse({ type: 'coral', x: 50, y: 200, cooldown: 2 }, 150, 200, false);
  assert.equal(coralCooling, null);
});

test('three hits end the run and invulnerability blocks overlapping hits', () => {
  const shielded = core.applyDamage({ invulnTimer: 1.0, lives: 3 });
  assert.equal(shielded.tookDamage, false);
  assert.equal(shielded.lives, 3);

  const hit1 = core.applyDamage({ invulnTimer: 0, lives: 3 });
  assert.equal(hit1.tookDamage, true);
  assert.equal(hit1.lives, 2);
  assert.equal(hit1.gameOver, false);

  const hit3 = core.applyDamage({ invulnTimer: 0, lives: 1 });
  assert.equal(hit3.tookDamage, true);
  assert.equal(hit3.lives, 0);
  assert.equal(hit3.gameOver, true);
});

test('clampDt guards against negative first-frame deltas and large tab-switch spikes', () => {
  assert.equal(core.clampDt(-0.2), 0);
  assert.equal(core.clampDt(Number.NaN), 0);
  assert.equal(core.clampDt(0.016), 0.016);
  assert.equal(core.clampDt(0.5), 0.05);
});

test('research station upgrades deduct plankton points, respect max levels, and block unaffordable buys', () => {
  const start = { sonar: 0, regen: 0, armor: 0 };

  // Unaffordable purchase is rejected without changing bank or levels
  const failBuy = core.purchaseUpgrade(30, start, 'sonar');
  assert.equal(failBuy.purchased, false);
  assert.equal(failBuy.bank, 30);
  assert.equal(failBuy.upgrades.sonar, 0);
  assert.equal(core.hasAffordableUpgrade(30, start), false);

  // Affordable purchase deducts cost and increments level
  assert.equal(core.hasAffordableUpgrade(120, start), true);
  const buySonar = core.purchaseUpgrade(120, start, 'sonar');
  assert.equal(buySonar.purchased, true);
  assert.equal(buySonar.cost, 45);
  assert.equal(buySonar.bank, 75);
  assert.equal(buySonar.upgrades.sonar, 1);

  // Buying Hull Armor with remaining 75 pts succeeds
  const buyArmor = core.purchaseUpgrade(buySonar.bank, buySonar.upgrades, 'armor');
  assert.equal(buyArmor.purchased, true);
  assert.equal(buyArmor.bank, 0);
  assert.equal(buyArmor.upgrades.armor, 1);

  // Maxed upgrade cannot be purchased further
  const maxed = core.purchaseUpgrade(9999, { sonar: 0, regen: 0, armor: 3 }, 'armor');
  assert.equal(maxed.purchased, false);
  assert.equal(maxed.cost, null);
  assert.equal(maxed.upgrades.armor, 3);
});

test('permanent upgrades boost sonar reach/reveal, energy regen/plankton energy, and hull armor', () => {
  const baseUpgrades = { sonar: 0, regen: 0, armor: 0 };
  const upgraded = { sonar: 2, regen: 2, armor: 2 };

  // Sonar Power boosts pulse radius and reveal duration
  const basePulse = core.computePulseParams(100, 0, 800, baseUpgrades);
  const strongPulse = core.computePulseParams(100, 0, 800, upgraded);
  assert.ok(basePulse && strongPulse);
  assert.ok(strongPulse.maxRadius > basePulse.maxRadius);
  assert.ok(strongPulse.revealDuration > basePulse.revealDuration);

  // Energy Regen boosts passive recovery and plankton energy restored
  const baseRegen = core.regenerateEnergy(40, 2, baseUpgrades);
  const fastRegen = core.regenerateEnergy(40, 2, upgraded);
  assert.ok(fastRegen > baseRegen);

  const basePlankton = core.computePlanktonReward(40, 1, 1, baseUpgrades);
  const richPlankton = core.computePlanktonReward(40, 1, 1, upgraded);
  assert.ok(richPlankton.nextEnergy > basePlankton.nextEnergy);

  // Hull Armor increases max lives and impact invulnerability shield
  const baseMods = core.getUpgradeModifiers(baseUpgrades);
  const armorMods = core.getUpgradeModifiers(upgraded);
  assert.equal(baseMods.maxLives, 3);
  assert.equal(armorMods.maxLives, 5);
  assert.ok(armorMods.invulnDuration > baseMods.invulnDuration);
});
