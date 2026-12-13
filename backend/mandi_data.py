"""Mandi (APMC market) price helpers: commodity/state catalogs and pure
functions that clean and summarise rows from data.gov.in's
"Current Daily Price of Various Commodities from Various Markets (Mandi)" feed.

Prices in the feed are in rupees per quintal (100 kg).
"""
from __future__ import annotations

import re
from datetime import datetime
from statistics import median

# key -> exact commodity name used by the feed (AGMARKNET naming)
COMMODITIES: dict[str, str] = {
    # cereals & millets
    "wheat": "Wheat",
    "paddy": "Paddy(Dhan)(Common)",
    "rice": "Rice",
    "maize": "Maize",
    "bajra": "Bajra(Pearl Millet/Cumbu)",
    "jowar": "Jowar(Sorghum)",
    # pulses
    "gram": "Bengal Gram(Gram)(Whole)",
    "arhar": "Arhar (Tur/Red Gram)(Whole)",
    "moong": "Green Gram (Moong)(Whole)",
    "urad": "Black Gram (Urd Beans)(Whole)",
    "masoor": "Lentil (Masur)(Whole)",
    # oilseeds & fibre
    "mustard": "Mustard",
    "soyabean": "Soyabean",
    "groundnut": "Groundnut",
    "cotton": "Cotton",
    # vegetables
    "potato": "Potato",
    "onion": "Onion",
    "tomato": "Tomato",
    "cauliflower": "Cauliflower",
    "cabbage": "Cabbage",
    "brinjal": "Brinjal",
    "bhindi": "Bhindi(Ladies Finger)",
    "green_chilli": "Green Chilli",
    "peas": "Peas Wet",
    "garlic": "Garlic",
    "ginger": "Ginger(Green)",
    # fruits & plantation
    "banana": "Banana",
    "apple": "Apple",
    "mango": "Mango",
    "coconut": "Coconut",
}

# States/UTs as spelled in the feed (note "Chattisgarh", "NCT of Delhi", "Pondicherry")
STATES: list[str] = [
    "Andhra Pradesh", "Assam", "Bihar", "Chandigarh", "Chattisgarh", "Goa", "Gujarat",
    "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala",
    "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Nagaland", "NCT of Delhi",
    "Odisha", "Pondicherry", "Punjab", "Rajasthan", "Tamil Nadu", "Telangana", "Tripura",
    "Uttar Pradesh", "Uttarakhand", "West Bengal",
]


def _norm(s: str) -> str:
    """Compare names ignoring case and whitespace ("Green Gram (Moong)" == "Green Gram(Moong)")."""
    return re.sub(r"\s+", "", str(s or "")).lower()


def _iso_date(s: str) -> str | None:
    """Feed dates are dd/mm/yyyy; return yyyy-mm-dd or None."""
    try:
        return datetime.strptime(str(s).strip(), "%d/%m/%Y").date().isoformat()
    except (ValueError, TypeError):
        return None


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def clean_records(raw: list[dict], commodity_name: str) -> list[dict]:
    """Keep only exact commodity matches (the feed's filter is fuzzy), drop rows
    without a usable modal price, normalise fields, de-duplicate and sort by
    modal price (highest first)."""
    want = _norm(commodity_name)
    seen: set[tuple] = set()
    out: list[dict] = []
    for r in raw:
        if _norm(r.get("commodity")) != want:
            continue
        modal = _num(r.get("modal_price"))
        if modal is None:
            continue
        lo = _num(r.get("min_price")) or modal
        hi = _num(r.get("max_price")) or modal
        row = {
            "state": str(r.get("state", "")).strip(),
            "district": str(r.get("district", "")).strip(),
            "market": str(r.get("market", "")).strip(),
            "variety": str(r.get("variety", "")).strip(),
            "grade": str(r.get("grade", "")).strip(),
            "arrival_date": _iso_date(r.get("arrival_date")),
            "min_price": round(min(lo, modal), 2),
            "max_price": round(max(hi, modal), 2),
            "modal_price": round(modal, 2),
        }
        key = (row["state"], row["district"], row["market"], row["variety"],
               row["grade"], row["arrival_date"], row["modal_price"])
        if key in seen:
            continue
        seen.add(key)
        out.append(row)
    out.sort(key=lambda x: (-x["modal_price"], x["market"]))
    return out


def summarize(records: list[dict]) -> dict | None:
    """Headline numbers across markets, using each row's modal price."""
    if not records:
        return None
    modals = [r["modal_price"] for r in records]
    best = max(records, key=lambda r: r["modal_price"])
    dates = [r["arrival_date"] for r in records if r["arrival_date"]]
    return {
        "reports": len(records),
        "markets": len({(r["state"], r["district"], r["market"]) for r in records}),
        "highest": best["modal_price"],
        "highest_market": best["market"],
        "highest_district": best["district"],
        "lowest": min(modals),
        "median": round(median(modals), 2),
        "latest_date": max(dates) if dates else None,
    }
