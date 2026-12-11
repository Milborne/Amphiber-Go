import { CONFIG, UPGRADES, AmphiberCore, type UpgradeId } from '../core/index';
import type { GameEngine } from './gameEngine';
import type { GameEngineEvent, HudSnapshot } from './contracts';

/**
 * Reconciled DOM identifier inventory (Phase 0.3C):
 *
 * Total entries in `REQUIRED_LEGACY_DOM_IDS`: 64
 *   - 1 core canvas viewport ID (`game-canvas`), required by both `'react'` and `'legacy-dom'` modes.
 *   - 63 legacy UI/overlay DOM IDs (the source of the Phase 0.3A "63" vs Phase 0.3B "64" report difference).
 *
 * Breakdown of the 64 IDs:
 *   - 1 viewport canvas ID (`game-canvas`): required by runtime start() + `src/index.css`.
 *   - 55 IDs actively resolved/mutated by `createLegacyDomAdapter()` in `'legacy-dom'` mode
 *     (2 of which, `biome-toast` and `screen-gameover`, are also targeted by `src/index.css`).
 *   - 4 CSS-only screen/HUD container IDs (`hud`, `screen-title`, `screen-pause`, `screen-shop`):
 *     required by `src/index.css` `body[data-state="..."]` visibility rules in both React and legacy modes.
 *   - 3 ARIA dialog heading IDs (`pause-heading`, `gameover-heading`, `shop-heading`):
 *     referenced by React modal `aria-labelledby` attributes.
 *   - 1 structural test-retained container ID (`shop-list`): rendered in `ResearchStationModal.tsx`,
 *     validated by `REQUIRED_LEGACY_DOM_IDS`, styled via `.shop-list`.
 */
export const CORE_VIEWPORT_DOM_ID = 'game-canvas' as const;

export const REQUIRED_LEGACY_UI_DOM_IDS = Object.freeze([
  'biome-toast',
  'biome-toast-depth',
  'biome-toast-name',
  'hud',
  'hud-depth',
  'hud-biome',
  'hud-score',
  'hud-stealth',
  'hud-best',
  'hud-lives',
  'btn-mute-hud',
  'btn-pause',
  'btn-menu-hud',
  'tutorial-banner',
  'energy-arc-ghost',
  'energy-arc-fill',
  'energy-arc-charge',
  'energy-label-row',
  'energy-status-text',
  'energy-pct',
  'screen-title',
  'title-best-record',
  'btn-mute-title',
  'btn-start',
  'btn-shop-title',
  'title-station-note',
  'screen-pause',
  'pause-heading',
  'pause-biome-label',
  'btn-resume',
  'btn-pause-restart',
  'btn-pause-title',
  'screen-gameover',
  'gameover-heading',
  'end-biome-reached',
  'end-depth',
  'end-new-record',
  'end-best',
  'end-score',
  'end-plankton',
  'end-bank-note',
  'btn-restart',
  'btn-shop-gameover',
  'end-station-note',
  'btn-gameover-menu',
  'screen-shop',
  'shop-heading',
  'shop-bank-val',
  'shop-list',
  'shop-lvl-sonar',
  'shop-stat-sonar',
  'shop-pips-sonar',
  'btn-buy-sonar',
  'shop-lvl-regen',
  'shop-stat-regen',
  'shop-pips-regen',
  'btn-buy-regen',
  'shop-lvl-armor',
  'shop-stat-armor',
  'shop-pips-armor',
  'btn-buy-armor',
  'btn-shop-back',
  'btn-shop-dive'
] as const);

/**
 * Exhaustive list of 64 DOM IDs validated by the opt-in `'legacy-dom'` compatibility adapter
 * (1 core `#game-canvas` viewport ID + 63 UI/overlay IDs).
 */
export const REQUIRED_LEGACY_DOM_IDS: readonly string[] = Object.freeze([
  CORE_VIEWPORT_DOM_ID,
  ...REQUIRED_LEGACY_UI_DOM_IDS
]);

export interface LegacyAdapterCommands {
  readonly startDive: (fromUserGesture?: boolean, customSeed?: number | null) => void;
  readonly pauseGame: () => void;
  readonly resumeGame: () => void;
  readonly returnToTitle: () => void;
  readonly openResearchStation: (returnMode?: 'title' | 'gameover') => void;
  readonly closeResearchStation: () => void;
  readonly buyUpgrade: (upgradeId: UpgradeId) => boolean;
  readonly toggleMute: (fromUserGesture?: boolean) => boolean;
}

export interface LegacyDomAdapterOptions {
  readonly doc: Document;
  readonly engine: GameEngine;
  readonly commands: LegacyAdapterCommands;
  readonly trackTimeout: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  readonly addTrackedListener: (
    target: EventTarget | null,
    type: string,
    handler: (event: Event) => void,
    listenerOptions?: AddEventListenerOptions | boolean
  ) => void;
}

export interface LegacyDomAdapter {
  syncHud(): void;
  syncShopAndTitle(snapshot: HudSnapshot): void;
  dispose(): void;
}

interface ResolvedLegacyDom {
  depth: HTMLElement;
  biome: HTMLElement;
  score: HTMLElement;
  stealth: HTMLElement;
  best: HTMLElement;
  livesWrap: HTMLElement;
  lives: HTMLElement[];
  energyFill: HTMLElement;
  energyGhost: HTMLElement;
  energyCharge: HTMLElement;
  energyPct: HTMLElement;
  energyStatus: HTMLElement;
  energyLabelRow: HTMLElement;
  tutorial: HTMLElement;
  biomeToast: HTMLElement;
  biomeToastDepth: HTMLElement;
  biomeToastName: HTMLElement;
  titleBest: HTMLElement;
  pauseBiome: HTMLElement;
  endDepth: HTMLElement;
  endBest: HTMLElement;
  endScore: HTMLElement;
  endPlankton: HTMLElement;
  endBiome: HTMLElement;
  endNewRecord: HTMLElement;
  endBankNote: HTMLElement;
  btnStart: HTMLElement;
  btnPause: HTMLElement;
  btnMenuHud: HTMLElement;
  btnResume: HTMLElement;
  btnPauseRestart: HTMLElement;
  btnPauseTitle: HTMLElement;
  btnRestart: HTMLElement;
  btnGameOverMenu: HTMLElement;
  btnMuteHud: HTMLElement;
  btnMuteTitle: HTMLElement;
  screenGameOver: HTMLElement;
  btnShopTitle: HTMLElement;
  btnShopGameOver: HTMLElement;
  titleStationNote: HTMLElement;
  endStationNote: HTMLElement;
  shopBankVal: HTMLElement;
  btnShopBack: HTMLElement;
  btnShopDive: HTMLElement;
  shopBuyButtons: HTMLElement[];
  shopRows: Record<UpgradeId, HTMLElement | null>;
  shopLvl: Record<UpgradeId, HTMLElement>;
  shopStat: Record<UpgradeId, HTMLElement>;
  shopPips: Record<UpgradeId, HTMLElement>;
  shopBuy: Record<UpgradeId, HTMLButtonElement>;
}

/**
 * Isolated imperative DOM compatibility adapter (used strictly when `uiMode: 'legacy-dom'`
 * is explicitly requested). Never instantiated in production `'react'` mode, and completely
 * decoupled from `CanvasRenderer` and `GameEngine` internals.
 */
export function createLegacyDomAdapter(options: LegacyDomAdapterOptions): LegacyDomAdapter {
  const { doc, engine, commands, trackTimeout, addTrackedListener } = options;

  const missingIds = REQUIRED_LEGACY_DOM_IDS.filter((id) => !doc.getElementById(id));
  if (missingIds.length > 0) {
    throw new Error(`AMPHIBER-GO runtime missing required host DOM elements: ${missingIds.join(', ')}`);
  }

  let dom: ResolvedLegacyDom | null = {
    depth: doc.getElementById('hud-depth')!,
    biome: doc.getElementById('hud-biome')!,
    score: doc.getElementById('hud-score')!,
    stealth: doc.getElementById('hud-stealth')!,
    best: doc.getElementById('hud-best')!,
    livesWrap: doc.getElementById('hud-lives')!,
    lives: Array.from(doc.querySelectorAll('#hud-lives .life-dot')) as HTMLElement[],
    energyFill: doc.getElementById('energy-arc-fill')!,
    energyGhost: doc.getElementById('energy-arc-ghost')!,
    energyCharge: doc.getElementById('energy-arc-charge')!,
    energyPct: doc.getElementById('energy-pct')!,
    energyStatus: doc.getElementById('energy-status-text')!,
    energyLabelRow: doc.getElementById('energy-label-row')!,
    tutorial: doc.getElementById('tutorial-banner')!,
    biomeToast: doc.getElementById('biome-toast')!,
    biomeToastDepth: doc.getElementById('biome-toast-depth')!,
    biomeToastName: doc.getElementById('biome-toast-name')!,
    titleBest: doc.getElementById('title-best-record')!,
    pauseBiome: doc.getElementById('pause-biome-label')!,
    endDepth: doc.getElementById('end-depth')!,
    endBest: doc.getElementById('end-best')!,
    endScore: doc.getElementById('end-score')!,
    endPlankton: doc.getElementById('end-plankton')!,
    endBiome: doc.getElementById('end-biome-reached')!,
    endNewRecord: doc.getElementById('end-new-record')!,
    endBankNote: doc.getElementById('end-bank-note')!,
    btnStart: doc.getElementById('btn-start')!,
    btnPause: doc.getElementById('btn-pause')!,
    btnMenuHud: doc.getElementById('btn-menu-hud')!,
    btnResume: doc.getElementById('btn-resume')!,
    btnPauseRestart: doc.getElementById('btn-pause-restart')!,
    btnPauseTitle: doc.getElementById('btn-pause-title')!,
    btnRestart: doc.getElementById('btn-restart')!,
    btnGameOverMenu: doc.getElementById('btn-gameover-menu')!,
    btnMuteHud: doc.getElementById('btn-mute-hud')!,
    btnMuteTitle: doc.getElementById('btn-mute-title')!,
    screenGameOver: doc.getElementById('screen-gameover')!,
    btnShopTitle: doc.getElementById('btn-shop-title')!,
    btnShopGameOver: doc.getElementById('btn-shop-gameover')!,
    titleStationNote: doc.getElementById('title-station-note')!,
    endStationNote: doc.getElementById('end-station-note')!,
    shopBankVal: doc.getElementById('shop-bank-val')!,
    btnShopBack: doc.getElementById('btn-shop-back')!,
    btnShopDive: doc.getElementById('btn-shop-dive')!,
    shopBuyButtons: Array.from(doc.querySelectorAll('.shop-buy-btn')) as HTMLElement[],
    shopRows: {
      sonar: doc.querySelector('[data-upgrade-row="sonar"]') as HTMLElement | null,
      regen: doc.querySelector('[data-upgrade-row="regen"]') as HTMLElement | null,
      armor: doc.querySelector('[data-upgrade-row="armor"]') as HTMLElement | null
    },
    shopLvl: {
      sonar: doc.getElementById('shop-lvl-sonar')!,
      regen: doc.getElementById('shop-lvl-regen')!,
      armor: doc.getElementById('shop-lvl-armor')!
    },
    shopStat: {
      sonar: doc.getElementById('shop-stat-sonar')!,
      regen: doc.getElementById('shop-stat-regen')!,
      armor: doc.getElementById('shop-stat-armor')!
    },
    shopPips: {
      sonar: doc.getElementById('shop-pips-sonar')!,
      regen: doc.getElementById('shop-pips-regen')!,
      armor: doc.getElementById('shop-pips-armor')!
    },
    shopBuy: {
      sonar: doc.getElementById('btn-buy-sonar') as HTMLButtonElement,
      regen: doc.getElementById('btn-buy-regen') as HTMLButtonElement,
      armor: doc.getElementById('btn-buy-armor') as HTMLButtonElement
    }
  };

  const legacyHudCache = {
    depth: -1,
    score: -1,
    energy: -1,
    arcEnergy: -1,
    arcGhost: -1,
    charging: false,
    biome: '',
    stealth: -1,
    blind: false,
    tutorialVisible: false,
    biomeToastVisible: false
  };

  function rebuildLivesHUD(maxLives: number): void {
    if (!dom || !dom.livesWrap) return;
    if (dom.lives.length !== maxLives) {
      dom.livesWrap.innerHTML = '';
      for (let i = 0; i < maxLives; i++) {
        const span = doc.createElement('span');
        span.className = 'life-dot';
        span.dataset.life = String(i);
        const ringColor = i >= CONFIG.MAX_LIVES ? 'rgba(72, 240, 255, 0.7)' : '';
        const fillColor = i >= CONFIG.MAX_LIVES ? '#48f0ff' : '';
        span.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><circle class="orb-ring" cx="8" cy="8" r="6.2"${ringColor ? ` style="stroke:${ringColor}"` : ''}></circle><circle class="orb-fill" cx="8" cy="8" r="4.1"${fillColor ? ` style="fill:${fillColor}"` : ''}></circle></svg>`;
        dom.livesWrap.appendChild(span);
      }
      dom.lives = Array.from(dom.livesWrap.querySelectorAll('.life-dot')) as HTMLElement[];
    }
  }

  function updateLivesHUD(lives: number, maxLives: number): void {
    if (!dom) return;
    rebuildLivesHUD(maxLives);
    for (let i = 0; i < dom.lives.length; i++) {
      const dot = dom.lives[i];
      const wasFull = !dot.classList.contains('empty');
      const isFull = i < lives;
      dot.classList.toggle('empty', !isFull);
      if (wasFull && !isFull) {
        dot.classList.add('hit-flash');
        trackTimeout(() => dot.classList.remove('hit-flash'), 420);
      }
    }
  }

  function renderUpgradePips(container: HTMLElement | null, level: number, maxLevel: number): void {
    if (!container) return;
    let html = '';
    for (let i = 0; i < maxLevel; i++) {
      html += `<span class="shop-pip${i < level ? ' filled' : ''}"></span>`;
    }
    container.innerHTML = html;
  }

  function configureBuyButton(
    btn: HTMLButtonElement | null,
    label: string,
    cost: number | null,
    bank: number
  ): void {
    if (!btn) return;
    if (cost === null) {
      btn.textContent = 'Maxed';
      btn.disabled = true;
      btn.classList.add('maxed');
      btn.setAttribute('aria-label', `${label} maxed out`);
    } else {
      btn.textContent = `${cost} pts`;
      btn.disabled = bank < cost;
      btn.classList.remove('maxed');
      btn.setAttribute('aria-label', `Upgrade ${label} for ${cost} plankton points`);
    }
  }

  function syncShopAndTitle(snap: HudSnapshot): void {
    if (!dom) return;
    const u = snap.upgrades;
    const bank = snap.planktonBank;
    const mods = AmphiberCore.getUpgradeModifiers(u);
    const affordable = snap.hasAffordableUpgrade;

    dom.shopBankVal.textContent = String(bank);
    dom.btnShopTitle.classList.toggle('has-upgrade', affordable);
    dom.btnShopGameOver.classList.toggle('has-upgrade', affordable);
    dom.titleStationNote.style.display = affordable ? '' : 'none';
    dom.endStationNote.style.display = affordable ? '' : 'none';
    dom.btnShopBack.textContent = snap.shopReturnMode === 'title' ? 'Main Menu' : 'Back';

    const sonarCost = AmphiberCore.getUpgradeCost('sonar', u.sonar);
    const sonarReachPct = Math.round(mods.sonarRadiusMult * 100);
    const sonarRevPct = Math.round(mods.sonarRevealMult * 100);
    dom.shopLvl.sonar.textContent = `Lv ${u.sonar}/${UPGRADES.sonar.maxLevel}`;
    dom.shopStat.sonar.textContent =
      sonarCost !== null
        ? `${sonarReachPct}% → ${sonarReachPct + 12}% reach · ${sonarRevPct}% → ${sonarRevPct + 14}% reveal`
        : `${sonarReachPct}% reach · ${sonarRevPct}% reveal (Max)`;
    renderUpgradePips(dom.shopPips.sonar, u.sonar, UPGRADES.sonar.maxLevel);
    configureBuyButton(dom.shopBuy.sonar, 'Sonar Power', sonarCost, bank);

    const regenCost = AmphiberCore.getUpgradeCost('regen', u.regen);
    const nextRegen = (CONFIG.ENERGY_REGEN_PER_SEC * (1 + (u.regen + 1) * 0.22)).toFixed(1);
    dom.shopLvl.regen.textContent = `Lv ${u.regen}/${UPGRADES.regen.maxLevel}`;
    dom.shopStat.regen.textContent =
      regenCost !== null
        ? `${mods.regenPerSec.toFixed(1)} → ${nextRegen}/s regen · +${mods.planktonEnergy} → +${mods.planktonEnergy + 2}/plankton`
        : `${mods.regenPerSec.toFixed(1)}/s regen · +${mods.planktonEnergy}/plankton (Max)`;
    renderUpgradePips(dom.shopPips.regen, u.regen, UPGRADES.regen.maxLevel);
    configureBuyButton(dom.shopBuy.regen, 'Energy Regen', regenCost, bank);

    const armorCost = AmphiberCore.getUpgradeCost('armor', u.armor);
    dom.shopLvl.armor.textContent = `Lv ${u.armor}/${UPGRADES.armor.maxLevel}`;
    dom.shopStat.armor.textContent =
      armorCost !== null
        ? `${mods.maxLives} → ${mods.maxLives + 1} hull · ${mods.invulnDuration.toFixed(2)}s → ${(mods.invulnDuration + 0.25).toFixed(2)}s shield`
        : `${mods.maxLives} hull · ${mods.invulnDuration.toFixed(2)}s shield (Max)`;
    renderUpgradePips(dom.shopPips.armor, u.armor, UPGRADES.armor.maxLevel);
    configureBuyButton(dom.shopBuy.armor, 'Hull Armor', armorCost, bank);

    const parts: string[] = [];
    if (snap.bestDepth > 0) {
      parts.push(`Best Dive <strong>${snap.bestDepth} m</strong>`);
    }
    if (bank > 0) {
      parts.push(`<span style="color:var(--accent-gold);font-weight:700;">${bank}</span> Plankton pts`);
    }
    dom.titleBest.innerHTML = parts.join(' <span class="hud-sep" aria-hidden="true">·</span> ');
    dom.best.textContent = `${snap.bestDepth} m`;

    const buttons = [dom.btnMuteHud, dom.btnMuteTitle];
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      if (!btn) continue;
      btn.setAttribute('aria-pressed', snap.muted ? 'true' : 'false');
      btn.setAttribute('aria-label', snap.muted ? 'Unmute sound' : 'Mute sound');
      const waves = btn.querySelector('.snd-waves') as HTMLElement | null;
      const off = btn.querySelector('.snd-off') as HTMLElement | null;
      if (waves) waves.style.display = snap.muted ? 'none' : '';
      if (off) off.style.display = snap.muted ? '' : 'none';
    }
  }

  function syncHud(): void {
    if (!dom) return;
    const snap = engine.getSnapshot();

    if (snap.depth !== legacyHudCache.depth) {
      legacyHudCache.depth = snap.depth;
      dom.depth.textContent = String(snap.depth);
    }

    if (snap.score !== legacyHudCache.score) {
      legacyHudCache.score = snap.score;
      dom.score.textContent = `${snap.score} pts`;
    }

    if (snap.biomeName !== legacyHudCache.biome) {
      legacyHudCache.biome = snap.biomeName;
      dom.biome.textContent = snap.biomeName;
    }

    if (snap.stealthStreak !== legacyHudCache.stealth) {
      legacyHudCache.stealth = snap.stealthStreak;
      if (snap.stealthStreak > 1) {
        dom.stealth.textContent = `Stealth ×${snap.stealthStreak}`;
        dom.stealth.classList.add('active');
      } else {
        dom.stealth.classList.remove('active');
      }
    }

    if (
      snap.energy !== legacyHudCache.energy ||
      snap.isBlind !== legacyHudCache.blind ||
      snap.isCharging !== legacyHudCache.charging
    ) {
      legacyHudCache.energy = snap.energy;
      legacyHudCache.blind = snap.isBlind;
      legacyHudCache.charging = snap.isCharging;
      dom.energyPct.textContent = `${snap.energy}%`;
      dom.energyStatus.textContent = snap.isBlind ? 'Blind' : snap.isCharging ? 'Charging' : 'Echo';
      dom.energyLabelRow.classList.toggle('blind', snap.isBlind);
      dom.energyFill.style.stroke = snap.isBlind ? '#ff617d' : snap.isCharging ? '#f06eff' : '#48f0ff';
    }

    if (snap.energy !== legacyHudCache.arcEnergy) {
      legacyHudCache.arcEnergy = snap.energy;
      dom.energyFill.setAttribute('stroke-dashoffset', String(100 - snap.energy));
    }

    if (snap.energyGhost !== legacyHudCache.arcGhost) {
      legacyHudCache.arcGhost = snap.energyGhost;
      dom.energyGhost.setAttribute('stroke-dashoffset', String(100 - snap.energyGhost));
    }

    if (snap.isCharging) {
      const chargeSpan = Math.min(
        snap.energy,
        CONFIG.TAP_PULSE_COST + snap.chargeRatio * CONFIG.CHARGE_EXTRA_COST
      );
      dom.energyCharge.setAttribute('stroke-dasharray', `${chargeSpan.toFixed(1)} 100`);
      dom.energyCharge.setAttribute('opacity', '0.95');
    } else if (dom.energyCharge.getAttribute('opacity') !== '0') {
      dom.energyCharge.setAttribute('opacity', '0');
    }

    if (snap.tutorialVisible !== legacyHudCache.tutorialVisible) {
      legacyHudCache.tutorialVisible = snap.tutorialVisible;
      dom.tutorial.classList.toggle('visible', snap.tutorialVisible);
    }

    if (snap.biomeToast.visible !== legacyHudCache.biomeToastVisible) {
      legacyHudCache.biomeToastVisible = snap.biomeToast.visible;
      dom.biomeToastDepth.textContent = snap.biomeToast.depthLabel;
      dom.biomeToastName.textContent = snap.biomeToast.biomeName;
      dom.biomeToast.classList.toggle('visible', snap.biomeToast.visible);
    }
  }

  function handleEvent(event: GameEngineEvent): void {
    if (!dom) return;
    const snap = engine.getSnapshot();
    if (event.type === 'damage') {
      updateLivesHUD(event.livesRemaining, snap.maxLives);
    } else if (event.type === 'pause') {
      dom.pauseBiome.textContent = `${event.biomeName} · ${event.depth} m`;
    } else if (event.type === 'biomeTransition') {
      dom.biomeToastDepth.textContent = `${event.milestoneMeters} METERS`;
      dom.biomeToastName.textContent = event.biomeName;
      dom.biomeToast.classList.add('visible');
      legacyHudCache.biomeToastVisible = true;
    } else if (event.type === 'upgradePurchased') {
      const row = dom.shopRows[event.upgradeId];
      if (row) {
        row.classList.add('bought-flash');
        trackTimeout(() => row.classList.remove('bought-flash'), 340);
      }
      rebuildLivesHUD(snap.maxLives);
      syncShopAndTitle(snap);
    } else if (event.type === 'runComplete') {
      dom.endDepth.textContent = `${event.depth} m`;
      dom.endBest.textContent = `${event.bestDepth} m`;
      dom.endScore.textContent = String(event.score);
      dom.endPlankton.textContent = String(event.planktonCount);
      dom.endBiome.textContent = event.biomeName;
      dom.endNewRecord.classList.toggle('visible', event.isNewBestDepth);
      dom.endBankNote.textContent =
        event.bonusPoints > 0
          ? `+${event.bonusPoints} pts collected · ${event.planktonBank} pts in Research Bank`
          : `Research Bank: ${event.planktonBank} pts`;
      syncShopAndTitle(snap);
    } else if (event.type === 'modeChange') {
      if (event.mode === 'shop' || event.mode === 'title' || event.mode === 'gameover') {
        syncShopAndTitle(snap);
      }
      if (event.mode === 'gameover' && snap.lastRun === null) {
        dom.endBankNote.textContent = `Plankton Bank: ${snap.planktonBank} pts`;
      }
      if (event.mode === 'playing') {
        updateLivesHUD(snap.lives, snap.maxLives);
        syncHud();
      }
    }
  }

  function blurTarget(e: Event): void {
    const target = e.currentTarget as { blur?: () => void } | null;
    target?.blur?.();
  }

  // Bind legacy DOM button listeners (all tracked for deterministic teardown on dispose)
  addTrackedListener(dom.btnStart, 'click', (e) => {
    blurTarget(e);
    commands.startDive();
  });
  addTrackedListener(dom.btnPause, 'click', (e) => {
    e.stopPropagation();
    blurTarget(e);
    commands.pauseGame();
  });
  addTrackedListener(dom.btnMenuHud, 'click', (e) => {
    e.stopPropagation();
    blurTarget(e);
    commands.returnToTitle();
  });
  addTrackedListener(dom.btnResume, 'click', (e) => {
    blurTarget(e);
    commands.resumeGame();
  });
  addTrackedListener(dom.btnPauseRestart, 'click', (e) => {
    blurTarget(e);
    commands.startDive();
  });
  addTrackedListener(dom.btnPauseTitle, 'click', (e) => {
    blurTarget(e);
    commands.returnToTitle();
  });
  addTrackedListener(dom.btnRestart, 'click', (e) => {
    e.stopPropagation();
    blurTarget(e);
    commands.startDive();
  });
  addTrackedListener(dom.btnGameOverMenu, 'click', (e) => {
    e.stopPropagation();
    blurTarget(e);
    commands.returnToTitle();
  });
  addTrackedListener(dom.btnShopTitle, 'click', (e) => {
    e.stopPropagation();
    blurTarget(e);
    commands.openResearchStation('title');
  });
  addTrackedListener(dom.btnShopGameOver, 'click', (e) => {
    e.stopPropagation();
    blurTarget(e);
    commands.openResearchStation('gameover');
  });
  addTrackedListener(dom.btnShopBack, 'click', (e) => {
    blurTarget(e);
    commands.closeResearchStation();
  });
  addTrackedListener(dom.btnShopDive, 'click', (e) => {
    blurTarget(e);
    commands.startDive();
  });

  dom.shopBuyButtons.forEach((btn) => {
    addTrackedListener(btn, 'click', (e) => {
      e.stopPropagation();
      blurTarget(e);
      const upgradeId = btn.dataset.upgrade as UpgradeId | undefined;
      if (upgradeId) {
        commands.buyUpgrade(upgradeId);
      }
    });
  });

  addTrackedListener(dom.screenGameOver, 'click', (e) => {
    const target = e.target as HTMLElement | null;
    if (engine.getMode() === 'gameover' && !(target && target.closest && target.closest('button'))) {
      commands.startDive();
    }
  });

  const onMuteClick = (e: Event): void => {
    e.stopPropagation();
    blurTarget(e);
    commands.toggleMute(true);
  };
  addTrackedListener(dom.btnMuteHud, 'click', onMuteClick);
  addTrackedListener(dom.btnMuteTitle, 'click', onMuteClick);

  const unsubEvents = engine.subscribeEvents(handleEvent);
  const initialSnap = engine.getSnapshot();
  syncShopAndTitle(initialSnap);
  updateLivesHUD(initialSnap.lives, initialSnap.maxLives);

  return {
    syncHud,
    syncShopAndTitle,
    dispose() {
      unsubEvents();
      dom = null;
    }
  };
}
