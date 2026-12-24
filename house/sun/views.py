"""What is seen from each side of a home's building, drawn and said from the maps: so that a view in an ad's photo can be matched to a side.

The eye stands before the middle of a side's best wall, at the home's floor, and looks out 75 degrees to either side. The heights are walked
outwards from there: a metre a cell to 128 m, then coarser, to 2 km. Ground and roofs carry the colours of the photo from the air, walls are
drawn as walls with a line and windows every three metres, trees can be seen through, and the home's own building is orange. It is a drawing of
where things stand and how high, not of how they look.
"""

from __future__ import annotations

import math
import unicodedata
from dataclasses import dataclass, field

from PIL import Image, ImageDraw, ImageFont, ImageOps

from house.place import NoAnswer
from house.sun.building import AT_STREET, find, sides, walls
from house.sun.lambert import grid_turn
from house.sun.maps import GRB, SURFACE, URBIS, Grid, Land, around, heights, regions
from house.sun.sky import LOW, STOREY, Relief, _mask

ROUND = 130.0                 # metres round the home whose outlines and streets are asked for
FAR_CELL, FAR_N = 16, 256     # the land beyond the scan's square: 2 km each way
WIDE, TALL, SCALE = 150, 76, 6    # degrees across, degrees from the top of a view to its foot, pixels a degree
EYE = 1.6                     # metres above the floor
SPARSE = 0.11                 # how much of the light a metre of tree keeps back: a crown six metres deep hides half
STREETS = {"be-vl": (GRB, "GRB:Wegsegment", ("LSTRNM", "RSTRNM")), "be-bru": (URBIS, "urbisvector:StreetAxes", ("STRNAMEFRE", "STRNAMEDUT"))}
STEPS = [0.5 * k for k in range(1, 60)] + [30 + 0.7 * k for k in range(140)] + [128 + 2 * k for k in range(60)] + [250 + 8 * k for k in range(215)]
SKY, WALL, OWN, HAZE = (207, 227, 242), (214, 200, 182), (240, 176, 92), (200, 214, 226)


def named(x: float, y: float, reach: float, get) -> list[tuple[str, list]]:
    """The streets' middle lines round a point, each with its name, in both languages where it has two."""
    out = []
    for where in regions(x, y, reach):
        base, layer, fields = STREETS[where]
        r = get(base, {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": layer, "outputFormat": "application/json",
                       "srsName": "EPSG:31370", "bbox": f"{x - reach:.1f},{y - reach:.1f},{x + reach:.1f},{y + reach:.1f},EPSG:31370"})
        try:
            features = r.json()["features"]
        except (ValueError, KeyError, TypeError):
            raise NoAnswer("streets that cannot be read") from None
        for f in features:
            said = list(dict.fromkeys(str((f.get("properties") or {}).get(k) or "").strip() for k in fields))
            name = " / ".join(s for s in said if s and s.lower() != "nvt")
            g = f.get("geometry") or {}
            for line in [g.get("coordinates")] if g.get("type") == "LineString" else g.get("coordinates") or [] if g.get("type") == "MultiLineString" else []:
                if name and line and len(line) > 1:
                    out.append((name, [(float(p[0]), float(p[1])) for p in line]))
    return out


def bare(text: str) -> str:
    """Words without their accents: the font that comes with Pillow has none."""
    return "".join(c for c in unicodedata.normalize("NFKD", text) if ord(c) < 128)


def _off(px: float, py: float, a: tuple, b: tuple) -> float:
    vx, vy = b[0] - a[0], b[1] - a[1]
    t = max(0.0, min(1.0, ((px - a[0]) * vx + (py - a[1]) * vy) / ((vx * vx + vy * vy) or 1)))
    return math.hypot(px - a[0] - t * vx, py - a[1] - t * vy)


def street_at(lines: list, x: float, y: float, within: float = 25.0) -> str | None:
    """The name of the street whose middle line is nearest to a point."""
    best = min(((_off(x, y, a, b), name) for name, line in lines for a, b in zip(line, line[1:])), default=(1e9, ""))
    return best[1] if best[0] <= within else None


@dataclass
class Seen:
    """What one side looks on: for each column its angle from straight out and the first house there (metres off, metres high over its ground,
    degrees over the eye), the trees before it, and the streets."""
    letter: str
    floor: int
    street: str | None
    columns: list = field(default_factory=list)


class Scene:
    """Everything round one home that the views need. `row`: the home's sun as house/sun/sums.py made it; `land` and `country`: the heights near by
    and to 2 km; `lines`: the streets by name; `aerial`: photos from the air round the home, [(metres to each edge, picture)], the nearest first."""

    def __init__(self, row: dict, land: Land, outlines: list, streets: list, country: Grid | None = None, lines=(), aerial=()):
        x, y = row["x"], row["y"]
        self.x, self.y, self.row, self.near, self.country, self.lines = x, y, row, land, country, list(lines)
        home = next((o for o in outlines if o.id == row["building"]), None) or find(x, y, outlines, row["building"])[0]
        self.relief = Relief(land, outlines)
        self.own, self.road = _mask([home], land.near), _mask(streets, land.near)
        self.photos = [(half, photo.width / (2 * half), photo.load(), photo.width) for half, photo in aerial]
        front = next((s for s in sides(walls(home, outlines, streets), x, y) if s.on_street), None)
        if front is not None:
            w = max(front.walls, key=lambda w: w.length)
            self.base = self.relief.ground_at(w.middle[0] + w.out[0] * 2, w.middle[1] + w.out[1] * 2)
        else:
            self.base = self.relief.ground_at(x, y)

    @classmethod
    def read(cls, row: dict, get, aerial=()) -> Scene:
        """The same, asked of the maps' services. `get` as in house/sun/maps.py; NoAnswer when one of them does not answer."""
        x, y = row["x"], row["y"]
        outlines, streets = around(x, y, ROUND, None, get)
        return cls(row, Land.round(x, y, None, get), outlines, streets, heights(SURFACE, x, y, FAR_N, FAR_CELL, None, get), named(x, y, ROUND, get), aerial)

    def colour(self, x: float, y: float) -> tuple[int, int, int]:
        dx, dy = x - self.x, y - self.y
        for half, k, pixels, n in self.photos:
            if abs(dx) < half - 0.6 and abs(dy) < half - 0.6:
                return pixels[int((dx + half) * k), int((half - dy) * k)]
        return 150, 160, 150

    def stand(self, side: dict) -> tuple[float, float, float, float]:
        """Where the eye stands for a side, and the way it looks: before the middle of its wall that has the most room in front, among those at least
        half as long as its longest."""
        best, longest = None, max(math.hypot(w[2] - w[0], w[3] - w[1]) for w in side["walls"])
        for ax, ay, bx, by, _ in side["walls"]:
            n = math.hypot(bx - ax, by - ay) or 1.0
            if n < longest / 2:
                continue
            ox, oy = (by - ay) / n, -(bx - ax) / n
            if ox * math.sin(math.radians(side["az"])) + oy * math.cos(math.radians(side["az"])) < 0:
                ox, oy = -ox, -oy
            ex, ey = self.x + (ax + bx) / 20 + ox * 1.2, self.y + (ay + by) / 20 + oy * 1.2
            g, own = self.near.near, self.own
            room = 0
            for turn in (-50, -25, 0, 25, 50):
                a = math.atan2(ox, oy) + math.radians(turn)
                for d in range(1, 40):
                    i, j = int(ex + math.sin(a) * d - g.west), int(g.north - ey - math.cos(a) * d)
                    if 0 <= i < g.n and 0 <= j < g.n and own[j * g.n + i]:
                        break
                    room += 1
            if best is None or (room, n) > best[0]:
                best = (room, n), (ex, ey, ox, oy)
        return best[1]


def view(sc: Scene, side: dict, letter: str, floor: int) -> tuple[Image.Image, Seen]:
    """One side's view at one floor, and what stands where in it."""
    rel, near = sc.relief, sc.near.near
    ex, ey, ox, oy = sc.stand(side)
    eye = max(sc.base + STOREY * floor, rel.ground_at(ex + ox, ey + oy)) + EYE
    up = 40 if floor <= 1 else 32 if floor <= 5 else 22
    down = TALL - up
    W, H = WIDE * SCALE, TALL * SCALE
    im = Image.new("RGB", (W, H), SKY)
    px = im.load()
    straight = math.degrees(math.atan2(ox, oy))
    n, west, north = near.n, near.west, near.north
    shade, soil, built, own, road = rel.shade, rel.bare, rel.built, sc.own, sc.road
    far, country = sc.near.far, sc.country
    wide, fw, fn, fc, fN = rel.wide, far.west, far.north, far.cell, far.n
    cv, cw, cn, cc, cN = (country.values, country.west, country.north, country.cell, country.n) if country else ([], 0, 0, 1, 0)
    ahead = street_at(sc.lines, ex + ox * (side["street"] + 3), ey + oy * (side["street"] + 3)) if side["street"] is not None and side["street"] <= AT_STREET else None
    seen = Seen(letter, floor, ahead)
    names: dict[str, list] = {}
    for c in range(0, W, 2):
        off = -WIDE / 2 + (c + 1) / SCALE
        a = math.radians(straight + off)
        sin, cos = math.sin(a), math.cos(a)
        top, last = -90.0, eye - EYE
        first = None                    # the first house or wing that stands in this column
        depth = [1e9] * H
        crowns: list[list] = []         # trees: [near, far, foot, top] with their colour
        tallest = -90.0
        for d in STEPS:
            X, Y = ex + sin * d, ey + cos * d
            i, j = int(X - west), int(north - Y)
            inside_, tree = 0 <= i < n and 0 <= j < n, 0.0
            if inside_ and d < 128:
                q = j * n + i
                ground, b, o = soil[q], built[q], own[q]
                h = shade[q] if b or o else ground
                if not b and not o and d >= 2.5 and shade[q] - ground > LOW:
                    tree = shade[q]
                r = road[q]
            else:
                b = o = r = 0
                ground = None
                i, j = int((X - fw) / fc), int((fn - Y) / fc)
                if d < 250 and 0 <= i < fN and 0 <= j < fN:
                    h = wide[j * fN + i]
                else:
                    i, j = int((X - cw) // cc), int((cn - Y) // cc)
                    if not (0 <= i < cN and 0 <= j < cN):
                        break
                    h = cv[j * cN + i]
                    if h < -90:
                        continue
            if tree:
                hi = math.degrees(math.atan2(tree - eye, d))
                lo = math.degrees(math.atan2(ground + (tree - ground) * 0.3 - eye, d))
                if hi > top and crowns and d - crowns[-1][1] < 1.6:
                    k = crowns[-1]
                    k[1], k[2], k[3] = d, min(k[2], lo), max(k[3], hi)
                elif hi > top:
                    crowns.append([d, d, lo, hi, sc.colour(X, Y)])
            angle = math.degrees(math.atan2(h - eye, d))
            if angle > top:
                lo, hi = max(top, -down), min(angle, up)
                face = h - last > 1.2
                if hi > lo:
                    col = sc.colour(X, Y)
                    fog = min(0.75, d / 900) if d > 60 else 0.0
                    if o:
                        base = OWN
                    elif b and face:
                        base = WALL
                    elif r:
                        base = tuple(int(v * 0.5 + 105) for v in col)
                    elif face:
                        base = tuple(int(v * 0.5 + w * 0.5) for v, w in zip(col, (150, 150, 140)))
                    else:
                        base = tuple(int(v * 0.85 + 20) for v in col)
                    foot = ground if ground is not None else last
                    lines = (b and face or o) and d < 120
                    for yy in range(max(0, int((up - hi) * SCALE)), min(H, int((up - lo) * SCALE) + 1)):
                        shown = base
                        if lines:
                            z = (eye + math.tan(math.radians(up - (yy + 0.5) / SCALE)) * d - foot) % STOREY
                            if z < 0.25:
                                shown = tuple(int(v * 0.72) for v in base)
                            elif 1.0 < z < 2.3 and int((X + Y) / 1.4) % 2:
                                shown = tuple(int(v * 0.62) for v in base)
                        if fog:
                            shown = tuple(int(v * (1 - fog) + w * fog) for v, w in zip(shown, HAZE))
                        px[c, yy] = shown
                        depth[yy] = d
                    if r and lo > -down and d > 3:
                        names.setdefault("", []).append((c, int((up - (lo + hi) / 2) * SCALE), X, Y, d))
                if (b or o) and face and h - ground > 2.5 and (first is None or angle > first[2] + 2 and first[3] == o):
                    first = (d, h - ground, angle, o)
                elif ground is None and face and h - last > 6 and first is None:
                    first = (d, h - last, angle, 0)
                top = angle
            tallest = max(tallest, angle)
            last = h
        for d0, d1, lo, hi, col in reversed(crowns):
            thick = 1 - math.exp(-SPARSE * (d1 - d0 + 0.7))
            tint = tuple(int(v * 0.45 + w * 0.55) for v, w in zip(col, (74, 100, 56)))
            for yy in range(max(0, int((up - min(hi, up)) * SCALE)), min(H, int((up - max(lo, -down)) * SCALE) + 1)):
                if depth[yy] > d0:
                    px[c, yy] = tuple(int(v * (1 - thick) + w * thick) for v, w in zip(px[c, yy], tint))
        for yy in range(H):
            px[c + 1, yy] = px[c, yy]
        tree = max(((hi, d0) for d0, d1, lo, hi, _ in crowns if d1 - d0 > 1.5), default=None)
        seen.columns.append((off, first, tree, tallest))
    _write(im, sc, seen, up, straight, names.get("", []))
    return im, seen


def _write(im: Image.Image, sc: Scene, seen: Seen, up: float, straight: float, roads: list) -> None:
    """The eye's height, how far off the houses are, the streets' names and the ways of the compass, on a view."""
    d, H = ImageDraw.Draw(im), im.height
    small, plain = ImageFont.load_default(15), ImageFont.load_default(17)
    d.line((0, up * SCALE, im.width, up * SCALE), fill="#7f98ab", width=1)
    taken: list[tuple] = []

    def put(x: float, y: float, text: str, font, **how) -> bool:
        w = d.textlength(text, font=font)
        x = min(max(x, w / 2 + 5), im.width - w / 2 - 5)
        box = (x - w / 2 - 4, y - 10, x + w / 2 + 4, y + 10)
        if any(box[0] < t[2] and box[2] > t[0] and box[1] < t[3] and box[3] > t[1] for t in taken):
            return False
        taken.append(box)
        d.rectangle(box, fill=how.get("fill", "white"))
        d.text((x, y), text, fill=how.get("ink", "black"), font=font, anchor="mm")
        return True

    aside = grid_turn(sc.row["lon"])
    for az in range(0, 360, 45):
        off = (az - aside - straight + 180) % 360 - 180
        if abs(off) < WIDE / 2 - 2:
            x = (off + WIDE / 2) * SCALE
            d.line((x, H - 22, x, H), fill="white", width=2)
            d.text((x + 4, H - 11), ("N", "NE", "E", "SE", "S", "SW", "W", "NW")[az // 45], fill="white", font=plain, anchor="lm", stroke_width=2, stroke_fill="black")
    # one label for each house or row that keeps its distance over eight degrees or more, the widest first
    runs, run = [], []
    for off, first, _, _ in seen.columns:
        if run and (first is None or first[3] != run[-1][1][3] or abs(first[0] - run[-1][1][0]) > max(2.5, run[-1][1][0] * 0.12)):
            runs.append(run)
            run = []
        if first is not None:
            run.append((off, first))
    runs.append(run)
    for run in sorted((r for r in runs if len(r) >= 8 * SCALE / 2), key=len, reverse=True)[:7]:
        off, first = run[len(run) // 2]
        near = min(r[1][0] for r in run)
        put((off + WIDE / 2) * SCALE, max(12, (up - min(first[2], up - 2)) * SCALE - 12), "own building" if first[3] else f"{near:.0f} m", small)
    byname: dict[str, list] = {}
    for c, yy, X, Y, dist in roads[::9]:
        name = street_at(sc.lines, X, Y, 12.0)
        if name:
            byname.setdefault(name, []).append((c, yy, dist))
    for name, at in sorted(byname.items(), key=lambda s: -len(s[1]))[:3]:
        c, yy, _ = sorted(at)[len(at) // 2]
        put(c, min(max(yy, 30), H - 40), bare(name), small, fill="#203a5c", ink="white")


def said(seen: Seen, side: dict) -> str:
    """What a side looks on, in words."""
    def ahead(lo: float, hi: float) -> str:
        cols = [c for c in seen.columns if lo <= c[0] < hi]
        houses = sorted((c[1] for c in cols if c[1] is not None and not c[1][3]), key=lambda f: f[0])
        own = sum(1 for c in cols if c[1] is not None and c[1][3])
        trees = [c[2] for c in cols if c[2] is not None and c[2][0] > 0 and c[2][1] < 60]
        parts = []
        if own > len(cols) * 0.4:
            parts.append("the building's own other wing")
        elif houses and len(houses) > len(cols) * 0.35:
            d, h, angle, _ = houses[len(houses) // 3]
            parts.append(f"{'houses' if h < 14 else 'a block' if h < 30 else 'a tower'} {d:.0f} m away, {(n := max(1, round(h / 3)))} floor{'s' if n > 1 else ''}" + ("" if angle > 0 else ", lower than this window"))
        else:
            parts.append("open, nothing built within 100 m")
        if len(trees) > len(cols) * 0.3:
            parts.append(f"trees {min(t[1] for t in trees):.0f} m away")
        return " and ".join(parts)

    front = f"on {seen.street}" if seen.street else "on a street" if side["street"] is not None and side["street"] <= AT_STREET else \
        "on a courtyard of its own building" if side.get("court") else "not on a street"
    return f"{front}. Straight ahead: {ahead(-20, 20)}. To the left: {ahead(-65, -20)}. To the right: {ahead(20, 65)}."


def pages(views: list[tuple[str, str, Image.Image]]) -> list[Image.Image]:
    """The views two on a page, each under its heading in its side's colour: `views` as (colour, heading, picture)."""
    made = []
    for colour, text, im in views:
        out = Image.new("RGB", (im.width, im.height + 32), colour)
        ImageDraw.Draw(out).text((10, 16), bare(text), fill="white", font=ImageFont.load_default(19), anchor="lm")
        out.paste(im, (0, 32))
        made.append(out)
    out = []
    for k in range(0, len(made), 2):
        two = made[k:k + 2]
        page = Image.new("RGB", (two[0].width, sum(t.height for t in two) + 8 * (len(two) - 1)), "white")
        y = 0
        for t in two:
            page.paste(t, (0, y))
            y += t.height + 8
        out.append(page)
    return out


def flat(photo: Image.Image) -> Image.Image:
    """A photo from the air with its haze taken off."""
    return ImageOps.autocontrast(photo.convert("RGB"), cutoff=(1, 2))
