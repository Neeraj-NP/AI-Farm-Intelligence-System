# 🌾 Krishi Buddy

An AI-powered farming assistant: crop recommendation, yield prediction, plant-disease detection from leaf photos, weather-based advice with a 5-day forecast, live mandi prices, and explanations of every prediction. Available in **English and Hindi (हिन्दी)**.

## Features

| Feature | What it does |
|---|---|
| 🌱 Crop recommendation | Suggests the best crops (top 3) from soil N-P-K, pH, temperature, humidity and rainfall |
| 📊 Yield prediction | **My district (India):** 25 years of yields for 32 crops in 730+ districts, comparison with the state and India, a next-season forecast in t/ha and quintal/acre, and how the district's yield changed in its past dry and wet seasons (season rainfall from NASA POWER). **Global model:** yield (hg/ha) for 10 crops from rainfall, temperature, pesticide use and year (FAO data) |
| 🔍 Disease detection | Pick your crop, upload a leaf photo: 134 diseases and pests across 24 crops grown in India (rice, wheat, cotton, sugarcane, maize, groundnut, chilli, blackgram, soybean, potato, tomato and more), with the cause, crop-specific treatment and prevention advice, and a warning when the photo doesn't look like the chosen crop |
| 🌦️ Weather advisory | Current weather and a 5-day forecast for a city or your GPS location, with farming advice (rain, dry spells, heat, frost, fungal risk, spraying windows) |
| 🧠 Explainable AI | SHAP values showing which inputs drove a crop or yield prediction |
| 💰 Mandi prices | Today's APMC market prices for 30 crops (government AGMARKNET data): best, typical and lowest price in your state, and a mandi-by-mandi table |
| 💬 Ask Krishi Mitra | A chat assistant on the Claude API. Farmers ask in Hindi or English in their own words; before answering it checks the app's live weather, mandi prices, district yields, crop recommendation and disease-detection coverage, so numbers come from real data, not guesses |
| 🎙️ Voice typing | A mic in the chat box, the chat district field and the weather city search: speak in Hindi or English instead of typing. It uses the browser's own speech recognition (Chrome and Edge, including Chrome on Android); the speech goes to the browser maker's service (Google, in Chrome) to be turned into text, and the app says so the first time. The mic is hidden in browsers that can't do this |
| 👨‍🌾 My farm | Farmers save their state, district, crops (up to 6) and land size once. Mandi, weather, district yield, disease and chat pages then start with those details, the mandi page lists their crops first, and the home page shows their farm with shortcuts. Stored only in the browser, never on the server (the chat sends the district along with questions) |
| 📲 Install and use offline | Chrome on Android offers **Install app** on the home page (and under More): Krishi Buddy gets its own home-screen icon and opens full screen like an app. On iPhone, the home page explains Share → Add to Home Screen. Pages open without internet, and the last mandi prices, district yields, weather and disease crop list a farmer looked at stay on the phone (up to 40 answers), marked with the time they were saved. Chat questions, leaf photo checks and new predictions need internet; offline, the app says so instead of showing a server error |
| 🗣️ Hindi / English | Every page, crop and disease name, and the weather advice can be switched to Hindi from the navbar |

## Project structure

```
Krishi_Buddy/
├── backend/            FastAPI server
│   ├── main.py         app entry point (CORS, model preloading, routers)
│   ├── routes/         crop.py, yield_pred.py, disease.py, weather.py, mandi.py, district_yield.py, chat.py, explain.py
│   ├── weather_advice.py   farming advice rules (English + Hindi), forecast summaries
│   ├── mandi_data.py   mandi commodity/state lists, price cleaning and summaries
│   ├── india_yield.py  district yield data cleaning and forecast features
│   ├── tests/          pytest unit tests (no API key needed)
│   ├── test_api.py     smoke tests against a running server
│   └── retrain_yield_rf.py   rebuilds the smaller yield model used for SHAP
├── frontend/           React (Create React App) + Tailwind CSS 3
│   ├── scripts/        check-i18n.js (Hindi/English key parity)
│   └── src/            App.jsx, api/index.js, i18n/ (en.js, hi.js), pages/, styles/
├── ml_models/          trained models loaded by the backend
├── ml_training/        scripts that produce ml_models/
├── data/               training datasets (CSV)
└── deployment/         Dockerfile for the backend
```

## Tech stack

- **Frontend:** React 18, Create React App, Tailwind CSS 3, React Router 6, Framer Motion, Chart.js, Axios, Lucide icons
- **Backend:** FastAPI, scikit-learn, PyTorch / TorchVision, SHAP, httpx, pandas
- **Models:** Random Forest (crop), Gradient Boosting (FAO yield, India district yield), EfficientNet-B2 (disease, trained on a Kaggle GPU); Claude Opus 5.5 via the Anthropic Python SDK (chat assistant)

## Getting started

Prerequisites: **Python 3.10+** and **Node.js 18+**.

### 1. Backend

```bash
cd backend
python -m venv venv
# Windows:  venv\Scripts\activate      macOS/Linux:  source venv/bin/activate

# Optional but much smaller download: CPU-only PyTorch
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-dev.txt

cp .env.example .env        # then add your OPENWEATHER_API_KEY
uvicorn main:app --reload --port 8000
```

On Windows, if `python` opens the Microsoft Store, use `py` instead.

API docs: http://localhost:8000/docs

### 2. Frontend

```bash
cd frontend
npm install
npm start                   # http://localhost:3000
```

In development the frontend proxies API calls to `http://localhost:8000`, so no extra config is needed.

### 3. Tests

```bash
cd backend && pytest                    # unit tests, no server or API key needed
cd backend && python test_api.py        # smoke test against a running server
cd frontend && npm test                 # renders every page in English and Hindi
cd frontend && npm run check:i18n       # hi.js has every key in en.js
```

## Configuration

**`backend/.env`**

| Variable | Purpose |
|---|---|
| `OPENWEATHER_API_KEY` | Required for the weather advisory ([free key](https://openweathermap.org/api)) |
| `DATA_GOV_API_KEY` | Optional, for mandi prices ([free key](https://data.gov.in): sign up → My Account → API key). Without it a public demo key is used, which returns only partial results |
| `ANTHROPIC_API_KEY` | For the chat assistant. Sign in once with `ant auth login` (Anthropic CLI, Claude Console account), or create a key at [platform.claude.com](https://platform.claude.com) and put it here. Without it the chat page explains that the assistant is not set up and the rest of the app works as before. Each question is billed to that Console account |
| `CHAT_MODEL`, `CHAT_EFFORT` | Optional. Default `claude-opus-5-5` at effort `low`, which keeps answers short and quick |
| `CHAT_PER_IP_PER_MIN`, `CHAT_PER_IP_PER_DAY`, `CHAT_DAILY_LIMIT` | Optional. Limits on chat questions, since each is billed to your Claude account. Defaults: 6 a minute and 100 a day per IP, 1000 a day in total |
| `PORT` | Port for `python main.py` (default 8000) |
| `FRONTEND_URL` | Deployed frontend URL(s), comma-separated, allowed by CORS |
| `FRONTEND_ORIGIN_REGEX` | Optional regex for preview deployments |

**`frontend/.env.production`** (or your host's environment settings)

| Variable | Purpose |
|---|---|
| `REACT_APP_API_URL` | Backend origin used by production builds, without `/api` |

## API endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/predict_crop` | Crop recommendation |
| POST | `/api/predict_yield` | Yield prediction |
| GET | `/api/supported_crops` | Crops the yield model knows |
| GET | `/api/district_yield/options` | States and their districts for the India yield forecast |
| GET | `/api/district_yield/crops?state=Punjab&district=Ludhiana` | Crop/season combinations with enough recent data in a district |
| GET | `/api/district_yield/forecast?state=Punjab&district=Ludhiana&crop=wheat&season=Rabi` | Yield history, state/India comparison, district rank and next-season forecast (t/ha) with an 80% range |
| POST | `/api/detect_disease` | Disease detection (multipart image upload, max 10 MB). Optional form field `crop` (from `/api/disease/crops`) limits the answer to that crop and returns `crop_match`, how much the photo looks like that crop |
| GET | `/api/disease/crops` | Crops and diseases the model knows, with test accuracy per crop |
| GET | `/api/weather?city=Pune&lang=hi` | Current weather, 5-day forecast and advice. Use `lat`/`lon` instead of `city` for GPS; `lang` is `en` or `hi` |
| GET | `/api/mandi/prices?commodity=wheat&state=Punjab` | Latest mandi prices in ₹/quintal, best price first, with a summary. `state` is optional; names as listed by `/api/mandi/options` |
| GET | `/api/mandi/options` | Commodity keys and state names accepted by `/api/mandi/prices` |
| POST | `/api/chat` | Chat assistant. Body: `messages` (`[{role: user\|assistant, content}]`, last one the question), `lang` (`en`/`hi`), optional `place` (farmer's district). Returns `reply` and `tools_used` |
| GET | `/api/chat/status` | Whether the chat assistant has credentials |
| POST | `/api/explain_prediction` | SHAP explanation (`model_type`: `crop` or `yield`) |
| GET | `/health` | Health check |

## Translations

All UI text lives in `frontend/src/i18n/en.js` and `hi.js`; pages call `t('section.key')`. To add text, add the key to both files and run `npm run check:i18n`. Weather advice is translated on the backend in `backend/weather_advice.py`. To add another language, copy `hi.js` (e.g. to `mr.js`), register it in `src/i18n/index.js`, and add the language to `LANGS` and each template in `weather_advice.py`.

## Mandi price data

Prices come from the Ministry of Agriculture's daily AGMARKNET feed on [data.gov.in](https://data.gov.in) (`backend/routes/mandi.py`). Notes:

- The feed only has the latest reporting day, so there is no price history or trend yet.
- Its commodity filter is fuzzy (asking for "Green Gram" also returns "Green Chilli"), so the backend keeps exact matches only.
- data.gov.in stalls requests whose User-Agent looks like a Python HTTP library, so the backend sends `KrishiBuddy/<version>`.
- The service is often slow or down. Answers are cached for 30 minutes, and if the feed fails the last good answer is shown with a notice.
- Commodity and state names must match the feed's spelling (e.g. `Chattisgarh`, `NCT of Delhi`). Edit `COMMODITIES`/`STATES` in `backend/mandi_data.py` and the matching lists in `frontend/src/pages/MandiPrices.jsx` together.

## Models and their limits

| Model | Data | Notes |
|---|---|---|
| Crop recommendation | Kaggle crop recommendation dataset (2,200 rows, 22 crops) | ~99% test accuracy, but the dataset is small and clean, so real-field accuracy will be lower |
| District yield (India) | APY statistics (DES, Ministry of Agriculture), 1997-98 to 2022-23, 32 crops, ~308k district-season rows | The forecast uses past yields only, because the coming season's rain is unknown. On held-out 2021-22 and 2022-23 it is typically 9.5% off, versus 10.5% for the last-3-seasons average. Rainfall is shown but not used in the forecast. A model that also uses season rainfall and temperature (NASA POWER, 1997-2024) was tested. With the real rain, it cut the error on dry seasons in the 2014 and 2015 drought years from about 15.5% to 14.7%. Before the season the rain is unknown, though, and its "what if the rain fails" answers moved yields by only 2-3%, far less than districts' own records show. Cotton and coconut are left out because their units are inconsistent |
| Yield prediction (global) | FAO country-level yields, 1990–2013, 10 crops | The country is not used as an input, so predictions are a global blend |
| Disease detection | About 86,000 de-duplicated photos from 6 Kaggle datasets: a merged plant-disease set (PlantVillage, PlantDoc, PlantSeg, paddy, blackgram, banana and other sources), wheat diseases, cotton (SAR-CLD-2024 from Bangladesh, and a second cotton set), Indian crop diseases (rice, wheat, sugarcane) and Maharashtra sugarcane. 134 classes, 24 crops | On 9,029 held-out test photos: 94.5% correct when the crop is given, 98.9% with the right answer in the top 3. Lab photos (PlantVillage) score 99.6%, but field photos score much lower: 76.6% for PlantDoc and 86.8% for PlantSeg. Wheat is the weakest major crop (82.9%): tan spot is often mistaken for leaf blight, and 26% of healthy wheat photos are flagged as yellow rust. Crops with few test photos (bean, brinjal, cabbage, garlic) have uncertain scores. The treatment advice is general guidance and should be checked with the local KVK or an agriculture officer. The Hindi disease names and advice need review by a native speaker |
| Chat assistant (Krishi Mitra) | Claude Opus 5.5 (Anthropic API) with the app's own data as tools | Numbers (prices, weather, yields) come from the tools, but the general farming advice is the language model's own and can be wrong. It is told to give pesticide active ingredients without exact doses and to point farmers to their KVK or the Kisan Call Centre (1800-180-1551). Server-side refusal fallback is on. Chat history stays in the farmer's browser and is sent with each question; nothing is stored on the server. It has not yet been checked with farmers or agriculture experts |

Retrain from the repo root with `python ml_training/train_crop_model.py`, `python ml_training/train_yield_model.py`, `python ml_training/train_india_yield.py` (downloads the 56 MB APY dataset to `data/raw/` first; run `python ml_training/fetch_district_weather.py` before it to refresh district rainfall: it geocodes districts with Open-Meteo, about 170 that cannot be found use their state's average, and downloads monthly NASA POWER weather, taking about an hour the first time).

The disease model trains on a free Kaggle T4 GPU (about 1.5 hours): `pip install kaggle`, save an API token from kaggle.com → Settings → API as `~/.kaggle/kaggle.json` (the account must be phone-verified), then run `python ml_training/kaggle_disease/run_kaggle.py`. It pushes `train_disease_india.py` to Kaggle, waits, and saves the model to `ml_models/`. Add `--manifest` for a quick CPU dry run that only counts images per class. If your network cannot reach Kaggle's output file server, open the run's Output tab, choose **New Dataset**, and fetch it with `--dataset <user>/<dataset-name>`.

## Deployment

**Backend (Docker):**

```bash
docker build -f deployment/Dockerfile -t krishi-buddy-api .
docker run -p 8000:8000 --env-file backend/.env krishi-buddy-api
```

The container listens on `$PORT`, so it works on Render, Railway and Cloud Run.

**Frontend:** set `REACT_APP_API_URL` and run `npm run build`; deploy `frontend/build` to Vercel or Netlify. Add the frontend URL to the backend's `FRONTEND_URL`. Serve it over HTTPS: browsers only allow the microphone for voice typing on HTTPS pages (and localhost). The same goes for installing the app and opening it offline: the service worker (`public/sw.js`) runs only in production builds served over HTTPS. Serve `sw.js` and `index.html` without long caching so updates reach phones (Vercel and Netlify do this by default); files under `static/` have hashed names and can be cached for a year. App icons are in `public/icons/` and the app name and colours in `public/manifest.webmanifest`.

## License

MIT
