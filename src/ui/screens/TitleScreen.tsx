import { memo, type MouseEvent } from 'react';
import { MuteIconButton } from '../components/MuteIconButton';

export interface TitleScreenProps {
  readonly bestDepth?: number;
  readonly planktonBank?: number;
  readonly hasAffordableUpgrade?: boolean;
  readonly muted?: boolean;
  readonly onStartDive?: () => void;
  readonly onOpenShop?: () => void;
  readonly onToggleMute?: () => void;
}

export const TitleScreen = memo(function TitleScreen({
  bestDepth = 0,
  planktonBank = 0,
  hasAffordableUpgrade = false,
  muted = false,
  onStartDive,
  onOpenShop,
  onToggleMute
}: TitleScreenProps) {
  const handleStartClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.currentTarget.blur();
    onStartDive?.();
  };

  const handleShopClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onOpenShop?.();
  };

  return (
    <section
      className="overlay-screen"
      id="screen-title"
      aria-label="AMPHIBER-GO title screen"
    >
      <div className="title-top-bar">
        <div className="title-best-record" id="title-best-record">
          {bestDepth > 0 && (
            <>
              Best Dive <strong>{bestDepth} m</strong>
            </>
          )}
          {bestDepth > 0 && planktonBank > 0 && (
            <>
              {' '}
              <span className="hud-sep" aria-hidden="true">
                ·
              </span>{' '}
            </>
          )}
          {planktonBank > 0 && (
            <>
              <span style={{ color: 'var(--accent-gold)', fontWeight: 700 }}>
                {planktonBank}
              </span>{' '}
              Plankton pts
            </>
          )}
        </div>
        <MuteIconButton
          id="btn-mute-title"
          muted={muted}
          onToggle={onToggleMute}
        />
      </div>

      <div className="title-hero">
        <svg
          className="title-emblem"
          viewBox="0 0 420 138"
          role="img"
          aria-label="AMPHIBER-GO"
        >
          <defs>
            <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#e8ffff" stopOpacity="1" />
              <stop offset="45%" stopColor="#48f0ff" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#48f0ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g transform="translate(210, 42)" fill="none">
            <circle
              r="36"
              stroke="#48f0ff"
              strokeOpacity="0.16"
              strokeWidth="1.2"
              strokeDasharray="5 5"
            />
            <circle
              r="24"
              stroke="#5effc2"
              strokeOpacity="0.34"
              strokeWidth="1.4"
            />
            <circle
              r="13"
              stroke="#48f0ff"
              strokeOpacity="0.68"
              strokeWidth="1.6"
            />
            <circle r="18" fill="url(#coreGlow)" />
            <path
              d="M 0 -7 C 4.5 -2, 5 4, 0 8 C -5 4, -4.5 -2, 0 -7 Z"
              fill="#e8ffff"
            />
          </g>
          <text
            x="210"
            y="102"
            textAnchor="middle"
            fill="#e8f8ff"
            fontSize="36"
            fontWeight="700"
            letterSpacing="8"
          >
            AMPHIBER
          </text>
          <text
            x="210"
            y="128"
            textAnchor="middle"
            fill="#48f0ff"
            fontSize="19"
            fontWeight="600"
            letterSpacing="15"
          >
            GO
          </text>
        </svg>

        <p className="title-tagline">Listen to the dark</p>

        <div className="title-cta-stack">
          <button
            type="button"
            className="cta-primary"
            id="btn-start"
            data-start="true"
            onClick={handleStartClick}
          >
            Dive Into the Abyss
          </button>
          <button
            type="button"
            className={hasAffordableUpgrade ? 'cta-station has-upgrade' : 'cta-station'}
            id="btn-shop-title"
            onClick={handleShopClick}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 17h14M7 17V9a5 5 0 0 1 10 0v8M12 4V2M9 11h6" />
              <circle cx="12" cy="11" r="2.2" />
            </svg>
            <span>Research Station</span>
            <span
              className="station-ready-note"
              id="title-station-note"
              style={hasAffordableUpgrade ? undefined : { display: 'none' }}
            >
              · Upgrade Ready
            </span>
          </button>
        </div>
      </div>

      <div className="control-hint">
        Drag or WASD Move · Tap or Space Echo Pulse · Hold Charged Pulse · P Pause · R Restart
      </div>
    </section>
  );
});
