"""Homes as GET /api/state?kind=home returns them, for the tests."""

import copy
from dataclasses import replace

from house.hunts import Hunt, Member
from house.listing import Listing
from tests import hunt_seed
from tests.hunt_places_fixture import from_wire

DAY = 86_400_000
T0 = 1794812400000  # 2026-11-16T07:00Z

OWNERS_STATIONS = hunt_seed.STATIONS
WORDS = hunt_seed.WORDS


def hunt(**over) -> Hunt:
    """The tests' own hunt (tests/hunt_seed.py), as the site lists it. With other stations or another ride limit and no `places`, its
    Station has those, and a hunt with no station has no places."""
    base = dict(id=hunt_seed.HUNT, name=hunt_seed.NAME, members=(Member(hunt_seed.OWNER, hunt_seed.OWNER_NAME, True, False),),
                guidance_version=hunt_seed.GUIDANCE_VERSION, guidance=WORDS, scope_version=1, scope=None, stations=OWNERS_STATIONS, **{k: hunt_seed.NUMBERS[k] for k in
                ("ride_km", "price_centre", "price_per_km", "share")})
    base.update(over)
    station, centre = map(from_wire, hunt_seed.PLACES)
    station = replace(station, limit_km=float(base["ride_km"]), points=tuple((name, lat, lon, "station") for name, lat, lon in base["stations"]))
    base.setdefault("places", (station, centre) if station.points else ())
    return Hunt(**base)


OWNERS = hunt()

# One everyday home inside the hunt's search, made up as everything here: 2.7 km from Mechelen's station and 1.5 km from its Grote Markt.
HOME_ID = "p_home"
WHERE = dict(postcode="2800", street="Voorbeeldstraat", number="12", lat=51.0400, lon=4.4700)
FACTS = dict(type="house", bedrooms=3, living_m2=140, plot_m2=160, price=445000)
BEFORE = 460000      # its price until a day ago
AD = ("Te koop: rijwoning met drie slaapkamers en een zonnig tuintje. De keuken is van 2022. "
      "Energielabel B. Het station ligt op tien minuten fietsen.")


def listing(source="site-a", source_id="90000001", n_photos=20, **over) -> dict:
    base = dict(source=source, source_id=source_id, url=f"https://{source}.example/{source_id}", detail="full", **WHERE, **FACTS,
                epc_label="B", epc_kwh=118, description=AD,
                photos=[f"https://img.{source}.example/{source_id}/{i:02d}.jpg" for i in range(1, n_photos + 1)])
    base.update(over)
    return Listing(**base).to_dict()


def home(home_id=HOME_ID, listings=None, verdict=None, answers=None, history=None, **prop) -> dict:
    listings = [listing()] if listings is None else listings
    p = dict(id=home_id, box=None, **WHERE, **FACTS, status="for_sale", merged_into=None, user_status=None, first_seen=T0 - 3 * DAY)
    p.update(prop)
    return {
        "property": p,
        "listings": [{"key": l["key"], "source": l["source"], "url": l["url"], "price": l["price"], "status": l["status"],
                      "gone": False, "hash": "h", "data": copy.deepcopy(l)} for l in listings],
        "history": history if history is not None else [
            {"at": T0 - 3 * DAY, "kind": "new", "old": None, "new": str(BEFORE), "listing_key": listings[0]["key"]},
            {"at": T0 - DAY, "kind": "price", "old": str(BEFORE), "new": str(FACTS["price"]), "listing_key": listings[0]["key"]}],
        "verdict": verdict,
        "answers": answers or [],
    }


def row(h: dict) -> dict:
    """The home's row in GET /api/state?kind=properties."""
    p = h["property"]
    v = h["verdict"]
    return {**{k: p[k] for k in ("id", "postcode", "street", "number", "box", "lat", "lon", "type", "bedrooms",
                                  "living_m2", "price", "status", "merged_into")},
            "verdict": None if v is None else {**{k: v[k] for k in ("stage", "tier", "input_hash", "judge_version")},
                                               "score": v.get("score")}}
