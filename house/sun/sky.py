"""How high the sun must stand to reach a side of a building, all round: its skyline.

What shades is, a metre a cell:
- a building, as its outline says, at the height of its roof (the middle of nine cells, so an aerial is not a tower);
- outside the outlines, whatever stands more than 2.2 m above the ground: trees, and what no outline has;
- else the ground itself, so a hill shades and a parked car does not.
A building the scan does not have yet, a newer outline on bare ground, stands as high as the houses round it, and that is said
(`guessed`): never a hole read as open sky.
"""

from __future__ import annotations

import math
from array import array
from bisect import bisect_left
from dataclasses import replace
from operator import mul
from typing import TYPE_CHECKING, Callable, Sequence

from PIL import Image, ImageDraw, ImageFilter

from house.sun.building import Side, Wall, area, away, inside
from house.sun.shapes import NO_DATA, Grid, Outline

if TYPE_CHECKING:
    from house.sun.maps import Land

LOW = 2.2             # metres above the ground: lower than this shades nobody's window
BARE = 0.5            # metres: an outline whose middle stands lower than this is not in the scan yet; a deck stands higher
FLOWN = 2013          # an outline surveyed before the flights and still bare is a cellar's roof or a ramp, not a new house
HOUSE = 2.2           # metres: what stands lower is no house to guess another's height from
USUAL = 8.0           # metres: a house nobody scanned, where no house round it says better
STOREY = 3.0          # metres from floor to floor, where the roof leaves room for it
LOWEST = 2.5          # metres: the least
ROOF = 0.3            # metres of roof over the highest ceiling
SILL = 1.0            # metres above a floor: a window begins, and with it what a neighbour's roof may not reach
PANE = 1.2            # metres: how high a window is at least, and so the wall it is in
EYE = 1.4             # metres above a floor: the middle of a window
SEAT = 1.2            # metres above a terrace or a garden: the head of someone sitting
OUTSIDE = 1.0         # metres in front of the wall the eye stands
TERRACE = 1.5         # metres in front of it one sits on a terrace
THERE = 2.0           # metres of a floor the scan has at a wall where that floor is there
HALF = 4.0            # metres of the home's own wall to either side of whoever sits there, at most
DEEP = 10             # metres of ground behind a house that count as its garden
MOST = 24             # points a garden is looked at from
EVERY = 2.0           # metres of wall between two eyes: at 8 m June was over half an hour off for 13% of sides, at 2 m for 5%
TREES = 7             # steps of azimuth, some 8 minutes each: an hour
OWN = 2.5             # metres in front of the wall where only an outline shades: the rest is its own balconies and gutter
SEES = 82             # degrees either side of straight out: past this the light only grazes the pane
TOP = 15              # the highest floor worked out by itself

FIRST, LAST, STEP = 48, 312, 2      # degrees from true north: the sun over Belgium is never outside these
NEVER = 86                          # the last letter: the sun does not get over it, or the side looks away
LETTERS = "".join(chr(c) for c in range(33, 127) if chr(c) not in "\"&'<>\\`")    # 87, none a page or JSON has to escape


def letter(degrees: float) -> str:
    """A height in the sky as one letter: half degrees to 30, then steps of 1.3 to 62.5, where the sun never comes over."""
    if degrees > 62.5:
        return LETTERS[NEVER]
    return LETTERS[max(0, round(degrees * 2) if degrees <= 30 else 60 + round((degrees - 30) / 1.3))]


def letters(sky: list[float]) -> str:
    """A skyline as the site keeps it: a letter for each angle."""
    return "".join(map(letter, sky))


def height(of: str) -> float:
    n = LETTERS.index(of)
    return 90.0 if n >= NEVER else n / 2 if n <= 60 else 30 + (n - 60) * 1.3


def _whole(grid: Grid) -> Image.Image:
    """A grid as a picture of numbers, its holes filled with the lowest height round them, else the lowest of all."""
    values, n = grid.values, grid.n
    if min(values) <= NO_DATA:
        floor = min((v for v in values if v > NO_DATA), default=0.0)
        values = array("f", (v if v > NO_DATA else floor for v in values))
    return Image.frombytes("F", (n, n), values.tobytes())


def _mask(outlines: list[Outline], grid: Grid) -> bytes:
    """Which cells have their middle in one of the outlines: drawn four times finer, and the middles picked."""
    fine, n = 4, grid.n
    image = Image.new("L", (n * fine, n * fine))
    draw = ImageDraw.Draw(image)
    for o in outlines:
        for ring, ink in [(o.ring, 255)] + [(h, 0) for h in o.holes]:
            draw.polygon([((x - grid.west) / grid.cell * fine - 0.5, (grid.north - y) / grid.cell * fine - 0.5) for x, y in ring], fill=ink)
    return image.resize((n, n), Image.NEAREST).tobytes()


class Relief:
    """The heights round a home as the sun meets them."""

    def __init__(self, land: Land, outlines: list[Outline]):
        near, n = land.near, land.near.n
        self.near, self.far, self.ground = near, land.far, land.ground
        g = land.ground
        side = n * near.cell / g.cell                       # the near square inside the ground's, in its cells
        left, top = (near.west - g.west) / g.cell, (g.north - near.north) / g.cell
        ground = _whole(g).resize((n, n), Image.BILINEAR, box=(left, top, left + side, top + side))
        surface = _whole(near)
        self.bare = array("f")
        self.bare.frombytes(ground.tobytes())
        top_, roof = array("f"), array("f")
        top_.frombytes(surface.tobytes())
        roof.frombytes(surface.filter(ImageFilter.MedianFilter(3)).tobytes())
        self.built = _mask(outlines, near)
        self.shade = array("f", (max(r, b) if m else (t if t - b > LOW else b) for m, r, t, b in zip(self.built, roof, top_, self.bare)))
        self.high = [(o, self.over(o)) for o in outlines if not o.outbuilding and area(o.ring) >= 30]
        self.guessed = self._raise()
        self.plain = array("f", (s if m else b for m, s, b in zip(self.built, self.shade, self.bare)))      # the same without trees
        self.wide = array("f")
        self.wide.frombytes(_whole(land.far).tobytes())

    def _cells(self, o: Outline) -> list[int]:
        """The cells in one outline that the square holds."""
        g = self.near
        xs, ys = [p[0] for p in o.ring], [p[1] for p in o.ring]
        i0, i1 = max(0, int((min(xs) - g.west) // g.cell)), min(g.n - 1, int((max(xs) - g.west) // g.cell))
        j0, j1 = max(0, int((g.north - max(ys)) // g.cell)), min(g.n - 1, int((g.north - min(ys)) // g.cell))
        if i1 < i0 or j1 < j0:
            return []
        w, h = i1 - i0 + 1, j1 - j0 + 1
        small = _mask([o], Grid(g.west + i0 * g.cell, g.north - j0 * g.cell, max(w, h), g.cell, array("f")))
        size = max(w, h)
        return [(j0 + b) * g.n + i0 + a for b in range(h) for a in range(w) if small[b * size + a]]

    def over(self, o: Outline) -> float | None:
        """How high an outline stands over the ground, in the middle of its cells."""
        at = self._cells(o)
        return sorted(self.shade[k] - self.bare[k] for k in at)[len(at) // 2] if at else None

    def _top(self, o: Outline) -> float | None:
        """How high a building's roof is, its aerials and shafts left out."""
        at = sorted(self.shade[k] for k in self._cells(o))
        return at[len(at) * 9 // 10] if at else None

    def floors(self, o: Outline, base: float) -> int:
        """The highest floor under a building's roof, counted from the street's height; 0: the ground floor alone."""
        roof = self._top(o)
        return min(60, max(0, int((roof - base - 1.0) // STOREY))) if roof is not None else 0

    def storey(self, o: Outline, base: float, top: int) -> float:
        """Metres from floor to floor in a building whose highest floor is `top`: all of them fit under its roof. At three metres each the
        highest one was up to two metres too high, and whoever sat outside on it looked over their own roof at the evening sun."""
        roof = self._top(o)
        return STOREY if roof is None else min(STOREY, max(LOWEST, (roof - base - ROOF) / (top + 1)))

    def _usual(self, o: Outline) -> float:
        """How high the buildings round one stand over the ground, by the scan."""
        mx, my = (sum(p[k] for p in o.ring) / len(o.ring) for k in (0, 1))
        round_ = sorted(h for other, h in self.high if other is not o and h is not None and h >= HOUSE and away(mx, my, other) <= 60)
        return round_[len(round_) // 2] if round_ else USUAL

    def _raise(self) -> list[str]:
        """Give the buildings the scan does not have the height of those round them. Their ids."""
        missing = [o for o, h in self.high if h is not None and h < BARE and (o.since is None or o.since >= FLOWN or self._unseen(o))]
        for o in missing:
            usual = self._usual(o)
            for k in self._cells(o):
                self.shade[k] = self.bare[k] + usual
        return [o.id for o in missing]

    def low(self, o: Outline) -> bool:
        """Whether a building's roof is a floor or more under the usual round it."""
        at = sorted(self.shade[k] - self.bare[k] for k in self._cells(o))
        return bool(at) and at[len(at) * 9 // 10] <= self._usual(o) - STOREY

    def guess(self, o: Outline) -> None:
        """What the scan has in an outline stood there before this building: it is taken to be as high as those round it, or as what
        stood there where that was higher."""
        usual = self._usual(o)
        for k in self._cells(o):
            self.shade[k] = self.plain[k] = max(self.shade[k], self.bare[k] + usual)
        self.guessed.append(o.id)

    def _unseen(self, o: Outline) -> bool:
        """Whether the scan has nothing where most of an outline stands: then its height is a guess, whatever its age."""
        at = self._cells(o)
        return sum(self.near.values[k] <= NO_DATA for k in at) * 2 > len(at)

    def ground_at(self, x: float, y: float) -> float:
        g = self.near
        i, j = int((x - g.west) // g.cell), int((g.north - y) // g.cell)
        return self.bare[min(max(j, 0), g.n - 1) * g.n + min(max(i, 0), g.n - 1)]

    def roof(self, o: Outline, x: float, y: float, nx: float, ny: float) -> float:
        """How high a neighbour's roof is against a wall: the higher of what stands one and a half and two and a half metres into it."""
        g = self.near
        at = [(x + nx * d, y + ny * d) for d in (1.5, 2.5)]
        return max(self.shade[min(max(int(g.north - py), 0), g.n - 1) * g.n + min(max(int(px - g.west), 0), g.n - 1)]
                   for px, py in ([p for p in at if inside(*p, o)] or [(x + nx * 0.8, y + ny * 0.8)]))

    def ray(self, x: float, y: float, sin: float, cos: float, clear: float) -> tuple[list[float], list[float], list[float]]:
        """What stands along one line of sight: its heights, the same without the trees, and one over how far each is. Nearer than
        `clear` only an outline counts: the rest is a wall's own balconies and gutter."""
        g, far = self.near, self.far
        middle = g.n * g.cell / 2
        reach = middle - max(abs(x - g.west - middle), abs(y - g.north + middle)) - 1.5
        a, b, n, shade, built = x - g.west, g.north - y, g.n, self.shade, self.built
        steps = STEPS[:bisect_left(STEPS, reach)]
        cells = [int(b - s * cos) * n + int(a + s * sin) for s in steps]
        first = bisect_left(steps, clear)
        own = [k for k in range(first) if built[cells[k]]]
        kept = [cells[k] for k in own] + cells[first:]
        over = [INVERSE[k] for k in own] + INVERSE[first:len(steps)]
        heights, plain = [shade[k] for k in kept], [self.plain[k] for k in kept]
        middle = far.n * far.cell / 2
        out = middle - max(abs(x - far.west - middle), abs(y - far.north + middle)) - 3
        a, b, n, wide, c = (x - far.west) / far.cell, (far.north - y) / far.cell, far.n, self.wide, far.cell
        start = max(steps[-1] if steps else 0.0, 1.0) + c
        beyond = [start + c * k for k in range(int(max(0.0, out - start) / c))]
        further = [wide[int(b - s / c * cos) * n + int(a + s / c * sin)] for s in beyond]
        return heights + further, plain + further, over + [1 / s for s in beyond]


STEPS = [0.7 * k for k in range(1, 87)] + [60.9 + k for k in range(130)]       # metres along a line of sight
INVERSE = [1 / s for s in STEPS]
WAYS = range(FIRST, LAST + 1, STEP)


def look(relief: Relief, x: float, y: float, eyes: list[float], turn: float, wall: tuple[float, float] | None = None, out: float = 0.0,
         sees: float = 180.0, home: tuple[list[float], float, float] | None = None, ways: Sequence[int] = WAYS) -> tuple[list[list[float]], list[list[float]]]:
    """For each eye height over a point, the angle the sun has to top at each true azimuth of `ways`, and the same without the
    trees. `turn`: how far the grid's north stands clockwise of true north. Beside a wall (its way out, and the point `out` metres
    from it) what is not an outline counts from OWN metres on; past `sees` degrees from straight out nothing is seen: 90. `home`: how
    far the home rises over each eye at that wall, and how far it goes to the left and to the right for who looks out, whatever the
    scan has there: where a floor stands back, that is its own terrace."""
    skies, bare = [[] for _ in eyes], [[] for _ in eyes]
    for az in ways:
        way = math.radians(az - turn)
        sin, cos = math.sin(way), math.cos(way)
        straight = 1.0 if wall is None else sin * wall[0] + cos * wall[1]        # 1: straight out of the wall, 0: along it
        if sees < 180 and straight < math.cos(math.radians(sees)):
            for row in (*skies, *bare):
                row.append(90.0)
            continue
        clear = 0.0 if wall is None else ((OWN - out) if straight > 0 else out) / max(abs(straight), 0.05)
        least = [0.0] * len(eyes)
        if home and straight < -0.05:
            rises, left, right = home
            if -left <= (sin * wall[1] - cos * wall[0]) * out / -straight <= right:       # where this way meets the wall
                least = [math.degrees(math.atan(up * -straight / out)) for up in rises]
        heights, plain, over = relief.ray(x, y, sin, cos, clear)
        for rows, them in ((skies, heights), (bare, plain)):
            for row, eye, own in zip(rows, eyes, least):
                row.append(max(own, math.degrees(math.atan(max(map(mul, [h - eye for h in them], over), default=0.0)))))
            if plain == heights:
                break
        else:
            continue
        for row, same in zip(bare, skies):
            row.append(same[-1])
    return skies, bare


LIT = 1 / 3           # a side has sun when at least this much of its length has; a garden, this much of its ground


def _third(seen: list[list[float]], share: list[float]) -> list[float]:
    """The skyline of many points as one: at each azimuth the height at which LIT of them have the sun."""
    need, row = sum(share) * LIT, []
    for angles in zip(*seen):
        lit = 0.0
        for angle, much in sorted(zip(angles, share)):
            lit += much
            if lit >= need - 1e-6:
                break
        row.append(angle)
    return row


def side_skies(relief: Relief, side: Side, floors: int, base: float, turn: float, storey: float = STOREY, home: Outline | None = None,
               top: int | None = None, ways: Sequence[int] = WAYS, kept: Callable = letters, every: float = EVERY) -> tuple[list, list, list]:
    """A side on each floor from the ground up, as letters: the skyline of its windows, the same without the trees, and that of a
    terrace on it. `base` is the height of the street, from which floors are counted, `storey` metres each; no eye is under the ground
    in front of its own wall. A wall is looked at from every `every` metres of it, on the floors where it is free.

    A terrace has the home itself behind it, a floor high. Where the scan has no such floor at that wall, for an extension ends there or
    the house stands back, it hangs on the house itself, whose floors go on over it, up to the highest (`top`, where the building
    `home` has a height). Otherwise the model would let sunlight through the house onto the terrace.

    `ways`: the azimuths looked at. `kept`: what a skyline is kept as, letters or anything else that is made of its angles."""
    spots, windows, bare, terraces = [], [], [], []
    ends = [p for w in side.walls for p in (w.a, w.b)]
    for wall in side.walls:
        for spot in _spots(wall, every):
            (x, y), (ox, oy) = spot.middle, spot.out
            along = [(px - x) * oy - (py - y) * ox for px, py in ends]           # the side's ends, to the right of who looks out
            here = relief.ground_at(x + ox * 2, y + oy * 2)
            stand = [max(base + storey * n, here) for n in range(spot.floor, floors)]
            if not stand:
                continue
            roof = math.inf if home is None or top is None else relief.roof(home, x, y, -ox, -oy)
            rises = [storey * (top - n + 1 if roof < z + THERE else 1) - SEAT for n, z in enumerate(stand, spot.floor)]
            seen, plain = look(relief, x + ox * OUTSIDE, y + oy * OUTSIDE, [z + EYE for z in stand], turn, spot.out, OUTSIDE, SEES, ways=ways)
            outside, _ = look(relief, x + ox * TERRACE, y + oy * TERRACE, [z + SEAT for z in stand], turn, spot.out, TERRACE,
                              home=(rises, min(HALF, -min(along)), min(HALF, max(along))), ways=ways)
            spots.append(spot)
            windows.append(seen), bare.append(plain), terraces.append(outside)
    out: tuple[list, list, list] = ([], [], [])
    for n in range(floors):
        free = [k for k, spot in enumerate(spots) if spot.floor <= n]
        for into, rows in zip(out, (windows, bare, terraces)):
            into.append(kept(_third([rows[k][n - spots[k].floor] for k in free], [spots[k].length for k in free]) if free else [90.0] * len(ways)))
    return out


def garden_sky(relief: Relief, side: Side, outlines: list[Outline], streets: list[Outline], turn: float, ways: Sequence[int] = WAYS,
               kept: Callable = letters):
    """The skyline of the ground before a side, from 2 to 10 metres out and as far as the first building or street: all round, for the
    sun reaches a garden over its own house too. None where there is no such ground. `ways`, `kept`: as `side_skies` takes them."""
    reach = DEEP + 2
    near = [o for o in outlines if any(away(*w.middle, o) < reach + w.length for w in side.walls)]
    roads = [s for s in streets if any(away(*w.middle, s) < reach + w.length for w in side.walls)]
    points = []
    for wall in side.walls:
        for spot in _spots(wall) if wall.floor == 0 else []:
            (x, y), (ox, oy) = spot.middle, spot.out
            for d in range(2, DEEP + 1, 2):
                px, py = x + ox * d, y + oy * d
                if any(inside(px, py, o) for o in near) or any(inside(px, py, s) for s in roads):
                    break
                points.append((px, py))
    if len(points) < 3:
        return None
    points = [points[k * len(points) // MOST] for k in range(MOST)] if len(points) > MOST else points
    return kept(_third([look(relief, x, y, [relief.ground_at(x, y) + SEAT], turn, ways=ways)[0][0] for x, y in points], [1.0] * len(points)))


def _spots(wall: Wall, every: float = EVERY) -> list[Wall]:
    """A wall in pieces of some `every` metres, each looked at from its middle."""
    n = max(1, round(wall.length / every))
    (ax, ay), (bx, by) = wall.a, wall.b
    cut = [(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) for k in range(n + 1)]
    return [replace(wall, a=p, b=q, length=wall.length / n) for p, q in zip(cut, cut[1:])]


# ---------------------------------------------------------------- whether trees matter

MIDDLES = (-21.3, -13.3, -2.8, 9.4, 18.8, 23.3, 21.5, 13.8, 2.2, -9.6, -19.1, -23.3)      # degrees: the sun over the equator, mid-month


def _path(lat: float) -> list[list[float]]:
    """How high the sun stands at each azimuth, month by month."""
    out = []
    for dec in MIDDLES:
        row = []
        for az in WAYS:
            a, b = math.sin(math.radians(lat)), math.cos(math.radians(lat)) * math.cos(math.radians(az))
            sine = math.sin(math.radians(dec)) / math.hypot(a, b)
            row.append(math.degrees(math.asin(sine) - math.atan2(b, a)) if abs(sine) <= 1 else -90.0)
        out.append(row)
    return out


def trees_matter(skies: list[str], bare: list[str], lat: float) -> bool:
    """Whether trees take about an hour of sun a day or more in any month, on any floor."""
    high = {c: height(c) for c in LETTERS}
    return any(sum(high[b] < sun <= high[s] for sun, s, b in zip(month, sky, plain)) >= TREES
               for sky, plain in zip(skies, bare) if sky != plain for month in _path(lat))
