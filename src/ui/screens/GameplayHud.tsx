import { memo, type MouseEvent } from 'react';
import { CONFIG } from '../../game/core/config';
import { MuteIconButton } from '../components/MuteIconButton';
import { useT } from '../i18n';

export interface GameplayHudProps {
  readonly depth?: number;
  readonly biomeName?: string;
  readonly score?: number;
  readonly stealthStreak?: number;
  readonly bestDepth?: number;
  readonly lives?: number;
  readonly maxLives?: number;
  readonly energy?: number;
  readonly energyGhost?: number;
  readonly isBlind?: boolean;
  readonly isCharging?: boolean;
  readonly chargeRatio?: number;
  readonly tutorialVisible?: boolean;
  readonly muted?: boolean;
  readonly flashingLifeIndex?: number | null;
  readonly onToggleMute?: () => void;
  readonly onPause?: () => void;
  readonly onReturnToTitle?: () => void;
}

export const GameplayHud = memo(function GameplayHud({
  depth = 0,
  biomeName = 'Turquoise Reef',
  score = 0,
  stealthStreak = 1,
  bestDepth = 0,
  lives = CONFIG.MAX_LIVES,
  maxLives = CONFIG.MAX_LIVES,
  energy = CONFIG.MAX_ENERGY,
  energyGhost = CONFIG.MAX_ENERGY,
  isBlind = false,
  isCharging = false,
  chargeRatio = 0,
  tutorialVisible = false,
  muted = false,
  flashingLifeIndex = null,
  onToggleMute,
  onPause,
  onReturnToTitle
}: GameplayHudProps) {
  const t = useT();
  const handlePauseClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onPause?.();
  };

  const handleMenuClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onReturnToTitle?.();
  };

  const arcFillColor = isBlind ? '#ff617d' : isCharging ? '#f06eff' : '#48f0ff';
  const energyStatusText = isBlind ? t('hud.blind') : isCharging ? t('hud.charging') : t('hud.echo');
  const chargeSpan = isCharging
    ? Math.min(energy, CONFIG.TAP_PULSE_COST + chargeRatio * CONFIG.CHARGE_EXTRA_COST)
    : 0;

  const lifeDots = [];
  for (let i = 0; i < maxLives; i++) {
    const isEmpty = i >= lives;
    const isFlashing = flashingLifeIndex === i;
    const isArmorBonus = i >= CONFIG.MAX_LIVES;
    const dotClass = `life-dot${isEmpty ? ' empty' : ''}${isFlashing ? ' hit-flash' : ''}`;
    lifeDots.push(
      <span className={dotClass} data-life={String(i)} key={i}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle
            className="orb-ring"
            cx="8"
            cy="8"
            r="6.2"
            style={isArmorBonus ? { stroke: 'rgba(72, 240, 255, 0.7)' } : undefined}
          />
          <circle
            className="orb-fill"
            cx="8"
            cy="8"
            r="4.1"
            style={isArmorBonus ? { fill: '#48f0ff' } : undefined}
          />
        </svg>
      </span>
    );
  }

  return (
    <div id="hud" aria-label="Game status">
      <div className="hud-top">
        <div className="hud-depth-cluster">
          <div className="hud-depth-row">
            <span className="hud-depth-value" id="hud-depth" data-testid="hud-depth">
              {depth}
            </span>
            <span className="hud-depth-unit">m</span>
          </div>
          <div className="hud-meta-line">
            <span id="hud-biome">{biomeName}</span>
            <span className="hud-sep" aria-hidden="true">
              ·
            </span>
            <span id="hud-score" data-testid="hud-score">
              {score} pts
            </span>
            <span
              className={stealthStreak > 1 ? 'hud-stealth active' : 'hud-stealth'}
              id="hud-stealth"
            >
              {t('hud.stealth')} ×{Math.max(2, stealthStreak)}
            </span>
          </div>
        </div>

        <div className="hud-right-cluster">
          <div className="hud-top-actions">
            <div className="hud-best">
              <span>{t('end.best')}</span>
              <strong id="hud-best">{bestDepth} m</strong>
            </div>
            <div className="hud-icon-group">
              <MuteIconButton
                id="btn-mute-hud"
                muted={muted}
                onToggle={onToggleMute}
                tabIndex={-1}
              />
              <button
                type="button"
                className="icon-btn"
                id="btn-pause"
                aria-label="Pause game"
                title="Pause (P)"
                tabIndex={-1}
                onClick={handlePauseClick}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="6" y="5" width="4" height="14" rx="1.2" />
                  <rect x="14" y="5" width="4" height="14" rx="1.2" />
                </svg>
              </button>
              <button
                type="button"
                className="icon-btn"
                id="btn-menu-hud"
                aria-label="Main Menu"
                title="Main Menu"
                tabIndex={-1}
                onClick={handleMenuClick}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 10.5L12 3l9 7.5" />
                  <path d="M5.5 9.5V20h13V9.5" />
                  <path d="M9.5 20v-6h5v6" />
                </svg>
              </button>
            </div>
          </div>

          <div
            className="hud-lives"
            id="hud-lives"
            aria-label="Lives remaining"
            data-testid="hud-lives"
          >
            {lifeDots}
          </div>
        </div>
      </div>

      <div className="hud-bottom">
        <div
          className={tutorialVisible ? 'tutorial-banner visible' : 'tutorial-banner'}
          id="tutorial-banner"
          role="status"
        >
          {t('hud.tutorial')}
        </div>
        <div className="energy-arc-wrap" aria-label="Echo energy">
          <svg className="energy-arc-svg" viewBox="0 0 260 54" aria-hidden="true">
            <path
              d="M 22 42 Q 130 6 238 42"
              fill="none"
              stroke="rgba(120, 210, 240, 0.16)"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <path
              id="energy-arc-ghost"
              d="M 22 42 Q 130 6 238 42"
              fill="none"
              stroke="rgba(255, 217, 112, 0.42)"
              strokeWidth="6"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="100 100"
              strokeDashoffset={String(100 - energyGhost)}
            />
            <path
              id="energy-arc-fill"
              d="M 22 42 Q 130 6 238 42"
              fill="none"
              stroke={arcFillColor}
              strokeWidth="6"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="100 100"
              strokeDashoffset={String(100 - energy)}
            />
            <path
              id="energy-arc-charge"
              d="M 22 42 Q 130 6 238 42"
              fill="none"
              stroke="#f06eff"
              strokeWidth="2.5"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={isCharging ? `${chargeSpan.toFixed(1)} 100` : '0 100'}
              opacity={isCharging ? '0.95' : '0'}
            />
          </svg>
          <div
            className={isBlind ? 'energy-label-row blind' : 'energy-label-row'}
            id="energy-label-row"
          >
            <span id="energy-status-text">{energyStatusText}</span>
            <span id="energy-pct" data-testid="hud-energy">
              {energy}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});
