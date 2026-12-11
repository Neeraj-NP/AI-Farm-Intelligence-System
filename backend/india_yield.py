"""India district-level yield: crop list, data cleaning and the history-based
features shared by ml_training/train_india_yield.py and routes/india_yield.py.

Source: Crop-wise Area, Production & Yield (APY), Directorate of Economics &
Statistics, Ministry of Agriculture — via India Data Portal. Yield is in
tonnes per hectare; years are crop years ("2022-2023" → 2022).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

APY_URL = ("https://ckandev.indiadataportal.com/dataset/f2bbc28c-6c7c-462b-9064-ea4c4213d466/"
           "resource/f980409d-49a2-42ae-9eb0-182365005c04/download/crop-wise-area-production-yield.csv")

# key -> crop name in the APY data. Cotton (bales vs tonnes) and coconut (nuts)
# are left out because their units are inconsistent.
CROPS: dict[str, str] = {
    "rice": "Rice", "wheat": "Wheat", "maize": "Maize", "jowar": "Jowar", "bajra": "Bajra",
    "ragi": "Ragi", "barley": "Barley", "small_millets": "Small Millets",
    "gram": "Gram", "arhar": "Arhar/Tur", "moong": "Moong(Green Gram)", "urad": "Urad",
    "masoor": "Masoor", "horse_gram": "Horse-Gram",
    "groundnut": "Groundnut", "mustard": "Rapeseed &Mustard", "soyabean": "Soyabean",
    "sesamum": "Sesamum", "sunflower": "Sunflower", "castor": "Castor Seed", "linseed": "Linseed",
    "sugarcane": "Sugarcane", "potato": "Potato", "onion": "Onion", "sweet_potato": "Sweet Potato",
    "tapioca": "Tapioca", "banana": "Banana", "chillies": "Dry Chillies", "turmeric": "Turmeric",
    "garlic": "Garlic", "ginger": "Ginger", "coriander": "Coriander",
}
NAME_TO_KEY = {v: k for k, v in CROPS.items()}
SEASONS = ["Kharif", "Rabi", "Summer", "Autumn", "Winter", "Whole Year"]

KEYS = ["state", "district", "crop", "season"]
CATEGORICAL = ["crop", "season", "state"]
NUMERIC = [
    "lag1", "mean3", "mean5", "std5", "trend", "years_since", "n_hist", "log_area1",
    "lag1_rel", "mean5_rel", "state_rel", "nat_rel", "state_trend", "nat_trend", "year",
]
FEATURES = CATEGORICAL + NUMERIC


def clean(raw: pd.DataFrame, min_area: float = 5.0) -> pd.DataFrame:
    """Tidy APY rows: chosen crops only, no 'Total' season, positive yield on a
    meaningful area, extreme 0.5% per crop trimmed, one row per series-year."""
    df = raw.rename(columns={"state_name": "state", "district_name": "district", "crop_name": "crop"})
    df = df[df["crop"].isin(NAME_TO_KEY) & df["season"].isin(SEASONS)].copy()
    df["crop"] = df["crop"].map(NAME_TO_KEY)
    df["state"] = df["state"].str.strip()
    df["district"] = df["district"].str.strip()
    df["year"] = df["year"].str[:4].astype(int)
    df = df[(df["area"] >= min_area) & (df["yield"] > 0) & df["production"].notna()]
    lo = df.groupby("crop")["yield"].transform(lambda s: s.quantile(0.005))
    hi = df.groupby("crop")["yield"].transform(lambda s: s.quantile(0.995))
    df = df[(df["yield"] >= lo) & (df["yield"] <= hi)]
    df = (df.groupby(KEYS + ["year"], as_index=False)
            .agg(area=("area", "sum"), production=("production", "sum")))
    df["yield"] = df["production"] / df["area"]
    return df[KEYS + ["year", "area", "production", "yield"]]


def aggregates(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Area-weighted state and national yield per crop, season and year."""
    def agg(keys):
        a = df.groupby(keys + ["year"], as_index=False)[["area", "production"]].sum()
        a["yield"] = a["production"] / a["area"]
        return a[keys + ["year", "yield"]]
    return agg(["state", "crop", "season"]), agg(["crop", "season"])


def _prev_level(agg: pd.DataFrame, keys: list[str], name: str) -> pd.DataFrame:
    """log yield of the previous year and its change versus three years earlier."""
    a = agg.copy()
    a["ly"] = np.log(a["yield"])
    prev = a[keys + ["year", "ly"]].rename(columns={"ly": name})
    prev["year"] = prev["year"] + 1                                   # used by the following year
    old = a[keys + ["year", "ly"]].rename(columns={"ly": f"{name}_old"})
    old["year"] = old["year"] + 4                                     # three years before that
    out = prev.merge(old, on=keys + ["year"], how="left")
    out[f"{name}_trend"] = out[name] - out[f"{name}_old"]
    return out.drop(columns=f"{name}_old")


def build_features(hist: pd.DataFrame, state_agg: pd.DataFrame, nat_agg: pd.DataFrame) -> pd.DataFrame:
    """Add features computed only from earlier years of each series.

    `hist` holds KEYS + year + area + yield; rows to forecast have yield NaN."""
    df = hist.sort_values(KEYS + ["year"]).reset_index(drop=True).copy()
    df["_ly"] = np.log(df["yield"])
    df["_la"] = np.log1p(df["area"])
    g = df.groupby(KEYS, sort=False)

    df["lag1"] = g["_ly"].shift(1)
    df["years_since"] = df["year"] - g["year"].shift(1)
    df["n_hist"] = g["_ly"].transform(lambda s: s.notna().cumsum().shift(1).fillna(0))
    df["log_area1"] = g["_la"].shift(1)

    shifted = df[KEYS].copy()
    shifted["v"] = df["lag1"]
    sg = shifted.groupby(KEYS, sort=False)["v"]
    df["mean3"] = sg.transform(lambda s: s.rolling(3, min_periods=1).mean())
    df["mean5"] = sg.transform(lambda s: s.rolling(5, min_periods=1).mean())
    df["std5"] = sg.transform(lambda s: s.rolling(5, min_periods=2).std())
    df["mean2"] = sg.transform(lambda s: s.rolling(2, min_periods=1).mean())
    df["trend"] = df["mean2"] - df["mean5"]

    df = df.merge(_prev_level(state_agg, ["state", "crop", "season"], "state_l"),
                  on=["state", "crop", "season", "year"], how="left")
    df = df.merge(_prev_level(nat_agg, ["crop", "season"], "nat_l"),
                  on=["crop", "season", "year"], how="left")

    df["lag1_rel"] = df["lag1"] - df["mean3"]
    df["mean5_rel"] = df["mean5"] - df["mean3"]
    df["state_rel"] = df["state_l"] - df["mean3"]
    df["nat_rel"] = df["nat_l"] - df["mean3"]
    df = df.rename(columns={"state_l_trend": "state_trend", "nat_l_trend": "nat_trend"})
    return df.drop(columns=["_la", "mean2", "state_l", "nat_l"])


def to_model_input(feat: pd.DataFrame, categories: dict[str, list[str]]) -> pd.DataFrame:
    """Encode categoricals with fixed category lists (unknown → NaN) for HistGradientBoosting."""
    X = feat[FEATURES].copy()
    for c in CATEGORICAL:
        X[c] = pd.Categorical(X[c], categories=categories[c]).codes.astype(float)
        X.loc[X[c] < 0, c] = np.nan
    return X.astype(float)
