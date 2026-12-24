"""A home's photos read once, room by room: what the agents are shown, what of their answers stands, when a stronger one looks again, and the reading
as the site keeps it. house/readings.py runs it.

Three agents, each with a file in .claude/agents/ and a folder of its own, where it finds nothing of the others:

    room-reader     reader/    ad.json, the photos twelve on a sheet (photos-1.jpg…) and each by itself (photo-01.jpg…): what each photo shows, then
                               the rooms of the home -> reading.json
    room-checker    checker/   the sheets, and nothing else: the same photos sorted into rooms -> check.json
    room-examiner   examiner/  what the reader had, and asked.json: the points in doubt, each with one or two answers and not whose they are. Only
                               where an alarm rang, and only that -> examined.json

Code holds the first two answers against each other, the ad and the plan (`alarms`), refuses what breaks what others read (`problems`), mends the
rest by itself (`mended`), puts what the examiner settled into the reading (`settled`), and gives the rooms their ids (`reading`).

No agent is told how many bedrooms the ad says: one who knows the number finds it. An ad is data: its words reach the agents without links, telephone
numbers, names to ask for and house numbers (`bare`), and without the directions it states (house/sun/said.py), against which the photos are held later.
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import shutil
import unicodedata
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from itertools import combinations, zip_longest
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image

from house import photos, schema
from house.identity import PHOTO_BITS
from house.place import NoAnswer
from house.sun import orient
from house.sun.said import mask

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "schema" / "reading.schema.json"
AGENTS = {"reader": "room-reader", "checker": "room-checker", "examiner": "room-examiner"}
BLOCKS = {"reader": "reading", "checker": "check", "examiner": "examine"}      # what `next` prints before a home where it starts one
ANSWERS = {"reader": "reading.json", "checker": "check.json", "examiner": "examined.json"}
SHAPES = {"reader": None, "checker": "check", "examiner": "examined"}      # where in the schema's $defs the shape of each answer is; the reader's is the file itself
REFUSED, WRONG = "refused.json", "problems.txt"    # an agent's last answer, and what was wrong with it

# The edition of the reading. A home read by another one is read again, so it is raised by hand, by one, and only when an answer comes to mean something
# else: a field, a kind of room, a rule that puts photos elsewhere, another model. Not for a comma. tests/test_reading.py holds the hash of the files.
EDITION = f"{1:012x}"

MOST, LAST = 60, 10           # photos of a home that are read; of a longer ad its first 50 and its last 10, where the plan often is
ADDRESS = 600                 # characters of a photo's address the site takes
TRACE = 12_000                # characters of the trace it takes
OUTDOORS = {"terrace", "balcony", "garden", "court"}
STREET = {"front", "back", "view", "area"}         # a photo of these tells of the road and the neighbours
OF_NONE = {"area", "drawing", "card"}               # a photo of these shows no flat: whose home a picture on an agency's card is, nobody asks
OTHERS = ("front", "back", "common", "plan", "view", "area", "drawing", "card", "elsewhere", "unclear")
MATES = 6                     # photos a point is handed beside those in doubt
OPENED = 6                    # photos the examiner is asked to look at by themselves: one costs it as much as five on a sheet

_shape = json.loads(SCHEMA.read_text(encoding="utf-8"))


def version(root: Path = ROOT) -> str:
    """The first 12 hex of a SHA-256 over the three agents' files and the shape of their answers: what EDITION is held against."""
    h = hashlib.sha256()
    for name in (*(f".claude/agents/{a}.md" for a in AGENTS.values()), "schema/reading.schema.json"):
        body = (root / name).read_bytes()
        h.update(b"%d:%s\n%d:" % (len(name), name.encode(), len(body)))
        h.update(body)
    return h.hexdigest()[:12]


# ---------------------------------------------------------------- the photos

class NoPhotos(Exception):
    """None of the photos of its ads can be read."""


@dataclass(frozen=True)
class Shot:
    """One photo of the home. `url`: its address as the ad has it; `w`, `h`: how large it is where its portal gives it largest."""
    print: str
    url: str
    w: int
    h: int
    file: Path | None = None


def _in_turns(urls: list[str]) -> list[str]:
    """The addresses host after host: the second that one host is left in peace is spent on another."""
    hosts: dict[str, list[str]] = {}
    for u in urls:
        hosts.setdefault(urlsplit(u).hostname or "", []).append(u)
    return [u for row in zip_longest(*hosts.values()) for u in row if u is not None]


def _may_come(why: str) -> bool:
    """Whether a photo that did not come may come another time (house/photos.py says why it did not)."""
    return why.startswith(("connection failed", "not asked")) or why.startswith("HTTP ") and why not in ("HTTP 404", "HTTP 410")


def _size(body: bytes) -> tuple[int, int, float]:
    """How large a picture is, and how much of it is picture: a portal's white border counts for nothing."""
    with Image.open(io.BytesIO(body)) as im:
        w, h = im.size
        im.thumbnail((300, 300))
        grey = im.convert("L")
    cut = photos._trimmed(grey)
    return w, h, w * h * (cut.width * cut.height) / (grey.width * grey.height)


def one_photo(a: str, b: str) -> bool:
    return (int(a, 16) ^ int(b, 16)).bit_count() <= PHOTO_BITS


def albums(listings: list[dict]) -> list[list[str]]:
    """The photos of each ad that is still up (of every ad when none is), each address once, the ad that has the most first."""
    live = [l for l in listings if not l.get("gone")] or listings
    return sorted((s for l in live if (s := [u for u in dict.fromkeys((l.get("data") or {}).get("photos") or []) if isinstance(u, str)])), key=len, reverse=True)


def counted(listings: list[dict]) -> dict[str, int]:
    """Each ad that is still up by its key, and how many photos it has, as the site counts them: another ad or another number is read again."""
    return {l["key"]: len((l.get("data") or {}).get("photos") or []) for l in [l for l in listings if not l.get("gone")] or listings}


def gathered(listings: list[dict], folder: Path, fetch) -> tuple[list[Shot], int]:
    """The photos of all its ads, each once and in the largest copy, at most MOST: those of the ad with the most first, then what only another has.
    And how many there are. `fetch(urls, folder)` puts them on disk and says which it could (house/photos.py).

    Raises NoAnswer when a portal did not give what it may give another time: twelve photos of twenty would stand for all. One in ten that does not come
    while its portal gives the others is a broken photo and no silence. NoPhotos when none is left to read."""
    ads = albums(listings)
    there = len(ads[0]) if ads else 0
    ads = [ad if len(ad) <= MOST else ad[:MOST - LAST] + ad[-LAST:] for ad in ads]
    asked = _in_turns(list(dict.fromkeys(u for ad in ads for u in ad)))
    got = fetch([orient.large(u) for u in asked], folder)
    files = {asked[int(Path(f).stem) - 1]: Path(f) for f in got["files"]}      # a file is named by its photo's place in what was asked for
    late = {asked[f["n"] - 1] for f in got["failed"] if _may_come(f["why"])}
    for ad in ads:
        if (n := len(late & set(ad))) > max(1, len(ad) // 10) or n == len(ad):
            raise NoAnswer(f"{n} of the {len(ad)} photos of an ad did not come")
    kept: list[tuple[float, Shot]] = []
    for url in dict.fromkeys(u for ad in ads for u in ad if u in files and len(u) <= ADDRESS):
        try:
            body = files[url].read_bytes()
            its, (w, h, large) = photos.photo_print(body), _size(body)
        except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):   # no picture that can be read
            continue
        shot = Shot(its, url, w, h, files[url])
        same = next((i for i, (_, k) in enumerate(kept) if one_photo(k.print, its)), None)
        if same is None:
            kept.append((large, shot))
        elif large > kept[same][0]:
            kept[same] = (large, shot)
    if not kept:
        raise NoPhotos("none of its ads' photos could be read")
    return [s for _, s in kept][:MOST], max(there, len(kept))


def known(shots: list[Shot], prints: list | None) -> list[list] | None:
    """Where every photo is one of a reading it has already (`prints`: [[its number there, its print]…]), the address each has now, as the site takes them:
    [[number, url, w, h]…]. None when one is new."""
    out = []
    for s in shots:
        n = next((n for n, p in prints or () if one_photo(p, s.print)), None)
        if n is None:
            return None
        out.append([n, s.url, s.w, s.h])
    return sorted({row[0]: row for row in reversed(out)}.values())


# ---------------------------------------------------------------- the ad's words

_TO_CALL = re.compile(r"\S+@\S+\.\w|\b(?:https?://|www\.)\S+|(?:\+32|\b0032|\b(?!\d\d?[/.-]\d\d?[/.-](?:19|20)\d\d\b)0)\s?\(?\d{0,3}\)?(?:[\s./-]?\d{2,3}){3,4}\b(?!/)"
                      r"|(?i:\bcontacte(?:er|ren|z|r)\b|\bcontact(?:persoon)?\s*(?::|us\b|ons\b|nous\b))|\b[Cc]ontact\s+(?!met\b|with\b|avec\b)(?=[A-Z])")
_NL = r"(?:straat|laan|steenweg|weg|plein|dreef|kaai|lei|baan|vest|berg|pad|hof|markt|singel)"
_FR = r"(?i:rue|avenue|av\.|chauss[ée]e|boulevard|bd\.?|place|square|quai|clos|dr[èe]ve|all[ée]e|impasse|chemin)"
_HOUSE = r"(?:n[°r]\.?\s*)?\d+(?:\s?[A-Za-z]\b)?(?:/\d+)?\b(?!\s?(?:m²|m2|m\b|km|min|ch|sl|%|€))"
_AT = re.compile(rf"\b(?:[A-Z][\w'’.-]*\s+(?:(?:van|de|den|der|ter|ten|het)\s+)*)*[A-Z][\w'’-]*{_NL}\s*,?\s*{_HOUSE}"
                 rf"|\b{_FR}\s+(?:(?:de|du|des|la|le|les)\s+|[ldLD]['’])*[A-ZÀ-Ý][\w'’.-]*(?:\s+[\w'’.-]+){{0,4}}?\s*,?\s*{_HOUSE}")


def bare(text: str) -> str:
    """An ad's words without whom to call and where: a sentence with a number, a link or a name to ask for goes, and so does a street with its
    number. None of it says anything of a room."""
    out = []
    for line in text.split("\n"):
        kept = [s for s in re.split(r"(?<=[.!?])\s+", line) if not _TO_CALL.search(s) or len(s) > 400]
        out.append(_AT.sub("[…]", _TO_CALL.sub("[…]", " ".join(kept))))
    return re.sub(r"\n{2,}", "\n", "\n".join(out)).strip()


_SHOW_FLAT = re.compile(r"\b(?:the|our|a) (show (?:flat|home|house|apartment))|\b(?:show-?(?:flat|home|house|apartment)|(?:kijk|toon|model)[ -]?(?:appartement|woning|flat|huis|studio)"
                        r"|model (?:home|house|apartment)|(?:appartement|logement|maison|studio)s?[ -]t[ée]moin)\w*", re.I)


def show_flat(listings: list[dict]) -> str | None:
    """What an ad calls the show flat of its project, where it names one: then its photos are mostly of that one."""
    return next((m[1] or m[0] for _, text in orient.texts(listings) if (m := _SHOW_FLAT.search(text))), None)


def facts(r: dict) -> dict:
    """What the agents are told of the home beside the ad's words. Neither the number of bedrooms, which code holds against the answer, nor the box, which
    was read as a floor, nor the year it was built, which nobody sees in a photo. The word for a show flat, for the sentence that has it mostly says whom to
    call, and goes."""
    floor = next((d["floor"] for l in r["listings"] if (d := l.get("data") or {}).get("floor") is not None), None)
    return {k: v for k, v in (("type", r.get("type")), ("living_m2", r.get("living_m2")), ("floor", floor), ("show_flat", show_flat(r["listings"]))) if v is not None}


# ---------------------------------------------------------------- the folders

def _write(file: Path, doc) -> None:
    file.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def sheets(many: int) -> list[str]:
    return [f"photos-{i + 1}.jpg" for i in range(-(-many // (orient.ACROSS * orient.DOWN)))]


def lay_out(kept: Path, shown: Path, r: dict, shots: list[Shot]) -> None:
    """What the reader and the checker of one home are shown, each in its folder in `shown`. All of it is made in `kept`, where no agent comes, and copied:
    what one of them wrote over is not what the next one sees."""
    shutil.rmtree(shown, ignore_errors=True)
    kept.mkdir(parents=True, exist_ok=True)
    small = []
    for n, s in enumerate(shots, 1):
        im = orient.picture(s.file.read_bytes()).convert("RGB")
        im.thumbnail((orient.ALONE, orient.ALONE))
        orient._save(im, kept / f"photo-{n:02d}.jpg")
        im.thumbnail(orient.CELL)
        small.append(im)
    for name, sheet in zip(sheets(len(shots)), orient.index(small)):
        orient._save(sheet, kept / name)
    _write(kept / "ad.json", {"home": facts(r), "photos": len(shots), "sheets": sheets(len(shots)), "one_by_one": "photo-01.jpg and on",
                              "ads": [mask(bare(t)) for _, t in orient.texts(r["listings"])]})
    _show(kept, shown / "reader", "ad.json", "photo*.jpg")
    _show(kept, shown / "checker", "photos-*.jpg")


def _show(kept: Path, folder: Path, *names: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name in names:
        for f in kept.glob(name):
            shutil.copyfile(f, folder / f.name)


def _turns(some: list[list[int]]) -> list[int]:
    """The first of each, then the second of each, and on."""
    return list(dict.fromkeys(n for turn in zip_longest(*some) for n in turn if n))


def lay_open(kept: Path, shown: Path, answer: dict, points: list[dict]) -> None:
    """What the examiner is shown: what the reader had, the rooms as they stand, the points in doubt, and which photos to look at by themselves: the
    foremost of each alarm in turns, then those its reader was unsure of."""
    _show(kept, shown / "examiner", "ad.json", "photo*.jpg")
    of = {n for p in points for n in p["photos"]}
    per = orient.ACROSS * orient.DOWN
    first = [n for doubt in (False, True) for n in _turns([p["photos"] for p in points if (p["alarm"] == "unsure") == doubt])]
    _write(shown / "examiner" / "asked.json", {
        "rooms": [{k: r[k] for k in ("name", "is", "floor", "from", "photos")} for r in answer["rooms"]],
        "no_room": {k: ns for k in OTHERS if (ns := [p["n"] for p in answer["photos"] if p["in"] == k])},
        "sheets": [s for i, s in enumerate(sheets(len(answer["photos"]))) if any(i * per < n <= (i + 1) * per for n in of)] or sheets(len(answer["photos"]))[:1],
        "open": sorted(list(dict.fromkeys(first))[:OPENED]),
        "points": [{**{k: v for k, v in p.items() if k != "ours"}, "photos": sorted(p["photos"])} for p in points]})


def task(who: str, folder: Path | str, many: int, refused: bool = False) -> str:
    """What the run says to one agent for one home. `many`: how many photos it has."""
    pages, last = ", ".join(sheets(many)), f"photo-{many:02d}.jpg"
    said = {"reader": f"Read the home in {folder}/: ad.json, and its {many} photos on the sheets {pages}. Each photo also lies there by itself, photo-01.jpg to {last}.",
            "checker": f"Sort the {many} photos on the sheets in {folder}/: {pages}.",
            "examiner": f"Settle the points of {folder}/asked.json. Beside it lie ad.json, the sheets {pages}, and each photo by itself, photo-01.jpg to {last}."}[who]
    return (said + (f" Your last answer was refused: it is {folder}/{REFUSED}, and what was wrong with it is in {folder}/{WRONG}. Read these two first." if refused else "")
            + f' Write your answer to {folder}/{ANSWERS[who]}. Then answer "ok" and nothing else.')


# ---------------------------------------------------------------- what of an answer stands

def fit(text: str, most: int | None = None) -> str:
    """A text of an agent's as the site takes it: on one line, without signs nobody sees or that turn the direction of writing, and cut at a word when it
    is longer than `most` characters as the site counts them."""
    t = "".join(" " if (c := unicodedata.category(x)) in ("Cc", "Zl", "Zp") else "" if c in ("Cf", "Cs", "Cn", "Co") else x for x in text)
    t = re.sub(r"\s+", " ", t).strip()
    size = lambda s: len(s.encode("utf-16-le")) // 2
    if most is None or size(t) <= most:
        return t
    t = t[:most]
    while size(t) > most - 1:
        t = t[:-1]
    return (re.sub(r"[\s,;:.–—-]+\S*$", "", t) or t) + "…"


def trimmed(x, s: dict | None = None):
    """An answer with every text cut to what its schema allows, a blank one null, a number out of range null, and no more doubts, flags or missing things
    than there may be. Nobody is asked again for these."""
    s = _shape if s is None else s
    if "$ref" in s:
        s = schema._resolve(s["$ref"], _shape)
    kinds = s.get("type") or ()
    if isinstance(x, str) and "enum" not in s:
        return fit(x, s.get("maxLength")) or (None if "null" in kinds else "")
    if isinstance(x, (int, float)) and not isinstance(x, bool) and "null" in kinds:
        x = int(x // 1) if "integer" in kinds and isinstance(x, float) and x == x and abs(x) < 1e6 else x
        return None if not s.get("minimum", x) <= x <= s.get("maximum", x) else x
    if isinstance(x, list) and "items" in s:
        inside = schema._resolve(s["items"]["$ref"], _shape) if "$ref" in s["items"] else s["items"]
        if inside.get("type") == "string" or "what" in inside.get("properties", {}):
            return [i for i in (trimmed(i, inside) for i in x) if i != "" and not (isinstance(i, dict) and i.get("what") == "")][:s["maxItems"]]
        return [trimmed(i, inside) for i in x]
    if isinstance(x, dict):
        return {k: trimmed(v, s["properties"][k]) if k in s.get("properties", {}) else v for k, v in x.items()}
    return x


def shape(who: str) -> dict:
    """The schema of one agent's answer."""
    return _shape if SHAPES[who] is None else {"$schema": _shape["$schema"], "$defs": _shape["$defs"], "$ref": f"#/$defs/{SHAPES[who]}"}


def _shaped(who: str, answer) -> list[str]:
    return [f.replace("the verdict:", "the answer:", 1) for f in schema.validate(answer, shape(who))[:20]]


def _lines(answer: dict) -> dict[int, dict]:
    return {p["n"]: p for p in answer["photos"]}


def _in_passing(r: dict) -> bool:
    """Whether a room only shows past the door of another, says where, and is none that counts. Five readers of two exams were sent back for a hall, a toilet or
    a laundry at 7 cents each, and all left it out then."""
    return r["from"] == "photos" and not r["photos"] and bool(r["why"]) and set(r["is"]) <= {"hall", "stairs", "toilet", "laundry", "storage", "cellar"}


def problems(answer, many: int, moved: frozenset[int] | set[int] = frozenset()) -> list[str]:
    """What in a reading breaks what others read of it, each in one sentence its reader can act on; empty when it stands. `many`: photos the home has;
    `moved`: those an examiner put where they are, who is not asked what the street looks like."""
    if found := _shaped("reader", answer):
        return found
    out, lines, rooms = [], _lines(answer), answer["rooms"]
    numbers = [p["n"] for p in answer["photos"]]
    for n in sorted(set(numbers) | set(range(1, many + 1)) | {n for r in rooms for n in r["photos"]}):
        at = [f'"{r["name"]}"' for r in rooms if n in r["photos"]]
        if n > many:
            out.append(f"there is no photo {n}: they are numbered 1 to {many}")
        elif numbers.count(n) != 1:
            out.append(f"photo {n} has {numbers.count(n)} lines in photos: give it one")
        elif lines[n]["in"] is None and len(at) != 1:
            out.append(f"photo {n} has null in `in`, so it is of a room of this home, but it is in {f'{len(at)} rooms, ' + ' and '.join(at) if at else 'the photos of none'}: put it in one, or say in `in` what it shows")
        elif lines[n]["in"] is not None and at:
            out.append(f"photo {n} is in {at[0]} and its `in` is {lines[n]['in']}: give null there, or take it out of the room")
    for p in answer["photos"]:
        if (p["of"] == "another") != (p["in"] == "elsewhere") and p["of"] != "unknown" and p["in"] not in OF_NONE:
            out.append(f"photo {p['n']} is of {'another' if p['of'] == 'another' else 'this'} home and its `in` is {p['in'] or 'null'}: a photo of another home is elsewhere, and no other is")
        if p["in"] in STREET and not p["shows"] and p["n"] not in moved:
            out.append(f"photo {p['n']} ({p['in']}) has nothing in `shows`: say in one line what the street is like and what stands opposite, or that it is not in the photo")
    names = [r["name"].casefold() for r in rooms]
    for i, r in enumerate(rooms):
        if not r["is"]:
            out.append(f'"{r["name"]}" has an empty `is`: say what it is used as')
        if names.index(names[i]) < i:
            out.append(f'two rooms are called "{r["name"]}": tell them apart by their names')
        if (r["from"] == "photos") != bool(r["photos"]) and not (r["from"] == "photos" and set(r["is"]) <= OUTDOORS and r["why"]) and not _in_passing(r):     # a balcony seen through its door
            out.append(f'"{r["name"]}" is from {r["from"]} and has {"" if r["photos"] else "no "}photos: a room with photos is from photos, one without from plan or words, and one that none of them names is not there; a balcony or garden that is only seen through its door says in `why` in which photo')
    here = [p for p in answer["photos"] if p["of"] == "this"]
    if not rooms and any(p["in"] in (None, "unclear") for p in here):
        out.append("rooms is empty, and there are photos of this home: name the rooms they show")
    if answer["shows"] == "one home" and any(p["of"] == "another" and p["in"] not in OF_NONE for p in answer["photos"]):
        out.append("shows says one home, and there are photos of another: say several homes")
    if answer["shows"] == "drawings only" and any(p["in"] is None and p["real"] == "photo" for p in answer["photos"]):
        out.append("shows says drawings only, and there are real photos of the inside")
    return out[:20]


def check_problems(check, many: int) -> list[str]:
    """Check the second look. It may skip up to one photo in four, so compare only photos it mentions."""
    if found := _shaped("checker", check):
        return found
    at = [n for r in check["rooms"] for n in dict.fromkeys(r["photos"])] + check["none"] + check["another"]
    out = [f"there is no photo {n}: they are numbered 1 to {many}" for n in sorted(set(at)) if n > many]
    out += [f"photo {n} is in {at.count(n)} places: every number is in exactly one of rooms, none and another" for n in range(1, many + 1) if at.count(n) > 1]
    if len(lost := [n for n in range(1, many + 1) if n not in at]) > many // 4:
        out.append(f"photos {_listed(lost)} are in none of rooms, none and another: put each in one")
    return out[:20]


_NOT_SEEN = re.compile(r"\b(?:1[89]|20)\d\d(?:'?s)?\b|(?<!\w)['’]?\d0['’]?s\b|\b(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)ies\b|\bthe ads?\b|\baccording to\b", re.I)


def mended(answer: dict) -> tuple[dict, list[str]]:
    """A reading that stands with its small faults put right, and what they were: a year, or what the ad says, leaves what is seen; a fault seen in a picture
    a computer made is none; a hall without a photo of its own is left out. A room's real photos stand before the furnished ones, and what shows no flat is
    of this home."""
    did, lines, rooms = [], _lines(answer), []
    for r in answer["rooms"]:
        if _in_passing(r):
            did.append(f"in no photo of its own: {r['name']}")
            continue
        seen = r["seen"]
        if seen and _NOT_SEEN.search(seen):
            seen = ", ".join(p.strip() for p in re.split(r"[,;]", seen) if p.strip() and not _NOT_SEEN.search(p)) or None
            did.append(f"seen: {r['name']}")
        rooms.append({**r, "is": list(dict.fromkeys(r["is"])), "seen": seen,
                      "photos": sorted(dict.fromkeys(r["photos"]), key=lambda n: ("photo", "furnished", "drawn").index(lines[n]["real"]) if n in lines else 0)})
    flags = [f for f in answer["flags"] if lines.get(f["photo"], {}).get("real") == "photo" and lines[f["photo"]]["of"] != "another"]
    did += [f"flag: photo {f['photo']}" for f in answer["flags"] if f not in flags]
    return {**answer, "photos": [{**p, "of": "this"} if p["in"] in OF_NONE else p for p in answer["photos"]], "rooms": rooms, "flags": flags}, did


# ---------------------------------------------------------------- the alarms

COARSE = (("living", {"living", "dining"}), ("kitchen", {"kitchen"}), ("bedroom", {"bedroom", "office"}), ("bathroom", {"bathroom", "toilet"}), ("outdoors", OUTDOORS))


def coarse(is_: list[str]) -> str:
    """A room in the few words of the second look."""
    return next((k for k, of in COARSE if set(is_) & of), "other")


def _agree(is_: list[str], kind: str) -> bool:
    """Whether the second look's word fits a room: one that is two things may be called either, a bedroom with a shower in it, a kitchen one also eats in."""
    return any(coarse([k]) == kind for k in is_)


def real(answer: dict) -> set[int]:
    """The photos somebody took, whatever a computer put in the room since. Of a picture that is drawn whole nobody can say more than its reader did."""
    return {p["n"] for p in answer["photos"] if p["real"] != "drawn"}


def _sorted_by(answer: dict) -> dict[int, tuple]:
    """Each real photo of a reading as the second look would have it: (its kind, its room)."""
    at = {n: (coarse(r["is"]), i) for i, r in enumerate(answer["rooms"]) for n in r["photos"]}
    at |= {p["n"]: ("another" if p["in"] == "elsewhere" else "none", None) for p in answer["photos"] if p["n"] not in at}
    return {n: where for n, where in at.items() if n in real(answer)}


def _checked_by(check: dict, answer: dict) -> dict[int, tuple]:
    at = {n: (k, None) for k in ("none", "another") for n in check[k]}
    at |= {n: (r["is"], i) for i, r in enumerate(check["rooms"]) for n in r["photos"]}
    return {n: where for n, where in at.items() if n in real(answer)}


def _listed(ns) -> str:
    return ", ".join(map(str, ns))


def _in_words(at: dict[int, tuple], photos_: list[int]) -> str:
    """Where one of the two put these photos: "bedroom: 9, 14; no room: 3"."""
    rooms: dict[tuple, list[int]] = {}
    for n in photos_:
        if n in at:
            rooms.setdefault(at[n], []).append(n)
    seen: dict[str, int] = {}
    out = []
    for (kind, room), ns in rooms.items():
        seen[kind] = seen.get(kind, 0) + 1
        out.append(f"{'no room' if kind == 'none' else 'another home' if kind == 'another' else ('another ' if seen[kind] > 1 else '') + kind}: {_listed(ns)}")
    return "; ".join(out)


def apart(answer: dict, check: dict, said: int | None = None) -> list[int]:
    """Which real photos need another look. Ask when the same disagreement recurs across
    photos. An isolated difference can be ambiguous, and the sheets are too small to tell
    whether the kitchen is separate from the living room.

    If the reader's bedroom count agrees with the ad, accept the grouping. Otherwise check
    photos grouped differently, or all bedroom photos when the two counts differ."""
    a, b = _sorted_by(answer), _checked_by(check, answer)
    main, day = {k for k, _ in COARSE} | {"another"}, {"living", "kitchen"}
    is_ = {n: r["is"] for r in answer["rooms"] for n in r["photos"]}
    kinds = [n for n in sorted(a.keys() & b.keys()) if a[n][0] != b[n][0] and {a[n][0], b[n][0]} & main and not {a[n][0], b[n][0]} <= day and not _agree(is_.get(n, []), b[n][0])]     # a hall or a shared hall: no matter
    alike = Counter((a[n][0], b[n][0]) for n in kinds)
    out = set(kinds if alike and max(alike.values()) > 1 else ())
    if said is None or said not in bedrooms(answer["rooms"]):
        beds = [n for n in sorted(a.keys() & b.keys()) if a[n][0] == b[n][0] == "bedroom"]
        out |= {n for p, q in combinations(beds, 2) if (a[p] == a[q]) != (b[p] == b[q]) for n in (p, q)}
        count = lambda at: len({v for v in at.values() if v[0] == "bedroom"})
        out = out or {n for at in (a, b) for n, v in at.items() if v[0] == "bedroom"} if count(a) != count(b) else out
    return sorted(out)


def bedrooms(rooms: list[dict]) -> range:
    """How many bedrooms these rooms are: a studio's one room may count for one or for none."""
    its = [r for r in rooms if "bedroom" in r["is"]]
    return range(sum("living" not in r["is"] for r in its), len(its) + 1)


def alarms(answer: dict, check: dict | None, said: int | None, show: str | None = None) -> list[dict]:
    """The points of a reading an examiner is asked: [{"point", "alarm", "photos", "X", "Y"?, "ours"}], the photos most in doubt first, and in `ours`
    which of the two answers is the reading's, which it is not told. `check`: the second look, None when there is none; `said`: how many bedrooms the ad's facts give;
    `show`: its word for a show flat, where it names one.

    bedrooms  not as many as the facts say
    checker   the second look puts photos in other rooms (`apart`)
    plan      the plan has another number of bedrooms
    several   photos of more than one home; or the ad names a show flat, and its reader took the photos for this home's
    unsure    its reader chose between two answers. Ask only alongside another alarm, since
              doubt alone gives the examiner little to go on. Keep the original reading otherwise.

    Renders can show several flats in a project without identifying which one is for sale.
    Leave those to `own`. When the ad names a show flat and the reader puts photos elsewhere,
    the two agree and the second look cannot see the ad's words."""
    if show and answer["shows"] == "several homes":
        answer = {**answer, "photos": [p for p in answer["photos"] if p["in"] != "elsewhere"]}
    lines, rooms, points, taken = _lines(answer), answer["rooms"], [], real(answer)
    of = lambda *kinds: _turns([r["photos"] for r in rooms if set(r["is"]) & set(kinds)])
    plans, beds = [n for n, p in lines.items() if p["in"] == "plan"], bedrooms(rooms)
    found = f"{beds[-1]} bedroom{'' if beds[-1] == 1 else 's'}" + "".join(f"; {r['name']}: {'photos ' + _listed(r['photos']) if r['photos'] else 'in no photo'}" for r in rooms if "bedroom" in r["is"])

    def point(alarm: str, photos_, ours: str, other: str | None = None) -> None:
        its = list(dict.fromkeys(photos_))
        first = other is None or hashlib.sha256(json.dumps([alarm, its, ours, other]).encode()).digest()[0] % 2 == 0     # by lot, and the same lot each time
        points.append({"point": len(points) + 1, "alarm": alarm, "photos": its, "X": ours if first else other, **({"Y": other if first else ours} if other else {}), "ours": "X" if first else "Y"})

    seen = any(n in taken for r in rooms for n in r["photos"])      # of a home nobody photographed only its ad's words and facts tell: `own`
    if said is not None and said not in beds and (seen or beds[-1] > said):
        point("bedrooms", [*plans, *of("bedroom", "office")], found, f"{said} bedroom{'' if said == 1 else 's'}, by the facts of the ad")
    if check and (differ := apart(answer, check, said)):
        a, b = _sorted_by(answer), _checked_by(check, answer)
        mates = [n for at in (a, b) for n in sorted(at) if at[n][1] is not None and at[n] in {at[d] for d in differ if d in at} and n not in differ]
        point("checker", its := [*differ, *list(dict.fromkeys(mates))[:MATES]], _in_words(a, sorted(its)), _in_words(b, sorted(its)))
    if check and check["plan_bedrooms"] is not None and check["plan_bedrooms"] not in beds and seen:
        point("plan", [*plans, *of("bedroom")], found, f"{check['plan_bedrooms']} bedroom{'' if check['plan_bedrooms'] == 1 else 's'}, by the plan")
    foreign, others = [n for n, p in lines.items() if p["of"] != "this" and n in taken], [n for n in check["another"] if n in taken] if check else []
    all_ = [n for r in rooms for n in r["photos"] if n in taken] if show and answer["shows"] == "one home" else []
    if foreign or others or all_:
        one_each = [n for r in rooms if coarse(r["is"]) != "other" for n in [n for n in r["photos"] if n in taken][:1]]
        words = lambda ns, what: f"{'Photo' if len(ns) == 1 else 'Photos'} {_listed(ns)} {'is' if len(ns) == 1 else 'are'} {what}"
        ours = "; ".join(words(ns, what) for ns, what in (([n for n in foreign if lines[n]["of"] == "another"], "of another home"),
                                                         ([n for n in foreign if lines[n]["of"] == "unknown"], "perhaps of another home")) if ns) or "All photos are of one home"
        theirs = f'The photos of its rooms are of the show flat that the ad names ("{show}")' if all_ else (words(others, "of another home") if others else "All photos are of one home") if check else None
        point("several", [*foreign, *others, *one_each, *all_, *plans], ours, None if theirs == ours else theirs)
    at = _sorted_by(answer)
    for i, u in enumerate(answer["unsure"]):
        if any(at.get(n, ("",))[0] in ("living", "kitchen", "bedroom", "outdoors") or n in taken and lines[n]["of"] != "this" for n in u["photos"]):
            point("unsure", u["photos"], u["what"])
            points[-1]["ours"] = f"unsure {i}"
    return points if any(p["alarm"] != "unsure" for p in points) else []


# ---------------------------------------------------------------- what the examiner settled

def examined_problems(examined, answer: dict, points: list[dict], many: int) -> list[str]:
    """What keeps an examiner's answer from being put into the reading: its shape, a name nobody knows, or what the reading would then come to."""
    if found := _shaped("examiner", examined):
        return found
    out = []
    names = {r["name"] for r in answer["rooms"]} | {r["name"] for r in examined["rooms"]}
    for p in examined["photos"]:
        if p["n"] > many:
            out.append(f"there is no photo {p['n']}: they are numbered 1 to {many}")
        elif p["to"] not in names and p["to"] not in OTHERS:
            out.append(f'photo {p["n"]} goes to "{p["to"]}": that is no room of asked.json, none in your rooms, and none of {", ".join(OTHERS)}')
    lost = {p["point"] for p in points} - {p["point"] for p in examined["points"]}
    out += [f"point {n} has no answer in points: say whether it is settled, and why" for n in sorted(lost)]
    return out or problems(*_settle(answer, examined, points))


def _settle(answer: dict, examined: dict, points: list[dict]) -> tuple[dict, int, set[int]]:
    """The reading with what was settled in it, how many photos it has, and those that were moved. What was not settled, or not asked, stays where it was."""
    closed = [p for p in points if any(e["settled"] for e in examined["points"] if e["point"] == p["point"])]
    whys = {n: e["why"] for p in closed for e in examined["points"] if e["point"] == p["point"] for n in p["photos"]}
    told = {r["name"]: r for r in examined["rooms"]} if closed else {}
    rooms = {r["name"]: {**r} for r in answer["rooms"]}
    for name, t in told.items():
        if name in rooms:
            rooms[name]["is"] = t["is"] or rooms[name]["is"]
        elif not t["gone"]:
            rooms[name] = {**dict.fromkeys(("floor", "m2", "seen", "says", "light", "why")), "is": t["is"], "name": name, "from": t["from"], "photos": []}
    lines, moved, place = _lines(answer), set(), {n: name for name, r in rooms.items() for n in r["photos"]}
    for p in examined["photos"]:
        n, line = p["n"], lines[p["n"]]
        if n in whys:
            to = "elsewhere" if p["of"] == "another" and p["to"] not in OF_NONE else p["to"]
            if to != place.pop(n, line["in"]):
                moved.add(n)
            if to in rooms:
                place[n] = to
            lines[n] = {**line, "in": None if to in rooms else to, "real": p["real"], "of": "another" if to == "elsewhere" else "this" if to in OF_NONE else p["of"], "shows": None if to in rooms else line["shows"]}
        elif p["of"] == "unknown" and line["in"] not in OF_NONE | {"elsewhere"}:      # asked, not settled, and said so: the page tells it
            lines[n] = {**line, "of": "unknown"}
    out = []
    for name, r in rooms.items():
        t, its = told.get(name), [n for n in r["photos"] if place.get(n) == name]
        its += sorted(n for n, to in place.items() if to == name and n not in its)
        if not its and (r["photos"] or t and t["gone"]) and not (t and not t["gone"] and t["from"] != "photos"):
            continue                                                  # it was known by its photos alone, or is not there
        why = next((whys[n] for n in sorted(moved & (set(its) ^ set(r["photos"])))), r["why"])      # what the reader wrote of its photos is of others now
        out.append({**r, "photos": its, "from": "photos" if its else (t or r)["from"], "why": why, **({} if its or not r["photos"] else dict.fromkeys(("seen", "light", "why")))})
    all_ = list(lines.values())
    if any(p["of"] == "another" for p in all_):
        shows = "several homes"
    elif answer["shows"] == "several homes" and all(p["of"] == "this" for p in all_) or answer["shows"] == "drawings only" and any(p["in"] is None and p["real"] == "photo" for p in all_):
        shows = "one home"
    else:
        shows = answer["shows"]
    return {**answer, "shows": shows, "photos": all_, "rooms": out}, len(all_), moved


# What stays open, where no examiner said it in words of its own.
OPEN = {"bedrooms": "The ad's facts give another number of bedrooms.", "plan": "The plan shows another number of bedrooms.", "several": "Some photos may be of another home.",
        "checker": "It is not certain which rooms these photos show."}


def settled(answer: dict, examined: dict | None, points: list[dict]) -> tuple[dict, list[str], list[list]]:
    """The reading after the examiner: with what it settled, and what it could not in `unsure`; the alarms that were looked into; and what moved, as
    [photo, from, to]. `examined` None: no answer that could be, so the reading stands as its reader wrote it and every point stays open."""
    said = {e["point"]: e for e in examined["points"]} if examined else {}
    asked = {p["ours"] for p in points}
    unsure = [u for i, u in enumerate(answer["unsure"]) if f"unsure {i}" not in asked]
    for p in points:
        e = said.get(p["point"])
        if not (e and e["settled"]):
            unsure.append({"photos": p["photos"], "what": e["why"] if e else OPEN.get(p["alarm"], p["X"])})
    after = mended(_settle(answer, examined, points)[0])[0] if examined else answer
    place = lambda a: {n: r["name"] for r in a["rooms"] for n in r["photos"]} | {p["n"]: p["in"] for p in a["photos"] if p["in"]}
    was, now = place(answer), place(after)
    return {**after, "unsure": unsure}, list(dict.fromkeys(p["alarm"] for p in points)) if examined else [], [[n, was[n], now[n]] for n in sorted(was) if was[n] != now[n]]


# ---------------------------------------------------------------- what is this home's own

ROOM_NAMES = {"living": "Living room", "kitchen": "Kitchen", "bedroom": "Bedroom"}
_SPARE = {"storage", "attic", "other"}      # a room of these kinds may be what the ad calls a bedroom
_SAID_OF = {"kitchen": r"kitchen|\bcook", "dining": r"\bdin(?:e|ing)|\beat", "bedroom": r"\bbedroom|\bsleep", "office": r"\boffice|\bstudy|\bwork"}
_LOFT = re.compile(r"\bloft\b(?! (?:ladder|hatch|insulation))|\bmezzanine|\bentresol", re.I)
_IN_USE = re.compile(r"\b(?:office|study|work|desk|hobby|play|stor(?:e|age|ing)|wardrobe|closet|dressing|laundry|boiler|sofa|sitting|lounge|tv\b|television|dining|unfinished)", re.I)


def _next_bedroom(rooms: list[dict]) -> str:
    """What the next bedroom is called: those that are seen are the first ones, also where their names carry no number."""
    names = [r["name"] for r in rooms if "bedroom" in r["is"]]
    taken = [int(m[1]) for m in (re.match(r"bedroom (\d+)\b", n, re.I) for n in names) if m]
    free = [n for n in range(1, len(names) + len(taken) + 2) if n not in taken]
    return f"Bedroom {free[len(names) - len(taken)]}"


def _sleeps(r: dict) -> bool:
    """A spare room of which the ad says that one could sleep in it: "a third room, now a walk-in closet, could be an extra bedroom"."""
    return set(r["is"]) <= _SPARE and re.search(_SAID_OF["bedroom"], r["says"] or "", re.I) is not None


def _is_loft(r: dict) -> bool:
    """An open loft that nothing says is something else: a flat with one bedroom whose photos showed none had it up there, and its ad said so."""
    told = " ".join(r[k] or "" for k in ("name", "seen", "says"))
    return set(r["is"]) <= {"attic", "other"} and _LOFT.search(told) is not None and not _IN_USE.search(told)


def spared(answer: dict, said: int | None) -> dict:
    """The reading with the spare room, or else the open loft, that is the bedroom its ad counts beyond those it has (`said`): that one, and no other beside
    it. A study counts as one, and a plan shows them all."""
    rooms = answer["rooms"]
    if not said or any(p["in"] == "plan" for p in answer["photos"]):
        return answer
    for fits in (_sleeps, _is_loft):
        for i, r in enumerate(rooms):
            if r["photos"] and fits(r) and said > bedrooms(rooms)[-1] + _studies(rooms):
                rooms = [*rooms[:i], {**r, "is": ["bedroom", *(k for k in r["is"] if k != "other")]}, *rooms[i + 1:]]
    return {**answer, "rooms": rooms}


def _studies(rooms: list[dict]) -> int:
    return sum("office" in r["is"] and not {"living", "bedroom"} & set(r["is"]) for r in rooms)


def _not_taken(kind: str, name: str, names: list[str]) -> str:
    """The name, or where another room has it that of its kind with a number: two rooms never have one name."""
    taken = {n.casefold() for n in names}
    return next(x for x in (name, *(f"{ROOM_NAMES.get(kind, name)} {i}" for i in range(2, 60))) if x.casefold() not in taken)


def outside(listings: list[dict]) -> list[tuple[str, int | None]]:
    """The outdoor places that a field of an ad names, each with its size where a field gives it: of the ads that are up, or of all when none is. No agent is
    told, as with the bedrooms: what it does not see and the words do not say is added by `own`."""
    data = [l.get("data") or {} for l in ([l for l in listings if not l.get("gone")] or listings)]
    return [(kind, next((d[f"{kind}_m2"] for d in data if d.get(f"{kind}_m2")), None)) for kind in ("terrace", "balcony", "garden")
            if any(d.get(kind) or d.get(f"{kind}_m2") for d in data)]


def own(answer: dict, said: int | None, out: Iterable[tuple[str, int | None]] = ()) -> tuple[dict, list[str]]:
    """The reading without what nobody can tell to be this home's, and which photos that were. In an ad that shows several flats, or one that may be another,
    **a drawn picture of a room is in no room**: whoever put it there chose. A room known by such pictures alone is what the ad's words say of it, else none.

    Then the rooms a home has though no photo shows them. Of one that nobody photographed the facts say what the words left out: that it has a living room
    and a kitchen, and as many bedrooms as they give (`said`). One sold with photos of its own has a living room and a kitchen where its reader misses them in
    the photos (a student's room has none, and its reader misses nothing), and as many bedrooms as its ad counts: a study counts as one, and so do a spare room and an
    open loft (`spared`). A plan shows them all. And one of which nobody saw or read of an outdoor place has those that a field of its ad names (`out`)."""
    lines, rooms, lost = _lines(answer), [], []
    shows = "several homes" if any(p["of"] == "another" for p in lines.values()) else answer["shows"]
    whose = {n for n, p in lines.items() if p["real"] == "drawn" and p["in"] in (None, "elsewhere", "unclear") and (shows == "several homes" or p["of"] == "unknown")}
    if whose:
        lines = {n: {**p, "in": "unclear", "of": "unknown"} if n in whose else p for n, p in lines.items()}
    for r in answer["rooms"]:
        left = [n for n in r["photos"] if n not in whose]
        if left or not r["photos"]:
            rooms.append({**r, "photos": left})
            continue
        lost.append(coarse(r["is"]))
        if r["says"]:
            is_ = [k for i, k in enumerate(r["is"]) if not i or re.search(_SAID_OF.get(k, rf"\b{k}"), r["says"], re.I)]
            others = [q["name"] for q in (*rooms, *answer["rooms"]) if q is not r]
            rooms.append({**r, "photos": [], "from": "words", "is": is_, "name": r["name"] if is_ == r["is"] or is_[0] not in ROOM_NAMES else _not_taken(is_[0], ROOM_NAMES[is_[0]], others),
                          **dict.fromkeys(("seen", "light", "why"))})
    missing = [*answer["missing"], *(w for k, w in (("living", "living room"), ("kitchen", "kitchen"), ("bedroom", "bedroom"), ("bathroom", "bathroom"), ("outdoors", "terrace"))
                                     if k in lost and not any(w in m.casefold() for m in answer["missing"]))][:12]
    nobody = shows != "one home" and not any(r["photos"] for r in rooms)

    def add(kind: str, name: str, why: str | None = None, m2: int | None = None) -> None:
        rooms.append({**dict.fromkeys(("floor", "seen", "says", "light")), "m2": m2, "is": [kind], "name": _not_taken(kind, name, [r["name"] for r in rooms]), "from": "words", "photos": [], "why": why})
    for kind in ("living", "kitchen"):
        if not any(kind in r["is"] for r in rooms) and (nobody or any(kind in m.casefold() for m in missing)):
            add(kind, ROOM_NAMES[kind])
    if not any(OUTDOORS & set(r["is"]) for r in rooms):
        for kind, m2 in out:
            add(kind, kind.capitalize(), f"A field of the ad names a {kind}.", m2)
    after = {**answer, "shows": shows, "photos": list(lines.values()), "rooms": rooms, "missing": missing}
    if said and (nobody or not any(p["in"] == "plan" for p in lines.values())):
        rooms = after["rooms"] = spared(after, said)["rooms"]
        for _ in range(said - bedrooms(rooms)[-1] - (0 if nobody else _studies(rooms))):
            add("bedroom", _next_bedroom(rooms) if said > 1 else "Bedroom", f"The ad counts {said} bedroom{'' if said == 1 else 's'}.")
    return after, [f"in no room: photo {n}" for n in sorted(whose)]


# ---------------------------------------------------------------- the reading, as the site keeps it

def _rank(r: dict) -> int:
    is_ = set(r["is"])
    return 0 if "living" in is_ else 1 if "kitchen" in is_ else 2 if is_ & OUTDOORS else 3 if "bedroom" in is_ else 4


def reading(answer: dict, shots: list[Shot], rang: list[str], there: int | None = None) -> dict:
    """An answer that stands, as the run sends it: the rooms by id, r1 and on (living, kitchen, outdoors, bedrooms, the rest, each as they were given), and
    each photo with the place it is in. `rang`: the alarms that were looked into. `there`: how many photos its ads have."""
    rooms = [{**r, "id": f"r{i}"} for i, r in enumerate(sorted(answer["rooms"], key=_rank), 1)]
    at, lines = {n: r["id"] for r in rooms for n in r["photos"]}, _lines(answer)
    return {"shows": answer["shows"],
            "rooms": [{k: r[k] for k in ("id", "is", "name", "floor", "m2", "from", "seen", "says", "light", "why")} for r in rooms],
            "photos": [{"n": n, "print": s.print, "url": s.url, "w": s.w, "h": s.h, "in": at.get(n) or lines[n]["in"], **{k: lines[n][k] for k in ("window", "sees", "shows", "real", "of")}}
                       for n, s in enumerate(shots, 1)],
            "flags": answer["flags"], "missing": answer["missing"], "unsure": [fit(u["what"], 200) for u in answer["unsure"]][:12], "rang": rang, "all": there or len(shots)}


def trace(**said) -> dict:
    """What the second and the third agent said, for whoever tunes the alarms: at most TRACE characters, and what does not fit left out, the longest first."""
    out = {k: v for k, v in said.items() if v}
    while len(json.dumps(out, ensure_ascii=False).encode("utf-16-le")) // 2 > TRACE:
        out.pop(max(out, key=lambda k: len(json.dumps(out[k], ensure_ascii=False))))
    return out
