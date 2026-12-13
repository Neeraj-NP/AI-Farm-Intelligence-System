"""Mandi price helpers + /api/mandi tests. data.gov.in is faked, so no key or network is needed."""
import httpx
import pytest
from fastapi.testclient import TestClient

import mandi_data as md
from routes import mandi as mandi_route


def row(market, modal, commodity="Wheat", lo=None, hi=None, date="11/12/2026",
        state="Punjab", district="Ludhiana", variety="Local", grade="FAQ"):
    return {"state": state, "district": district, "market": market, "commodity": commodity,
            "variety": variety, "grade": grade, "arrival_date": date,
            "min_price": lo if lo is not None else modal, "max_price": hi if hi is not None else modal,
            "modal_price": modal}


# ── pure helpers ─────────────────────────────────────────────────────────────
def test_clean_keeps_exact_commodity_only_and_sorts():
    raw = [row("A", 2400), row("B", 2600), row("C", 4000, commodity="Green Chilli"), row("D", 2500)]
    out = md.clean_records(raw, "Wheat")
    assert [r["market"] for r in out] == ["B", "D", "A"]


def test_clean_matches_ignoring_spaces_and_case():
    raw = [row("A", 7000, commodity="Green Gram(Moong)(Whole)")]
    assert len(md.clean_records(raw, "Green Gram (Moong)(Whole)")) == 1


def test_clean_drops_bad_prices_dedupes_and_fixes_dates():
    raw = [row("A", 0), row("B", "NA"), row("C", 2500), row("C", 2500), row("E", 2450, lo=2600, hi=2300)]
    out = md.clean_records(raw, "Wheat")
    assert [r["market"] for r in out] == ["C", "E"]
    assert out[0]["arrival_date"] == "2026-12-11"
    # min/max are widened to always bracket the modal price
    e = out[1]
    assert e["min_price"] <= e["modal_price"] <= e["max_price"]


def test_summarize():
    out = md.clean_records([row("A", 2400), row("B", 2600, district="Patiala"), row("C", 2500)], "Wheat")
    s = md.summarize(out)
    assert s["highest"] == 2600 and s["highest_market"] == "B" and s["highest_district"] == "Patiala"
    assert s["lowest"] == 2400 and s["median"] == 2500
    assert s["markets"] == 3 and s["reports"] == 3
    assert s["latest_date"] == "2026-12-11"
    assert md.summarize([]) is None


# ── endpoint ─────────────────────────────────────────────────────────────────
@pytest.fixture
def client(monkeypatch):
    from main import app
    mandi_route._cache.clear()
    monkeypatch.delenv("DATA_GOV_API_KEY", raising=False)
    return TestClient(app)


def fake_feed(records, total=None, status=200):
    calls = []

    async def _fetch_page(client, params):
        calls.append(dict(params))
        off, lim = params["offset"], params["limit"]
        body = {"status": "ok", "total": total if total is not None else len(records),
                "records": records[off:off + lim]}
        return httpx.Response(status, json=body)

    return _fetch_page, calls


def test_options(client):
    data = client.get("/api/mandi/options").json()
    assert "wheat" in data["commodities"] and "Punjab" in data["states"]


def test_prices_with_sample_key_pages_and_filters(client, monkeypatch):
    recs = [row(f"M{i}", 2400 + i) for i in range(25)] + [row("X", 9999, commodity="Green Chilli")]
    fetch, calls = fake_feed(recs)
    monkeypatch.setattr(mandi_route, "_fetch_page", fetch)

    r = client.get("/api/mandi/prices", params={"commodity": "wheat", "state": "Punjab"})
    assert r.status_code == 200
    data = r.json()
    assert data["limited"] is True
    assert len(data["records"]) == 25                   # fuzzy "Green Chilli" row dropped
    assert data["records"][0]["market"] == "M24"
    assert data["summary"]["highest"] == 2424
    assert len(calls) == 3                               # 26 rows / 10 per page
    assert calls[0]["filters[commodity]"] == "Wheat"
    assert calls[0]["filters[state.keyword]"] == "Punjab"
    assert calls[0]["api-key"] == mandi_route.SAMPLE_KEY


def test_prices_with_own_key_uses_large_pages_and_caches(client, monkeypatch):
    monkeypatch.setenv("DATA_GOV_API_KEY", "my-key")
    fetch, calls = fake_feed([row("A", 2500)])
    monkeypatch.setattr(mandi_route, "_fetch_page", fetch)

    first = client.get("/api/mandi/prices", params={"commodity": "wheat"}).json()
    second = client.get("/api/mandi/prices", params={"commodity": "wheat"}).json()
    assert first == second and first["limited"] is False
    assert len(calls) == 1 and calls[0]["limit"] == mandi_route.OWN_PAGE
    assert calls[0]["api-key"] == "my-key"
    assert "filters[state.keyword]" not in calls[0]


def test_prices_empty_result(client, monkeypatch):
    fetch, _ = fake_feed([])
    monkeypatch.setattr(mandi_route, "_fetch_page", fetch)
    data = client.get("/api/mandi/prices", params={"commodity": "apple", "state": "Kerala"}).json()
    assert data["records"] == [] and data["summary"] is None


@pytest.mark.parametrize("params,status", [
    ({"commodity": "durian"}, 400),
    ({"commodity": "wheat", "state": "Atlantis"}, 400),
    ({}, 422),
])
def test_prices_validation(client, params, status):
    assert client.get("/api/mandi/prices", params=params).status_code == status


@pytest.mark.parametrize("status,expected", [(403, 500), (503, 502)])
def test_prices_upstream_errors(client, monkeypatch, status, expected):
    fetch, _ = fake_feed([], status=status)
    monkeypatch.setattr(mandi_route, "_fetch_page", fetch)
    assert client.get("/api/mandi/prices", params={"commodity": "wheat"}).status_code == expected


def test_prices_network_error(client, monkeypatch):
    async def boom(client, params):
        raise httpx.ConnectError("down")
    monkeypatch.setattr(mandi_route, "_fetch_page", boom)
    assert client.get("/api/mandi/prices", params={"commodity": "wheat"}).status_code == 502


def test_prices_serves_stale_cache_when_feed_fails(client, monkeypatch):
    fetch, _ = fake_feed([row("A", 2500)])
    monkeypatch.setattr(mandi_route, "_fetch_page", fetch)
    assert client.get("/api/mandi/prices", params={"commodity": "wheat"}).json()["stale"] is False

    # Expire the cache entry, then make the feed fail
    key = next(iter(mandi_route._cache))
    ts, val = mandi_route._cache[key]
    mandi_route._cache[key] = (ts - mandi_route.CACHE_TTL - 1, val)
    down, _ = fake_feed([], status=500)
    monkeypatch.setattr(mandi_route, "_fetch_page", down)

    data = client.get("/api/mandi/prices", params={"commodity": "wheat"}).json()
    assert data["stale"] is True and data["records"][0]["market"] == "A"
