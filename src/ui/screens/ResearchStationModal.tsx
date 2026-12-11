import { memo, type MouseEvent } from 'react';
import {
  CONFIG,
  UPGRADES,
  AmphiberCore,
  type UpgradeId,
  type UpgradeLevels
} from '../../game/core/index';

export interface ResearchStationModalProps {
  readonly planktonBank?: number;
  readonly upgrades?: Readonly<UpgradeLevels>;
  readonly shopReturnMode?: 'title' | 'gameover';
  readonly flashingUpgrade?: UpgradeId | null;
  readonly onBuyUpgrade?: (upgradeId: UpgradeId) => void;
  readonly onClose?: () => void;
  readonly onDiveNow?: () => void;
}

const DEFAULT_UPGRADES: Readonly<UpgradeLevels> = { sonar: 0, regen: 0, armor: 0 };

function renderPips(level: number, maxLevel: number) {
  const pips = [];
  for (let i = 0; i < maxLevel; i++) {
    pips.push(
      <span
        key={i}
        className={i < level ? 'shop-pip filled' : 'shop-pip'}
      />
    );
  }
  return pips;
}

export const ResearchStationModal = memo(function ResearchStationModal({
  planktonBank = 0,
  upgrades = DEFAULT_UPGRADES,
  shopReturnMode = 'title',
  flashingUpgrade = null,
  onBuyUpgrade,
  onClose,
  onDiveNow
}: ResearchStationModalProps) {
  const mods = AmphiberCore.getUpgradeModifiers(upgrades);

  const sonarCost = AmphiberCore.getUpgradeCost('sonar', upgrades.sonar);
  const sonarReachPct = Math.round(mods.sonarRadiusMult * 100);
  const sonarRevPct = Math.round(mods.sonarRevealMult * 100);
  const sonarStatText =
    sonarCost !== null
      ? `${sonarReachPct}% → ${sonarReachPct + 12}% reach · ${sonarRevPct}% → ${sonarRevPct + 14}% reveal`
      : `${sonarReachPct}% reach · ${sonarRevPct}% reveal (Max)`;

  const regenCost = AmphiberCore.getUpgradeCost('regen', upgrades.regen);
  const nextRegen = (CONFIG.ENERGY_REGEN_PER_SEC * (1 + (upgrades.regen + 1) * 0.22)).toFixed(1);
  const regenStatText =
    regenCost !== null
      ? `${mods.regenPerSec.toFixed(1)} → ${nextRegen}/s regen · +${mods.planktonEnergy} → +${mods.planktonEnergy + 2}/plankton`
      : `${mods.regenPerSec.toFixed(1)}/s regen · +${mods.planktonEnergy}/plankton (Max)`;

  const armorCost = AmphiberCore.getUpgradeCost('armor', upgrades.armor);
  const armorStatText =
    armorCost !== null
      ? `${mods.maxLives} → ${mods.maxLives + 1} hull · ${mods.invulnDuration.toFixed(2)}s → ${(mods.invulnDuration + 0.25).toFixed(2)}s shield`
      : `${mods.maxLives} hull · ${mods.invulnDuration.toFixed(2)}s shield (Max)`;

  const handleBuy = (upgradeId: UpgradeId) => (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onBuyUpgrade?.(upgradeId);
  };

  const handleClose = (e: MouseEvent<HTMLButtonElement>): void => {
    e.currentTarget.blur();
    onClose?.();
  };

  const handleDive = (e: MouseEvent<HTMLButtonElement>): void => {
    e.currentTarget.blur();
    onDiveNow?.();
  };

  return (
    <section
      className="overlay-screen"
      id="screen-shop"
      aria-label="Underwater research station"
    >
      <div
        className="modal-card shop-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shop-heading"
      >
        <div className="shop-header">
          <div className="shop-title-group">
            <svg className="shop-emblem" viewBox="0 0 40 40" aria-hidden="true">
              <circle
                cx="20"
                cy="20"
                r="18"
                fill="rgba(72,240,255,0.08)"
                stroke="rgba(72,240,255,0.38)"
                strokeWidth="1.4"
              />
              <path
                d="M10 27h20M13 27v-9a7 7 0 0 1 14 0v9M20 11V7"
                fill="none"
                stroke="#5effc2"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <circle
                cx="20"
                cy="18"
                r="3.4"
                fill="rgba(72,240,255,0.32)"
                stroke="#48f0ff"
                strokeWidth="1.6"
              />
            </svg>
            <div className="shop-heading-wrap">
              <h2 className="shop-title" id="shop-heading">
                Research Station
              </h2>
              <p className="shop-subtitle">Permanent bio-acoustic upgrades</p>
            </div>
          </div>
          <div className="shop-bank">
            <span
              className="shop-bank-val"
              id="shop-bank-val"
              data-testid="shop-bank"
            >
              {planktonBank}
            </span>
            <span className="shop-bank-label">Plankton pts</span>
          </div>
        </div>

        <div className="shop-list" id="shop-list">
          {/* Upgrade 1: Sonar Power */}
          <div
            className={flashingUpgrade === 'sonar' ? 'shop-row bought-flash' : 'shop-row'}
            data-upgrade-row="sonar"
          >
            <div className="shop-row-info">
              <svg className="shop-icon" viewBox="0 0 34 34" aria-hidden="true">
                <circle
                  cx="17"
                  cy="17"
                  r="14"
                  fill="rgba(72,240,255,0.08)"
                  stroke="rgba(72,240,255,0.28)"
                  strokeWidth="1.3"
                />
                <circle
                  cx="17"
                  cy="17"
                  r="8.5"
                  fill="none"
                  stroke="#48f0ff"
                  strokeWidth="1.5"
                  strokeOpacity="0.72"
                />
                <circle cx="17" cy="17" r="3.5" fill="#e8ffff" />
              </svg>
              <div className="shop-details">
                <div className="shop-name-line">
                  <span className="shop-name">Sonar Power</span>
                  <span className="shop-lvl" id="shop-lvl-sonar">
                    Lv {upgrades.sonar}/{UPGRADES.sonar.maxLevel}
                  </span>
                </div>
                <p className="shop-desc">
                  Wider echo wave reach and longer bioluminescent reveal.
                </p>
                <span className="shop-stat-preview" id="shop-stat-sonar">
                  {sonarStatText}
                </span>
                <div
                  className="shop-pips"
                  id="shop-pips-sonar"
                  aria-hidden="true"
                >
                  {renderPips(upgrades.sonar, UPGRADES.sonar.maxLevel)}
                </div>
              </div>
            </div>
            <button
              type="button"
              className={sonarCost === null ? 'shop-buy-btn maxed' : 'shop-buy-btn'}
              id="btn-buy-sonar"
              data-upgrade="sonar"
              disabled={sonarCost === null || planktonBank < sonarCost}
              aria-label={
                sonarCost === null
                  ? 'Sonar Power maxed out'
                  : `Upgrade Sonar Power for ${sonarCost} plankton points`
              }
              onClick={handleBuy('sonar')}
            >
              {sonarCost === null ? 'Maxed' : `${sonarCost} pts`}
            </button>
          </div>

          {/* Upgrade 2: Energy Regen */}
          <div
            className={flashingUpgrade === 'regen' ? 'shop-row bought-flash' : 'shop-row'}
            data-upgrade-row="regen"
          >
            <div className="shop-row-info">
              <svg className="shop-icon" viewBox="0 0 34 34" aria-hidden="true">
                <circle
                  cx="17"
                  cy="17"
                  r="14"
                  fill="rgba(94,255,194,0.08)"
                  stroke="rgba(94,255,194,0.3)"
                  strokeWidth="1.3"
                />
                <path
                  d="M18.5 8.5L11.5 18h5.5l-1.5 7.5 7-9.5H17l1.5-7.5z"
                  fill="rgba(94,255,194,0.28)"
                  stroke="#5effc2"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
              <div className="shop-details">
                <div className="shop-name-line">
                  <span className="shop-name">Energy Regen</span>
                  <span className="shop-lvl" id="shop-lvl-regen">
                    Lv {upgrades.regen}/{UPGRADES.regen.maxLevel}
                  </span>
                </div>
                <p className="shop-desc">
                  Faster passive echo recovery and richer plankton energy.
                </p>
                <span className="shop-stat-preview" id="shop-stat-regen">
                  {regenStatText}
                </span>
                <div
                  className="shop-pips"
                  id="shop-pips-regen"
                  aria-hidden="true"
                >
                  {renderPips(upgrades.regen, UPGRADES.regen.maxLevel)}
                </div>
              </div>
            </div>
            <button
              type="button"
              className={regenCost === null ? 'shop-buy-btn maxed' : 'shop-buy-btn'}
              id="btn-buy-regen"
              data-upgrade="regen"
              disabled={regenCost === null || planktonBank < regenCost}
              aria-label={
                regenCost === null
                  ? 'Energy Regen maxed out'
                  : `Upgrade Energy Regen for ${regenCost} plankton points`
              }
              onClick={handleBuy('regen')}
            >
              {regenCost === null ? 'Maxed' : `${regenCost} pts`}
            </button>
          </div>

          {/* Upgrade 3: Hull Armor */}
          <div
            className={flashingUpgrade === 'armor' ? 'shop-row bought-flash' : 'shop-row'}
            data-upgrade-row="armor"
          >
            <div className="shop-row-info">
              <svg className="shop-icon" viewBox="0 0 34 34" aria-hidden="true">
                <circle
                  cx="17"
                  cy="17"
                  r="14"
                  fill="rgba(240,110,255,0.08)"
                  stroke="rgba(240,110,255,0.28)"
                  strokeWidth="1.3"
                />
                <path
                  d="M17 8.5l7.5 3.2v5.4c0 4.6-3.1 7.7-7.5 9.2-4.4-1.5-7.5-4.6-7.5-9.2v-5.4L17 8.5z"
                  fill="rgba(240,110,255,0.24)"
                  stroke="#f06eff"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
              <div className="shop-details">
                <div className="shop-name-line">
                  <span className="shop-name">Hull Armor</span>
                  <span className="shop-lvl" id="shop-lvl-armor">
                    Lv {upgrades.armor}/{UPGRADES.armor.maxLevel}
                  </span>
                </div>
                <p className="shop-desc">
                  Reinforced outer membrane adding extra hull durability and longer impact shield.
                </p>
                <span className="shop-stat-preview" id="shop-stat-armor">
                  {armorStatText}
                </span>
                <div
                  className="shop-pips"
                  id="shop-pips-armor"
                  aria-hidden="true"
                >
                  {renderPips(upgrades.armor, UPGRADES.armor.maxLevel)}
                </div>
              </div>
            </div>
            <button
              type="button"
              className={armorCost === null ? 'shop-buy-btn maxed' : 'shop-buy-btn'}
              id="btn-buy-armor"
              data-upgrade="armor"
              disabled={armorCost === null || planktonBank < armorCost}
              aria-label={
                armorCost === null
                  ? 'Hull Armor maxed out'
                  : `Upgrade Hull Armor for ${armorCost} plankton points`
              }
              onClick={handleBuy('armor')}
            >
              {armorCost === null ? 'Maxed' : `${armorCost} pts`}
            </button>
          </div>
        </div>

        <div className="shop-footer">
          <button
            type="button"
            className="cta-secondary"
            id="btn-shop-back"
            onClick={handleClose}
          >
            {shopReturnMode === 'title' ? 'Main Menu' : 'Back'}
          </button>
          <button
            type="button"
            className="cta-primary"
            id="btn-shop-dive"
            data-start="true"
            onClick={handleDive}
          >
            Dive Now
          </button>
        </div>
      </div>
    </section>
  );
});
