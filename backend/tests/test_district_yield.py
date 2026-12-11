"""India district yield: feature building (no look-ahead) and the API on the trained model."""
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

import india_yield as iy
from routes import district_yield as route


def series(state, district, crop, season, yields, start=2010, area=1000.0):
    return pd.DataFrame([{"state": state, "district": district, "crop": crop, "season": season,
                          "year": start + i, "area": area, "production": y * area, "yield": y}
                         for i, y in enumerate(yields)])


# ── features ─────────────────────────────────────────────────────────────────
def test_features_use_only_earlier_years():
    hist = pd.concat([series("S", "A", "wheat", "Rabi", [2.0, 3.0, 4.0, 5.0]),
                      series("S", "B", "wheat", "Rabi", [1.0, 1.0, 1.0, 1.0])])
    sa, na = iy.aggregates(hist)
    f = iy.build_features(hist, sa, na)
    a = f[f.district == "A"].set_index("year")
    assert np.isnan(a.loc[2010, "lag1"])                      # nothing before the first year
    assert a.loc[2011, "lag1"] == pytest.approx(np.log(2.0))
    assert a.loc[2013, "mean3"] == pytest.approx(np.mean(np.log([2.0, 3.0, 4.0])))
    assert a.loc[2013, "n_hist"] == 3
    # changing the current year's yield must not change its own features
    hist2 = hist.copy()
    hist2.loc[(hist2.district == "A") & (hist2.year == 2013), "yield"] = 99.0
    f2 = iy.build_features(hist2, *iy.aggregates(hist2))
    cols = [c for c in iy.NUMERIC if c != "year"]
    pd.testing.assert_frame_equal(f[f.year == 2013][cols].reset_index(drop=True),
                                  f2[f2.year == 2013][cols].reset_index(drop=True))


def test_state_level_is_previous_year_area_weighted():
    hist = pd.concat([series("S", "A", "rice", "Kharif", [2.0, 2.0], area=100.0),
                      series("S", "B", "rice", "Kharif", [4.0, 4.0], area=300.0)])
    f = iy.build_features(hist, *iy.aggregates(hist))
    row = f[(f.district == "A") & (f.year == 2011)].iloc[0]
    assert row["state_rel"] == pytest.approx(np.log(3.5) - np.log(2.0))   # (200+1200)/400 = 3.5


def test_clean_drops_total_unknown_crops_and_tiny_areas():
    raw = pd.DataFrame({
        "year": ["2020-2021"] * 4, "state_name": ["S"] * 4, "district_name": [" D "] * 4,
        "crop_name": ["Wheat", "Wheat", "Coconut", "Wheat"],
        "season": ["Rabi", "Total", "Kharif", "Rabi"],
        "area": [100.0, 100.0, 100.0, 1.0], "production": [300.0, 300.0, 9e5, 3.0],
        "yield": [3.0, 3.0, 9000.0, 3.0],
    })
    out = iy.clean(raw)
    assert len(out) == 1
    assert out.iloc[0][["district", "crop", "season", "year"]].tolist() == ["D", "wheat", "Rabi", 2020]


# ── API on the trained artifacts ─────────────────────────────────────────────
@pytest.fixture(scope="module")
def client():
    try:
        route.get_data()
    except Exception:
        pytest.skip("india yield model not trained")
    from main import app
    return TestClient(app)


def test_options_and_crops(client):
    o = client.get("/api/district_yield/options").json()
    assert "Ludhiana" in o["states"]["Punjab"] and "wheat" in o["crops"]
    crops = client.get("/api/district_yield/crops", params={"state": "Punjab", "district": "Ludhiana"}).json()
    combos = {(c["crop"], c["season"]) for c in crops["options"]}
    assert ("wheat", "Rabi") in combos and ("rice", "Kharif") in combos
    assert all(c["years"] >= route.MIN_YEARS for c in crops["options"])


def test_forecast(client):
    r = client.get("/api/district_yield/forecast", params={
        "state": "Punjab", "district": "Ludhiana", "crop": "wheat", "season": "Rabi", "area_ha": 2})
    assert r.status_code == 200
    d = r.json()
    fc = d["forecast"]
    assert fc["year"] == d["history"][-1]["year"] + 1
    assert 2.0 < fc["yield"] < 7.0 and fc["low"] < fc["yield"] < fc["high"]
    assert d["production_estimate"]["tonnes"] == pytest.approx(fc["yield"] * 2, rel=1e-3)
    assert d["comparison"]["rank"] <= d["comparison"]["districts"]
    assert d["state_history"] and d["national_history"]


@pytest.mark.parametrize("params,status", [
    ({"state": "Atlantis", "district": "X", "crop": "wheat", "season": "Rabi"}, 400),
    ({"state": "Punjab", "district": "Nowhere", "crop": "wheat", "season": "Rabi"}, 400),
    ({"state": "Punjab", "district": "Ludhiana", "crop": "durian", "season": "Rabi"}, 400),
    ({"state": "Punjab", "district": "Ludhiana", "crop": "wheat", "season": "Summer"}, 404),
    ({"state": "Punjab", "district": "Ludhiana", "crop": "moong", "season": "Whole Year"}, 404),  # only 1997
])
def test_forecast_errors(client, params, status):
    assert client.get("/api/district_yield/forecast", params=params).status_code == status
