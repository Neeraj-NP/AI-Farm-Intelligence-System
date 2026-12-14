import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Sprout, MapPin, Ruler, Pencil, IndianRupee, CloudSun, BarChart3, ChevronRight } from 'lucide-react';
import { useI18n } from '../i18n';
import { stateLabel } from '../i18n/states';
import { useProfile, profileCrops, cropLabelKey } from '../profile';

const card = { background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' };
const quick = 'no-underline inline-flex items-center gap-1.5 px-3 py-2 rounded-[12px] border text-[13px] font-semibold';
const quickStyle = { borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-1)' };

/** Home-page card: invites the farmer to save a profile, or shows it with shortcuts. */
export default function FarmCard() {
  const { t, lang, num } = useI18n();
  const p = useProfile();

  if (!p) {
    return (
      <motion.div className="rounded-[22px] p-5 sm:p-6 border mb-4 flex flex-col sm:flex-row sm:items-center gap-4" style={card}
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} data-testid="farm-card">
        <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 bg-green-100 text-green-700"><Sprout size={22} /></div>
        <div className="flex-1 min-w-0">
          <p className="font-display font-bold text-[17px] mb-0.5" style={{ color: 'var(--text-1)' }}>{t('profile.setUpTitle')}</p>
          <p className="text-sm" style={{ color: 'var(--text-2)' }}>{t('profile.setUpText')}</p>
        </div>
        <Link to="/profile" className="no-underline inline-flex items-center justify-center gap-1.5 px-5 py-3 rounded-[12px] text-sm font-semibold text-white shrink-0"
          style={{ background: '#15803d' }}>
          {t('profile.setUp')}<ChevronRight size={15} />
        </Link>
      </motion.div>
    );
  }

  const crops = profileCrops(p);
  const mandiCrop = crops.find(c => c.mandi);
  const place = [p.district, p.state && stateLabel(p.state, lang)].filter(Boolean).join(', ');
  const unit = p.unit === 'acre' ? t('districtYield.acre') : t('districtYield.hectare');

  return (
    <motion.div className="rounded-[22px] p-5 sm:p-6 border mb-4" style={card}
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} data-testid="farm-card">
      <div className="flex items-start justify-between gap-3 mb-2">
        <p className="font-display font-bold text-[19px] min-w-0 break-words" style={{ color: 'var(--text-1)' }}>
          {p.name ? t('profile.greeting', { name: p.name }) : t('profile.greetingNoName')}
        </p>
        <Link to="/profile" className="no-underline inline-flex items-center gap-1 text-[13px] font-semibold text-green-700 shrink-0 pt-1">
          <Pencil size={13} />{t('profile.edit')}
        </Link>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mb-3" style={{ color: 'var(--text-2)' }}>
        {place && <span className="inline-flex items-center gap-1"><MapPin size={14} />{place}</span>}
        {p.land && <span className="inline-flex items-center gap-1"><Ruler size={14} />{t('profile.landValue', { value: num(+p.land, { maximumFractionDigits: 2 }), unit })}</span>}
      </div>
      {crops.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-4" aria-label={t('profile.yourCrops')}>
          {crops.map(c => (
            <span key={c.key} className="px-2.5 py-1 rounded-full text-[12px] font-semibold bg-green-100 text-green-800">{t(cropLabelKey(c))}</span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {mandiCrop && (
          <Link to="/mandi" className={quick} style={quickStyle}>
            <IndianRupee size={15} color="#ca8a04" />{t('profile.quickMandi', { crop: t(cropLabelKey(mandiCrop)) })}
          </Link>
        )}
        {p.district && (
          <Link to="/weather" className={quick} style={quickStyle}>
            <CloudSun size={15} color="#7c3aed" />{t('profile.quickWeather', { place: p.district })}
          </Link>
        )}
        {p.district && (
          <Link to="/yield" className={quick} style={quickStyle}>
            <BarChart3 size={15} color="#2563eb" />{t('profile.quickYield')}
          </Link>
        )}
      </div>
    </motion.div>
  );
}
