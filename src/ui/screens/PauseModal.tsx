import { memo, type MouseEvent } from 'react';

export interface PauseModalProps {
  readonly biomeName?: string;
  readonly depth?: number;
  readonly onResume?: () => void;
  readonly onRestart?: () => void;
  readonly onReturnToTitle?: () => void;
}

export const PauseModal = memo(function PauseModal({
  biomeName = 'Turquoise Reef',
  depth = 0,
  onResume,
  onRestart,
  onReturnToTitle
}: PauseModalProps) {
  const handleResume = (e: MouseEvent<HTMLButtonElement>): void => {
    e.currentTarget.blur();
    onResume?.();
  };

  const handleRestart = (e: MouseEvent<HTMLButtonElement>): void => {
    e.currentTarget.blur();
    onRestart?.();
  };

  const handleTitle = (e: MouseEvent<HTMLButtonElement>): void => {
    e.currentTarget.blur();
    onReturnToTitle?.();
  };

  return (
    <section
      className="overlay-screen"
      id="screen-pause"
      aria-label="Game paused"
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-heading"
      >
        <h2 className="modal-title" id="pause-heading">
          Paused
        </h2>
        <p className="modal-subtitle" id="pause-biome-label">
          {biomeName} · {depth} m
        </p>
        <div className="modal-actions">
          <button
            type="button"
            className="cta-primary"
            id="btn-resume"
            onClick={handleResume}
          >
            Resume Dive
          </button>
          <div className="modal-actions-row">
            <button
              type="button"
              className="cta-secondary"
              id="btn-pause-restart"
              title="Restart (R)"
              onClick={handleRestart}
            >
              Restart (R)
            </button>
            <button
              type="button"
              className="cta-secondary"
              id="btn-pause-title"
              onClick={handleTitle}
            >
              Main Menu
            </button>
          </div>
        </div>
      </div>
    </section>
  );
});
