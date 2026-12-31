"""Hours of direct sun a day on each side of a building, by month, from outlines and heights that you give. No map is asked.

    from house.sun.hours import Building, sun_hours

    home = Building("home", [(0, 0), (8, 0), (8, 10), (0, 10)], height=9)          # metres: x to the east, y to the north
    across = Building("across", [(-30, -26), (40, -26), (40, -16), (-30, -16)], height=12)
    for side in sun_hours([home, across], "home", floor=1, latitude=51.05, longitude=3.72):
        print(side.faces, side.window[11], side.window[5])                         # its bearing, December, June

It goes by the program's own rules (house/sun/sky.py): where the eye is, what a window sees, and that a side has sun when a third of it has. The
hours are counted as the site counts them (site/worker/lib/sun-kit.ts `year`, `clear`, `hours`), on three days a month, every ten minutes. Two
things differ. The heights are yours and not a scan's, so the ground is level, every roof is flat, and what you leave out is not there. And
the sky is looked at all round, so that it works anywhere on earth."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Sequence
from zoneinfo import ZoneInfo

from house.sun.building import REACH, SHUT, Heights, Wall, inside, sides, walls
from house.sun.shapes import Outline
from house.sun.sky import EYE, LIT, OUTSIDE, PANE, SEAT, SILL, STOREY, TERRACE, _spots, garden_sky, side_skies

YEAR = 2027                     # as on the site: no leap day
DAYS = (5, 15, 25)              # of each month
MOMENTS = 144                   # of a day: every ten minutes
LOWEST = 0.5                    # degrees: a sun that stands lower gives no hours
WAYS = range(0, 360, 2)         # the bearings a skyline is looked at in
EVERY = 0.5                     # metres of wall between two eyes

Point = tuple[float, float]


@dataclass(frozen=True)
class Building:
    """A building, in metres from any point you like: x to the east, y to the north."""
    name: str
    corners: Sequence[Point]
    height: float                                   # of its roof over the ground
    courtyards: Sequence[Sequence[Point]] = ()      # the corners of each

    @classmethod
    def from_geojson(cls, name: str, feature: dict, *, origin: Point, height: float | None = None) -> Building:
        """One GeoJSON Polygon near a shared (longitude, latitude) origin. Use the same origin for every building.
        Height is in metres above ground, supplied explicitly or in properties.height. No height is guessed."""
        def point(pair) -> Point:
            if not isinstance(pair, (list, tuple)) or len(pair) < 2:
                raise ValueError("expected a longitude and latitude pair")
            lon, lat = pair[:2]
            if any(isinstance(x, bool) or not isinstance(x, (int, float)) for x in (lon, lat)) or not (-180 <= lon <= 180 and -90 <= lat <= 90):
                raise ValueError("expected longitude and latitude in degrees")
            return lon, lat

        x, y = point(origin)
        if not isinstance(feature, dict):
            raise ValueError("expected a GeoJSON Polygon or Feature")
        polygon = feature.get("geometry") if feature.get("type") == "Feature" else feature
        if not isinstance(polygon, dict) or polygon.get("type") != "Polygon":
            raise ValueError("expected one GeoJSON Polygon per building")
        props = feature.get("properties") or {}
        if height is None and isinstance(props, dict):
            height = props.get("height")
        try:
            if isinstance(height, bool):
                raise ValueError
            roof = float(height)
            if not math.isfinite(roof) or roof <= 0:
                raise ValueError
        except (TypeError, ValueError, OverflowError):
            raise ValueError("supply the building height in metres") from None
        rings = polygon.get("coordinates")
        if not isinstance(rings, (list, tuple)) or not rings:
            raise ValueError("the polygon has no exterior ring")

        def ring(points):
            if not isinstance(points, (list, tuple)) or len(points) < 4 or point(points[0]) != point(points[-1]):
                raise ValueError("a GeoJSON ring must close and have three or more corners")
            xy = []
            for pos in points[:-1]:
                lon, lat = point(pos)
                east = math.remainder(lon - x, 360) * 111320 * math.cos(math.radians(y))
                north = (lat - y) * 111200
                if math.hypot(east, north) > 5000 or abs(y) >= 89:
                    raise ValueError("use a shared origin within 5 km, away from the poles, or supply projected metres")
                xy.append((east, north))
            if len(set(xy)) < 3 or not sum(a * d - b * c for (a, b), (c, d) in zip(xy, xy[1:] + xy[:1])):
                raise ValueError("the polygon needs three distinct corners enclosing an area")
            return xy

        return cls(name, ring(rings[0]), roof, [ring(r) for r in rings[1:]])



@dataclass(frozen=True)
class SunnySide:
    """One side of a building on one floor. Its hours are hours a day of direct sun under a clear sky, from January to December. None: something higher
    stands so close before a third of it or more that there is no place to look from, a metre out for a window and a metre and a half for a terrace."""
    faces: int                  # the bearing straight out of it, clockwise from true north: 90 is east, 180 south
    length: float               # metres of it that no neighbour stands against on this floor
    window: list[float] | None      # in the middle of a window
    outside: list[float] | None     # for who sits before it: on a terrace or a balcony, and on the ground floor in the garden
    court: int = 0              # which of the building's courtyards it looks into, from 1 on. 0: none, it is on the outside


class Roofs(Heights):
    """From which floor on a wall sees over a neighbour, by the heights that were given."""

    def __init__(self, high: dict[str, float], top: int, storey: float):
        self.high, self.top, self.storey = high, top, storey

    def over(self, o, x, y, nx, ny):
        first = max(1, math.ceil((self.high[o.id] - SILL) / self.storey - 1e-9))
        return first if first <= self.top else SHUT

    def last(self, x, y, nx, ny):
        return self.top


class Given:
    """What stands round a home as it was given. It takes the place of a scan (sky.py `Relief`): a line of sight meets a wall where that is, and
    not where a cell of the scan begins, however far away."""

    def __init__(self, shapes: list[tuple[Outline, float]]):
        self.shapes = shapes
        self.walls = [(ax, ay, bx - ax, by - ay, height) for o, height in shapes for ring in (o.ring, *o.holes) for (ax, ay), (bx, by) in zip(ring, [*ring[1:], ring[0]])]
        self.blind: set[Point] = set()      # eyes that see nothing (`hides`)

    def hides(self, spot: Wall, out: float, eye: float) -> bool:
        """Whether an eye `out` metres before a piece of wall, `eye` metres high, is in something higher or behind it: across an alley of 90 centimetres
        it would stand in the neighbour's house, and look out over the far end of it."""
        (x, y), (nx, ny) = spot.middle, spot.out
        heights, _, over = self.ray(x, y, nx, ny, 0)
        return (any(height > eye and 1 / (out + 0.01) <= near < 1e6 for height, near in zip(heights, over))         # not the wall itself, at 0 metres
                or any(height > eye and inside(x + nx * out, y + ny * out, o) for o, height in self.shapes))

    def ground_at(self, x: float, y: float) -> float:
        return 0.0

    def ray(self, x: float, y: float, sin: float, cos: float, clear: float) -> tuple[list[float], list[float], list[float]]:
        """The height of each wall that a line of sight crosses, twice, and one over how far away it is."""
        if (x, y) in self.blind:
            return [math.inf], [math.inf], [1.0]
        heights, over = [], []
        for ax, ay, dx, dy, height in self.walls:
            across = sin * dy - cos * dx
            if across and 0 <= ((ax - x) * cos - (ay - y) * sin) / across <= 1:
                far = ((ax - x) * dy - (ay - y) * dx) / across
                if far > 0:
                    heights.append(height)
                    over.append(1 / far)
        return heights, heights, over


def sun_at(moment: datetime, latitude: float, longitude: float) -> tuple[float, float]:
    """Where the sun stands: its bearing, clockwise from true north, and its height, both in degrees. `moment` has to know its clock."""
    def sin(degrees: float) -> float:
        return math.sin(math.radians(degrees))

    def cos(degrees: float) -> float:
        return math.cos(math.radians(degrees))
    if moment.tzinfo is None:
        raise ValueError(f"on which clock is {moment}? Give it a tzinfo")
    utc = moment.astimezone(timezone.utc)
    t = (utc - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)) / timedelta(days=36525)
    L, M, w, e = 280.46646 + 36000.76983 * t, 357.52911 + 35999.05029 * t, 125.04 - 1934.136 * t, 0.016708634
    along = L + sin(M) * (1.914602 - 0.004817 * t) + sin(2 * M) * 0.019993 + sin(3 * M) * 0.000289 - 0.00569 - 0.00478 * sin(w)
    tilt = 23.439291 - 0.013 * t + 0.00256 * cos(w)
    y = math.tan(math.radians(tilt / 2)) ** 2
    ahead = 4 * math.degrees(y * sin(2 * L) - 2 * e * sin(M) + 4 * e * y * sin(M) * cos(2 * L) - 0.5 * y * y * sin(4 * L) - 1.25 * e * e * sin(2 * M))
    over = math.degrees(math.asin(sin(tilt) * sin(along)))              # the equator. `ahead`: minutes that a sundial is before the clock
    hour = (utc.hour * 60 + utc.minute + utc.second / 60 + ahead) / 4 + longitude - 180
    height = sin(latitude) * sin(over) + cos(latitude) * cos(over) * cos(hour)
    east, north = -cos(over) * sin(hour), cos(latitude) * sin(over) - sin(latitude) * cos(over) * cos(hour)
    return math.degrees(math.atan2(east, north)) % 360, math.degrees(math.asin(max(-1.0, min(1.0, height))))


def sun_hours(buildings: Sequence[Building], of: str, floor: int = 0, *, latitude: float, longitude: float,
              between: tuple[float, float] = (0, 24), zone: str | None = None, at: Point | None = None,
              trees: Sequence[tuple[float, float, float, float]] = (), storey: float = STOREY, turn: float = 0.0) -> list[SunnySide]:
    """The sides that the building named `of` has free on a floor, clockwise from the north, with their hours of sun. 0 is the ground floor.

    `between`: count only the sun between two hours of the day, on the clocks of `zone`, such as "Europe/Brussels".
    `at`: where in a long building the home is: then only the walls within some 20 metres of that point count.
    `trees`: (x, y, radius, height) of each. A tree lets nothing through, from the ground to its top, in winter too.
    `storey`: metres from one floor to the next.
    `turn`: the bearing of your y, where that is not true north: 37 if it points 37 degrees to the east of north."""
    high = {b.name: b.height for b in buildings}
    if len(high) < len(buildings):
        raise ValueError("two buildings have the same name")
    if of not in high:
        raise ValueError(f"no building is named {of!r}")
    if few := [b.name for b in buildings if len({tuple(p) for p in b.corners}) < 3]:
        raise ValueError(f"{few[0]!r} has fewer than three corners")
    for b in buildings:
        xs, ys = zip(*b.corners)
        if max(max(xs) - min(xs), max(ys) - min(ys)) < 0.01:
            raise ValueError("building corners must be in metres. Use Building.from_geojson for longitude and latitude")
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise ValueError(f"latitude {latitude} and longitude {longitude} are nowhere on earth")
    if not 0 <= between[0] < between[1] <= 24:
        raise ValueError(f"`between` takes two hours of one day, the earlier one first: not {between}")
    if tuple(between) != (0, 24) and zone is None:
        raise ValueError("`between` needs a `zone`, such as 'Europe/Brussels': on whose clocks?")
    top = math.floor((high[of] - SILL - PANE) / storey + 1e-9)          # the highest floor with room for a window under the roof
    if not 0 <= floor <= top:
        raise ValueError(f"{of!r} has no floor {floor}: at {high[of]:g} metres high, with {storey:g} from floor to floor, "
                         + (f"it has 0 to {top}" if top >= 0 else "it has none"))

    outlines = [Outline(b.name, [tuple(p) for p in b.corners], [[tuple(p) for p in c] for c in b.courtyards]) for b in buildings]
    own = next(o for o in outlines if o.id == of)
    if at and not inside(*at, own):
        raise ValueError(f"{at} is not in {of!r}")
    round_ = Given([(o, high[o.id]) for o in outlines] + [(Outline("", _circle(x, y, radius)), height) for x, y, radius, height in trees])
    sun, out = _year(latitude, longitude, between, zone), []
    for side in sides(walls(own, outlines, [], Roofs(high, top, storey)), *(at or own.ring[0]), REACH if at else math.inf):
        if not side.free(floor):
            continue
        spots = [spot for wall in side.walls if wall.floor <= floor for spot in _spots(wall, EVERY)]
        lost = {before: [s for s in spots if round_.hides(s, before, storey * floor + up)] for before, up in ((OUTSIDE, EYE), (TERRACE, SEAT))}
        round_.blind = {(s.middle[0] + s.out[0] * before, s.middle[1] + s.out[1] * before) for before, its in lost.items() for s in its}
        window, _, outside = (rows[floor] for rows in side_skies(round_, side, floor + 1, 0.0, turn, storey, ways=WAYS, kept=list, every=EVERY))
        round_.blind = set()
        no_window, no_seat = (sum(s.length for s in its) >= LIT * side.free(floor) - 1e-6 for its in lost.values())      # that third alone could decide it
        garden = garden_sky(round_, side, outlines, [], turn, WAYS, list) if floor == 0 else None
        out.append(SunnySide(round(side.az + turn) % 360, round(side.free(floor), 1), None if no_window else _hours(window, sun),
                             None if no_seat and not garden else _hours(garden or outside, sun), side.walls[0].court))
    return sorted(out, key=lambda s: (s.faces, s.court))


def _circle(x: float, y: float, radius: float) -> list[Point]:
    return [(x + radius * math.sin(math.radians(a)), y + radius * math.cos(math.radians(a))) for a in range(0, 360, 30)]


def _year(latitude: float, longitude: float, between: tuple[float, float], zone: str | None) -> list[list[tuple[float, float]]]:
    """Where the sun stands at each moment that counts, by month."""
    clock = ZoneInfo(zone) if zone else timezone(timedelta(hours=longitude / 15))
    times = [timedelta(minutes=10 * k + 5) for k in range(MOMENTS) if between[0] <= (k + 0.5) / 6 < between[1]]
    year = [[sun_at(datetime(YEAR, month, day, tzinfo=clock) + t, latitude, longitude) for day in DAYS for t in times] for month in range(1, 13)]
    return [[(az, height) for az, height in month if height > LOWEST] for month in year]


def _hours(sky: list[float], sun: list[list[tuple[float, float]]]) -> list[float]:
    """Hours a day that the sun stands over a skyline, by month, to a tenth."""
    return [round(sum(height > _at(sky, az) for az, height in month) * 24 / MOMENTS / len(DAYS), 1) for month in sun]


def _at(sky: list[float], az: float) -> float:
    """How high a skyline is at a bearing: between two of its angles on the line from one to the other, and beside the last one the side sees, the nearer one's."""
    k, part = divmod(az / WAYS.step, 1)
    a, b = sky[int(k) % len(sky)], sky[(int(k) + 1) % len(sky)]
    return (a if part < 0.5 else b) if a >= 90 or b >= 90 else a + (b - a) * part
