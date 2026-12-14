import React from 'react';
import { Mic, ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n';

/** Round mic button for use inside a text field. Renders nothing where the browser can't do voice typing. */
export function MicButton({ voice, disabled, className = '' }) {
  const { t } = useI18n();
  if (!voice.supported) return null;
  const on = voice.listening;
  return (
    <button type="button" onClick={voice.toggle} disabled={disabled}
      aria-pressed={on} aria-label={on ? t('voice.stop') : t('voice.start')} title={on ? t('voice.stop') : t('voice.start')}
      className={`flex items-center justify-center rounded-full cursor-pointer transition-colors duration-200 disabled:opacity-40 disabled:cursor-not-allowed ${on ? 'voice-on' : ''} ${className}`}
      style={on ? { background: '#dc2626', color: '#fff' } : { background: 'transparent', color: 'var(--text-2)' }}>
      <Mic size={18} strokeWidth={2.2} />
    </button>
  );
}

/** One line under the field: the first-use privacy question, "listening…", or what went wrong. */
export function VoiceNote({ voice, className = '' }) {
  const { t } = useI18n();
  if (!voice.supported) return null;

  if (voice.asking) {
    return (
      <div role="dialog" aria-label={t('voice.start')} className={`rounded-[12px] border p-3 text-[13px] ${className}`}
        style={{ background: 'var(--bg-muted)', borderColor: 'var(--border)', color: 'var(--text-2)' }}>
        <p className="flex gap-2 items-start">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" color="#b45309" />{t('voice.privacy')}
        </p>
        <div className="flex gap-2 mt-2.5 justify-end">
          <button type="button" onClick={voice.cancel}
            className="px-3 py-1.5 rounded-[10px] border text-[13px] font-semibold cursor-pointer"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-card)', color: 'var(--text-2)' }}>
            {t('voice.cancel')}
          </button>
          <button type="button" onClick={voice.accept}
            className="px-3 py-1.5 rounded-[10px] text-[13px] font-semibold text-white cursor-pointer"
            style={{ background: '#15803d' }}>
            {t('voice.allow')}
          </button>
        </div>
      </div>
    );
  }

  const text = voice.listening ? t('voice.listening') : voice.message ? t(voice.message) : '';
  return (
    <p role="status" aria-live="polite" className={`text-[13px] ${text ? '' : 'sr-only'} ${className}`}
      style={{ color: voice.listening ? '#dc2626' : 'var(--text-2)' }}>
      {text}
    </p>
  );
}
