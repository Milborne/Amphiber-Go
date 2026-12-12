import { memo } from 'react';
import type { HudSnapshot } from '../../game/runtime/contracts';
import { CONFIG } from '../../game/core/config';
import { nextBossAfter } from '../../game/systems/bosses';
import { useT } from '../i18n';

/**
 * Top-centre HUD (Phase 7): biome progress towards the next guardian / biome, boss HP bar
 * and the time-attack countdown.
 */
export const HudCenter = memo(function HudCenter({
  playing,
  depth,
  biomeIndex,
  boss,
  timeLeft
}: {
  readonly playing: boolean;
  readonly depth: number;
  readonly biomeIndex: number;
  readonly boss: HudSnapshot['boss'];
  readonly timeLeft: number | null;
}) {
  const t = useT();
  if (!playing) return null;
  if (boss) {
    return (
      <div className={`hud-center boss${boss.exposed ? ' exposed' : ''}`} role="status" aria-live="polite">
        <div className="hc-label">
          {t(`boss.${boss.id}`)}
          {boss.id === 'leviathan' && ` · ${t('boss.phase', { n: boss.phase })}`}
        </div>
        <div className="boss-bar">
          <span style={{ width: `${(boss.hp / boss.maxHp) * 100}%` }} />
        </div>
        <div className="hc-hint">{boss.exposed ? t('boss.exposed') : t('boss.hint')}</div>
      </div>
    );
  }
  const interval = CONFIG.BIOME_INTERVAL_METERS;
  const into = depth % interval;
  const next = nextBossAfter(depth);
  return (
    <div className="hud-center">
      {timeLeft !== null && (
        <div className={`hc-timer${timeLeft <= 15 ? ' low' : ''}`}>
          {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
        </div>
      )}
      <div className="biome-progress" aria-label={t('hud.biomeProgress')}>
        <span style={{ width: `${(into / interval) * 100}%` }} />
        <i style={{ left: `${(((next.depth - (depth - into)) % interval) / interval) * 100}%` }} title={t(`boss.${next.id}`)} />
      </div>
      <div className="hc-hint">
        {t(`biome.${biomeIndex}`)} → {next.depth - depth <= interval ? t('hud.guardianIn', { n: Math.max(0, Math.round(next.depth - depth)) }) : ''}
      </div>
    </div>
  );
});
