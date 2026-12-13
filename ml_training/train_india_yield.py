"""Train the India district-level yield forecaster.

Downloads the APY dataset (~56 MB) to data/raw/apy/ if it is not there yet,
cleans it, and trains a gradient-boosting model that forecasts a season's
yield for a (state, district, crop, season) from that series' own history, the
state/national trend and — if ml_models/district_weather_monthly.csv.gz exists
(see fetch_district_weather.py) — the season's rainfall and temperature
compared with the district's normal.

The forecast comes from the history-only model. If the district weather
file exists, a "rain model" (history + season rainfall and temperature) is
also checked, and its results are saved in the metrics, but it is not
shipped: given the real weather it helps a little on dry seasons in the 2014
and 2015 droughts, yet before the season the rain is unknown, and its
"what if the rain fails" answers move the forecast by only a few percent,
far less than districts' own records show. The app shows those records
instead (see routes/district_yield.py, rainfall insight).

Checks: the two most recent years held out (2021-22, 2022-23), plus the
drought-year check (train on years before 2014, test 2014-15 and 2015-16),
all against the district's last-3-seasons average.

Outputs (in ml_models/):
  india_yield_model.pkl       model + features + category lists + error bands + metrics
  india_yield_history.csv.gz  cleaned history used for features and charts

Run from the repo root:  python ml_training/train_india_yield.py
"""
import json
import os
import sys
import urllib.request

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(BASE_DIR, "backend"))
from india_yield import (APY_URL, CATEGORICAL, FEATURES, FEATURES_WEATHER, SCENARIOS,  # noqa: E402
                         add_weather, aggregates, build_features, clean,
                         scenario_weather, season_weather, to_model_input)

RAW = os.path.join(BASE_DIR, "data", "raw", "apy", "apy.csv")
WEATHER = os.path.join(BASE_DIR, "ml_models", "district_weather_monthly.csv.gz")
OUT_DIR = os.path.join(BASE_DIR, "ml_models")
TEST_YEARS = (2021, 2022)    # 2021-22 and 2022-23
VAL_YEAR = 2020
DROUGHT_YEARS = (2014, 2015)


def load_raw() -> pd.DataFrame:
    if not os.path.exists(RAW):
        os.makedirs(os.path.dirname(RAW), exist_ok=True)
        print(f"Downloading APY data to {RAW} ...")
        req = urllib.request.Request(APY_URL, headers={"User-Agent": "KrishiBuddy/1.3"})
        with urllib.request.urlopen(req, timeout=600) as r, open(RAW, "wb") as f:
            f.write(r.read())
    return pd.read_csv(RAW)


def scores(y_true, y_pred) -> dict:
    ape = np.abs(y_pred - y_true) / y_true
    return {
        "median_pct_error": round(float(np.median(ape) * 100), 2),
        "mean_pct_error": round(float(np.mean(ape) * 100), 2),
        "within_20pct": round(float(np.mean(ape <= 0.2) * 100), 1),
        "mae_t_per_ha": round(float(np.mean(np.abs(y_pred - y_true))), 3),
    }


def make_model(features, max_iter):
    return HistGradientBoostingRegressor(
        loss="absolute_error", learning_rate=0.05, max_iter=max_iter, max_leaf_nodes=63,
        min_samples_leaf=40, l2_regularization=1.0,
        categorical_features=[f in CATEGORICAL for f in features],
        early_stopping=False, random_state=42,
    )


def best_iterations(features, X, y, train, val):
    m = make_model(features, 2000).fit(X[train], y[train])
    errs = [np.mean(np.abs(p - y[val])) for p in m.staged_predict(X[val])]
    return int(np.argmin(errs)) + 1


def main():
    hist = clean(load_raw())
    print(f"Clean rows: {len(hist):,}  series: {hist.groupby(['state','district','crop','season']).ngroups:,}  "
          f"years: {hist.year.min()}–{hist.year.max()}")

    state_agg, nat_agg = aggregates(hist)
    feat = build_features(hist, state_agg, nat_agg)
    feat = feat[feat["mean3"].notna()].copy()           # need at least one earlier season
    feat["target"] = feat["_ly"] - feat["mean3"]          # log change vs recent average

    has_weather = os.path.exists(WEATHER)
    if has_weather:
        weather = season_weather(pd.read_csv(WEATHER))
        feat = add_weather(feat, weather)
        print(f"Weather attached to {feat['rain_anom'].notna().mean() * 100:.1f}% of rows")

    categories = {c: sorted(hist[c].unique().tolist()) for c in CATEGORICAL}
    y = feat["target"].to_numpy()
    train = (feat["year"] < VAL_YEAR).to_numpy()
    val = (feat["year"] == VAL_YEAR).to_numpy()
    pre_test = (feat["year"] < TEST_YEARS[0]).to_numpy()
    test = feat["year"].isin(TEST_YEARS).to_numpy()
    t = feat[test]
    actual = t["yield"].to_numpy()
    mean3 = t["mean3"].to_numpy()

    results = {
        "test_years": ["2021-22", "2022-23"], "test_rows": int(test.sum()),
        "baseline_3yr_avg": scores(actual, np.exp(mean3)),
        "baseline_last_season": scores(actual, np.exp(t["lag1"].to_numpy())),
    }

    # history-only model
    XA = to_model_input(feat, categories, FEATURES)
    it_a = best_iterations(FEATURES, XA, y, train, val)
    mA = make_model(FEATURES, it_a).fit(XA[pre_test], y[pre_test])
    pred_a = mean3 + mA.predict(XA[test])
    results["history_model"] = scores(actual, np.exp(pred_a))

    if has_weather:
        XW = to_model_input(feat, categories, FEATURES_WEATHER)
        it_w = best_iterations(FEATURES_WEATHER, XW, y, train, val)
        mW = make_model(FEATURES_WEATHER, it_w).fit(XW[pre_test], y[pre_test])
        results["rain_model_actual_weather"] = scores(actual, np.exp(mean3 + mW.predict(XW[test])))
        XN = to_model_input(scenario_weather(t, "normal"), categories, FEATURES_WEATHER)
        results["rain_model_normal_rain"] = scores(actual, np.exp(mean3 + mW.predict(XN)))

        # Drought-year check: does knowing the rain help where the season was dry?
        before = (feat["year"] < DROUGHT_YEARS[0]).to_numpy()
        dtest = feat["year"].isin(DROUGHT_YEARS).to_numpy()
        dt = feat[dtest]
        dry = (dt["rain_anom"] <= np.log(0.8)).to_numpy()
        d_act, d_m3 = dt["yield"].to_numpy(), dt["mean3"].to_numpy()
        pa = d_m3 + make_model(FEATURES, it_a).fit(XA[before], y[before]).predict(XA[dtest])
        mWd = make_model(FEATURES_WEATHER, it_w).fit(XW[before], y[before])
        pw = d_m3 + mWd.predict(XW[dtest])
        results["drought_check"] = {
            "years": ["2014-15", "2015-16"], "rows": int(dtest.sum()), "dry_rows": int(dry.sum()),
            "history_model": scores(d_act, np.exp(pa)),
            "rain_model_actual_weather": scores(d_act, np.exp(pw)),
            "history_model_dry": scores(d_act[dry], np.exp(pa[dry])),
            "rain_model_dry": scores(d_act[dry], np.exp(pw[dry])),
        }
        gain = (results["drought_check"]["history_model_dry"]["median_pct_error"]
                - results["drought_check"]["rain_model_dry"]["median_pct_error"])
        results["drought_check"]["dry_gain_points"] = round(gain, 2)
        # How much "what if the rain is X% of normal" moves the rain model's answer on the drought-year rows
        p_norm = mWd.predict(to_model_input(scenario_weather(dt, "normal"), categories, FEATURES_WEATHER))
        results["drought_check"]["scenario_median_effect_pct"] = {
            sc: round(float(np.median(np.exp(mWd.predict(to_model_input(
                scenario_weather(dt, sc), categories, FEATURES_WEATHER)) - p_norm) - 1) * 100), 1)
            for sc in SCENARIOS}
        print(f"Rain model gain on dry seasons (drought years): {gain:.2f} points; scenario effect (%): "
              f"{results['drought_check']['scenario_median_effect_pct']} -> not shipped")

    results["model"] = results["history_model"]
    print(json.dumps(results, indent=2))

    # 80% error bands from held-out residuals (log), per crop with an overall fallback
    resid = np.log(actual) - pred_a
    bands = {"_all": [float(np.quantile(resid, 0.1)), float(np.quantile(resid, 0.9))]}
    for crop, r in pd.Series(resid, index=t["crop"].to_numpy()).groupby(level=0):
        if len(r) >= 200:
            bands[crop] = [float(r.quantile(0.1)), float(r.quantile(0.9))]

    # final history model on all years
    final = make_model(FEATURES, it_a).fit(XA, y)

    os.makedirs(OUT_DIR, exist_ok=True)
    joblib.dump({
        "model": final, "features": FEATURES,
        "categories": categories, "bands": bands, "metrics": results,
        "last_year": int(hist["year"].max()),
        "source": "APY (DES, Ministry of Agriculture) via India Data Portal; weather: NASA POWER",
    }, os.path.join(OUT_DIR, "india_yield_model.pkl"), compress=3)
    hist.to_csv(os.path.join(OUT_DIR, "india_yield_history.csv.gz"), index=False,
                float_format="%.4g", compression="gzip")
    for f in ("india_yield_model.pkl", "india_yield_history.csv.gz"):
        print(f"Saved ml_models/{f}  ({os.path.getsize(os.path.join(OUT_DIR, f)) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
