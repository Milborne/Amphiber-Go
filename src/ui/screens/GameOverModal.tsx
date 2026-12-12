import { memo, type MouseEvent } from 'react';
import type { GameMode, RunSummarySnapshot } from '../../game/runtime/contracts';
import type { RunRewards } from '../../game/meta/progression';
import type { GameModeId } from '../../game/meta/metaStore';
import { useT } from '../i18n';

export interface GameOverModalProps {
  readonly mode?: GameMode;
  readonly lastRun?: RunSummarySnapshot | null;
  readonly bestDepth?: number;
  readonly planktonBank?: number;
  readonly hasAffordableUpgrade?: boolean;
  readonly onRestart?: () => void;
  readonly onOpenShop?: () => void;
  readonly onReturnToTitle?: () => void;
  readonly rewards?: RunRewards | null;
  readonly runMode?: GameModeId;
  readonly completed?: boolean;
  /** Optional voluntary rewarded ad (Google Play build only). */
  readonly onRewardedBonus?: (() => void) | null;
  readonly rewardedClaimed?: boolean;
  readonly biomeLabel?: string;
}

/** Touch devices get hints without keyboard keys. */
function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

export const GameOverModal = memo(function GameOverModal({
  mode = 'title',
  lastRun = null,
  bestDepth = 0,
  planktonBank = 0,
  hasAffordableUpgrade = false,
  onRestart,
  onOpenShop,
  onReturnToTitle,
  rewards = null,
  runMode = 'endless',
  completed = false,
  onRewardedBonus = null,
  rewardedClaimed = false,
  biomeLabel
}: GameOverModalProps) {
  const t = useT();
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

  const displayBiome = biomeLabel ?? (lastRun ? lastRun.biomeName : 'Turquoise Reef');
  const displayDepth = lastRun ? lastRun.depth : 0;
  const displayBest = lastRun ? lastRun.bestDepth : bestDepth;
  const displayScore = lastRun ? lastRun.score : 0;
  const displayPlankton = lastRun ? lastRun.planktonCount : 0;
  const isNewRecord = Boolean(lastRun && lastRun.isNewBestDepth);
  const bankNote = lastRun
    ? lastRun.bonusPoints > 0
      ? t('end.bankCollected', { n: lastRun.bonusPoints, bank: planktonBank })
      : t('end.bank', { bank: planktonBank })
    : t('end.bank', { bank: planktonBank });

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
          {completed ? t('end.victory') : t('end.title')}
        </h2>
        <p className="end-mode">{t(`mode.${runMode}`)}</p>
        <p className="modal-subtitle" id="end-biome-reached">
          {displayBiome}
        </p>

        <div className="end-depth-hero">
          <div className="end-depth-num" id="end-depth" data-testid="end-depth">
            {displayDepth} m
          </div>
          <div className="end-depth-label">{t('end.depth')}</div>
          <div
            className={isNewRecord ? 'new-record-note visible' : 'new-record-note'}
            id="end-new-record"
          >
            {t('end.newBest')}
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat-item">
            <span className="stat-val" id="end-best" data-testid="end-best">
              {displayBest} m
            </span>
            <span className="stat-key">{t('end.best')}</span>
          </div>
          <div className="stat-item">
            <span className="stat-val" id="end-score">
              {displayScore}
            </span>
            <span className="stat-key">{t('end.score')}</span>
          </div>
          <div className="stat-item">
            <span className="stat-val" id="end-plankton">
              {displayPlankton}
            </span>
            <span className="stat-key">{t('end.plankton')}</span>
          </div>
        </div>

        <p className="end-bank-note" id="end-bank-note">
          {bankNote}
        </p>
        {rewards && (
          <div className="rewards" aria-label={t('end.rewards')}>
            <div className="reward-row">
              <span>+{rewards.xp} XP</span>
              <span>+{rewards.pearls} ◆</span>
              {rewards.levelAfter > rewards.levelBefore && <span className="lvlup">{t('end.levelUp', { n: rewards.levelAfter })}</span>}
            </div>
            {rewards.achievements.length > 0 && (
              <ul className="reward-list">
                {rewards.achievements.map((a) => (
                  <li key={a}>★ {t(`ach.${a}`)}</li>
                ))}
              </ul>
            )}
            {rewards.missionsCompleted.length > 0 && <p className="reward-note">{t(rewards.missionsCompleted.length === 1 ? 'end.missions.one' : 'end.missions', { n: rewards.missionsCompleted.length })}</p>}
            {rewards.evolutionsUnlocked.map((e) => (
              <p key={e} className="reward-note gold">{t('end.evolution', { name: t(`evo.${e}.name`) })}</p>
            ))}
            {onRewardedBonus && !rewardedClaimed && (
              <button type="button" className="btn-small gold" onClick={(e) => { e.stopPropagation(); onRewardedBonus(); }}>
                {t('ads.doublePearls')}
              </button>
            )}
          </div>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="cta-primary"
            id="btn-restart"
            data-start="true"
            onClick={handleRestart}
          >
            {t('end.again')}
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
            <span>{t('menu.lab')}</span>
            <span
              className="station-ready-note"
              id="end-station-note"
              style={hasAffordableUpgrade ? undefined : { display: 'none' }}
            >
              · {t('title.upgradeReady')}
            </span>
          </button>
          <button
            type="button"
            className="cta-secondary full-width-cta"
            id="btn-gameover-menu"
            onClick={handleMenu}
          >
            {t('end.menu')}
          </button>
          <span className="tap-restart-hint">
            {t(isCoarsePointer() ? 'end.hint.touch' : 'end.hint')}
          </span>
        </div>
      </div>
    </section>
  );
});
