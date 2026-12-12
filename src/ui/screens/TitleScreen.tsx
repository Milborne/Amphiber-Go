import { memo, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { MuteIconButton } from '../components/MuteIconButton';
import type { EvolutionId, GameModeId, MetaProfile } from '../../game/meta/metaStore';
import { EVOLUTIONS, EVOLUTION_ORDER } from '../../game/content/evolutions';
import { MODES, MODE_ORDER, isModeUnlocked } from '../../game/content/modes';
import { levelFromXp } from '../../game/meta/progression';
import type { PanelId } from '../menu/Panels';
import { useT } from '../i18n';

export interface TitleScreenProps {
  readonly bestDepth?: number;
  readonly planktonBank?: number;
  readonly hasAffordableUpgrade?: boolean;
  readonly muted?: boolean;
  readonly meta?: Readonly<MetaProfile> | null;
  readonly onStartDive?: () => void;
  readonly onOpenShop?: () => void;
  readonly onToggleMute?: () => void;
  readonly onContinue?: () => void;
  readonly onSelectMode?: (mode: GameModeId) => void;
  readonly onSelectEvolution?: (id: EvolutionId) => void;
  readonly onOpenPanel?: (panel: PanelId) => void;
  /** Reports where the decorative canvas Amphi fits (fraction of screen height, > 1 = no room). */
  readonly onShowcaseSlot?: (yRatio: number) => void;
}

const NAV: readonly { id: PanelId; icon: string }[] = [
  { id: 'missions', icon: 'M4 6h16M4 12h10M4 18h7' },
  { id: 'collection', icon: 'M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v6H4zM13 14h7v6h-7z' },
  { id: 'pass', icon: 'M5 4h14v16l-7-4-7 4z' },
  { id: 'profile', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0' },
  { id: 'settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 .5-1.5-1.2L15 4h-4l-.5 2.3L9 7.5 7 7 5 11l2 1-.1 1.5L5 15l2 4 2-.5 1.5 1.2.5 2.3h4l.5-2.3 1.5-1.2 2 .5 2-4-2-1.5z' }
];

/**
 * Main menu (Phase 7): animated Amphi on the live canvas behind, Play with mode
 * selector, evolution selection, profile chip with level & pearls, missions, Laboratory
 * (Research Station), Collection, Pass and Settings.
 */
export const TitleScreen = memo(function TitleScreen({
  bestDepth = 0,
  planktonBank = 0,
  hasAffordableUpgrade = false,
  muted = false,
  meta = null,
  onStartDive,
  onOpenShop,
  onToggleMute,
  onContinue,
  onSelectMode,
  onSelectEvolution,
  onOpenPanel,
  onShowcaseSlot
}: TitleScreenProps) {
  const ctaRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!onShowcaseSlot) return;
    const measure = () => {
      const cta = ctaRef.current?.getBoundingClientRect();
      const nav = navRef.current?.getBoundingClientRect();
      const h = window.innerHeight || 1;
      if (!cta || !nav || cta.height === 0) return;
      const gap = nav.top - cta.bottom;
      // Swim in the free band between the buttons and the bottom menu, if it is tall enough
      onShowcaseSlot(gap >= 84 ? (cta.bottom + gap / 2) / h : 1.2);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });
  const t = useT();
  const handleStartClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.currentTarget.blur();
    onStartDive?.();
  };

  const handleShopClick = (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    e.currentTarget.blur();
    onOpenShop?.();
  };

  const lv = meta ? levelFromXp(meta.account.xp) : { level: 1, into: 0, need: 200 };
  const mode: GameModeId = meta?.selection.mode ?? 'endless';
  const evo: EvolutionId = meta?.selection.evolution ?? 'larva';
  const checkpoint = meta?.checkpoint ?? null;
  const pendingMissions = meta
    ? [...meta.missions.daily.items, ...meta.missions.weekly.items].filter((m) => !m.claimed).length
    : 0;

  return (
    <section className="overlay-screen" id="screen-title" aria-label="Amphiber title screen">
      <div className="title-top-bar">
        <button type="button" className="profile-chip" onClick={() => onOpenPanel?.('profile')} aria-label={t('menu.profile')}>
          <span className="pc-level">{lv.level}</span>
          <span className="pc-body">
            <span className="pc-xp"><span style={{ width: `${(lv.into / lv.need) * 100}%` }} /></span>
            <span className="pc-pearls">{meta?.account.pearls ?? 0} ◆</span>
          </span>
        </button>
        <div className="title-best-record" id="title-best-record">
          {bestDepth > 0 && (
            <>
              {t('title.best')} <strong>{bestDepth} m</strong>
            </>
          )}
          {planktonBank > 0 && (
            <>
              {' '}
              <span className="hud-sep" aria-hidden="true">·</span>{' '}
              <span style={{ color: 'var(--accent-gold)', fontWeight: 700 }}>{planktonBank}</span> {t('title.plankton')}
            </>
          )}
        </div>
        <MuteIconButton id="btn-mute-title" muted={muted} onToggle={onToggleMute} />
      </div>

      <div className="title-scroll">
        <div className="title-hero">
          <svg
            className="title-emblem"
            viewBox="0 0 420 138"
            role="img"
            aria-label="Amphiber: Echo del Abismo"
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
              fontSize="15"
              fontWeight="600"
              letterSpacing="6"
            >
              ECHO DEL ABISMO
            </text>
          </svg>

          <p className="title-tagline">{t('title.tagline')}</p>

          <div className="mode-picker" role="radiogroup" aria-label={t('title.mode')}>
            {MODE_ORDER.map((m) => {
              const unlocked = isModeUnlocked(m, lv.level);
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  className={`mode-chip${mode === m ? ' on' : ''}${unlocked ? '' : ' locked'}`}
                  disabled={!unlocked}
                  title={unlocked ? t(`mode.${m}.desc`) : t('title.unlockAt', { n: MODES[m].unlockLevel })}
                  onClick={() => onSelectMode?.(m)}
                >
                  {unlocked ? '' : '🔒 '}
                  {t(`mode.${m}`)}
                </button>
              );
            })}
          </div>
          <p className="mode-desc">{t(`mode.${mode}.desc`)}</p>

          <div className="evo-picker" role="radiogroup" aria-label={t('title.evolution')}>
            {EVOLUTION_ORDER.map((id) => {
              const owned = meta ? meta.unlocks.evolutions.includes(id) : id === 'larva';
              const def = EVOLUTIONS[id];
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={evo === id}
                  className={`evo-card${evo === id ? ' on' : ''}${owned ? '' : ' locked'}`}
                  disabled={!owned}
                  onClick={() => onSelectEvolution?.(id)}
                  title={t(`evo.${id}.desc`)}
                >
                  <span className="evo-dot" style={{ background: `rgb(${def.bodyRgb.join(',')})` }} aria-hidden="true" />
                  <span className="evo-name">{t(`evo.${id}.name`)}</span>
                  <span className="evo-sub">{owned ? t(`ability.${def.ability}`) : t(`evo.${id}.unlock`)}</span>
                </button>
              );
            })}
          </div>

          <div className="title-cta-stack" ref={ctaRef}>
            {checkpoint && (
              <button type="button" className="cta-continue" onClick={() => onContinue?.()}>
                {t('title.continue', { n: checkpoint.depth, mode: t(`mode.${checkpoint.mode}`) })}
              </button>
            )}
            <button type="button" className="cta-primary" id="btn-start" data-start="true" onClick={handleStartClick}>
              {t('title.play')}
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
              <span>{t('menu.lab')}</span>
              <span className="station-ready-note" id="title-station-note" style={hasAffordableUpgrade ? undefined : { display: 'none' }}>
                · {t('title.upgradeReady')}
              </span>
            </button>
          </div>
        </div>
      </div>

      <nav className="menu-nav" aria-label="menu" ref={navRef}>
        {NAV.map((n) => (
          <button key={n.id} type="button" className="nav-btn" onClick={() => onOpenPanel?.(n.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={n.icon} />
            </svg>
            <span>{t(`menu.${n.id}`)}</span>
            {n.id === 'missions' && pendingMissions > 0 && <span className="nav-badge">{pendingMissions}</span>}
          </button>
        ))}
      </nav>

      <div className="control-hint">{t('title.controls')}</div>
    </section>
  );
});
