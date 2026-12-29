"""A home's building and its free sides, from official outlines.

A wall is free from a floor up: from the ground where nothing stands against it, and over a lower neighbour from the first floor
whose windows are above that one's roof. So a flat on the fifth floor has sides that the one on the first does not.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, replace

from house.sun.shapes import Outline, Ring

BIGGEST = 2000.0      # m²: in an outline over this a point does not say where in it the home is
SMALLEST = 20.0       # m²: under this an outline is a shed, or a very small house
TINY = 10.0           # m²: the least a house stands on: there are rows of them of 14 to 19 m² in the old towns
EDGE = 1.0            # metres outside an outline that still count as in it, when no other is as near
WALL = 1.0            # metres: a shorter stretch is a step in the wall, not a wall
SIDE = 2.5            # metres of wall a side has at least
SAME_WAY = 25.0       # degrees between walls of one side
CORNER = 50.0         # and of a short wall beside a longer one: a cut-off corner, a bay
SHORT = 1 / 3         # of the side it is beside: longer than that it is a side of its own
REACH = 20.0          # metres from the point: what lies further along a long block is another home's
WIDTH = 7.0           # metres to either side of a wall's nearest point that count with it, however deep the building is
FAR = 30.0            # metres: the nearest wall of a way that nothing within REACH faces, in a deep building
SHUT = 99             # the first floor that sees over a neighbour, where none does
AT_STREET = 14.0      # metres straight out to a street: over this a side does not stand on it
OUT = 40              # metres a street is looked for, straight out


def in_ring(x: float, y: float, ring: Ring) -> bool:
    hit = False
    ax, ay = ring[-1]
    for bx, by in ring:
        if (by > y) != (ay > y) and x < bx + (y - by) * (ax - bx) / (ay - by):
            hit = not hit
        ax, ay = bx, by
    return hit


def inside(x: float, y: float, o: Outline) -> bool:
    return in_ring(x, y, o.ring) and not any(in_ring(x, y, h) for h in o.holes)


def _twice(ring: Ring) -> float:
    return sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]))


def area(ring: Ring) -> float:
    return abs(_twice(ring)) / 2


def to_line(x: float, y: float, a, b) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    size = dx * dx + dy * dy
    t = 0.0 if size == 0 else min(1.0, max(0.0, ((x - a[0]) * dx + (y - a[1]) * dy) / size))
    return math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)


def away(x: float, y: float, o: Outline) -> float:
    """Metres from a point to an outline; 0 inside it."""
    return 0.0 if inside(x, y, o) else min(to_line(x, y, a, b) for a, b in zip(o.ring, o.ring[1:] + o.ring[:1]))


def turn(a: float, b: float) -> float:
    """Degrees between two directions, 0 to 180."""
    return abs((a - b + 180) % 360 - 180)


def find(x: float, y: float, outlines: list[Outline], wanted: str | None = None, unit: bool = False,
         flat: bool | None = None) -> tuple[Outline | None, str | None]:
    """The building a point is in, or why there is none: `none` (in no outline a home can be in), `two`, `large`. `wanted`: the
    outline a person pointed out, which is taken when the map still has it.

    A point that stands in an outline stands in no other, however near, also where it says too little of that one. A very small one is
    the home's when that is a house (`flat` False). The map may still label a block of flats as an outbuilding
    if it was drawn before the address was assigned. Accept it for a flat when the register ties the address to it
    (`unit`). For a house the register may point to a garage beside it."""

    def his_own(o: Outline) -> bool:
        return unit and area(o.ring) >= SMALLEST if flat else flat is False and not o.outbuilding and area(o.ring) >= TINY

    if wanted is not None:
        his = next((o for o in outlines if o.id == wanted), None)
        if his is not None:
            return (his, None) if area(his.ring) <= BIGGEST else (None, "large")
    houses = {n for n, o in enumerate(outlines) if not o.outbuilding and area(o.ring) >= SMALLEST}
    stands = [n for n, o in enumerate(outlines) if inside(x, y, o)]
    here = [outlines[n] for n in stands if n in houses]
    if stands and not here:
        here = [outlines[n] for n in stands if his_own(outlines[n])]
    elif not stands:
        near = sorted((away(x, y, outlines[n]), n) for n in houses)
        if near and near[0][0] <= EDGE and (len(near) == 1 or near[1][0] > near[0][0] + EDGE):
            here = [outlines[near[0][1]]]
    if len(here) != 1:
        return None, "two" if here else "none"
    return (here[0], None) if area(here[0].ring) <= BIGGEST else (None, "large")


@dataclass
class Wall:
    a: tuple[float, float]
    b: tuple[float, float]
    length: float
    az: float                   # degrees clockwise from the grid's north, straight out
    street: int | None          # metres straight out to a street, up to OUT
    court: int = 0              # which of the building's courtyards it looks into; 0: none, it is on the outside
    floor: int = 0              # the first floor on which it is free

    @property
    def on_street(self) -> bool:
        return self.street is not None and self.street <= AT_STREET

    @property
    def middle(self) -> tuple[float, float]:
        return (self.a[0] + self.b[0]) / 2, (self.a[1] + self.b[1]) / 2

    @property
    def out(self) -> tuple[float, float]:
        return math.sin(math.radians(self.az)), math.cos(math.radians(self.az))


@dataclass
class Side:
    walls: list[Wall]

    @property
    def length(self) -> float:
        return sum(w.length for w in self.walls)

    @property
    def az(self) -> float:
        """The way it faces: its walls' ways, each by its length."""
        e, n = (sum(w.length * f(math.radians(w.az)) for w in self.walls) for f in (math.sin, math.cos))
        return math.degrees(math.atan2(e, n)) % 360

    @property
    def street(self) -> int | None:
        return min((w.street for w in self.walls if w.street is not None), default=None)

    @property
    def on_street(self) -> bool:
        return self.walls[0].on_street

    @property
    def floor(self) -> int:
        """The first floor it is on."""
        return min(w.floor for w in self.walls)

    def free(self, floor: int) -> float:
        """Metres of it that are free on a floor."""
        return sum(w.length for w in self.walls if w.floor <= floor)


class Heights:
    """What walls() has to know of heights, at a point of a wall and its way out. These know none: a neighbour shuts a wall whole."""

    def over(self, o: Outline, x: float, y: float, nx: float, ny: float) -> int:
        """The first floor whose windows are above a neighbour's roof; SHUT: none."""
        return SHUT

    def last(self, x: float, y: float, nx: float, ny: float) -> int:
        """The last floor the home's own wall has there: under the eaves it ends sooner than under the ridge."""
        return SHUT


def _free(a, b, length: float, nx: float, ny: float, beside: list[Outline], heights: Heights) -> list[tuple[float, float, int]]:
    """The stretches of a wall and the floor from which each is free, as (from, to, floor), in metres along it. Looked at every half
    metre, 0.8 m out: a neighbour may stand against a part of a wall that the map draws as one line."""
    n = max(3, round(length * 2))
    first = []
    for k in range(n):
        f = (k + 0.5) / n
        x, y = a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f
        shut = max((heights.over(o, x, y, nx, ny) for o in beside if inside(x + nx * 0.8, y + ny * 0.8, o)), default=0)
        first.append(shut if shut == 0 or shut <= heights.last(x, y, nx, ny) else SHUT)
    first = [sorted(first[k - 1:k + 2])[1] if 0 < k < n - 1 else v for k, v in enumerate(first)]      # half a metre is no step in a roof
    runs: list[list[int]] = []
    for k, v in enumerate(first):
        if runs and runs[-1][2] == v:
            runs[-1][1] = k + 1
        else:
            runs.append([k, k + 1, v])
    # A stretch under WALL is none. One that is free sooner than what is beside it goes with that. A corner of a neighbour in the middle
    # of a wall does not cut it in two, and one at its end takes no more of it than it covers.
    least = WALL * n / length
    while len(runs) > 1:
        k = min(range(len(runs)), key=lambda i: runs[i][1] - runs[i][0])
        if runs[k][1] - runs[k][0] >= least:
            break
        beside_it = [runs[j][2] for j in (k - 1, k + 1) if 0 <= j < len(runs)]
        later = [v for v in beside_it if v >= runs[k][2]]
        if later or len(beside_it) == 2:
            runs[k][2] = min(later) if later else max(beside_it)
            joined: list[list[int]] = []
            for run in runs:
                if joined and joined[-1][2] == run[2]:
                    joined[-1][1] = run[1]
                else:
                    joined.append(run)
            runs = joined
        else:
            del runs[k]
    return [(p * length / n, q * length / n, v) for p, q, v in runs if v < SHUT and q - p >= least]


def walls(home: Outline, others: list[Outline], streets: list[Outline], heights: Heights = Heights()) -> list[Wall]:
    """Its outside walls: the stretches of 1 m or more with no other house against them, or a lower one, those round a courtyard
    among them. A shed against a wall does not shut it: there are floors above a shed."""
    xs, ys = [p[0] for p in home.ring], [p[1] for p in home.ring]

    def near(o: Outline, by: float) -> bool:
        return (min(p[0] for p in o.ring) < max(xs) + by and max(p[0] for p in o.ring) > min(xs) - by
                and min(p[1] for p in o.ring) < max(ys) + by and max(p[1] for p in o.ring) > min(ys) - by)

    houses = [o for o in others if o.id != home.id and not o.outbuilding and near(o, OUT)]
    beside = [o for o in houses if near(o, 1)]
    streets = [s for s in streets if near(s, OUT)]
    out = []
    for court, ring in enumerate([home.ring, *home.holes]):
        right = (_twice(ring) > 0) == (court == 0)      # which hand is outside: a courtyard's outside is its middle
        for a, b in zip(ring, ring[1:] + ring[:1]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dy)
            if length < WALL:
                continue
            nx, ny = (dy / length, -dx / length) if right else (-dy / length, dx / length)
            for p, q, floor in _free(a, b, length, nx, ny, beside, heights):
                one = (a[0] + dx * p / length, a[1] + dy * p / length)
                two = (a[0] + dx * q / length, a[1] + dy * q / length)
                street = None if court else _street((one[0] + two[0]) / 2, (one[1] + two[1]) / 2, nx, ny, houses, streets, floor, heights)
                out.append(Wall(one, two, q - p, math.degrees(math.atan2(nx, ny)) % 360, street, court, floor))
    return out


def _street(x: float, y: float, nx: float, ny: float, houses: list[Outline], streets: list[Outline], floor: int, heights: Heights) -> int | None:
    """Metres straight out to a street, when no house stands before it that this floor does not see over."""
    for d in range(1, OUT + 1):
        px, py = x + nx * d, y + ny * d
        if any(inside(px, py, s) for s in streets):
            return d
        if any(inside(px, py, o) and (floor == 0 or heights.over(o, px, py, nx, ny) > floor) for o in houses):
            return None
    return None


def _near(w: Wall, x: float, y: float, reach: float = REACH) -> Wall | None:
    """The part of a wall within `reach` of the home's own point; of one that is reached at all, WIDTH to either side at least."""
    ux, uy = (w.b[0] - w.a[0]) / w.length, (w.b[1] - w.a[1]) / w.length
    along = (x - w.a[0]) * ux + (y - w.a[1]) * uy
    off = reach ** 2 - (x - w.a[0] - along * ux) ** 2 - (y - w.a[1] - along * uy) ** 2
    if off <= 0:
        return None
    # The nearest point of the wall itself: past its end, the end, and that has to be reached.
    nearest = min(max(along, 0.0), w.length)
    if abs(nearest - along) > math.sqrt(off):
        return None
    p = max(0.0, min(along - math.sqrt(off), nearest - WIDTH))
    q = min(w.length, max(along + math.sqrt(off), nearest + WIDTH))
    return replace(w, a=(w.a[0] + ux * p, w.a[1] + uy * p), b=(w.a[0] + ux * q, w.a[1] + uy * q), length=q - p) if q - p >= WALL else None


def _around(found: list[Wall], x: float, y: float, reach: float = REACH) -> list[Wall]:
    """The walls near the home's own point, and of each way that none of them faces the nearest: a deep building's back is its too."""
    near = [w for w in (_near(w, x, y, reach) for w in found) if w is not None]
    if not near:
        return found
    for w in sorted((w for w in found if not w.court), key=lambda w: to_line(x, y, w.a, w.b)):
        far = to_line(x, y, w.a, w.b)
        if far > FAR:
            break
        if all(turn(w.az, q.az) > CORNER for q in near if not q.court):
            near += [p for p in (_near(q, x, y, far + 5) for q in found if not q.court and turn(q.az, w.az) <= SAME_WAY) if p is not None]
    return near


def sides(found: list[Wall], x: float, y: float, reach: float = REACH) -> list[Side]:
    """Its sides, clockwise from the north: free walls that face one way, those on the street apart from those that are not, each
    courtyard's by themselves, and of a long block only what is near the home's own point, within `reach`. A side has SIDE metres of
    wall on the first floor it is on, and no wall of it is free before that."""
    made: list[Side] = []
    for w in sorted(_around(found, x, y, reach), key=lambda w: -w.length):
        fits = [s for s in made if s.on_street == w.on_street and s.walls[0].court == w.court
                and turn(s.az, w.az) <= (CORNER if w.length < SHORT * s.length else SAME_WAY)]
        if fits:
            min(fits, key=lambda s: turn(s.az, w.az)).walls.append(w)
        else:
            made.append(Side([w]))
    out = []
    for s in made:
        first = next((f for f in sorted({w.floor for w in s.walls}) if s.free(f) >= SIDE), None)
        if first is not None:
            out.append(Side([replace(w, floor=max(w.floor, first)) for w in s.walls]))
    return sorted(out, key=lambda s: s.az)
