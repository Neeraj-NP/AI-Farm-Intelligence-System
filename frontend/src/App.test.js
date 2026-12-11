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
  explainPrediction: jest.fn(),
  getWeather: jest.fn(),
  getMandiPrices: jest.fn(),
}));

// jsdom lacks these browser APIs used by framer-motion and the theme toggle
beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
  HTMLCanvasElement.prototype.getContext = () => null;
});

let container, root, warn;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  // CRA's jest config resets mocks before each test, so set implementations here
  api.checkHealth.mockResolvedValue({ data: { status: 'healthy' } });
  api.getSupportedCrops.mockResolvedValue({ data: { crops: ['Maize', 'Rice, paddy', 'Wheat'] } });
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
