"""One home's sun as a row for the site: its building, its sides and their skylines."""

from __future__ import annotations

import math
import time
from dataclasses import replace
from typing import Callable

import httpx

from house.place import NoAnswer
from house.sun import maps
from house.sun.building import EDGE, SHUT, Heights, Side, away, find, inside, sides, turn, walls
from house.sun.lambert import grid_turn, to_wgs
from house.sun.maps import Land, Outline, Ring
from house.sun.sky import FLOWN, LETTERS, NEVER, PANE, SILL, STOREY, TOP, Relief, garden_sky, side_skies, trees_matter

VERSION = 3            # of these sums: a change that moves an hour gets the next number, and the run works every home out again
#                        2: floors fit under the building's own roof, and the home stands behind its terrace
ROUND = 130.0          # metres of outlines asked for: the square whose heights are a metre a cell
DRAWN = 50.0           # metres round the point that Rooms and sides draws, at least: on a wide screen a small building does not fill it
DRAWN_MOST = 100.0
ASKED = 4              # houses drawn whole where nobody knows which one it is
NEAR = 60.0            # metres: a building this near whose height is a guess is said on the page


def clip(ring: Ring, x0: float, y0: float, x1: float, y1: float) -> Ring:
    """The part of a ring in a rectangle."""
    for axis, limit, sign in ((0, x0, 1), (0, x1, -1), (1, y0, 1), (1, y1, -1)):
        out: Ring = []
        for p, q in zip(ring, ring[1:] + ring[:1]):
            a, b = (p[axis] - limit) * sign, (q[axis] - limit) * sign
            if a >= 0:
                out.append(p)
            if (a >= 0) != (b >= 0):
                t = a / (a - b)
                out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
        ring = out
        if len(ring) < 3:
            return []
    return ring


def _flat(ring: Ring, x: float, y: float) -> list[int]:
    """A ring as whole decimetres from the point, x then y, without the corners that lie on the line between their neighbours: those still
    there, since a corner the register gives as two points close together is one of them, and not none."""
    kept, k = list(ring), 0
    while k < len(kept) and len(kept) > 3:
        a, p, b = kept[k - 1], kept[k], kept[(k + 1) % len(kept)]
        base = math.dist(a, b)
        off = abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / base if base > 0.05 else 1.0
        if off > 0.08:
            k += 1
        else:
            del kept[k]
    return [round(v * 10) for p in kept for v in (p[0] - x, p[1] - y)]


def plan(x: float, y: float, home: Outline | None, outlines: list[Outline], streets: list[Outline]) -> dict:
    """What Rooms and sides draws: the building, the houses and streets round it, in decimetres from the home's point, north up.
    Houses carry their id, so a person can say which one it is."""
    reach = DRAWN
    if home is not None:
        reach = max(reach, max(max(abs(px - x), abs(py - y)) for px, py in home.ring) + 12)
    else:                      # a person will be asked which one it is: the houses nearest to the point are drawn whole
        nearest = sorted((o for o in outlines if not o.outbuilding), key=lambda o: away(x, y, o))[:ASKED]
        reach = max([reach] + [max(abs(px - x), abs(py - y)) + 3 for o in nearest for px, py in o.ring])
    reach = min(reach, DRAWN_MOST)
    box = (x - reach, y - reach, x + reach, y + reach)
    out: dict = {"reach": round(reach * 10), "houses": [], "streets": []}
    if home is not None:
        out["home"] = [_flat(home.ring, x, y)] + [_flat(h, x, y) for h in home.holes]
    for o in outlines:
        ring = clip(o.ring, *box) if home is None or o.id != home.id else []
        if len(ring) >= 3:
            out["houses"].append([o.id if not o.outbuilding else "", _flat(ring, x, y)])
    for s in streets:
        ring = clip(s.ring, *box)
        if len(ring) >= 3:
            out["streets"].append([_flat(ring, x, y)] + [h for h in (_flat(c, x, y) for c in (clip(h, *box) for h in s.holes) if len(c) >= 3)])
    return out


def back(found: list[Side]) -> int | None:
    """Which side is the back, where a house has its garden: the longest one on the ground, off the street, that looks away from it."""
    front = max((s for s in found if s.on_street), key=lambda s: s.length / (3 + s.street), default=None)
    if front is None:
        return None
    behind = [n for n, s in enumerate(found) if s.floor == 0 and not s.on_street and not s.walls[0].court and turn(s.az, front.az) >= 110]
    return max(behind, key=lambda n: found[n].free(0), default=None)


def _centre(o: Outline) -> tuple[float, float]:
    """The middle of a building by its weight, or a corner of it where that is outside."""
    twice = [ax * by - bx * ay for (ax, ay), (bx, by) in zip(o.ring, o.ring[1:] + o.ring[:1])]
    whole = sum(twice)
    x, y = (sum((a[k] + b[k]) * t for a, b, t in zip(o.ring, o.ring[1:] + o.ring[:1], twice)) / (3 * whole) for k in (0, 1))
    return (x, y) if inside(x, y, o) else o.ring[0]


class Scanned(Heights):
    """The heights of the scan, in floors of `storey` metres: `base` is the street's, `most` the building's highest floor."""

    def __init__(self, relief: Relief, home: Outline, base: float, most: int, storey: float = STOREY):
        self.relief, self.home, self.base, self.most, self.storey = relief, home, base, most, storey

    def over(self, o, x, y, nx, ny):
        first = max(1, math.ceil((self.relief.roof(o, x, y, nx, ny) - self.base - SILL) / self.storey))
        return first if first <= self.most else SHUT

    def last(self, x, y, nx, ny):
        if self.home.id in self.relief.guessed:
            return self.most
        return int((self.relief.roof(self.home, x, y, -nx, -ny) - self.base - SILL - PANE) // self.storey)


def _trimmed(skies: list[str]) -> dict:
    """Skylines by floor without the letters before and after them that all say "never": where they start, and the rest. Empty on a
    floor where there is none."""
    never = LETTERS[NEVER]
    first = min(len(s) - len(s.lstrip(never)) for s in skies)
    return {"first": first, "sky": [s[first:].rstrip(never) for s in skies]}


def work_out(x: float, y: float, client: httpx.Client | None = None, get: Callable = maps.fetch, wanted: str | None = None,
             known: bool = True, wait: Callable[[float], None] = time.sleep, also: tuple[float, float] | None = None,
             unit: bool = False, flat: bool | None = None, built: int | None = None) -> dict:
    """Everything the maps say of the home at a point: `why` when they cannot say which building it is, else `sides` with their
    skylines. `wanted`: the building a person pointed out. `known`: whether the register gave the point; where it did not, the
    portal's pin is where the drawing goes, and no building is taken for the home's, but one in which `also` stands too: the register's
    point for nearly this address (maps.Place). `unit`, `flat`: as `find` takes them. `built`: the year its ads give. Raises NoAnswer
    when a map did not answer: half an answer is none."""
    outlines, streets = maps.around(x, y, ROUND, client, get)
    home, why = find(x, y, outlines, wanted, unit, flat) if known or wanted or also else (None, "address")
    if home is not None and home.id != wanted and also and away(*also, home) > EDGE:
        home = None
    if home is None and not known:
        why = "address"
    if home is not None and home.id == wanted and away(x, y, home) > EDGE:
        x, y = _centre(home)
    lat, lon = to_wgs(x, y)
    row = {"version": VERSION, "x": round(x, 2), "y": round(y, 2), "lat": round(lat, 7), "lon": round(lon, 7), "why": why,
           "building": home.id if home else None, "plan": plan(x, y, home, outlines, streets), "sides": [], "top": None, "back": None, "guessed": 0}
    if home is None:
        return row
    if home.outbuilding:          # a home stands in it, so the map is wrong: a height the scan does not have is guessed as of any building
        named, home = home, replace(home, outbuilding=False)
        outlines = [home if o is named else o for o in outlines]
    land = Land.round(x, y, client, get, wait)
    if land.ground.smooth(x, y) is None or land.near.at(x, y) is None:
        raise NoAnswer("nothing where this home stands")
    relief = Relief(land, outlines)
    front = next((s for s in sides(walls(home, outlines, streets), x, y) if s.on_street), None)
    if front is not None:                       # floors are counted from the street
        wall = max(front.walls, key=lambda w: w.length)
        base = relief.ground_at(wall.middle[0] + wall.out[0] * 2, wall.middle[1] + wall.out[1] * 2)
    else:
        base = relief.ground_at(x, y)
    top = None if home.id in relief.guessed else relief.floors(home, base)
    newer = built is not None and built >= FLOWN and (home.since is None or home.since >= FLOWN)      # one drawn before the flights was only done up
    if flat and top == 0 and not newer and home.id != wanted:       # no flat is in a building of one floor: the garage between two towers
        return {**row, "why": "none", "building": None, "plan": plan(x, y, None, outlines, streets)}
    if flat and top == 0 or newer and relief.low(home):         # the scan has what stood there before
        relief.guess(home)
        top = None
    most, storey = (TOP, STOREY) if top is None else (top, relief.storey(home, base, top))
    if (high := round(storey * 100)) < STOREY * 100:
        row["plan"]["storey"] = high                            # centimetres: the map draws the home's own floor by it

    found = sides(walls(home, outlines, streets, Scanned(relief, home, base, most, storey)), x, y)
    if not found:
        return {**row, "why": "shut"}
    # A side that a tall neighbour leaves free only higher up is worked out from there on; the site takes thirty floors at most.
    aside, floors = grid_turn(lon), min(most, max(TOP, *(w.floor for s in found for w in s.walls)), 29) + 1
    row["top"], row["back"] = top, back(found)
    row["guessed"] = sum(o.id in relief.guessed and away(x, y, o) <= NEAR for o in outlines)
    for s in found:
        windows, bare, outside = side_skies(relief, s, floors, base, aside, storey, home, top)
        ground = garden_sky(relief, s, outlines, streets, aside)
        one = {"az": round((s.az + aside) % 360) % 360, "length": round(s.length * 10), "street": s.street, "court": s.walls[0].court,
               "walls": [[round(v * 10) for v in (w.a[0] - x, w.a[1] - y, w.b[0] - x, w.b[1] - y)] + [w.floor] for w in s.walls],
               **_trimmed(windows), "air": _trimmed([ground or outside[0], *outside[1:]])}
        if trees_matter(windows, bare, lat):
            one["bare"] = _trimmed(bare)
        row["sides"].append(one)
    return row
