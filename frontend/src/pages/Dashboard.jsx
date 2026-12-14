import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useInView } from 'framer-motion';
import {
  ArrowRight, Cpu, TrendingUp, Leaf, CloudSun, Zap,
  Activity, BrainCircuit, AlertTriangle, CheckCircle2,
  UserCheck, GraduationCap, Sprout, ChevronRight,
  IndianRupee, MessageCircle,
} from 'lucide-react';
import {
  Chart, RadarController, RadialLinearScale,
  PointElement, LineElement, Filler, Tooltip
} from 'chart.js';
import { checkHealth } from '../api';
import { useI18n, cropLabel } from '../i18n';
import FarmCard from '../components/FarmCard';
import { InstallCard } from '../components/Offline';
import { useOnline } from '../offline';

Chart.register(RadarController, RadialLinearScale, PointElement, LineElement, Filler, Tooltip);

/* ── Data ─────────────────────────────────────────────────── */
const FEATURES = [
  { path: '/crop', Icon: Leaf, color: '#16a34a', bg: '#dcfce7', darkBg: 'rgba(74,222,128,0.1)' },
  { path: '/yield', Icon: TrendingUp, color: '#2563eb', bg: '#dbeafe', darkBg: 'rgba(96,165,250,0.1)' },
  { path: '/disease', Icon: Cpu, color: '#d97706', bg: '#fef3c7', darkBg: 'rgba(251,191,36,0.1)' },
  { path: '/weather', Icon: CloudSun, color: '#7c3aed', bg: '#ede9fe', darkBg: 'rgba(167,139,250,0.1)' },
  { path: '/mandi', Icon: IndianRupee, color: '#ca8a04', bg: '#fef9c3', darkBg: 'rgba(250,204,21,0.1)' },
  { path: '/explain', Icon: BrainCircuit, color: '#0891b2', bg: '#e0f2fe', darkBg: 'rgba(34,211,238,0.1)' },
  { path: '/chat', Icon: MessageCircle, color: '#15803d', bg: '#dcfce7', darkBg: 'rgba(74,222,128,0.1)' },
];

const IMPACT_ICONS = ['🌍', '📉', '🤖', '⚡'];
const PROBLEM_ICONS = ['🌾', '🦠', '☁️', '📊'];
// Same order as FEATURES so each step opens its own page
const HOW_ICONS = ['🌱', '📈', '🍃', '🌤️', '💰', '🧠'];

const WHO_FOR = [
  { Icon: Sprout, color: '#16a34a', bg: '#dcfce7', darkBg: 'rgba(74,222,128,0.1)' },
  { Icon: GraduationCap, color: '#7c3aed', bg: '#ede9fe', darkBg: 'rgba(167,139,250,0.1)' },
  { Icon: UserCheck, color: '#0891b2', bg: '#e0f2fe', darkBg: 'rgba(34,211,238,0.1)' },
];

const IDEAL = {
  nitrogen: { ideal: 80, max: 200 },
  phosphorus: { ideal: 60, max: 200 },
  potassium: { ideal: 60, max: 200 },
  ph: { ideal: 65, max: 14 },
  humidity: { ideal: 75, max: 100 },
  rainfall: { ideal: 60, max: 500 },
};

const PRESETS = [
  { crop: 'rice', values: { nitrogen: 90, phosphorus: 42, potassium: 43, ph: 6.5, humidity: 82, rainfall: 202 } },
  { crop: 'wheat', values: { nitrogen: 20, phosphorus: 50, potassium: 30, ph: 7.0, humidity: 65, rainfall: 90 } },
  { crop: 'coffee', values: { nitrogen: 25, phosphorus: 30, potassium: 30, ph: 6.0, humidity: 80, rainfall: 200 } },
  { crop: 'cotton', values: { nitrogen: 60, phosphorus: 35, potassium: 25, ph: 7.5, humidity: 60, rainfall: 110 } },
  { crop: 'maize', values: { nitrogen: 40, phosphorus: 40, potassium: 40, ph: 6.2, humidity: 70, rainfall: 150 } },
];

function getSoilHealth(vals) {
  const scores = Object.keys(IDEAL).map(k => {
    const pct = (vals[k] / IDEAL[k].max) * 100;
    const diff = Math.abs(pct - IDEAL[k].ideal);
    return Math.max(0, 100 - diff * 1.5);
  });
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  if (avg >= 75) return { key: 'excellent', color: '#16a34a' };
  if (avg >= 55) return { key: 'good', color: '#65a30d' };
  if (avg >= 35) return { key: 'fair', color: '#d97706' };
  return { key: 'poor', color: '#dc2626' };
}

/* ── Animation helpers ────────────────────────────────────── */
const fadeUp = { hidden: { opacity: 0, y: 30 }, show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.4, 0, 0.2, 1] } } };
const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.1 } } };
const stagger2 = { hidden: {}, show: { transition: { staggerChildren: 0.12 } } };

/* ── Scroll-triggered section wrapper ────────────────────── */
function Section({ children, delay = 0 }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '-80px' });
  return (
    <motion.div ref={ref}
      initial={{ opacity: 0, y: 32 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.55, delay, ease: [0.4, 0, 0.2, 1] }}>
      {children}
    </motion.div>
  );
}

/* ── Main component ───────────────────────────────────────── */
export default function Dashboard() {
  const navigate = useNavigate();
  const { t, tOr } = useI18n();
  const featureText = t('dashboard.features');
  const [apiOk, setApiOk] = useState(null);
  const online = useOnline();
  const [soil, setSoil] = useState(PRESETS[0].values);
  const chartRef = useRef(null);
  const chartInst = useRef(null);
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  // Checked again when the connection comes back
  useEffect(() => {
    if (!online) return;
    checkHealth()
      .then(() => setApiOk(true))
      .catch(() => setApiOk(false));
  }, [online]);

  /* radar chart */
  useEffect(() => {
    if (!chartRef.current) return;
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const labels = Object.keys(IDEAL).map(k => t(`features.${k}`));
    const userVals = Object.keys(IDEAL).map(k => Math.round((soil[k] / IDEAL[k].max) * 100));
    const idealVals = Object.keys(IDEAL).map(k => IDEAL[k].ideal);
    const grid = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
    const lbl = dark ? '#9ab89a' : '#64748b';
    if (chartInst.current) chartInst.current.destroy();
    chartInst.current = new Chart(chartRef.current, {
      type: 'radar',
      data: {
        labels, datasets: [
          { label: t('dashboard.yourSoil'), data: userVals, borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,0.12)', borderWidth: 2, pointBackgroundColor: '#16a34a', pointRadius: 4, pointHoverRadius: 6 },
          { label: t('dashboard.idealRange'), data: idealVals, borderColor: dark ? 'rgba(251,191,36,0.5)' : 'rgba(217,119,6,0.4)', backgroundColor: 'rgba(217,119,6,0.04)', borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0 },
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: true,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.raw}%` } } },
        scales: { r: { min: 0, max: 100, ticks: { stepSize: 25, display: false }, grid: { color: grid }, angleLines: { color: grid }, pointLabels: { color: lbl, font: { size: 12, family: "'Krishi Text', 'Noto Sans Devanagari', sans-serif", weight: '500' } } } }
      }
    });
  }, [soil, t]);

  useEffect(() => () => { if (chartInst.current) chartInst.current.destroy(); }, []);

  const health = getSoilHealth(soil);

  return (
    <div>
      {/* ── Hero ── */}
      <motion.div className="text-center py-12 pb-8"
        initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
        <h1 className="font-display font-extrabold text-[1.75rem] min-[380px]:text-[2rem] sm:text-5xl mb-3 break-words leading-[1.05]"
          style={{ color: 'var(--text-1)', letterSpacing: '-0.04em' }}>
          {t('dashboard.heroLine1')}<br /><span style={{ color: '#16a34a' }}>{t('dashboard.heroLine2')}</span>
        </h1>
        <p className="text-base font-light max-w-lg mx-auto mb-6" style={{ color: 'var(--text-2)' }}>
          {t('dashboard.heroSub')}
        </p>
        <div className="flex gap-2 justify-center flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border"
            style={{ background: 'var(--bg-muted)', borderColor: 'var(--border)', color: 'var(--text-2)' }}>
            <span className={`w-1.5 h-1.5 rounded-full ${!online ? 'bg-amber-500' : apiOk === true ? 'bg-green-500 animate-pulse-dot' : apiOk === false ? 'bg-red-500' : 'bg-green-500 animate-pulse-dot'}`} />
            {!online ? t('offline.noInternet') : apiOk === true ? t('dashboard.backendLive') : apiOk === false ? t('dashboard.backendOffline') : t('dashboard.connecting')}
          </span>
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800"><Zap size={11} />{t('dashboard.badgeCrop')}</span>
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800"><Activity size={11} />{t('dashboard.badgeYield')}</span>
        </div>
      </motion.div>

      {/* ── The farmer's own farm ── */}
      <FarmCard />
      <InstallCard />

      {/* ── Impact stats ── */}
      <Section delay={0.1}>
        <div className="rounded-[22px] p-5 sm:p-7 mb-4 border"
          style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-4 font-display" style={{ color: 'var(--text-3)' }}>{t('dashboard.whyTitle')}</p>
          <div className="grid grid-cols-2 gap-6 md:grid-cols-4 mb-5">
            {t('dashboard.impact').map((s, i) => (
              <motion.div key={i} className="text-center"
                initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.08 }}>
                <div className="text-2xl mb-1">{IMPACT_ICONS[i]}</div>
                <div className="font-display font-extrabold text-2xl mb-1" style={{ color: 'var(--text-1)' }}>{s.stat}</div>
                <div className="text-xs leading-snug" style={{ color: 'var(--text-2)' }}>{s.label}</div>
              </motion.div>
            ))}
          </div>
          <p className="text-sm leading-relaxed font-light" style={{ color: 'var(--text-2)' }}>
            {t('dashboard.whyBody1')}<strong style={{ color: 'var(--text-1)', fontWeight: 600 }}>{t('dashboard.whyBodyStrong')}</strong>{t('dashboard.whyBody2')}
          </p>
        </div>
      </Section>

      {/* ── Problems we solve ── */}
      <Section delay={0}>
        <div className="mb-4">
          <div className="flex items-center gap-2 mb-1">
            <AlertTriangle size={14} color="#d97706" />
            <p className="text-xs font-bold uppercase tracking-widest font-display" style={{ color: 'var(--text-3)' }}>{t('dashboard.problemsTitle')}</p>
          </div>
          <p className="text-sm mb-5 font-light" style={{ color: 'var(--text-2)' }}>
            {t('dashboard.problemsSub')}
          </p>
          <motion.div className="grid grid-cols-2 gap-4" variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-60px' }}>
            {t('dashboard.problems').map((p, i) => (
              <motion.div key={i} variants={fadeUp}
                className="rounded-[22px] p-4 sm:p-6 border relative overflow-hidden"
                style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}>
                {/* top accent line */}
                <div className="absolute top-0 left-0 right-0 h-0.5 rounded-t-[22px]" style={{ background: 'linear-gradient(90deg,#16a34a,transparent)' }} />
                <div className="text-2xl mb-3">{PROBLEM_ICONS[i]}</div>
                <h3 className="font-display font-bold text-base mb-3" style={{ color: 'var(--text-1)', letterSpacing: '-0.02em' }}>{p.title}</h3>
                {/* Problem */}
                <div className="flex gap-2 mb-2 p-3 rounded-xl" style={{ background: 'rgba(239,68,68,0.06)' }}>
                  <span className="text-red-500 flex-shrink-0 mt-0.5"><AlertTriangle size={13} /></span>
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{p.problem}</p>
                </div>
                {/* Solution */}
                <div className="flex gap-2 p-3 rounded-xl" style={{ background: 'rgba(22,163,74,0.07)' }}>
                  <span className="text-green-600 flex-shrink-0 mt-0.5"><CheckCircle2 size={13} /></span>
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{p.solution}</p>
                </div>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </Section>

      {/* ── How to use ── */}
      <Section delay={0}>
        <div className="rounded-[22px] p-5 sm:p-7 mb-4 border"
          style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-1 font-display" style={{ color: 'var(--text-3)' }}>{t('dashboard.howTitle')}</p>
          <p className="text-sm mb-6 font-light" style={{ color: 'var(--text-2)' }}>
            {t('dashboard.howSub')}
          </p>
          <div className="flex flex-col gap-3">
            {t('dashboard.howTo').map((h, i) => (
              <motion.div key={i}
                className="flex gap-4 p-4 rounded-2xl border cursor-pointer group transition-all duration-200"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)' }}
                initial={{ opacity: 0, x: -20 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ delay: i * 0.08, duration: 0.4 }}
                whileHover={{ x: 4, borderColor: '#16a34a', background: 'rgba(22,163,74,0.04)' }}
                onClick={() => navigate(FEATURES[i]?.path || '/')}>
                {/* Step number */}
                <div className="flex-shrink-0 w-10 h-10 rounded-xl flex items-center justify-center font-display font-extrabold text-sm"
                  style={{ background: 'rgba(22,163,74,0.12)', color: '#16a34a' }}>
                  {String(i + 1).padStart(2, '0')}
                </div>
                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-lg leading-none">{HOW_ICONS[i]}</span>
                    <span className="font-display font-bold text-[14px]" style={{ color: 'var(--text-1)', letterSpacing: '-0.01em' }}>{h.title}</span>
                  </div>
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{h.desc}</p>
                </div>
                {/* Arrow */}
                <div className="flex-shrink-0 self-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                  <ChevronRight size={16} color="#16a34a" />
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </Section>

      {/* ── Who is it for ── */}
      <Section delay={0}>
        <div className="mb-4">
          <p className="text-xs font-bold uppercase tracking-widest mb-1 font-display" style={{ color: 'var(--text-3)' }}>{t('dashboard.whoTitle')}</p>
          <p className="text-sm mb-5 font-light" style={{ color: 'var(--text-2)' }}>{t('dashboard.whoSub')}</p>
          <motion.div className="grid grid-cols-1 sm:grid-cols-3 gap-4" variants={stagger2} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-60px' }}>
            {t('dashboard.whoFor').map((wt, i) => { const w = { ...WHO_FOR[i], ...wt }; return (
              <motion.div key={i} variants={fadeUp}
                className="rounded-[22px] p-4 sm:p-6 border flex flex-col gap-3"
                style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}>
                <div className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{ background: isDark ? w.darkBg : w.bg }}>
                  <w.Icon size={20} color={w.color} strokeWidth={1.8} />
                </div>
                <div className="font-display font-bold text-base" style={{ color: 'var(--text-1)', letterSpacing: '-0.02em' }}>{w.title}</div>
                <p className="text-[12px] leading-relaxed font-light" style={{ color: 'var(--text-2)' }}>{w.desc}</p>
              </motion.div>
            ); })}
          </motion.div>
        </div>
      </Section>

      {/* ── Soil Radar ── */}
      <Section delay={0}>
        <div className="rounded-[22px] p-5 sm:p-7 mb-4 border"
          style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}>
          <div className="flex items-center justify-between mb-1 flex-wrap gap-3">
            <p className="text-xs font-bold uppercase tracking-widest font-display" style={{ color: 'var(--text-3)' }}>{t('dashboard.soilTitle')}</p>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold"
              style={{ background: health.color + '22', color: health.color }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: health.color, display: 'inline-block' }} />
              {t('dashboard.soilProfile', { label: t(`dashboard.soilHealth.${health.key}`) })}
            </span>
          </div>
          <p className="text-[12px] mb-5" style={{ color: 'var(--text-3)' }}>
            {t('dashboard.soilSub')}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div>
              <div className="flex gap-1.5 flex-wrap mb-5">
                {PRESETS.map(p => (
                  <button key={p.crop} onClick={() => setSoil(p.values)}
                    className="city-pill px-3 py-1 text-[12px] border rounded-full cursor-pointer transition-all duration-200"
                    style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                    {cropLabel(tOr, p.crop)}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-4">
                {Object.keys(IDEAL).map(key => {
                  const { max } = IDEAL[key];
                  const label = t(`features.${key}`);
                  const pct = Math.round((soil[key] / max) * 100);
                  return (
                    <div key={key}>
                      <div className="flex justify-between items-center mb-1.5">
                        <span className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{label}</span>
                        <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full"
                          style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                          {soil[key]}{key === 'ph' ? '' : key === 'humidity' ? '%' : key === 'rainfall' ? ` ${t('common.units.mm')}` : ` ${t('common.units.kgha')}`}
                          <span className="ml-1 text-[11px]" style={{ color: 'var(--text-3)' }}>({pct}%)</span>
                        </span>
                      </div>
                      <input type="range" min={0} max={max} step={key === 'ph' ? 0.1 : 1}
                        value={soil[key]} onChange={e => setSoil(s => ({ ...s, [key]: parseFloat(e.target.value) || 0 }))}
                        style={{ width: '100%', accentColor: '#16a34a' }} />
                    </div>
                  );
                })}
              </div>
            </div>
            <div style={{ position: 'relative', maxWidth: 300, margin: '0 auto', width: '100%' }}>
              <canvas ref={chartRef} />
              <div className="flex gap-4 justify-center mt-3" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                <span className="flex items-center gap-1.5">
                  <span style={{ width: 16, height: 2, background: '#16a34a', display: 'inline-block', borderRadius: 2 }} />{t('dashboard.yourSoil')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span style={{ width: 16, height: 2, background: '#d97706', display: 'inline-block', borderRadius: 2, opacity: 0.6 }} />{t('dashboard.ideal')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Section>

      {/* ── Feature cards ── */}
      <Section delay={0}>
        <motion.div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4" variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-60px' }}>
          {FEATURES.map((fv, i) => { const f = { ...fv, ...featureText[i] }; return (
            <motion.div key={f.path} variants={fadeUp}
              className="rounded-[22px] p-4 sm:p-6 cursor-pointer flex flex-col gap-2 relative overflow-hidden border"
              style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}
              onClick={() => navigate(f.path)}
              whileHover={{ y: -4, boxShadow: 'var(--shadow-lg)', borderColor: '#16a34a' }}
              whileTap={{ scale: 0.99 }} transition={{ duration: 0.2 }}>
              <div className="absolute top-0 right-0 w-24 h-24 rounded-full pointer-events-none"
                style={{ background: f.color, opacity: 0.07, transform: 'translate(25px,-25px)' }} />
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-1 flex-shrink-0"
                style={{ background: isDark ? f.darkBg : f.bg }}>
                <f.Icon size={22} color={f.color} strokeWidth={1.8} />
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full w-fit tracking-wide"
                style={{ background: isDark ? f.darkBg : f.bg, color: f.color }}>{f.tag}</span>
              <h3 className="font-display font-bold text-base" style={{ color: 'var(--text-1)', letterSpacing: '-0.02em' }}>{f.title}</h3>
              <p className="text-[13px] font-light leading-relaxed flex-1" style={{ color: 'var(--text-2)' }}>{f.desc}</p>
              <div className="flex items-center gap-1 text-[13px] font-semibold mt-1" style={{ color: f.color }}>
                {t('dashboard.explore')} <ArrowRight size={13} strokeWidth={2.5} />
              </div>
            </motion.div>
          ); })}
        </motion.div>
      </Section>

      {/* ── Tech stack ── */}
      <Section delay={0}>
        <div className="rounded-[22px] p-4 sm:p-6 border"
          style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-4 font-display" style={{ color: 'var(--text-3)' }}>{t('dashboard.stackTitle')}</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {t('dashboard.stack').map(s => (
              <div key={s.value} className="flex flex-col gap-0.5">
                <span className="text-[11px] font-bold uppercase tracking-widest" style={{ color: 'var(--text-3)' }}>{s.label}</span>
                <span className="text-[14px] font-medium" style={{ color: 'var(--text-1)' }}>{s.value}</span>
              </div>
            ))}
          </div>
        </div>
      </Section>
    </div>
  );
}