import { memo } from 'react';
import type { FlowDirection, FlowEventKind } from '../../game/core/flow';
import { flowOriginVector } from '../../game/core/flow';
import { useT } from '../i18n';

export interface FlowBannerProps {
  readonly playing: boolean;
  readonly phase: 'stable' | 'warning' | 'turning';
  readonly next: FlowDirection;
  readonly event: FlowEventKind;
}

/**
 * Announces an upcoming current change (direction arrow pointing where obstacles will come
 * FROM) and the underwater event that follows a shift.
 */
export const FlowBanner = memo(function FlowBanner({ playing, phase, next, event }: FlowBannerProps) {
  const t = useT();
  if (!playing) return null;
  if (phase === 'warning' || phase === 'turning') {
    const v = flowOriginVector(next);
    // Arrow shows swim direction (opposite of where obstacles come from)
    const angle = (Math.atan2(-v.y, -v.x) * 180) / Math.PI;
    return (
      <div className={`flow-banner warn${phase === 'turning' ? ' turning' : ''}`} role="status" aria-live="assertive">
        {next === 'vortex' ? (
          <svg viewBox="0 0 40 40" className="flow-arrow spin" aria-hidden="true">
            <path d="M20 6a14 14 0 1 1-14 14" />
            <path d="M6 12v8h8" />
          </svg>
        ) : (
          <svg viewBox="0 0 40 40" className="flow-arrow" style={{ transform: `rotate(${angle}deg)` }} aria-hidden="true">
            <path d="M6 20h26M22 10l10 10-10 10" />
          </svg>
        )}
        <div>
          <div className="flow-title">{t('flow.warning')}</div>
          <div className="flow-dir">{t(`flow.dir.${next}`)}</div>
        </div>
      </div>
    );
  }
  if (event !== 'none') {
    return (
      <div className={`flow-banner event ev-${event}`} role="status">
        <div className="flow-title">{t(`flow.event.${event}`)}</div>
        <div className="flow-dir">{t(`flow.event.${event}.desc`)}</div>
      </div>
    );
  }
  return null;
});
