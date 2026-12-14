import React, { useState, useRef } from 'react';
import useRevealOnPhone from '../hooks/useRevealOnPhone';
import { motion, AnimatePresence, useInView } from 'framer-motion';
import { Sprout, FlaskConical, Info, ChevronDown, ChevronUp, Lightbulb } from 'lucide-react';
import { predictCrop, explainPrediction } from '../api';
import { downKey } from '../offline';
import { useI18n, cropLabel, featureLabel, shapSummary } from '../i18n';

const FIELDS = [
  { name: 'nitrogen', unit: 'kgha', min: 0, max: 200, eg: 90 },
  { name: 'phosphorus', unit: 'kgha', min: 0, max: 200, eg: 42 },
  { name: 'potassium', unit: 'kgha', min: 0, max: 200, eg: 43 },
  { name: 'temperature', unit: 'c', min: 0, max: 50, eg: 20.8 },
  { name: 'humidity', unit: 'pct', min: 0, max: 100, eg: 82 },
  { name: 'ph', unit: 'ph', min: 0, max: 14, eg: 6.5 },
  { name: 'rainfall', unit: 'mm', min: 0, max: 500, eg: 202 },
];

const EMOJI = {
  rice: '🌾', wheat: '🌾', maize: '🌽', cotton: '🌿', jute: '🌿', coconut: '🥥', mango: '🥭',
  banana: '🍌', apple: '🍎', grapes: '🍇', orange: '🍊', watermelon: '🍉', muskmelon: '🍈',
  coffee: '☕', lentil: '🌱', chickpea: '🟡', kidneybeans: '🫘', pigeonpeas: '🌱',
  mothbeans: '🌱', mungbean: '🌱', blackgram: '🌱', papaya: '🧡', pomegranate: '❤️',
};

const TIP_CROPS = ['rice', 'wheat', 'maize', 'cotton', 'coconut', 'mango', 'banana', 'coffee', 'grapes'];

const PRESETS = [
  { crop: 'rice', v: { nitrogen: '90', phosphorus: '42', potassium: '43', temperature: '20.8', humidity: '82', ph: '6.5', rainfall: '202' } },
  { crop: 'wheat', v: { nitrogen: '20', phosphorus: '50', potassium: '30', temperature: '15', humidity: '65', ph: '7.0', rainfall: '90' } },
  { crop: 'coffee', v: { nitrogen: '20', phosphorus: '30', potassium: '30', temperature: '25', humidity: '80', ph: '6.0', rainfall: '200' } },
  { crop: 'cotton', v: { nitrogen: '60', phosphorus: '35', potassium: '25', temperature: '28', humidity: '55', ph: '7.5', rainfall: '110' } },
];

const HOW_ICONS = ['🧪', '🌡️', '🤖'];

const INIT = { nitrogen: '', phosphorus: '', potassium: '', temperature: '', humidity: '', ph: '', rainfall: '' };

function InfoRow({ label, value }) {
  return (
    <div className="flex justify-between items-center py-2 border-b" style={{ borderColor: 'var(--border)' }}>
      <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>{label}</span>
      <span className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{value}</span>
    </div>
  );
}

export default function CropRecommendation() {
  const { t, tOr } = useI18n();
  const [form, setForm] = useState(INIT);
  const [result, setResult] = useState(null);
  const revealRef = useRevealOnPhone(result);
  const [exp, setExp] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showGuide, setShowGuide] = useState(false);
  const [activeHint, setActiveHint] = useState(null);
  const tipsRef = useRef(null);
  const inView = useInView(tipsRef, { once: true });

  const handleChange = e => setForm({ ...form, [e.target.name]: e.target.value });
  const fillPreset = v => setForm(v);

  const handleSubmit = async e => {
    e.preventDefault(); setLoading(true); setError(''); setResult(null); setExp(null);
    try {
      const payload = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, parseFloat(v)]));
      const { data } = await predictCrop(payload);
      setResult(data);
      const { data: expl } = await explainPrediction('crop', payload);
      setExp(expl);
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(typeof d === 'string' ? d : t(downKey()));
    } finally { setLoading(false); }
  };

  const maxShap = exp ? Math.max(...exp.contributions.map(c => Math.abs(c.shap_value))) : 1;
  const cropKey = result?.recommended_crop?.toLowerCase();
  const cropName = result ? cropLabel(tOr, result.recommended_crop) : '';
  const tips = t(`crop.tips.${TIP_CROPS.includes(cropKey) ? cropKey : 'default'}`);
  const unit = u => t(`common.units.${u}`);

  return (
    <div>
      {/* Header */}
      <motion.div className="mb-8" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <div className="flex items-center gap-2 mb-1">
          <Sprout size={22} color="#16a34a" strokeWidth={2} />
          <h1 className="font-display font-extrabold text-[26px] leading-tight sm:text-4xl min-w-0 break-words" style={{ color: 'var(--text-1)', letterSpacing: '-0.03em' }}>{t('crop.title')}</h1>
        </div>
        <p className="text-[15px] font-light ml-8" style={{ color: 'var(--text-2)' }}>
          {t('crop.subtitle')}
        </p>
      </motion.div>

      {/* Collapsible guide */}
      <motion.div className="rounded-[22px] border mb-5 overflow-hidden"
        style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <button className="w-full flex items-center justify-between p-5 cursor-pointer"
          onClick={() => setShowGuide(g => !g)} aria-expanded={showGuide}>
          <div className="flex items-center gap-2">
            <Info size={14} color="#16a34a" />
            <span className="text-[12px] font-bold uppercase tracking-widest font-display" style={{ color: 'var(--text-3)' }}>
              {t('crop.guideTitle')}
            </span>
          </div>
          {showGuide ? <ChevronUp size={15} style={{ color: 'var(--text-3)' }} /> : <ChevronDown size={15} style={{ color: 'var(--text-3)' }} />}
        </button>
        <AnimatePresence>
          {showGuide && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} style={{ overflow: 'hidden' }}>
              <div className="px-5 pb-5 grid grid-cols-2 gap-3">
                {FIELDS.map(f => (
                  <div key={f.name} className="p-3 rounded-xl" style={{ background: 'var(--bg-muted)' }}>
                    <div className="text-[12px] font-semibold mb-1" style={{ color: 'var(--text-1)' }}>{t(`features.${f.name}`)} <span style={{ color: 'var(--text-3)' }}>({unit(f.unit)})</span></div>
                    <div className="text-[11px] leading-snug" style={{ color: 'var(--text-2)' }}>{t(`crop.hints.${f.name}`)}</div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Form */}
        <motion.div className="rounded-[22px] p-5 sm:p-7 border"
          style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}
          initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35 }}>

          {/* Presets */}
          <p className="text-[11px] font-bold uppercase tracking-widest mb-3 font-display" style={{ color: 'var(--text-3)' }}>{t('common.quickPresets')}</p>
          <div className="flex gap-2 flex-wrap mb-5">
            {PRESETS.map(p => (
              <button key={p.crop} type="button" onClick={() => fillPreset(p.v)}
                className="city-pill px-3 py-1 text-[12px] border rounded-full cursor-pointer transition-all duration-200"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                {cropLabel(tOr, p.crop)}
              </button>
            ))}
          </div>

          <p className="text-[11px] font-bold uppercase tracking-widest mb-4 font-display" style={{ color: 'var(--text-3)' }}>{t('crop.inputsTitle')}</p>
          <form onSubmit={handleSubmit}>
            <div className="grid grid-cols-2 gap-4 mb-5">
              {FIELDS.map(f => (
                <div key={f.name} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor={`crop-${f.name}`} className="text-[13px] font-semibold" style={{ color: 'var(--text-2)' }}>
                      {t(`features.${f.name}`)} <span className="text-[11px] font-normal" style={{ color: 'var(--text-3)' }}>{unit(f.unit)}</span>
                    </label>
                    <button type="button" onMouseEnter={() => setActiveHint(f.name)} onMouseLeave={() => setActiveHint(null)}
                      onFocus={() => setActiveHint(f.name)} onBlur={() => setActiveHint(null)}
                      aria-label={t(`crop.hints.${f.name}`)}
                      className="cursor-help"><Info size={11} style={{ color: 'var(--text-3)' }} /></button>
                  </div>
                  <input id={`crop-${f.name}`} type="number" name={f.name} value={form[f.name]} onChange={handleChange}
                    placeholder={String(f.eg)} required min={f.min} max={f.max} step="any" />
                  <AnimatePresence>
                    {activeHint === f.name && (
                      <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        className="text-[11px] p-2 rounded-lg border-l-2 border-green-500 leading-snug"
                        style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                        {t(`crop.hints.${f.name}`)}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ))}
            </div>

            <motion.button type="submit" disabled={loading} whileTap={{ scale: 0.98 }}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-[10px] font-semibold text-sm text-white transition-all duration-200 cursor-pointer mt-2"
              style={{ background: '#15803d', minHeight: 44 }}>
              {loading ? <><span className="spinner" />{t('crop.analysing')}</> : <><Sprout size={15} />{t('crop.submit')}</>}
            </motion.button>

            <button type="button" onClick={() => fillPreset(PRESETS[0].v)}
              className="w-full mt-2 py-2 text-[13px] rounded-[10px] border transition-all duration-200 cursor-pointer flex items-center justify-center gap-1.5"
              style={{ borderStyle: 'dashed', borderColor: 'var(--border)', background: 'transparent', color: 'var(--text-3)' }}>
              <FlaskConical size={12} />{t('crop.fillSample')}
            </button>
            {error && (
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="alert"
                className="mt-3 text-sm p-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">
                {error}
              </motion.p>
            )}
          </form>
        </motion.div>

        {/* Results */}
        <div>
          <AnimatePresence>
            {!result && !loading && (
              <motion.div key="empty" className="rounded-[22px] p-5 sm:p-8 border text-center"
                style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div className="text-5xl mb-3">🌱</div>
                <p className="text-sm font-light" style={{ color: 'var(--text-3)' }}>
                  {t('crop.emptyLine1')}<br /><strong style={{ color: 'var(--text-2)' }}>{t('crop.submit')}</strong> {t('crop.emptyLine2')}
                </p>
              </motion.div>
            )}

            {result && (
              <motion.div ref={revealRef} key="result" className="rounded-[22px] p-5 sm:p-7 border mb-4"
                style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}
                initial={{ opacity: 0, scale: 0.96, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.35 }}>

                {/* Crop badge */}
                <div className="text-center pb-5 mb-5 border-b" style={{ borderColor: 'var(--border)' }}>
                  <motion.span className="text-6xl block mb-3"
                    initial={{ scale: 0 }} animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 20 }}>
                    {EMOJI[cropKey] || '🌱'}
                  </motion.span>
                  <div className="font-display font-extrabold text-3xl capitalize mb-1"
                    style={{ color: 'var(--text-1)', letterSpacing: '-0.03em' }}>
                    {cropName}
                  </div>
                  <div className="text-sm mb-4" style={{ color: 'var(--text-2)' }}>
                    {t('common.confidence', { value: (result.confidence * 100).toFixed(1) })}
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-muted)' }}>
                    <motion.div className="h-full rounded-full progress-fill"
                      initial={{ width: 0 }} animate={{ width: `${result.confidence * 100}%` }}
                      transition={{ duration: 0.8, ease: [0.4, 0, 0.2, 1] }} />
                  </div>
                </div>

                {/* Top 3 */}
                <p className="text-[11px] font-bold uppercase tracking-widest mb-3 font-display" style={{ color: 'var(--text-3)' }}>{t('crop.top3')}</p>
                {result.top_3.map((c, i) => (
                  <div key={c.crop} className="flex items-center gap-2.5 mb-2.5">
                    <span className="text-[13px] w-[100px]" style={{ color: 'var(--text-2)' }}>{cropLabel(tOr, c.crop)}</span>
                    <div className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-muted)' }}>
                      <motion.div className="h-full rounded-full" initial={{ width: 0 }}
                        animate={{ width: `${c.probability * 100}%` }}
                        transition={{ duration: 0.6, delay: i * 0.1 }}
                        style={{ background: i === 0 ? '#22c55e' : '#94a3b8' }} />
                    </div>
                    <span className="text-[12px] w-10 text-right" style={{ color: 'var(--text-2)' }}>
                      {(c.probability * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}

                {/* Growing tips */}
                <motion.div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--border)' }}
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
                  <div className="flex items-center gap-1.5 mb-3">
                    <Lightbulb size={13} color="#d97706" />
                    <p className="text-[11px] font-bold uppercase tracking-widest font-display" style={{ color: 'var(--text-3)' }}>
                      {t('crop.tipsFor', { crop: cropName })}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <InfoRow label={t('crop.bestSeason')} value={tips.season} />
                    <InfoRow label={t('crop.waterNeeds')} value={tips.water} />
                    <div className="pt-2">
                      <p className="text-[12px] leading-relaxed p-3 rounded-xl"
                        style={{ background: 'rgba(22,163,74,0.06)', color: 'var(--text-2)', borderLeft: '2px solid #16a34a' }}>
                        💡 {tips.tip}
                      </p>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}

            {exp && (
              <motion.div key="shap" className="rounded-[22px] p-5 sm:p-7 border"
                style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}
                initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.1 }}>
                <p className="text-[11px] font-bold uppercase tracking-widest mb-3 font-display" style={{ color: 'var(--text-3)' }}>{t('crop.shapTitle')}</p>
                <div className="p-3 rounded-[10px] border-l-4 border-green-500 text-sm italic mb-4"
                  style={{ background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                  {shapSummary(t, tOr, exp.contributions)}
                </div>
                <p className="text-[11px] mb-3" style={{ color: 'var(--text-3)' }}>
                  {t('crop.shapLegend')}
                </p>
                {exp.contributions.map((c, i) => (
                  <motion.div key={c.feature} className="mb-3"
                    initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
                    <div className="flex justify-between text-[12px] mb-1" style={{ color: 'var(--text-2)' }}>
                      <span>{featureLabel(tOr, c.feature)}</span>
                      <span className={c.shap_value >= 0 ? 'font-semibold text-green-600' : 'font-semibold text-red-500'}>
                        {c.shap_value >= 0 ? '+' : ''}{c.shap_value.toFixed(3)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-muted)' }}>
                      <motion.div className="h-full rounded-full"
                        initial={{ width: 0 }}
                        animate={{ width: `${(Math.abs(c.shap_value) / maxShap) * 100}%` }}
                        transition={{ duration: 0.5, delay: i * 0.04 }}
                        style={{ background: c.shap_value >= 0 ? '#22c55e' : '#ef4444' }} />
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* How it works section */}
      <motion.div ref={tipsRef} className="rounded-[22px] p-5 sm:p-7 border mt-6"
        style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' }}
        initial={{ opacity: 0, y: 20 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.5 }}>
        <p className="text-[11px] font-bold uppercase tracking-widest mb-4 font-display" style={{ color: 'var(--text-3)' }}>{t('crop.howTitle')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {t('crop.how').map((s, i) => (
            <motion.div key={i} className="p-4 rounded-2xl"
              style={{ background: 'var(--bg-muted)' }}
              initial={{ opacity: 0, y: 12 }} animate={inView ? { opacity: 1, y: 0 } : {}}
              transition={{ delay: i * 0.1, duration: 0.4 }}>
              <div className="text-2xl mb-2">{HOW_ICONS[i]}</div>
              <div className="text-[13px] font-semibold mb-1" style={{ color: 'var(--text-1)' }}>{s.title}</div>
              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{s.desc}</p>
            </motion.div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
