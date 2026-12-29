"""Verdicts as a judge would write them, for the tests."""

import copy

FIT_UNKNOWN = {"score": None, "basis": None, "note": None}


def fit(**over) -> dict:
    base = {
        "location": {"score": 3, "basis": "facts", "note": "1.7 km from Mechelen centre"},
        "space": {"score": 3, "basis": "facts", "note": "3 bedrooms, 140 m²"},
        "light": {"score": 4, "basis": "photos", "note": "glass across the back"},
        "energy": {"score": 3, "basis": "facts", "note": "B, 118 kWh/m²"},
        "condition": {"score": 2, "basis": "photos", "note": "kitchen dated"},
        "outdoor": dict(FIT_UNKNOWN),
        "price": {"score": 2, "basis": "facts", "note": "3,179 €/m²"},
    }
    base.update(over)
    return base


def verdict(**over) -> dict:
    base = {
        "tier": "maybe",
        "score": 62,
        "why": "Bright 3-bed near the ring; no garage named, which the guidance makes decisive",
        "tradeoffs": ["light for distance to centre"],
        "unknowns": ["Is there a garage or a parking place?"],
        "red_flags": [],
        "energy": "Flanders B, 118 kWh/m²: no renovation obligation",
        "fit": fit(),
        "standout": "Glass across the whole back",
        "facts": facts(),
    }
    base.update(copy.deepcopy(over))
    return base


def final(**over) -> dict:
    """What the second judge writes: a tier, a score and one line (schema/final.schema.json)."""
    return {"tier": "opportunity", "score": 84, "why": "Confirmed: garage in the ad's facts, 1.4 km to centre, EPC B", **copy.deepcopy(over)}


def facts(**over) -> dict:
    kind = "closed" if over.get("parking") in ("included", "extra") else None
    return {"parking": "unknown", "parking_price": None, "parking_kind": kind, "tenancy": "unknown", "let_until": None, **over}


def screen(**over) -> dict:
    v = verdict(tier="no", rule="A home to live in around Mechelen or Antwerp",
                evidence="postcode 8400 (Ostend), from site-a")
    for name in ("fit", "standout", "facts"):
        del v[name]
    v.update(over)
    return v
