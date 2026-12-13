"""India district yield: history, comparison with the state and India, and a
next-season forecast from ml_models/india_yield_model.pkl."""
from fastapi import APIRouter, HTTPException, Query
from functools import lru_cache
from typing import Optional
import os

import joblib
import numpy as np
import pandas as pd

from india_yield import (CROPS, KEYS, add_weather, aggregates, build_features, season_weather,
                         to_model_input)

router = APIRouter()

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MODEL_PATH = os.path.join(BASE_DIR, "ml_models", "india_yield_model.pkl")
HISTORY_PATH = os.path.join(BASE_DIR, "ml_models", "india_yield_history.csv.gz")
WEATHER_PATH = os.path.join(BASE_DIR, "ml_models", "district_weather_monthly.csv.gz")
DRY, WET = np.log(0.8), np.log(1.2)   # season rainfall 20% below / above normal
STALE_AFTER = 3   # series whose latest report is this many years before the data's end are too old
MIN_YEARS = 3     # seasons of history needed for a forecast


def year_label(y: int) -> str:
    return f"{y}-{(y + 1) % 100:02d}"


@lru_cache(maxsize=1)
def get_data():
    """Load the model and history once; precompute state/national aggregates."""
    if not (os.path.exists(MODEL_PATH) and os.path.exists(HISTORY_PATH)):
        raise HTTPException(status_code=503, detail="District yield model not found. Run ml_training/train_india_yield.py.")
    bundle = joblib.load(MODEL_PATH)
    hist = pd.read_csv(HISTORY_PATH)
    state_agg, nat_agg = aggregates(hist)
    by_series = {k: g.sort_values("year") for k, g in hist.groupby(KEYS, sort=False)}
    states = {s: sorted(g["district"].unique().tolist()) for s, g in hist.groupby("state")}
    weather = None
    if os.path.exists(WEATHER_PATH):
        weather = season_weather(pd.read_csv(WEATHER_PATH))
    return {"bundle": bundle, "hist": hist, "state_agg": state_agg, "nat_agg": nat_agg,
            "series": by_series, "states": states, "weather": weather}


def get_model():
    """For startup preloading."""
    return get_data()["bundle"]["model"]


def _check_place(d, state, district):
    if state not in d["states"]:
        raise HTTPException(status_code=400, detail=f"Unknown state '{state}'.")
    if district not in d["states"][state]:
        raise HTTPException(status_code=400, detail=f"Unknown district '{district}' in {state}.")


@router.get("/district_yield/options")
def options():
    """States with their districts, and the crop keys the model knows."""
    d = get_data()
    return {"states": d["states"], "crops": list(CROPS), "last_year": d["bundle"]["last_year"],
            "last_year_label": year_label(d["bundle"]["last_year"])}


@router.get("/district_yield/crops")
def district_crops(state: str = Query(...), district: str = Query(...)):
    """Crop/season combinations reported for a district, biggest area first."""
    d = get_data()
    _check_place(d, state, district)
    h = d["hist"]
    rows = h[(h["state"] == state) & (h["district"] == district)]
    data_end = d["bundle"]["last_year"]
    out = []
    for (crop, season), g in rows.groupby(["crop", "season"]):
        g = g.sort_values("year")
        if len(g) < MIN_YEARS or g["year"].iloc[-1] <= data_end - STALE_AFTER:
            continue          # too little or too old to forecast from
        out.append({"crop": crop, "season": season, "last_year": int(g["year"].iloc[-1]),
                    "years": int(len(g)), "area": float(g["area"].tail(3).mean())})
    out.sort(key=lambda r: -r["area"])
    return {"state": state, "district": district, "options": out}


def _rainfall_insight(past: pd.DataFrame, weather, state, district, season):
    """Season rainfall normal and how yields moved in past dry and wet seasons."""
    if weather is None or "rain_anom" not in past:
        return None
    w = weather[(weather["state"] == state) & (weather["district"] == district) & (weather["season"] == season)]
    normal = w["rain_normal"].dropna()
    if normal.empty:                                     # no complete seasons in the normal period
        return None
    p = past.dropna(subset=["rain_anom", "mean3", "_ly"])
    change = np.exp(p["_ly"] - p["mean3"]) - 1          # yield versus the previous 3 seasons' average

    def group(mask):
        n = int(mask.sum())
        return {"seasons": n, "avg_change_pct": round(float(change[mask].mean() * 100), 1) if n >= 2 else None}

    by_year = w.set_index("year")
    return {
        "normal_mm": round(float(normal.iloc[0])),
        "dry": group(p["rain_anom"] <= DRY),
        "wet": group(p["rain_anom"] >= WET),
        "by_year": [{"year": int(y), "rain_mm": round(float(r.rain)), "pct_of_normal": round(float(r.rain / r.rain_normal * 100)) if pd.notna(r.rain_normal) and r.rain_normal > 0 else None}
                    for y, r in by_year.sort_index().iterrows() if y <= past["year"].max() and pd.notna(r.rain)],
    }


def _series_avg(agg: pd.DataFrame, mask, years) -> Optional[float]:
    v = agg[mask & agg["year"].isin(years)]["yield"]
    return round(float(v.mean()), 3) if len(v) else None


@router.get("/district_yield/forecast")
def forecast(
    state: str = Query(...),
    district: str = Query(...),
    crop: str = Query(...),
    season: str = Query(...),
    area_ha: Optional[float] = Query(None, gt=0, le=100000, description="Your field size in hectares"),
):
    """History, comparison and next-season yield forecast (tonnes/hectare)."""
    d = get_data()
    _check_place(d, state, district)
    if crop not in CROPS:
        raise HTTPException(status_code=400, detail=f"Unknown crop '{crop}'.")
    series = d["series"].get((state, district, crop, season))
    if series is None or series.empty:
        raise HTTPException(status_code=404, detail=f"No {crop} ({season}) records for {district}, {state}.")
    if len(series) < MIN_YEARS or series["year"].iloc[-1] <= d["bundle"]["last_year"] - STALE_AFTER:
        raise HTTPException(status_code=404, detail=f"Too little recent {crop} ({season}) data for {district}, {state} to forecast.")

    bundle = d["bundle"]
    data_end = bundle["last_year"]
    target_year = data_end + 1
    last = series.iloc[-1]

    # Forecast row: same series, next year, area as last reported
    nxt = pd.DataFrame([{**{k: last[k] for k in KEYS}, "year": target_year, "area": last["area"],
                         "production": np.nan, "yield": np.nan}])
    feat = build_features(pd.concat([series, nxt], ignore_index=True), d["state_agg"], d["nat_agg"])
    if d["weather"] is not None:
        feat = add_weather(feat, d["weather"])
    row = feat[feat["year"] == target_year]
    mean3 = float(row["mean3"].iloc[0])
    lo_b, hi_b = bundle["bands"].get(crop, bundle["bands"]["_all"])

    def band(delta):
        return {"yield": round(float(np.exp(mean3 + delta)), 3),
                "low": round(float(np.exp(mean3 + delta + lo_b)), 3),
                "high": round(float(np.exp(mean3 + delta + hi_b)), 3)}

    # Forecast from past yields: the coming season's rain is not known yet
    delta = float(bundle["model"].predict(to_model_input(row, bundle["categories"], bundle["features"]))[0])
    base = band(delta)
    pred = base["yield"]
    fc = {"year": target_year, "label": year_label(target_year), **base,
          "recent_avg": round(float(np.exp(mean3)), 3)}

    sa, na = d["state_agg"], d["nat_agg"]
    s_mask = (sa["state"] == state) & (sa["crop"] == crop) & (sa["season"] == season)
    n_mask = (na["crop"] == crop) & (na["season"] == season)
    recent = list(range(data_end - 2, data_end + 1))

    # Rank among the state's districts by average yield over the last 3 data years
    h = d["hist"]
    peers = h[(h["state"] == state) & (h["crop"] == crop) & (h["season"] == season) & h["year"].isin(recent)]
    peer_avg = peers.groupby("district")["yield"].mean().sort_values(ascending=False)
    rank = int(peer_avg.index.get_loc(district)) + 1 if district in peer_avg.index else None

    result = {
        "state": state, "district": district, "crop": crop, "season": season, "unit": "t/ha",
        "last_reported": int(last["year"]), "last_reported_label": year_label(int(last["year"])),
        "forecast": fc,
        "history": [{"year": int(r.year), "label": year_label(int(r.year)), "yield": round(float(r["yield"]), 3),
                     "area": round(float(r.area), 1), "production": round(float(r.production), 1)}
                    for _, r in series.iterrows()],
        "state_history": [{"year": int(r.year), "yield": round(float(r["yield"]), 3)}
                          for _, r in sa[s_mask].sort_values("year").iterrows()],
        "national_history": [{"year": int(r.year), "yield": round(float(r["yield"]), 3)}
                             for _, r in na[n_mask].sort_values("year").iterrows()],
        "comparison": {
            "from_label": year_label(recent[0]), "to_label": year_label(recent[-1]),
            "district": _series_avg(series, pd.Series(True, index=series.index), recent),
            "state": _series_avg(sa, s_mask, recent),
            "india": _series_avg(na, n_mask, recent),
            "rank": rank, "districts": int(len(peer_avg)),
        },
        "model": {k: bundle["metrics"][k] for k in ("model", "baseline_3yr_avg", "test_years")},
        "rainfall": _rainfall_insight(feat[feat["year"] < target_year], d["weather"], state, district, season),
    }
    if area_ha:
        result["production_estimate"] = {
            "area_ha": area_ha,
            "tonnes": round(pred * area_ha, 2),
            "low": round(fc["low"] * area_ha, 2),
            "high": round(fc["high"] * area_ha, 2),
        }
    return result
