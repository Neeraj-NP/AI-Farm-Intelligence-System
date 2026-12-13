"""Krishi Mitra: a farming chat assistant on the Claude API.

Claude answers farmers' questions in Hindi or English and calls the app's own
features as tools (weather, mandi prices, district yields, crop recommendation,
the disease model's crop list), so live numbers come from the same sources as
the rest of the app instead of being made up.

Needs Anthropic credentials: ANTHROPIC_API_KEY in backend/.env, or a profile
from `ant auth login`. Model and effort can be changed with CHAT_MODEL and
CHAT_EFFORT.
"""
from __future__ import annotations

import difflib
import json
import logging
import os
import threading
import time
from collections import deque
from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, model_validator

from mandi_data import COMMODITIES, STATES as MANDI_STATES

logger = logging.getLogger(__name__)
router = APIRouter()

MODEL = os.getenv("CHAT_MODEL") or "claude-opus-5-5"
EFFORT = os.getenv("CHAT_EFFORT") or "low"         # chat: short answers, few tool calls
MAX_TOKENS = 8000                                 # replies are short; includes thinking
MAX_STEPS = 6                                     # model calls per question (tool rounds)
MAX_TURNS = 20                                    # history kept per request
FALLBACK_BETA = "server-side-fallback-2026-07-01"
USER_CHARS = 4000                                 # longest question accepted
# Abuse limits: each question can make several model calls billed to the owner's key
PER_IP_PER_MIN = int(os.getenv("CHAT_PER_IP_PER_MIN") or 6)
PER_IP_PER_DAY = int(os.getenv("CHAT_PER_IP_PER_DAY") or 100)
DAILY_LIMIT = int(os.getenv("CHAT_DAILY_LIMIT") or 1000)   # all users together

SYSTEM = """You are Krishi Mitra, the farming assistant in the Krishi Buddy app, talking with farmers in India.

How to answer:
- Reply in the language the farmer writes in. If they write Hindi (Devanagari or Hinglish), reply in simple Hindi in Devanagari. The app's language setting is given at the start of the conversation; use it when the farmer's language is unclear.
- Use simple, everyday words, as a helpful agriculture officer would speak to a farmer. Keep answers short: usually under 120 words, with at most 5 short bullet points starting with "- ". No tables, headings or bold text.
- Use Indian units: quintal, acre or bigha, rupees (₹), °C, mm of rain.
- Be practical: what to do, when, and how much.

Live data:
- For weather, mandi prices, district yields or crop suggestions from soil tests, call the tools. Never guess a price, a forecast or a yield figure. If a tool fails or has no data, say so plainly and suggest where to check (e.g. the local mandi, IMD's Meghdoot app).
- Mandi prices are in ₹ per quintal and can be a few days old; mention the date.
- If you need the farmer's district, state or city and don't know it, ask for it.

Pests, diseases and chemicals:
- For a disease or pest, explain the likely cause and give cultural and preventive steps first. If a pesticide or fungicide is needed, name the active ingredient generally used in India for that problem, and tell the farmer to follow the dose on the label, wear protection, and confirm with the local Krishi Vigyan Kendra (KVK) or agriculture officer. Do not invent exact doses.
- For a sick plant, suggest the app's Disease Detection page: take a clear photo of one affected leaf in daylight.
- For anything beyond your knowledge, or urgent problems, suggest the free Kisan Call Centre: 1800-180-1551.

Stay on farming, crops, livestock, weather, markets and government schemes for farmers. For other topics, politely say you can only help with farming. Never claim to be a human expert."""

TOOLS = [
    {
        "name": "get_weather",
        "description": "Current weather, a 5-day forecast and farming advice (spraying windows, rain, heat, frost, fungal risk) for an Indian city or town.",
        "input_schema": {
            "type": "object",
            "properties": {"city": {"type": "string", "description": "City or town name, e.g. 'Nashik'"}},
            "required": ["city"],
        },
    },
    {
        "name": "get_mandi_prices",
        "description": "Latest APMC mandi prices in ₹ per quintal for one commodity, optionally in one state: best, typical (median) and lowest price, and the top markets.",
        "input_schema": {
            "type": "object",
            "properties": {
                "commodity": {"type": "string", "enum": sorted(COMMODITIES)},
                "state": {"type": "string", "description": "Indian state name, e.g. 'Maharashtra'. Leave out for all of India."},
            },
            "required": ["commodity"],
        },
    },
    {
        "name": "get_district_yield",
        "description": "A district's crop yield history (government APY data), comparison with the state and India, and the model's forecast for the next season. Use for questions like 'how much wheat per acre can I expect in Ludhiana'.",
        "input_schema": {
            "type": "object",
            "properties": {
                "state": {"type": "string"},
                "district": {"type": "string"},
                "crop": {"type": "string", "description": "Crop key, e.g. rice, wheat, maize, bajra, gram, arhar, mustard, soyabean, groundnut, sugarcane"},
                "season": {"type": "string", "description": "Kharif, Rabi, Whole Year, Summer, Autumn or Winter. Leave out to use the crop's main season in the district."},
            },
            "required": ["state", "district", "crop"],
        },
    },
    {
        "name": "recommend_crop",
        "description": "Suggest the 3 best crops from a soil test and climate: N, P, K (kg/ha, 0-200), soil pH, average temperature (°C), humidity (%) and the season's rainfall (mm, 0-500). Only call this when the farmer has given soil test values; you may fill temperature, humidity and rainfall from the weather or typical values for their area, and say so.",
        "input_schema": {
            "type": "object",
            "properties": {
                "nitrogen": {"type": "number"}, "phosphorus": {"type": "number"}, "potassium": {"type": "number"},
                "ph": {"type": "number"}, "temperature": {"type": "number"}, "humidity": {"type": "number"},
                "rainfall": {"type": "number"},
            },
            "required": ["nitrogen", "phosphorus", "potassium", "ph", "temperature", "humidity", "rainfall"],
        },
    },
    {
        "name": "disease_photo_check_crops",
        "description": "The crops and diseases the app's leaf-photo Disease Detection can recognise, with its tested accuracy per crop. Use it to tell the farmer whether a photo check can help for their crop.",
        "input_schema": {"type": "object", "properties": {"crop": {"type": "string", "description": "Optional crop name to look up"}}},
    },
]


# ── Tools ──────────────────────────────────────────────────────────────

class ToolError(Exception):
    """A problem the model should see and explain (bad input, no data)."""


def _detail(e: Exception) -> str:
    return str(getattr(e, "detail", e))


def _match(name: str, options, what: str) -> str:
    """Case-insensitive match of a model-supplied place name, with close-spelling fallback."""
    if not isinstance(name, str) or not name.strip():
        raise ToolError(f"{what} is required")
    lower = {o.lower(): o for o in options}
    key = name.strip().lower()
    if key in lower:
        return lower[key]
    close = difflib.get_close_matches(key, list(lower), n=3, cutoff=0.75)
    if len(close) == 1 or (close and difflib.SequenceMatcher(None, key, close[0]).ratio() >= 0.9):
        return lower[close[0]]
    hint = f" Did you mean: {', '.join(lower[c] for c in close)}?" if close else ""
    raise ToolError(f"Unknown {what} '{name}'.{hint}")


async def tool_weather(args: dict, lang: str) -> dict:
    from routes import weather
    city = args.get("city")
    if not isinstance(city, str) or len(city.strip()) < 2:
        raise ToolError("city is required")
    w = weather.WeatherOutput.model_validate(await weather.get_weather(city=city.strip(), lat=None, lon=None, lang=lang))
    return {
        "location": w.location, "now": {"temp_c": w.temperature, "humidity": w.humidity, "sky": w.description,
                                        "wind_mps": w.wind_speed},
        "advice_now": [a.text for a in w.advisories],
        "forecast": [{"date": d.date, "min_c": d.temp_min, "max_c": d.temp_max, "rain_mm": d.rain_mm,
                      "rain_chance_pct": d.rain_chance, "sky": d.description} for d in w.forecast],
        "advice_next_days": [a.text for a in w.forecast_advisories],
    }


async def tool_mandi(args: dict, lang: str) -> dict:
    from routes import mandi
    commodity = args.get("commodity")
    if commodity not in COMMODITIES:
        raise ToolError(f"Unknown commodity '{commodity}'. Known: {', '.join(sorted(COMMODITIES))}")
    state = args.get("state")
    state = _match(state, MANDI_STATES, "state") if state else None
    m = mandi.MandiOutput.model_validate(await mandi.mandi_prices(commodity=commodity, state=state))
    if not m.records:
        return {"commodity": commodity, "state": state, "result": "no recent prices reported"}
    best = sorted(m.records, key=lambda r: -r.modal_price)[:8]
    return {
        "commodity": commodity, "state": state or "all India", "unit": "₹/quintal",
        "summary": m.summary.model_dump() if m.summary else None,
        "partial_data": m.limited, "old_prices_feed_down": m.stale,
        "top_markets": [{"market": r.market, "district": r.district, "state": r.state, "date": r.arrival_date,
                         "typical": r.modal_price, "min": r.min_price, "max": r.max_price} for r in best],
    }


TONNE_HA_TO_QUINTAL_ACRE = 10 / 2.4711


def _district_yield(args: dict) -> dict:
    from routes import district_yield as dy
    d = dy.get_data()
    state = _match(args.get("state"), d["states"], "state")
    district = _match(args.get("district"), d["states"][state], f"district in {state}")
    opts = dy.district_crops(state=state, district=district)["options"]
    crop = (args.get("crop") or "").strip().lower()
    crop_opts = [o for o in opts if o["crop"] == crop]
    if not crop_opts:
        grown = sorted({o["crop"] for o in opts})
        raise ToolError(f"No recent {crop or 'crop'} data for {district}, {state}. Crops with data: {', '.join(grown)}")
    season = args.get("season")
    if season:
        season = _match(season, [o["season"] for o in crop_opts], f"season for {crop}")
    else:
        season = crop_opts[0]["season"]           # biggest area first
    f = dy.forecast(state=state, district=district, crop=crop, season=season, area_ha=None)
    q = lambda v: None if v is None else round(v * TONNE_HA_TO_QUINTAL_ACRE, 1)  # noqa: E731
    fc, cmp_, rain = f["forecast"], f["comparison"], f.get("rainfall")
    return {
        "state": state, "district": district, "crop": crop, "season": season,
        "unit": "quintal per acre",
        "forecast": {"season": fc.get("label"), "expected": q(fc.get("yield")), "range_low": q(fc.get("low")),
                     "range_high": q(fc.get("high"))},
        "recent_years": [{"year": h["label"], "yield": q(h["yield"])} for h in f["history"][-5:]],
        "average_last_3_years": {"years": f"{cmp_['from_label']} to {cmp_['to_label']}", "district": q(cmp_["district"]),
                                 "state": q(cmp_["state"]), "india": q(cmp_["india"]),
                                 "district_rank_in_state": f"{cmp_['rank']} of {cmp_['districts']}" if cmp_["rank"] else None},
        "rainfall_effect": None if not rain else {
            "season_normal_mm": rain.get("normal_mm"),
            "dry_seasons": rain.get("dry"), "wet_seasons": rain.get("wet"),
            "note": "avg_change_pct = yield change versus the 3 seasons before, in the district's past dry or wet seasons"},
        "note": "Forecast uses past yields only; the coming season's weather is not known. Typical error about 10%.",
    }


def _recommend(args: dict) -> dict:
    from pydantic import ValidationError
    from routes import crop
    keys = ["nitrogen", "phosphorus", "potassium", "ph", "temperature", "humidity", "rainfall"]
    try:
        inp = crop.CropInput(**{k: args[k] for k in keys})
    except (KeyError, ValidationError) as e:
        raise ToolError(f"Need valid numbers for: {', '.join(keys)} ({type(e).__name__})")
    out = crop.predict_crop(inp).model_dump()
    out["note"] = "Model trained on a small public dataset; check with local experience and the KVK."
    return out


def _disease_crops(args: dict) -> dict:
    from routes import disease
    data = disease.disease_crops()
    crops = data["crops"]
    want = (args.get("crop") or "").strip().lower()
    if want:
        hit = [c for c in crops if c["crop"] == want]
        if not hit:
            return {"crop": want, "supported": False, "supported_crops": [c["crop"] for c in crops]}
        return {"supported": True, **hit[0], "accuracy_note": "accuracy = % correct on test photos; field photos score lower"}
    return {"crops": [{"crop": c["crop"], "accuracy_pct": c["accuracy"]} for c in crops],
            "overall_accuracy_pct": data["accuracy_within_crop"],
            "note": "Accuracy is on test photos; real field photos score lower."}


async def run_tool(name: str, args: dict, lang: str) -> dict:
    if not isinstance(args, dict):
        raise ToolError("invalid input")
    if name == "get_weather":
        return await tool_weather(args, lang)
    if name == "get_mandi_prices":
        return await tool_mandi(args, lang)
    if name == "get_district_yield":
        return await run_in_threadpool(_district_yield, args)
    if name == "recommend_crop":
        return await run_in_threadpool(_recommend, args)
    if name == "disease_photo_check_crops":
        return await run_in_threadpool(_disease_crops, args)
    raise ToolError(f"Unknown tool {name}")


# ── Claude client ──────────────────────────────────────────────────────

_client = None


def get_client():
    """The Anthropic client, or None when the SDK isn't installed."""
    global _client
    if _client is None:
        try:
            import anthropic
        except ImportError:
            return None
        _client = anthropic.AsyncAnthropic()
    return _client


def has_credentials() -> bool:
    if os.getenv("ANTHROPIC_API_KEY") or os.getenv("ANTHROPIC_AUTH_TOKEN"):
        return True
    return os.path.isdir(os.path.join(os.path.expanduser("~"), ".config", "anthropic"))


# ── API ────────────────────────────────────────────────────────────────

class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    # Assistant turns are the app's own earlier replies, which can be long
    content: str = Field(..., min_length=1, max_length=20000)

    @model_validator(mode="after")
    def _question_length(self):
        if self.role == "user" and len(self.content) > USER_CHARS:
            raise ValueError(f"Question is too long (max {USER_CHARS} characters)")
        return self


class ChatInput(BaseModel):
    # The client sends recent history; anything past MAX_TURNS is dropped here, not rejected
    messages: list[ChatTurn] = Field(..., min_length=1, max_length=200)
    lang: Literal["en", "hi"] = "en"
    place: Optional[str] = Field(None, max_length=120, description="Farmer's district/state, if known")


class ChatOutput(BaseModel):
    reply: str
    tools_used: list[str]
    model: str


@router.get("/chat/status")
def chat_status():
    """Whether the assistant can answer (SDK installed and credentials found)."""
    ok = get_client() is not None and has_credentials()
    return {"available": ok, "model": MODEL}


def build_messages(body: ChatInput) -> list[dict]:
    turns = body.messages[-MAX_TURNS:]
    while turns and turns[0].role != "user":
        turns = turns[1:]
    if not turns or turns[-1].role != "user":
        raise HTTPException(status_code=400, detail="The last message must be the farmer's question.")
    # Stable context in the first message, so the prompt prefix stays cacheable across turns
    ctx = f"[App language: {'Hindi' if body.lang == 'hi' else 'English'}. Today: {date.today():%d %B %Y}."
    if body.place:
        ctx += f" Farmer's area: {body.place.strip()}."
    ctx += "]\n\n"
    msgs = [{"role": t.role, "content": t.content} for t in turns]
    msgs[0] = {"role": "user", "content": ctx + msgs[0]["content"]}
    return msgs


class RateLimiter:
    """In-memory limits per client IP and for the whole server (one process)."""

    def __init__(self):
        self.lock = threading.Lock()
        self.by_ip: dict[str, deque] = {}
        self.day = None
        self.today_total = 0

    def check(self, ip: str, now: float | None = None) -> Optional[str]:
        now = time.time() if now is None else now
        with self.lock:
            today = time.strftime("%Y-%m-%d", time.gmtime(now))
            if today != self.day:
                self.day, self.today_total, self.by_ip = today, 0, {}
            if self.today_total >= DAILY_LIMIT:
                return "day"
            q = self.by_ip.setdefault(ip, deque())
            if len(q) >= PER_IP_PER_DAY:
                return "day"
            if sum(1 for t in q if t > now - 60) >= PER_IP_PER_MIN:
                return "minute"
            q.append(now)
            self.today_total += 1
            return None


limiter = RateLimiter()

LIMITED = {
    "minute": "Too many questions in a minute. Please wait a little and ask again.",
    "day": "The assistant has reached today's question limit. Please try again tomorrow.",
}


REFUSAL = {"en": "Sorry, I can't help with that. Please ask me about farming, crops, weather or mandi prices.",
           "hi": "माफ़ कीजिए, मैं इसमें मदद नहीं कर सकता। कृपया खेती, फसल, मौसम या मंडी भाव के बारे में पूछें।"}


@router.post("/chat", response_model=ChatOutput)
async def chat(body: ChatInput, request: Request):
    """Answer a farmer's question, calling the app's tools when live data is needed."""
    client = get_client()
    if client is None or not has_credentials():
        raise HTTPException(status_code=503, detail="Chat assistant is not set up: set ANTHROPIC_API_KEY in backend/.env")
    import anthropic

    messages = build_messages(body)
    limited = limiter.check(request.client.host if request.client else "unknown")
    if limited:
        raise HTTPException(status_code=429, detail=LIMITED[limited])
    tools_used: list[str] = []
    response = None
    try:
        for step in range(MAX_STEPS):
            # On the last round the model must answer from what it has, not call more tools
            last = step == MAX_STEPS - 1
            response = await client.beta.messages.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                system=SYSTEM,
                tools=TOOLS,
                tool_choice={"type": "none"} if last else {"type": "auto"},
                messages=messages,
                output_config={"effort": EFFORT},
                cache_control={"type": "ephemeral"},
                betas=[FALLBACK_BETA],
                fallbacks="default",
            )
            if response.stop_reason == "refusal":
                return ChatOutput(reply=REFUSAL[body.lang], tools_used=tools_used, model=response.model)
            if response.stop_reason == "pause_turn":
                messages.append({"role": "assistant", "content": response.content})
                continue
            calls = [b for b in response.content if b.type == "tool_use"]
            if not calls or response.stop_reason == "max_tokens":
                break
            messages.append({"role": "assistant", "content": response.content})
            results = []
            for call in calls:
                tools_used.append(call.name)
                try:
                    out = await run_tool(call.name, call.input, body.lang)
                    results.append({"type": "tool_result", "tool_use_id": call.id,
                                    "content": json.dumps(out, ensure_ascii=False, default=str)})
                except ToolError as e:
                    results.append({"type": "tool_result", "tool_use_id": call.id, "is_error": True, "content": str(e)})
                except HTTPException as e:
                    results.append({"type": "tool_result", "tool_use_id": call.id, "is_error": True, "content": _detail(e)})
                except Exception as e:                      # a tool bug must not end the chat
                    logger.exception("chat tool %s failed", call.name)
                    results.append({"type": "tool_result", "tool_use_id": call.id, "is_error": True,
                                    "content": f"Tool failed: {type(e).__name__}"})
            messages.append({"role": "user", "content": results})
    except anthropic.AuthenticationError:
        raise HTTPException(status_code=503, detail="Chat assistant credentials are invalid. Check ANTHROPIC_API_KEY.")
    except anthropic.RateLimitError:
        raise HTTPException(status_code=429, detail="Too many questions right now. Please try again in a minute.")
    except anthropic.APIConnectionError:
        raise HTTPException(status_code=503, detail="Could not reach the AI service. Check the internet connection.")
    except anthropic.APIStatusError as e:
        logger.error("Claude API error %s (request %s)", e.status_code, getattr(e, "request_id", None))
        raise HTTPException(status_code=502, detail="The AI service had a problem. Please try again.")

    reply = "".join(b.text for b in response.content if b.type == "text").strip() if response else ""
    if not reply:
        reply = ("माफ़ कीजिए, मैं अभी जवाब नहीं बना पाया। कृपया सवाल दोबारा पूछें।" if body.lang == "hi"
                 else "Sorry, I couldn't finish that answer. Please ask again.")
    return ChatOutput(reply=reply, tools_used=list(dict.fromkeys(tools_used)), model=response.model if response else MODEL)
