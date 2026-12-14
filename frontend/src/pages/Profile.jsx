import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { UserRound, MapPin, Sprout, Ruler, Check, Lock, Trash2, IndianRupee, CloudSun, BarChart3, ScanLine, MessageCircle } from 'lucide-react';
import { getDistrictYieldOptions } from '../api';
import { useI18n } from '../i18n';
import { stateLabel } from '../i18n/states';
import {
  PROFILE_CROPS, CROP_GROUPS, MAX_CROPS, UNITS, cropLabelKey,
  loadProfile, emptyProfile, saveProfile, clearProfile,
} from '../profile';

const card = { background: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-sm)' };
const label = 'text-[11px] font-bold uppercase tracking-widest font-display';

const LINKS = [
  { to: '/mandi', key: 'mandi', Icon: IndianRupee },
  { to: '/weather', key: 'weather', Icon: CloudSun },
  { to: '/yield', key: 'yield', Icon: BarChart3 },
  { to: '/disease', key: 'disease', Icon: ScanLine },
  { to: '/chat', key: 'chat', Icon: MessageCircle },
];

export default function Profile() {
  const { t, lang } = useI18n();
  const [form, setForm] = useState(() => loadProfile() || emptyProfile());
  const [hasSaved, setHasSaved] = useState(() => !!loadProfile());
  const [states, setStates] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getDistrictYieldOptions()
      .then(r => setStates(r.data.states))
      .catch(() => setOptionsError(t('profile.placesUnavailable')));
  }, []);

  const stateNames = useMemo(
    () => (states ? Object.keys(states).sort((a, b) => stateLabel(a, lang).localeCompare(stateLabel(b, lang), lang)) : []),
    [states, lang],
  );
  const districts = states && form.state ? states[form.state] || [] : [];

  const update = patch => { setForm(f => ({ ...f, ...patch })); setSaved(false); setError(''); };
  const toggleCrop = key => {
    const on = form.crops.includes(key);
    if (!on && form.crops.length >= MAX_CROPS) { setError(t('profile.tooManyCrops', { max: MAX_CROPS })); return; }
    update({ crops: on ? form.crops.filter(k => k !== key) : [...form.crops, key] });
  };

  const submit = e => {
    e.preventDefault();
    if (form.state && !form.district && districts.length) { setError(t('profile.pickDistrict')); return; }
    if (form.land !== '' && !(Number(form.land) > 0 && Number(form.land) <= 100000)) { setError(t('profile.badLand')); return; }
    const p = saveProfile(form);
    if (!p) { setError(t('profile.empty')); return; }
    setForm(p); setHasSaved(true); setSaved(true); setError('');
  };

  const remove = () => {
    clearProfile();
    setForm(emptyProfile()); setHasSaved(false); setSaved(false); setError('');
  };

  const groupName = g => (g === 'other' ? t('profile.otherCrops') : t(`mandi.groups.${g}`));

  return (
    <div>
      <motion.div className="mb-6" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <div className="flex items-center gap-2 mb-1">
          <UserRound size={22} color="#15803d" strokeWidth={2} />
          <h1 className="font-display font-extrabold text-[26px] leading-tight sm:text-4xl min-w-0 break-words" style={{ color: 'var(--text-1)', letterSpacing: '-0.03em' }}>{t('profile.title')}</h1>
        </div>
        <p className="text-[15px] font-light ml-8" style={{ color: 'var(--text-2)' }}>{t('profile.subtitle')}</p>
      </motion.div>

      <form onSubmit={submit} className="max-w-[820px] mx-auto flex flex-col gap-4" noValidate>
        {/* Name */}
        <section className="rounded-[22px] p-5 sm:p-7 border" style={card}>
          <label htmlFor="pf-name" className={`${label} flex items-center gap-1.5 mb-3`} style={{ color: 'var(--text-3)' }}>
            <UserRound size={12} />{t('profile.name')}
          </label>
          <input id="pf-name" type="text" value={form.name} maxLength={40} autoComplete="given-name"
            onChange={e => update({ name: e.target.value })} placeholder={t('profile.namePlaceholder')} className="w-full" />
        </section>

        {/* Place */}
        <section className="rounded-[22px] p-5 sm:p-7 border" style={card}>
          <p className={`${label} flex items-center gap-1.5 mb-3`} style={{ color: 'var(--text-3)' }}>
            <MapPin size={12} />{t('profile.place')}
          </p>
          {optionsError && <p role="alert" className="mb-3 text-sm text-amber-700">{optionsError}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pf-state" className="block text-[13px] mb-1.5" style={{ color: 'var(--text-2)' }}>{t('profile.state')}</label>
              <select id="pf-state" className="w-full" value={form.state} disabled={!states}
                onChange={e => update({ state: e.target.value, district: '' })}>
                <option value="">{t('profile.choose')}</option>
                {form.state && !stateNames.includes(form.state) && <option value={form.state}>{stateLabel(form.state, lang)}</option>}
                {stateNames.map(s => <option key={s} value={s}>{stateLabel(s, lang)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pf-district" className="block text-[13px] mb-1.5" style={{ color: 'var(--text-2)' }}>{t('profile.district')}</label>
              <select id="pf-district" className="w-full" value={form.district} disabled={!form.state || !districts.length}
                onChange={e => update({ district: e.target.value })}>
                <option value="">{t('profile.choose')}</option>
                {form.district && !districts.includes(form.district) && <option value={form.district}>{form.district}</option>}
                {districts.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>
        </section>

        {/* Crops */}
        <section className="rounded-[22px] p-5 sm:p-7 border" style={card}>
          <p className={`${label} flex items-center gap-1.5 mb-1`} style={{ color: 'var(--text-3)' }}>
            <Sprout size={12} />{t('profile.crops')}
          </p>
          <p className="text-[13px] mb-4" style={{ color: 'var(--text-2)' }}>{t('profile.cropsHint', { max: MAX_CROPS })}</p>
          {CROP_GROUPS.map(g => (
            <div key={g} className="mb-3 last:mb-0">
              <p className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--text-3)' }}>{groupName(g)}</p>
              <div className="flex flex-wrap gap-1.5">
                {PROFILE_CROPS.filter(c => c.group === g).map(c => {
                  const on = form.crops.includes(c.key);
                  return (
                    <button key={c.key} type="button" aria-pressed={on} onClick={() => toggleCrop(c.key)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-[13px] cursor-pointer transition-all duration-150"
                      style={on
                        ? { background: '#15803d', borderColor: '#15803d', color: '#fff' }
                        : { background: 'var(--bg-muted)', borderColor: 'var(--border)', color: 'var(--text-2)' }}>
                      {on && <Check size={12} strokeWidth={3} />}{t(cropLabelKey(c))}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>

        {/* Land */}
        <section className="rounded-[22px] p-5 sm:p-7 border" style={card}>
          <label htmlFor="pf-land" className={`${label} flex items-center gap-1.5 mb-3`} style={{ color: 'var(--text-3)' }}>
            <Ruler size={12} />{t('profile.land')}
          </label>
          <div className="flex gap-2">
            <input id="pf-land" type="number" inputMode="decimal" min="0" step="0.1" value={form.land}
              onChange={e => update({ land: e.target.value })} placeholder={t('profile.landPlaceholder')} className="flex-1 min-w-0 max-w-[200px]" />
            <select aria-label={t('districtYield.areaUnit')} value={form.unit} onChange={e => update({ unit: e.target.value })} className="!w-auto shrink-0">
              {UNITS.map(u => <option key={u} value={u}>{u === 'acre' ? t('districtYield.acre') : t('districtYield.hectare')}</option>)}
            </select>
          </div>
        </section>

        {error && <p role="alert" className="text-sm p-3 rounded-[10px] border-l-4 border-red-500 bg-red-50 text-red-700">{error}</p>}

        <div className="flex flex-wrap gap-2 items-center">
          <motion.button type="submit" whileTap={{ scale: 0.97 }}
            className="flex items-center gap-2 px-6 py-3 rounded-[12px] font-semibold text-[15px] text-white cursor-pointer"
            style={{ background: '#15803d' }}>
            <Check size={16} />{t('profile.save')}
          </motion.button>
          {hasSaved && (
            <button type="button" onClick={remove}
              className="flex items-center gap-2 px-4 py-3 rounded-[12px] border text-sm font-semibold cursor-pointer"
              style={{ borderColor: 'var(--border)', background: 'var(--bg-muted)', color: 'var(--text-2)' }}>
              <Trash2 size={15} />{t('profile.remove')}
            </button>
          )}
        </div>

        <AnimatePresence>
          {saved && (
            <motion.div role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className="rounded-[18px] p-4 sm:p-5 border border-green-200 bg-green-50 text-green-900">
              <p className="font-semibold mb-1">{t('profile.saved')}</p>
              <p className="text-sm mb-3">{t('profile.savedHint')}</p>
              <div className="flex flex-wrap gap-2">
                {LINKS.map(({ to, key, Icon }) => (
                  <Link key={to} to={to}
                    className="no-underline inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-white border border-green-200 text-sm font-semibold text-green-800">
                    <Icon size={15} />{t(`common.nav.${key}`)}
                  </Link>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="text-[12px] flex gap-1.5 items-start" style={{ color: 'var(--text-3)' }}>
          <Lock size={13} className="shrink-0 mt-0.5" />{t('profile.privacy')}
        </p>
      </form>
    </div>
  );
}
