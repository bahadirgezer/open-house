"""Writes the two fixtures that this program makes and the site's tests read, from the made-up neighbourhood in tests/neighbourhood.py:

    python -m tests.made            writes both anew, after a deliberate change

- `site/worker/lib/sun-fixture.json`: number 12's row of the sun as house/sun works it out, and where the sun stands by a second opinion;
- `tests/fixtures/place/rows.json`: one row for every state that house/place.py can leave its homes in.

tests/test_made.py holds both files to what this makes. What the numbers of the street should be is worked out by hand in tests/test_sun_sums.py."""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from house import place
from house.sun import sky, sums
from tests.neighbourhood import POINTS, Services, Street, nobody, sun

ROOT = Path(__file__).resolve().parent.parent
SUN, ROWS = ROOT / "site" / "worker" / "lib" / "sun-fixture.json", ROOT / "tests" / "fixtures" / "place" / "rows.json"

# Days of 2027, the clock in Brussels, and where one stands: winter and summer time, the days on which the clocks change, and the corners of the country.
MECHELEN, GHENT, BRUSSELS, BRUGES, EAST = (51.04, 4.47), (51.05, 3.72), (50.84, 4.36), (51.2, 2.6), (50.7, 6.0)
MOMENTS = [(1, 12, MECHELEN), (21, 9.5, MECHELEN), (80, 8, GHENT), (86, 12, MECHELEN), (87, 12, MECHELEN), (120, 18.25, BRUSSELS), (172, 20, MECHELEN), (172, 5.5, MECHELEN),
           (200, 13, BRUGES), (265, 18, MECHELEN), (274, 18, MECHELEN), (303, 12, MECHELEN), (304, 12, MECHELEN), (355, 12.5, MECHELEN), (365, 15.75, EAST)]


def the_sun() -> dict:
    street = Street()
    row = sums.work_out(*street.point, get=street, wait=lambda s: None)      # its version is 1 in the file: the site's tests send newer ones
    stands = []
    for day, clock, (lat, lon) in MOMENTS:
        on = date(2026, 12, 31) + timedelta(day)
        ahead = 2 if date(2027, 3, 28) <= on < date(2027, 10, 31) else 1
        stands.append([day, clock, lat, lon, *(round(v, 4) for v in sun(on.year, on.month, on.day, clock - ahead, lat, lon))])
    return {"sun": stands, "row": {**{k: v for k, v in row.items() if k != "plan"}, "version": 1}, "plan": row["plan"], "letters": sky.LETTERS}


NOTHING = {"type": "FeatureCollection", "features": []}
DRY = {"results": []}


def flood(grade: int) -> dict:
    return {"results": [{"layerId": 0, "attributes": {"gridcode": str(grade)}}]}


def band(low: int | None, high: int | None) -> dict:
    """Brussels' answer for a point: one band, its ends in decibels."""
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": None, "properties": {"db_low": low, "db_high": high}}]}


def small(lat: float, lon: float) -> dict:
    """A plot of 6 by 6 metres, all house, its middle a metre north of the point: it has no garden."""
    ring = [[lon + x * 0.0000427, lat + y * 0.000027] for x, y in ((-1, -0.67), (1, -0.67), (1, 1.33), (-1, 1.33), (-1, -0.67))]
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [[ring]]}, "properties": {"CAPAKEY": "12345A0002/00B000"}}]}


def the_rows() -> dict:
    """One row a state, as `look_up` makes it from what the services say, or do not."""
    def state(name: str, down=(), instead=None, home: dict | None = None, **how) -> dict:
        lat, lon = POINTS[name]
        return {"lat": lat, "lon": lon, **(home or {}), "row": place.look_up(lat, lon, get=Services(down, instead), **how)}

    # The ordinary quiet street: both noise maps answer, and neither has a contour at the front or in the garden.
    quiet = dict.fromkeys(("noise-front", "roads-front", "noise-garden", "roads-garden"), NOTHING)
    # Outside every agglomeration, where the map of the large roads is asked too, on a point with no plot.
    country = {"parcel": NOTHING, "noise-front": NOTHING, "flood-near": DRY}
    wall_to_wall = {"parcel": small(*POINTS["corner"]), "noise-front": Services().answer("house", "noise-garden"), "flood-near": DRY}
    out = {
        "whole": state("house"),
        "quiet_street": state("house", instead=quiet),
        "front_silent": state("house", {"noise-front"}),
        "garden_silent": state("house", {"noise-garden"}),
        "roads_silent": state("corner", {"roads-front"}, country),
        "no_plot": state("house", instead={"parcel": NOTHING}),
        "no_plot_dry_street": state("corner", instead={"parcel": NOTHING, "flood-near": DRY}),
        "cadastre_silent": state("house", {"parcel"}),
        "plot_flood_silent": state("house", {"flood-plot"}),
        "street_flood_silent": state("house", {"flood-near"}),
        "wet_plot_street_silent": state("corner", {"flood-near"}, {"flood-plot": flood(3)}),
        "all_silent": state("house", {"parcel", "noise-front", "flood-near"}),
        "dry": state("corner", instead=wall_to_wall),
        "quiet_garden": state("corner", instead={"noise-garden": NOTHING, "roads-garden": NOTHING, "flood-near": flood(3)}),
        "apartment": state("house", home={"type": "apartment"}, apartment=True),
        "no_number": {"lat": POINTS["house"][0], "lon": POINTS["house"][1], "number": None, "row": place.look_up(*POINTS["house"], get=nobody, numbered=False)},
        "brussels": state("square", instead={"noise-front": band(0, 40)}),
        "brussels_silent": state("square", {"noise-front"}),
        "brussels_no_value": state("avenue", instead={"noise-front": NOTHING}),
        # Assumed, never seen in an answer: how the map would send its top band, which has no upper end.
        "brussels_loudest": state("avenue", instead={"noise-front": band(75, None)}),
        "outside": {"lat": 50.7170, "lon": 4.6080, "row": place.look_up(50.7170, 4.6080, get=nobody)},      # Wavre
    }
    return json.loads(json.dumps(out))


def written() -> dict[Path, str]:
    return {SUN: json.dumps(the_sun(), ensure_ascii=False, separators=(",", ":")) + "\n", ROWS: json.dumps(the_rows(), ensure_ascii=False, indent=1) + "\n"}


if __name__ == "__main__":
    for file, text in written().items():
        file.write_text(text, encoding="utf-8")
        print(file.relative_to(ROOT), len(text))
