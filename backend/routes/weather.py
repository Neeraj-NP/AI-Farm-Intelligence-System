from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from typing import Literal, Optional
import asyncio
import httpx
import os

from weather_advice import advise_current, advise_forecast, summarize_forecast, public_days

router = APIRouter()

BASE_URL = "https://api.openweathermap.org/data/2.5"


class Advisory(BaseModel):
    type: str   # storm | rain | fungal | heat | cold | frost | dry | wind | spray | ok
    text: str


class ForecastDay(BaseModel):
    date: str
    day_label: str
    temp_min: float
    temp_max: float
    humidity: int
    rain_mm: float
    rain_chance: int
    wind_max: float
    condition: str
    description: str


class WeatherOutput(BaseModel):
    location: str
    country: str
    temperature: float
    humidity: float
    description: str
    condition: str
    wind_speed: float
    advisories: list[Advisory]
    forecast: list[ForecastDay]
    forecast_advisories: list[Advisory]


async def _owm(client: httpx.AsyncClient, path: str, params: dict) -> httpx.Response:
    return await client.get(f"{BASE_URL}/{path}", params=params)


def _raise_for(resp: httpx.Response, where: str):
    if resp.status_code == 404:
        raise HTTPException(status_code=404, detail=f"Location '{where}' not found.")
    if resp.status_code == 401:
        raise HTTPException(status_code=500, detail="OPENWEATHER_API_KEY is invalid or not yet active.")
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail="Weather service unavailable.")


@router.get("/weather", response_model=WeatherOutput)
async def get_weather(
    city: Optional[str] = Query(None, min_length=2, max_length=100),
    lat:  Optional[float] = Query(None, ge=-90, le=90),
    lon:  Optional[float] = Query(None, ge=-180, le=180),
    lang: Literal["en", "hi"] = "en",
):
    """Current weather, 5-day forecast and farming advice for a city or GPS location."""
    api_key = os.getenv("OPENWEATHER_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="OPENWEATHER_API_KEY not set in .env")

    if lat is not None and lon is not None:
        loc, where = {"lat": lat, "lon": lon}, f"{lat},{lon}"
    elif city and city.strip():
        loc, where = {"q": city.strip()}, city.strip()
    else:
        raise HTTPException(status_code=422, detail="Provide either city or both lat and lon.")

    params = {**loc, "appid": api_key, "units": "metric", "lang": lang}

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            current, forecast = await asyncio.gather(
                _owm(client, "weather", params),
                _owm(client, "forecast", params),
                return_exceptions=True,
            )
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Could not reach the weather service.")

    if isinstance(current, Exception):
        raise HTTPException(status_code=502, detail="Could not reach the weather service.")
    _raise_for(current, where)
    try:
        data = current.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="The weather service sent an unreadable reply.")

    main, wind = data.get("main", {}), data.get("wind", {})
    w0 = (data.get("weather") or [{}])[0]
    condition = w0.get("main", "")

    # The forecast is a bonus: if it fails we still return current conditions.
    days = []
    fc = None
    if not isinstance(forecast, Exception) and forecast.status_code == 200:
        try:
            fc = forecast.json()
        except ValueError:
            pass                                         # unreadable forecast: show current conditions only
    if fc is not None:
        days = summarize_forecast(fc.get("list", []),
                                  (fc.get("city") or {}).get("timezone", data.get("timezone", 0)),
                                  lang=lang)

    return WeatherOutput(
        location=data.get("name") or where,
        country=(data.get("sys") or {}).get("country", ""),
        temperature=round(main.get("temp", 0), 1),
        humidity=main.get("humidity", 0),
        description=(w0.get("description") or "").capitalize(),
        condition=condition,
        wind_speed=round(wind.get("speed", 0), 1),
        advisories=advise_current(main.get("temp", 20), main.get("humidity", 50),
                                  wind.get("speed", 0), condition, lang),
        forecast=public_days(days),
        forecast_advisories=advise_forecast(days, lang),
    )
