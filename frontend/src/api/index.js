import axios from 'axios';

// Backend origin, set via REACT_APP_API_URL (see .env.example / .env.production).
// Left empty in development, so requests go through the CRA proxy
// configured in package.json ("proxy": "http://localhost:8000").
export const API_ORIGIN = (process.env.REACT_APP_API_URL || '').replace(/\/+$/, '');

const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
  timeout: 60000,
});

export const checkHealth = () => axios.get(`${API_ORIGIN}/health`, { timeout: 15000 });

export const predictCrop = (data) => api.post('/predict_crop', data);
export const predictYield = (data) => api.post('/predict_yield', data);
export const getSupportedCrops = () => api.get('/supported_crops');

/** Leaf photo -> likely disease. crop (e.g. 'rice') limits the answer to that crop's diseases. */
export const detectDisease = (imageFile, crop) => {
  const formData = new FormData();
  formData.append('file', imageFile);
  if (crop) formData.append('crop', crop);
  return api.post('/detect_disease', formData);
};
/** Crops the disease model knows, with their diseases and test accuracy. */
export const getDiseaseCrops = () => api.get('/disease/crops');

/** Weather + 5-day forecast. Pass { city } or { lat, lon }; lang is 'en' or 'hi'. */
export const getWeather = ({ city, lat, lon, lang = 'en' }) =>
  api.get('/weather', { params: { city, lat, lon, lang } });
/** Latest mandi (APMC) prices in ₹/quintal. commodity is a key like 'wheat'; state is optional. */
export const getMandiPrices = ({ commodity, state }) =>
  api.get('/mandi/prices', { params: { commodity, state } });
/** India district yield (tonnes/hectare): options, crops grown in a district, and next-season forecast. */
export const getDistrictYieldOptions = () => api.get('/district_yield/options');
export const getDistrictCrops = ({ state, district }) =>
  api.get('/district_yield/crops', { params: { state, district } });
export const getDistrictForecast = ({ state, district, crop, season }) =>
  api.get('/district_yield/forecast', { params: { state, district, crop, season } });
export const explainPrediction = (modelType, features) =>
  api.post('/explain_prediction', { model_type: modelType, features });

export default api;

/** Krishi Mitra chat. messages: [{ role: 'user'|'assistant', content }], last one the question. */
export const sendChat = ({ messages, lang, place }) =>
  api.post('/chat', { messages, lang, place: place || undefined }, { timeout: 120000 });
/** Whether the chat assistant is set up on the server. */
export const getChatStatus = () => api.get('/chat/status');
