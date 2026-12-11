import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from './en';
import hi from './hi';

const DICTS = { en, hi };

export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'hi', label: 'हिन्दी', short: 'हि' },
];

const lookup = (dict, key) =>
  key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dict);

const interpolate = (s, vars) =>
  typeof s === 'string' && vars
    ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m))
    : s;

function initialLang() {
  const saved = localStorage.getItem('lang');
  if (DICTS[saved]) return saved;
  return (navigator.language || '').toLowerCase().startsWith('hi') ? 'hi' : 'en';
}

const I18nContext = createContext(null);

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem('lang', lang);
  }, [lang]);

  /** t('a.b.c', {var}) → string (or array/object for list entries). Falls back to English, then the key. */
  const t = useCallback((key, vars) => {
    let v = lookup(DICTS[lang], key);
    if (v === undefined) v = lookup(en, key);
    if (v === undefined) {
      if (process.env.NODE_ENV !== 'production') console.warn(`[i18n] missing key: ${key}`);
      return key;
    }
    return interpolate(v, vars);
  }, [lang]);

  /** Like t(), but returns `fallback` (default: last key segment) when the key is missing in every language. */
  const tOr = useCallback((key, fallback) => {
    const v = lookup(DICTS[lang], key) ?? lookup(en, key);
    return v === undefined ? (fallback ?? key.split('.').pop()) : v;
  }, [lang]);

  const value = useMemo(() => ({
    lang, setLang, t, tOr,
    // Indian digit grouping (1,23,456) with Latin digits in both languages
    num: (n, opts) => Number(n).toLocaleString('en-IN', opts),
  }), [lang, t, tOr]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);

/* ── Domain helpers ───────────────────────────────────────── */

/** Crop label from the crop-recommendation model (e.g. "rice", "kidneybeans"). */
export const cropLabel = (tOr, name) => tOr(`crops.${String(name).toLowerCase()}`, name);

/** Crop label from the yield model (e.g. "Rice, paddy"). */
export const yieldCropLabel = (tOr, name) => tOr(`yieldCrops.${name}`, name);

/** Model feature name (e.g. "npk_ratio") → readable label. */
export const featureLabel = (tOr, name) => tOr(`features.${name}`, name);

/** PlantVillage class (e.g. "Tomato___Late_blight") → "Tomato — Late blight" in the current language. */
export function diseaseLabel(tOr, cls) {
  const [plant = '', disease = ''] = String(cls).split('___');
  const pretty = s => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const p = tOr(`plants.${plant}`, pretty(plant));
  const d = tOr(`diseaseNames.${disease}`, pretty(disease));
  return d ? `${p} — ${d}` : p;
}

/** Localised SHAP summary sentence built from the top contribution. */
export function shapSummary(t, tOr, contributions, digits = 3) {
  if (!contributions?.length) return '';
  const top = contributions[0];
  const v = Math.abs(top.shap_value) > 100
    ? Math.round(top.shap_value).toLocaleString('en-IN')
    : top.shap_value.toFixed(digits);
  return t('shap.summary', {
    feature: featureLabel(tOr, top.feature),
    value: `${top.shap_value >= 0 ? '+' : ''}${v}`,
  });
}
