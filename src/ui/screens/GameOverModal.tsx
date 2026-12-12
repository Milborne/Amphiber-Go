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

  const displayBiome = lastRun ? lastRun.biomeName : 'Arrecife Turquesa';
  const displayDepth = lastRun ? lastRun.depth : 0;
  const displayBest = lastRun ? lastRun.bestDepth : bestDepth;
  const displayScore = lastRun ? lastRun.score : 0;
  const displayPlankton = lastRun ? lastRun.planktonCount : 0;
  const isNewRecord = Boolean(lastRun && lastRun.isNewBestDepth);
  const bankNote = lastRun
    ? lastRun.bonusPoints > 0
      ? `+${lastRun.bonusPoints} pts obtenidos · ${planktonBank} pts disponibles`
      : `Reserva · ${planktonBank} pts`
    : `Reserva · ${planktonBank} pts`;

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
          {lastRun?.reward?.label ?? 'Fin de inmersión'}
        </h2>
        <p className="modal-subtitle" id="end-biome-reached">
          {displayBiome}
        </p>

        <div className="end-depth-hero">
          <div className="end-depth-num" id="end-depth" data-testid="end-depth">
            {displayDepth} m
          </div>
          <div className="end-depth-label">Profundidad</div>
          <div
            className={isNewRecord ? 'new-record-note visible' : 'new-record-note'}
            id="end-new-record"
          >
            Nuevo récord
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat-item">
            <span className="stat-val" id="end-best" data-testid="end-best">
              {displayBest} m
            </span>
            <span className="stat-key">Récord ∞</span>
          </div>
          <div className="stat-item">
            <span className="stat-val" id="end-score">
              {displayScore}
            </span>
            <span className="stat-key">Puntos</span>
          </div>
          <div className="stat-item">
            <span className="stat-val" id="end-plankton">
              {displayPlankton}
            </span>
            <span className="stat-key">Plancton</span>
          </div>
        </div>

        <p className="end-bank-note" id="end-bank-note">
          {bankNote}
          {lastRun?.reward && <><br/>{lastRun.reward.points>0 && 'Pase +'+lastRun.reward.points+' pts · '}+{lastRun.reward.xp} XP · {lastRun.reward.progress}</>}
        </p>

        <div className="modal-actions">
          <button
            type="button"
            className="cta-primary"
            id="btn-restart"
            data-start="true"
            onClick={handleRestart}
          >
            Volver a jugar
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
            <span>Laboratorio</span>
            <span
              className="station-ready-note"
              id="end-station-note"
              style={hasAffordableUpgrade ? undefined : { display: 'none' }}
            >
              · Mejora lista
            </span>
          </button>
          <button
            type="button"
            className="cta-secondary full-width-cta"
            id="btn-gameover-menu"
            onClick={handleMenu}
          >
            Menú principal
          </button>
          <span className="tap-restart-hint">
            Espacio o Intro para repetir
          </span>
        </div>
      </div>
    </section>
  );
});
