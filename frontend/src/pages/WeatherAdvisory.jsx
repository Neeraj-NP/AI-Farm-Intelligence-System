import React, { useState, useRef, useEffect, useCallback } from 'react';
import useRevealOnPhone from '../hooks/useRevealOnPhone';
import { motion, AnimatePresence, useInView } from 'framer-motion';
import { Search, Cloud, Thermometer, Droplets, Wind, MapPin, CalendarDays, Umbrella } from 'lucide-react';
import { getWeather } from '../api';
import { useI18n } from '../i18n';
import useVoiceInput from '../hooks/useVoiceInput';
import { MicButton, VoiceNote } from '../components/Voice';
import { loadProfile } from '../profile';
import { downKey } from '../offline';
import { SavedNote } from '../components/Offline';

// Icon from OpenWeather's language-independent `condition` (weather[0].main)
const W_ICON = c => ({
  Thunderstorm: '⛈️', Drizzle: '🌦️', Rain: '🌧️', Snow: '❄️', Clear: '☀️', Clouds: '⛅',
  Mist: '🌫️', Fog: '🌫️', Haze: '🌫️', Smoke: '🌫️', Dust: '🌫️', Sand: '🌫️',
}[c] || '🌤️');

const A_ICON = {
  storm: '⛈️', rain: '💧', fungal: '🍄', heat: '🌡️', cold: '🧊', frost: '❄️',
  dry: '🏜️', wind: '💨', spray: '🌿', ok: '✅',
};

const CITIES = ['Pune', 'Delhi', 'Lucknow', 'Patna', 'Jaipur', 'Ludhiana', 'Indore', 'Nagpur', 'Nashik', 'Hyderabad', 'Bangalore', 'Kolkata'];
const SEASON_ICONS = ['🌧️', '🌾', '☀️'];

const MEANING = [
  { key: 'temperature', icon: <Thermometer size={16} />, ranges: [['< 10°C', '#3b82f6'], ['10–25°C', '#16a34a'], ['25–35°C', '#d97706'], ['> 35°C', '#dc2626']] },
  { key: 'humidity', icon: <Droplets size={16} />, ranges: [['< 40%', '#d97706'], ['40–70%', '#16a34a'], ['> 70%', '#dc2626']] },
  { key: 'wind', icon: <Wind size={16} />, ranges: [['0–5 m/s', '#16a34a'], ['5–10 m/s', '#d97706'], ['> 10 m/s', '#dc2626']] },
];

const card = { background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' };
const label = 'text-[11px] font-bold uppercase tracking-widest font-display';

function tempContext(temp) {
  if (temp < 10) return { key: 'cold', color: '#3b82f6' };
  if (temp < 25) return { key: 'ideal', color: '#16a34a' };
  if (temp < 35) return { key: 'warm', color: '#d97706' };
  return { key: 'hot', color: '#dc2626' };
}

function AdviceList({ items, delay = 0 }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((adv, i) => (
        <motion.li key={`${adv.type}-${i}`} className="flex items-start gap-2.5 text-[13px] p-3 rounded-xl"
          style={{ background: 'var(--bg-muted)', color: 'var(--text-1)' }}
          initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
          transition={{ delay: delay + i * 0.07 }}>
          <span className="text-lg flex-shrink-0 leading-none mt-0.5" aria-hidden="true">{A_ICON[adv.type] || '✅'}</span>
          <span>{adv.text}</span>
        </motion.li>
      ))}
    </ul>
  );
}

export default function WeatherAdvisory() {
  const { t, lang } = useI18n();
  const [city, setCity] = useState('');
  // English on purpose: the weather service looks places up by their English names
  const cityVoice = useVoiceInput({ value: city, onChange: setCity, lang: 'en', maxLength: 100, replace: true });
  const [query, setQuery] = useState(null);      // last successful-or-attempted location
  const [result, setResult] = useState(null);
  const [savedAt, setSavedAt] = useState(null);     // set when the weather came from this phone
  const revealRef = useRevealOnPhone(result);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const guideRef = useRef(null);
  const inView = useInView(guideRef, { once: true });

  const fetchWeather = useCallback(async (q, name, notFoundKey = 'weather.notFound') => {
    setLoading(true); setError('');
    try {
      const res = await getWeather({ ...q, lang });
      setResult(res.data); setSavedAt(res.savedAt || null); setQuery(q);
    } catch (err) {
      const status = err.response?.status;
      const msg = err.response?.data?.detail;
      setResult(null); setSavedAt(null);
      if (status === 500 && typeof msg === 'string' && msg.includes('OPENWEATHER_API_KEY')) setError(t('weather.keyMissing'));
      else if (status === 404) setError(t(notFoundKey, { name: name || q.city || '' }));
      else setError(typeof msg === 'string' ? msg : t(downKey()));
    } finally { setLoading(false); }
  }, [lang, t]);

  // Open on the farmer's district when they have saved one
  useEffect(() => {
    const d = loadProfile()?.district;
    if (d) { setCity(d); fetchWeather({ city: `${d},IN` }, d, 'weather.profileNotFound'); }
  }, []);

  // Re-fetch in the new language so advice and descriptions match the UI
  useEffect(() => {
    if (query) fetchWeather(query);
  }, [lang]);

  const searchCity = name => {
    const n = name.trim();
    if (n.length >= 2) fetchWeather({ city: n }, n);
  };

  const locateMe = () => {
    if (!navigator.geolocation) { setError(t('weather.geoUnavailable')); return; }
    setLocating(true); setError('');
    navigator.geolocation.getCurrentPosition(
      pos => {
        setLocating(false);
        setCity('');
        fetchWeather({ lat: +pos.coords.latitude.toFixed(4), lon: +pos.coords.longitude.toFixed(4) });
      },
      err => {
        setLocating(false);
        setError(err.code === err.PERMISSION_DENIED ? t('weather.geoDenied') : t('weather.geoUnavailable'));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 },
    );
  };

  const ctx = result ? tempContext(result.temperature) : null;
  const dateFmt = new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' });

  return (
    <div>
      {/* Header */}
      <motion.div className="mb-8" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <div className="flex items-center gap-2 mb-1">
          <Cloud size={22} color="#7c3aed" strokeWidth={2} />
          <h1 className="font-display font-extrabold text-[26px] leading-tight sm:text-4xl min-w-0 break-words" style={{ color: 'var(--text-1)', letterSpacing: '-0.03em' }}>{t('weather.title')}</h1>
        </div>
        <p className="text-[15px] font-light ml-8" style={{ color: 'var(--text-2)' }}>
          {t('weather.subtitle')}
        </p>
      </motion.div>

      {/* Search */}
      <motion.div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card}
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <p className={`${label} mb-4`} style={{ color: 'var(--text-3)' }}>{t('weather.searchTitle')}</p>
        <form className="flex gap-3 flex-wrap" onSubmit={e => { e.preventDefault(); searchCity(city); }}>
          <div className="relative flex-1 min-w-[200px]">
            <input type="text" value={city} onChange={e => setCity(e.target.value)}
              aria-label={t('weather.searchTitle')}
              placeholder={t('weather.placeholder')} className={`w-full ${cityVoice.supported ? '!pr-11' : ''}`} />
            <MicButton voice={cityVoice} className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9" />
          </div>
          <motion.button type="submit" disabled={loading} whileTap={{ scale: 0.97 }}
            className="flex items-center gap-2 px-5 py-2.5 rounded-[10px] font-semibold text-sm text-white cursor-pointer transition-all duration-200 whitespace-nowrap flex-shrink-0"
            style={{ background: '#15803d', minHeight: 42 }}>
            {loading ? <><span className="spinner" />{t('weather.fetching')}</> : <><Search size={14} />{t('weather.submit')}</>}
          </motion.button>
          <button type="button" onClick={locateMe} disabled={locating || loading}
            className="flex items-center gap-2 px-4 py-2.5 rounded-[10px] font-semibold text-sm border cursor-pointer transition-all duration-200 whitespace-nowrap flex-shrink-0"
            style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)', minHeight: 42 }}>
            <MapPin size={14} />{locating ? t('weather.locating') : t('weather.useLocation')}
          </button>
        </form>
        <VoiceNote voice={cityVoice} className="mt-3" />
        <div className="flex gap-1.5 flex-wrap mt-3">
          {CITIES.map(c => (
            <button key={c} type="button" onClick={() => { setCity(c); searchCity(c); }}
              className="city-pill px-3 py-1 text-[12px] border rounded-full cursor-pointer transition-all duration-200"
              style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
              {t(`weather.cities.${c}`)}
            </button>
          ))}
        </div>
        {error && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="alert"
            className="mt-3 text-sm p-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">
            {error}
          </motion.p>
        )}
        {!result && !error && (
          <p className="mt-3 text-[12px] p-3 rounded-[10px] border-l-4 border-green-500"
            style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
            {t('weather.keyHint1')}<code>OPENWEATHER_API_KEY</code>{t('weather.keyHint2')}<code>backend/.env</code>{t('weather.keyHint3')}
          </p>
        )}
      </motion.div>

      {/* Results */}
      <AnimatePresence>
        {result && (
          <motion.div ref={revealRef} key="weather" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
            <SavedNote at={savedAt} onRefresh={() => query && fetchWeather(query)} className="mb-4" />
            <div className="grid grid-cols-2 gap-4 mb-4">
              {/* Current conditions */}
              <div className="rounded-[22px] p-5 sm:p-7 border text-center" style={card}>
                <motion.span className="text-7xl block mb-3 leading-none" aria-hidden="true"
                  initial={{ scale: 0 }} animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 250, damping: 18 }}>
                  {W_ICON(result.condition)}
                </motion.span>
                <div className="font-display font-bold text-2xl mb-1" style={{ color: 'var(--text-1)' }}>
                  {result.location}{result.country ? <span className="text-base font-normal" style={{ color: 'var(--text-3)' }}>, {result.country}</span> : null}
                </div>
                <p className="text-[14px] mb-4" style={{ color: 'var(--text-2)' }}>{result.description}</p>

                <div className="flex justify-center gap-5 flex-wrap mb-4">
                  {[
                    { val: `${result.temperature}°C`, lbl: t('weather.temp'), icon: <Thermometer size={13} /> },
                    { val: `${result.humidity}%`, lbl: t('weather.humidity'), icon: <Droplets size={13} /> },
                    { val: `${result.wind_speed} ${t('common.units.ms')}`, lbl: t('weather.wind'), icon: <Wind size={13} /> },
                  ].map(s => (
                    <div key={s.lbl} className="flex flex-col items-center gap-0.5">
                      <span className="font-display font-bold text-xl" style={{ color: 'var(--text-1)' }}>{s.val}</span>
                      <span className="text-[10px] uppercase tracking-widest flex items-center gap-1" style={{ color: 'var(--text-3)' }}>
                        {s.icon}{s.lbl}
                      </span>
                    </div>
                  ))}
                </div>

                <motion.div className="p-2.5 rounded-xl text-[12px]"
                  style={{ background: ctx.color + '15', color: ctx.color, borderLeft: `2px solid ${ctx.color}` }}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>
                  <span className="font-semibold">{t(`weather.tempCtx.${ctx.key}.label`)}</span> · {t(`weather.tempCtx.${ctx.key}.advice`)}
                </motion.div>
              </div>

              {/* Advice for now */}
              <div className="rounded-[22px] p-5 sm:p-7 border" style={card}>
                <p className={`${label} mb-4`} style={{ color: 'var(--text-3)' }}>{t('weather.advisoriesTitle')}</p>
                <AdviceList items={result.advisories} />

                <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
                  <p className={`${label} mb-2`} style={{ color: 'var(--text-3)' }}>{t('weather.todayTitle')}</p>
                  <div className="flex flex-col gap-2">
                    {[
                      result.humidity > 75 ? 'humid' : null,
                      result.wind_speed > 8 ? 'windy' : null,
                      result.temperature > 32 ? 'hot' : null,
                      result.temperature < 12 ? 'cold' : null,
                      'stage',
                    ].filter(Boolean).slice(0, 3).map(k => (
                      <div key={k} className="text-[12px] p-2 rounded-lg" style={{ background: 'rgba(22,163,74,0.06)', color: 'var(--text-2)' }}>
                        {t(`weather.today.${k}`)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* 5-day forecast */}
            <div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card}>
              <div className="flex items-center gap-1.5 mb-4">
                <CalendarDays size={13} color="#7c3aed" />
                <p className={label} style={{ color: 'var(--text-3)' }}>{t('weather.forecastTitle')}</p>
              </div>
              {result.forecast.length === 0 ? (
                <p className="text-[13px]" style={{ color: 'var(--text-3)' }}>{t('weather.noForecast')}</p>
              ) : (
                <>
                  <div className="overflow-x-auto -mx-1 px-1 pb-1"><div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${result.forecast.length}, minmax(76px, 1fr))` }}>
                    {result.forecast.map((d, i) => (
                      <motion.div key={d.date} className="p-3 rounded-2xl text-center border"
                        style={{ background: 'var(--bg-muted)', borderColor: 'var(--border)' }}
                        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
                        <div className="text-[13px] font-semibold capitalize" style={{ color: 'var(--text-1)' }}>{d.day_label}</div>
                        <div className="text-[11px] mb-1" style={{ color: 'var(--text-3)' }}>{dateFmt.format(new Date(`${d.date}T00:00:00`))}</div>
                        <div className="text-3xl leading-none my-2" title={d.description} aria-label={d.description}>{W_ICON(d.condition)}</div>
                        <div className="text-[14px] font-bold" style={{ color: 'var(--text-1)' }}>
                          {Math.round(d.temp_max)}° <span className="font-normal" style={{ color: 'var(--text-3)' }}>/ {Math.round(d.temp_min)}°</span>
                        </div>
                        <div className="flex items-center justify-center gap-1 text-[11px] mt-1.5" style={{ color: d.rain_mm >= 2 ? '#2563eb' : 'var(--text-3)' }}>
                          <Umbrella size={11} />{d.rain_mm} {t('common.units.mm')}
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--text-3)' }}>{t('weather.rainChance', { value: d.rain_chance })}</div>
                        <div className="flex items-center justify-center gap-1 text-[11px] mt-1" style={{ color: 'var(--text-3)' }}>
                          <Wind size={11} />{d.wind_max} {t('common.units.ms')}
                        </div>
                      </motion.div>
                    ))}
                  </div></div>

                  {result.forecast_advisories.length > 0 && (
                    <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
                      <p className={`${label} mb-3`} style={{ color: 'var(--text-3)' }}>{t('weather.forecastAdviceTitle')}</p>
                      <AdviceList items={result.forecast_advisories} delay={0.2} />
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Seasonal farming calendar */}
      <motion.div ref={guideRef} className="rounded-[22px] p-5 sm:p-7 border mb-4"
        style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
        initial={{ opacity: 0, y: 20 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.5 }}>
        <p className={`${label} mb-1`} style={{ color: 'var(--text-3)' }}>{t('weather.seasonsTitle')}</p>
        <p className="text-[12px] mb-4 font-light" style={{ color: 'var(--text-2)' }}>{t('weather.seasonsSub')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {t('weather.seasons').map((s, i) => (
            <motion.div key={s.season} className="p-4 rounded-2xl border"
              style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)' }}
              initial={{ opacity: 0, y: 12 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ delay: i * 0.1 }}>
              <div className="text-2xl mb-2">{SEASON_ICONS[i]}</div>
              <div className="text-[13px] font-bold mb-0.5" style={{ color: 'var(--text-1)' }}>{s.season} <span className="font-normal text-[11px]" style={{ color: 'var(--text-3)' }}>{s.month}</span></div>
              <div className="text-[11px] mb-2 font-medium" style={{ color: '#16a34a' }}>{s.crop}</div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{s.tip}</p>
            </motion.div>
          ))}
        </div>
      </motion.div>

      {/* Weather meaning guide */}
      <motion.div className="rounded-[22px] p-5 sm:p-7 border"
        style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
        initial={{ opacity: 0, y: 20 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.5, delay: 0.15 }}>
        <p className={`${label} mb-4`} style={{ color: 'var(--text-3)' }}>{t('weather.meaningTitle')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          {MEANING.map(wm => {
            const text = t(`weather.meaning.${wm.key}`);
            return (
              <div key={wm.key}>
                <div className="flex items-center gap-1.5 mb-3" style={{ color: 'var(--text-2)' }}>
                  {wm.icon}
                  <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{text.label}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {wm.ranges.map(([range, color], i) => (
                    <div key={range} className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-bold" style={{ color }}>{range}</span>
                      <span className="text-[11px] leading-snug" style={{ color: 'var(--text-2)' }}>{text.ranges[i]}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}
