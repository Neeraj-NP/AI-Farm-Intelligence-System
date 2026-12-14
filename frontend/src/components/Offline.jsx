import React, { useState } from 'react';
import { CloudOff, RefreshCw, Download, X, Share } from 'lucide-react';
import { useI18n } from '../i18n';
import { useOnline, useInstall } from '../offline';

/** "Showing what was saved at <time>" for an answer that came from the phone, not the server. */
export function SavedNote({ at, onRefresh, className = '' }) {
  const { t, lang } = useI18n();
  const online = useOnline();
  if (!at) return null;
  const time = new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }).format(new Date(at));
  return (
    <div role="status" data-testid="saved-note"
      className={`text-[12px] p-3 rounded-[10px] border-l-4 border-amber-500 flex items-start gap-2 ${className}`}
      style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
      <CloudOff size={14} className="flex-shrink-0 mt-0.5" color="#d97706" />
      <span className="flex-1">{t(online ? 'offline.savedServer' : 'offline.savedOffline', { time })}</span>
      {online && onRefresh && (
        <button type="button" onClick={onRefresh}
          className="flex items-center gap-1 font-semibold whitespace-nowrap bg-transparent border-0 p-0 cursor-pointer"
          style={{ color: '#15803d' }}>
          <RefreshCw size={12} />{t('offline.refresh')}
        </button>
      )}
    </div>
  );
}

/** A strip under the top bar while there is no connection. */
export function OfflineBar() {
  const { t } = useI18n();
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" data-testid="offline-bar"
      className="flex items-center justify-center gap-2 px-4 py-2 text-[12px] font-medium text-center bg-amber-100 text-amber-900 border-b border-amber-200">
      <CloudOff size={14} className="flex-shrink-0" />
      <span>{t('offline.bar')}</span>
    </div>
  );
}

const DISMISS_KEY = 'install.dismissed';

/** Home-page card offering to install the app (or how to, on iPhone). */
export function InstallCard() {
  const { t } = useI18n();
  const { canInstall, iosHint, install } = useInstall();
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
  });
  if (hidden || !(canInstall || iosHint)) return null;
  const dismiss = () => {
    setHidden(true);
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* storage unavailable */ }
  };
  return (
    <section data-testid="install-card" aria-labelledby="install-title"
      className="relative rounded-[22px] p-5 sm:p-6 border mb-6 flex flex-col sm:flex-row sm:items-center gap-4"
      style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}>
      <img src={`${process.env.PUBLIC_URL}/icons/icon-192.png`} alt="" width="52" height="52" className="rounded-[14px] flex-shrink-0" />
      <div className="flex-1 min-w-0 pr-8 sm:pr-0">
        <h2 id="install-title" className="font-display font-bold text-[17px] mb-1" style={{ color: 'var(--text-1)' }}>{t('offline.installTitle')}</h2>
        <p className="text-[13px]" style={{ color: 'var(--text-2)' }}>{t('offline.installText')}</p>
        {iosHint && (
          <p className="text-[13px] mt-2 flex items-start gap-1.5 font-medium" style={{ color: 'var(--text-1)' }}>
            <Share size={14} className="flex-shrink-0 mt-0.5" />{t('offline.iosHint')}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {canInstall && (
          <button type="button" onClick={install}
            className="flex items-center gap-2 px-4 py-2.5 rounded-[10px] font-semibold text-sm text-white border-0 cursor-pointer"
            style={{ background: '#15803d', minHeight: 42 }}>
            <Download size={15} />{t('offline.installButton')}
          </button>
        )}
        <button type="button" onClick={dismiss}
          className="px-3 py-2.5 rounded-[10px] text-sm font-semibold border cursor-pointer hidden sm:block"
          style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)', minHeight: 42 }}>
          {t('offline.notNow')}
        </button>
      </div>
      <button type="button" onClick={dismiss} aria-label={t('offline.notNow')}
        className="sm:hidden absolute top-3 right-3 w-8 h-8 flex items-center justify-center rounded-full border-0 bg-transparent cursor-pointer"
        style={{ color: 'var(--text-3)' }}>
        <X size={16} />
      </button>
    </section>
  );
}

/** Install entry in the phone "More" sheet (stays even after the home card is dismissed). */
export function InstallMenuItem() {
  const { t } = useI18n();
  const { canInstall, install } = useInstall();
  if (!canInstall) return null;
  return (
    <button type="button" onClick={install}
      className="col-span-2 flex items-center justify-center gap-2 px-4 py-3.5 rounded-2xl border text-sm font-semibold cursor-pointer text-white"
      style={{ background: '#15803d', borderColor: '#15803d' }}>
      <Download size={18} />{t('offline.installButton')}
    </button>
  );
}
