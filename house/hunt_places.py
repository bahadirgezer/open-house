"""A hunt's places, as the run reads them: up to 8, in their order of importance, each a short name, 1 to 8 locations
and a limit in km or none. The judges read them in the order they were added. site/worker/lib/places.ts is the same rules on the site's side, and tests/fixtures/places.json
holds the two to each other.

Imports nothing of `house`, so house/hunts.py and house/judge.py both import it with no cycle."""

from __future__ import annotations

import math
from dataclasses import dataclass

Point = tuple[str | None, float, float, str | None]   # name, lat, lon, from: "station", "centre" or None (pinned)


@dataclass(frozen=True)
class Place:
    id: str
    name: str
    limit_km: float | None
    added: int
    points: tuple[Point, ...]


# The cities' centres of the site's public list (site/worker/lib/cities.ts PUBLIC), at the same coordinates, by name. Rounded to about 10 m:
# plenty for km in a straight line. Of two centres at exactly the same distance from a home, the judges read the first here.
CENTRES: tuple[Point, ...] = (
    ("Antwerp, Grote Markt", 51.2213, 4.3997, "centre"), ("Bruges, Markt", 51.2085, 3.2247, "centre"),
    ("Brussels, Grand-Place", 50.8467, 4.3524, "centre"), ("Ghent, Korenmarkt", 51.0545, 3.7219, "centre"),
    ("Hasselt, Grote Markt", 50.9295, 5.3376, "centre"), ("Kortrijk, Grote Markt", 50.8279, 3.2649, "centre"),
    ("Leuven, Grote Markt", 50.8789, 4.7010, "centre"), ("Mechelen, Grote Markt", 51.0282, 4.4803, "centre"))

# The two places of a hunt from before places (`from_before`): when places came, a hunt's stations became the one and its cities' centres the
# other, under these ids. A place made since gets eight letters by lot, so no new hunt has them.
STATION_ID, CENTRE_ID = "pl_station", "pl_centre"


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Straight-line (great-circle) distance: each coordinate in radians first, R = 6371.0."""
    (la1, lo1), (la2, lo2) = (tuple(map(math.radians, p)) for p in (a, b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h))


def by_added(places: tuple[Place, ...]) -> tuple[Place, ...]:
    """The places in the order they were added: the order the judges read them in."""
    return tuple(sorted(places, key=lambda p: p.added))


def from_before(places: tuple[Place, ...]) -> bool:
    """Whether the hunt is one from before places, so its judges read the older input, the one their verdicts stand on: exactly the two places
    that were made of it then, the first added all stations, the second centres of the list, each once and at the list's coordinates, in any
    order. Names, limits and the order of importance don't matter (site/worker/lib/places.ts fromBefore, lib/counts.ts)."""
    ordered = by_added(places)
    if [p.id for p in ordered] != [STATION_ID, CENTRE_ID]:
        return False
    first, second = ordered
    if not first.points or not all(p[3] == "station" for p in first.points):
        return False
    got = [(lat, lon) for _, lat, lon, _ in second.points]
    return 0 < len(got) == len(set(got)) and set(got) <= {(lat, lon) for _, lat, lon, _ in CENTRES}


def km_to(place: Place, lat: float, lon: float) -> tuple[float, Point]:
    """A home's km to a place: to the nearest of its locations, and which; of two as near, the first listed."""
    best: tuple[float, Point] = (math.inf, place.points[0])
    for p in place.points:
        d = km((lat, lon), (p[1], p[2]))
        if d < best[0]:
            best = (d, p)
    return best


def past_limit(km: float, limit_km: float | None) -> bool:
    """Whether a home `km` from a place is past its limit: a limit is whole tenths, so a home is past it only from the
    next tenth on (site/worker/lib/places.ts pastLimit)."""
    return limit_km is not None and km > limit_km + 0.05


def outside(p: dict, places: tuple[Place, ...]) -> str | None:
    """The name of the first place, in the order of importance, whose limit the property's own pin is past; None when it
    is past none. A home with no pin of its own is past none (site/worker/inside.ts outside)."""
    lat, lon = p.get("lat"), p.get("lon")
    if lat is None or lon is None:
        return None
    for place in places:
        if place.limit_km is not None and past_limit(km_to(place, lat, lon)[0], place.limit_km):
            return place.name
    return None
