"""The example homes' neighbourhoods, made up (examples/places.toml), in the shape in which the official map services answer.

`answers(home)` is what house/sun asks instead of those services: outlines of the houses and streets round the home, and the heights of the scan,
at the home's pin; and `Town.building` is the address register, which knows that one home. So the program's own sums run on them as on any home, from the
walls to the hours of sun, and ask nothing of anybody."""

from __future__ import annotations

import io
import math
import struct
from array import array
from dataclasses import dataclass

import httpx
from PIL import Image

from bench import examples
from house import registers
from house.sun import maps, sums, views
from house.sun.lambert import grid_turn, to_lambert

LONG = 150.0         # metres that a street and its rows of houses run to each side
ROW = 8.0            # metres wide, a house in a row
OPPOSITE = 10.0      # metres deep, a house in a row


@dataclass
class Block:
    """A building, in metres from the home's front door: `u` along the street to the right as one stands before it, `v` away from its front into the street."""
    id: str
    u0: float
    v0: float
    u1: float
    v1: float
    high: float
    ridge: float = 0.0          # above `high` where its roof slopes to both sides, with its ridge along the street

    def at(self, u: float, v: float) -> float | None:
        if not (self.u0 <= u <= self.u1 and self.v0 <= v <= self.v1):
            return None
        half = (self.v1 - self.v0) / 2
        return self.high + max(0.0, self.ridge - self.high) * (1 - abs(v - self.v0 - half) / half)


def _row(name: str, v0: float, high: float, ridge: float) -> list[Block]:
    n = int(LONG / ROW)
    return [Block(f"{name}{k + n + 1:02d}", k * ROW, v0, (k + 1) * ROW, v0 + OPPOSITE, high, ridge) for k in range(-n, n)]


class Town:
    """The neighbourhood of one home. Called as house/sun/maps.py `fetch`."""

    def __init__(self, home: examples.Example):
        said = examples.places()
        self.place = said[home.name] if "as" not in said[home.name] else {**said[said[home.name]["as"]], **said[home.name]}
        self.x, self.y = to_lambert(home.where["lat"], home.where["lon"])
        p, self.turn = self.place, math.radians(self.place["front"] - grid_turn(home.where["lon"]))
        w, d, left, right = p["wide"], p["deep"], *p["beside"]
        far, wall, ridge = p["behind"]
        self.own = Block("9000001", -w / 2, -d, w / 2, 0, p["high"], p.get("ridge", 0))
        self.blocks = [self.own, *_row("91", p["street"], *p["opposite"]), *_row("92", -d - far - OPPOSITE, wall, ridge)]
        # The row it stands in: next to it what is said, or, where nothing is, a gap of six metres and then a house as those behind.
        for name, sign, high in (("93", -1, left), ("94", 1, right)):
            at = w / 2 + (0 if high else 6)
            for k in range(12):
                a, b = sorted((sign * (at + k * ROW), sign * (at + (k + 1) * ROW)))
                self.blocks.append(Block(f"{name}{k + 1:02d}", a, -min(d, 10), b, 0, high if high and k == 0 else 8.5, 0))
        self.trees, self.street, self.where = p.get("trees", []), home.where["street"], home.where

    def local(self, x: float, y: float) -> tuple[float, float]:
        """Along the street and away from the front, of a point of the map."""
        dx, dy, s, c = x - self.x, y - self.y, math.sin(self.turn), math.cos(self.turn)
        v = dx * s + dy * c - DOOR
        return -(dx * c - dy * s), v

    def on_map(self, u: float, v: float) -> tuple[float, float]:
        s, c, v = math.sin(self.turn), math.cos(self.turn), v + DOOR
        return self.x + v * s - u * c, self.y + v * c + u * s

    def height(self, x: float, y: float) -> float:
        u, v = self.local(x, y)
        for b in self.near(u, v):
            if (h := b.at(u, v)) is not None:
                return GROUND + h
        return GROUND + max((h for tv, tu, r, h in self.trees if math.hypot(u - tu, v - tv) <= r), default=0.0)

    def near(self, u: float, v: float) -> list[Block]:
        return self._cells.get((int(u // 8), int(v // 8)), ()) if hasattr(self, "_cells") else self._sorted(u, v)

    def _sorted(self, u: float, v: float) -> list[Block]:
        self._cells: dict[tuple[int, int], list[Block]] = {}
        for b in self.blocks:
            for i in range(int(b.u0 // 8), int(b.u1 // 8) + 1):
                for j in range(int(b.v0 // 8), int(b.v1 // 8) + 1):
                    self._cells.setdefault((i, j), []).append(b)
        return self.near(u, v)

    def from_the_air(self, west: float, south: float, east: float, north: float, pixels: int) -> bytes:
        """What a photo from above would show, in plain colours: roofs, the street, gardens and trees, with the shade of a roof's far side."""
        im, cell = Image.new("RGB", (pixels // 2, pixels // 2)), 2 * (east - west) / pixels
        dots = im.load()
        for j in range(im.height):
            for i in range(im.width):
                u, v = self.local(west + (i + 0.5) * cell, north - (j + 0.5) * cell)
                roof = next((b for b in self.near(u, v) if b.at(u, v) is not None), None)
                if roof:
                    dots[i, j] = (128, 124, 120) if roof.ridge <= roof.high else (150, 88, 66) if v > (roof.v0 + roof.v1) / 2 else (122, 72, 56)
                elif any(math.hypot(u - tu, v - tv) <= r for tv, tu, r, _ in self.trees):
                    dots[i, j] = (62, 92, 50)
                else:
                    dots[i, j] = (150, 150, 150) if 0.5 < v < self.place["street"] - 0.5 else (112, 138, 88)
        out = io.BytesIO()
        im.resize((pixels, pixels)).save(out, "JPEG", quality=88)
        return out.getvalue()

    def building(self, postcode, street, number, box, near=None) -> registers.Official:
        """Where the home stands. Called as house/registers.py `building`."""
        w = self.where
        if (str(postcode), street, str(number)) != (w["postcode"], w["street"], str(w["number"])):
            return registers.Official(registers.NOT_FOUND)
        return registers.Official(registers.FOUND, f"made-up:{self.own.id}", street, str(number), box, postcode=w["postcode"], lat=w["lat"], lon=w["lon"])

    def _outline(self, name: str, corners) -> dict:
        ring = [self.on_map(u, v) for u, v in corners]
        return {"type": "Feature", "id": f"made-up.{name}", "properties": {}, "geometry": {"type": "Polygon", "coordinates": [[list(p) for p in [*ring, ring[0]]]]}}

    def __call__(self, url: str, params, client=None, timeout: float = 0) -> httpx.Response:
        asks = dict(params)
        if url == maps.HEIGHTS:
            flat = asks["COVERAGEID"] == maps.GROUND
            west, east = (float(n) for n in next(v for k, v in params if k == "SUBSET" and v.startswith("x("))[2:-1].split(","))
            south, north = (float(n) for n in next(v for k, v in params if k == "SUBSET" and v.startswith("y("))[2:-1].split(","))
            n = int(asks["SCALESIZE"].split("(")[1].split(")")[0]) if "SCALESIZE" in asks else round(east - west)
            cell = (east - west) / n
            values = array("f", [GROUND]) * (n * n) if flat else array("f", (self.height(west + (i + 0.5) * cell, north - (j + 0.5) * cell) for j in range(n) for i in range(n)))
            return httpx.Response(200, content=_tiff(values, n))
        if asks.get("REQUEST") == "GetMap":
            return httpx.Response(200, content=self.from_the_air(*(float(n) for n in asks["BBOX"].split(",")), int(asks["WIDTH"])))
        if asks["typeNames"] in {layer for _, layer, _ in views.STREETS.values()}:
            ends = [list(self.on_map(u, self.place["street"] / 2)) for u in (-LONG, LONG)]
            name = dict.fromkeys(("LSTRNM", "RSTRNM", "STRNAMEFRE"), self.street)
            return httpx.Response(200, json={"features": [{"properties": name, "geometry": {"type": "LineString", "coordinates": ends}}]})
        if asks["typeNames"] in {layers[1] for layers in maps.LAYERS.values()}:
            features = [self._outline(b.id, ((b.u0, b.v0), (b.u1, b.v0), (b.u1, b.v1), (b.u0, b.v1))) for b in self.blocks if abs(b.u0) < 80]
        else:
            wide = self.place["street"]
            features = [self._outline("9900001", ((-LONG, 0.5), (LONG, 0.5), (LONG, wide - 0.5), (-LONG, wide - 0.5)))]
        return httpx.Response(200, json={"type": "FeatureCollection", "features": features})


GROUND = 8.0         # metres above the sea, all of it: a flat town
DOOR = 4.0           # metres from the pin, inside the building, to its front


def _tiff(values: array, n: int) -> bytes:
    out = io.BytesIO()
    Image.frombytes("F", (n, n), values.tobytes()).save(out, "TIFF")
    return out.getvalue() if out.getvalue()[:4] == b"II*\x00" else struct.pack("<4s", b"")


def sun(home: examples.Example) -> dict | None:
    """The home's row of the sun as house/sun works it out, in its made-up neighbourhood. None for a home whose ads give no street: no map can be asked."""
    if home.where["street"] is None:
        return None
    town = Town(home)
    live = next(l for i, l in home.ads if i not in home.gone)
    return sums.work_out(town.x, town.y, None, town, flat=home.where["type"] == "apartment", built=live.build_year)


def sides(home: examples.Example, row: dict) -> dict[str, list[int]]:
    """The TRUE side of each room, by the number of the side in the row: for whoever checks an answer."""
    town = Town(home)
    ways = {"front": town.place["front"], "back": (town.place["front"] + 180) % 360}
    near = lambda az: [n for n, s in enumerate(row["sides"]) if abs((s["az"] - az + 180) % 360 - 180) <= 20]  # noqa: E731
    return {room: near(ways[side]) for room, side in town.place["rooms"].items()}
