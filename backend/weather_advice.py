"""
Farming advice from weather data, in English and Hindi.

Pure functions only (no HTTP) so they can be unit-tested with sample data.
Each advisory is {"type": <category>, "text": <localised sentence>}; the frontend
uses `type` to pick an icon, so it never has to parse the text.
"""
from collections import Counter
from datetime import datetime, timedelta, timezone

LANGS = ("en", "hi")

# ── Sentence templates ───────────────────────────────────────────────────────
T = {
    # current conditions
    "storm": {
        "en": "Thunderstorm alert — stay indoors, secure farm equipment and cover harvested produce.",
        "hi": "आंधी-तूफ़ान की चेतावनी — घर के अंदर रहें, खेती के उपकरण सुरक्षित करें और कटी फ़सल को ढक दें।",
    },
    "rain_now": {
        "en": "Rain expected — delay irrigation and pesticide spraying today.",
        "hi": "बारिश की संभावना — आज सिंचाई और कीटनाशक का छिड़काव टाल दें।",
    },
    "wet_fungal": {
        "en": "Wet conditions increase fungal risk — inspect crops for early disease signs after rain.",
        "hi": "नमी से फफूंद रोग का ख़तरा बढ़ता है — बारिश के बाद फ़सल में रोग के शुरुआती लक्षण देखें।",
    },
    "extreme_heat": {
        "en": "Extreme heat ({t}°C) — irrigate crops early morning or late evening to reduce water loss.",
        "hi": "भीषण गर्मी ({t}°C) — पानी की बर्बादी कम करने के लिए सुबह जल्दी या शाम को सिंचाई करें।",
    },
    "high_temp": {
        "en": "High temperature ({t}°C) — increase irrigation frequency and mulch to retain soil moisture.",
        "hi": "तापमान अधिक ({t}°C) — सिंचाई बढ़ाएँ और मिट्टी की नमी बनाए रखने के लिए मल्चिंग करें।",
    },
    "frost_now": {
        "en": "Frost risk ({t}°C) — cover frost-sensitive crops and young seedlings tonight.",
        "hi": "पाले का ख़तरा ({t}°C) — आज रात पाले से प्रभावित होने वाली फ़सलों और छोटे पौधों को ढकें।",
    },
    "cool": {
        "en": "Cool temperature ({t}°C) — delay transplanting of warm-season crops.",
        "hi": "ठंडा मौसम ({t}°C) — गर्म मौसम की फ़सलों की रोपाई अभी टाल दें।",
    },
    "very_humid": {
        "en": "Very high humidity ({h}%) — high risk of fungal diseases like blight and mildew. Monitor leaves closely.",
        "hi": "बहुत अधिक नमी ({h}%) — झुलसा और फफूंदी जैसे रोगों का ख़तरा। पत्तियों पर नज़र रखें।",
    },
    "humid": {
        "en": "Elevated humidity ({h}%) — reduce overhead irrigation to lower disease pressure.",
        "hi": "नमी अधिक ({h}%) — रोग का दबाव कम करने के लिए ऊपर से (फव्वारा) सिंचाई कम करें।",
    },
    "dry_air": {
        "en": "Low humidity ({h}%) — crops losing moisture rapidly. Check soil moisture and irrigate if needed.",
        "hi": "नमी कम ({h}%) — फ़सल तेज़ी से नमी खो रही है। मिट्टी की नमी जाँचें और ज़रूरत हो तो सिंचाई करें।",
    },
    "strong_wind": {
        "en": "Strong winds ({w} m/s) — avoid all spraying operations. Secure crop supports and netting.",
        "hi": "तेज़ हवा ({w} मी/से) — किसी भी तरह का छिड़काव न करें। फ़सल के सहारे और जाली मज़बूत करें।",
    },
    "moderate_wind": {
        "en": "Moderate wind ({w} m/s) — spray only in early morning when wind is calmer.",
        "hi": "मध्यम हवा ({w} मी/से) — छिड़काव सिर्फ़ सुबह जल्दी करें जब हवा शांत हो।",
    },
    "calm_hot": {
        "en": "Calm and warm conditions — a good time for foliar spray, ideally in the cooler part of the day.",
        "hi": "हवा शांत और मौसम गर्म — पत्तियों पर छिड़काव का अच्छा समय, दिन के ठंडे समय में करें।",
    },
    "favorable": {
        "en": "Weather conditions are favorable for most farming activities today.",
        "hi": "आज का मौसम ज़्यादातर खेती के कामों के लिए अनुकूल है।",
    },
    "good_ops": {
        "en": "Good conditions for transplanting, spraying, or harvesting operations.",
        "hi": "रोपाई, छिड़काव या कटाई के लिए अच्छा मौसम है।",
    },
    "low_wind_spray": {
        "en": "Low wind — suitable for pesticide or fertiliser application.",
        "hi": "हवा धीमी है — कीटनाशक या उर्वरक डालने के लिए उपयुक्त।",
    },
    # forecast
    "fc_heavy_rain": {
        "en": "Heavy rain expected {day} (about {mm} mm) — postpone fertiliser and pesticide application and clear field drainage.",
        "hi": "{day} भारी बारिश की संभावना (लगभग {mm} मिमी) — उर्वरक और कीटनाशक डालना टालें, खेत से पानी निकलने का रास्ता साफ़ रखें।",
    },
    "fc_rain_soon": {
        "en": "Rain likely {day} (about {mm} mm) — you can hold off irrigation until then.",
        "hi": "{day} बारिश की संभावना (लगभग {mm} मिमी) — तब तक सिंचाई रोक सकते हैं।",
    },
    "fc_dry_spell": {
        "en": "No significant rain expected for the next {n} days — plan your irrigation.",
        "hi": "अगले {n} दिनों में ख़ास बारिश की संभावना नहीं — सिंचाई की योजना बनाएँ।",
    },
    "fc_heat": {
        "en": "Very hot {day} (up to {t}°C) — irrigate early morning or evening and avoid field work at midday.",
        "hi": "{day} बहुत गर्मी (अधिकतम {t}°C) — सुबह या शाम सिंचाई करें, दोपहर में खेत का काम न करें।",
    },
    "fc_frost": {
        "en": "Frost risk {night} (down to {t}°C) — cover seedlings and irrigate lightly in the evening.",
        "hi": "{night} पाले का ख़तरा (न्यूनतम {t}°C) — छोटे पौधों को ढकें और शाम को हल्की सिंचाई करें।",
    },
    "fc_spray_window": {
        "en": "Good spraying window {day} — dry with light wind.",
        "hi": "{day} छिड़काव के लिए अच्छा समय — मौसम सूखा और हवा धीमी।",
    },
    "fc_humid_spell": {
        "en": "Humid for several days from {day} — watch closely for fungal disease.",
        "hi": "{day} से कई दिन नमी अधिक रहेगी — फफूंद रोगों पर कड़ी नज़र रखें।",
    },
}

DAY_WORDS = {
    "en": {"today": "today", "tomorrow": "tomorrow", "on": "on {d}",
           "weekdays": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]},
    "hi": {"today": "आज", "tomorrow": "कल", "on": "{d} को",
           "weekdays": ["सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"]},
}


def _say(key: str, lang: str, **kw) -> str:
    lang = lang if lang in LANGS else "en"
    return T[key][lang].format(**kw)


def _adv(type_: str, key: str, lang: str, **kw) -> dict:
    return {"type": type_, "text": _say(key, lang, **kw)}


# ── Current conditions ───────────────────────────────────────────────────────
def advise_current(temp: float, humidity: float, wind_speed: float,
                   condition: str, lang: str = "en") -> list[dict]:
    """Advisories for right now. `condition` is OpenWeather's weather[0].main."""
    c = (condition or "").lower()
    raining = "rain" in c or "drizzle" in c
    out = []

    if "thunderstorm" in c:
        out.append(_adv("storm", "storm", lang))
    elif raining:
        out.append(_adv("rain", "rain_now", lang))
        if humidity > 80:
            out.append(_adv("fungal", "wet_fungal", lang))

    t = round(temp)
    if temp > 38:
        out.append(_adv("heat", "extreme_heat", lang, t=t))
    elif temp > 32:
        out.append(_adv("heat", "high_temp", lang, t=t))
    elif temp < 5:
        out.append(_adv("frost", "frost_now", lang, t=t))
    elif temp < 12:
        out.append(_adv("cold", "cool", lang, t=t))

    h = round(humidity)
    if humidity > 85 and not raining:
        out.append(_adv("fungal", "very_humid", lang, h=h))
    elif humidity > 75 and not raining:
        out.append(_adv("fungal", "humid", lang, h=h))
    elif humidity < 30:
        out.append(_adv("dry", "dry_air", lang, h=h))

    w = round(wind_speed, 1)
    if wind_speed > 12:
        out.append(_adv("wind", "strong_wind", lang, w=w))
    elif wind_speed > 6:
        out.append(_adv("wind", "moderate_wind", lang, w=w))
    elif wind_speed < 2 and temp > 28:
        out.append(_adv("spray", "calm_hot", lang))

    if not out:
        out.append(_adv("ok", "favorable", lang))
        if 15 <= temp <= 28 and 50 <= humidity <= 70:
            out.append(_adv("ok", "good_ops", lang))
        if wind_speed < 4:
            out.append(_adv("spray", "low_wind_spray", lang))

    return out


# ── Forecast ─────────────────────────────────────────────────────────────────
def summarize_forecast(items: list[dict], tz_offset_s: int, lang: str = "en",
                       max_days: int = 5, now: datetime | None = None) -> list[dict]:
    """
    Collapse OpenWeather 3-hourly /forecast items into per-day summaries in the
    location's local time.
    """
    tz = timezone(timedelta(seconds=tz_offset_s or 0))
    today = (now or datetime.now(tz)).astimezone(tz).date()
    words = DAY_WORDS[lang if lang in LANGS else "en"]

    by_day: dict = {}
    for it in items:
        local = datetime.fromtimestamp(it["dt"], tz)
        by_day.setdefault(local.date(), []).append((local, it))

    days = []
    for d in sorted(by_day)[:max_days]:
        slots = by_day[d]
        mains = [s["main"] for _, s in slots]
        # Representative condition: the slot closest to midday
        mid_local, mid = min(slots, key=lambda p: abs(p[0].hour - 13))
        w0 = (mid.get("weather") or [{}])[0]
        rain = sum((s.get("rain") or {}).get("3h", 0) for _, s in slots)
        conditions = Counter(((s.get("weather") or [{}])[0].get("main", "")) for _, s in slots)
        # Prefer the wettest/stormiest condition seen if it shows up at least twice
        cond = w0.get("main", "")
        for severe in ("Thunderstorm", "Rain", "Drizzle", "Snow"):
            if conditions.get(severe, 0) >= 2:
                cond = severe
                break

        offset = (d - today).days
        if offset == 0:
            label = words["today"]
        elif offset == 1:
            label = words["tomorrow"]
        else:
            label = words["weekdays"][d.weekday()]

        days.append({
            "date": d.isoformat(),
            "day_label": label,
            "temp_min": round(min(m["temp_min"] for m in mains), 1),
            "temp_max": round(max(m["temp_max"] for m in mains), 1),
            "humidity": round(sum(m["humidity"] for m in mains) / len(mains)),
            "rain_mm": round(rain, 1),
            "rain_chance": round(max(s.get("pop", 0) for _, s in slots) * 100),
            "wind_max": round(max((s.get("wind") or {}).get("speed", 0) for _, s in slots), 1),
            "condition": cond,
            "description": (w0.get("description") or "").capitalize(),
            "_offset": offset,
        })
    return days


def _when(day: dict, lang: str) -> str:
    """'today' / 'tomorrow' / 'on Friday' phrase for use inside a sentence."""
    words = DAY_WORDS[lang if lang in LANGS else "en"]
    if day["_offset"] in (0, 1):
        return day["day_label"]
    return words["on"].format(d=day["day_label"])


def _night(day: dict, lang: str) -> str:
    """'tonight' / 'tomorrow night' / 'Friday night' (Hindi: आज रात / कल रात / शुक्रवार रात)."""
    hi = lang == "hi"
    if day["_offset"] == 0:
        return "आज रात" if hi else "tonight"
    if day["_offset"] == 1:
        return "कल रात" if hi else "tomorrow night"
    return f"{day['day_label']} रात" if hi else f"{day['day_label']} night"


def advise_forecast(days: list[dict], lang: str = "en", limit: int = 5) -> list[dict]:
    """Forward-looking advice from summarize_forecast() output."""
    if not days:
        return []
    out = []

    heavy = next((d for d in days if d["rain_mm"] >= 20), None)
    if heavy:
        out.append(_adv("rain", "fc_heavy_rain", lang, day=_when(heavy, lang), mm=round(heavy["rain_mm"])))
    else:
        soon = next((d for d in days[:3] if d["rain_mm"] >= 2 and d["rain_chance"] >= 40), None)
        if soon:
            out.append(_adv("rain", "fc_rain_soon", lang, day=_when(soon, lang), mm=round(soon["rain_mm"])))

    if sum(d["rain_mm"] for d in days) < 2 and len(days) >= 3:
        out.append(_adv("dry", "fc_dry_spell", lang, n=len(days)))

    hot = next((d for d in days if d["temp_max"] >= 38), None)
    if hot:
        out.append(_adv("heat", "fc_heat", lang, day=_when(hot, lang), t=round(hot["temp_max"])))

    cold = next((d for d in days if d["temp_min"] <= 4), None)
    if cold:
        out.append(_adv("frost", "fc_frost", lang, night=_night(cold, lang), t=round(cold["temp_min"])))

    for i in range(len(days) - 1):
        if days[i]["humidity"] >= 85 and days[i + 1]["humidity"] >= 85:
            out.append(_adv("fungal", "fc_humid_spell", lang, day=_when(days[i], lang)))
            break

    spray = next((d for d in days if d["rain_mm"] < 1 and d["rain_chance"] < 30 and d["wind_max"] < 5), None)
    if spray:
        out.append(_adv("spray", "fc_spray_window", lang, day=_when(spray, lang)))

    return out[:limit]


def public_days(days: list[dict]) -> list[dict]:
    """Strip internal keys before returning days from the API."""
    return [{k: v for k, v in d.items() if not k.startswith("_")} for d in days]
