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


# ── weather features ─────────────────────────────────────────────────────────
def monthly(years, rain=lambda y, m: 100.0, temp=lambda y, m: 25.0):
    return pd.DataFrame([{"state": "S", "district": "A", "year": y, "month": m,
                          "rain_mm": rain(y, m), "temp_c": temp(y, m)}
                         for y in years for m in range(1, 13)])


def test_season_windows_and_anomalies():
    # 2005 has a wet monsoon (Jun–Sep doubled); Jan–Mar 2006 are 3 °C warmer
    w = iy.season_weather(monthly(range(2000, 2011),
                                  rain=lambda y, m: 200.0 if (y == 2005 and 6 <= m <= 9) else 100.0,
                                  temp=lambda y, m: 28.0 if (y == 2006 and m <= 3) else 25.0),
                          normal_years=(2000, 2009))
    k = w[(w.season == "Kharif")].set_index("year")
    assert k.loc[2004, "rain"] == 500.0                       # Jun–Oct = 5 months
    assert k.loc[2005, "rain"] == 900.0
    assert k.loc[2005, "rain_anom"] > 0.4 and abs(k.loc[2004, "rain_anom"]) < 0.1
    assert k.loc[2005, "monsoon_anom"] > 0.5
    r = w[(w.season == "Rabi")].set_index("year")
    # Rabi of crop year 2005 runs Nov 2005 – Mar 2006, so it carries the warm early 2006
    assert r.loc[2005, "temp_anom"] > 1.0 and abs(r.loc[2004, "temp_anom"]) < 0.5
    assert 2010 not in r.index                                # Jan–Mar 2011 missing → incomplete window


def test_scenarios_set_rain_ratio():
    f = pd.DataFrame({"rain_anom": [0.3], "monsoon_anom": [0.1], "temp_anom": [2.0]})
    d = iy.scenario_weather(f, "below")
    assert d["rain_anom"].iloc[0] == pytest.approx(np.log(0.8))
    assert d["monsoon_anom"].iloc[0] == pytest.approx(np.log(0.8))
    assert d["temp_anom"].iloc[0] == 0.0
    assert f["rain_anom"].iloc[0] == 0.3                      # input untouched


def test_rainfall_insight_without_a_rain_normal_is_skipped():
    """A district with no complete seasons in the normal period must not crash the forecast."""
    past = pd.DataFrame({"year": [2019, 2020, 2021], "rain_anom": [np.nan] * 3, "mean3": [1.0] * 3, "_ly": [1.0] * 3})
    weather = pd.DataFrame({"state": "S", "district": "D", "season": "Kharif",
                            "year": [2019, 2020, 2021], "rain": [600.0, np.nan, 700.0], "rain_normal": [np.nan] * 3})
    assert route._rainfall_insight(past, weather, "S", "D", "Kharif") is None


def test_rainfall_insight_skips_years_without_rain():
    past = pd.DataFrame({"year": [2019, 2020, 2021], "rain_anom": [-0.3, 0.0, 0.3], "mean3": [1.0] * 3, "_ly": [1.0] * 3})
    weather = pd.DataFrame({"state": "S", "district": "D", "season": "Kharif",
                            "year": [2019, 2020, 2021], "rain": [600.0, np.nan, 700.0], "rain_normal": [650.0] * 3})
    out = route._rainfall_insight(past, weather, "S", "D", "Kharif")
    assert out["normal_mm"] == 650 and [y["year"] for y in out["by_year"]] == [2019, 2021]
