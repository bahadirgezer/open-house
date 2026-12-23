"""Which rooms are on which side of a home's building: what the `orienter` is shown, and what of its answer stands.

The maps say which sides a building has and how much sun each gets (house/sun/sums.py). They do not say which side the living room is on.
The ad's photos, plan and words mostly do: the street or the gardens seen from a window, a façade with the flat marked. Which rooms the home
has, which photo shows which and what is seen outside in it is known already: its reading (house/reading.py). So a small agent of its own
(.claude/agents/orienter.md) is given, for one home:

    home.json        the facts, the building's sides by letter with what each looks on, and the ads' words with every direction taken out
    record.json      of the reading: the rooms that are asked a side, by their ids, what each photo sees and shows, and which photos to open
    map.png          the houses and streets round the home from the official maps, north up, each side in its own colour and letter
    aerial.jpg       the same square from the air
    wide.jpg         512 m from the air, for views that reach far
    views-1.jpg…     what is seen from each side at the home's floor, drawn from the heights (house/sun/views.py), two on a page
    photo-07.jpg…    the few photos that can decide, large, each under its number in the reading

and it answers with the side or sides of each of those rooms, how sure it is, and what that rests on (schema/sides.schema.json). Code refuses
what cannot be so (`problems`). It never sees the direction an ad states: that is held against the answer afterwards (`kept`), by two witnesses
who know nothing of each other. A room it is not sure of, or on which the two are far apart, is left to a person.

An ad is data. Nothing here is told to the agent as an instruction but its own file.
"""

from __future__ import annotations

import io
import json
import math
import re
from itertools import takewhile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from house import schema
from house.photos import UNANSWERED
from house.place import NoAnswer
from house.sources import large
from house.sun import views
from house.sun.building import AT_STREET, turn
from house.sun.said import floor_said, mask, stated, words

ROOT = Path(__file__).resolve().parent.parent.parent
AGENT = ROOT / ".claude" / "agents" / "orienter.md"
SCHEMA = ROOT / "schema" / "sides.schema.json"

EDITION = 5                   # which reader of sides this is. Raised by hand when the shape or the meaning of its answer changes, or what it is shown: every home is then
                              # read anew. Not for a comma (tests/test_sun_orient.py says when)
SURE = 80                     # how sure of a room the agent has to be, in a hundred, for it to be written
STEP = 67.5                   # degrees between the ad's direction and the nearest side the photos show, up to which the photos are believed: one step of the compass.
                              # Allow for a rounded compass direction, but question a larger disagreement.
OUTSIDE = ("terrace", "balcony", "garden", "court")
SIDED = ("living", "dining", "kitchen", "bedroom", "office", *OUTSIDE)      # the kinds of room that are asked a side (site/worker/lib/rooms.ts)
AIR = 450                     # decimetres from the home to the edge of the near photo from the air, at least: a square of 90 m
FAR = 256                     # metres from the home to the edge of the wide one
DRAWN, PIXELS, WIDE = 900, 700, 1024    # how large the map is drawn, how large it and the near photo are shown, and the wide photo
OPEN, MORE = 10, 4            # photos it is told to open, and those that lie there besides, for a room that is still open after them
PHOTOS = 24                   # photos that are asked for at most, where some of the first can no longer be had
BESIDE = 4                    # photos of a room that go to the site with its sentence, to stand beside it
LOOKS = 40                    # characters of what a side looks on, as the page of rooms asks for it
CELL, ACROSS, DOWN = (480, 360), 3, 4   # small photos on sheets, as the reading is made from them (house/reading.py): a photo's room on a sheet, and how many there are
ALONE = 1100                  # pixels of a photo by itself: a floor plan can be read
DRAWINGS = 6                  # sides whose view is drawn, the longest first; every side has its words
LETTERS = "ABCDEFGHJKLMNP"
COLOURS = ("#d1495b", "#00798c", "#7b2d8b", "#3c7a1e", "#2456b8", "#b35c00", "#8a1c1c", "#3d5a6c", "#a0186f", "#12664f", "#5b4b8a", "#7a5c00", "#444444", "#0b6e99")
FACES = ("north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west")

AERIAL = "https://geo.api.vlaanderen.be/OMWRGBMRVL/wms"   # the newest official aerial photo; it covers Brussels too


def version() -> str:
    """This reader as the site knows it: a home whose sides were read by another edition is read again."""
    return f"{EDITION:012x}"


def key(side: dict) -> str:
    """A side's name on the site: the degrees it faces, an s when it stands on the street, and its courtyard (site/worker/lib/sun.ts, `keyOf`)."""
    return f"{side['az']}{'s' if side['street'] is not None and side['street'] <= AT_STREET else ''}{'c%d' % side['court'] if side.get('court') else ''}"


def faces(az: float) -> str:
    return FACES[int((az + 22.5) // 45) % 8]


def free_from(side: dict) -> int:
    """The first floor a side is free on: a lower neighbour stands against it below that."""
    return min(w[4] for w in side["walls"])


# ---------------------------------------------------------------- the maps

def _font(size: int):
    return ImageFont.load_default(size)


def _middle(side: dict) -> tuple[float, float, float, float]:
    """The middle of a side's longest wall, and the way it looks out."""
    ax, ay, bx, by, _ = max(side["walls"], key=lambda w: (w[2] - w[0]) ** 2 + (w[3] - w[1]) ** 2)
    n = math.hypot(bx - ax, by - ay) or 1.0
    ox, oy = (by - ay) / n, -(bx - ax) / n
    if ox * math.sin(math.radians(side["az"])) + oy * math.cos(math.radians(side["az"])) < 0:   # the walls run either way round: out is the way it faces
        ox, oy = -ox, -oy
    return (ax + bx) / 2, (ay + by) / 2, ox, oy


def _spots(sides: list[dict], half: float) -> list[tuple[float, float]]:
    """Where the letters stand, in decimetres: a little out of the middle of each side, inside the picture, and never on one another."""
    out: list[tuple[float, float]] = []
    disc = half * 0.05
    for s in sides:
        mx, my, ox, oy = _middle(s)
        far = disc * 1.7
        while True:
            x, y = (min(max(v, -half + disc), half - disc) for v in (mx + ox * far, my + oy * far))
            if far > disc * 6 or all((x - a) ** 2 + (y - b) ** 2 > (disc * 2) ** 2 for a, b in out):
                break
            far += disc / 2
        out.append((x, y))
    return out


def _rings(flat: list, at) -> list:
    return [at(flat[i], flat[i + 1]) for i in range(0, len(flat) - 1, 2)]


def drawing(row: dict, photo: Image.Image | None = None) -> Image.Image:
    """The square round the home, north up: from the maps, as far as the home's plan reaches (white: street; grey: other buildings; orange: the
    home's building), or over the photo from the air. The outside walls of each side carry its colour and its letter."""
    n = 2 if photo is None else 1                 # drawn twice as large and made smaller: no jagged lines
    half = row["plan"]["reach"] if photo is None else air(row)
    size, k = DRAWN * n, DRAWN * n / (2 * half)
    im = Image.new("RGB", (size, size), "#eef0e6") if photo is None else photo.convert("RGB").resize((size, size))
    d = ImageDraw.Draw(im)

    def at(x: float, y: float) -> tuple[float, float]:
        return (x + half) * k, (half - y) * k

    plan = row["plan"]
    if photo is None:
        for street in plan["streets"]:
            for i, r in enumerate(street):
                if len(r) >= 6:
                    d.polygon(_rings(r, at), fill="#eef0e6" if i else "#ffffff")
        for _, r in plan["houses"]:
            if len(r) >= 6:
                d.polygon(_rings(r, at), fill="#cfcbc0", outline="#f7f6f1", width=3)
        for i, r in enumerate(plan["home"]):
            if len(r) >= 6:
                d.polygon(_rings(r, at), fill="#eef0e6" if i else "#f3c27a")
    else:
        for r in plan["home"]:
            if len(r) >= 6:
                d.line([*_rings(r, at), _rings(r, at)[0]], fill="#ffd9a0", width=2)
    wide = 12 * n if photo is None else 5
    for s, colour in zip(row["sides"], COLOURS):
        for ax, ay, bx, by, _ in s["walls"]:
            a, b = at(ax, ay), at(bx, by)
            d.line([a, b], fill=colour, width=wide)
            if photo is None:
                for x, y in (a, b):
                    d.ellipse((x - wide / 2, y - wide / 2, x + wide / 2, y + wide / 2), fill=colour)
    r = 20 * n
    for (x, y), letter, colour in zip(_spots(row["sides"], half), LETTERS, COLOURS):
        X, Y = at(x, y)
        d.ellipse((X - r, Y - r, X + r, Y + r), fill=colour, outline="white", width=3 * n)
        d.text((X, Y), letter, fill="white", font=_font(26 * n), anchor="mm")
    X, Y = at(0, 0)
    d.ellipse((X - 6 * n, Y - 6 * n, X + 6 * n, Y + 6 * n), fill="black", outline="white", width=2 * n)
    _north(d, size, n)
    d.rectangle((12 * n, size - 56 * n, 12 * n + 200 * k + 16 * n, size - 10 * n), fill="white")
    d.line((20 * n, size - 22 * n, 20 * n + 200 * k, size - 22 * n), fill="black", width=4 * n)
    d.text((24 * n, size - 40 * n), "20 m", fill="black", font=_font(20 * n), anchor="lm")
    return im.resize((DRAWN, DRAWN), Image.LANCZOS) if n > 1 else im


def _north(d: ImageDraw.ImageDraw, size: int, n: float = 1) -> None:
    d.rectangle((size - 74 * n, 8 * n, size - 26 * n, 96 * n), fill="white")
    d.polygon([(size - 50 * n, 16 * n), (size - 64 * n, 56 * n), (size - 36 * n, 56 * n)], fill="black")
    d.text((size - 50 * n, 76 * n), "N", fill="black", font=_font(int(28 * n)), anchor="mm")


def air(row: dict) -> int:
    """How far the near photo from the air reaches, in decimetres."""
    return max(AIR, row["plan"]["reach"])


def from_the_air(row: dict, half: float, pixels: int, get) -> Image.Image:
    """The square of `half` metres to each side from the air. The home's own metres go to the maps' service, as its outlines did, and nothing
    else of it."""
    x, y = row["x"], row["y"]
    asks = {"SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": "Ortho", "STYLES": "", "CRS": "EPSG:31370",
            "BBOX": f"{x - half:.1f},{y - half:.1f},{x + half:.1f},{y + half:.1f}", "WIDTH": pixels, "HEIGHT": pixels, "FORMAT": "image/jpeg"}
    try:
        return views.flat(picture(get(AERIAL, asks).content))
    except ValueError as e:                        # an error page
        raise views.NoAnswer(f"the photo from the air: {e}") from None


def _seen_of(a: tuple, b: tuple, size: int, edge: int = 10) -> tuple | None:
    """The part of a line that is in a picture, or None."""
    t0, t1, dx, dy = 0.0, 1.0, b[0] - a[0], b[1] - a[1]
    for p, q in ((-dx, a[0] - edge), (dx, size - edge - a[0]), (-dy, a[1] - edge), (dy, size - edge - a[1])):
        if p == 0:
            if q < 0:
                return None
        elif p < 0:
            t0 = max(t0, q / p)
        else:
            t1 = min(t1, q / p)
    return ((a[0] + dx * t0, a[1] + dy * t0), (a[0] + dx * t1, a[1] + dy * t1)) if t0 < t1 else None


def name_streets(im: Image.Image, lines: list, row: dict, half: float, size: int, most: int = 8) -> Image.Image:
    """The streets' names along their middle lines, on a square of `half` metres to each side: each once, on its longest straight piece."""
    k, best = im.width / (2 * half), {}
    for name, line in lines:
        at = [((x - row["x"] + half) * k, (half - y + row["y"]) * k) for x, y in line]
        for a, b in zip(at, at[1:]):
            piece = _seen_of(a, b, im.width)
            if piece and math.dist(*piece) > best.get(name, (0,))[0]:
                best[name] = (math.dist(*piece), *piece)
    font, taken = _font(size), []
    for name, (length, a, b) in sorted(best.items(), key=lambda s: -s[1][0])[:most]:
        text = views.bare(name if length >= im.width * 0.55 else name.split(" / ")[0])
        label = Image.new("RGBA", (int(ImageDraw.Draw(im).textlength(text, font=font)) + 10, size + 6), (255, 255, 255, 215))
        ImageDraw.Draw(label).text((5, label.height // 2), text, fill=(32, 58, 92, 255), font=font, anchor="lm")
        label = label.rotate((math.degrees(math.atan2(a[1] - b[1], b[0] - a[0])) + 90) % 180 - 90, expand=True, resample=Image.BICUBIC)
        x, y = (int(min(max((p + q) / 2 - n / 2, 0), im.width - n)) for p, q, n in ((a[0], b[0], label.width), (a[1], b[1], label.height)))
        box = (x, y, x + label.width, y + label.height)
        if not any(box[0] < t[2] - 6 and box[2] > t[0] + 6 and box[1] < t[3] - 6 and box[3] > t[1] + 6 for t in taken):
            taken.append(box)
            im.paste(label, (x, y), label)
    return im


def far_photo(row: dict, photo: Image.Image) -> Image.Image:
    """The wide photo from the air: the home's building outlined, a letter outside each side, circles at 100 and 200 m."""
    im = photo.copy()
    d, k, c = ImageDraw.Draw(im), im.width / (2 * FAR), im.width / 2

    def at(x: float, y: float) -> tuple[float, float]:
        return c + x / 10 * k, c - y / 10 * k

    for r in row["plan"]["home"]:
        if len(r) >= 6:
            d.line([*_rings(r, at), _rings(r, at)[0]], fill="#ff9a1f", width=3)
    for m in (100, 200):
        d.ellipse((c - m * k, c - m * k, c + m * k, c + m * k), outline="white", width=1)
        d.text((c + m * k * 0.7071 + 4, c - m * k * 0.7071 - 4), f"{m} m", fill="white", font=_font(16), stroke_width=2, stroke_fill="black", anchor="lb")
    for s, letter, colour in zip(row["sides"], LETTERS, COLOURS):
        mx, my, ox, oy = _middle(s)
        (x, y), wall = at(mx + ox * 140, my + oy * 140), at(mx + ox * 20, my + oy * 20)
        d.line((*wall, x, y), fill=colour, width=3)
        d.ellipse((x - 13, y - 13, x + 13, y + 13), fill=colour, outline="white", width=2)
        d.text((x, y), letter, fill="white", font=_font(20), anchor="mm")
    _north(d, im.width, 0.65)
    return im


# ---------------------------------------------------------------- the ad

def index(photos: list[Image.Image]) -> list[Image.Image]:
    """Photos small, twelve on a sheet, each with its number."""
    out = []
    for start in range(0, len(photos), ACROSS * DOWN):
        small = []
        for p in photos[start:start + ACROSS * DOWN]:
            q = p.copy()
            q.thumbnail(CELL)
            small.append(q)
        rows = [small[i:i + ACROSS] for i in range(0, len(small), ACROSS)]
        sheet = Image.new("RGB", ((CELL[0] + 4) * ACROSS - 4, sum(max(q.height for q in r) + 4 for r in rows)), "white")
        d, y, n = ImageDraw.Draw(sheet), 0, start
        for r in rows:
            for j, q in enumerate(r):
                n, x = n + 1, j * (CELL[0] + 4)
                sheet.paste(q, (x, y))
                d.rectangle((x, y, x + 36, y + 28), fill="black")
                d.text((x + 18, y + 14), str(n), fill="white", font=_font(19), anchor="mm")
            y += max(q.height for q in r) + 4
        out.append(sheet)
    return out


def texts(listings: list[dict]) -> list[tuple[str, str]]:
    """The ads' words as they stand, each once: [(portal, words)]. Two portals mostly carry the same ones."""
    out: list[tuple[str, str]] = []
    for l in listings:
        text = words((l.get("data") or {}).get("description"))
        if text and all(text[:300] != t[:300] for _, t in out):
            out.append((str(l.get("source") or l["key"].split(":")[0]), text))
    return out


def the_floor(home: dict, ads: list[tuple[str, str]], top: int | None) -> int | None:
    """The floor the views are drawn for: the one the site knows, a house's ground floor, or the one the ad's words name."""
    if home.get("floor") is not None:
        return home["floor"]
    return 0 if home.get("type") == "house" else floor_said("\n".join(t for _, t in ads), top)


# ---------------------------------------------------------------- the reading

def asked(reading: dict) -> list[dict]:
    """The rooms of a reading that are asked a side."""
    return [r for r in reading["rooms"] if not set(SIDED).isdisjoint(r["is"])]


def _rank(room: dict) -> int:
    """Which room's side matters most: where one lives, then what lies outside, the kitchen, a bedroom, the rest."""
    is_ = set(room["is"])
    return 0 if "living" in is_ else 1 if is_ & set(OUTSIDE) else 2 if "kitchen" in is_ else 3 if "bedroom" in is_ else 4


# the rooms inside a home by the words a reading has for them, and the doors that lead out of it
_INNER = {k: re.compile(rf"(?i)\b(?:{w})\b") for k, w in {
    "living": "living|sitting|lounge", "dining": "dining", "kitchen": "kitchen", "bedroom": "bedrooms?", "bathroom": "bathroom|shower", "office": "office|study",
    "hall": "hall|hallway|corridor|landing", "attic": "attic"}.items()}
_OUTWARDS = re.compile(r"(?i)\b(?:glass|glazed|sliding|french|patio|terrace|balcony|garden|street|front|back|side|entrance|outer|outside|open)\b")


def beyond(photo: dict, reading: dict) -> bool:
    """Whether what a photo shows outside is seen through the door of another room than the one it was taken in ("through the bedroom door: gardens"):
    that window is the other room's, and says nothing of this one."""
    m = re.search(r"(?i)\bthrough\b([^:;,.]*)", photo["sees"] or "")
    if not m:
        return False
    way, own = m[1].lower(), next((r for r in reading["rooms"] if r["id"] == photo["in"]), {"is": []})
    others = [r for r in reading["rooms"] if r is not own]
    named = {k for k, word in _INNER.items() if word.search(way)}
    if named - set(own["is"]) or any(r["name"].lower() in way for r in others):
        return True
    door = re.search(r"\bdoor(?:way)?s?\b", way)
    if named:                                            # a room of its own kind: another one, where the home has two
        return bool(door) and any(named & set(r["is"]) for r in others)
    return bool(door) and bool(re.sub(r"\b(?:the|an?)\b", "", way[:door.start()]).strip()) and not _OUTWARDS.search(way[:door.start()])


REAL = ("photo", "furnished", "drawn")          # what a computer did to a picture: nothing, what stands in the room, all of it


def _its_own(p: dict) -> bool:
    """Whether a photo of the reading may tell of this home: not one of another flat, nor a drawn picture of a flat that nobody can name (reading.own)."""
    return p["of"] != "another" and p["in"] != "elsewhere" and not (p["real"] == "drawn" and p["of"] == "unknown")


def to_open(reading: dict) -> tuple[list[dict], list[dict]]:
    """The photos of a reading that can tell a side, the most telling first: the plans; what is seen from each room, two of the living room; the
    building; a room in which nothing is seen outside; then more of what is seen. And those that may be looked at besides, where these leave a room open:
    the other windows, and the building again. A real one goes before one that a computer furnished, a drawn one is there only where its room has no
    other, and another flat's never."""
    here = [p for p in reading["photos"] if _its_own(p)]

    def of(where: str) -> list[dict]:
        some = [p for p in here if p["in"] == where]
        return sorted([p for p in some if p["real"] != "drawn"] or some, key=lambda p: REAL.index(p["real"]))

    def plainest(some: list[dict]) -> list[dict]:
        return [p for p in some if p["real"] == some[0]["real"]]

    rooms = sorted(asked(reading), key=_rank)
    its = {r["id"]: [p for p in of(r["id"]) if not beyond(p, reading)] or of(r["id"]) for r in rooms}
    views = {i: plainest([p for p in some if p["sees"] and not beyond(p, reading)]) for i, some in its.items()}
    building = [of(k) for k in ("back", "front", "view", "area", "drawing")]
    out = of("plan")[:3]
    out += [p for r in rooms for p in views[r["id"]][:2 if _rank(r) == 0 else 1]]
    out += [p for some in building[:3] for p in some[:1]]
    out += [p for i, some in its.items() if not views[i] for p in (plainest([p for p in some if p["window"]]) or some)[:1]]
    out += [p for r in rooms for p in views[r["id"]][:3 if _rank(r) < 2 else 2]]
    tell = {p["n"]: p for p in out}
    more = sorted((p for where in dict.fromkeys(p["in"] for p in here) for p in of(where) if p["window"] or p["sees"]), key=lambda p: (not p["sees"], p["in"] not in its))
    return list(tell.values()), [p for p in {p["n"]: p for p in [*more, *(p for some in building for p in some[:2])]}.values() if p["n"] not in tell]


def record(reading: dict, first: list[int], more: list[int]) -> dict:
    """What record.json says: the rooms that are asked a side, and each photo that shows something of the outside or of the building. `first`: the photos to
    open, `more`: those that lie there besides. A direction in it is taken out, as in the ad: whoever made the reading may have read that."""
    rooms = asked(reading)
    names = {r["id"]: r["id"] if r in rooms else mask(r["name"]) for r in reading["rooms"]}
    tells = [p for p in reading["photos"] if _its_own(p) and (p["window"] or p["sees"] or p["in"] in ("plan", "front", "back", "view", "area", "drawing"))]
    def its(r: dict) -> dict:
        photos_ = [p["n"] for p in reading["photos"] if p["in"] == r["id"]]
        return {**{k: mask(r[k]) if k == "name" else r[k] for k in ("id", "is", "name", "floor", "m2")}, "photos": photos_, **({"seen": mask(r["why"])} if not photos_ and r["from"] == "photos" and r["why"] else {})}
    return {"rooms": [its(r) for r in rooms],
            "photos": [{"photo": p["n"], "in": names.get(p["in"], p["in"]), **{k: mask(p[k]) for k in ("sees", "shows") if p[k]}, **({} if p["real"] == "photo" or p["in"] in ("plan", "drawing") else {"real": p["real"]}),
                        **({"of": "perhaps another flat of the ad"} if p["of"] == "unknown" else {})} for p in tells],
            "open": first, "more": more}


# ---------------------------------------------------------------- the folder

class NoPhotos(Exception):
    """The home has no photo that can be read, and words alone settle no side."""


def had(reading: dict, folder: Path, fetch) -> tuple[dict[int, Image.Image], dict[int, Image.Image]]:
    """The photos to open that can still be had, at most OPEN, and at most MORE besides, by their numbers in the reading. One that is gone or is no
    picture makes room for the next. Raises NoAnswer when they may come another time: a home is read once, and not from what a portal in trouble still had."""
    tell, besides = to_open(reading)
    these, wanted = [*tell, *besides][:PHOTOS], min(len(tell), OPEN) + MORE
    n, came, silent = wanted, {}, 0
    for _ in range(3):                                   # what stumbled is asked for again, with the next ones
        got = fetch([large(p["url"]) for p in these[:n]], folder) if these else {"files": []}
        silent, came = got.get("silent", 0), {}
        for file in map(Path, got["files"]):
            try:
                came[int(file.stem) - 1] = picture(file.read_bytes()).convert("RGB")      # a file is named by its photo's place in what was asked for
            except (OSError, ValueError):
                continue
        if silent >= UNANSWERED or len(came) >= wanted or n >= len(these) and not silent:
            break
        n += wanted - len(came)
    if silent >= UNANSWERED or silent and not came:
        raise NoAnswer(f"{silent} of its photos did not come")
    first = [i for i in sorted(came) if i < len(tell)][:OPEN]
    return tuple({these[i]["n"]: came[i] for i in some} for some in (first, [i for i in sorted(came) if i not in first][:MORE]))


def prepare(folder: Path, home: dict, listings: list[dict], row: dict, reading: dict, get, fetch) -> tuple[dict, dict[str, str]]:
    """Write what the agent is shown into `folder`, and return home.json and what each side looks on, by its name on the site. `row`: the home's sun, with
    its sides. `reading`: its rooms and photos. `get(url, params)` asks a map's service, or raises NoAnswer: the home is then left for another time.
    `fetch(urls, folder)` puts photos on disk and says which it could (house/photos.py)."""
    folder.mkdir(parents=True, exist_ok=True)
    first, more = had(reading, folder / "photos", fetch)
    if not first and not more:
        raise NoPhotos("none of the photos that show something of a side could be read")
    near, far = from_the_air(row, air(row) / 10, DRAWN, get), from_the_air(row, FAR, WIDE, get)
    scene = views.Scene.read(row, get, [(air(row) / 10, near), (FAR, far)])
    _save(name_streets(drawing(row), scene.lines, row, row["plan"]["reach"] / 10, 24).resize((PIXELS, PIXELS), Image.LANCZOS), folder / "map.png")
    _save(name_streets(drawing(row, near), scene.lines, row, air(row) / 10, 20).resize((PIXELS, PIXELS), Image.LANCZOS), folder / "aerial.jpg")
    _save(name_streets(far_photo(row, far), scene.lines, row, FAR, 16, 12), folder / "wide.jpg")

    ads = texts(listings)
    floor = the_floor(home, ads, row["top"])
    sides, drawn = list(zip(LETTERS, row["sides"], COLOURS)), []
    longest = sorted(sides, key=lambda s: -s[1]["length"])[:DRAWINGS]
    looks_on, words = {}, {}
    for letter, s, colour in sides:
        at = max(1 if floor is None else floor, free_from(s))
        im, there = views.view(scene, s, letter, at)
        looks_on[letter], words[key(s)] = views.said(there, s), out_there(there, s, green(scene, s, there))
        if any(letter == l for l, _, _ in longest):
            street = f", {there.street.split(' / ')[0]}" if there.street else ""
            drawn.append((colour, f"{letter}: looking out of side {letter}, which faces {faces(s['az'])}, from floor {at}{street}", im))
    pages = views.pages(drawn)
    for i, page in enumerate(pages):
        _save(page, folder / f"views-{i + 1}.jpg")

    for n, p in {**first, **more}.items():
        p.thumbnail((ALONE, ALONE))
        _save(p, folder / f"photo-{n:02d}.jpg")
    doc = document(home, [{"source": s, "text": mask(t)} for s, t in ads], row, looks_on, len(pages))
    for name, body in (("home.json", doc), ("record.json", record(reading, list(first), list(more)))):
        (folder / name).write_text(json.dumps(body, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return doc, looks(words)


def green(scene: views.Scene, side: dict, there: views.Seen) -> bool:
    """Whether the ground before a side is garden: a third of it green on the photo from the air, up to the first house and 40 m at most. By what lies in
    the sun alone: in the shade a lawn is as dark as a yard, and says nothing."""
    (ex, ey, ox, oy), g, lit = scene.stand(side), scene.near.near, []
    for off, first, _, _ in there.columns[::15]:
        a = math.atan2(ox, oy) + math.radians(off)
        for d in range(3, int(min(first[0] if first else 40, 40))) if abs(off) <= 35 else ():
            x, y = ex + math.sin(a) * d, ey + math.cos(a) * d
            i, j = int(x - g.west), int(g.north - y)
            if not (0 <= i < g.n and 0 <= j < g.n and scene.road[j * g.n + i]) and sum(c := scene.colour(x, y)) >= 150:
                lit.append(2 * c[1] - c[0] - c[2] > 0.06 * sum(c))
    return len(lit) >= 60 and sum(lit) > 0.3 * len(lit)


def out_there(there: views.Seen, side: dict, green: bool) -> tuple[str, ...]:
    """What one sees out of a side, in a few words for somebody who looks at the photos: in short, and then as it tells the side from another one like it."""
    ahead = [(first, tree) for off, first, tree, _ in there.columns if -35 <= off < 35]
    own, built = (sorted(f for f, _ in ahead if f and bool(f[3]) == wing) for wing in (True, False))
    leafy = sum(1 for f, tree in ahead if tree and tree[1] < min(40, f[0] if f else 40)) > len(ahead) * 0.4
    d, high, over = built[len(built) // 3][:3] if len(built) > len(ahead) * 0.35 else (0, 0, 0)
    wide = not high or d > 50 and over < 6               # nothing there, or so far and low that one looks out over it
    what = "an open view" if wide else "low roofs" if high < 4.5 else "houses" if high < 14 else "a block" if high < 30 else "a tower"
    far = "" if wide else f", {d:.0f} m"
    street = side["street"]
    if street is not None and street <= AT_STREET:
        name = (there.street or "").split(" / ")[0]
        return "The street", *([name[0].upper() + name[1:]] if 0 < len(name) <= LOOKS and name.isprintable() else []), f"The street, {what}{far.replace(',', '')}"
    if side.get("court"):
        return "The courtyard", f"The courtyard, {own[len(own) // 2][0]:.0f} m across" if own else "The courtyard"
    if len(own) > len(ahead) * 0.4:
        return "Its own other wing", f"Its own other wing, {own[len(own) // 3][0]:.0f} m"
    if high and d < 4:
        return ("The building next door" if over > 0 else "Over the roof next door",)
    if street is not None and street <= 40 and not 0 < d < street:
        wide, what, far = False, "a street", f", {street:.0f} m"
    if green or leafy:
        first = ("Gardens" if green else "Trees") + (" and" if wide else ", then")
        return f"{first} {what}", f"{first} {what}{far}"
    return (f"{what[0].upper()}{what[1:]}{far}",)


def looks(words: dict[str, tuple[str, ...]]) -> dict[str, str]:
    """What each side looks on, as the page asks "what is outside its window?": the shortest of its words that no other side has."""
    return {k: next((w for w in its if not any(w in other for o, other in words.items() if o != k)), its[-1]) for k, its in words.items()}


def _save(im: Image.Image, file: Path) -> None:
    im.save(file, **({"quality": 82} if file.suffix == ".jpg" else {}))


def document(home: dict, ads: list[dict], row: dict, looks_on: dict, pages: int) -> dict:
    """What home.json says: `home` the facts, `ads` [{"source", "text"}], `row` the home's sun as the maps gave it."""
    sides = [{"side": letter, "faces": f"{faces(s['az'])} ({s['az']} degrees)", "wall": f"{max(1, round(s['length'] / 10))} m", "looks_on": looks_on[letter],
              **({"floors": f"only from floor {free_from(s)} up: below that another building stands against it"} if free_from(s) else {})}
             for letter, s in zip(LETTERS, row["sides"])]
    return {"home": {k: home.get(k) for k in ("type", "bedrooms", "living_m2", "build_year", "box", "floor") if home.get(k) is not None},
            "building": {"floors_above_ground": row["top"]}, "sides": sides,
            "pictures": {"map": "map.png", "aerial": "aerial.jpg", "wide": "wide.jpg", "views": [f"views-{i + 1}.jpg" for i in range(pages)]},
            "ads": ads}


def task(folder: Path | str, problems: Path | str | None = None) -> str:
    """What the run says to the agent for one home."""
    return (f"Read the home in {folder}/ : home.json, record.json and the pictures they name are in it."
            + (f" Your previous answer was refused: read {problems} first and fix every point." if problems is not None else "")
            + f' Write your answer to {folder}/sides.json. Then answer "ok" and nothing else.')


# ---------------------------------------------------------------- what of its answer stands

def _plain(text: str) -> str:
    return re.sub(r"[\s\u00a0]+", " ", re.sub(r"[‘’´`]", "'", text)).strip().lower()


# What a sentence must not say: it stands on the home's page beside the photos, for people who see neither the letters nor what the reader was given.
UNSAID = tuple((re.compile(p), say) for p, say in (
    (r"(?i:\blettered\b)|\b(?i:side|wall)s? [A-HJ-NP]\b", 'names a side by its letter: write "the street side" or "the south side"'),
    (r"(?i)\bby hand\b|\b(?:a person|somebody|someone) (?:should|must|has to|needs? to)\b", "says what somebody is to do: say only what is seen, or what is missing"),
    (r"(?i)\b(?:marked|mapped|given) building\b|\bbuilding (?:that is |which is )?(?:marked|drawn|given) on the maps?\b", 'speaks of the map you were given: write "the building at its address"'),
    (r"(?i)\b(?:walls?|sides?) (?:is|are) (?:not )?(?:listed|given)\b|\b(?:listed|given|free|free outside) walls?\b",
     'speaks of the walls you were given: write "its building has no outside wall there"'),
    (r"(?i)\b(?:direction|orientation|word)s? (?:(?:is|was|are|were) )?(?:cut out|taken out|left out|removed|missing|hidden|masked)\b|\[ ?(?:…|\.\.\.) ?\]",
     "speaks of the direction that was taken out of the ad: that was done for you alone, so leave it out"),
    (r"(?i)\bads? [^.;,]{0,30}\bno (?:direction|orientation)\b|\bads? (?:cuts?|leaves?) (?:off|out)\b"
     r"|\bads? (?:does|do) not (?:say|state|name|tell|give) (?:the |its |a |any )?(?:direction|orientation|which way)\b",
     "says that the ad names no direction: it may well name one, which was taken out for you alone. Say only what the photos lack"),
    (r"(?i)\b[\w-]+\.(?:jpg|png|json)\b|\bviews?-\d", "names a file: nobody who reads it has that"),
    (r"\br\d{1,2}\b", 'names a room by its id: write "the bedroom" or its name'),
    (r"(?i)\bthe record\b|\brecord (?:says|notes|lists|gives|has|shows)\b", "speaks of the record you were given: say what the photo shows"),
))
# A way in three words is made one of the eight that the page has: too small a thing to have a home looked at again.
_IN_THREE = re.compile(r"(?i)\b(?:north|east|south|west)-((?:north|south)-(?:east|west))\b")
# Words with which a reader says it is guessing, whatever number it gives.
GUESS = re.compile(r"(?i)\b(?:likely|probably|possibly|perhaps|maybe|presumably|seems?|seemingly|appears? to|may be|might be)\b")


def _sentences(answer: dict) -> list[tuple[str, str]]:
    return [(f"rooms[{i}].why", r["why"]) for i, r in enumerate(answer["rooms"])] + [(f"open[{i}].missing", o["missing"]) for i, o in enumerate(answer["open"])]


def _here(reading: dict) -> set[int]:
    """The numbers of the photos an answer may rest on: another flat's are none."""
    return {p["n"] for p in reading["photos"] if _its_own(p)}


def borrowed(r: dict, answer: dict, reading: dict) -> dict[str, list[int]]:
    """The sides an answer gives a room on nothing but the window of another one: {the side: the photos taken in this room, through whose door that
    window is seen}. By what the answer itself says each photo shows (`seen`); a plan or a picture of the building it rests on speaks for every side."""
    of = {p["n"]: p for p in reading["photos"]}
    through = {n for n, p in of.items() if p["in"] == r["room"] and beyond(p, reading)}
    cited = {n for n in (*r["photos"], *spoken_of(r["why"])) if n in of}
    if not through or any(of[n]["in"] in ("plan", "front", "back", "drawing", "area") for n in cited):
        return {}
    on = {side: {s["photo"] for s in answer["seen"] if side in s["sides"]} & (cited | through) for side in r["sides"]}
    return {side: sorted(some) for side, some in on.items() if some and some <= through}


def wording(answer: dict, reading: dict) -> list[str]:
    """What an answer that stands had better say otherwise, each with what to do: it is asked for once, and no reason to lose the answer (`kept` mends it).
    A sentence that means nothing on the page or names photos nobody will find there, a room that was forgotten, a side that is another room's."""
    out = [f'{where}: "{m[0]}" {say}. It is read on the home\'s page by people who see only the photos and the ad'
           for where, text in _sentences(answer) for p, say in UNSAID if (m := p.search(text))]
    for where, text in _sentences(answer):
        named = set(spoken_of(text))
        if none := sorted(named - _here(reading)):
            out.append(f"{where}: names photo {none[0]}, and this home has no such photo")
        elif len(named) > BESIDE:
            out.append(f"{where}: names {len(named)} photos; name the {BESIDE} that show it best, or fewer")
    done = {r["room"] for part in ("rooms", "open") for r in answer[part]}
    out += [f'rooms: {r["id"]} ({mask(r["name"])}) is not answered: it goes in "rooms" with its sides, or in "open" with what was missing' for r in asked(reading) if r["id"] not in done]
    for i, r in enumerate(answer["rooms"]):
        out += [f"rooms[{i}].sides: {side} rests on photo {some[0]} alone, and its window is that of another room, seen through its door. Leave {side} out of {r['room']}, or name a photo that shows its own window there"
                for side, some in borrowed(r, answer, reading).items()]
    return out


def _said(text: str, instead: str, here: set[int]) -> str:
    """A text as the page shows it: up to the first sentence that says what it must not, or names a photo that is not beside it, since the reading is
    worth more than its words."""
    whole, out = re.split(r"(?<=[.!?])\s+(?=[A-Z\"'(])", _IN_THREE.sub(r"\1", text.strip())), []
    for s in whole:
        named = set(spoken_of(" ".join([*out, s])))
        if any(p.search(s) for p, _ in UNSAID) or not named <= here or len(named) > BESIDE:
            break
        out.append(s)
    return " ".join(out) or instead


def problems(answer, doc: dict, reading: dict) -> list[str]:
    """Everything that keeps an answer from standing, each in one sentence the agent can act on; empty when it stands."""
    found = schema.validate(answer, json.loads(SCHEMA.read_text(encoding="utf-8")))
    if found:
        return found
    out: list[str] = []
    letters, here, ids = [s["side"] for s in doc["sides"]], _here(reading), [r["id"] for r in asked(reading)]
    text = _plain("\n".join(a["text"] for a in doc["ads"]))
    for where, words_, most in [(f"rooms[{i}].{k}", r[k], n) for i, r in enumerate(answer["rooms"]) for k, n in (("why", 400), ("named", 160)) if r[k] is not None] \
            + [(f"open[{i}].missing", o["missing"], 400) for i, o in enumerate(answer["open"])]:
        if not words_.strip():
            out.append(f"{where}: is blank")
        elif len(words_.encode("utf-16-le")) // 2 > most:      # as the site counts them
            out.append(f"{where}: is longer than {most} characters")
    for part in ("rooms", "open"):
        for i, r in enumerate(answer[part]):
            if r["room"] not in ids:
                out.append(f"{part}[{i}].room: {r['room']} is no room that is asked for; they are {', '.join(ids)}")
    for part in ("seen", "rooms"):
        for i, r in enumerate(answer[part]):
            where = f"{part}[{i}]"
            wrong = [s for s in r["sides"] if s not in letters]
            if wrong:
                out.append(f"{where}.sides: {', '.join(wrong)} is not a side of this building; its sides are {', '.join(letters)}")
            out += [f"{where}: there is no photo {n}; those of this home are in record.json" for n in (r["photos"] if part == "rooms" else [r["photo"]]) if n not in here]
    for i, r in enumerate(answer["rooms"]):
        where = f"rooms[{i}]"
        if r["room"] in [q["room"] for q in answer["rooms"][:i]]:
            out.append(f"{where}.room: {r['room']} is there twice; give each room once, with all its sides")
        if not r["sides"]:
            out.append(f'{where}.sides: is empty; a room whose side you cannot tell goes in "open"')
        if len(set(r["sides"])) < len(r["sides"]):
            out.append(f"{where}.sides: names a side twice")
        if r["how"] == "words" and not r["quote"]:
            out.append(f'{where}.quote: is null, but "how" is "words"; copy the ad\'s own words')
        if r["how"] != "words" and not r["photos"]:
            out.append(f'{where}.photos: is empty, but "how" is "{r["how"]}"; name the photos by their numbers')
        if r["quote"] and _plain(r["quote"]) not in text:
            out.append(f"{where}.quote: these words are not in the ad; copy them exactly, or give null")
    return out


def against(sides: list[dict], ways: set[int], free: list[dict]) -> bool | None:
    """Whether the sides an answer names contradict the directions an ad states for the room; None when it states none, or one that no free side
    of the building faces. They agree when a side it names is within 45 degrees of the ad's way, or is the nearest to it within 60, and it names no
    more other sides than such ones."""
    fits: list[int] = []
    for way in ways:
        by = sorted((turn(s["az"], way), i) for i, s in enumerate(free))
        fits += [i for t, i in by if t <= 45] or [i for t, i in by[:1] if t <= 60]
    if not fits:
        return None
    hits = sum(1 for s in sides if any(s is free[i] for i in fits))
    return not hits or len(sides) - hits > hits


_PHOTO = re.compile(r"\bphoto(?:\s+(\d+)|s\s+(\d+(?:(?:,\s*(?:and\s+)?|\s+(?:and|or|to)\s+|\s*[-–]\s*)\d+)*))", re.I)


def spoken_of(sentence: str) -> list[int]:
    """The photos a sentence names, in its order: "photo 5", "photos 2, 4 and 13", "photos 7 to 9"."""
    out: list[int] = []
    for one, more in _PHOTO.findall(sentence):
        for a, b in re.findall(r"(\d+)(?:\s*(?:to|[-–])\s*(\d+))?", one or more):
            out += range(int(a), min(int(b or a), int(a) + PHOTOS) + 1)
    return out


# Which rooms an ad's word for one is about. One reader's balcony is another's terrace, and a koer or patio is a court; where the ad has both words, each is of its own.
KIND_OF = {"living": ("living",), "terrace": ("terrace", "balcony"), "garden": ("garden", "court"), "kitchen": ("kitchen",), "bedroom": ("bedroom",)}
_WORD = {"terrace": r"\w*terras\w*|terraces?", "balcony": r"balcon\w*|balkon\w*|loggia\w*", "garden": r"\w*tuin\w*|gardens?|jardins?", "court": r"koer\w*|patio\w*|courtyards?"}
_WORD = {k: re.compile(rf"(?i)\b(?:{w})\b") for k, w in _WORD.items()}


def told(reading: dict, text: str) -> list[tuple[str, set[int], list[str]]]:
    """What an ad says of where its rooms face: [(the word it has for them, the ways it states, the ids of the rooms that may be meant)]."""
    out, rooms = [], asked(reading)
    for word, ways in stated(text).items():
        its = [r["id"] for r in rooms if set(KIND_OF[word]) & set(r["is"])]
        if len(its) > 1 and len(KIND_OF[word]) > 1 and all(_WORD[k].search(text) for k in KIND_OF[word]):
            for kind, other in zip(KIND_OF[word], reversed(KIND_OF[word])):       # the other's word stands for another room, so that what is said of it stays with it
                own = [r["id"] for r in rooms if kind in r["is"] and other not in r["is"]]
                if own and (of_it := stated(_WORD[other].sub("keuken", text)).get(word)):
                    out.append((word, of_it, own))
        elif its:
            out.append((word, ways, its))
    return out


# A portal has fields of its own for a direction, which an agent fills in beside the text. Its "terrace" is any place outside but a garden.
OUT_FIELDS = {"terrace_faces": "Terras", "garden_faces": "Tuin"}
FACING = {"n": "noord", "ne": "noordoost", "e": "oost", "se": "zuidoost", "s": "zuid", "sw": "zuidwest", "w": "west", "nw": "noordwest"}


def in_fields(listings: list[dict], fields: tuple[str, ...] = tuple(OUT_FIELDS)) -> str:
    """The directions the ads give in such fields, in the words an ad would use."""
    return "\n".join(f"{OUT_FIELDS[field]} {FACING[way]} gericht." for l in listings for field in fields
                     if isinstance(way := (l.get("data") or {}).get(field), str) and way in FACING)


def by_field(reading: dict, listings: list[dict], free: dict[str, list[dict]]) -> dict[str, tuple[dict, int]]:
    """{the one place outdoors that an ad's field for a terrace can mean: (its side, the way the field says)}, where one side is clearly the nearest to
    that way. There is too little evidence to rely on the garden field in the same way."""
    out = {}
    for _, ways, rooms in told(reading, in_fields(listings, ("terrace_faces",))):
        if len(ways) == len(rooms) == 1:
            (way,), (room,) = ways, rooms
            near, *rest = sorted(free[room], key=lambda s: turn(s["az"], way))
            if turn(near["az"], way) <= 45 and all(turn(s["az"], way) - turn(near["az"], way) >= 30 for s in rest):
                out[room] = (near, way)
    return out


def witness(sides: dict[str, list[dict]], reading: dict, ad: list[str], free: dict[str, list[dict]]) -> dict[str, tuple[str | None, list[int], bool]]:
    """What the ad, its words and its fields, says to the sides an answer gives: {room: ("agrees", "differs" or None; the ways the ad states for that very
    room; whether they are more than a step of the compass away)}. A word for a kind of which the home has one room is about that room, whether it has a
    side or not. With several it counts only where each of them has a side and all agree with it, each by the ways it fits, or all are far from it. Of a
    room that is two things the greater one's word counts: what is said of the kitchen in a living room may agree, and no more."""
    out: dict[str, tuple[str | None, list[int], bool]] = {}
    rank, its_own, besides = {r["id"]: _rank(r) for r in asked(reading)}, {}, {}

    def said(i: str, ways: set[int]) -> str | None:
        d = against(sides[i], ways, free[i])
        return None if d is None else "differs" if d else "agrees"

    def far(i: str, ways: set[int]) -> bool:
        return min(turn(s["az"], way) for s in sides[i] for way in ways) > STEP

    several = []
    for word, ways, rooms in (one for text in ad for one in told(reading, text)):      # each by itself: a field knows no balcony, whatever the text says of one
        greater = [i for i in rooms if rank[i] == _rank({"is": KIND_OF[word]})]
        if len(rooms) > 1:
            several.append((ways, rooms, greater))
        else:
            (its_own if greater else besides).setdefault(rooms[0], set()).update(ways)
    for i, ways in its_own.items():
        out[i] = (said(i, ways), sorted(ways), far(i, ways)) if i in sides else (None, sorted(ways), False)
    for i, ways in besides.items():
        if i not in out and i in sides and said(i, ways) == "agrees":
            out[i] = ("agrees", sorted(ways), False)
    for ways, rooms, greater in several:
        if not all(i in sides for i in rooms):
            continue
        if all(said(i, ways) == "agrees" for i in rooms):
            for i in rooms:
                out.setdefault(i, ("agrees", sorted(w for w in ways if said(i, {w}) == "agrees") or sorted(ways), False))
        elif all(said(i, ways) == "differs" and far(i, ways) for i in rooms):
            for i in greater:
                out.setdefault(i, ("differs", sorted(ways), True))
    return out


def level(room: dict, reading: dict, floor: int | None, house: bool) -> int | None:
    """The floor a room is on, 0 the ground. A house's: its own where the reading has it, else a bedroom upstairs and the rest on the ground. A flat's: the
    home's, and as many above it as the reading puts it above the lowest room one lives in."""
    if house:
        return max(0, room["floor"]) if room["floor"] is not None else int(_rank(room) == 3)
    lived = [r["floor"] for r in reading["rooms"] if r["floor"] is not None and set(r["is"]) & {"living", "dining", "kitchen", "bedroom", "office"}]
    return floor if floor is None or room["floor"] is None or not lived else floor + max(0, room["floor"] - min(lived))


def beside(text: str, photos: list[int], here: set[int]) -> list[int]:
    """The photos that go beside a room's sentence: those it names first, then the others the answer rests on."""
    return [n for n in dict.fromkeys([*spoken_of(text), *photos]) if n in here][:BESIDE]


def kept(answer: dict, row: dict, listings: list[dict], reading: dict, floor: int | None = None, house: bool = False) -> dict:
    """An answer that stands, as the site keeps it, by the rooms' ids. `rooms` {room: [the side's name on the site…]}: what is written. `left` {room: why}:
    what is left to a person: "unsure" (its number, or its own words), "differs" (the ad states a direction more than a step of the compass away, and nothing
    with a name settles it) or "missing"; not a terrace whose side the ad's own field gives (`by_field`). `notes` {room: what it rests on}, for both, with the directions the ad states for the room (`says`) and the numbers
    of the photos. Every room that is asked a side is in `rooms` or in `left`. The floor is the one it read, and what it read it from."""
    sides, here, its = dict(zip(LETTERS, row["sides"])), _here(reading), {}
    rooms, left, notes = {}, {}, {}
    for r in answer["rooms"]:
        not_its = borrowed(r, answer, reading)
        if own := [sides[s] for s in r["sides"] if s not in not_its]:
            its[r["room"]] = own
    on = {r["id"]: level(r, reading, floor, house) for r in asked(reading)}
    free = {i: [s for s in row["sides"] if n is None or free_from(s) <= n + 1] or row["sides"] for i, n in on.items()}
    ad = witness(its, reading, ["\n".join(t for _, t in texts(listings)), in_fields(listings)], free)
    for r in answer["rooms"]:
        i = r["room"]
        if i not in its:
            continue
        said, says, far = ad.get(i, (None, [], False))
        why = _said(r["why"], "Its photos show it." if r["photos"] else "The ad says so.", here)
        notes[i] = {"sides": [key(s) for s in its[i]], "ad": said, "says": says, **{k: r[k] for k in ("sure", "how", "named")}, "why": why, "photos": beside(why, r["photos"], here)}
        if r["sure"] < SURE or GUESS.search(r["why"]):
            left[i] = "unsure"
        elif said == "differs" and far and not r["named"]:
            left[i] = "differs"
        else:
            rooms[i] = [key(s) for s in its[i]]
    missing = {o["room"]: o["missing"] for o in answer["open"]}
    for r in asked(reading):
        if r["id"] not in notes:
            left[r["id"]] = "missing"
            why = _said(missing.get(r["id"], ""), "No photo shows which side it is on.", here)
            notes[r["id"]] = {"says": ad.get(r["id"], (None, [], False))[1], "why": why, "photos": beside(why, [], here)}
    for i, (side, way) in by_field(reading, listings, free).items():
        if left.get(i) == "missing" or left.get(i) == "unsure" and side in its[i]:
            del left[i]
            rooms[i] = [key(side)]
            notes[i] = {"sides": rooms[i], "ad": "agrees", "says": [way], "sure": None, "how": "words", "named": None,
                        "why": f"The ad lists it as facing {FACES[way // 45]}.", "photos": []}
    read = answer["floor"] or {}
    known = read.get("value") is not None and read.get("from") is not None
    return {"rooms": rooms, "left": left, "notes": notes, "floor": read["value"] if known else None, "floor_from": read["from"] if known else None}


def picture(body: bytes) -> Image.Image:
    """A picture from a service or an ad, or a ValueError with why it is none."""
    try:
        im = Image.open(io.BytesIO(body))
        im.load()
        return im
    except Exception as e:  # Pillow raises many kinds for a broken picture
        raise ValueError(f"not a picture: {e}") from None
