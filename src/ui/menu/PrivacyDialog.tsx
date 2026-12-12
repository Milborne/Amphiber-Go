import { memo } from 'react';
import type { MetaProfile } from '../../game/meta/metaStore';
import type { MonetizationApi } from './useMonetization';
import { useT } from '../i18n';

/** Privacy & ads: consent status, Google consent form (Android), policy link, support link (itch). */
export const PrivacyDialog = memo(function PrivacyDialog({
  open,
  meta,
  api,
  onClose
}: {
  readonly open: boolean;
  readonly meta: Readonly<MetaProfile> | null;
  readonly api: MonetizationApi;
  readonly onClose: () => void;
}) {
  const t = useT();
  if (!open || !meta) return null;
  const p = api.provider;
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t('privacy.title')} onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <h2>{t('privacy.title')}</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t('ui.close')}>
            ✕
          </button>
        </header>
        <div className="sheet-body">
          <p>{t('privacy.local')}</p>
          {p.supportsAds ? (
            <>
              <p>{t('privacy.ads')}</p>
              <p className="muted">
                {t('privacy.status')}: {t(`privacy.consent.${meta.consent.ads}`)}
              </p>
              <button type="button" className="btn-small" onClick={() => void api.consent(true)}>
                {t('privacy.manage')}
              </button>
            </>
          ) : (
            <p>{t('privacy.noAds')}</p>
          )}
          <p className="muted small">{t('privacy.noPayToWin')}</p>
          <p>
            <a className="link" href="./privacy.html" target="_blank" rel="noopener noreferrer">
              {t('privacy.policy')}
            </a>
          </p>
          {p.supportUrl && (
            <p>
              <a className="btn-small gold" href={p.supportUrl} target="_blank" rel="noopener noreferrer">
                {t('privacy.support')}
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  );
});
