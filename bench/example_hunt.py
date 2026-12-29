"""The example hunt as rows for a site: bench/build_look.py writes them down for bench/example-site.mjs. Nothing of it goes near a live site."""

from __future__ import annotations

import json

from bench import examples, places
from house import judge
from house.hunts import Hunt
from house.identity import address_key, address_parts

LOOKED = 1_798_272_000_000     # 26 Dec 2026, 08:00 UTC: the day the example hunt was made, whatever day it is looked at
# The stations and squares of hunt.toml are public ones that the site knows, by its key (site/worker/lib/places.ts PUBLIC). Without it a map calls them private and draws no line.
PUBLIC = {"Mechelen": "mechelen", "Brussels-North": "brussels-north", "Brussels-Central": "brussels-central",
          "Mechelen, Grote Markt": "mechelen-centre", "Brussels, Grand-Place": "brussels-centre"}


def add(out: dict, home: examples.Example, sun: dict | None, looked: int) -> dict:
    """A home as its rows, put to those that are there. `sun`: its sun as a run works it out. `looked`: when it was looked up, which is also the day of an ad that has none."""
    # Use the same ads for the price on the site and the facts given to the judge.
    state = home.state()
    own = state["property"]
    days = [e["at"] for e in state["history"]] or [looked]
    key = address_key(own["postcode"], *address_parts(own["street"], own["number"], own["box"]))      # as the run's load makes it; none without a street
    gone = {e["listing_key"]: e["at"] for e in state["history"] if e["kind"] == "gone"}
    born = {e["listing_key"]: e["at"] for e in state["history"] if e["kind"] == "new"}
    slot = sum(p["address_key"] == key for p in out["properties"] if key)      # two flats of one building, whose ads give no box number
    photo = next((ad["data"]["photos"][0] for ad in state["listings"] if not ad["gone"] and ad["data"]["photos"]), None)      # as house/load.py gives a home its main photo
    out["properties"].append({**own, "main_photo": photo, "address_key": key, "address_slot": slot, "first_seen": min(days), "last_seen": max(days)})
    for ad in state["listings"]:
        out["listings"].append({"key": ad["key"], "property_id": home.id, "source": ad["source"], "source_id": ad["key"].split(":", 1)[1], "url": ad["url"], "price": ad["price"], "status": ad["status"],
                                "data": json.dumps(ad["data"], ensure_ascii=False), "hash": "example", "row_hash": "example", "missed_runs": 3 * ad["gone"], "gone": int(ad["gone"]),
                                "first_seen": born.get(ad["key"], looked), "last_seen": gone.get(ad["key"], max(days))})
    earlier = {l.key: home.before[i][1] for i, l in home.ads if i in home.before}      # the site keeps the words an ad had until it was rewritten (store.ts)
    out["events"] += [{"property_id": home.id, **{k: e[k] for k in ("at", "kind", "old", "new", "listing_key")},
                       **({"old": earlier[e["listing_key"]]} if e["kind"] == "description" else {})} for e in state["history"]]
    if sun:
        out["sun"].append({**sun, "property_id": home.id, "looked_up_at": looked, "address_key": key, "asked": None})
    return state


def places_of(h: Hunt, public: dict[str, str]) -> str:
    """A hunt's places as its row has them. `public`: the key of each point that the site knows itself, by its name."""
    return json.dumps([{"id": p.id, "name": p.name, "limitKm": p.limit_km, "added": p.added, "points": [{"name": n, "lat": lat, "lon": lon, **({"key": public[n]} if n in public else {})} for n, lat, lon, _ in p.points]}
                       for p in h.places])


def searches() -> list[dict]:
    """The hunts beside Lena and Tom's (examples/searches/), as the site keeps a hunt: its row, its people, its wishes, which homes its lists show, and what its people said of a home."""
    out = []
    for name in examples.searches():
        h, boxes, ids = examples.hunt(name), examples.search_boxes(name), {n: e.id for n, e in examples.homes().items()}
        out.append({"folder": name, "hunt": {"id": h.id, "name": h.name, "ride_km": h.ride_km, "price_centre": h.price_centre, "price_per_km": h.price_per_km, "places": places_of(h, PUBLIC),
                                             "alert_floor": h.alert_floor, "push_share": boxes["numbers"]["push_share"]},
                    "people": [{"id": m.id, "name": m.name} for m in h.members], "guidance": h.guidance,
                    "search": {"types": boxes["search"]["types"], "postcodes": sorted({e.where["postcode"] for e in examples.homes().values()}), "price_min": None, "price_max": boxes["search"]["price_max"], "bedrooms_min": None},
                    "said": {ids[n]: s for n, s in examples.said(name).items()}})
    return out


def rows() -> dict:
    out: dict = {"properties": [], "listings": [], "events": [], "sun": []}
    homes, h, boxes = examples.homes(), examples.hunt(), examples.filter_boxes()
    # Share corrections across searches without changing the saved comparison.
    out["counted"] = {}
    for home in homes.values():
        state = add(out, home, places.sun(home), LOOKED)
        doc = judge.build_input(state, h).doc
        if doc.get("settled"):
            before = judge.build_input(state, h, plain=True).doc["home"]
            changed = {k: v for k, v in doc["home"].items() if v != before[k]}
            out["counted"][home.id] = {"home": changed, "settled": doc["settled"]}
    towns = [{"name": n, "lat": lat, "lon": lon} for n, lat, lon, _ in h.places[0].points]
    out["hunt"] = {"name": h.name, "stations": json.dumps(towns), "ride_km": h.ride_km, "price_centre": h.price_centre, "places": places_of(h, PUBLIC)}
    out["guidance"] = h.guidance
    # Wider than what they would tick on a property site, so that a list shows the homes a filter drops too. The one that is too far stays out, by their 4 km.
    out["search"] = {"types": ["house", "apartment"], "postcodes": sorted({*boxes["towns"], *(p["postcode"] for p in out["properties"])}),
                     "price_min": None, "price_max": 450_000, "bedrooms_min": None}
    out["photos"] = {ad.url: name for name, home in homes.items() for _, ad in home.ads}
    out["names"] = {home.id: name for name, home in homes.items()}
    return out

