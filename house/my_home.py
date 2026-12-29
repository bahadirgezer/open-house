"""A home of one's own for `house try` (house/try_home.py): the folder it is in, read, and made for whoever begins.

    my-homes/
      wishes.md            what you want, in your words: the judges read it
      hunt.toml            your places
      notes.md             what you know of buying where the home is, if it stands outside Flanders and Brussels (house/elsewhere.py). It may be left out
      first/ad.toml        the home, and each of its ads
      first/photos/        01.jpg, 02.jpg ...

Everything that is wrong with the files is said at once, before a model or a service is asked. Wishes and places are those of the folder above the home and
of nowhere else: without them nothing is judged, and never by somebody else's."""

from __future__ import annotations

import dataclasses
import hashlib
import io
import re
import shlex
import tomllib
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from PIL import Image

from bench import examples
from house import elsewhere, hunts, photos
from house.hunts import Hunt
from house.listing import Listing

KINDS = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
TYPES = ("apartment", "house")
FACES = ("n", "ne", "e", "se", "s", "sw", "w", "nw")
SITE = re.compile(r"[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?")
POSTCODE = re.compile(r"[A-Za-z0-9]([A-Za-z0-9 -]{0,10}[A-Za-z0-9])?")      # of a country other than Belgium
IN_AN_AD = {"site", "published", "gone_on", "shows", "words"}
NOT_ASKED = {"source", "source_id", "url", "detail", "lat", "lon", "photos", "modified", "description", *examples.OF_THE_HOME}      # of a listing: made here, or the home's
BOXES = {f.name: str(f.type).split(" ")[0] for f in dataclasses.fields(Listing) if f.name not in NOT_ASKED | IN_AN_AD}
SAID = {"int": "a whole number, without a point or a sign", "bool": "true or false", "str": "words in quotes"}

WISHES = """<!--
What you want, in your own words, as you would tell a friend who looks along with you: the judges read this and go by nothing else.
Say what a home must have, what would be nice, what you can pay at most, by when, how near to what. Write it under this note.
-->
"""
HUNT = """# The places that matter to you. The judges are told how far the home is from each, in a straight line, and never where a place is.
# A point is a name, a latitude and a longitude: click with the right button on a spot of openstreetmap.org, "Show address", and read them there.
# A place may have several points, such as three stations: the nearest counts. limit_km is the furthest you would go, and may be left out.
# Take the # away and write your own. Without a place, no distance is told.
#
# [[place]]
# name = "Work"
# limit_km = 6.0
# points = [["The office", 51.20, 4.40]]
"""
AD = """# One home, as its ads give it. What an ad does not say, leave out. Lines that begin with # are not read: take the # away to use one.

[home]
type = "apartment"          # or "house"
# country = "PT"            # if it is not in Belgium: two letters. What you know of buying there goes in notes.md, beside wishes.md
# lat = 41.15               # outside Flanders and Brussels: where it is, for the distances to your places. hunt.toml says how to find these two
# lon = -8.61
postcode = ""
street = ""                 # without street and number: no sun, no walls and no distances. The judging goes on
number = ""
# box = "3"

# Each ad of the home is one block: the same home on two sites, or put up anew at another price. Two ads that differ tell more than one.
[[ad]]
price = 0                   # a whole number, in euros or the money of its country
# published = 2026-01-31    # the day it was put up
# bedrooms = 2
# living_m2 = 80            # outside Belgium living_ft2 too, for an ad in square feet
# floor = 3                 # of a flat, 0 is the ground
# build_year = 1990
# epc_label = "C"
# epc_kwh = 210             # its energy use a year for each square metre
# garage_box = 1            # also parking_indoor, parking_outdoor
# shows = [1, 2, 3]         # which photos are in this ad, by their place in photos/. Left out: all of them
words = '''
'''

# [[ad]]
# price = 0
# published = 2026-02-28
# gone_on = 2026-03-31      # the day it was taken down, of an ad that is no longer there
# words = '''
# '''
"""


class Wrong(Exception):
    """What has to be put right first, a line each."""


@dataclass
class MyHome(examples.Example):
    """A home in a folder of this computer, with what an example home has."""
    files: tuple[Path, ...] = ()
    folder: Path = Path()
    there: elsewhere.There | None = None                     # where it is, outside Flanders and Brussels
    feet: dict[str, dict] = field(default_factory=dict)      # by an ad's key: the areas that it gives in square feet

    @property
    def id(self) -> str:
        """By the whole path of its folder, and not by its name as an example's: two folders may have one name."""
        return "p_" + _print(self.folder)[:16]

    def shot(self, url: str) -> Path:
        return self.files[int(url.rsplit("/", 1)[1].split(".")[0]) - 1]

    def state(self) -> dict:
        """As an example's. Elsewhere without what code reads in an ad's words (house/parking.py, house/price.py, a Belgian postcode): it knows how Belgian ads put it, and a chance hit is no fact."""
        out = super().state()
        for ad in out["listings"] if self.there else ():
            ad["data"] |= {"region": None, "parking_said": None, "garage_said": None, "on_top": None, **self.feet.get(ad["key"], {})}
        return out


def _print(folder: Path) -> str:
    return hashlib.sha256(str(folder.resolve()).encode()).hexdigest()


def make(folder: Path) -> list[str]:
    """The files to fill in. Nothing that is there is written over."""
    above = folder.parent
    if len(folder.parts) < 2 or above.resolve() in (Path.cwd().resolve(), examples.EXAMPLES) or examples.EXAMPLES in above.resolve().parents:
        raise Wrong("give a folder for the home inside a folder of your own, which holds your wishes for all your homes: my-homes/first")
    if (folder / "ad.toml").exists():
        raise Wrong(f"{folder / 'ad.toml'} is there already, and stays as it is")
    made = []
    try:
        (folder / "photos").mkdir(parents=True, exist_ok=True)
        for file, text in ((above / "wishes.md", WISHES), (above / "hunt.toml", HUNT), (folder / "ad.toml", AD)):
            if not file.exists():
                file.write_text(text, encoding="utf-8")
                made.append(file)
    except OSError as e:
        raise Wrong(f"the files cannot be made there: {e.filename}: {e.strerror}. Give a folder that you may write in") from None
    what = {"wishes.md": "what you want, in your words", "hunt.toml": "the places that matter to you", "ad.toml": "the home and its ads"}
    return ["Made, for you to fill in:", *(f"  {f}  {what[f.name]}" for f in made), f"  {folder / 'photos'}/  put the ad's photos here: 01.jpg, 02.jpg ...",
            f"Then: uv run python -m house try {folder}"]


def _text(file: Path) -> str:
    try:
        return file.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise Wrong(f"{file} is not saved as plain text in UTF-8. Save it so: most editors ask for the encoding under Save as") from None
    except OSError as e:
        raise Wrong(f"{file} cannot be read: {e.strerror}") from None


def _toml(file: Path) -> dict:
    try:
        return tomllib.loads(_text(file))
    except tomllib.TOMLDecodeError as e:
        raise Wrong(f"{file} cannot be read: {e}") from None


def country(folder: Path) -> str:
    """The country that its file gives, before anything else in it is looked at. Belgium where none can be read: what is wrong with the file is said later."""
    try:
        its = _toml(folder / "ad.toml").get("home")
    except Wrong:
        its = None
    return elsewhere.country_of(its if isinstance(its, dict) else {})


def notes(above: Path) -> str | None:
    """What somebody wrote down of buying there, or None."""
    file = above / "notes.md"
    return re.sub(r"<!--.*?-->", "", _text(file), flags=re.S).strip() or None if file.exists() else None


def hunt(above: Path, anywhere: bool = False) -> Hunt:
    """Whose home it is to be: the wishes and the places of this folder. `anywhere`: whether a place may lie outside Belgium."""
    wishes, file = above / "wishes.md", above / "hunt.toml"
    words = re.sub(r"<!--.*?-->", "", _text(wishes), flags=re.S).strip() if wishes.exists() else ""
    if not words:
        raise Wrong(f"{wishes.resolve()} {'has no wishes in it yet' if wishes.exists() else 'is not there'}. A home is judged by what you want: write it there, in your own words")
    raw, rows = _toml(file) if file.exists() else {}, []
    if unknown := set(raw) - {"place"}:
        raise Wrong(f"{file}: not known: {', '.join(sorted(unknown))}. It holds [[place]] blocks alone")
    places = raw.get("place", [])
    for n, p in enumerate(places if isinstance(places, list) else [None]):
        if not isinstance(p, dict) or set(p) - {"name", "limit_km", "points"} or not isinstance(p.get("points"), list) or not all(isinstance(q, list) and len(q) == 3 for q in p["points"] or [None]):
            raise Wrong(f"{file}: a [[place]] has a name, points like [[\"The office\", 51.20, 4.40]] and, if you like, limit_km")
        rows.append({"id": f"pl_{'abcdefgh'[n % 8] * 6}", "name": p.get("name"), "limit_km": p.get("limit_km"), "added": n + 1,
                     "points": [{"name": name, "lat": lat, "lon": lon} for name, lat, lon in p["points"]]})
    try:
        kept = hunts.from_numbers(rows, "mine", anywhere)
    except hunts.HuntError as e:
        raise Wrong(f"{file}: {str(e).removeprefix('hunt mine: ')}") from None
    return Hunt(id="h_mine", name="My hunt", members=(), guidance_version=1, guidance=words + "\n", scope_version=None, scope=None, stations=(), ride_km=0.0,
                price_centre=0, price_per_km=0, share=100, places=kept)


def _convert(file: Path) -> str:
    was, jpg = shlex.quote(str(file)), shlex.quote(str(file.with_suffix(".jpg")))
    return (f"Make a .jpg of it, then take this one away. On a Mac: sips -s format jpeg {was} --out {jpg}   On Linux: heif-convert {was} {jpg} "
            "(in the package libheif-examples on Debian and Ubuntu)")


def _pictures(folder: Path) -> tuple[tuple[Path, ...], list[str]]:
    """The photos in the order of their names, and what is wrong with them."""
    there = sorted(f for f in folder.iterdir() if f.is_file() and not f.name.startswith(".")) if folder.is_dir() else []
    wrong = [f"{f}: not a kind of photo that can be read. " + (_convert(f) if f.suffix.lower() in (".heic", ".heif") else "Save it as .jpg") for f in there if f.suffix.lower() not in KINDS]
    files = tuple(f for f in there if f.suffix.lower() in KINDS)
    for f in files:
        try:
            if f.stat().st_size > photos.MAX_BYTES:
                wrong.append(f"{f}: larger than {photos.MAX_BYTES // 1_000_000} MB. Save it smaller")
            Image.open(io.BytesIO(f.read_bytes())).load()
        except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
            wrong.append(f"{f}: no picture that can be read")
    return files, wrong


def _is(value, kind: str) -> bool:
    return isinstance(value, {"int": int, "bool": bool, "str": str}[kind]) and (kind == "bool" or not isinstance(value, bool)) and (kind != "int" or value >= -5)


def _ad_wrong(ad: dict, many: int, there: elsewhere.There | None = None) -> list[str]:
    abroad = there is not None and there.country != "BE"
    boxes = {**{k: v for k, v in BOXES.items() if k not in elsewhere.BELGIAN}, **dict.fromkeys(elsewhere.FEET, "int")} if abroad else BOXES
    out = [f"{k} goes under [home]" if k in (*examples.OF_THE_HOME, "country", "currency") else f"not known: {k}" for k in sorted(set(ad) - set(boxes) - IN_AN_AD)]
    out += [f"{k} is {SAID[kind]}" for k, kind in boxes.items() if k in ad and not _is(ad[k], kind)]
    if not _is(ad.get("price"), "int") or ad["price"] <= 0:
        money = there.currency or "its money" if abroad else "euros"
        out = [x for x in out if not x.startswith("price ")] + [f"price is missing: a whole number of {money}, like 285000"]
    if not isinstance(ad.get("words"), str) or not ad["words"].strip():
        out.append("words is empty: copy the ad's own text there")
    out += [f"{k} is a day, like 2026-01-31, without quotes" for k in ("published", "gone_on") if k in ad and type(ad[k]) is not date]
    out += [f"{k} is one of {', '.join(FACES)}" for k in BOXES if k.endswith("_faces") and k in ad and ad[k] not in FACES]
    if "site" in ad and not (isinstance(ad["site"], str) and SITE.fullmatch(ad["site"])):
        out.append("site is a short name in small letters, like site-a")
    shows = ad.get("shows", [])
    if not isinstance(shows, list) or not all(_is(n, "int") and 1 <= n <= many for n in shows):
        out.append(f"shows is a list of photos by their number, and photos/ has {many}")
    return out


def home(folder: Path) -> MyHome:
    """The home of a folder. Raises Wrong with all that is to be put right."""
    file = folder / "ad.toml"
    raw = _toml(file)
    where, ads = raw.get("home", {}), raw.get("ad", [])
    if not isinstance(where, dict) or not isinstance(ads, list) or not ads or not all(isinstance(a, dict) for a in ads):
        raise Wrong(f"{file} needs one [home] and at least one [[ad]]")
    files, wrong = _pictures(folder / "photos")
    there, amiss = elsewhere.there(where, notes(folder.parent))
    allowed = [k for k in (*examples.OF_THE_HOME, "country", "currency") if there or k not in ("lat", "lon")]
    if not there and {"lat", "lon"} & set(where):
        allowed += ["lat", "lon"]
        wrong.append(f"{file}: lat and lon are for a home outside Flanders and Brussels. Here the official register gives them")
    wrong += [f"{file}: not known under [home]: {k}" for k in sorted(set(where) - set(allowed))] + [f"{file}: not known: {k}" for k in sorted(set(raw) - {"home", "ad"})]
    its = {k: str(where[k]).strip() or None if where.get(k) is not None else None for k in examples.OF_THE_HOME}
    at, off = elsewhere.pin(where) if there else ({"lat": None, "lon": None}, [])
    its, wrong = {**its, **at}, [*wrong, *(f"{file}: {w}" for w in (*amiss, *off))]
    if its["type"] not in TYPES:
        wrong.append(f"{file}: type is \"apartment\" or \"house\"")
    if elsewhere.country_of(where) == "BE":
        if not re.fullmatch(r"[1-9]\d{3}", its["postcode"] or ""):
            wrong.append(f"{file}: postcode is four digits, like \"2800\"")
    elif its["postcode"] and not POSTCODE.fullmatch(its["postcode"]):
        wrong.append(f"{file}: postcode is letters and figures, as its country writes it, like \"4050-123\". Or leave it out")
    for n, ad in enumerate(ads, 1):
        wrong += [f"{file}, ad {n}: {w}" for w in _ad_wrong(ad, len(files), there)]
    if all("gone_on" in a for a in ads):
        wrong.append(f"{file}: every ad is gone. One without gone_on is needed")
    if wrong:
        raise Wrong("\n  ".join(["this has to be put right first:", *wrong]))
    number = int(_print(folder)[:10], 16)      # an ad's address is made up of it: no two homes of one's own have the same
    feet = [{k: ad[k] for k in elsewhere.FEET if ad.get(k)} for ad in ads]
    metres = [{**{elsewhere.FEET[k]: max(1, round(v * elsewhere.FT2)) for k, v in f.items()}, **{k: v for k, v in ad.items() if k not in elsewhere.FEET}} for f, ad in zip(feet, ads)]
    made = [(f"ad-{n}", examples._ad({"site": f"site-{n}", "number": f"{number}{n:02d}", **ad, "id": f"ad-{n}"}, its, len(files))) for n, ad in enumerate(metres, 1)]
    return MyHome(folder.resolve().name, its, [f.name for f in files], made, {f"ad-{n}": a["gone_on"] for n, a in enumerate(ads, 1) if "gone_on" in a}, files=files, folder=folder,
                  there=there, feet={ad.key: f for (_, ad), f in zip(made, feet) if f})
