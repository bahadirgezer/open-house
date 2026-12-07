"""The places fixture both suites read, tests/fixtures/places.json, as the run keeps places: School and Work, two
made-up points in Mechelen, the tests' own hunt's Station and Centre, the lists they make and homes measured to them. site/worker/lib/places-fixture.ts
reads the same file. Built here by hand, not by house/hunts.py from_numbers, so the tests of that reader stand apart from it."""

import json
from pathlib import Path

from house.hunt_places import Place

FIXTURE = json.loads((Path(__file__).resolve().parent / "fixtures" / "places.json").read_text(encoding="utf-8"))

# Each place as contract 2 sends it (kind=hunts numbers.places), by its name in the fixture.
ROW: dict[str, dict] = FIXTURE["places"]


def from_wire(w: dict) -> Place:
    """A place as contract 2 sends it, as the run keeps it: a point is (name, lat, lon, from)."""
    return Place(id=w["id"], name=w["name"], limit_km=None if w["limit_km"] is None else float(w["limit_km"]), added=w["added"],
                 points=tuple((p["name"], float(p["lat"]), float(p["lon"]), p.get("from")) for p in w["points"]))


PLACE: dict[str, Place] = {k: from_wire(w) for k, w in ROW.items()}
SCHOOL, STATION4, WORK, STATION, CENTRE = (PLACE[k] for k in ("SCHOOL", "STATION4", "WORK", "STATION", "CENTRE"))
PAIR = (STATION, CENTRE)   # the tests' own hunt's: Station, then Centre


def places_of(case: dict) -> tuple[Place, ...]:
    """A shape's places, in its order of importance."""
    return tuple(from_wire(w) for w in case["places"])
