import { memo, useEffect, useState } from 'react';
import { BONUSES, type BonusId } from '../../game/content/bonuses';
import type { RunExtrasSnapshot } from '../../game/systems/runExtras';
import type { GameEngineEvent } from '../../game/runtime/contracts';
import { useT } from '../i18n';

const rgb = (c: readonly [number, number, number], a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

/** Roguelite draft: three cards, the world is frozen until one is chosen. */
export const PerkChoiceModal = memo(function PerkChoiceModal({
  offers,
  perks,
  onChoose
}: {
  readonly offers: readonly BonusId[] | null;
  readonly perks: RunExtrasSnapshot['perks'];
  readonly onChoose: (id: BonusId) => void;
}) {
  const t = useT();
  useEffect(() => {
    if (!offers) return;
    const onKey = (e: KeyboardEvent) => {
      const idx = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (idx >= 0 && offers[idx]) {
        e.preventDefault();
        onChoose(offers[idx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [offers, onChoose]);
  if (!offers || offers.length === 0) return null;
  return (
    <div className="perk-modal" role="dialog" aria-modal="true" aria-labelledby="perk-title">
      <div className="perk-head">
        <h2 id="perk-title">{t('perk.title')}</h2>
        <p>{t('perk.subtitle')}</p>
      </div>
      <div className="perk-cards">
        {offers.map((id, i) => {
          const def = BONUSES[id];
          const have = perks.find((p) => p.id === id)?.stacks ?? 0;
          return (
            <button
              key={id}
              type="button"
              className={`perk-card rarity-${def.rarity}`}
              style={{ borderColor: rgb(def.rgb, 0.8), boxShadow: `0 0 24px ${rgb(def.rgb, 0.25)}` }}
              onClick={() => onChoose(id)}
            >
              <span className="perk-key" aria-hidden="true">{i + 1}</span>
              <span className="perk-glyph" style={{ color: rgb(def.rgb) }}>{def.glyph}</span>
              <span className="perk-name">{t(`bonus.${id}.name`)}</span>
              <span className="perk-rarity">{t(`rarity.${def.rarity}`)}</span>
              <span className="perk-desc">{t(`bonus.${id}.desc`)}</span>
              <span className="perk-stack">{t('perk.stack', { n: have + 1 })} / {def.maxStacks}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

/** Left-side column with active perks and timed bonuses. */
export const ActiveBonuses = memo(function ActiveBonuses({
  run,
  playing
}: {
  readonly run: RunExtrasSnapshot;
  readonly playing: boolean;
}) {
  const t = useT();
  if (!playing) return null;
  if (run.timed.length === 0 && run.perks.length === 0 && run.bubbles === 0) return null;
  return (
    <ul className="active-bonuses" aria-label="bonus">
      {run.bubbles > 0 && (
        <li className="ab timed" title={t('bonus.bubble.name')} style={{ borderColor: rgb(BONUSES.bubble.rgb, 0.7) }}>
          <span className="ab-glyph" style={{ color: rgb(BONUSES.bubble.rgb) }}>O</span>
          <span className="ab-val">×{run.bubbles}</span>
        </li>
      )}
      {run.timed.map((b) => (
        <li key={`t-${b.id}`} className="ab timed" title={t(`bonus.${b.id}.name`)} style={{ borderColor: rgb(BONUSES[b.id].rgb, 0.7) }}>
          <span className="ab-glyph" style={{ color: rgb(BONUSES[b.id].rgb) }}>{BONUSES[b.id].glyph}</span>
          <span className="ab-val">{b.left}s</span>
        </li>
      ))}
      {run.perks.map((p) => (
        <li key={`p-${p.id}`} className="ab perk" title={t(`bonus.${p.id}.name`)}>
          <span className="ab-glyph" style={{ color: rgb(BONUSES[p.id].rgb) }}>{BONUSES[p.id].glyph}</span>
          {p.stacks > 1 && <span className="ab-val">{p.stacks}</span>}
        </li>
      ))}
    </ul>
  );
});

interface Toast {
  readonly key: number;
  readonly title: string;
  readonly sub: string;
  readonly kind: string;
}

/** Secret zone objective + discovery / completion toasts driven by engine events. */
export const SecretBanner = memo(function SecretBanner({
  run,
  playing,
  subscribe
}: {
  readonly run: RunExtrasSnapshot;
  readonly playing: boolean;
  readonly subscribe: (listener: (e: GameEngineEvent) => void) => (() => void) | undefined;
}) {
  const t = useT();
  const [toast, setToast] = useState<Toast | null>(null);
  useEffect(() => {
    let n = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (title: string, sub: string, kind: string) => {
      n++;
      setToast({ key: n, title, sub, kind });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setToast(null), 2600);
    };
    const unsub = subscribe((e) => {
      if (e.type === 'secretComplete') {
        show(t(e.success ? 'secret.success' : 'secret.fail'), t(`secret.place.${e.placeId}`), e.success ? 'ok' : 'fail');
      } else if (e.type === 'relicFound') {
        show(t('relic.found'), t(`relic.${e.relicId}`), 'relic');
      } else if (e.type === 'bonusCollected') {
        show(t(`bonus.${e.bonusId}.name`), t(`bonus.${e.bonusId}.desc`), 'bonus');
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, [subscribe, t]);

  if (!playing) return null;
  const s = run.secret;
  return (
    <>
      {s && (
        <div className={`secret-banner st-${s.type}`} role="status" aria-live="polite">
          <div className="secret-kicker">{t('secret.found')} · {t(`secret.type.${s.type}`)}</div>
          <div className="secret-name">{t(`secret.place.${s.placeId}`)}</div>
          <div className="secret-goal">
            {t(`secret.type.${s.type}.goal`)}
            {s.goal > 1 && ` · ${s.progress}/${s.goal}`}
            {` · ${s.left}s`}
          </div>
        </div>
      )}
      {toast && (
        <div key={toast.key} className={`run-toast rt-${toast.kind}`} role="status">
          <div className="rt-title">{toast.title}</div>
          <div className="rt-sub">{toast.sub}</div>
        </div>
      )}
    </>
  );
});
