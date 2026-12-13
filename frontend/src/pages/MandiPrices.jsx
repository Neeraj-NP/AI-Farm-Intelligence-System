import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import useRevealOnPhone from '../hooks/useRevealOnPhone';
import { motion, AnimatePresence } from 'framer-motion';
import { IndianRupee, MapPin, TrendingUp, TrendingDown, Minus, Info, CalendarDays } from 'lucide-react';
import { getMandiPrices } from '../api';
import { useI18n } from '../i18n';
import { stateLabel } from '../i18n/states';

// Keys match backend/mandi_data.py COMMODITIES; grouped for the picker
const GROUPS = [
  { key: 'cereals', items: ['wheat', 'paddy', 'rice', 'maize', 'bajra', 'jowar'] },
  { key: 'pulses', items: ['gram', 'arhar', 'moong', 'urad', 'masoor'] },
  { key: 'oilseeds', items: ['mustard', 'soyabean', 'groundnut', 'cotton'] },
  { key: 'vegetables', items: ['potato', 'onion', 'tomato', 'cauliflower', 'cabbage', 'brinjal', 'bhindi', 'green_chilli', 'peas', 'garlic', 'ginger'] },
  { key: 'fruits', items: ['banana', 'apple', 'mango', 'coconut'] },
];

// State names exactly as the AGMARKNET feed spells them (backend/mandi_data.py STATES)
const STATES = [
  'Andhra Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Nagaland', 'NCT of Delhi',
  'Odisha', 'Pondicherry', 'Punjab', 'Rajasthan', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const ROWS_SHOWN = 25;
const card = { background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' };
const label = 'text-[11px] font-bold uppercase tracking-widest font-display';

function stored(key, fallback, allowed) {
  try {
    const v = localStorage.getItem(key);
    return v !== null && (!allowed || allowed.includes(v)) ? v : fallback;
  } catch { return fallback; }
}

export default function MandiPrices() {
  const { t, lang, num } = useI18n();
  const [state, setState] = useState(() => stored('mandi.state', '', ['', ...STATES]));
  const [commodity, setCommodity] = useState(() => stored('mandi.commodity', '', GROUPS.flatMap(g => g.items)));
  const [district, setDistrict] = useState('');
  const [data, setData] = useState(null);
  const revealRef = useRevealOnPhone(data);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);

  const stateName = s => (s ? stateLabel(s, lang) : t('mandi.allIndia'));
  const cropName = k => t(`mandi.commodities.${k}`);
  const rupees = v => `₹${num(Math.round(v))}`;
  const perKg = v => t('mandi.perKg', { value: num(v / 100, { maximumFractionDigits: 2 }) });

  // Only the latest request may update the page: a slow answer for an earlier crop
  // must not replace the crop the farmer just picked.
  const latest = useRef(0);
  // Read messages through a ref so switching language does not refetch.
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async (c, s) => {
    if (!c) return;
    const req = ++latest.current;
    const t = tRef.current;
    setLoading(true); setError(''); setDistrict(''); setShowAll(false);
    try {
      const { data: d } = await getMandiPrices({ commodity: c, state: s || undefined });
      if (req !== latest.current) return;
      setData(d);
    } catch (err) {
      if (req !== latest.current) return;
      const status = err.response?.status;
      const msg = err.response?.data?.detail;
      setData(null);
      if (status === 500 && typeof msg === 'string' && msg.includes('DATA_GOV_API_KEY')) setError(t('mandi.keyInvalid'));
      else if (status === 502) setError(t('mandi.unavailable'));
      else setError(typeof msg === 'string' ? msg : t('common.backendDown'));
    } finally { if (req === latest.current) setLoading(false); }
  }, []);

  // Fetch whenever the crop or state changes, and remember the choice
  useEffect(() => {
    try {
      localStorage.setItem('mandi.state', state);
      if (commodity) localStorage.setItem('mandi.commodity', commodity);
    } catch { /* storage unavailable */ }
    load(commodity, state);
  }, [commodity, state, load]);

  const districts = useMemo(
    () => (data ? [...new Set(data.records.map(r => r.district).filter(Boolean))].sort() : []),
    [data],
  );
  const rows = useMemo(
    () => (data ? data.records.filter(r => !district || r.district === district) : []),
    [data, district],
  );
  const top = rows.length ? rows[0].modal_price : 0;
  const shown = showAll ? rows : rows.slice(0, ROWS_SHOWN);
  const s = data?.summary;
  const dateFmt = new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

  const stats = s ? [
    { key: 'highest', value: s.highest, sub: t('mandi.at', { market: s.highest_market, district: s.highest_district }), Icon: TrendingUp, color: '#16a34a' },
    { key: 'typical', value: s.median, sub: t('mandi.middleHint'), Icon: Minus, color: '#ca8a04' },
    { key: 'lowest', value: s.lowest, sub: '', Icon: TrendingDown, color: '#dc2626' },
  ] : [];

  return (
    <div>
      {/* Header */}
      <motion.div className="mb-8" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <div className="flex items-center gap-2 mb-1">
          <IndianRupee size={22} color="#ca8a04" strokeWidth={2} />
          <h1 className="font-display font-extrabold text-[26px] leading-tight sm:text-4xl min-w-0 break-words" style={{ color: 'var(--text-1)', letterSpacing: '-0.03em' }}>{t('mandi.title')}</h1>
        </div>
        <p className="text-[15px] font-light ml-8" style={{ color: 'var(--text-2)' }}>{t('mandi.subtitle')}</p>
      </motion.div>

      {/* Pickers */}
      <motion.div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card}
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center gap-3 mb-5 flex-wrap">
          <label htmlFor="mandi-state" className={`${label} flex items-center gap-1.5`} style={{ color: 'var(--text-3)' }}>
            <MapPin size={13} />{t('mandi.stateLabel')}
          </label>
          <select id="mandi-state" value={state} onChange={e => setState(e.target.value)} className="w-full sm:w-auto sm:min-w-[220px]">
            <option value="">{t('mandi.allIndia')}</option>
            {[...STATES].sort((a, b) => stateName(a).localeCompare(stateName(b), lang)).map(st => (
              <option key={st} value={st}>{stateName(st)}</option>
            ))}
          </select>
        </div>

        <p className={`${label} mb-3`} style={{ color: 'var(--text-3)' }}>{t('mandi.commodityLabel')}</p>
        <div className="flex flex-col gap-3">
          {GROUPS.map(g => (
            <div key={g.key} className="flex flex-col sm:flex-row sm:items-start gap-1.5 sm:gap-3">
              <span className="text-[12px] font-semibold sm:w-[150px] flex-shrink-0 sm:pt-1" style={{ color: 'var(--text-2)' }}>{t(`mandi.groups.${g.key}`)}</span>
              <div className="flex gap-1.5 flex-wrap flex-1">
                {g.items.map(k => {
                  const active = k === commodity;
                  return (
                    <button key={k} type="button" onClick={() => setCommodity(k)} aria-pressed={active}
                      className="px-3 py-1 text-[12px] border rounded-full cursor-pointer transition-all duration-200"
                      style={active
                        ? { borderColor: '#ca8a04', background: '#ca8a04', color: '#fff', fontWeight: 600 }
                        : { borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                      {cropName(k)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {error && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="alert"
            className="mt-4 text-sm p-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">
            {error}
          </motion.p>
        )}
        {!commodity && !error && (
          <p className="mt-4 text-[13px] p-3 rounded-[10px] border-l-4 border-yellow-500"
            style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>{t('mandi.pickPrompt')}</p>
        )}
        {loading && (
          <p className="mt-4 text-[13px] flex items-center gap-2" style={{ color: 'var(--text-2)' }}>
            <span className="spinner" style={{ borderTopColor: '#ca8a04' }} />{t('mandi.loading')}
          </p>
        )}
      </motion.div>

      {/* Results */}
      <AnimatePresence mode="wait">
        {data && !loading && (
          <motion.div ref={revealRef} key={`${data.commodity}-${data.state}`} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            {data.stale && (
              <p className="mb-4 text-[12px] p-3 rounded-[10px] border-l-4 border-orange-500 flex items-start gap-2"
                style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                <Info size={14} className="flex-shrink-0 mt-0.5" />{t('mandi.stale')}
              </p>
            )}
            {data.limited && (
              <p className="mb-4 text-[12px] p-3 rounded-[10px] border-l-4 border-yellow-500 flex items-start gap-2"
                style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                <Info size={14} className="flex-shrink-0 mt-0.5" />{t('mandi.limited')}
              </p>
            )}

            {!s ? (
              <div className="rounded-[22px] p-5 sm:p-7 border mb-4 text-[14px]" style={{ ...card, color: 'var(--text-2)' }}>
                {t('mandi.noData', { crop: cropName(data.commodity), place: stateName(data.state) })}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between flex-wrap gap-2 mb-3 px-1">
                  <h2 className="font-display font-bold text-xl" style={{ color: 'var(--text-1)' }}>
                    {cropName(data.commodity)} · {stateName(data.state)}
                  </h2>
                  <span className="text-[12px] flex items-center gap-1.5" style={{ color: 'var(--text-3)' }}>
                    <CalendarDays size={12} />
                    {s.latest_date ? t('mandi.reportedOn', { date: dateFmt.format(new Date(`${s.latest_date}T00:00:00`)) }) : null}
                    {' · '}{t('mandi.marketsCount', { markets: s.markets, reports: s.reports })}
                  </span>
                </div>

                {/* Summary cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-4">
                  {stats.map((st, i) => (
                    <motion.div key={st.key} className="rounded-[22px] p-4 sm:p-6 border" style={card}
                      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07 }}>
                      <div className="flex items-center gap-1.5 mb-2">
                        <st.Icon size={14} color={st.color} />
                        <span className={label} style={{ color: 'var(--text-3)' }}>{t(`mandi.${st.key}`)}</span>
                      </div>
                      <div className="font-display font-extrabold text-3xl" style={{ color: st.color, letterSpacing: '-0.02em' }}>
                        {rupees(st.value)}
                        <span className="text-[13px] font-medium ml-1" style={{ color: 'var(--text-3)' }}>{t('mandi.perQuintal')}</span>
                      </div>
                      <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-2)' }}>{perKg(st.value)}</div>
                      {st.sub && <div className="text-[12px] mt-2" style={{ color: 'var(--text-3)' }}>{st.sub}</div>}
                    </motion.div>
                  ))}
                </div>

                {/* Table */}
                <div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card}>
                  <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
                    <p className={label} style={{ color: 'var(--text-3)' }}>{t('mandi.tableTitle')}</p>
                    {districts.length > 1 && (
                      <div className="flex items-center gap-2">
                        <label htmlFor="mandi-district" className="text-[12px]" style={{ color: 'var(--text-2)' }}>{t('mandi.districtFilter')}</label>
                        <select id="mandi-district" value={district} onChange={e => { setDistrict(e.target.value); setShowAll(false); }}>
                          <option value="">{t('mandi.allDistricts')}</option>
                          {districts.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px]" style={{ color: 'var(--text-1)' }}>
                      <thead>
                        <tr className="text-left" style={{ color: 'var(--text-3)' }}>
                          <th className="py-2 pr-3 font-semibold">{t('mandi.cols.market')}</th>
                          <th className="hidden sm:table-cell py-2 pr-3 font-semibold">{t('mandi.cols.variety')}</th>
                          <th className="hidden sm:table-cell py-2 pr-3 font-semibold text-right">{t('mandi.cols.min')}</th>
                          <th className="hidden sm:table-cell py-2 pr-3 font-semibold text-right">{t('mandi.cols.max')}</th>
                          <th className="py-2 font-semibold text-right sm:text-left sm:w-[34%]">{t('mandi.cols.modal')} <span className="font-normal">({t('mandi.perQuintal')})</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((r, i) => (
                          <tr key={`${r.state}|${r.district}|${r.market}|${r.variety}|${r.grade}|${i}`} className="border-t" style={{ borderColor: 'var(--border)' }}>
                            <td className="py-2 pr-3">
                              <div className="font-semibold">{r.market}</div>
                              <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>{r.district}{data.state ? '' : `, ${stateName(r.state)}`}</div>
                              <div className="sm:hidden text-[11px] mt-0.5" style={{ color: 'var(--text-2)' }}>{r.variety}{r.grade ? ` · ${r.grade}` : ''} · {t('mandi.rangeShort', { min: rupees(r.min_price), max: rupees(r.max_price) })}</div>
                            </td>
                            <td className="hidden sm:table-cell py-2 pr-3" style={{ color: 'var(--text-2)' }}>
                              {r.variety}{r.grade ? <span className="text-[11px]" style={{ color: 'var(--text-3)' }}> · {r.grade}</span> : null}
                            </td>
                            <td className="hidden sm:table-cell py-2 pr-3 text-right tabular-nums" style={{ color: 'var(--text-2)' }}>{rupees(r.min_price)}</td>
                            <td className="hidden sm:table-cell py-2 pr-3 text-right tabular-nums" style={{ color: 'var(--text-2)' }}>{rupees(r.max_price)}</td>
                            <td className="py-2">
                              <div className="flex items-center justify-end sm:justify-start gap-2">
                                <span className="font-bold tabular-nums w-[72px] text-right flex-shrink-0">{rupees(r.modal_price)}</span>
                                <div className="hidden sm:block flex-1 h-2 rounded-full" style={{ background: 'var(--bg-muted)' }}>
                                  <div className="h-2 rounded-full" style={{
                                    width: `${top ? Math.max(4, (r.modal_price / top) * 100) : 0}%`,
                                    background: i === 0 && !showAll && !district ? '#16a34a' : '#ca8a04', opacity: 0.85,
                                  }} />
                                </div>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {rows.length > ROWS_SHOWN && (
                    <button type="button" onClick={() => setShowAll(v => !v)}
                      className="mt-4 px-4 py-2 text-[13px] font-semibold border rounded-[10px] cursor-pointer"
                      style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                      {showAll ? t('mandi.showLess') : t('mandi.showAll', { count: rows.length })}
                    </button>
                  )}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* How to read */}
      <div className="rounded-[22px] p-5 sm:p-7 border" style={card}>
        <p className={`${label} mb-3`} style={{ color: 'var(--text-3)' }}>{t('mandi.tipsTitle')}</p>
        <ul className="flex flex-col gap-2 mb-4">
          {t('mandi.tips').map((tip, i) => (
            <li key={i} className="text-[13px] p-3 rounded-xl" style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>{tip}</li>
          ))}
        </ul>
        <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>{t('mandi.source')}</p>
      </div>
    </div>
  );
}
