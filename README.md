# 🌾 Krishi Buddy

An AI-powered farming assistant: crop recommendation, yield prediction, plant-disease detection from leaf photos, weather-based advice with a 5-day forecast, live mandi prices, and explanations of every prediction. Available in **English and Hindi (हिन्दी)**.

## Features

| Feature | What it does |
|---|---|
| 🌱 Crop recommendation | Suggests the best crops (top 3) from soil N-P-K, pH, temperature, humidity and rainfall |
| 📊 Yield prediction | **My district (India):** 25 years of yields for 32 crops in 730+ districts, comparison with the state and India, a next-season forecast in t/ha and quintal/acre, and how the district's yield changed in its past dry and wet seasons (season rainfall from NASA POWER). **Global model:** yield (hg/ha) for 10 crops from rainfall, temperature, pesticide use and year (FAO data) |
| 🔍 Disease detection | Identifies 38 healthy/diseased classes across 14 crops from a leaf photo |
| 🌦️ Weather advisory | Current weather and a 5-day forecast for a city or your GPS location, with farming advice (rain, dry spells, heat, frost, fungal risk, spraying windows) |
| 🧠 Explainable AI | SHAP values showing which inputs drove a crop or yield prediction |
| 💰 Mandi prices | Today's APMC market prices for 30 crops (government AGMARKNET data): best, typical and lowest price in your state, and a mandi-by-mandi table |
| 🗣️ Hindi / English | Every page, crop and disease name, and the weather advice can be switched to Hindi from the navbar |

## Project structure

```
Krishi_Buddy/
├── backend/            FastAPI server
│   ├── main.py         app entry point (CORS, model preloading, routers)
│   ├── routes/         crop.py, yield_pred.py, disease.py, weather.py, mandi.py, explain.py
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
- **Models:** Random Forest (crop), Gradient Boosting (FAO yield, India district yield), ResNet18 (disease)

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
| POST | `/api/detect_disease` | Disease detection (multipart image upload, max 10 MB) |
| GET | `/api/weather?city=Pune&lang=hi` | Current weather, 5-day forecast and advice. Use `lat`/`lon` instead of `city` for GPS; `lang` is `en` or `hi` |
| GET | `/api/mandi/prices?commodity=wheat&state=Punjab` | Latest mandi prices in ₹/quintal, best price first, with a summary. `state` is optional; names as listed by `/api/mandi/options` |
| GET | `/api/mandi/options` | Commodity keys and state names accepted by `/api/mandi/prices` |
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
| Disease detection | PlantVillage (lab photos, 38 classes) | Less reliable on field photos; doesn't cover rice, wheat, cotton or sugarcane |

Retrain from the repo root with `python ml_training/train_crop_model.py`, `python ml_training/train_yield_model.py`, `python ml_training/train_india_yield.py` (downloads the 56 MB APY dataset to `data/raw/` first; run `python ml_training/fetch_district_weather.py` before it to refresh district rainfall: it geocodes districts with Open-Meteo, about 170 that cannot be found use their state's average, and downloads monthly NASA POWER weather, taking about an hour the first time), or `python ml_training/train_disease_model.py` (the disease model needs a GPU, e.g. Google Colab).

## Deployment

**Backend (Docker):**

```bash
docker build -f deployment/Dockerfile -t krishi-buddy-api .
docker run -p 8000:8000 --env-file backend/.env krishi-buddy-api
```

The container listens on `$PORT`, so it works on Render, Railway and Cloud Run.

**Frontend:** set `REACT_APP_API_URL` and run `npm run build`; deploy `frontend/build` to Vercel or Netlify. Add the frontend URL to the backend's `FRONTEND_URL`.

## License

MIT
