import React, { useState, useEffect, useRef, useMemo } from 'react';
import useRevealOnPhone from '../hooks/useRevealOnPhone';
import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, Target, BarChart2, Info, Award, CloudRain } from 'lucide-react';
import { Chart, LineElement, PointElement, LineController, CategoryScale, LinearScale, Tooltip, Legend } from 'chart.js';
import { getDistrictYieldOptions, getDistrictCrops, getDistrictForecast } from '../api';
import { useI18n } from '../i18n';
import { stateLabel } from '../i18n/states';
import { loadProfile, profileCrops } from '../profile';
import { downKey } from '../offline';
import { SavedNote } from '../components/Offline';

Chart.register(LineElement, PointElement, LineController, CategoryScale, LinearScale, Tooltip, Legend);

const HA_PER_ACRE = 0.404686;
const Q_PER_TONNE = 10;
const card = { background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' };
const label = 'text-[11px] font-bold uppercase tracking-widest font-display';

function stored(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function remember(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

/** The profile's land in the given unit ('' if none). */
function landIn(profile, unit) {
  const v = Number(profile?.land);
  if (!(v > 0)) return '';
  const ha = profile.unit === 'acre' ? v * HA_PER_ACRE : v;
  return Math.round((unit === 'acre' ? ha / HA_PER_ACRE : ha) * 100) / 100;
}

export default function DistrictYield() {
  const { t, lang, num } = useI18n();
  const [states, setStates] = useState(null);
  const [state, setState] = useState(() => stored('dy.state'));
  const [district, setDistrict] = useState(() => stored('dy.district'));
  const [combos, setCombos] = useState([]);
  const [combo, setCombo] = useState(null);          // { crop, season }
  const [areaUnit, setAreaUnit] = useState(() => stored('dy.unit') || 'acre');
  const [area, setArea] = useState(() => landIn(loadProfile(), stored('dy.unit') || 'acre'));
  const [result, setResult] = useState(null);
  const [savedAt, setSavedAt] = useState(null);     // set when the forecast came from this phone
  const revealRef = useRevealOnPhone(result);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const chartRef = useRef(null);
  const chartInst = useRef(null);

  const fail = err => {
    const d = err?.response?.data?.detail;
    setError(typeof d === 'string' ? d : t(downKey()));
  };

  useEffect(() => {
    getDistrictYieldOptions().then(r => setStates(r.data.states)).catch(fail);
  }, []);

  // Districts for the chosen state; drop a remembered district that no longer fits
  const districts = useMemo(() => (states && state ? states[state] || [] : []), [states, state]);
  useEffect(() => {
    if (states && district && !districts.includes(district)) setDistrict('');
  }, [states, districts, district]);

  // Crop/season options for the district
  useEffect(() => {
    setCombos([]); setCombo(null); setResult(null);
    if (!state || !district || !districts.includes(district)) return;
    remember('dy.state', state); remember('dy.district', district);
    let stale = false;                      // a later district choice replaces this one
    getDistrictCrops({ state, district })
      .then(r => {
        if (stale) return;
        const opts = r.data.options;
        setCombos(opts);
        const last = stored('dy.combo');
        const keep = opts.find(o => `${o.crop}|${o.season}` === last);
        // otherwise the first of the farmer's own crops grown here
        const own = profileCrops(loadProfile()).map(c => opts.find(o => o.crop === c.dy)).find(Boolean);
        setCombo(keep || own || opts[0] || null);
      })
      .catch(err => { if (!stale) fail(err); });
    return () => { stale = true; };
  }, [state, district, districts]);

  // Forecast for the chosen crop/season
  useEffect(() => {
    if (!combo) return;
    remember('dy.combo', `${combo.crop}|${combo.season}`);
    let stale = false;                      // a later crop choice replaces this one
    setLoading(true); setError(''); setResult(null);
    getDistrictForecast({ state, district, crop: combo.crop, season: combo.season })
      .then(r => { if (!stale) { setResult(r.data); setSavedAt(r.savedAt || null); } })
      .catch(err => { if (!stale) { setResult(null); fail(err); } })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [combo]);

  const cropName = k => t(`districtYield.crops.${k}`);
  const seasonName = s => t(`districtYield.seasons.${s}`);
  const fmt = (v, d = 2) => num(v, { maximumFractionDigits: d });
  const qPerAcre = tha => tha * Q_PER_TONNE * HA_PER_ACRE;

  // Chart: district history, state and India averages, and the forecast with its range
  useEffect(() => {
    if (chartInst.current) { chartInst.current.destroy(); chartInst.current = null; }
    if (!result || !chartRef.current) return;
    const fc = result.forecast;
    const years = [...result.history.map(h => h.year), fc.year];
    const first = years[0];
    const allYears = Array.from({ length: fc.year - first + 1 }, (_, i) => first + i);
    const byYear = list => Object.fromEntries(list.map(p => [p.year, p.yield]));
    const dist = byYear(result.history), st = byYear(result.state_history), nat = byYear(result.national_history);
    const yl = y => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const grid = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    const tick = { color: dark ? '#9ab89a' : '#64748b', font: { size: 11 } };
    const at = (m, y) => (y in m ? m[y] : null);
    chartInst.current = new Chart(chartRef.current, {
      type: 'line',
      data: {
        labels: allYears.map(yl),
        datasets: [
          { label: t('districtYield.chart.district'), data: allYears.map(y => at(dist, y)), borderColor: '#2563eb',
            backgroundColor: '#2563eb', borderWidth: 2, pointRadius: 2.5, tension: 0.25, spanGaps: true },
          { label: t('districtYield.chart.state'), data: allYears.map(y => (y < fc.year ? at(st, y) : null)), borderColor: '#16a34a',
            backgroundColor: '#16a34a', borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, tension: 0.25, spanGaps: true },
          { label: t('districtYield.chart.india'), data: allYears.map(y => (y < fc.year ? at(nat, y) : null)), borderColor: dark ? '#9ca3af' : '#6b7280',
            backgroundColor: dark ? '#9ca3af' : '#6b7280', borderWidth: 1.5, borderDash: [2, 3], pointRadius: 0, tension: 0.25, spanGaps: true },
          { label: t('districtYield.chart.forecast'), data: allYears.map(y => (y === fc.year ? fc.yield : null)), borderColor: '#f59e0b',
            backgroundColor: '#f59e0b', pointRadius: 7, pointHoverRadius: 8, showLine: false },
          { label: t('districtYield.chart.range'), data: allYears.map(y => (y === fc.year ? fc.low : null)), borderColor: '#f59e0b',
            backgroundColor: '#f59e0b', pointStyle: 'line', pointRadius: 10, pointBorderWidth: 2, showLine: false },
          { label: t('districtYield.chart.range'), data: allYears.map(y => (y === fc.year ? fc.high : null)), borderColor: '#f59e0b',
            backgroundColor: '#f59e0b', pointStyle: 'line', pointRadius: 10, pointBorderWidth: 2, showLine: false },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: true, labels: { color: tick.color, boxWidth: 14, font: { size: 11 }, filter: (it, data) => data.datasets.findIndex(d => d.label === it.text) === it.datasetIndex } },
          tooltip: { filter: it => it.raw !== null, callbacks: { label: c => `  ${c.dataset.label}: ${num(c.raw, { maximumFractionDigits: 2 })} ${t('districtYield.tha')}` } },
        },
        scales: { x: { grid: { color: grid }, ticks: { ...tick, maxRotation: 0, autoSkipPadding: 12 } },
                  y: { grid: { color: grid }, ticks: tick, title: { display: true, text: t('districtYield.tha'), color: tick.color } } },
      },
    });
  }, [result, t, num]);
  useEffect(() => () => { if (chartInst.current) chartInst.current.destroy(); }, []);

  const areaHa = area > 0 ? (areaUnit === 'acre' ? area * HA_PER_ACRE : +area) : 0;
  const fc = result?.forecast;
  const rain = result?.rainfall;
  const cmp = result?.comparison;
  const cmpRows = cmp ? [
    { key: 'district', name: result.district, v: cmp.district, color: '#2563eb' },
    { key: 'state', name: stateLabel(result.state, lang), v: cmp.state, color: '#16a34a' },
    { key: 'india', name: t('districtYield.india'), v: cmp.india, color: '#6b7280' },
  ].filter(r => r.v) : [];
  const cmpMax = Math.max(...cmpRows.map(r => r.v), 0.0001);
  const sortedStates = states ? Object.keys(states).sort((a, b) => stateLabel(a, lang).localeCompare(stateLabel(b, lang), lang)) : [];

  return (
    <div>
      {/* Pickers */}
      <motion.div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <p className={`${label} mb-4 flex items-center gap-1.5`} style={{ color: 'var(--text-3)' }}><MapPin size={13} />{t('districtYield.whereTitle')}</p>
        <div className="grid grid-cols-2 gap-4 mb-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="dy-state" className="text-[12px] font-semibold" style={{ color: 'var(--text-2)' }}>{t('districtYield.state')}</label>
            <select id="dy-state" value={state} disabled={!states} onChange={e => { setState(e.target.value); setDistrict(''); }}>
              <option value="">{states ? t('districtYield.pickState') : t('districtYield.loading')}</option>
              {sortedStates.map(s => <option key={s} value={s}>{stateLabel(s, lang)}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="dy-district" className="text-[12px] font-semibold" style={{ color: 'var(--text-2)' }}>{t('districtYield.district')}</label>
            <select id="dy-district" value={district} disabled={!districts.length} onChange={e => setDistrict(e.target.value)}>
              <option value="">{t('districtYield.pickDistrict')}</option>
              {districts.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        </div>

        {combos.length > 0 && (
          <>
            <p className={`${label} mb-3`} style={{ color: 'var(--text-3)' }}>{t('districtYield.cropTitle')}</p>
            <div className="flex gap-1.5 flex-wrap mb-5">
              {combos.map(o => {
                const active = combo && o.crop === combo.crop && o.season === combo.season;
                return (
                  <button key={`${o.crop}|${o.season}`} type="button" aria-pressed={active}
                    onClick={() => setCombo({ crop: o.crop, season: o.season })}
                    className="px-3 py-1 text-[12px] border rounded-full cursor-pointer transition-all duration-200"
                    style={active ? { borderColor: '#2563eb', background: '#2563eb', color: '#fff', fontWeight: 600 }
                      : { borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                    {cropName(o.crop)} · {seasonName(o.season)}
                  </button>
                );
              })}
            </div>
          </>
        )}
        {state && district && combos.length === 0 && !error && (
          <p className="text-[13px] mb-4" style={{ color: 'var(--text-3)' }}>{t('districtYield.loading')}</p>
        )}

        <div className="flex items-end gap-3 flex-wrap">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="dy-area" className="text-[12px] font-semibold" style={{ color: 'var(--text-2)' }}>{t('districtYield.areaLabel')}</label>
            <input id="dy-area" type="number" min="0" step="0.1" value={area} placeholder={t('districtYield.areaPlaceholder')}
              onChange={e => setArea(e.target.value === '' ? '' : Math.max(0, parseFloat(e.target.value) || 0))} className="w-[160px]" />
          </div>
          <select aria-label={t('districtYield.areaUnit')} value={areaUnit} onChange={e => { setAreaUnit(e.target.value); remember('dy.unit', e.target.value); }}>
            <option value="acre">{t('districtYield.acre')}</option>
            <option value="ha">{t('districtYield.hectare')}</option>
          </select>
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm p-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">{error}</p>
        )}
        {!state && !error && (
          <p className="mt-4 text-[13px] p-3 rounded-[10px] border-l-4 border-blue-500" style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
            {t('districtYield.prompt')}
          </p>
        )}
        {loading && (
          <p className="mt-4 text-[13px] flex items-center gap-2" style={{ color: 'var(--text-2)' }}>
            <span className="spinner" style={{ borderTopColor: '#2563eb' }} />{t('districtYield.computing')}
          </p>
        )}
      </motion.div>

      <AnimatePresence mode="wait">
        {result && fc && (
          <motion.div ref={revealRef} key={`${result.district}-${result.crop}-${result.season}`} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {/* a new object makes the forecast load again */}
            <SavedNote at={savedAt} onRefresh={() => setCombo(c => (c ? { ...c } : c))} className="mb-4" />
            <div className="grid grid-cols-2 gap-4 mb-4">
              {/* Forecast */}
              <div className="rounded-[22px] p-5 sm:p-7 border" style={card}>
                <p className={`${label} mb-2 flex items-center gap-1.5`} style={{ color: 'var(--text-3)' }}><Target size={13} />
                  {t('districtYield.forecastTitle', { year: fc.label })}
                </p>
                <p className="text-[13px] mb-3" style={{ color: 'var(--text-2)' }}>
                  {cropName(result.crop)} · {seasonName(result.season)} · {result.district}, {stateLabel(result.state, lang)}
                </p>
                <div className="font-display font-extrabold text-5xl mb-1" style={{ color: '#2563eb', letterSpacing: '-0.03em' }}>
                  {fmt(fc.yield)} <span className="text-lg font-semibold" style={{ color: 'var(--text-3)' }}>{t('districtYield.tha')}</span>
                </div>
                <div className="text-[14px] font-semibold mb-3" style={{ color: 'var(--text-1)' }}>
                  ≈ {fmt(qPerAcre(fc.yield), 1)} {t('districtYield.qPerAcre')}
                </div>
                <div className="text-[13px] p-3 rounded-xl mb-2" style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                  {t('districtYield.range', { low: fmt(fc.low), high: fmt(fc.high), lowQ: fmt(qPerAcre(fc.low), 1), highQ: fmt(qPerAcre(fc.high), 1) })}
                </div>
                <div className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                  {t('districtYield.recentAvg', { value: fmt(fc.recent_avg), last: result.last_reported_label })}
                </div>
                {areaHa > 0 && (
                  <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
                    <p className={`${label} mb-1`} style={{ color: 'var(--text-3)' }}>{t('districtYield.harvestTitle')}</p>
                    <div className="font-display font-bold text-2xl" style={{ color: 'var(--text-1)' }}>
                      ≈ {fmt(fc.yield * areaHa * Q_PER_TONNE, 1)} {t('districtYield.quintals')}
                    </div>
                    <div className="text-[12px]" style={{ color: 'var(--text-2)' }}>
                      {t('districtYield.harvestRange', {
                        low: fmt(fc.low * areaHa * Q_PER_TONNE, 1), high: fmt(fc.high * areaHa * Q_PER_TONNE, 1),
                        area: fmt(+area, 2), unit: areaUnit === 'acre' ? t('districtYield.acre') : t('districtYield.hectare'),
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Comparison */}
              <div className="rounded-[22px] p-5 sm:p-7 border" style={card}>
                <p className={`${label} mb-1 flex items-center gap-1.5`} style={{ color: 'var(--text-3)' }}><BarChart2 size={13} />{t('districtYield.compareTitle')}</p>
                <p className="text-[12px] mb-4" style={{ color: 'var(--text-3)' }}>{t('districtYield.compareSub', { from: cmp.from_label, to: cmp.to_label })}</p>
                <div className="flex flex-col gap-3 mb-4">
                  {cmpRows.map(r => (
                    <div key={r.key}>
                      <div className="flex justify-between text-[13px] mb-1">
                        <span style={{ color: 'var(--text-1)' }}>{r.name}</span>
                        <span className="font-bold tabular-nums" style={{ color: r.color }}>{fmt(r.v)} {t('districtYield.tha')}</span>
                      </div>
                      <div className="h-2 rounded-full" style={{ background: 'var(--bg-muted)' }}>
                        <motion.div className="h-2 rounded-full" style={{ background: r.color }}
                          initial={{ width: 0 }} animate={{ width: `${(r.v / cmpMax) * 100}%` }} transition={{ duration: 0.6 }} />
                      </div>
                    </div>
                  ))}
                </div>
                {cmp.rank && (
                  <div className="flex items-start gap-2 text-[13px] p-3 rounded-xl" style={{ background: 'rgba(37,99,235,0.07)', color: 'var(--text-1)' }}>
                    <Award size={16} color="#2563eb" className="flex-shrink-0 mt-0.5" />
                    <span>{t('districtYield.rank', { rank: cmp.rank, total: cmp.districts, state: stateLabel(result.state, lang), crop: cropName(result.crop) })}</span>
                  </div>
                )}
                {cmp.district && cmp.state && (
                  <p className="text-[12px] mt-3" style={{ color: 'var(--text-2)' }}>
                    {cmp.district >= cmp.state
                      ? t('districtYield.aboveState', { pct: fmt(((cmp.district - cmp.state) / cmp.state) * 100, 0) })
                      : t('districtYield.belowState', { pct: fmt(((cmp.state - cmp.district) / cmp.state) * 100, 0) })}
                  </p>
                )}
              </div>
            </div>

            {/* Rainfall and yield */}
            {rain && (
              <div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card}>
                <p className={`${label} mb-3 flex items-center gap-1.5`} style={{ color: 'var(--text-3)' }}><CloudRain size={13} />{t('districtYield.rainTitle')}</p>
                <p className="text-[13px] mb-3" style={{ color: 'var(--text-2)' }}>
                  {t('districtYield.rainNormal', { season: seasonName(result.season), mm: num(rain.normal_mm) })}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {['dry', 'wet'].map(k => {
                    const g = rain[k];
                    const known = g && g.avg_change_pct !== null && g.avg_change_pct !== undefined;
                    const up = known && g.avg_change_pct >= 0;
                    return (
                      <div key={k} className="p-3 rounded-xl text-[13px]" style={{ background: 'var(--bg-muted)', color: 'var(--text-1)' }}>
                        <div className="font-semibold mb-1">{t(`districtYield.rain.${k}.title`)}</div>
                        <div style={{ color: 'var(--text-2)' }}>
                          {known
                            ? t(up ? 'districtYield.rainHigher' : 'districtYield.rainLower', { n: g.seasons, pct: fmt(Math.abs(g.avg_change_pct), 0) })
                            : t('districtYield.rainTooFew', { n: g ? g.seasons : 0 })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Trend chart */}
            <div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card}>
              <p className={`${label} mb-4`} style={{ color: 'var(--text-3)' }}>{t('districtYield.chartTitle')}</p>
              <div style={{ height: 300 }}><canvas ref={chartRef} /></div>
            </div>

            {/* Accuracy */}
            <div className="rounded-[22px] p-5 sm:p-7 border mb-4" style={card}>
              <p className={`${label} mb-3 flex items-center gap-1.5`} style={{ color: 'var(--text-3)' }}><Info size={13} />{t('districtYield.accuracyTitle')}</p>
              <p className="text-[13px] mb-2" style={{ color: 'var(--text-2)' }}>
                {t('districtYield.accuracy', {
                  years: result.model.test_years.join(', '),
                  err: fmt(result.model.model.median_pct_error, 1),
                  within: fmt(result.model.model.within_20pct, 0),
                  base: fmt(result.model.baseline_3yr_avg.median_pct_error, 1),
                })}
              </p>
              <p className="text-[13px] mb-3" style={{ color: 'var(--text-2)' }}>{t('districtYield.noWeather')}</p>
              <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>{t('districtYield.source')}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
