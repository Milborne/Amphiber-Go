import { memo, type MouseEvent } from 'react';
import { useT } from '../i18n';

export interface PauseModalProps {
  readonly biomeName?: string;
  readonly depth?: number;
  readonly onResume?: () => void;
  readonly onRestart?: () => void;
  readonly onReturnToTitle?: () => void;
  readonly onSettings?: () => void;
  readonly perks?: ReadonlyArray<{ readonly id: string; readonly stacks: number }>;
}

export const PauseModal = memo(function PauseModal({
  biomeName = 'Turquoise Reef',
  depth = 0,
  onResume,
  onRestart,
  onReturnToTitle,
  onSettings,
  perks = []
}: PauseModalProps) {
  const t = useT();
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
          {t('pause.title')}
        </h2>
        <p className="modal-subtitle" id="pause-biome-label">
          {biomeName} · {depth} m
        </p>
        {perks.length > 0 && (
          <p className="pause-perks">
            {perks.map((p) => `${t(`bonus.${p.id}.name`)}${p.stacks > 1 ? ` ×${p.stacks}` : ''}`).join(' · ')}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="cta-primary"
            id="btn-resume"
            onClick={handleResume}
          >
            {t('pause.resume')}
          </button>
          <div className="modal-actions-row">
            <button
              type="button"
              className="cta-secondary"
              id="btn-pause-restart"
              title="Restart (R)"
              onClick={handleRestart}
            >
              {t('pause.restart')}
            </button>
            <button
              type="button"
              className="cta-secondary"
              id="btn-pause-title"
              onClick={handleTitle}
            >
              {t('end.menu')}
            </button>
          </div>
          {onSettings && (
            <button type="button" className="cta-secondary" onClick={(e) => { e.stopPropagation(); onSettings(); }}>
              {t('menu.settings')}
            </button>
          )}
        </div>
      </div>
    </section>
  );
});
