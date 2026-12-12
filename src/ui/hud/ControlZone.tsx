import { memo, useCallback, type PointerEvent as ReactPointerEvent } from 'react';
import type { AbilityKind } from '../../game/content/evolutions';
import type { Handedness } from '../../game/meta/metaStore';
import { useT } from '../i18n';

export interface ControlZoneProps {
  readonly handedness: Handedness;
  readonly visible: boolean;
  readonly abilityKind: AbilityKind;
  readonly abilityCharge: number;
  readonly abilityReady: boolean;
  readonly isCharging: boolean;
  readonly chargeRatio: number;
  readonly onAbility: () => void;
  readonly onSonarDown: () => void;
  readonly onSonarUp: () => void;
}

const ABILITY_GLYPH: Record<AbilityKind, string> = {
  prism_echo: 'M12 3l2.6 5.6L20 9.5l-4 4 1 5.8-5-2.8-5 2.8 1-5.8-4-4 5.4-.9z',
  nacre_shield: 'M12 3l7 3v5c0 4.4-3 8.3-7 10-4-1.7-7-5.6-7-10V6z',
  phantom_dash: 'M4 12h10M10 7l5 5-5 5M17 6v12'
};

/**
 * Discreet, translucent bottom control strip: swipe pad hint + special ability button +
 * sonar button (tap = quick echo, hold = charged echo). Mirrors for left-handed players.
 * The strip itself is pointer-transparent so swipes anywhere still steer Amphi.
 */
export const ControlZone = memo(function ControlZone({
  handedness,
  visible,
  abilityKind,
  abilityCharge,
  abilityReady,
  isCharging,
  chargeRatio,
  onAbility,
  onSonarDown,
  onSonarUp
}: ControlZoneProps) {
  const t = useT();
  const stop = useCallback((e: ReactPointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
  }, []);

  const handleAbility = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      stop(e);
      onAbility();
    },
    [onAbility, stop]
  );
  const handleSonarDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      stop(e);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      onSonarDown();
    },
    [onSonarDown, stop]
  );
  const handleSonarUp = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      stop(e);
      onSonarUp();
    },
    [onSonarUp, stop]
  );

  const ring = 2 * Math.PI * 26;
  return (
    <div
      className={`control-zone hand-${handedness}${visible ? ' show-pad' : ''}`}
      id="control-zone"
      aria-hidden={false}
    >
      <div className="control-pad-hint" aria-hidden="true">
        <span>{t('controls.swipe')}</span>
      </div>
      <div className="control-buttons">
        <button
          type="button"
          className={`ctl-btn ctl-ability${abilityReady ? ' ready' : ''}`}
          id="btn-ability"
          aria-label={t(`ability.${abilityKind}`)}
          onPointerDown={handleAbility}
          onClick={(e) => e.preventDefault()}
        >
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="26" className="ctl-track" />
            <circle
              cx="32"
              cy="32"
              r="26"
              className="ctl-fill"
              strokeDasharray={`${ring * abilityCharge} ${ring}`}
              transform="rotate(-90 32 32)"
            />
            <g transform="translate(20 20)">
              <path d={ABILITY_GLYPH[abilityKind]} className="ctl-glyph" />
            </g>
          </svg>
          <span className="ctl-label">{t('controls.ability')}</span>
        </button>
        <button
          type="button"
          className={`ctl-btn ctl-sonar${isCharging ? ' charging' : ''}`}
          id="btn-sonar"
          aria-label={t('controls.sonar')}
          onPointerDown={handleSonarDown}
          onPointerUp={handleSonarUp}
          onPointerCancel={handleSonarUp}
          onClick={(e) => e.preventDefault()}
        >
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="26" className="ctl-track" />
            <circle
              cx="32"
              cy="32"
              r="26"
              className="ctl-fill sonar"
              strokeDasharray={`${ring * (isCharging ? chargeRatio : 0)} ${ring}`}
              transform="rotate(-90 32 32)"
            />
            <circle cx="32" cy="32" r="5" className="ctl-dot" />
            <circle cx="32" cy="32" r="12" className="ctl-wave" />
            <circle cx="32" cy="32" r="19" className="ctl-wave w2" />
          </svg>
          <span className="ctl-label">{t('controls.sonar')}</span>
        </button>
      </div>
    </div>
  );
});
