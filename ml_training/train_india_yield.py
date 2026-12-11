"""Train the India district-level yield forecaster.

Downloads the APY dataset (~56 MB) to data/raw/apy/ if it is not there yet,
cleans it, and trains a gradient-boosting model that forecasts next season's
yield for a (state, district, crop, season) from that series' own history and
the state/national trend. It is checked against a simple baseline — the
district's average of its last three seasons — on the two most recent years,
which are held out from training.

Outputs (in ml_models/):
  india_yield_model.pkl       model + category lists + error bands + metrics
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
from india_yield import (APY_URL, CATEGORICAL, FEATURES, aggregates,  # noqa: E402
                         build_features, clean, to_model_input)

RAW = os.path.join(BASE_DIR, "data", "raw", "apy", "apy.csv")
OUT_DIR = os.path.join(BASE_DIR, "ml_models")
TEST_YEARS = (2021, 2022)    # 2021-22 and 2022-23
VAL_YEAR = 2020


def load_raw() -> pd.DataFrame:
    if not os.path.exists(RAW):
        os.makedirs(os.path.dirname(RAW), exist_ok=True)
        print(f"Downloading APY data to {RAW} ...")
        req = urllib.request.Request(APY_URL, headers={"User-Agent": "KrishiBuddy/1.2"})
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


def make_model(max_iter=600, early_stop=True):
    cat_mask = [f in CATEGORICAL for f in FEATURES]
    return HistGradientBoostingRegressor(
        loss="absolute_error", learning_rate=0.05, max_iter=max_iter, max_leaf_nodes=63,
        min_samples_leaf=40, l2_regularization=1.0, categorical_features=cat_mask,
        early_stopping=early_stop, validation_fraction=None if not early_stop else 0.1,
        n_iter_no_change=30, random_state=42,
    )


def main():
    raw = load_raw()
    hist = clean(raw)
    print(f"Clean rows: {len(hist):,}  series: {hist.groupby(['state','district','crop','season']).ngroups:,}  "
          f"years: {hist.year.min()}–{hist.year.max()}")

    state_agg, nat_agg = aggregates(hist)
    feat = build_features(hist, state_agg, nat_agg)
    feat = feat[feat["mean3"].notna()].copy()           # need at least one earlier season
    feat["target"] = feat["_ly"] - feat["mean3"]          # log change vs recent average

    categories = {c: sorted(hist[c].unique().tolist()) for c in CATEGORICAL}
    X = to_model_input(feat, categories)
    y = feat["target"].to_numpy()

    train = feat["year"] < VAL_YEAR
    val = feat["year"] == VAL_YEAR
    test = feat["year"].isin(TEST_YEARS)

    # 1) pick the number of trees on the validation year
    m = make_model(max_iter=2000, early_stop=False)
    m.fit(X[train], y[train])
    best_it, best = 0, np.inf
    for i, p in enumerate(m.staged_predict(X[val]), 1):
        e = np.mean(np.abs(p - y[val]))
        if e < best:
            best_it, best = i, e
    print(f"Best iterations on {VAL_YEAR}: {best_it}")

    # 2) honest test on held-out years (trained on everything before them)
    pre_test = feat["year"] < TEST_YEARS[0]
    m = make_model(max_iter=best_it, early_stop=False).fit(X[pre_test], y[pre_test])
    t = feat[test]
    actual = t["yield"].to_numpy()
    pred_log = t["mean3"].to_numpy() + m.predict(X[test])
    model_pred = np.exp(pred_log)
    results = {
        "model": scores(actual, model_pred),
        "baseline_3yr_avg": scores(actual, np.exp(t["mean3"].to_numpy())),
        "baseline_last_season": scores(actual, np.exp(t["lag1"].to_numpy())),
        "test_rows": int(test.sum()),
        "test_years": ["2021-22", "2022-23"],
    }
    print(json.dumps(results, indent=2))

    # error bands (80%) from held-out residuals in log space, per crop with an overall fallback
    resid = np.log(actual) - pred_log
    bands = {"_all": [float(np.quantile(resid, 0.1)), float(np.quantile(resid, 0.9))]}
    for crop, r in pd.Series(resid, index=t["crop"].to_numpy()).groupby(level=0):
        if len(r) >= 200:
            bands[crop] = [float(r.quantile(0.1)), float(r.quantile(0.9))]
    lo = np.array([bands.get(c, bands["_all"])[0] for c in t["crop"]])
    hi = np.array([bands.get(c, bands["_all"])[1] for c in t["crop"]])
    coverage = float(np.mean((resid >= lo) & (resid <= hi)) * 100)
    results["band_coverage_pct"] = round(coverage, 1)
    print(f"80% band coverage on test years (in-sample bands): {coverage:.1f}%")

    per_crop = (pd.DataFrame({"crop": t["crop"].to_numpy(),
                              "m": np.abs(model_pred - actual) / actual,
                              "b": np.abs(np.exp(t["mean3"].to_numpy()) - actual) / actual})
                  .groupby("crop").median().mul(100).round(1))
    print("Median % error by crop (model vs 3-yr average):")
    print(per_crop.to_string())

    # 3) final model on all years
    final = make_model(max_iter=best_it, early_stop=False).fit(X, y)

    os.makedirs(OUT_DIR, exist_ok=True)
    joblib.dump({
        "model": final,
        "categories": categories,
        "features": FEATURES,
        "bands": bands,
        "metrics": results,
        "last_year": int(hist["year"].max()),
        "source": "APY (DES, Ministry of Agriculture) via India Data Portal",
    }, os.path.join(OUT_DIR, "india_yield_model.pkl"), compress=3)
    hist.to_csv(os.path.join(OUT_DIR, "india_yield_history.csv.gz"), index=False,
                float_format="%.4g", compression="gzip")
    for f in ("india_yield_model.pkl", "india_yield_history.csv.gz"):
        print(f"Saved ml_models/{f}  ({os.path.getsize(os.path.join(OUT_DIR, f)) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
