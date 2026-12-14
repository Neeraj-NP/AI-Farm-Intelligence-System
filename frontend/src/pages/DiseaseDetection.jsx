import React, { useState, useCallback, useEffect, useRef } from 'react';
import useRevealOnPhone from '../hooks/useRevealOnPhone';
import { motion, AnimatePresence, useInView } from 'framer-motion';
import { useDropzone } from 'react-dropzone';
import { ScanLine, RotateCcw, ShieldAlert, CheckCircle2, AlertTriangle, Sprout, Info } from 'lucide-react';
import { detectDisease, getDiseaseCrops } from '../api';
import { downKey } from '../offline';
import { useI18n, diseaseLabel, diseaseCropLabel } from '../i18n';
import { diseaseType } from '../data/diseaseTypes';

const HOW_ICONS = ['🌾', '🔬', '📊'];
const LOW_CONFIDENCE = 0.6;
const CROP_MATCH_WARN = 0.35;
const CROP_KEY = 'disease.crop';

const card = { background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' };
const label = 'text-[11px] font-bold uppercase tracking-widest font-display';

export default function DiseaseDetection() {
  const { t, tOr, num } = useI18n();
  const [crops, setCrops] = useState(null);           // from /disease/crops
  const [cropsError, setCropsError] = useState('');
  const [crop, setCrop] = useState(() => localStorage.getItem(CROP_KEY) || '');
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const revealRef = useRevealOnPhone(result);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const infoRef = useRef(null);
  const inView = useInView(infoRef, { once: true });

  useEffect(() => {
    getDiseaseCrops()
      .then(r => setCrops(r.data))
      .catch(err => setCropsError(err.response?.status === 503 ? t('disease.modelMissing') : t(downKey())));
  }, [t]);

  // Forget a remembered crop the model no longer knows
  useEffect(() => {
    if (crops && crop && !crops.crops.some(c => c.crop === crop)) setCrop('');
  }, [crops, crop]);
  useEffect(() => { localStorage.setItem(CROP_KEY, crop); }, [crop]);

  // Free the object URL when the preview changes or the page unmounts
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const onDrop = useCallback(a => {
    const f = a[0]; if (!f) return;
    setImage(f); setPreview(URL.createObjectURL(f)); setResult(null); setError('');
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop, accept: { 'image/*': ['.jpg', '.jpeg', '.png'] }, maxFiles: 1,
  });

  const detect = async () => {
    setLoading(true); setError('');
    try { const { data } = await detectDisease(image, crop || undefined); setResult(data); }
    catch (err) {
      const d = err.response?.data?.detail;
      if (err.response?.status === 503) setError(t('disease.modelMissing'));
      else setError(typeof d === 'string' ? d : t(downKey()));
    } finally { setLoading(false); }
  };

  const pickCrop = c => { setCrop(c); setResult(null); };
  const reset = () => { setImage(null); setPreview(null); setResult(null); setError(''); };

  const cropName = c => diseaseCropLabel(tOr, c);
  const type = result ? diseaseType(result.disease) : null;
  const advice = result && !result.is_healthy
    ? (tOr(`disease.advice.${result.crop}/${result.disease}`, '') || t(`disease.typeAdvice.${type}`))
    : null;
  const lowConfidence = result && result.confidence < LOW_CONFIDENCE;
  const cropMismatch = result?.crop_given && result.crop_match != null && result.crop_match < CROP_MATCH_WARN;
  const others = result ? result.top_3.slice(1) : [];
  const cropAcc = crops?.crops.find(c => c.crop === crop)?.accuracy;

  return (
    <div>
      {/* Header */}
      <motion.div className="mb-8" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <div className="flex items-center gap-2 mb-1">
          <ShieldAlert size={22} color="#d97706" strokeWidth={2} />
          <h1 className="font-display font-extrabold text-[26px] leading-tight sm:text-4xl min-w-0 break-words" style={{ color: 'var(--text-1)', letterSpacing: '-0.03em' }}>{t('disease.title')}</h1>
        </div>
        <p className="text-[15px] font-light ml-8" style={{ color: 'var(--text-2)' }}>{t('disease.subtitle')}</p>
      </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        {/* Crop + upload panel */}
        <motion.div className="rounded-[22px] p-5 sm:p-7 border" style={card} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }}>
          <p className={`${label} mb-1 flex items-center gap-1.5`} style={{ color: 'var(--text-3)' }}><Sprout size={12} />{t('disease.cropTitle')}</p>
          <p className="text-[12px] mb-3" style={{ color: 'var(--text-3)' }}>{t('disease.cropHint')}</p>
          {cropsError && <p role="alert" className="text-sm p-3 mb-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">{cropsError}</p>}
          {crops && (
            <div className="flex flex-wrap gap-1.5 mb-5" role="radiogroup" aria-label={t('disease.cropTitle')}>
              {[{ crop: '' }, ...crops.crops].map(({ crop: c }) => {
                const on = crop === c;
                return (
                  <button key={c || 'none'} type="button" role="radio" aria-checked={on} onClick={() => pickCrop(c)}
                    className="px-2.5 py-1 text-[12px] border rounded-full cursor-pointer transition-all duration-200"
                    style={on ? { borderColor: '#15803d', background: '#15803d', color: '#fff', fontWeight: 600 }
                      : { borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                    {c ? cropName(c) : t('disease.notSure')}
                  </button>
                );
              })}
            </div>
          )}

          <p className={`${label} mb-3`} style={{ color: 'var(--text-3)' }}>{t('disease.uploadTitle')}</p>
          <div {...getRootProps()}
            className="border-2 border-dashed rounded-2xl min-h-[200px] flex items-center justify-center cursor-pointer text-center p-6 transition-all duration-200"
            style={{ borderColor: isDragActive ? '#16a34a' : 'var(--border)', background: isDragActive ? 'rgba(22,163,74,0.04)' : 'var(--bg-muted)' }}>
            <input {...getInputProps()} />
            {preview
              ? <img src={preview} alt="" className="max-h-[200px] max-w-full rounded-[10px] object-contain" />
              : (
                <motion.div animate={isDragActive ? { scale: 1.05 } : { scale: 1 }}>
                  <div className="text-5xl mb-2">🍃</div>
                  <p className="text-[14px] font-medium mb-1" style={{ color: 'var(--text-2)' }}>
                    {isDragActive ? t('disease.dropHere') : t('disease.dragDrop')}
                  </p>
                  <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>{t('disease.browse')}</p>
                </motion.div>
              )}
          </div>

          <div className="flex gap-2 mt-3">
            {image && (
              <motion.button onClick={detect} disabled={loading || !crops} whileTap={{ scale: 0.97 }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-[10px] text-sm font-semibold text-white cursor-pointer"
                style={{ background: '#15803d' }}>
                {loading ? <><span className="spinner" />{t('disease.analysing')}</> : <><ScanLine size={15} />{t('disease.detect')}</>}
              </motion.button>
            )}
            {(image || result) && (
              <button onClick={reset} title={t('disease.reset')} aria-label={t('disease.reset')}
                className="w-11 h-11 flex items-center justify-center rounded-[10px] border cursor-pointer transition-all duration-200"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
                <RotateCcw size={14} />
              </button>
            )}
          </div>

          {error && (
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="alert"
              className="mt-3 text-sm p-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">{error}</motion.p>
          )}
        </motion.div>

        {/* Result panel */}
        <div>
          <AnimatePresence>
            {!result && !loading && (
              <motion.div key="empty" className="rounded-[22px] p-5 sm:p-8 border text-center" style={card}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <div className="text-5xl mb-3">🔬</div>
                <p className="text-sm font-light" style={{ color: 'var(--text-3)' }}>
                  {t('disease.emptyLine1')}<br />
                  <strong style={{ color: 'var(--text-2)' }}>{t('disease.bestResults')}</strong>{t('disease.bestResultsBody')}
                </p>
              </motion.div>
            )}

            {result && (
              <motion.div ref={revealRef} key="result" className="rounded-[22px] p-5 sm:p-7 border" style={card}
                initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3 }}>
                {/* Status */}
                <div className="text-center pb-5 mb-5 border-b" style={{ borderColor: 'var(--border)' }}>
                  <span className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-bold mb-3 ${result.is_healthy ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>
                    {result.is_healthy ? t('disease.healthy') : t('disease.detected')}
                  </span>
                  <div className="font-display font-bold text-xl mb-0.5" style={{ color: 'var(--text-1)' }}>{diseaseLabel(tOr, result.disease)}</div>
                  <div className="text-[13px] mb-1" style={{ color: 'var(--text-2)' }}>
                    {cropName(result.crop)}
                    {!result.is_healthy && <> · {t('disease.typeLabel')}: {t(`disease.types.${type}`)}</>}
                  </div>
                  <div className="text-sm mb-2" style={{ color: 'var(--text-3)' }}>{t('common.confidence', { value: (result.confidence * 100).toFixed(1) })}</div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-muted)' }}>
                    <motion.div className="h-full rounded-full conf-fill" initial={{ width: 0 }} animate={{ width: `${result.confidence * 100}%` }}
                      transition={{ duration: 0.7, ease: [0.4, 0, 0.2, 1] }} />
                  </div>
                  {[cropMismatch && t('disease.cropMismatch', { crop: cropName(crop) }),
                    !result.crop_given && t('disease.guessedCrop', { crop: cropName(result.crop) }),
                    lowConfidence && !cropMismatch && t('disease.lowConfidence')].filter(Boolean).map(msg => (
                    <div key={msg} className="mt-3 flex gap-2 items-start text-left text-[12px] p-3 rounded-xl"
                      style={{ background: 'rgba(217,119,6,0.08)', color: '#b45309' }}>
                      <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" /><span>{msg}</span>
                    </div>
                  ))}
                </div>

                {/* Other possibilities */}
                {others.length > 0 && (
                  <>
                    <p className={`${label} mb-3`} style={{ color: 'var(--text-3)' }}>{t('disease.top3')}</p>
                    {others.map((d, i) => (
                      <div key={`${d.crop}/${d.disease}`} className="flex items-center gap-2.5 mb-3">
                        <span className="text-[12px] flex-1 leading-snug" style={{ color: 'var(--text-2)' }}>
                          {diseaseLabel(tOr, d.disease)}{d.crop !== result.crop && <> ({cropName(d.crop)})</>}
                        </span>
                        <div className="w-24 h-2 rounded-full overflow-hidden flex-shrink-0" style={{ background: 'var(--bg-muted)' }}>
                          <motion.div className="h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${d.probability * 100}%` }}
                            transition={{ duration: 0.55, delay: i * 0.08 }} style={{ background: '#94a3b8' }} />
                        </div>
                        <span className="text-[11px] w-10 text-right" style={{ color: 'var(--text-3)' }}>{(d.probability * 100).toFixed(1)}%</span>
                      </div>
                    ))}
                  </>
                )}

                {/* Treatment & prevention */}
                {advice && (
                  <div className="mt-4 pt-4 border-t flex flex-col gap-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="p-3 rounded-xl" style={{ background: 'rgba(239,68,68,0.06)', borderLeft: '2px solid #ef4444' }}>
                      <div className="flex items-center gap-1.5 mb-1">
                        <ShieldAlert size={12} color="#ef4444" />
                        <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color: '#dc2626' }}>{t('disease.treatment')}</span>
                      </div>
                      <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{advice.treat}</p>
                    </div>
                    <div className="p-3 rounded-xl" style={{ background: 'rgba(22,163,74,0.06)', borderLeft: '2px solid #16a34a' }}>
                      <div className="flex items-center gap-1.5 mb-1">
                        <CheckCircle2 size={12} color="#16a34a" />
                        <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color: '#15803d' }}>{t('disease.prevention')}</span>
                      </div>
                      <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-2)' }}>{advice.prevent}</p>
                    </div>
                    <p className="text-[11px] text-center" style={{ color: 'var(--text-3)' }}>{t('common.consultExpert')}</p>
                  </div>
                )}

                {result.is_healthy && (
                  <div className="mt-4 p-3 rounded-xl text-center" style={{ background: 'rgba(22,163,74,0.06)' }}>
                    <p className="text-[13px]" style={{ color: '#15803d' }}>{t('disease.healthyMsg')}</p>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Accuracy and sources */}
      {crops?.accuracy_within_crop != null && (
        <div className="rounded-[22px] p-5 border mt-6 flex gap-3 items-start" style={card}>
          <Info size={16} className="flex-shrink-0 mt-0.5" color="#2563eb" />
          <div className="text-[12px] leading-relaxed" style={{ color: 'var(--text-2)' }}>
            <p>{t('disease.accuracy', { n: num(crops.test_images), acc: crops.accuracy_within_crop, top3: crops.top3_within_crop })}</p>
            {crop && cropAcc != null && <p className="mt-1 font-semibold">{t('disease.cropAccuracy', { crop: cropName(crop), acc: cropAcc })}</p>}
            <p className="mt-1" style={{ color: 'var(--text-3)' }}>{t('disease.sources')}</p>
          </div>
        </div>
      )}

      {/* How it works */}
      <motion.div ref={infoRef} className="rounded-[22px] p-5 sm:p-7 border mt-6" style={{ background: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
        initial={{ opacity: 0, y: 20 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.5 }}>
        <p className={`${label} mb-4`} style={{ color: 'var(--text-3)' }}>{t('disease.howTitle')}</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {t('disease.how').map((s, i) => (
            <motion.div key={i} className="p-4 rounded-2xl" style={{ background: 'var(--bg-muted)' }}
              initial={{ opacity: 0, y: 12 }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ delay: i * 0.1 }}>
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
