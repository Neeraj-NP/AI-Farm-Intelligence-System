import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageCircle, Send, RotateCcw, MapPin, Info, Wrench } from 'lucide-react';
import { sendChat, getChatStatus } from '../api';
import { useI18n } from '../i18n';
import useVoiceInput from '../hooks/useVoiceInput';
import { MicButton, VoiceNote } from '../components/Voice';
import { useOnline, isOffline } from '../offline';

const HISTORY_KEY = 'chat.messages';
const PLACE_KEY = 'chat.place';
const KEEP = 40;                 // messages remembered on this device
const SEND = 20;                 // recent messages sent with each question (server keeps 20)

const card = { background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' };
const label = 'text-[11px] font-bold uppercase tracking-widest font-display';

function loadHistory() {
  try {
    const m = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(m) ? m.filter(x => x && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string') : [];
  } catch { return []; }
}

export default function KrishiMitra() {
  const { t, lang } = useI18n();
  const [messages, setMessages] = useState(loadHistory);
  const [place, setPlace] = useState(() => localStorage.getItem(PLACE_KEY) || '');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState(null);   // null = checking (or no connection)
  const online = useOnline();
  const endRef = useRef(null);
  const askVoice = useVoiceInput({ value: input, onChange: setInput, lang, maxLength: 2000 });
  const placeVoice = useVoiceInput({ value: place, onChange: setPlace, lang, maxLength: 120 });

  // Ask the server whether chat is set up; again when the connection comes back
  useEffect(() => {
    if (!online) return;
    getChatStatus().then(r => setAvailable(!!r.data.available))
      .catch(err => setAvailable(!err.response && isOffline() ? null : false));
  }, [online]);
  useEffect(() => { localStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-KEEP))); }, [messages]);
  useEffect(() => { localStorage.setItem(PLACE_KEY, place); }, [place]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' }); }, [messages, loading]);

  const ask = async (text) => {
    const q = text.trim();
    if (!q || loading) return;
    askVoice.abort();
    const next = [...messages, { role: 'user', content: q }].slice(-KEEP);
    setMessages(next); setInput(''); setError(''); setLoading(true);
    try {
      const history = next.slice(-SEND).map(({ role, content }) => ({ role, content }));
      const { data } = await sendChat({ messages: history, lang, place: place.trim() });
      setMessages(m => [...m, { role: 'assistant', content: data.reply, tools: data.tools_used }].slice(-KEEP));
    } catch (err) {
      const s = err.response?.status;
      if (s === 503) { setAvailable(false); setError(t('chat.unavailable')); }
      else if (!err.response && isOffline()) setError(t('common.offline'));
      else setError(s === 429 ? t('chat.busy') : t('chat.error'));
      setMessages(m => m.slice(0, -1));       // let them edit and resend the question
      setInput(q);
    } finally { setLoading(false); }
  };

  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); }
  };
  const clear = () => { setMessages([]); setError(''); };
  const suggestions = t('chat.suggestions');
  const off = available === false && online;

  return (
    <div>
      {/* Header */}
      <motion.div className="mb-6" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <div className="flex items-center gap-2 mb-1">
          <MessageCircle size={22} color="#15803d" strokeWidth={2} />
          <h1 className="font-display font-extrabold text-[26px] leading-tight sm:text-4xl min-w-0 break-words" style={{ color: 'var(--text-1)', letterSpacing: '-0.03em' }}>{t('chat.title')}</h1>
        </div>
        <p className="text-[15px] font-light ml-8" style={{ color: 'var(--text-2)' }}>{t('chat.subtitle')}</p>
      </motion.div>

      <div className="max-w-[820px] mx-auto">
        {!online && (
          <div role="status" className="rounded-[14px] p-4 mb-4 border-l-4 border-amber-500 bg-amber-50 text-amber-800 text-sm">
            {t('chat.offline')}
          </div>
        )}
        {off && (
          <div role="alert" className="rounded-[14px] p-4 mb-4 border-l-4 border-amber-500 bg-amber-50 text-amber-800 text-sm">
            <strong>{t('chat.unavailable')}</strong> {t('chat.unavailableHint')}
          </div>
        )}

        {/* Place */}
        <div className="rounded-[18px] p-4 mb-4 border flex flex-col sm:flex-row sm:items-center gap-2" style={card}>
          <label htmlFor="chat-place" className={`${label} flex items-center gap-1.5 whitespace-nowrap`} style={{ color: 'var(--text-3)' }}>
            <MapPin size={12} />{t('chat.placeLabel')}
          </label>
          <div className="relative flex-1">
            <input id="chat-place" value={place} onChange={e => setPlace(e.target.value)} maxLength={120}
              placeholder={t('chat.placeHint')}
              className={`w-full px-3 py-2 rounded-[10px] border text-sm outline-none ${placeVoice.supported ? 'pr-11' : ''}`}
              style={{ background: 'var(--bg-muted)', borderColor: 'var(--border)', color: 'var(--text-1)' }} />
            <MicButton voice={placeVoice} className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8" />
          </div>
        </div>
        <VoiceNote voice={placeVoice} className="-mt-2 mb-4" />

        {/* Conversation */}
        <div className="rounded-[22px] border p-4 sm:p-6 mb-3 min-h-[320px]" style={card} aria-live="polite">
          {messages.length === 0 && !loading && (
            <div className="text-center py-6">
              <div className="text-5xl mb-3">🌾</div>
              <p className={`${label} mb-3`} style={{ color: 'var(--text-3)' }}>{t('chat.suggestionsTitle')}</p>
              <div className="flex flex-col gap-2 max-w-[520px] mx-auto">
                {suggestions.map(s => (
                  <button key={s} type="button" onClick={() => ask(s)} disabled={off}
                    className="text-left px-4 py-2.5 rounded-[12px] border text-sm cursor-pointer transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <AnimatePresence initial={false}>
            {messages.map((m, i) => (
              <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                className={`flex mb-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className="max-w-[85%]">
                  <div className="text-[11px] mb-1 px-1" style={{ color: 'var(--text-3)', textAlign: m.role === 'user' ? 'right' : 'left' }}>
                    {m.role === 'user' ? t('chat.you') : t('chat.bot')}
                  </div>
                  <div className="px-4 py-3 rounded-[16px] text-[15px] leading-relaxed whitespace-pre-wrap break-words"
                    style={m.role === 'user'
                      ? { background: '#15803d', color: '#fff', borderTopRightRadius: 4 }
                      : { background: 'var(--bg-muted)', color: 'var(--text-1)', borderTopLeftRadius: 4 }}>
                    {m.content}
                  </div>
                  {m.tools?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5 px-1">
                      {m.tools.map(tool => (
                        <span key={tool} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-green-100 text-green-800">
                          <Wrench size={10} />{t(`chat.tools.${tool}`)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {loading && (
            <div className="flex items-center gap-2 text-sm px-1" style={{ color: 'var(--text-3)' }}>
              <span className="spinner" />{t('chat.thinking')}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && !off && (
          <p role="alert" className="mb-3 text-sm p-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">{error}</p>
        )}

        <VoiceNote voice={askVoice} className="mb-2" />

        {/* Input */}
        <form className="flex gap-2 items-end" onSubmit={e => { e.preventDefault(); ask(input); }}>
          <div className="relative flex-1 min-w-0">
            <textarea value={input} onChange={e => setInput(e.target.value)} onKeyDown={onKey} rows={2} maxLength={2000}
              placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')} disabled={off}
              className={`block w-full px-4 py-3 rounded-[14px] border text-[15px] outline-none resize-none disabled:opacity-50 ${askVoice.supported ? 'pr-12' : ''}`}
              style={{ background: 'var(--bg-card)', borderColor: 'var(--border)', color: 'var(--text-1)' }} />
            <MicButton voice={askVoice} disabled={off || loading} className="absolute right-1.5 bottom-1.5 h-10 w-10" />
          </div>
          <motion.button type="submit" whileTap={{ scale: 0.96 }} disabled={loading || !input.trim() || off} aria-label={t('chat.send')}
            className="h-12 px-4 min-[400px]:px-5 flex items-center gap-2 rounded-[14px] text-sm font-semibold text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: '#15803d' }}>
            <Send size={15} /><span className="hidden min-[400px]:inline">{t('chat.send')}</span>
          </motion.button>
          {messages.length > 0 && (
            <button type="button" onClick={clear} title={t('chat.clear')} aria-label={t('chat.clear')}
              className="h-12 w-12 flex items-center justify-center rounded-[14px] border cursor-pointer"
              style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
              <RotateCcw size={15} />
            </button>
          )}
        </form>

        <p className="mt-3 text-[12px] flex gap-1.5 items-start" style={{ color: 'var(--text-3)' }}>
          <Info size={13} className="shrink-0 mt-0.5" />{t('chat.disclaimer')}
        </p>
      </div>
    </div>
  );
}
