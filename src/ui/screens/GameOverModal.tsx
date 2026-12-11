import { memo, type MouseEvent } from 'react';
import type { GameMode, RunSummarySnapshot } from '../../game/runtime/contracts';

export interface GameOverModalProps {
  readonly mode?: GameMode;
  readonly lastRun?: RunSummarySnapshot | null;
  readonly bestDepth?: number;
  readonly planktonBank?: number;
  readonly hasAffordableUpgrade?: boolean;
  readonly onRestart?: () => void;
  readonly onOpenShop?: () => void;
  readonly onReturnToTitle?: () => void;
}

export const GameOverModal = memo(function GameOverModal({
  mode = 'title',
  lastRun = null,
  bestDepth = 0,
  planktonBank = 0,
  hasAffordableUpgrade = false,
  onRestart,
  onOpenShop,
  onReturnToTitle
}: GameOverModalProps) {
  const handleBackdropClick = (e: MouseEvent<HTMLElement>): void => {
    if (mode !== 'gameover') return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest && target.closest('button')) return;
    onRestart?.();
  };

  const handleRestart = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onRestart?.();
  };

  const handleShop = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onOpenShop?.();
  };

  const handleMenu = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onReturnToTitle?.();
  };

  const displayBiome = lastRun ? lastRun.biomeName : 'Turquoise Reef';
  const displayDepth = lastRun ? lastRun.depth : 0;
  const displayBest = lastRun ? lastRun.bestDepth : bestDepth;
  const displayScore = lastRun ? lastRun.score : 0;
  const displayPlankton = lastRun ? lastRun.planktonCount : 0;
  const isNewRecord = Boolean(lastRun && lastRun.isNewBestDepth);
  const bankNote = lastRun
    ? lastRun.bonusPoints > 0
      ? `+${lastRun.bonusPoints} pts collected · ${planktonBank} pts in Research Bank`
      : `Research Bank: ${planktonBank} pts`
    : `Plankton Bank: ${planktonBank} pts`;

  return (
    <section
      className="overlay-screen"
      id="screen-gameover"
      aria-label="Dive ended"
      onClick={handleBackdropClick}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gameover-heading"
      >
        <h2 className="modal-title" id="gameover-heading">
          Lost to the Deep
        </h2>
        <p className="modal-subtitle" id="end-biome-reached">
          {displayBiome}
        </p>

        <div className="end-depth-hero">
          <div className="end-depth-num" id="end-depth" data-testid="end-depth">
            {displayDepth} m
          </div>
          <div className="end-depth-label">Depth Reached</div>
          <div
            className={isNewRecord ? 'new-record-note visible' : 'new-record-note'}
            id="end-new-record"
          >
            New Best Depth
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat-item">
            <span className="stat-val" id="end-best" data-testid="end-best">
              {displayBest} m
            </span>
            <span className="stat-key">Best</span>
          </div>
          <div className="stat-item">
            <span className="stat-val" id="end-score">
              {displayScore}
            </span>
            <span className="stat-key">Score</span>
          </div>
          <div className="stat-item">
            <span className="stat-val" id="end-plankton">
              {displayPlankton}
            </span>
            <span className="stat-key">Plankton</span>
          </div>
        </div>

        <p className="end-bank-note" id="end-bank-note">
          {bankNote}
        </p>

        <div className="modal-actions">
          <button
            type="button"
            className="cta-primary"
            id="btn-restart"
            data-start="true"
            onClick={handleRestart}
          >
            Tap to dive again
          </button>
          <button
            type="button"
            className={
              hasAffordableUpgrade
                ? 'cta-station full-width-cta has-upgrade'
                : 'cta-station full-width-cta'
            }
            id="btn-shop-gameover"
            onClick={handleShop}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 17h14M7 17V9a5 5 0 0 1 10 0v8M12 4V2M9 11h6" />
              <circle cx="12" cy="11" r="2.2" />
            </svg>
            <span>Research Station</span>
            <span
              className="station-ready-note"
              id="end-station-note"
              style={hasAffordableUpgrade ? undefined : { display: 'none' }}
            >
              · Upgrade Ready
            </span>
          </button>
          <button
            type="button"
            className="cta-secondary full-width-cta"
            id="btn-gameover-menu"
            onClick={handleMenu}
          >
            Main Menu
          </button>
          <span className="tap-restart-hint">
            Press Space, Enter, or tap outside to dive again
          </span>
        </div>
      </div>
    </section>
  );
});
