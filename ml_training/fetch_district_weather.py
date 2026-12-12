"""Collect monthly rainfall and temperature for every district in the India yield data.

1. Finds a coordinate for each district with the Open-Meteo geocoder (matched
   on state). Districts it cannot place get their state's average coordinate.
2. Downloads monthly corrected precipitation (mm/day) and 2 m air temperature
   (°C) for 1997–2024 from NASA POWER for each coordinate (rounded to the
   0.5° POWER grid, so nearby districts share one request).

Both steps cache their responses under data/raw/ so the script can be stopped
and re-run. Outputs:
  data/district_coords.csv                    state, district, lat, lon, source
  ml_models/district_weather_monthly.csv.gz   state, district, year, month, rain_mm, temp_c

Run from the repo root:  python ml_training/fetch_district_weather.py
"""
import calendar
import json
import os
import re
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

import httpx
import pandas as pd

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HISTORY = os.path.join(BASE_DIR, "ml_models", "india_yield_history.csv.gz")
COORDS_OUT = os.path.join(BASE_DIR, "data", "district_coords.csv")
WEATHER_OUT = os.path.join(BASE_DIR, "ml_models", "district_weather_monthly.csv.gz")
CACHE = os.path.join(BASE_DIR, "data", "raw", "weather_cache")
# httpx rather than urllib: on some Windows networks urllib's TLS handshake gets reset
HTTP = httpx.Client(headers={"User-Agent": "KrishiBuddy/1.3"}, timeout=90)
START, END = 1997, 2024

FEATURE_RANK = {"ADM2": 0, "PPLA2": 1, "PPLA": 2, "PPLC": 2, "PPLA3": 3, "PPL": 4, "PPLA4": 5}


def get_json(url, cache_file, retries=4):
    if os.path.exists(cache_file):
        with open(cache_file, encoding="utf-8") as f:
            return json.load(f)
    for attempt in range(retries):
        try:
            r = HTTP.get(url)
            r.raise_for_status()
            data = r.json()
            with open(cache_file, "w", encoding="utf-8") as f:
                json.dump(data, f)
            return data
        except Exception as e:  # network hiccup or rate limit: back off and retry
            if attempt == retries - 1:
                print(f"  failed: {url[:90]}... ({e})")
                return None
            time.sleep(3 * (attempt + 1))


def norm(s):
    s = str(s or "").lower().replace("&", "and")
    s = re.sub(r"^the ", "", s)
    return re.sub(r"[^a-z]", "", s)


def name_variants(district):
    d = district.strip()
    out = [d, re.sub(r"\s*\(.*?\)", "", d), d.replace(".", " ").replace("  ", " ").strip(),
           re.sub(r"\b(north|south|east|west|rural|urban|district)\b", "", d, flags=re.I).strip()]
    return [v for i, v in enumerate(out) if v and v not in out[:i]]


def geocode(state, district):
    os.makedirs(os.path.join(CACHE, "geo"), exist_ok=True)
    for name in name_variants(district):
        q = urllib.parse.urlencode({"name": name, "count": 20, "language": "en", "format": "json", "countryCode": "IN"})
        cache = os.path.join(CACHE, "geo", re.sub(r"[^A-Za-z0-9]+", "_", name) + ".json")
        data = get_json(f"https://geocoding-api.open-meteo.com/v1/search?{q}", cache) or {}
        hits = [r for r in data.get("results", []) if norm(r.get("admin1")) == norm(state)]
        if hits:
            hits.sort(key=lambda r: (FEATURE_RANK.get(r.get("feature_code"), 9),
                                     0 if norm(district) in norm(r.get("admin2")) else 1,
                                     -(r.get("population") or 0)))
            return hits[0]["latitude"], hits[0]["longitude"], f"geocoded:{hits[0].get('feature_code')}"
    return None, None, "state-average"


def power_monthly(lat, lon):
    os.makedirs(os.path.join(CACHE, "power"), exist_ok=True)
    q = urllib.parse.urlencode({"parameters": "PRECTOTCORR,T2M", "community": "AG", "latitude": lat,
                                "longitude": lon, "start": START, "end": END, "format": "JSON"})
    cache = os.path.join(CACHE, "power", f"{lat:.1f}_{lon:.2f}.json")
    data = get_json(f"https://power.larc.nasa.gov/api/temporal/monthly/point?{q}", cache)
    if not data:
        return None
    p = data["properties"]["parameter"]
    rows = []
    for key, rate in p["PRECTOTCORR"].items():
        y, m = int(key[:4]), int(key[4:])
        if m == 13 or rate is None or rate < 0:          # 13 = annual summary
            continue
        temp = p["T2M"].get(key)
        rows.append({"year": y, "month": m, "rain_mm": round(rate * calendar.monthrange(y, m)[1], 1),
                     "temp_c": temp if temp is not None and temp > -90 else None})
    return rows


def main():
    places = pd.read_csv(HISTORY)[["state", "district"]].drop_duplicates().sort_values(["state", "district"])
    print(f"{len(places)} districts")

    # 1) coordinates
    coords = []
    for i, (s, d) in enumerate(places.itertuples(index=False), 1):
        lat, lon, src = geocode(s, d)
        coords.append({"state": s, "district": d, "lat": lat, "lon": lon, "source": src})
        if i % 100 == 0:
            print(f"  geocoded {i}/{len(places)}")
    coords = pd.DataFrame(coords)
    centre = coords.dropna().groupby("state")[["lat", "lon"]].mean()
    miss = coords["lat"].isna()
    coords.loc[miss, "lat"] = coords.loc[miss, "state"].map(centre["lat"])
    coords.loc[miss, "lon"] = coords.loc[miss, "state"].map(centre["lon"])
    coords = coords.dropna(subset=["lat"])
    os.makedirs(os.path.dirname(COORDS_OUT), exist_ok=True)
    coords.round(4).to_csv(COORDS_OUT, index=False)
    print(f"Coordinates: {(~miss).sum()} geocoded, {miss.sum()} from state average -> {COORDS_OUT}")

    # 2) weather on the 0.5° POWER grid
    coords["glat"] = (coords["lat"] * 2).round() / 2
    coords["glon"] = (coords["lon"] / 0.625).round() * 0.625
    cells = coords[["glat", "glon"]].drop_duplicates().itertuples(index=False)
    cells = list(cells)
    print(f"Fetching NASA POWER for {len(cells)} grid cells...")
    results = {}
    with ThreadPoolExecutor(max_workers=3) as ex:
        for n, (cell, rows) in enumerate(zip(cells, ex.map(lambda c: power_monthly(c.glat, c.glon), cells)), 1):
            results[(cell.glat, cell.glon)] = rows
            if n % 50 == 0:
                print(f"  {n}/{len(cells)} cells")

    out = []
    for r in coords.itertuples(index=False):
        rows = results.get((r.glat, r.glon))
        if rows:
            out += [{"state": r.state, "district": r.district, **w} for w in rows]
    out = pd.DataFrame(out)
    out.to_csv(WEATHER_OUT, index=False, compression="gzip")
    print(f"Saved {len(out):,} district-months for {out[['state','district']].drop_duplicates().shape[0]} districts "
          f"-> {WEATHER_OUT} ({os.path.getsize(WEATHER_OUT) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
