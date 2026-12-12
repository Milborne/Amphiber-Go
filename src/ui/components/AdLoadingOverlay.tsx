import { memo, useEffect } from 'react';
import { useT } from '../i18n';

/**
 * Full-screen blocker shown while a rewarded ad loads or plays. It swallows every pointer
 * event and, in the capture phase, every key (Space / Enter / Escape and the Android back
 * button, which is forwarded as Escape), so nothing can start a dive behind the ad.
 */
export const AdLoadingOverlay = memo(function AdLoadingOverlay({ visible }: { readonly visible: boolean }) {
  const t = useT();

  useEffect(() => {
    if (!visible) return;
    const block = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', block, true);
    window.addEventListener('keyup', block, true);
    document.body.dataset.blocking = 'ad';
    return () => {
      window.removeEventListener('keydown', block, true);
      window.removeEventListener('keyup', block, true);
      delete document.body.dataset.blocking;
    };
  }, [visible]);

  if (!visible) return null;
  return (
    <div
      className="ad-loading"
      role="alertdialog"
      aria-modal="true"
      aria-live="assertive"
      aria-label={t('ads.loading')}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="ad-spinner" aria-hidden="true" />
      <div className="ad-loading-text">{t('ads.loading')}</div>
    </div>
  );
});
