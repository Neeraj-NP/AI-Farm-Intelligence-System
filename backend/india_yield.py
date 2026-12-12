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
WEATHER = ["rain_anom", "monsoon_anom", "temp_anom"]
FEATURES = CATEGORICAL + NUMERIC
FEATURES_WEATHER = FEATURES + WEATHER

# Months that matter for each season, as (years after the crop year, month).
# Crop year Y runs July Y – June Y+1; "2022-2023" → Y = 2022.
SEASON_MONTHS = {
    "Kharif": [(0, m) for m in range(6, 11)],                        # Jun–Oct
    "Autumn": [(0, m) for m in range(4, 9)],                         # Apr–Aug (ahu/aus rice)
    "Winter": [(0, m) for m in range(7, 12)],                        # Jul–Nov (aman rice)
    "Rabi": [(0, 11), (0, 12)] + [(1, m) for m in range(1, 4)],      # Nov–Mar
    "Summer": [(1, m) for m in range(3, 7)],                         # Mar–Jun (zaid)
    "Whole Year": [(0, m) for m in range(6, 13)] + [(1, m) for m in range(1, 6)],
}
MONSOON = [(0, m) for m in range(6, 10)]                             # Jun–Sep
RAIN_PAD = 10.0   # mm added before taking ratios so dry seasons don't explode

# Rainfall scenarios offered for the coming season (fraction of the district's normal)
SCENARIOS = {"drought": 0.6, "below": 0.8, "normal": 1.0, "above": 1.2}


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


def to_model_input(feat: pd.DataFrame, categories: dict[str, list[str]], features: list[str] = FEATURES) -> pd.DataFrame:
    """Encode categoricals with fixed category lists (unknown → NaN) for HistGradientBoosting."""
    X = feat[features].copy()
    for c in CATEGORICAL:
        X[c] = pd.Categorical(X[c], categories=categories[c]).codes.astype(float)
        X.loc[X[c] < 0, c] = np.nan
    return X.astype(float)


# ── weather ──────────────────────────────────────────────────────────────────
def _window_totals(monthly: pd.DataFrame, months: list[tuple[int, int]]) -> pd.DataFrame:
    """Sum rain and average temperature over a window, keyed by crop year."""
    parts = []
    for offset, m in months:
        p = monthly[monthly["month"] == m][["state", "district", "year", "rain_mm", "temp_c"]].copy()
        p["year"] = p["year"] - offset
        parts.append(p)
    w = pd.concat(parts)
    g = w.groupby(["state", "district", "year"])
    out = g.agg(rain=("rain_mm", "sum"), temp=("temp_c", "mean"), n=("rain_mm", "size")).reset_index()
    return out[out["n"] == len(months)].drop(columns="n")            # complete windows only


def season_weather(monthly: pd.DataFrame, normal_years: tuple[int, int] = (1997, 2022)) -> pd.DataFrame:
    """Per district, season and crop year: rainfall and temperature versus the district's normal.

    rain_anom / monsoon_anom are log ratios to normal (0 = normal, -0.22 ≈ 20% below);
    temp_anom is °C above normal."""
    lo, hi = normal_years
    monsoon = _window_totals(monthly, MONSOON).rename(columns={"rain": "monsoon"}).drop(columns="temp")
    mn = monsoon[monsoon["year"].between(lo, hi)].groupby(["state", "district"])["monsoon"].mean().rename("monsoon_normal")
    monsoon = monsoon.join(mn, on=["state", "district"])
    monsoon["monsoon_anom"] = np.log((monsoon["monsoon"] + RAIN_PAD) / (monsoon["monsoon_normal"] + RAIN_PAD))

    frames = []
    for season, months in SEASON_MONTHS.items():
        s = _window_totals(monthly, months)
        s["season"] = season
        normal = s[s["year"].between(lo, hi)].groupby(["state", "district"])[["rain", "temp"]].mean()
        s = s.join(normal.rename(columns={"rain": "rain_normal", "temp": "temp_normal"}), on=["state", "district"])
        s["rain_anom"] = np.log((s["rain"] + RAIN_PAD) / (s["rain_normal"] + RAIN_PAD))
        s["temp_anom"] = s["temp"] - s["temp_normal"]
        frames.append(s)
    out = pd.concat(frames).merge(monsoon[["state", "district", "year", "monsoon_anom"]],
                                  on=["state", "district", "year"], how="left")
    return out[["state", "district", "season", "year", "rain", "rain_normal", "rain_anom", "monsoon_anom", "temp_anom"]]


def add_weather(feat: pd.DataFrame, weather: pd.DataFrame) -> pd.DataFrame:
    """Attach the target season's weather anomalies (NaN where unknown)."""
    cols = ["state", "district", "season", "year"]
    return feat.drop(columns=[c for c in WEATHER if c in feat], errors="ignore").merge(
        weather[cols + WEATHER], on=cols, how="left")


def scenario_weather(feat: pd.DataFrame, scenario: str) -> pd.DataFrame:
    """Set the weather features to a what-if: rainfall at a fraction of normal, normal temperature."""
    f = feat.copy()
    ratio = np.log(SCENARIOS[scenario])
    f["rain_anom"] = ratio
    f["monsoon_anom"] = ratio
    f["temp_anom"] = 0.0
    return f
