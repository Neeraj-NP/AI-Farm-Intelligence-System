import { useCallback, useEffect, useRef, useState } from 'react';

const CONSENT_KEY = 'voice.ok';
let active = null;               // only one field listens at a time

export const getRecognition = () =>
  typeof window === 'undefined' ? null : (window.SpeechRecognition || window.webkitSpeechRecognition || null);

const ERRORS = {
  'not-allowed': 'voice.denied',
  'service-not-allowed': 'voice.denied',
  'no-speech': 'voice.noSpeech',
  'network': 'voice.network',
  'audio-capture': 'voice.noMic',
};

/**
 * Speech-to-text for one text field, using the browser's own speech recognition.
 * Spoken words are added after whatever is already typed; nothing is sent anywhere by the app itself.
 * replace: spoken words replace the field instead (e.g. a place name).
 * lang: 'hi' or 'en'. Returns plain state; `supported` is false where the browser has no speech recognition.
 */
export default function useVoiceInput({ value, onChange, lang, maxLength, replace = false }) {
  const [status, setStatus] = useState('idle');   // idle | consent | listening
  const [message, setMessage] = useState('');     // i18n key of the last problem, or ''
  const rec = useRef(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  useEffect(() => () => { rec.current?.abort(); }, []);

  const start = useCallback(() => {
    const Rec = getRecognition();
    if (!Rec) return;
    const other = active && active !== rec ? active.current : null;
    if (other) { other.quiet = true; other.abort(); }
    const r = new Rec();
    r.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;

    const base = replace ? '' : (latest.current.value || '').trimEnd();
    let heard = false, failed = false;
    r.onresult = (e) => {
      // continuous=false gives one growing result; reading the last one also avoids
      // the repeated text some Android versions put in earlier entries
      const text = (e.results[e.results.length - 1]?.[0]?.transcript || '').trim();
      if (!text) return;
      heard = true;
      let next = base ? `${base} ${text}` : text;
      if (maxLength) next = next.slice(0, maxLength);
      latest.current.onChange(next);
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      failed = true;
      setMessage(ERRORS[e.error] || 'voice.failed');
    };
    r.onend = () => {
      if (rec.current === r) rec.current = null;
      if (active === rec && !rec.current) active = null;
      if (!heard && !failed && !r.quiet) setMessage('voice.noSpeech');
      setStatus('idle');
    };

    try {
      r.start();
    } catch {
      setMessage('voice.failed');
      return;
    }
    rec.current = r;
    active = rec;
    setMessage('');
    setStatus('listening');
  }, [lang, maxLength, replace]);

  const toggle = useCallback(() => {
    if (status === 'listening') { rec.current?.stop(); return; }
    setMessage('');
    if (localStorage.getItem(CONSENT_KEY) === '1') start();
    else setStatus('consent');
  }, [status, start]);

  const accept = useCallback(() => {
    localStorage.setItem(CONSENT_KEY, '1');
    start();
  }, [start]);

  const cancel = useCallback(() => setStatus('idle'), []);

  /** Stop at once and drop anything not yet written (e.g. the question was just sent). */
  const abort = useCallback(() => {
    const r = rec.current;
    if (r) { r.quiet = true; r.onresult = null; r.abort(); }
    setStatus(s => (s === 'consent' ? 'idle' : s));
  }, []);

  return {
    supported: !!getRecognition(),
    listening: status === 'listening',
    asking: status === 'consent',
    message, toggle, accept, cancel, abort,
  };
}
