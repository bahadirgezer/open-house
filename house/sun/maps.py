"""What the sun's sums ask of official maps: building outlines, streets, and heights.

- outlines and streets: Flanders' large-scale map (GRB), Brussels' own (UrbIS), in Lambert metres;
- heights: Flanders' laser scan of the winters of 2013 to 2015, which covers Brussels too: the surface, with its roofs
  and trees, and the ground under it.

These are other people's public services: one request at a time, under our own name, with a timeout. The ground
has not answered for hours at a time, so a square is asked for again, and a home whose maps did not all answer
has no hours, only the reason: never a hole read as open sky.
"""

from __future__ import annotations

import math
import re
import struct
import time
from array import array
from dataclasses import dataclass, field
from typing import Callable, NamedTuple

import httpx

from house import registers
from house.fetch import once_more
from house.place import USER_AGENT, NoAnswer, region
from house.sun.lambert import to_lambert, to_wgs

ADDRESS = "https://api.basisregisters.vlaanderen.be/v2/adressen/"
GRB = "https://geo.api.vlaanderen.be/GRB/wfs"
URBIS = "https://geoservices-vector.irisnet.be/geoserver/urbisvector/wfs"
HEIGHTS = "https://geo.api.vlaanderen.be/DHMV/wcs"
SURFACE, GROUND = "DHMVII_DSM_1m", "DHMVII_DTM_1m"
LAYERS = {"be-vl": (GRB, "GRB:GBG", "GRB:WBN"), "be-bru": (URBIS, "urbisvector:Buildings", "urbisvector:StreetSurfaces")}
TIMEOUT = 20               # seconds; a square of heights takes 0.3 to 3
TRIES = 3                  # times a square of heights is asked for, unless nothing came at all: that took its time already
NO_DATA = -100.0           # below this a height is none: the service writes -9999 where the scan has nothing, or leaves the block out
NONE = -9999.0             # as the service writes it
WIDER = 400.0              # metres: where no street is near a home, one is looked for this far before the map is believed

Ring = list                # [(x, y), …] in Lambert metres, not closed


@dataclass
class Outline:
    """One building, or one stretch of street: its outer ring and the holes in it."""
    id: str
    ring: Ring
    holes: list = field(default_factory=list)
    outbuilding: bool = False
    since: int | None = None        # the year its outline was surveyed, where the map says (Flanders)


class TooLong(NoAnswer):
    """Nothing came in the time there is."""


class Gone(NoAnswer):
    """The service answers, and does not have it: HTTP 404 or 410."""


def fetch(url: str, params, client: httpx.Client | None = None, timeout: float = TIMEOUT) -> httpx.Response:
    """One request, as ourselves; NoAnswer with the reason when there is no answer of 200."""
    headers = {"User-Agent": USER_AGENT, "Accept": "*/*"}
    try:
        r = once_more(lambda: (client or httpx).get(url, params=params, headers=headers, timeout=timeout))
    except httpx.TimeoutException:
        raise TooLong(f"no answer in {timeout:g} s, twice") from None
    except httpx.HTTPError as e:
        raise NoAnswer(f"{type(e).__name__}: {e}"[:200]) from None
    if r.status_code in (404, 410):
        raise Gone(f"HTTP {r.status_code}")
    if r.status_code != 200:
        raise NoAnswer(f"HTTP {r.status_code}")
    return r


class Place(NamedTuple):
    """A point in Lambert metres that a home is looked for at. `known`: the register gave it; else it is the ad's pin, and no building is
    taken for the home's by it alone. `also`: a point of the register's for nearly this address: a building both stand in is the home's.
    `unit`: the register says that the point is the building's the address is tied to, and not a parcel's or an entrance's."""
    x: float
    y: float
    known: bool = True
    also: tuple[float, float] | None = None
    unit: bool = False


def point(home: dict, get: Callable = fetch, find: Callable = registers.building) -> Place | None:
    """Where the official register puts the building of a home's address; None when it does not have it. Never the portal's pin by
    itself: one that is 11 m off stands in the building next door."""
    known = str(home.get("address_id") or "")
    if known.startswith("be-vl:") and known[6:].isdigit():
        try:
            at = get(ADDRESS + known[6:], {}).json().get("adresPositie") or {}
            found = re.search(r"<gml:pos>\s*([0-9.]+)\s+([0-9.]+)\s*</gml:pos>", (at.get("geometrie") or {}).get("gml") or "")
        except Gone:                                   # the register took the number back: the street and the house number are asked
            found = None
        except (ValueError, AttributeError):
            raise NoAnswer("an answer that cannot be read") from None
        if found:
            return Place(float(found.group(1)), float(found.group(2)), unit=str(at.get("positieSpecificatie")).lower() == "gebouweenheid")
    pin = (home["lat"], home["lon"]) if home.get("lat") is not None and home.get("lon") is not None else None
    said = find(home.get("postcode"), home.get("street"), home.get("number"), home.get("box"), pin)
    if said.outcome == registers.UNREACHABLE:
        raise NoAnswer("the address register did not answer")
    if said.outcome != registers.FOUND or said.lat is None:
        return None
    here = to_lambert(said.lat, said.lon)
    return Place(*to_lambert(*pin), known=False, also=here) if said.ask_pin else Place(*here)


def _ring(points) -> Ring:
    """A ring as its corners once each: the last, which repeats the first, and any corner on top of the one before are left out."""
    out: Ring = []
    for p in points:
        q = (float(p[0]), float(p[1]))
        if not out or math.dist(out[-1], q) > 0.02:
            out.append(q)
    while len(out) > 1 and math.dist(out[0], out[-1]) <= 0.02:
        out.pop()
    return out


def read_outlines(answer) -> list[Outline]:
    """The polygons of a map's answer. A feature that is no polygon, or has no area, is left out."""
    if not isinstance(answer, dict) or not isinstance(answer.get("features"), list):
        raise NoAnswer("an answer that is no list of outlines")
    out = []
    for f in answer["features"]:
        if not isinstance(f, dict):
            continue
        g, p = f.get("geometry") or {}, f.get("properties") or {}
        polygons = [g.get("coordinates")] if g.get("type") == "Polygon" else g.get("coordinates") if g.get("type") == "MultiPolygon" else []
        for n, rings in enumerate(polygons or []):
            ring = _ring(rings[0]) if rings else []
            if len(ring) >= 3:
                name = str(f.get("id") or "").rpartition(".")[2]
                since = str(p.get("OPNDATUM") or "")[:4]
                out.append(Outline(name + (f"-{n}" if n else ""), ring, [h for h in map(_ring, rings[1:]) if len(h) >= 3],
                                   p.get("LBLTYPE") == "bijgebouw", int(since) if since.isdigit() else None))
    return out


def covers(x: float, y: float) -> bool:
    """Whether these maps have a place at all: it lies in Flanders or in Brussels."""
    return region(*to_wgs(x, y)) in LAYERS


def regions(x: float, y: float, reach: float) -> list[str]:
    """Whose maps cover a square round a point: one region, or both at Brussels' border."""
    found = {region(*to_wgs(x + dx * reach, y + dy * reach)) for dx, dy in ((0, 0), (-1, -1), (1, -1), (1, 1), (-1, 1))}
    return [r for r in ("be-vl", "be-bru") if r in found]


def around(x: float, y: float, reach: float, client: httpx.Client | None = None, get: Callable = fetch) -> tuple[list[Outline], list[Outline]]:
    """The buildings and the streets that touch the square of `reach` metres round a point. An address stands among houses and on a
    street: a map that has none there did not answer, though it says 200."""
    own = region(*to_wgs(x, y))

    def ask(kind: int, far: float) -> list[Outline]:
        out: list[Outline] = []
        for where in regions(x, y, far):
            base, *layers = LAYERS[where]
            r = get(base, {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": layers[kind],
                           "outputFormat": "application/json", "srsName": "EPSG:31370",
                           "bbox": f"{x - far:.1f},{y - far:.1f},{x + far:.1f},{y + far:.1f},EPSG:31370"}, client)
            try:
                found = read_outlines(r.json())
            except (TypeError, IndexError, AttributeError):
                raise NoAnswer("outlines that cannot be read") from None
            except ValueError:
                raise NoAnswer("the answer is not JSON") from None
            if kind == 0 and where == own and not found:
                raise NoAnswer(f"no building within {far:g} m of an address")
            out.extend(found)
        return out

    houses, streets = ask(0, reach), ask(1, reach)
    if not streets and not ask(1, WIDER):              # a farm lies far from its road, but not that far
        raise NoAnswer(f"no street within {WIDER:g} m of an address")
    return houses, streets


class Grid:
    """Heights on a square grid: `n` by `n` cells of `cell` metres, the first at the north-west corner (west, north)."""

    def __init__(self, west: float, north: float, n: int, cell: float, values: array):
        self.west, self.north, self.n, self.cell, self.values = west, north, n, cell, values

    def at(self, x: float, y: float) -> float | None:
        """The height of the cell a point is in; None outside the grid, and where the scan has nothing."""
        i, j = int((x - self.west) // self.cell), int((self.north - y) // self.cell)
        if not (0 <= i < self.n and 0 <= j < self.n):
            return None
        v = self.values[j * self.n + i]
        return v if v > NO_DATA else None

    def smooth(self, x: float, y: float) -> float | None:
        """The height at a point between the four cells round it: for the ground, whose cells are 4 m."""
        a, b = (x - self.west) / self.cell - 0.5, (self.north - y) / self.cell - 0.5
        i, j = min(max(math.floor(a), 0), self.n - 2), min(max(math.floor(b), 0), self.n - 2)
        f, g = min(max(a - i, 0.0), 1.0), min(max(b - j, 0.0), 1.0)
        v = self.values
        k = j * self.n + i
        four = ((v[k], (1 - f) * (1 - g)), (v[k + 1], f * (1 - g)), (v[k + self.n], (1 - f) * g), (v[k + self.n + 1], f * g))
        share = sum(w for h, w in four if h > NO_DATA)
        return sum(h * w for h, w in four if h > NO_DATA) / share if share > 0.2 else None


def read_heights(body: bytes, n: int) -> array:
    """The grid in the service's answer: a letter in parts, whose second part is a TIFF of 32-bit numbers. Read here and not by
    Pillow: where the scan has nothing the service leaves a whole block out (Ostend's seafront), and Pillow then reads the
    picture's own head as metres."""
    start = body.find(b"II*\x00")
    if start < 0:
        raise NoAnswer("an answer without heights")
    try:
        return _cells(body[start:], n)
    except (struct.error, IndexError, KeyError, ValueError):
        raise NoAnswer("heights that cannot be read") from None


def _cells(b: bytes, n: int) -> array:
    """The numbers of a TIFF of `n` by `n` cells, in tiles or strips, uncompressed. A block of no bytes is one without heights."""
    first, = struct.unpack_from("<I", b, 4)
    many, = struct.unpack_from("<H", b, first)
    tags = {}
    for k in range(many):
        at = first + 2 + 12 * k
        tag, kind, count = struct.unpack_from("<HHI", b, at)
        if kind in (3, 4) and count <= 70_000:
            width = 2 if kind == 3 else 4
            tags[tag] = struct.unpack_from(f"<{count}{'H' if kind == 3 else 'I'}", b, at + 8 if width * count <= 4 else struct.unpack_from("<I", b, at + 8)[0])
    if (tags[256][0], tags[257][0]) != (n, n) or tags[258] != (32,) or tags.get(259, (1,)) != (1,) or tags.get(339) != (3,):
        raise NoAnswer(f"heights of another shape: {tags[256][0]} by {tags[257][0]}, {tags[258][0]} bits")
    tiled = 322 in tags
    w, h = (tags[322][0], tags[323][0]) if tiled else (n, min(n, tags.get(278, (n,))[0]))
    if not (0 < w <= 4 * n and 0 < h <= 4 * n):
        raise ValueError("blocks of no size")
    offsets, sizes = (tags[324], tags[325]) if tiled else (tags[273], tags[279])
    across, down = -(-n // w), -(-n // h)
    if min(len(offsets), len(sizes)) < across * down:
        raise ValueError("blocks are missing")
    out = array("f", [NONE]) * (n * n)
    for k in range(across * down):
        x0, y0 = k % across * w, k // across * h
        rows = h if tiled else min(h, n - y0)
        if sizes[k] == 0:
            continue
        if sizes[k] != w * rows * 4 or offsets[k] + sizes[k] > len(b):
            raise ValueError("a block of another size")
        block = array("f", b[offsets[k]:offsets[k] + sizes[k]])
        wide = min(w, n - x0)
        for j in range(min(rows, n - y0)):
            out[(y0 + j) * n + x0:(y0 + j) * n + x0 + wide] = block[j * w:j * w + wide]
    return out if all(map(math.isfinite, out)) else array("f", (v if math.isfinite(v) else NONE for v in out))


def heights(what: str, x: float, y: float, n: int, cell: int, client: httpx.Client | None = None, get: Callable = fetch,
            wait: Callable[[float], None] = time.sleep) -> Grid:
    """A square of `n` by `n` cells of `cell` metres round a point, its edges on whole metres. Asked for up to TRIES times."""
    west, south = round(x) - n * cell // 2, round(y) - n * cell // 2
    params = [("SERVICE", "WCS"), ("VERSION", "2.0.1"), ("REQUEST", "GetCoverage"), ("COVERAGEID", what), ("FORMAT", "image/tiff"),
              ("SUBSET", f"x({west},{west + n * cell})"), ("SUBSET", f"y({south},{south + n * cell})")]
    if cell != 1:
        params.append(("SCALESIZE", f"x({n}),y({n})"))
    for tried in range(1, TRIES + 1):
        try:
            return Grid(west, south + n * cell, n, cell, read_heights(get(HEIGHTS, params, client).content, n))
        except NoAnswer as e:
            if tried == TRIES or isinstance(e, TooLong):
                raise
            wait(tried * 1.5)
    raise AssertionError("unreachable")


@dataclass
class Land:
    """The heights round one home: the surface at 1 m to 128 m away and at 2 m to 256 m, the ground at 4 m."""
    near: Grid
    far: Grid
    ground: Grid

    @classmethod
    def round(cls, x: float, y: float, client: httpx.Client | None = None, get: Callable = fetch, wait: Callable[[float], None] = time.sleep) -> "Land":
        return cls(heights(SURFACE, x, y, 256, 1, client, get, wait), heights(SURFACE, x, y, 256, 2, client, get, wait),
                   heights(GROUND, x, y, 128, 4, client, get, wait))
