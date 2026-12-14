// The farmer's profile: saved only in this browser (localStorage), never sent to the server
// except where a page already sends that detail (e.g. the chat place).
import { useEffect, useState } from 'react';
import { STATES as MANDI_STATES } from './data/mandi';
import { stateLabel } from './i18n/states';

const KEY = 'profile';
const EVENT = 'profile-change';

// Crops a farmer can pick, and the name each part of the app uses for them:
// mandi = AGMARKNET commodity, dy = district yield crop, disease = disease model crop.
export const PROFILE_CROPS = [
  { key: 'paddy', group: 'cereals', mandi: 'paddy', dy: 'rice', disease: 'rice' },
  { key: 'wheat', group: 'cereals', mandi: 'wheat', dy: 'wheat', disease: 'wheat' },
  { key: 'maize', group: 'cereals', mandi: 'maize', dy: 'maize', disease: 'maize' },
  { key: 'bajra', group: 'cereals', mandi: 'bajra', dy: 'bajra' },
  { key: 'jowar', group: 'cereals', mandi: 'jowar', dy: 'jowar' },
  { key: 'ragi', group: 'cereals', dy: 'ragi' },
  { key: 'barley', group: 'cereals', dy: 'barley' },
  { key: 'gram', group: 'pulses', mandi: 'gram', dy: 'gram' },
  { key: 'arhar', group: 'pulses', mandi: 'arhar', dy: 'arhar' },
  { key: 'moong', group: 'pulses', mandi: 'moong', dy: 'moong' },
  { key: 'urad', group: 'pulses', mandi: 'urad', dy: 'urad', disease: 'blackgram' },
  { key: 'masoor', group: 'pulses', mandi: 'masoor', dy: 'masoor' },
  { key: 'mustard', group: 'oilseeds', mandi: 'mustard', dy: 'mustard' },
  { key: 'soyabean', group: 'oilseeds', mandi: 'soyabean', dy: 'soyabean', disease: 'soybean' },
  { key: 'groundnut', group: 'oilseeds', mandi: 'groundnut', dy: 'groundnut', disease: 'groundnut' },
  { key: 'sesamum', group: 'oilseeds', dy: 'sesamum' },
  { key: 'cotton', group: 'oilseeds', mandi: 'cotton', disease: 'cotton' },
  { key: 'potato', group: 'vegetables', mandi: 'potato', dy: 'potato', disease: 'potato' },
  { key: 'onion', group: 'vegetables', mandi: 'onion', dy: 'onion' },
  { key: 'tomato', group: 'vegetables', mandi: 'tomato', disease: 'tomato' },
  { key: 'cauliflower', group: 'vegetables', mandi: 'cauliflower', disease: 'cauliflower' },
  { key: 'cabbage', group: 'vegetables', mandi: 'cabbage', disease: 'cabbage' },
  { key: 'brinjal', group: 'vegetables', mandi: 'brinjal', disease: 'brinjal' },
  { key: 'bhindi', group: 'vegetables', mandi: 'bhindi' },
  { key: 'green_chilli', group: 'vegetables', mandi: 'green_chilli', disease: 'chilli' },
  { key: 'peas', group: 'vegetables', mandi: 'peas' },
  { key: 'garlic', group: 'vegetables', mandi: 'garlic', dy: 'garlic', disease: 'garlic' },
  { key: 'ginger', group: 'vegetables', mandi: 'ginger', dy: 'ginger' },
  { key: 'banana', group: 'fruits', mandi: 'banana', dy: 'banana', disease: 'banana' },
  { key: 'mango', group: 'fruits', mandi: 'mango' },
  { key: 'apple', group: 'fruits', mandi: 'apple', disease: 'apple' },
  { key: 'coconut', group: 'fruits', mandi: 'coconut' },
  { key: 'sugarcane', group: 'other', dy: 'sugarcane', disease: 'sugarcane' },
  { key: 'turmeric', group: 'other', dy: 'turmeric' },
];
export const CROP_GROUPS = ['cereals', 'pulses', 'oilseeds', 'vegetables', 'fruits', 'other'];
const BY_KEY = Object.fromEntries(PROFILE_CROPS.map(c => [c.key, c]));
export const MAX_CROPS = 6;
export const UNITS = ['acre', 'ha'];

/** Crop label key in the translations (mandi name where there is one). */
export const cropLabelKey = c => (c.mandi ? `mandi.commodities.${c.mandi}` : `districtYield.crops.${c.dy}`);

const EMPTY = { name: '', state: '', district: '', crops: [], land: '', unit: 'acre' };

function clean(p) {
  if (!p || typeof p !== 'object') return null;
  const out = {
    name: typeof p.name === 'string' ? p.name.slice(0, 40) : '',
    state: typeof p.state === 'string' ? p.state : '',
    district: typeof p.district === 'string' ? p.district : '',
    crops: Array.isArray(p.crops) ? p.crops.filter(k => BY_KEY[k]).slice(0, MAX_CROPS) : [],
    land: Number(p.land) > 0 ? String(p.land) : '',
    unit: UNITS.includes(p.unit) ? p.unit : 'acre',
  };
  return out.name || out.state || out.crops.length || out.land ? out : null;
}

/** The saved profile, or null when there isn't one. */
export function loadProfile() {
  try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return null; }
}

export const emptyProfile = () => ({ ...EMPTY, crops: [] });

/** Mandi data spells some states differently ("Chattisgarh", "Pondicherry"); '' if it has no data for the state. */
export function mandiState(state) {
  if (!state) return '';
  const want = stateLabel(state, 'en');
  return MANDI_STATES.find(s => stateLabel(s, 'en') === want) || '';
}

/** "Nashik, Maharashtra" */
export const placeOf = p => [p?.district, p?.state && stateLabel(p.state, 'en')].filter(Boolean).join(', ');

export const profileCrops = p => (p?.crops || []).map(k => BY_KEY[k]).filter(Boolean);

function set(key, value) {
  try {
    if (value) localStorage.setItem(key, value); else localStorage.removeItem(key);
  } catch { /* storage unavailable */ }
}

/**
 * Save the profile and start each page from it. Pages keep their own choices after this;
 * saving again resets them to the profile.
 */
export function saveProfile(p) {
  const c = clean(p);
  if (!c) { clearProfile(); return null; }
  set(KEY, JSON.stringify(c));
  const crops = profileCrops(c);
  if (c.state && c.district) {
    set('dy.state', c.state);
    set('dy.district', c.district);
    set('chat.place', placeOf(c));
  }
  set('dy.combo', '');                         // let the yield page pick the farmer's crop
  if (c.land) set('dy.unit', c.unit);
  if (c.state) set('mandi.state', mandiState(c.state));
  const m = crops.find(x => x.mandi);
  if (m) set('mandi.commodity', m.mandi);
  const d = crops.find(x => x.disease);
  if (d) set('disease.crop', d.disease);
  window.dispatchEvent(new Event(EVENT));
  return c;
}

export function clearProfile() {
  set(KEY, '');
  window.dispatchEvent(new Event(EVENT));
}

/** Current profile (or null); updates when it is saved or cleared. */
export function useProfile() {
  const [p, setP] = useState(loadProfile);
  useEffect(() => {
    const update = () => setP(loadProfile());
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('storage', update); };
  }, []);
  return p;
}
