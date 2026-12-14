// Smoke tests: every page renders in English and Hindi with no missing translations,
// and the weather page shows the forecast returned by the API. Run: npm test
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import App from './App';
import { LanguageProvider } from './i18n';
import en from './i18n/en';
import hi from './i18n/hi';
import * as api from './api';

jest.mock('./api', () => ({
  __esModule: true,
  API_ORIGIN: '',
  default: {},
  checkHealth: jest.fn(),
  getSupportedCrops: jest.fn(),
  predictCrop: jest.fn(),
  predictYield: jest.fn(),
  detectDisease: jest.fn(),
  getDiseaseCrops: jest.fn(),
  explainPrediction: jest.fn(),
  getWeather: jest.fn(),
  getMandiPrices: jest.fn(),
  getDistrictYieldOptions: jest.fn(),
  getDistrictCrops: jest.fn(),
  getDistrictForecast: jest.fn(),
  sendChat: jest.fn(),
  getChatStatus: jest.fn(),
}));

// jsdom lacks these browser APIs used by framer-motion and the theme toggle
beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
  window.scrollTo = () => {};
  HTMLCanvasElement.prototype.getContext = () => null;
  URL.createObjectURL = () => 'blob:leaf';
  URL.revokeObjectURL = () => {};
});

const DISEASE_CROPS = {
  crops: [
    { crop: 'rice', diseases: ['blast', 'brown spot', 'healthy'], accuracy: 91.2 },
    { crop: 'wheat', diseases: ['yellow rust', 'leaf rust', 'healthy'], accuracy: 88.4 },
  ],
  accuracy_within_crop: 90.5, top3_within_crop: 98.1, test_images: 9000,
};

let container, root, warn;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  // CRA's jest config resets mocks before each test, so set implementations here
  api.checkHealth.mockResolvedValue({ data: { status: 'healthy' } });
  api.getSupportedCrops.mockResolvedValue({ data: { crops: ['Maize', 'Rice, paddy', 'Wheat'] } });
  api.getDiseaseCrops.mockResolvedValue({ data: DISEASE_CROPS });
  api.getChatStatus.mockResolvedValue({ data: { available: true, model: 'claude-opus-5-5' } });
  api.getDistrictYieldOptions.mockResolvedValue({ data: { states: { Punjab: ['Ludhiana', 'Patiala'] }, crops: ['wheat'], last_year: 2022 } });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  warn.mockRestore();
  localStorage.clear();
});

const flush = () => act(() => new Promise(r => setTimeout(r, 0)));

async function renderAt(path, lang) {
  localStorage.setItem('lang', lang);
  window.history.pushState({}, '', path);
  await act(async () => {
    root.render(<LanguageProvider><App /></LanguageProvider>);
  });
  await flush();
}

const missingKeys = () => warn.mock.calls.filter(c => String(c[0]).includes('[i18n] missing key'));

const PAGES = [
  ['/', d => d.dashboard.heroLine2],
  ['/crop', d => d.crop.title],
  ['/yield', d => d.yieldPage.title],
  ['/disease', d => d.disease.title],
  ['/weather', d => d.weather.title],
  ['/mandi', d => d.mandi.title],
  ['/chat', d => d.chat.title],
  ['/explain', d => d.explain.subtitle],
];

describe.each([['en', en], ['hi', hi]])('%s', (lang, dict) => {
  test.each(PAGES)('renders %s', async (path, pick) => {
    await renderAt(path, lang);
    expect(container.textContent).toContain(pick(dict));
    expect(container.textContent).toContain(dict.common.nav.weather);
    expect(document.documentElement.lang).toBe(lang);
    expect(missingKeys()).toEqual([]);
  });
});

test('language toggle switches English → Hindi', async () => {
  await renderAt('/crop', 'en');
  const toggle = [...container.querySelectorAll('button')].find(b => b.textContent.includes('हिन्दी'));
  await act(async () => toggle.click());
  expect(container.textContent).toContain(hi.crop.title);
  expect(localStorage.getItem('lang')).toBe('hi');
});

test('weather page shows current advice and 5-day forecast in Hindi', async () => {
  api.getWeather.mockResolvedValue({
    data: {
      location: 'Pune', country: 'IN', temperature: 33, humidity: 40, description: 'साफ़ आसमान',
      condition: 'Clear', wind_speed: 2.5,
      advisories: [{ type: 'heat', text: 'तापमान अधिक (33°C)' }],
      forecast: [
        { date: '2026-12-11', day_label: 'आज', temp_min: 18, temp_max: 33, humidity: 40, rain_mm: 0, rain_chance: 0, wind_max: 3, condition: 'Clear', description: 'साफ़' },
        { date: '2026-12-12', day_label: 'कल', temp_min: 19, temp_max: 31, humidity: 70, rain_mm: 12.5, rain_chance: 80, wind_max: 6, condition: 'Rain', description: 'बारिश' },
      ],
      forecast_advisories: [{ type: 'rain', text: 'कल बारिश की संभावना' }],
    },
  });
  await renderAt('/weather', 'hi');
  const pune = [...container.querySelectorAll('button')].find(b => b.textContent === 'पुणे');
  await act(async () => pune.click());
  await flush();

  expect(api.getWeather).toHaveBeenCalledWith({ city: 'Pune', lang: 'hi' });
  const text = container.textContent;
  expect(text).toContain(hi.weather.forecastTitle);
  expect(text).toContain('कल बारिश की संभावना');
  expect(text).toContain('12.5 मिमी');
  expect(text).toContain('80% संभावना');
  expect(missingKeys()).toEqual([]);
});

test('mandi page shows best, typical and lowest prices for the chosen crop in Hindi', async () => {
  api.getMandiPrices.mockResolvedValue({
    data: {
      commodity: 'wheat', state: 'Punjab', unit: 'INR/quintal', limited: true, stale: false,
      records: [
        { state: 'Punjab', district: 'Patiala', market: 'Patiala APMC', variety: 'Local', grade: 'FAQ', arrival_date: '2026-12-11', min_price: 2500, max_price: 2700, modal_price: 2650 },
        { state: 'Punjab', district: 'Ludhiana', market: 'Khanna APMC', variety: 'Dara', grade: 'FAQ', arrival_date: '2026-12-11', min_price: 2400, max_price: 2550, modal_price: 2500 },
        { state: 'Punjab', district: 'Sangrur', market: 'Dhuri APMC', variety: 'Local', grade: 'FAQ', arrival_date: '2026-12-11', min_price: 2380, max_price: 2420, modal_price: 2400 },
      ],
      summary: { reports: 3, markets: 3, highest: 2650, highest_market: 'Patiala APMC', highest_district: 'Patiala', lowest: 2400, median: 2500, latest_date: '2026-12-11' },
    },
  });
  localStorage.setItem('mandi.state', 'Punjab');
  await renderAt('/mandi', 'hi');
  expect(api.getMandiPrices).not.toHaveBeenCalled();          // nothing picked yet
  expect(container.textContent).toContain(hi.mandi.pickPrompt);

  const wheat = [...container.querySelectorAll('button')].find(b => b.textContent === 'गेहूँ');
  await act(async () => wheat.click());
  await flush();

  expect(api.getMandiPrices).toHaveBeenCalledWith({ commodity: 'wheat', state: 'Punjab' });
  const text = container.textContent;
  expect(text).toContain('गेहूँ · पंजाब');
  expect(text).toContain('₹2,650');                            // best price
  expect(text).toContain('≈ ₹26.5/किलो');
  expect(text).toContain('Patiala APMC, Patiala में');
  expect(text).toContain(hi.mandi.limited);
  expect(localStorage.getItem('mandi.commodity')).toBe('wheat');
  expect(missingKeys()).toEqual([]);
});

test('mandi page explains when the price service is down', async () => {
  api.getMandiPrices.mockRejectedValue({ response: { status: 502, data: { detail: 'Mandi price service unavailable.' } } });
  localStorage.setItem('mandi.commodity', 'onion');
  await renderAt('/mandi', 'en');
  await flush();
  expect(api.getMandiPrices).toHaveBeenCalledWith({ commodity: 'onion', state: undefined });
  expect(container.textContent).toContain(en.mandi.unavailable);
});

const FORECAST = {
  state: 'Punjab', district: 'Ludhiana', crop: 'wheat', season: 'Rabi', unit: 't/ha',
  last_reported: 2022, last_reported_label: '2022-23',
  forecast: {
    year: 2023, label: '2023-24', yield: 4.714, low: 3.935, high: 5.294, recent_avg: 4.603,
  },
  rainfall: { normal_mm: 95, dry: { seasons: 6, avg_change_pct: -4.2 }, wet: { seasons: 1, avg_change_pct: null }, by_year: [] },
  history: [
    { year: 2020, label: '2020-21', yield: 4.97, area: 249700, production: 1241000 },
    { year: 2021, label: '2021-22', yield: 4.275, area: 244200, production: 1044000 },
    { year: 2022, label: '2022-23', yield: 4.591, area: 244700, production: 1123000 },
  ],
  state_history: [{ year: 2020, yield: 4.8 }, { year: 2021, yield: 4.3 }, { year: 2022, yield: 4.6 }],
  national_history: [{ year: 2020, yield: 3.5 }, { year: 2021, yield: 3.5 }, { year: 2022, yield: 3.6 }],
  comparison: { from_label: '2020-21', to_label: '2022-23', district: 4.612, state: 4.585, india: 3.609, rank: 11, districts: 23 },
  model: { model: { median_pct_error: 9.47, within_20pct: 72.8 }, baseline_3yr_avg: { median_pct_error: 10.46 }, test_years: ['2021-22', '2022-23'] },
};

test('yield page forecasts a remembered district in Hindi and converts to quintal/acre', async () => {
  api.getDistrictCrops.mockResolvedValue({ data: { options: [{ crop: 'wheat', season: 'Rabi', last_year: 2022, years: 25, area: 246200 }] } });
  api.getDistrictForecast.mockResolvedValue({ data: FORECAST });
  localStorage.setItem('dy.state', 'Punjab');
  localStorage.setItem('dy.district', 'Ludhiana');
  await renderAt('/yield', 'hi');
  await flush(); await flush();

  expect(api.getDistrictCrops).toHaveBeenCalledWith({ state: 'Punjab', district: 'Ludhiana' });
  expect(api.getDistrictForecast).toHaveBeenCalledWith({ state: 'Punjab', district: 'Ludhiana', crop: 'wheat', season: 'Rabi' });
  const text = container.textContent;
  expect(text).toContain('गेहूँ · रबी');
  expect(text).toContain('2023-24 के लिए अनुमानित उपज');
  expect(text).toContain('≈ 19.1 क्विंटल प्रति एकड़');                 // 4.714 t/ha × 10 × 0.4047
  expect(text).toContain('पंजाब के 23 ज़िलों में गेहूँ की उपज में 11वाँ स्थान');
  expect(text).toContain('ऐसे 6 सीज़न में उपज पिछले 3 सीज़न से औसतन 4% कम रही');
  expect(text).toContain('ऐसे सिर्फ़ 1 सीज़न दर्ज हैं');
  expect(missingKeys()).toEqual([]);

  // entering 2 acres shows the expected harvest
  const input = container.querySelector('#dy-area');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  await act(async () => { setter.call(input, '2'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(container.textContent).toContain('≈ 38.2 क्विंटल');           // 19.08 quintal/acre × 2
});

test('yield page global tab still shows the FAO model', async () => {
  localStorage.setItem('yield.tab', 'global');
  await renderAt('/yield', 'en');
  expect(container.textContent).toContain(en.yieldPage.inputsTitle);
  expect(api.getSupportedCrops).toHaveBeenCalled();
});

test('disease page sends the chosen crop and shows Hindi names and advice', async () => {
  api.detectDisease.mockResolvedValue({ data: {
    crop: 'wheat', disease: 'yellow rust', confidence: 0.91, is_healthy: false, crop_given: true, crop_match: 0.2,
    top_3: [{ crop: 'wheat', disease: 'yellow rust', probability: 0.91 }, { crop: 'wheat', disease: 'leaf rust', probability: 0.06 }],
  } });
  await renderAt('/disease', 'hi');
  await flush();

  const wheat = [...container.querySelectorAll('[role=radio]')].find(b => b.textContent === hi.disease.crops.wheat);
  await act(async () => wheat.click());
  expect(container.textContent).toContain('गेहूँ: जाँच में 88.4% सही');

  const input = container.querySelector('input[type=file]');
  const file = new File(['x'], 'leaf.jpg', { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { value: [file] });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush(); await flush();
  const detect = [...container.querySelectorAll('button')].find(b => b.textContent.includes(hi.disease.detect));
  await act(async () => detect.click());
  await flush();

  expect(api.detectDisease).toHaveBeenCalledWith(file, 'wheat');
  const text = container.textContent;
  expect(text).toContain(hi.disease.names['yellow rust']);
  expect(text).toContain(hi.disease.names['leaf rust']);
  expect(text).toContain(hi.disease.advice['wheat/yellow rust'].treat);
  expect(text).toContain('यह फ़ोटो गेहूँ की पत्ती जैसी कम लग रही है');      // crop_match below 0.35
  expect(text).toContain(hi.disease.types.fungal);
  expect(missingKeys()).toEqual([]);
  expect(localStorage.getItem('disease.crop')).toBe('wheat');
});

test('disease page falls back to general advice by cause', async () => {
  api.detectDisease.mockResolvedValue({ data: {
    crop: 'rice', disease: 'bacterial panicle blight', confidence: 0.5, is_healthy: false, crop_given: false, crop_match: null,
    top_3: [{ crop: 'rice', disease: 'bacterial panicle blight', probability: 0.5 }],
  } });
  await renderAt('/disease', 'en');
  await flush();
  const input = container.querySelector('input[type=file]');
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'leaf.png', { type: 'image/png' })] });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush(); await flush();
  await act(async () => [...container.querySelectorAll('button')].find(b => b.textContent.includes(en.disease.detect)).click());
  await flush();

  expect(api.detectDisease).toHaveBeenCalledWith(expect.any(File), undefined);
  const text = container.textContent;
  expect(text).toContain(en.disease.typeAdvice.bacterial.treat);
  expect(text).toContain('Crop recognised from the photo: Rice (paddy)');
  expect(text).toContain(en.disease.lowConfidence);
  expect(missingKeys()).toEqual([]);
});

const buttonWith = text => [...container.querySelectorAll('button')].find(b => b.textContent.includes(text));

test('chat answers a suggested question in Hindi and shows which data it checked', async () => {
  api.sendChat.mockResolvedValue({ data: { reply: 'आज लासलगांव में प्याज़ ₹1,850 प्रति क्विंटल है।', tools_used: ['get_mandi_prices'], model: 'claude-opus-5-5' } });
  localStorage.setItem('chat.place', 'Nashik, Maharashtra');
  await renderAt('/chat', 'hi');
  await flush();

  const q = hi.chat.suggestions[0];
  await act(async () => buttonWith(q).click());
  await flush();

  expect(api.sendChat).toHaveBeenCalledWith({ messages: [{ role: 'user', content: q }], lang: 'hi', place: 'Nashik, Maharashtra' });
  const text = container.textContent;
  expect(text).toContain(q);
  expect(text).toContain('₹1,850 प्रति क्विंटल');
  expect(text).toContain(hi.chat.tools.get_mandi_prices);
  expect(text).toContain(hi.chat.disclaimer);
  expect(missingKeys()).toEqual([]);
  expect(JSON.parse(localStorage.getItem('chat.messages'))).toHaveLength(2);
});

test('chat keeps the question when the service is busy', async () => {
  api.sendChat.mockRejectedValue({ response: { status: 429 } });
  await renderAt('/chat', 'en');
  await flush();
  const q = en.chat.suggestions[1];
  await act(async () => buttonWith(q).click());
  await flush();

  expect(container.textContent).toContain(en.chat.busy);
  expect(container.querySelector('textarea').value).toBe(q);
  expect(JSON.parse(localStorage.getItem('chat.messages'))).toEqual([]);
});

test('chat explains when the assistant is not set up', async () => {
  api.getChatStatus.mockResolvedValue({ data: { available: false } });
  await renderAt('/chat', 'en');
  await flush();
  expect(container.textContent).toContain(en.chat.unavailable);
  expect(container.querySelector('textarea').disabled).toBe(true);
  expect(buttonWith(en.chat.suggestions[0]).disabled).toBe(true);
});

test('phone tab bar opens "More" and goes to a page in Hindi', async () => {
  await renderAt('/', 'hi');
  const bar = container.querySelector('[data-testid="bottom-nav"]');
  const tabs = [...bar.querySelectorAll('a, button')].map(e => e.textContent);
  expect(tabs).toEqual([hi.common.nav.home, hi.common.nav.disease, hi.common.nav.mandi, hi.common.nav.chat, hi.common.nav.more]);

  const more = bar.querySelector('button');
  await act(async () => more.click());
  const sheet = container.querySelector('[role="dialog"]');
  expect(sheet.textContent).toContain(hi.common.nav.weather);
  expect(more.getAttribute('aria-expanded')).toBe('true');

  const weather = [...sheet.querySelectorAll('a')].find(a => a.textContent === hi.common.nav.weather);
  await act(async () => weather.click());
  await flush();
  expect(window.location.pathname).toBe('/weather');
  expect(container.textContent).toContain(hi.weather.title);
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(missingKeys()).toEqual([]);
});

test('mandi page shows the last crop picked even if an earlier answer arrives late', async () => {
  const priced = (commodity, market, price) => ({
    data: {
      commodity, state: '', unit: 'INR/quintal', limited: false, stale: false,
      records: [{ state: 'Punjab', district: 'Patiala', market, variety: 'Local', grade: 'FAQ', arrival_date: '2026-12-11', min_price: price, max_price: price, modal_price: price }],
      summary: { reports: 1, markets: 1, highest: price, highest_market: market, highest_district: 'Patiala', lowest: price, median: price, latest_date: '2026-12-11' },
    },
  });
  let finishWheat;
  api.getMandiPrices.mockImplementation(({ commodity }) => (commodity === 'wheat'
    ? new Promise(r => { finishWheat = () => r(priced('wheat', 'Wheat Mandi', 2650)); })
    : Promise.resolve(priced('onion', 'Onion Mandi', 1800))));
  await renderAt('/mandi', 'en');
  const chip = name => [...container.querySelectorAll('button')].find(b => b.textContent === name);
  await act(async () => chip(en.mandi.commodities.wheat).click());
  await act(async () => chip(en.mandi.commodities.onion).click());
  await flush();
  await act(async () => finishWheat());
  // let the result panel's exit/enter animation finish
  await act(() => new Promise(r => setTimeout(r, 1000)));
  expect(container.textContent).toContain('Onion Mandi');
  expect(container.textContent).not.toContain('Wheat Mandi');
});

describe('voice typing', () => {
  // Stand-in for the browser's speech recognition
  class FakeRec {
    constructor() { FakeRec.all.push(this); }
    start() { this.started = true; }
    stop() { this.onend?.(); }
    abort() { this.onerror?.({ error: 'aborted' }); this.onend?.(); }
  }
  const latest = () => FakeRec.all[FakeRec.all.length - 1];
  const hear = (text) => act(() => latest().onresult?.({ results: [[{ transcript: text }]] }));
  const end = () => act(() => latest().onend());
  const fail = (error) => act(() => { latest().onerror({ error }); latest().onend(); });
  const mic = () => container.querySelectorAll('button[aria-pressed]');
  const typeInto = (el, v) => act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  beforeEach(() => { FakeRec.all = []; window.webkitSpeechRecognition = FakeRec; });
  afterEach(() => { delete window.webkitSpeechRecognition; });

  test('asks once about privacy, then types spoken Hindi after what is already written', async () => {
    await renderAt('/chat', 'hi');
    await flush();
    const box = container.querySelector('textarea');
    const askMic = mic()[1];                         // [0] is the place field
    expect(askMic.getAttribute('aria-label')).toBe(hi.voice.start);

    await act(async () => askMic.click());
    expect(container.textContent).toContain(hi.voice.privacy);
    await act(async () => buttonWith(hi.voice.cancel).click());
    expect(container.textContent).not.toContain(hi.voice.privacy);
    expect(FakeRec.all).toHaveLength(0);

    await typeInto(box, 'मेरे खेत में');
    await act(async () => askMic.click());
    await act(async () => buttonWith(hi.voice.allow).click());
    expect(latest().lang).toBe('hi-IN');
    expect(latest().started).toBe(true);
    expect(askMic.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain(hi.voice.listening);

    await hear('गेहूं');                              // words arrive while still speaking
    await hear('गेहूं में पीला रतुआ है');
    expect(box.value).toBe('मेरे खेत में गेहूं में पीला रतुआ है');
    await end();
    expect(askMic.getAttribute('aria-pressed')).toBe('false');
    expect(container.textContent).not.toContain(hi.voice.listening);
    expect(api.sendChat).not.toHaveBeenCalled();     // the farmer checks it and sends

    await act(async () => askMic.click());           // no second privacy question
    expect(container.textContent).not.toContain(hi.voice.privacy);
    expect(FakeRec.all).toHaveLength(2);
    expect(missingKeys()).toEqual([]);
  });

  test('explains a blocked microphone and silence', async () => {
    localStorage.setItem('voice.ok', '1');
    await renderAt('/chat', 'en');
    await flush();
    await act(async () => mic()[1].click());
    await fail('not-allowed');
    expect(container.textContent).toContain(en.voice.denied);

    await act(async () => mic()[1].click());
    expect(container.textContent).not.toContain(en.voice.denied);
    await end();
    expect(container.textContent).toContain(en.voice.noSpeech);
  });

  test('sending stops listening so late words do not refill the box', async () => {
    localStorage.setItem('voice.ok', '1');
    api.sendChat.mockResolvedValue({ data: { reply: 'ok', tools_used: [] } });
    await renderAt('/chat', 'en');
    await flush();
    const box = container.querySelector('textarea');
    await act(async () => mic()[1].click());
    const rec = latest();
    await hear('onion price in Nashik');
    await act(async () => container.querySelector('form button[type=submit]').click());
    await flush();
    expect(api.sendChat).toHaveBeenCalledTimes(1);
    expect(rec.onresult).toBeNull();
    expect(box.value).toBe('');
    expect(container.textContent).not.toContain(en.voice.noSpeech);
  });

  test('weather city listens in English even in Hindi and replaces the old name', async () => {
    localStorage.setItem('voice.ok', '1');
    await renderAt('/weather', 'hi');
    await flush();
    const city = container.querySelector('input[type=text]');
    await typeInto(city, 'Delhi');
    await act(async () => mic()[0].click());
    expect(latest().lang).toBe('en-IN');
    await hear('Varanasi');
    expect(city.value).toBe('Varanasi');
  });

  test('no mic where the browser cannot do voice typing', async () => {
    delete window.webkitSpeechRecognition;
    await renderAt('/chat', 'en');
    await flush();
    expect(mic()).toHaveLength(0);
  });
});

describe('farmer profile', () => {
  const choose = (el, v) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const chip = text => [...container.querySelectorAll('button[aria-pressed]')].find(b => b.textContent === text);
  const save = profile => localStorage.setItem('profile', JSON.stringify(profile));

  test('saving in Hindi sets up the other pages', async () => {
    await renderAt('/profile', 'hi');
    await flush();
    expect(container.querySelector('a[href="/profile"] .bg-amber-500')).not.toBeNull();   // "not set up" dot

    await choose(container.querySelector('#pf-name'), 'रमेश');
    await choose(container.querySelector('#pf-state'), 'Punjab');
    await choose(container.querySelector('#pf-district'), 'Ludhiana');
    await act(async () => chip(hi.mandi.commodities.wheat).click());
    await act(async () => chip(hi.mandi.commodities.paddy).click());
    await choose(container.querySelector('#pf-land'), '5');
    await act(async () => buttonWith(hi.profile.save).click());

    expect(container.textContent).toContain(hi.profile.saved);
    expect(JSON.parse(localStorage.getItem('profile'))).toEqual(
      { name: 'रमेश', state: 'Punjab', district: 'Ludhiana', crops: ['wheat', 'paddy'], land: '5', unit: 'acre' });
    expect(localStorage.getItem('mandi.state')).toBe('Punjab');
    expect(localStorage.getItem('mandi.commodity')).toBe('wheat');
    expect(localStorage.getItem('disease.crop')).toBe('wheat');
    expect(localStorage.getItem('dy.state')).toBe('Punjab');
    expect(localStorage.getItem('dy.district')).toBe('Ludhiana');
    expect(localStorage.getItem('chat.place')).toBe('Ludhiana, Punjab');
    expect(container.querySelector('a[href="/profile"] .bg-amber-500')).toBeNull();
    expect(missingKeys()).toEqual([]);
  });

  test('asks for the district and limits the number of crops', async () => {
    await renderAt('/profile', 'en');
    await flush();
    await choose(container.querySelector('#pf-state'), 'Punjab');
    await act(async () => buttonWith(en.profile.save).click());
    expect(container.textContent).toContain(en.profile.pickDistrict);
    expect(localStorage.getItem('profile')).toBeNull();

    for (const k of ['wheat', 'paddy', 'maize', 'bajra', 'jowar', 'gram', 'moong']) {
      await act(async () => chip(en.mandi.commodities[k]).click());
    }
    expect(container.textContent).toContain(en.profile.tooManyCrops.replace('{max}', '6'));
    expect(chip(en.mandi.commodities.moong).getAttribute('aria-pressed')).toBe('false');
  });

  test('mandi names differ for some states', () => {
    const { mandiState } = require('./profile');
    expect(mandiState('Chhattisgarh')).toBe('Chattisgarh');
    expect(mandiState('Jammu And Kashmir')).toBe('Jammu and Kashmir');
    expect(mandiState('Puducherry')).toBe('Pondicherry');
    expect(mandiState('Punjab')).toBe('Punjab');
    expect(mandiState('Ladakh')).toBe('');          // no mandi data: all India
  });

  test('home page invites setting up, then shows the farm with shortcuts', async () => {
    await renderAt('/', 'en');
    expect(container.querySelector('[data-testid=farm-card]').textContent).toContain(en.profile.setUpTitle);

    act(() => root.unmount());
    root = createRoot(container);
    save({ name: 'Ramesh', state: 'Punjab', district: 'Ludhiana', crops: ['paddy', 'wheat'], land: '2.5', unit: 'acre' });
    await renderAt('/', 'hi');
    const text = container.querySelector('[data-testid=farm-card]').textContent;
    expect(text).toContain('नमस्ते, Ramesh जी');
    expect(text).toContain('Ludhiana, पंजाब');
    expect(text).toContain(`2.5 ${hi.districtYield.acre}`);
    expect(text).toContain('धान का भाव');
    expect(text).toContain('Ludhiana का मौसम');
  });

  test('mandi shows the farmer\'s crops first', async () => {
    api.getMandiPrices.mockResolvedValue({ data: { records: [], summary: null } });
    save({ state: 'Punjab', district: 'Ludhiana', crops: ['potato', 'sugarcane', 'wheat'] });
    await renderAt('/mandi', 'en');
    const labels = [...container.querySelectorAll('span')].filter(x => x.textContent === en.profile.yourCrops || x.textContent === en.mandi.groups.cereals);
    expect(labels.map(x => x.textContent)).toEqual([en.profile.yourCrops, en.mandi.groups.cereals]);   // listed first
    expect([...labels[0].nextElementSibling.querySelectorAll('button')].map(b => b.textContent))
      .toEqual([en.mandi.commodities.potato, en.mandi.commodities.wheat]);                      // sugarcane has no mandi data
  });

  test('weather opens on the saved district and explains an unknown name', async () => {
    api.getWeather.mockRejectedValue({ response: { status: 404 } });
    save({ state: 'Maharashtra', district: 'Ahilyanagar' });
    await renderAt('/weather', 'en');
    await flush();
    expect(api.getWeather).toHaveBeenCalledWith({ city: 'Ahilyanagar,IN', lang: 'en' });
    expect(container.querySelector('input[type=text]').value).toBe('Ahilyanagar');
    expect(container.textContent).toContain(en.weather.profileNotFound.replace('{name}', 'Ahilyanagar'));
  });

  test('yield page picks the farmer\'s crop and land', async () => {
    api.getDistrictCrops.mockResolvedValue({ data: { options: [
      { crop: 'wheat', season: 'Rabi', last_year: 2022, years: 25, area: 246200 },
      { crop: 'rice', season: 'Kharif', last_year: 2022, years: 25, area: 250000 },
    ] } });
    api.getDistrictForecast.mockResolvedValue({ data: FORECAST });
    await renderAt('/', 'en');
    act(() => root.unmount());
    root = createRoot(container);
    const { saveProfile } = require('./profile');
    saveProfile({ state: 'Punjab', district: 'Ludhiana', crops: ['paddy'], land: '2', unit: 'ha' });
    await renderAt('/yield', 'en');
    await flush(); await flush();
    expect(api.getDistrictForecast).toHaveBeenCalledWith({ state: 'Punjab', district: 'Ludhiana', crop: 'rice', season: 'Kharif' });
    expect(container.querySelector('#dy-area').value).toBe('2');
  });
});

describe('offline and install', () => {
  const PRICES = {
    commodity: 'wheat', state: 'Punjab', unit: 'INR/quintal', limited: false, stale: false,
    records: [{ state: 'Punjab', district: 'Patiala', market: 'Patiala APMC', variety: 'Local', grade: 'FAQ', arrival_date: '2026-12-11', min_price: 2500, max_price: 2700, modal_price: 2650 }],
    summary: { reports: 1, markets: 1, highest: 2650, highest_market: 'Patiala APMC', highest_district: 'Patiala', lowest: 2650, median: 2650, latest_date: '2026-12-11' },
  };
  const before = s => s.split('{time}')[0];
  let onLine;
  const goOffline = () => act(async () => { onLine.mockReturnValue(false); window.dispatchEvent(new Event('offline')); });
  const goOnline = () => act(async () => { onLine.mockReturnValue(true); window.dispatchEvent(new Event('online')); });
  beforeAll(() => { require('./offline').listenForInstall(); });
  beforeEach(() => { onLine = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true); });
  afterEach(() => onLine.mockRestore());

  test('saved mandi prices say how old they are, and refresh when back online', async () => {
    const at = new Date(2026, 11, 14, 10, 30).getTime();
    api.getMandiPrices.mockResolvedValue({ data: PRICES, savedAt: at });
    localStorage.setItem('mandi.state', 'Punjab');
    localStorage.setItem('mandi.commodity', 'wheat');
    onLine.mockReturnValue(false);
    await renderAt('/mandi', 'hi');
    await flush();
    const note = () => container.querySelector('[data-testid=saved-note]');
    expect(note().textContent).toContain(before(hi.offline.savedOffline));
    expect(note().textContent).toContain('10:30');
    expect(container.textContent).toContain('Patiala APMC');
    expect(container.querySelector('[data-testid=offline-bar]').textContent).toBe(hi.offline.bar);

    await goOnline();
    expect(container.querySelector('[data-testid=offline-bar]')).toBeNull();
    expect(note().textContent).toContain(before(hi.offline.savedServer));
    api.getMandiPrices.mockResolvedValue({ data: PRICES });
    await act(async () => buttonWith(hi.offline.refresh).click());
    await flush();
    expect(api.getMandiPrices).toHaveBeenCalledTimes(2);
    expect(note()).toBeNull();
    expect(missingKeys()).toEqual([]);
  });

  test('a saved yield forecast is marked too, with no refresh while offline', async () => {
    api.getDistrictCrops.mockResolvedValue({ data: { options: [{ crop: 'wheat', season: 'Rabi', last_year: 2022, years: 25, area: 246200 }] }, savedAt: 1 });
    api.getDistrictForecast.mockResolvedValue({ data: FORECAST, savedAt: Date.now() });
    localStorage.setItem('dy.state', 'Punjab');
    localStorage.setItem('dy.district', 'Ludhiana');
    onLine.mockReturnValue(false);
    await renderAt('/yield', 'en');
    await flush(); await flush();
    expect(container.querySelector('[data-testid=saved-note]').textContent).toContain(before(en.offline.savedOffline));
    expect(container.querySelector('[data-testid=saved-note] button')).toBeNull();     // no refresh while offline
  });

  test('without a saved copy, pages say the phone is offline instead of blaming the server', async () => {
    api.getMandiPrices.mockRejectedValue(new Error('Network Error'));
    localStorage.setItem('mandi.commodity', 'wheat');
    onLine.mockReturnValue(false);
    await renderAt('/mandi', 'en');
    await flush();
    expect(container.querySelector('[role=alert]').textContent).toBe(en.common.offline);
    expect(container.textContent).not.toContain(en.common.backendDown);
  });

  test('chat keeps earlier answers offline and does not claim it is switched off', async () => {
    localStorage.setItem('chat.messages', JSON.stringify([
      { role: 'user', content: 'गेहूँ में पानी कब दें?' }, { role: 'assistant', content: 'बुवाई के 21 दिन बाद पहली सिंचाई करें।' },
    ]));
    api.getChatStatus.mockRejectedValue(new Error('Network Error'));
    api.sendChat.mockRejectedValue(new Error('Network Error'));
    onLine.mockReturnValue(false);
    await renderAt('/chat', 'hi');
    await flush();
    expect(api.getChatStatus).not.toHaveBeenCalled();
    expect(container.textContent).toContain(hi.chat.offline);
    expect(container.textContent).not.toContain(hi.chat.unavailable);
    expect(container.textContent).toContain('बुवाई के 21 दिन बाद');

    const box = container.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'धान का भाव?');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => container.querySelector('form button[type=submit]').click());
    await flush();
    expect(container.textContent).toContain(hi.common.offline);
    expect(container.querySelector('textarea').value).toBe('धान का भाव?');     // kept to send later

    api.getChatStatus.mockResolvedValue({ data: { available: true } });
    await goOnline();
    await flush();
    expect(api.getChatStatus).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain(hi.chat.offline);
  });

  test('home page offers to install the app, and remembers "not now"', async () => {
    await renderAt('/', 'en');
    expect(container.querySelector('[data-testid=install-card]')).toBeNull();      // browser has not offered yet

    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: jest.fn(), userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    await act(async () => window.dispatchEvent(offer));
    expect(offer.defaultPrevented).toBe(true);
    const card = () => container.querySelector('[data-testid=install-card]');
    expect(card().textContent).toContain(en.offline.installTitle);

    await act(async () => buttonWith(en.offline.notNow).click());
    expect(card()).toBeNull();
    expect(localStorage.getItem('install.dismissed')).toBe('1');

    // still offered under "More"
    await act(async () => container.querySelector('[data-testid=bottom-nav] button[aria-expanded]').click());
    await act(async () => buttonWith(en.offline.installButton).click());
    expect(offer.prompt).toHaveBeenCalledTimes(1);
    expect(buttonWith(en.offline.installButton)).toBeUndefined();                   // the offer is used up
  });

  test('home page shows "no internet" instead of "backend offline"', async () => {
    onLine.mockReturnValue(false);
    await renderAt('/', 'hi');
    expect(api.checkHealth).not.toHaveBeenCalled();
    expect(container.textContent).toContain(hi.offline.noInternet);
    expect(container.textContent).not.toContain(hi.dashboard.backendOffline);
  });
});
