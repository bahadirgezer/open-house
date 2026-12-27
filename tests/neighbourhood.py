"""Made-up places for the tests, and the public services that answer about them: no test asks a real one.

- `Services`: the plot, noise and flood maps that house/place.py asks, about two homes in Mechelen and two points in Brussels.
- `town`: a few boxes round (0, 0) with their heights, for house/sun, whose shadows can be worked out by hand; `tiff` and `tiled` write heights as
  the service sends them; `sun` is a second opinion on where the sun stands.
- `Street`: the shared home's own street with its houses, roofs and trees, as the building maps and the scan of heights answer about it.
- `got`, `row` and `ad`: homes and their ads as house/dedupe.py reads them from the site.

A request is told apart by what it asks, not by the code that made it: the point in the parcel filter, the middle of the noise box, the middle of the
flood ring. What was asked is kept in order."""

from __future__ import annotations

import io
import json
import math
import re
import struct
from array import array

import httpx
from PIL import Image

from bench.places import OPPOSITE, Block, Town
from house import place
from house.sun import maps
from house.sun.lambert import grid_turn, to_lambert
from house.sun.maps import Grid, Land, Outline
from tests.homes import WHERE

R = 6378137

# Two homes in Mechelen, the first of them where the shared home stands (tests/homes.py), and two points in Brussels, where only the city's own noise map is asked.
POINTS = {"house": (WHERE["lat"], WHERE["lon"]), "corner": (51.0420, 4.4740), "square": (50.8950, 4.3500), "avenue": (50.8800, 4.4200)}

PARCEL = "https://geo.api.vlaanderen.be/Adpf/wfs"
NOISE = "https://www.mercator.vlaanderen.be/raadpleegdienstenmercatorpubliek/ows"
NOISE_BRUSSELS = "https://ows.environnement.brussels/noise"
FLOOD = "https://inspirepub.waterinfo.be/arcgis/rest/services/watertoets/watertoets_pluviaal/MapServer/identify"


def _plot(lat, lon, wide=6, front=4, back=20) -> dict:
    """The plot round the home as the cadastre sends it, lon before lat: the street is north of the home, the garden south."""
    dlat, dlon = 1 / 111_195, 1 / (111_195 * math.cos(math.radians(lat)))
    ring = [[lon + x * dlon, lat + y * dlat] for x, y in ((-wide / 2, -back), (wide / 2, -back), (wide / 2, front), (-wide / 2, front), (-wide / 2, -back))]
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [[ring]]},
                                                       "properties": {"CAPAKEY": "12345A0001/00A000"}}]}


def _band(**properties) -> dict:
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": None, "properties": properties}]}


def answer(home, what, at) -> dict:
    """What a service says of one home: a plot of 6 by 24 metres; a busy street in front and less noise in the garden; no flood on the plot, and a small
    chance of one in the street. In Brussels the noise map alone."""
    said = {"noise-front": lambda: _band(db_low=50, db_high=55)} if home in ("square", "avenue") else {
        "parcel": lambda: _plot(*at), "noise-front": lambda: _band(category="Lden6569"), "noise-garden": lambda: _band(category="Lden5559"),
        "flood-plot": lambda: {"results": []}, "flood-near": lambda: {"results": [{"layerId": 0, "attributes": {"gridcode": "1"}}]}}
    if what not in said:
        raise AssertionError(f"{home}: {what} was asked, and there is no answer for it")
    return said[what]()


def mercator(lat, lon):
    return math.radians(lon) * R, R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def _metres(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1]) * math.cos(math.radians(50.87))    # Web Mercator stretches by 1/cos


class Services:
    def __init__(self, down=(), instead=None, points=None):
        self.down = set(down)               # what does not answer: "parcel", or ("house", "parcel") for one home
        self.instead = dict(instead or {})  # what, or (home, what) -> the answer to give in place of the one it has; an exception is raised
        self.points = points or POINTS
        self.asked: list = []               # (home, what), in order
        self.requests: list = []            # (url, params, post), in order

    def __call__(self, url, params, post=False):
        self.requests.append((url, params, post))
        home, what = self.read(url, params, post)
        self.asked.append((home, what))
        if what in self.down or (home, what) in self.down:
            raise place.NoAnswer("no answer in 30 s")
        for key in ((home, what), what):
            if key in self.instead:
                if isinstance(self.instead[key], Exception):
                    raise self.instead[key]
                return self.instead[key]
        return self.answer(home, what)

    def answer(self, home, what):
        return answer(home, what, self.points[home])

    def nearest_of(self, url, params, post=False):
        """The home a request is about, without answering it."""
        return self.read(url, params, post)[0]

    def whats(self, home=None):
        return [w for h, w in self.asked if home in (None, h)]

    def read(self, url, params, post):
        if url == PARCEL:
            assert not post
            lat, lon = map(float, re.search(r"<gml:pos>(\S+) (\S+)</gml:pos>", params["FILTER"]).groups())
            return self.nearest(mercator(lat, lon)), "parcel"
        if url in (NOISE, NOISE_BRUSSELS):
            assert not post
            x0, y0, x1, y1 = map(float, params["BBOX"].split(","))
            at = ((x0 + x1) / 2, (y0 + y1) / 2)
            home = self.nearest(at)
            where = "front" if _metres(at, mercator(*self.points[home])) < 0.5 else "garden"
            return home, ("roads-" if params["LAYERS"] == "hh:hh_weg_aan_lden_2021_c" else "noise-") + where
        if url == FLOOD:
            assert post
            ring = json.loads(params["geometry"])["rings"][0]
            xs, ys = sorted({round(p[0], 3) for p in ring}), sorted({round(p[1], 3) for p in ring})
            middle = (sum(p[0] for p in ring[:-1]) / (len(ring) - 1), sum(p[1] for p in ring[:-1]) / (len(ring) - 1))
            home = self.nearest(middle)       # the street is asked about in a square round the home; a plot may be a rectangle too, but beside it
            square = len(ring) == 5 and len(xs) == 2 and len(ys) == 2 and _metres(middle, mercator(*self.points[home])) < 0.5
            return home, "flood-near" if square else "flood-plot"
        raise AssertionError(f"a request to somewhere else: {url}")

    def nearest(self, at):
        home = min(self.points, key=lambda h: _metres(at, mercator(*self.points[h])))
        assert _metres(at, mercator(*self.points[home])) < 150, f"a request about a point that is no home here: {at}"
        return home


def nobody(url, params, post=False):
    raise AssertionError(f"nothing should have been asked, and {url} was")


# ---------------------------------------------------------------- the sun: heights as the service sends them, and a town of boxes

def tiled(values: array, n: int, left_out: tuple = (), size: int = 128) -> bytes:
    """The same as the service writes it: in blocks of 128 cells, those it has nothing for left out (offset 0, no bytes)."""
    many = (n // size) ** 2
    head, blocks, offsets, sizes = 8 + 2 + 12 * 11 + 4 + 8 * many, b"", [], []
    for k in range(many):
        y, x = divmod(k, n // size)
        block = b"" if k in left_out else b"".join(values[(y * size + j) * n + x * size:(y * size + j) * n + (x + 1) * size].tobytes() for j in range(size))
        offsets.append(head + len(blocks) if block else 0)
        sizes.append(len(block))
        blocks += block
    at = head - 8 * many
    tags = [(256, 3, 1, n), (257, 3, 1, n), (258, 3, 1, 32), (259, 3, 1, 1), (262, 3, 1, 1), (277, 3, 1, 1), (322, 3, 1, size), (323, 3, 1, size),
            (324, 4, many, at), (325, 4, many, at + 4 * many), (339, 3, 1, 3)]
    out = struct.pack("<2sHIH", b"II", 42, 8, len(tags)) + b"".join(struct.pack("<HHII", *t) for t in tags) + bytes(4)
    return b"--wcs\r\nContent-Type: image/tiff\r\n\r\n" + out + struct.pack(f"<{2 * many}I", *offsets, *sizes) + blocks + b"\r\n--wcs--"


def tiff(values: array, n: int) -> bytes:
    """What the service sends: a letter in parts with the picture of numbers in the second."""
    out = io.BytesIO()
    Image.frombytes("F", (n, n), values.tobytes()).save(out, "TIFF")
    return b"--wcs\r\nContent-Type: text/xml\r\n\r\n<gmlcov:RectifiedGridCoverage/>\r\n--wcs\r\nContent-Type: image/tiff\r\n\r\n" + out.getvalue() + b"\r\n--wcs--"


def box(name: str, west: float, south: float, east: float, north: float, **more) -> Outline:
    return Outline(name, [(west, south), (east, south), (east, north), (west, north)], **more)


def town(*blocks: tuple[Outline, float], ground=lambda x, y: 0.0, trees=(), hole=None) -> tuple[Land, list[Outline]]:
    """A made-up town round (0, 0): boxes with their heights, trees as (x, y, radius, height), and the heights a scan of it has."""
    def high(x: float, y: float) -> float:
        if hole and hole(x, y):
            return -9999.0
        g = ground(x, y)
        for o, h in blocks:
            (w, s), _, (e, n), _ = o.ring
            if w <= x <= e and s <= y <= n:
                return g + h
        return g + max((h for tx, ty, r, h in trees if math.hypot(x - tx, y - ty) <= r), default=0.0)

    def grid(f, n: int, cell: float) -> Grid:
        half = n * cell / 2
        return Grid(-half, half, n, cell, array("f", (f(-half + (i + 0.5) * cell, half - (j + 0.5) * cell) for j in range(n) for i in range(n))))

    return Land(grid(high, 256, 1), grid(high, 256, 2), grid(ground, 128, 4)), [o for o, _ in blocks]


class Street(Town):
    """Voorbeeldstraat round number 12, made up, as the maps answer about it (bench/places.py Town, which the example homes stand in too).
    `asked` keeps what was asked; `down` names what does not answer, and how often.

    Its front looks 310 degrees, north-west, over the street; a house as high as itself stands against it on one side, so it has three
    sides. In metres from the middle of its front, `v` into the street and `u` to the right of who stands there before it:
    - number 12: 8 wide, 12 deep, 15.5 high; its garden behind it, with two trees of 8 m, 12 m from its back wall;
    - across the street, from 22 m on: a row with flat roofs, 9 high;
    - behind the garden, from 34 m past its back wall on: a row 10 deep, 7 high at the gutter and 11 at the ridge along its middle;
    - to its left, after 7 m: houses of 8 m."""

    NAME, HOME, FRONT = "Voorbeeldstraat", "7000012", 310.0
    DOOR = (WHERE["lat"] + 0.0000123, WHERE["lon"] + 0.0000456)      # where the register has the address, 3 m from the portal's pin
    HIGH, DEEP = 15.5, 12.0
    ACROSS, FACADE = 22.0, 9.0                  # the row across: how far from the front, how high
    BEHIND, GUTTER, RIDGE = 34.0, 7.0, 11.0     # the row behind the garden: how far from the back wall, and its roof
    WIDTHS = (8.0, 7.0, 9.0, 6.5)               # the houses of a row, one after the other
    _grids: dict[tuple, bytes] = {}

    def __init__(self, down: dict[str, int] | None = None):
        self.x, self.y = to_lambert(*self.DOOR)
        self.turn, self.place = math.radians(self.FRONT - grid_turn(WHERE["lon"])), {"street": self.ACROSS}
        self.own = Block(self.HOME, -4, -self.DEEP, 4, 0, self.HIGH)

        def row(name: str, u: float, v: float, high: float, ridge: float = 0.0, way: int = 1, many: int = 40) -> list[Block]:
            """Houses side by side from `u` on, to the right, or to the left with `way` -1."""
            out = []
            for k in range(many):
                on = u + way * self.WIDTHS[k % len(self.WIDTHS)]
                out.append(Block(f"70{name}{k:02d}", min(u, on), v, max(u, on), v + OPPOSITE, high, ridge))
                u = on
            return out
        next_door = Block("7000014", 4, -OPPOSITE, 12, 0, self.HIGH)
        self.blocks = [self.own, next_door, *row("91", -150, self.ACROSS, self.FACADE), *row("92", -147, -self.DEEP - self.BEHIND - OPPOSITE, self.GUTTER, self.RIDGE),
                       *row("93", 12, -OPPOSITE, 8.5, many=18), *row("94", -11, -OPPOSITE, 8.0, way=-1, many=18)]
        self.trees, self.street = [(-self.DEEP - 12, u, 2.0, 8.0) for u in (-2.5, 2.5)], self.NAME
        self.asked: list[str] = []
        self.down = dict(down or {})

    @property
    def point(self) -> tuple[float, float]:
        return self.x, self.y

    def __call__(self, url, params, client=None, timeout=0) -> httpx.Response:
        asks = dict(params)
        heights = url == maps.HEIGHTS
        key = asks["typeNames"] if not heights else "ground-4" if asks["COVERAGEID"] == maps.GROUND else "surface-2" if "SCALESIZE" in asks else "surface-1"
        self.asked.append(key)
        if self.down.get(key, 0) > 0:
            self.down[key] -= 1
            raise place.NoAnswer("HTTP 503")
        if not heights:
            return super().__call__(url, params, client, timeout)
        what = tuple(params.items() if isinstance(params, dict) else params)       # a picture of 65,536 heights: worked out once
        if what not in self._grids:
            self._grids[what] = super().__call__(url, params, client, timeout).content
        return httpx.Response(200, content=self._grids[what])


# ------------------------------------------------------------ the sun, by the American weather service's formulas

def sun(year: int, month: int, day: int, utc_hours: float, lat: float, lon: float) -> tuple[float, float]:
    """(Azimuth clockwise from north, height) in degrees. Checked against a second program to 0.002°."""
    a, m = (14 - month) // 12, 0
    y, m = year + 4800 - a, month + 12 * a - 3
    jd = day + (153 * m + 2) // 5 + 365 * y + y // 4 - y // 100 + y // 400 - 32045 - 0.5 + utc_hours / 24
    t, r = (jd - 2451545) / 36525, math.radians
    l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360
    m_ = 357.52911 + t * (35999.05029 - 0.0001537 * t)
    e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
    c = (math.sin(r(m_)) * (1.914602 - t * (0.004817 + 0.000014 * t)) + math.sin(r(2 * m_)) * (0.019993 - 0.000101 * t)
         + math.sin(r(3 * m_)) * 0.000289)
    lam = l0 + c - 0.00569 - 0.00478 * math.sin(r(125.04 - 1934.136 * t))
    eps = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * math.cos(r(125.04 - 1934.136 * t))
    dec = math.asin(math.sin(r(eps)) * math.sin(r(lam)))
    q = math.tan(r(eps / 2)) ** 2
    eot = 4 * math.degrees(q * math.sin(2 * r(l0)) - 2 * e * math.sin(r(m_)) + 4 * e * q * math.sin(r(m_)) * math.cos(2 * r(l0))
                           - 0.5 * q * q * math.sin(4 * r(l0)) - 1.25 * e * e * math.sin(2 * r(m_)))
    ha = r((utc_hours * 60 + eot + 4 * lon) / 4 - 180)
    la = r(lat)
    alt = math.asin(math.sin(la) * math.sin(dec) + math.cos(la) * math.cos(dec) * math.cos(ha))
    az = math.degrees(math.atan2(math.sin(ha), math.cos(ha) * math.sin(la) - math.tan(dec) * math.cos(la))) + 180
    return az % 360, math.degrees(alt)


# ---------------------------------------------------------------- homes and their ads, as dedupe reads them

def got(homes, ads):
    return {"properties": [dict(dict(merged_into=None, status="for_sale", address_slot=0, first_seen=1), **h) for h in homes],
            "listings": [dict(dict(gone=False, epc_ref=None, lat=None, lon=None, box=None), **l) for l in ads], "actions": [], "candidates": []}


def row(home_id="p_a", street="Voorbeeldstraat", number="22", box="24", key=None, **over):
    return dict(dict(id=home_id, postcode="2800", street=street, number=number, box=box, lat=51.0300, lon=4.4750, address_key=key), **over)


def ad(key="site-a:1", home_id="p_a", street="Voorbeeldstraat", number="22/24", box=None, postcode="2800", **over):
    return dict(dict(key=key, property_id=home_id, postcode=postcode, street=street, number=number, box=box, lat=51.0300, lon=4.4750), **over)
