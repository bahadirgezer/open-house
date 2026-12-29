"""What a judge is told of a home whose photos were read once, in place of those photos.

The reading (house/reading.py, the site's `home_reads`) in lines of text, built by code: a line a room, a line a photo of the street, the back and
the neighbourhood, and how many photos show what. What a photo shows and what only the ad says stay apart in every line.

Left out is what tells a judge nothing: a photo's address, size, print and number, when it was read, why two photos are one room, which alarms rang.
So a portal that moves its photos, or puts them in another order, changes nothing a judge has read (house/judge.py).
"""

from __future__ import annotations

from collections import Counter

# What a photo of no room shows, in the order a judge is told of it, one photo and several.
ELSEWHERE = {"front": "the front", "back": "the back", "view": "the view", "area": "the neighbourhood", "common": "the building's shared parts", "plan": "a floor plan",
             "drawing": "a drawing", "card": "a card or a text", "elsewhere": "another home", "unclear": "nothing that can be placed"}
OUTSIDE = ("front", "back", "view", "area", "common")     # of these each photo has its own line
REAL = {"furnished": "furnished by computer", "drawn": "drawn"}
NO_PHOTO = {"photos": "seen only in another room's photo", "plan": "no photo, on the plan only", "words": "no photo, in the ad's words only"}


def covers(read: dict, listings: list[dict]) -> bool:
    """Whether a reading is of the photos the home's ads have now: whether none of them can be one that nobody read. A photo taken away changes nothing
    of what was seen. A live ad (any, when none is) with more than were counted has a new one. So has a home that misses more of the reading's photos at
    their addresses than were taken away: others stand in their place. But as many as before and all of them elsewhere is a portal that moved them. The site
    has all such homes looked at again, by the photos' prints, and marks as `gone` what is found nowhere (site/worker/lib/home-read.ts)."""
    ads, had = read.get("ads") or {}, [(l, (l.get("data") or {}).get("photos") or []) for l in listings]
    counts = [(ads.get(l["key"], 0), len(photos)) for l, photos in [x for x in had if not x[0].get("gone")] or had]
    if any(now > was for was, now in counts):
        return False
    its = {p["url"] for p in read["reading"]["photos"] if not p.get("gone")}
    missed, fewer = its - {u for _, photos in had for u in photos if isinstance(u, str)}, sum(was - now for was, now in counts)
    return len(missed) <= fewer or not fewer and missed == its


def told(reading: dict) -> dict:
    """The reading as a judge reads it."""
    photos, rooms = reading["photos"], reading["rooms"]
    names = {r["id"]: r["name"] for r in rooms}
    where = Counter("its rooms" if p["in"] in names else ELSEWHERE[p["in"]] for p in photos)
    return {
        "photos": f"{len(photos)}: " + ", ".join(f"{where[k]} of {k}" for k in ("its rooms", *ELSEWHERE.values()) if where[k]),
        "shows": reading["shows"],
        "rooms": [_room(r, [p for p in photos if p["in"] == r["id"]]) for r in rooms],
        "outside": [f"{p['in']}{_marks([p])}: {_both(p)}" for kind in OUTSIDE for p in photos if p["in"] == kind and _both(p)],
        "flags": [f"{f['what']} ({names.get(at, ELSEWHERE.get(at))})" for f in reading["flags"] for at in [photos[f["photo"] - 1]["in"]]],
        "missing": list(reading["missing"]),
        "unsure": list(reading["unsure"]),
    }


def numbers(reading: dict) -> dict:
    """Which photo each line of `outside` and of `flags` tells of, in the order of `told`, and the address of each photo by its number."""
    photos = reading["photos"]
    return {"outside": [n for kind in OUTSIDE for n, p in enumerate(photos, 1) if p["in"] == kind and _both(p)], "flags": [f["photo"] for f in reading["flags"]],
            "urls": {n: p["url"] for n, p in enumerate(photos, 1)}}


def _room(r: dict, photos: list[dict]) -> str:
    """`Living room and kitchen (stairs), floor 0, 34 m², 5 photos. Seen: … Light: … Looks on: … The ad says: …`"""
    more = [k for k in r["is"] if k not in r["name"].lower()]
    n = len(photos)
    head = [r["name"] + (f" ({', '.join(more)})" if more else ""),
            *([f"floor {r['floor']}"] if r["floor"] is not None else []),
            *([f"{r['m2']:g} m²"] if r["m2"] is not None else []),
            f"{n} photo{'s' if n > 1 else ''}{_marks(photos)}" if n else NO_PHOTO[r["from"]]]
    seen = "; ".join(dict.fromkeys(p["sees"] for p in photos if p["sees"]))
    parts = [("Seen", r["seen"]), ("Light", r["light"]), ("Looks on", seen), ("The ad says", r["says"])]
    return ". ".join([", ".join(head), *(f"{what}: {text.rstrip('. ')}" for what, text in parts if text)])


def _marks(photos: list[dict]) -> str:
    """What is to be known of photos before they are believed: that a computer made or furnished them, or that nobody can tell whose home they show."""
    n = len(photos)
    how = Counter(REAL[p["real"]] for p in photos if p["real"] in REAL)
    how["perhaps of another home"] = sum(p["of"] == "unknown" for p in photos)
    said = [f"{'' if k == n else f'{k} of them '}{what}" for what, k in how.items() if k]
    return f" ({', '.join(said)})" if said else ""


def _both(p: dict) -> str:
    return "; ".join(t.rstrip(". ") for t in (p["shows"], p["sees"]) if t)
