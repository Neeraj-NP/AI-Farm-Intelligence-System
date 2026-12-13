"""Weather advice + /api/weather tests. The OpenWeather API is faked, so no key or network is needed."""
from datetime import datetime, timezone, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

import weather_advice as wa
from routes import weather as weather_route

IST = 19800  # +05:30 in seconds
NOW = datetime(2026, 12, 11, 9, 0, tzinfo=timezone(timedelta(seconds=IST)))  # a Friday


def slot(day_offset, hour, temp=25, tmin=None, tmax=None, hum=60, wind=3, rain=0, pop=0, main="Clear", desc="clear sky"):
    local = NOW.replace(hour=hour) + timedelta(days=day_offset)
    return {
        "dt": int(local.timestamp()),
        "main": {"temp": temp, "temp_min": tmin if tmin is not None else temp,
                 "temp_max": tmax if tmax is not None else temp, "humidity": hum},
        "weather": [{"main": main, "description": desc}],
        "wind": {"speed": wind},
        "pop": pop,
        **({"rain": {"3h": rain}} if rain else {}),
    }


def days_of(slots, lang="en"):
    return wa.summarize_forecast(slots, IST, lang=lang, now=NOW)


# ── current-condition advice ─────────────────────────────────────────────────
def test_current_storm_and_wind():
    adv = wa.advise_current(30, 70, 13, "Thunderstorm")
    types = [a["type"] for a in adv]
    assert types[0] == "storm"
    assert "wind" in types


def test_current_favorable_has_ok():
    adv = wa.advise_current(22, 60, 2, "Clear")
    assert [a["type"] for a in adv] == ["ok", "ok", "spray"]


def test_current_hindi_text():
    adv = wa.advise_current(40, 50, 1, "Clear", lang="hi")
    assert adv[0]["type"] == "heat"
    assert "भीषण गर्मी (40°C)" in adv[0]["text"]


def test_unknown_lang_falls_back_to_english():
    assert wa.advise_current(22, 60, 2, "Clear", lang="xx")[0]["text"].startswith("Weather conditions")


# ── forecast summaries ───────────────────────────────────────────────────────
def test_summarize_groups_by_local_day_and_labels():
    slots = [slot(0, 12), slot(0, 15), slot(1, 12), slot(2, 12, rain=3, pop=0.8, main="Rain")]
    days = days_of(slots)
    assert [d["day_label"] for d in days] == ["today", "tomorrow", "Sunday"]
    assert days[2]["rain_mm"] == 3 and days[2]["rain_chance"] == 80


def test_summarize_hindi_labels():
    days = days_of([slot(0, 12), slot(1, 12), slot(3, 12)], lang="hi")
    assert [d["day_label"] for d in days] == ["आज", "कल", "सोमवार"]


def test_summarize_min_max_and_condition():
    slots = [slot(1, 6, tmin=12, tmax=14), slot(1, 12, tmin=20, tmax=31),
             slot(1, 15, main="Rain", rain=4), slot(1, 18, main="Rain", rain=2)]
    d = days_of(slots)[0]
    assert (d["temp_min"], d["temp_max"]) == (12, 31)
    assert d["rain_mm"] == 6
    assert d["condition"] == "Rain"  # two rainy slots win over the clear midday slot


def test_summarize_caps_days():
    assert len(days_of([slot(i, 12) for i in range(7)])) == 5


# ── forecast advice ──────────────────────────────────────────────────────────
def test_heavy_rain_advice():
    days = days_of([slot(0, 12), slot(1, 12), slot(2, 12, rain=25, pop=0.9, main="Rain")])
    adv = wa.advise_forecast(days)
    assert adv[0]["type"] == "rain"
    assert "Heavy rain expected on Sunday (about 25 mm)" in adv[0]["text"]


def test_dry_spell_and_spray_window():
    days = days_of([slot(i, 12, wind=2) for i in range(5)])
    types = [a["type"] for a in wa.advise_forecast(days)]
    assert "dry" in types and "spray" in types


def test_heat_and_frost_advice():
    days = days_of([slot(0, 12, tmax=40), slot(1, 3, tmin=2)])
    types = [a["type"] for a in wa.advise_forecast(days)]
    assert "heat" in types and "frost" in types


def test_humid_spell():
    days = days_of([slot(0, 12, hum=90), slot(1, 12, hum=88), slot(2, 12, hum=50)])
    assert any(a["type"] == "fungal" for a in wa.advise_forecast(days))


def test_public_days_strips_internal_keys():
    assert all("_offset" not in d for d in wa.public_days(days_of([slot(0, 12)])))


# ── /api/weather endpoint ────────────────────────────────────────────────────
@pytest.fixture
def client(monkeypatch):
    from main import app
    monkeypatch.setenv("OPENWEATHER_API_KEY", "test-key")
    return TestClient(app)


def fake_owm(current_status=200, forecast_status=200):
    calls = []

    async def _owm(client, path, params):
        calls.append((path, dict(params)))
        if path == "weather":
            body = {"name": "Pune", "timezone": IST, "sys": {"country": "IN"},
                    "main": {"temp": 33.2, "humidity": 40}, "wind": {"speed": 2.5},
                    "weather": [{"main": "Clear", "description": "साफ़ आसमान"}]}
            return httpx.Response(current_status, json=body)
        body = {"city": {"timezone": IST},
                "list": [slot(i, 12, rain=(22 if i == 2 else 0), pop=(0.9 if i == 2 else 0)) for i in range(5)]}
        return httpx.Response(forecast_status, json=body)

    return _owm, calls


def test_endpoint_returns_current_and_forecast(client, monkeypatch):
    owm, calls = fake_owm()
    monkeypatch.setattr(weather_route, "_owm", owm)
    r = client.get("/api/weather", params={"city": "Pune", "lang": "hi"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["location"] == "Pune" and body["condition"] == "Clear"
    assert body["advisories"][0]["type"] == "heat"
    assert len(body["forecast"]) >= 3
    assert body["forecast_advisories"][0]["type"] == "rain"
    assert {c[1]["lang"] for c in calls} == {"hi"}
    assert {c[0] for c in calls} == {"weather", "forecast"}


def test_endpoint_accepts_lat_lon(client, monkeypatch):
    owm, calls = fake_owm()
    monkeypatch.setattr(weather_route, "_owm", owm)
    r = client.get("/api/weather", params={"lat": 18.52, "lon": 73.85})
    assert r.status_code == 200
    assert calls[0][1]["lat"] == 18.52 and "q" not in calls[0][1]


def test_endpoint_survives_forecast_failure(client, monkeypatch):
    owm, _ = fake_owm(forecast_status=500)
    monkeypatch.setattr(weather_route, "_owm", owm)
    body = client.get("/api/weather", params={"city": "Pune"}).json()
    assert body["forecast"] == [] and body["forecast_advisories"] == []
    assert body["advisories"]


def test_endpoint_city_not_found(client, monkeypatch):
    owm, _ = fake_owm(current_status=404)
    monkeypatch.setattr(weather_route, "_owm", owm)
    assert client.get("/api/weather", params={"city": "Nowhere"}).status_code == 404


def test_endpoint_requires_location(client):
    assert client.get("/api/weather").status_code == 422
    assert client.get("/api/weather", params={"lat": 18.5}).status_code == 422


def test_endpoint_rejects_unknown_lang(client):
    assert client.get("/api/weather", params={"city": "Pune", "lang": "fr"}).status_code == 422


@pytest.mark.parametrize("offset,lang,phrase", [
    (0, "en", "Frost risk tonight"), (1, "en", "Frost risk tomorrow night"),
    (0, "hi", "आज रात पाले का ख़तरा"), (1, "hi", "कल रात पाले का ख़तरा"),
])
def test_frost_names_the_night(offset, lang, phrase):
    days = days_of([slot(offset, 3, tmin=2)], lang=lang)
    frost = next(a for a in wa.advise_forecast(days, lang=lang) if a["type"] == "frost")
    assert frost["text"].startswith(phrase), frost["text"]


def test_frost_on_a_later_day_in_hindi_has_no_ko():
    days = days_of([slot(0, 12), slot(3, 3, tmin=2)], lang="hi")
    frost = next(a for a in wa.advise_forecast(days, lang="hi") if a["type"] == "frost")
    assert frost["text"].startswith(f"{days[-1]['day_label']} रात") and "को रात" not in frost["text"]


def test_endpoint_survives_unreadable_forecast(client, monkeypatch):
    owm, _ = fake_owm()

    async def broken_forecast(c, path, params):
        if path == "forecast":
            return httpx.Response(200, text="<html>maintenance</html>")
        return await owm(c, path, params)

    monkeypatch.setattr(weather_route, "_owm", broken_forecast)
    r = client.get("/api/weather", params={"city": "Pune"})
    assert r.status_code == 200 and r.json()["forecast"] == []


def test_endpoint_unreadable_current_is_502(client, monkeypatch):
    async def broken(c, path, params):
        return httpx.Response(200, text="not json")

    monkeypatch.setattr(weather_route, "_owm", broken)
    assert client.get("/api/weather", params={"city": "Pune"}).status_code == 502
