"""What a judge sees, and who the judge is, for each hunt.

- ``judge_version(guidance)``: a short hash over a hunt's guidance and every file that makes the
  photo judges (assessor and final call) what they are; ``screen_version(guidance)`` the same for
  the text screener, so changing the screener re-screens its own drops and sends no assessed home
  back. A hunt's guidance edited is that hunt's new judge, and no other hunt's.
- ``build_input(home, hunt)``: the one JSON document a judge reads about a home, as canonical text,
  with ``input_hash`` the first 32 hex of its SHA-256. The site stores that text under that hash
  and recomputes it, so a verdict always says exactly what was judged. Local photo paths are
  not part of it (the photo URLs are): the same home judged from another folder hashes the same.
  ``for_judge()`` adds them, the energy scale and a note on VAT or a shell, for the judge's eyes only.
- ``FROM_READING``: the one switch by which a home whose photos were read once is judged from that reading,
  without a photo opened. Off, nothing here knows of readings.
- ``queue()`` and ``settle()``: which homes to judge now.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import statistics
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable
from urllib.parse import urlsplit

from house import scope
from house import checks, hunt_places, judge_reading, settings, vat
from house.hunt_places import km
from house.hunts import Hunt, Station
from house.listing import region_of
from house.photos import note as photo_note, photo_urls
from house.settle import settle as settle_facts

ROOT = Path(__file__).resolve().parent.parent
INPUT_VERSION = 2   # 2: `around` names the nearest of the major stations
PLACES_INPUT = 3    # 3: `around` holds the hunt's own places by name and km: any hunt but one from before places
READING_INPUT = 4   # 4: what the home's photos show, as they were read once, in place of their addresses; `around` as in 2 or in 3

# The switch. On, the assessor judges a home that has a reading of its photos as they are now from that reading (`_by_reading`), and
# every other home as before; the final call looks at the photos either way. It is on, though its test
# was not passed: `inputs` and `photos_decide` keep what is an opportunity one. Turning it on
# judges no home again by itself, for a verdict given on the photos stands (`inputs`); turned off again, the homes judged from their
# reading are another judge's, and the queue takes them as after a change of judge.
FROM_READING = True

# What the judge that looks at the photos gives more than the one that goes by the reading, for the same homes: added to every score given from a
# reading, so that one list can hold the homes of both (`on_the_scale`). Whole points, from the same test. Another number holds for the answers after
# it: the score as the judge gave it stays in the verdict's `raw`.
READING_ADDS = 2

# From this score up, on the one scale, a maybe given from a reading is not kept: the home's photos decide, in the same run (`photos_decide`). The test
# found that the judge of a reading leaves some opportunities just under the line: from here up they are most of the answers it had lost.
PHOTOS_DECIDE_FROM = 68

# The facts a judge weighs, merged from the listings. Coordinates are left out (they feed
# `around`): two portals placing the same pin a few metres apart is not a disagreement.
FACTS = ("type", "postcode", "street", "number", "box", "region", "price", "bedrooms", "living_m2", "plot_m2",
         "epc_label", "epc_kwh", "epc_ref", "renovation_obligation", "asbestos_cert", "parking_indoor",
         "parking_outdoor", "garage_box", "flood_g", "flood_p", "flood_zone", "build_year", "condition")
# What the property row (the matcher's merge) can fill when no listing states it.
ROW_FACTS = ("type", "postcode", "street", "number", "box", "price", "bedrooms", "living_m2", "plot_m2")

# What the agency filled in for this ad alone. The judge reads it beside the ad's own words.
FORM = ("floor", "balcony", "terrace", "terrace_m2", "terrace_faces", "garden", "garden_m2", "garden_faces", "front_faces", "back_faces")
SIDES = {"n": "north", "ne": "north-east", "e": "east", "se": "south-east",
         "s": "south", "sw": "south-west", "w": "west", "nw": "north-west"}

# Each city's centre, (lat, lon) in WGS84, by the word a judge reads for the city. The judges of a hunt from before places read the nearest
# of the hunt's own cities, the ones in its Centre (_cities), and the nearest of its Station's stations (build_input).
CITY_CENTRES = {name.split(",")[0].lower(): (lat, lon) for name, lat, lon, _ in hunt_places.CENTRES}

# The energy label's scales, each letter up to and with its kWh/m² a year, and the letter past the last: as the regions print them.
# Flanders: vlaanderen.be, "Uitleg bij het EPC". Brussels: environnement.brussels, its table of PEB classes, where a + or - is a part of its
# letter's band. A judge without them guessed, and took a D in Flanders for an E, which obliges a buyer to renovate.
ENERGY_SCALES = {
    "flanders": ("Flanders", (("A+", 0), ("A", 100), ("B", 200), ("C", 300), ("D", 400), ("E", 500)), "F"),
    "brussels": ("Brussels (PEB, a + or - is inside its letter)", (("A", 45), ("B", 95), ("C", 150), ("D", 210), ("E", 275), ("F", 345)), "G"),
}


# ---------------------------------------------------------------- who the judge is

# The agents that judge. An agent that only carries files judges nothing: it is no
# part of a judge, so changing it does not send every home to be judged again. The photo judges'
# version is on every assess and final verdict; the screener's on its own drops.
PHOTO_JUDGES = ("assessor", "final-call")
SCREENER = ("screener",)
JUDGES = PHOTO_JUDGES + SCREENER
# Who judges a home from its reading: an assessor of its own, whose file holds only what differs and sends it to the assessor's
# for the rest, and the same final call. So an edit of the assessor's file is a new judge for both, an edit of this one for these homes alone.
READING_ASSESSOR = "assessor-reading"
READING_JUDGES = (*PHOTO_JUDGES, READING_ASSESSOR)


# A fact set right in a judge's file that moves no tier and no score: (the file, its words now, the words the standing verdicts were given by). The
# versions are taken over the old words, so no home is judged again for it. Never for what a judge weighs. With the next edit that makes the file a
# new judge all the same, its entries go; taken out alone, they send back the homes `queue` names after a change of judge.
CORRECTED: tuple = ()


def _as_judged(path: str, body: bytes) -> bytes:
    """A judge's file as its version takes it: with the words before a correction (CORRECTED)."""
    for corrected, now, was in CORRECTED:
        if corrected == path:
            body = body.replace(now.encode("utf-8"), was.encode("utf-8"))
    return body


def judge_files(root: Path = ROOT, agents: tuple = PHOTO_JUDGES) -> list[Path]:
    """In a fixed order: the context, the judging agents' prompts by name, the schema, and with a final call among them the schema of
    its answer. The guidance is the hunt's, not a file of the repository: `judge_version` takes it as text."""
    files = [root / ".claude" / "agents" / f"{name}.md" for name in sorted(agents)]
    return [root / "config" / "context.md", *(f for f in files if f.exists()), root / "schema" / "verdict.schema.json",
            *(f for f in [root / "schema" / "final.schema.json"] if "final-call" in agents and f.exists())]


def judge_version(guidance: str, root: Path = ROOT, agents: tuple = PHOTO_JUDGES) -> str:
    """The first 12 hex of a SHA-256 over a hunt's guidance, then the judge's files: each part's
    name (for a file, its path in the repo), then its bytes. A changed comma in the guidance, a new
    agent or a changed model name changes it; the hunt's name, people and numbers do not, nor does a fact set right (CORRECTED)."""
    return _version(guidance, [(path, _as_judged(path, f.read_bytes())) for f in judge_files(root, agents) for path in [f.relative_to(root).as_posix()]])


def _version(guidance: str, files: list[tuple[str, bytes]]) -> str:
    h = hashlib.sha256()
    for name, body in [("guidance", guidance.encode("utf-8")), *files]:
        h.update(b"%d:%s\n%d:" % (len(name.encode()), name.encode(), len(body)))
        h.update(body)
    return h.hexdigest()[:12]


def standing(guidance: str, root: Path = ROOT) -> dict:
    """The versions of the judges before whose verdicts still stand (schema/judges-before.json): {"judges": those that judged a home, on its photos or from its
    reading; "readings": of these, the ones that went by a reading; "screens": those that left one out}. A home they judged gets the judge of now when its input changes, as any home does, and not before."""
    file, out = root / "schema" / "judges-before.json", {"judges": [], "readings": [], "screens": []}
    if not file.exists():
        return out
    for before in json.loads(file.read_text(encoding="utf-8"))["judges"]:
        files = before["files"]
        for kind, agents in (("judges", PHOTO_JUDGES), ("judges", READING_JUDGES), ("readings", READING_JUDGES), ("screens", SCREENER)):
            names = ["config/context.md", *(f".claude/agents/{a}.md" for a in sorted(agents)), "schema/verdict.schema.json",
                     *(["schema/final.schema.json"] if "final-call" in agents else [])]
            out[kind].append(_version(guidance, [(n, files[n].encode("utf-8")) for n in names if n in files]))
    return out


def screen_version(guidance: str, root: Path = ROOT) -> str:
    return judge_version(guidance, root, SCREENER)


def reading_version(guidance: str, root: Path = ROOT) -> str:
    """The judge of the homes judged from their reading: on their assessment, and on the final call after it."""
    return judge_version(guidance, root, READING_JUDGES)


# ---------------------------------------------------------------- what a judge sees

@dataclass
class Input:
    doc: dict
    text: str          # canonical: what the site stores and hashes
    hash: str          # first 32 hex of the SHA-256 of `text`
    photo_urls: list[str]  # the photos to fetch for the judge, at most 40
    # What it read of the hunt's places, [{"id", "km"}] in their order of importance: each verdict on it carries this
    # (the site's verdicts.places). Never where a place is.
    places: list[dict] = field(default_factory=list)
    material: bool = False   # A settlement that changes what a judge weighs.

    # Photo numbers for the judge’s copy of a reading. They stay out of the stored text
    # so a change of numbering alone leaves the verdict in place.
    numbers: dict | None = None

    @property
    def from_reading(self) -> bool:
        """Whether its assessor reads what the photos show, and opens none."""
        return self.doc["v"] == READING_INPUT


def canonical(doc) -> str:
    return json.dumps(doc, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def input_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:32]


def _form(data: dict) -> dict:
    """Only the boxes filled in, including a ground floor (0) and an explicit no."""
    form = {}
    for name in FORM:
        value = data.get(name)
        if name.endswith("_faces"):
            value = SIDES.get(value)
        if value not in (None, ""):
            form[name] = value
    return form


def build_input(home: dict, h: Hunt, plain: bool = False) -> Input:
    """From one home as GET /api/state?kind=home returns it, for one hunt: its nearest station is
    among the hunt's, its answers and notes are the hunt's (the site gives no other). Who gave each
    answer is named once the hunt has two people or more, helpers and former members counted, and
    notes come only when the hunt has one on the home: so a hunt of one person, without a note, gives the input
    it gave when there was one hunt. Someone in no member list is "someone".

    Where it is takes one of two shapes. A hunt from before places
    (hunt_places.from_before: its first-added place all stations, its second cities' centres) reads
    `around` as before places, byte for byte, its stations the first-added place's; any other reads
    its own places by name and km (_around_places), and says so with `v` 3."""
    prop = home["property"]
    listings = home.get("listings") or []
    live = [l for l in listings if not l.get("gone")] or listings  # a gone ad speaks only when all are gone
    datas = [(l, l.get("data") or {}) for l in live]

    facts: dict = {"status": prop.get("status")}
    count = None if plain else _settled(prop, listings)
    plain, count = count is None, count or {"facts": {}, "settled": []}
    for name in FACTS:
        facts[name] = _merge(name, datas, prop) if plain else count["facts"].get(name, prop.get(name) if name in ROW_FACTS else None)
    if facts["region"] is None and isinstance(facts["postcode"], str):
        facts["region"] = region_of(facts["postcode"])
    facts["sources"] = sorted({l["source"] for l in live})
    alone = {**facts, "price": count["alone"]} if count.get("alone") else facts  # Price per m² excludes extras.

    if hunt_places.from_before(h.places):
        stations_place, centres_place = hunt_places.by_added(h.places)
        around = _around(prop, datas, alone, tuple((name or "", lat, lon) for name, lat, lon, _ in stations_place.points),
                         _cities(centres_place))
        version = INPUT_VERSION
        read = [{"id": p.id, "km": around["station_km"] if p is stations_place else around["centre_km"]} for p in h.places]
    else:
        around, read = _around_places(prop, datas, alone, h.places)
        version = PLACES_INPUT

    doc = {
        "v": version,
        "id": prop["id"],
        "home": facts,
        "listings": [{
            "source": l["source"], "key": l["key"], "url": l.get("url"), "detail": d.get("detail"),
            "price": l.get("price", d.get("price")), "status": l.get("status", d.get("status")), "gone": bool(l.get("gone")),
            "published": d.get("published"), "description": d.get("description"),
            **({"form": form} if (form := _form(d)) else {}),
            "photos": len(d.get("photos") or []), "photo_urls": list(d.get("photos") or []),
        } for l in listings for d in [l.get("data") or {}]],
        "history": [{"at": _day(e["at"]), "kind": e["kind"], "old": e.get("old"), "new": e.get("new"),
                     "listing": e.get("listing_key") or None} for e in home.get("history") or []],
        "around": around,
        "answers": [{"at": _day(a["at"]), "thumb": a.get("thumb"), "reason": a.get("reason"), "because": a.get("because"),
                     **({"by": _who(h, a.get("by"))} if len(h.members) > 1 else {})}
                    for a in home.get("answers") or []],
    }
    if count["settled"]:
        doc["settled"] = count["settled"]
    if home.get("notes"):
        doc["notes"] = [{"at": _day(n.get("at")), "by": _who(h, n.get("by")), "text": n.get("text")} for n in home["notes"]]
    text = canonical(doc)
    return Input(doc, text, input_hash(text), photo_urls(home), read, material=count.get("material", False))


def _by_reading(home: dict, today: Input) -> Input | None:
    """The home as its assessor judges it from its reading: today's facts and words, and what its photos show in place of where they are.
    None with the switch off, with no reading, and while an ad has photos nobody read: such a home is judged as before. No link is in it,
    neither a photo's nor the ad's own, nor how many photos an ad has: none of them says anything of the home that the reading does not."""
    read = home.get("reading")
    if not FROM_READING or not read or not judge_reading.covers(read, home.get("listings") or []):
        return None
    doc = {**today.doc, "v": READING_INPUT, "reading": judge_reading.told(read["reading"]),
           "listings": [{k: v for k, v in l.items() if k not in ("url", "photos", "photo_urls")} for l in today.doc["listings"]]}
    text = canonical(doc)
    return Input(doc, text, input_hash(text), today.photo_urls, today.places,
                 numbers=judge_reading.numbers(read["reading"]), material=today.material)


def _settled(prop: dict, listings: list[dict]) -> dict | None:
    """Fall back to the facts by source if the ads cannot be settled."""
    live = [l for l in listings if not l.get("gone")] or listings
    try:
        return settle_facts(prop, listings, _scale(prop, [(l, l.get("data") or {}) for l in live]))
    except (ArithmeticError, AttributeError, LookupError, TypeError, ValueError):
        return None


def _scale(prop: dict, datas: list) -> tuple | None:
    """The energy scale of the region a home is in, by its own postcode, else by its ads'."""
    return ENERGY_SCALES.get(next((r for pc in (prop.get("postcode"), *(d.get("postcode") for _, d in datas)) if (r := region_of(pc))), None))


def _without_form(inp: Input) -> Input:
    """The same input as it was before each ad carried its form."""
    doc = {**inp.doc, "listings": [{k: v for k, v in ad.items() if k != "form"} for ad in inp.doc["listings"]]}
    text = canonical(doc)
    return replace(inp, doc=doc, text=text, hash=input_hash(text))


def inputs(home: dict, h: Hunt) -> list[Input]:
    """What the home gives its judges now, the one to judge it on first: its reading where it has one (FROM_READING), then today's input. A
    verdict given on either stands (`judged_on`). So a home judged on its photos is not judged a second time because its reading came, and one
    judged from its reading is judged again when that says something else, and not when a portal moves its photos. A home that stands as an
    opportunity, or that a final call has looked at, is judged on its photos as before: the judge of a reading loses some opportunities
    in its test, and one that was shown as such is not lost that way.

    Where code settled nothing that weighs, a verdict given on the same facts told by source stands too (`build_input` plain): an address written two ways is no reason to
    judge a home again. Where it did, the judge had not been told what to count on, and the home is judged again.
    For each of these inputs a verdict given without the ads' forms stands too. A new judgement gets them."""
    today = build_input(home, h)
    before = [] if today.material else [build_input(home, h, plain=True)]
    each = [i for t in (today, *before) for i in (_by_reading(home, t), t) if i is not None]
    if any(i.from_reading for i in each):
        v = home.get("verdict") or {}
        photos_first = v.get("tier") == "opportunity" or v.get("stage") == "final"
        each.sort(key=lambda i: i.from_reading if photos_first else not i.from_reading)
    each = list({i.hash: i for i in each}.values())
    if any("form" in ad for ad in today.doc["listings"]):
        each += [_without_form(i) for i in each]
    return each


def given_on(home: dict, h: Hunt, judged: str | None) -> Input:
    """The one of its inputs that `judged` is the hash of, else the one to judge it on: a final call goes with its assessor's."""
    now = inputs(home, h)
    return next((i for i in now if i.hash == judged), now[0])


KM_APART = 0.1   # two distances rounded to 0,1 km that are one distance, its pin moved within a building or a street


def judged_on(home: dict, h: Hunt, read_input: Callable | None = None) -> bool:
    """Whether the home's verdict stands on an input the home gives now (`inputs`), or on one that differs from it
    only in how far the home is from the hunt's places, by 0,1 km at most, or that says nothing no judge has
    read (`_all_read`, for which `read_input(hash)` gives a judged input's text). A home takes the official
    register's point for its pin once the register knows its address (house/addresses.py), most often a few
    metres from the portal's: some judged homes then read another distance, most of them by that 0,1
    and a day has room for few judgements. What the verdict read is kept beside it
    (`Input.places`); with none kept, the hash alone says."""
    verdict = home.get("verdict") or {}
    each = inputs(home, h)
    if any(verdict.get("input_hash") == now.hash or _by_rounding(verdict, now, h) for now in each):
        return True
    if not verdict.get("input_hash") or read_input is None:
        return False
    if (verdict.get("tier") == "opportunity" or verdict.get("stage") == "final") and (reads := [i for i in each if i.from_reading]):
        was = json.loads(read_input(verdict["input_hash"]) or "{}")      # its reading put otherwise, and no fact: no news of a home that stands so
        if was.get("v") == READING_INPUT and any({**was, "reading": None} == json.loads(canonical({**now.doc, "reading": None})) for now in reads):
            return True
    return any(_all_read(home, now, read_input) for now in each)


def _by_rounding(verdict: dict, now: Input, h: Hunt) -> bool:
    """`judged_on`, for the distances alone."""
    read = verdict.get("places")
    was = {p.get("id"): p.get("km") for p in read if isinstance(p, dict)} if isinstance(read, list) else {}
    then = {}
    for p in now.places:
        new, old = p["km"], was.get(p["id"], p["km"])
        if not _near(new, old):
            return False
        then[p["id"]] = None if old is None else float(old)     # 1.0 comes back from the site as 1
    if then == {p["id"]: p["km"] for p in now.places}:
        return False                                            # the distances are the same: something else moved
    around = dict(now.doc["around"])
    if "places" in around:
        around["places"] = [{**row, "km": then[p.id]} for row, p in zip(around["places"], hunt_places.by_added(h.places))]
    else:
        stations, centres = hunt_places.by_added(h.places)
        around.update(station_km=then[stations.id], centre_km=then[centres.id])
    return input_hash(canonical({**now.doc, "around": around})) == verdict.get("input_hash")


def _near(x: float | None, y: float | None) -> bool:
    return x is None and y is None or None not in (x, y) and abs(x - y) <= KM_APART + 0.01


MOST_PARTS = 6                                                    # homes one home was made of, that are looked at
# An address as it is written: with a pin, `around` says where that is. Agencies post one home under two postcodes.
SPELT = frozenset({"street", "number", "box", "postcode", "region"})


def _all_read(home: dict, now: Input, read_input: Callable) -> bool:
    """Whether judges have read all there is of the home, in one reading or in several that agree. Two ads
    judged as two homes, and joined since, are one home both of whose halves were read: a third reading would say
    what a second reading of one input does (site/worker/joins.ts STANDS has the numbers). So its verdict stands
    while the ads of it are the very ads in the inputs its verdicts were given on, word for word but for links their
    portal moved (`_relinked`), none more and none less (one taken out of the home leaves a verdict given on both);
    no event, answer or note is in none of them; each fact, with every value its ads give it now, was before one
    judge at once, and what the standing verdict was given on is still said; and it stands where one of them had it
    (0,1 km). And while the others call it the same tier, and are no older judge's whose verdict a new judge is to
    give anew (`_worth`), nor the screen's, which saw no photo: else a judge is to read the whole."""
    verdict = home["verdict"]
    others = home.get("judged") or []
    docs = {}

    def doc_of(judged: str) -> dict | None:
        if judged not in docs:
            text = read_input(judged)
            doc = json.loads(text) if text else None
            docs[judged] = _relinked(doc, now.doc) if isinstance(doc, dict) and doc.get("v") == now.doc["v"] else None
        return docs[judged]

    own = doc_of(verdict["input_hash"])
    if own is None:
        return False
    if _covered(now.doc, [own]):
        return True
    if not others or len(others) >= MOST_PARTS or any(
            o.get("tier") != verdict.get("tier") or (o.get("judge_version") != verdict.get("judge_version") and _worth(o) is not None) for o in others):
        return False
    parts = [own, *(doc_of(o.get("input_hash")) for o in others)]
    return None not in parts and _covered(now.doc, parts)


def _relinked(doc: dict, now: dict) -> dict:
    """What a judge read, under the links its ads have now. An ad's own link says nothing of the home. Its photos' links count as moved, not
    changed, when none stands on a host it stood on and there are as many as before: then it is the portal that moved. New names came with the
    new host, so no link says that it is the same photo; that the ad is word for word the same otherwise does, and `_covered` asks for that.
    One site moved all of its at once, and wherever an old and a new photo could be compared they were one picture.
    An input with a reading holds no link."""
    if now["v"] == READING_INPUT:
        return doc
    links = {l.get("key"): l for l in now["listings"]}

    def moved(l: dict) -> dict:
        new = links.get(l.get("key"))
        if new is None:
            return l
        old, photos = l.get("photo_urls") or [], new["photo_urls"]
        return {**l, "url": new["url"], **({"photo_urls": photos} if len(old) == len(photos) and _hosts(old).isdisjoint(_hosts(photos)) else {})}

    return {**doc, "listings": [moved(l) for l in doc.get("listings") or []]}


def _hosts(urls: list) -> set[str]:
    return {urlsplit(u).netloc for u in urls}


def _covered(now: dict, docs: list[dict]) -> bool:
    """Whether `now` says nothing that `docs`, the first the standing verdict's, do not (`_all_read`)."""
    def said(rows) -> set[str]:
        return {canonical(r) for r in rows or []}

    def every(part: str) -> set[str]:
        return set().union(*(said(d.get(part)) for d in docs))

    ads = {l.get("key") for l in now["listings"]}
    if ads != {l.get("key") for d in docs for l in d.get("listings") or []} or not said(now["listings"]) <= every("listings"):
        return False
    if not said(now["history"]) <= every("history") or any(said(now.get(part)) != every(part) for part in ("answers", "notes")):
        return False
    if any(d.get("reading") != now.get("reading") for d in docs):    # what the photos show, where a judge was told it: each was told all of it
        return False
    placed = _known(now["around"])
    facts = [d.get("home") or {} for d in docs]
    for name, value in now["home"].items():
        if name == "sources" or (placed and name in SPELT):
            continue
        values = _values(value)
        if not _values(facts[0].get(name)) <= values or not any(values <= _values(f.get(name)) for f in facts):
            return False
    return any(_same_place(now["around"], d.get("around") or {}) for d in docs)


def _known(around: dict) -> bool:
    """Whether the input says how far the home is from anything: it has a pin."""
    kms = [p.get("km") for p in around["places"]] if around.get("places") else [around.get("centre_km"), around.get("station_km")]
    return any(k is not None for k in kms)


def _values(fact) -> set:
    """What a fact says: the one value, or each by its source where the ads disagree."""
    return {canonical(_same(v)) for v in (fact.values() if isinstance(fact, dict) else [fact]) if v is not None}


def _same_place(a: dict, b: dict) -> bool:
    if "places" in a or "places" in b:
        x, y = a.get("places") or [], b.get("places") or []
        return len(x) == len(y) and all((p.get("name"), p.get("nearest")) == (q.get("name"), q.get("nearest")) and _near(p.get("km"), q.get("km")) for p, q in zip(x, y))
    return all(a.get(k) == b.get(k) for k in ("city", "station")) and all(_near(a.get(k), b.get(k)) for k in ("centre_km", "station_km"))


def _who(h: Hunt, person: str | None) -> str:
    return next((m.name for m in h.members if m.id == person), "someone")


def energy_scale(region) -> str:
    """The energy label's bands in the home's region, in words; both regions' where it is not known or its ads disagree. An ad rounds its number,
    so one beside a limit is no fault of the ad: of the homes at 45 kWh/m² in Brussels most said A and some said B."""
    scales = [ENERGY_SCALES[region]] if isinstance(region, str) and region in ENERGY_SCALES else ENERGY_SCALES.values()
    said = [f"{name}: {', '.join(f'{letter} up to {top}' for letter, top in bands)}, {last} above {bands[-1][1]}" for name, bands, last in scales]
    return f"kWh/m² a year. {'. '.join(said)}. A number within 1 of a limit goes with either letter."


_NAMES_MORE = re.compile(r"\b(?:(?-i:VAT)|shell|btw|casco|h?tva\w?|gros[ -](?:œ|oe)uvre|mwst|mehrwertsteuer|ust|rohbau)\b|ruwbouw", re.I)
NOTHING_ADDED = "price: an ad mentions VAT or a shell. Nothing was added to the price for it. Check the wording to see what the buyer pays."


def for_judge(inp: Input, photos: dict | None) -> dict:
    """What the judge reads: the input, its region's energy scale, each ad's number, the local photo files, and how many could be read. With a reading, no
    photos, but the number of the photo a line tells of. The scale is here and not in `build_input` or config/context.md: it is the same for every home of
    a region, and there it would be a new input or a new judge, which sends homes back to be judged. The same goes for the VAT question and the ad numbers used for checks."""
    doc = {**inp.doc, "energy_scale": energy_scale(inp.doc["home"].get("region")), "listings": [{"ad": n, **l} for n, l in enumerate(inp.doc["listings"], 1)]}
    if any(isinstance(text := l.get("description"), str) and _NAMES_MORE.search(text) for l in doc["listings"]):
        doc["settled"] = [*doc.get("settled", []), NOTHING_ADDED]
    if any(vat.names(l.get("description")) for l in doc["listings"] if not l.get("gone")):
        doc["vat"] = vat.for_judge(settings.read().only_home)
    if inp.from_reading:
        if inp.numbers:
            doc["reading"] = {**doc["reading"], **{k: [f"photo {n}, {line}" for n, line in zip(inp.numbers[k], doc["reading"][k])] for k in ("outside", "flags")}}
        return doc
    photos = photos or {"files": [], "of": len(inp.photo_urls), "read": 0}
    return {**doc, "photos": list(photos["files"]), "photos_read": photo_note(photos["read"], photos["of"])}


def _merge(name: str, datas: list, prop: dict):
    """A stated value over none; when listings disagree, every value by its source."""
    stated = [(l["source"], l["key"], d.get(name)) for l, d in datas if d.get(name) not in (None, "")]
    if not stated:
        return prop.get(name) if name in ROW_FACTS else None
    if len({_same(v) for _, _, v in stated}) == 1:
        return stated[0][2]
    sources = [s for s, _, _ in stated]
    by = {}
    for source, key, value in stated:
        by[key if sources.count(source) > 1 else source] = value
    return by


def _same(v):
    return v.strip().casefold() if isinstance(v, str) else v


def _pin(prop: dict, datas: list) -> tuple:
    """Where a home is measured from: its own pin, else the first of its live ads' that has one; (None, None) with none."""
    lat, lon = prop.get("lat"), prop.get("lon")
    if lat is None or lon is None:
        lat, lon = next(((d["lat"], d["lon"]) for _, d in datas if d.get("lat") is not None and d.get("lon") is not None),
                        (None, None))
    return lat, lon


def _per_m2(facts: dict) -> int | None:
    price, area = facts.get("price"), facts.get("living_m2")
    return round(price / area) if isinstance(price, int) and isinstance(area, int) and area > 0 else None


def _around_places(prop: dict, datas: list, facts: dict, places: tuple[hunt_places.Place, ...]) -> tuple[dict, list[dict]]:
    """Where a home is, for any hunt but one from before places: its places in the order they were added, each its name and the
    home's km to it, rounded to 0,1 (None with no pin), and for a place of several locations the name of the nearest,
    when it has one; never where a place is. And what it read, [{"id", "km"}], in the order of importance."""
    lat, lon = _pin(prop, datas)
    measured = {}
    for p in places:
        d, nearest = hunt_places.km_to(p, lat, lon) if lat is not None and lon is not None else (None, None)
        measured[p.id] = (None if d is None else round(d, 1), nearest)
    rows = []
    for p in hunt_places.by_added(places):
        k, nearest = measured[p.id]
        rows.append({"name": p.name, "km": k, **({"nearest": nearest[0]} if len(p.points) > 1 and nearest and nearest[0] else {})})
    return {"places": rows, "price_per_m2": _per_m2(facts)}, [{"id": p.id, "km": measured[p.id][0]} for p in places]


def _cities(centres: hunt_places.Place) -> list[str]:
    """The cities of a hunt's Centre, in CITY_CENTRES' order: of two as near, the first."""
    at = {(lat, lon) for _, lat, lon, _ in centres.points}
    return [c for c, centre in CITY_CENTRES.items() if centre in at]


def _around(prop: dict, datas: list, facts: dict, stations: tuple[Station, ...], cities: list[str]) -> dict:
    lat, lon = _pin(prop, datas)
    per_m2 = _per_m2(facts)
    if lat is None or lon is None:
        return {"city": None, "centre_km": None, "station": None, "station_km": None, "price_per_m2": per_m2}
    city = min(cities, key=lambda c: km((lat, lon), CITY_CENTRES[c]))
    near = nearest_station(lat, lon, stations)
    return {"city": city, "centre_km": round(km((lat, lon), CITY_CENTRES[city]), 1),
            "station": near[0] if near else None, "station_km": round(near[1], 1) if near else None, "price_per_m2": per_m2}


def nearest_station(lat: float, lon: float, stations: tuple[Station, ...]) -> tuple[str, float] | None:
    """The nearest of a hunt's stations, and its straight-line km; the first listed of two as near.
    None for a hunt with no station."""
    return min(((name, km((lat, lon), (s_lat, s_lon))) for name, s_lat, s_lon in stations), key=lambda s: s[1], default=None)


def _day(ms) -> str | None:
    if not isinstance(ms, (int, float)):
        return None
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%d")


def on_the_scale(v: dict) -> dict:
    """An assessor's answer given from a reading, on the scale of the one that looks at the photos (READING_ADDS), and its tier by the score it then
    has, as .claude/agents/assessor.md has the two go together. A `no` stays a `no`, and nothing else becomes one: it says that a known value breaks a
    line of the hunt, and a scale knows nothing of that."""
    if not READING_ADDS:
        return v
    no = v["tier"] == "no"
    low, high = (0, 39) if no else (40, 100)
    score = max(low, min(high, int(v["score"]) + READING_ADDS))
    return {**v, "score": score, "tier": "no" if no else "opportunity" if score >= 75 else "maybe"}


# What an assessor says of a home beside its tier and its score, and a final call leaves as it is.
WORDS = ("why", "tradeoffs", "unknowns", "red_flags", "energy", "standout", "facts", "fit")


def assessors(verdict: dict | None) -> dict | None:
    """The assessor's whole answer behind a verdict that still waits for its final call, from what the site gives of it: its words as it wrote them
    (`raw`), and the tier and score that stand (`on_the_scale`). None where the site gives no whole one."""
    raw = (verdict or {}).get("raw")
    if not isinstance(raw, dict) or any(k not in raw for k in WORDS):
        return None
    return {**raw, "tier": verdict["tier"], "score": verdict["score"]}


def after_final(first: dict, own: dict) -> dict:
    """A home's verdict once its final call is made: what the assessor said of it, word for word, with the second judge's tier and score, and behind the
    assessor's things to check the ones it added. Its line stands in the place of the assessor's only where it lowers the home, since that line is then
    why. All that it wrote itself is kept beside it (`second`), which no page shows."""
    found = checks.joined(first.get("checks"), own.get("checks"))
    return {**first, "tier": own["tier"], "score": own["score"], "why": first["why"] if own["tier"] == first["tier"] else own["why"],
            **({"checks": found} if found or "checks" in first else {}), "second": own}


def photos_decide(v: dict) -> bool:
    """Whether an answer given from a reading, on the one scale, comes too near the opportunities to be kept (PHOTOS_DECIDE_FROM)."""
    return v["tier"] == "maybe" and v["score"] >= PHOTOS_DECIDE_FROM


# ---------------------------------------------------------------- what to judge now

@dataclass
class Queue:
    now: list[tuple[str, str]]  # (home, why): judge these, whatever their input says
    check: list[str]            # judged by this judge: only the home in full says whether its input changed
    waiting: int                # certain to be judged, but beyond the budget
    rest: list = field(default_factory=list)   # beyond the budget, in order: read when the hunt's lines leave homes out


@dataclass
class Item:
    id: str
    mode: str    # assess: from the start; final: the assessor's opportunity stands, only the final call is owed
    reason: str  # new, judge (another judge version), unsettled (an opportunity with no final), input (it changed), reading (`reread`)


@dataclass
class Plan:
    items: list[Item] = field(default_factory=list)
    homes: dict = field(default_factory=dict)  # id -> the home in full, for each item
    waiting: int = 0
    unchecked: int = 0
    error: object = None  # the site's Answer when a read failed
    drops: list = field(default_factory=list)  # (home, the home in full, what left it out): the hunt's lines, before any judge
    unsettled: int = 0    # opportunities whose final call waits for a later run


def _group(why: str, worth: int) -> int:
    """Which comes first: unsettled opportunities; then the homes an older judge called an
    opportunity, or whose opportunity its final call lowered (worth 0 and 1), since a new judge
    owes the hunt those before any never-judged home; then never-judged homes; then the rest of the
    re-judge, the maybes near the line and the homes an older screen left out."""
    if why == "unsettled":
        return 0
    if why == "judge" and worth <= 1:
        return 1
    return 2 if why == "new" else 3

# An opportunity scores 75 and up, and a small part of the maybes 65 or more.
# After a judge change a maybe this close to the opportunities is judged again; a lower one keeps
# its verdict until its input changes, so one edit of a guidance sends back a part of the homes, not every home.
REJUDGE_MAYBE_FROM = 65


def _worth(v: dict) -> int | None:
    """After a judge change, how soon a home is judged again, from its current verdict: 0 an
    opportunity, 1 one the final call lowered, 2 a maybe close to the opportunities (or one whose
    score the site did not send), 3 a home an older screener or older rules left out, which costs
    one line of text. None: the home keeps its verdict until its input changes."""
    if v.get("stage") == "screen":
        return 3
    if v.get("tier") == "opportunity":
        return 0
    if v.get("stage") == "final":
        return 1
    score = v.get("score")
    return 2 if not isinstance(score, (int, float)) or score >= REJUDGE_MAYBE_FROM else None


def _kept(v: dict) -> int:
    """How soon a home of the last group is read, from the verdict it keeps: 0 an
    opportunity, 1 one a final call lowered, 2 a maybe of REJUDGE_MAYBE_FROM or more (or with no score), 3 any
    other maybe, 4 the rest: a no, or a home left out at the screen."""
    if v.get("stage") == "screen":
        return 4
    if v.get("tier") == "opportunity":
        return 0
    if v.get("stage") == "final":
        return 1
    if v.get("tier") != "maybe":
        return 4
    score = v.get("score")
    return 2 if not isinstance(score, (int, float)) or score >= REJUDGE_MAYBE_FROM else 3


def queue(properties: list[dict], h: Hunt, judge_version: str, budget: int = 30, screens: tuple = (),
          postcodes: tuple = (), also: tuple = ()) -> Queue:
    """From one hunt's property list alone (each home with that hunt's verdict). Gone and merged
    homes are skipped. Unsettled opportunities come first (one final call each, and the phone waits
    on them), then the homes another judge called an opportunity or lowered from one, then homes
    never judged, then the rest of the homes judged by another judge (`_group`), each by what it is
    worth (`_worth`); within each, in `priority`'s order: rings round the hunt's ride to the train
    and its price centre. A maybe below REJUDGE_MAYBE_FROM
    from another judge is checked like a current verdict: judged again only when its input
    changed. A home left out at the screen stands while the screener or the rules that left it out
    (`screens`, their versions) are the current ones. With `postcodes` (each a postcode or its
    first digits), only the homes whose postcode starts with one of them: the rest are not this
    run's, and wait for a later one. Only the homes inside the hunt's own search are its (a field not
    known leaves none out): another hunt's homes, and a home it answered outside its search, are not
    judged for it. A home past one of its places' limits is outside its search too,
    by its own pin, as the site's lists read it: one with no pin of its own, or pinned by an
    ad alone, is never left out by a limit. The last group, judged by this judge and read only to see
    whether its input changed, goes by what it is worth (`_kept`), then by the rings. `also`: the versions
    of the hunt's judge beside `judge_version`: the one of the homes judged from their reading (FROM_READING), and those of the judges before whose verdicts stand (`standing`)."""
    certain, check = [], []
    for p in properties:
        if p.get("merged_into") or p.get("status") in ("gone", "under_option"):   # under option: not worth a judge
            continue
        if h.scope is not None and not scope.within(p, h.scope):
            continue
        if hunt_places.outside(p, h.places):
            continue
        if postcodes and not str(p.get("postcode") or "").startswith(tuple(postcodes)):
            continue
        v = p.get("verdict")
        if v is None:
            certain.append((p, "new", 0))
        elif v.get("stage") == "screen":
            if v.get("judge_version") in screens:
                check.append(p)
            else:
                certain.append((p, "judge", _worth(v)))
        elif v.get("judge_version") not in (judge_version, *also):
            worth = _worth(v)
            if worth is None:
                check.append(p)
            else:
                certain.append((p, "judge", worth))
        elif v.get("stage") == "assess" and v.get("tier") == "opportunity":
            certain.append((p, "unsettled", 0))
        else:
            check.append(p)
    rank = priority(properties, h)
    certain.sort(key=lambda c: (_group(c[1], c[2]), c[2], *rank(c[0])))
    check.sort(key=lambda p: (_kept(p["verdict"]), *rank(p)))
    ordered = [(p["id"], why) for p, why, _ in certain]
    return Queue(ordered[:budget], [p["id"] for p in check], max(0, len(ordered) - budget), ordered[budget:])


def priority(properties: list[dict], h: Hunt) -> Callable[[dict], tuple]:
    """The order a hunt's homes are judged in, from the property list alone:
    location first, as it is easy to compute and well defined, and the price spiraling out from
    a centre, the two combined; each hunt sets its own centre and weight. A
    home's distance is the straight line from (0 km, h.price_centre) to (its km to the hunt's first
    place in the order of importance, its price), a kilometre weighing as much as h.price_per_km:
    rings round the centre, judged from the inside out, in whole units. Where the first place is
    Station, the km is the ride to the nearest station, as before places; a reorder
    reorders the queue and moves no input. A home whose place or price is
    not known takes the middle ride or price of the homes in its postcode where it is known; with
    no such neighbour it comes after every other. Within the same ring, the larger home first,
    for a home to keep for years; an unknown size after the known ones; then the nearer; then
    by id."""
    first = h.places[0] if h.places else None
    rides: dict = {}
    prices: dict = {}
    for p in properties:
        r, price = _ride(p, first), p.get("price")
        if r != math.inf and p.get("postcode"):
            rides.setdefault(p["postcode"], []).append(r)
        if isinstance(price, (int, float)) and price > 0 and p.get("postcode"):
            prices.setdefault(p["postcode"], []).append(price)
    ride_of = {pc: statistics.median(v) for pc, v in rides.items()}
    price_of = {pc: statistics.median(v) for pc, v in prices.items()}

    def key(p: dict) -> tuple:
        r, price = _ride(p, first), p.get("price")
        if r == math.inf:
            r = ride_of.get(p.get("postcode"), math.inf)
        if not (isinstance(price, (int, float)) and price > 0):
            price = price_of.get(p.get("postcode"))
        d = math.hypot(r, (price - h.price_centre) / h.price_per_km) if r != math.inf and price is not None else math.inf
        m2 = p.get("living_m2")
        return (math.floor(d) if d != math.inf else math.inf,
                -m2 if isinstance(m2, (int, float)) and m2 > 0 else math.inf, d, p["id"])
    return key


def _ride(p: dict, place: hunt_places.Place | None) -> float:
    """A home's km to a place, by its own pin: none with no pin, or no place."""
    if place is None or p.get("lat") is None or p.get("lon") is None:
        return math.inf
    return hunt_places.km_to(place, p["lat"], p["lon"])[0]


def settle(q: Queue, read_home: Callable, h: Hunt, budget: int = 30, finals: int = 5,
           prefilter: Callable | None = None, read_input: Callable | None = None, reread: frozenset = frozenset()) -> Plan:
    """Read the homes the queue names, in order, each once, until the budget of assessments is
    full; a home read is kept for its judge. Every unsettled opportunity is read: whose input is
    unchanged owes only its final call, and the best `finals` of them by assessor score get it,
    the rest wait without taking the budget; whose input changed is assessed again, first, and so is
    one of which the site gives no whole verdict (`assessors`), for a final call only checks one. A
    home `prefilter` leaves out (the hunt's lines, before any judge) is a drop and takes no budget. A
    home judged by this judge, or a maybe below the line from another, is judged again only when
    its input changed (`judged_on`); once the budget is full, the rest are not read. Of those whose
    input did not change, the ones in `reread` that have a reading are judged again from it, after
    every other, the best score first: a round started by hand asks for that (`photo_judged`)."""
    plan = Plan()
    best, again, fresh = [], [], []
    for home_id, why in q.now + q.rest:
        if why != "unsettled":
            fresh.append((home_id, why, None))
            continue
        home = _read(plan, read_home, home_id)
        if plan.error:
            return plan
        if home is None:
            continue
        if (home.get("verdict") or {}).get("input_hash") in {i.hash for i in inputs(home, h)} and assessors(home["verdict"]):
            best.append(((home.get("verdict") or {}).get("score") or 0, home_id, home))
        else:
            again.append((home_id, "input", home))
    best.sort(key=lambda b: (-b[0], b[1]))
    for _, home_id, home in best[:finals]:
        plan.items.append(Item(home_id, "final", "unsettled"))
        plan.homes[home_id] = home
    plan.unsettled = len(best) - len(best[:finals])

    assessing = 0
    todo = again + fresh
    for n, (home_id, why, home) in enumerate(todo):
        if assessing >= budget:
            plan.waiting = len(todo) - n
            break
        if home is None:
            home = _read(plan, read_home, home_id)
            if plan.error:
                return plan
            if home is None:
                continue
        assessing += _take(plan, home_id, why, home, prefilter)
    later = []
    for n, home_id in enumerate(q.check):
        if assessing >= budget:
            plan.unchecked = len(q.check) - n
            break
        home = _read(plan, read_home, home_id)
        if plan.error:
            return plan
        if home is None:
            continue
        if not judged_on(home, h, read_input):
            assessing += _take(plan, home_id, "input", home, prefilter)
        elif home_id in reread and inputs(home, h)[0].from_reading:
            later.append((home_id, home))
    later.sort(key=lambda x: -((x[1].get("verdict") or {}).get("score") or 0))   # of one score, in the queue's order
    for n, (home_id, home) in enumerate(later):
        if assessing >= budget:
            plan.waiting += len(later) - n
            break
        assessing += _take(plan, home_id, "reading", home, prefilter)
    return plan


def photo_judged(properties: list[dict], reading_version: str | None, before: tuple = ()) -> frozenset:
    """The homes whose verdict is an assessor's who looked at the photos. A final call's is not: it looks at them itself, whoever judged first."""
    return frozenset(p["id"] for p in properties if (v := p.get("verdict")) and v.get("stage") == "assess" and v.get("judge_version") not in (reading_version, *before))


def _take(plan: Plan, home_id: str, why: str, home: dict, prefilter: Callable | None) -> int:
    """A home to assess, unless the hunt's lines leave it out first. Answers how much budget it took."""
    drop = prefilter(home) if prefilter else None
    if drop is not None:
        plan.drops.append((home_id, home, drop))
        return 0
    plan.items.append(Item(home_id, "assess", why))
    plan.homes[home_id] = home
    return 1


def _read(plan: Plan, read_home: Callable, home_id: str):
    a = read_home(home_id)
    if a.ok:
        return a.data
    if a.outcome != "not_found":
        plan.error = a
    return None
