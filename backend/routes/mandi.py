from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from typing import Optional
import asyncio
import logging
import os
import time

import httpx

from mandi_data import COMMODITIES, STATES, clean_records, summarize

router = APIRouter()
logger = logging.getLogger(__name__)

RESOURCE_URL = "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070"
# data.gov.in's public sample key: works without sign-up but returns at most 10 rows per call
SAMPLE_KEY = "579b464db66ec23bdd000001cdd3946e44ce4aad7209ff7b23ac571b"

SAMPLE_PAGE, SAMPLE_MAX_PAGES = 10, 5     # up to 50 rows with the sample key
OWN_PAGE, OWN_MAX_PAGES = 1000, 2         # up to 2000 rows with a personal key
# data.gov.in stalls requests whose User-Agent looks like a Python HTTP library
HEADERS = {"User-Agent": "KrishiBuddy/1.2", "Accept": "application/json"}
CACHE_TTL = 30 * 60                       # the feed updates about once a day
_cache: dict[tuple, tuple[float, dict]] = {}


class MandiRecord(BaseModel):
    state: str
    district: str
    market: str
    variety: str
    grade: str
    arrival_date: Optional[str]
    min_price: float
    max_price: float
    modal_price: float


class MandiSummary(BaseModel):
    reports: int
    markets: int
    highest: float
    highest_market: str
    highest_district: str
    lowest: float
    median: float
    latest_date: Optional[str]


class MandiOutput(BaseModel):
    commodity: str
    state: Optional[str]
    unit: str = "INR/quintal"
    limited: bool            # True when using the sample key (partial results)
    stale: bool = False      # True when the live feed failed and older cached prices are shown
    records: list[MandiRecord]
    summary: Optional[MandiSummary]


async def _fetch_page(client: httpx.AsyncClient, params: dict) -> httpx.Response:
    return await client.get(RESOURCE_URL, params=params)


def _check(resp: httpx.Response) -> dict:
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=500, detail="DATA_GOV_API_KEY is invalid.")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Mandi price service unavailable.")
    try:
        data = resp.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Mandi price service returned bad data.")
    if str(data.get("status", "ok")).lower() == "error":
        raise HTTPException(status_code=502, detail="Mandi price service unavailable.")
    return data


@router.get("/mandi/options")
def mandi_options():
    """Commodity keys and state names accepted by /mandi/prices."""
    return {"commodities": list(COMMODITIES), "states": STATES}


@router.get("/mandi/prices", response_model=MandiOutput)
async def mandi_prices(
    commodity: str = Query(..., description="Commodity key from /mandi/options"),
    state: Optional[str] = Query(None, description="State name from /mandi/options"),
):
    """Latest daily APMC prices (₹/quintal) for a commodity, optionally within one state."""
    if commodity not in COMMODITIES:
        raise HTTPException(status_code=400, detail=f"Unknown commodity '{commodity}'. Supported: {list(COMMODITIES)}")
    if state is not None and state not in STATES:
        raise HTTPException(status_code=400, detail=f"Unknown state '{state}'. Supported: {STATES}")

    own_key = os.getenv("DATA_GOV_API_KEY", "").strip()
    api_key = own_key or SAMPLE_KEY
    page, max_pages = (OWN_PAGE, OWN_MAX_PAGES) if own_key else (SAMPLE_PAGE, SAMPLE_MAX_PAGES)

    cache_key = (commodity, state, bool(own_key))
    hit = _cache.get(cache_key)
    if hit and time.monotonic() - hit[0] < CACHE_TTL:
        return hit[1]

    name = COMMODITIES[commodity]
    base = {"api-key": api_key, "format": "json", "limit": page, "filters[commodity]": name}
    if state:
        base["filters[state.keyword]"] = state

    try:
        raw = await _fetch_all(base, page, max_pages)
    except HTTPException as e:
        # The government feed is often slow or down: fall back to the last good answer
        if e.status_code == 502 and hit:
            logger.warning("mandi feed failed (%s); serving cached prices", e.detail)
            return {**hit[1], "stale": True}
        raise

    records = clean_records(raw, name)
    result = {
        "commodity": commodity,
        "state": state,
        "unit": "INR/quintal",
        "limited": not own_key,
        "stale": False,
        "records": records,
        "summary": summarize(records),
    }
    _cache[cache_key] = (time.monotonic(), result)
    return result


async def _fetch_all(base: dict, page: int, max_pages: int) -> list[dict]:
    try:
        async with httpx.AsyncClient(timeout=15, headers=HEADERS) as client:
            first = _check(await _fetch_page(client, {**base, "offset": 0}))
            raw = list(first.get("records") or [])
            total = int(first.get("total") or 0)
            # The commodity filter is fuzzy, so `total` over-counts; exact matches
            # come first, so a capped number of pages is enough.
            more = range(page, min(total, page * max_pages), page)
            if more:
                resps = await asyncio.gather(
                    *[_fetch_page(client, {**base, "offset": o}) for o in more],
                    return_exceptions=True,
                )
                for r in resps:
                    if isinstance(r, Exception):
                        logger.warning("mandi page failed: %s", r)
                        continue
                    try:
                        raw += _check(r).get("records") or []
                    except HTTPException as e:
                        logger.warning("mandi page failed: %s", e.detail)
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Could not reach the mandi price service.")
    return raw
