"""The house hunts, as the site lists them for the run (contract 2, `kind=hunts`): each with its
people, its guidance, its search and its numbers.

A hunt is read whole and checked field by field: a row the run cannot trust stops it with the
field's name, before anything is judged on it. A name reaches a judge's task and the run's own
lines, so a hunt's or a member's name is read only as the site's one rule writes it
(clean_name, site/worker/names.ts), never cleaned: the `by` a judge reads keeps its bytes."""

from __future__ import annotations

import dataclasses
import json
import re
import unicodedata
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from house import hunt_places, schema
from house.hunt_places import Place

if TYPE_CHECKING:
    from house.site import Site

Station = tuple[str, float, float]                 # name, latitude, longitude

# The floor every hunt starts at (schema/alert-rule.json): what reaches a phone is a final
# opportunity that scores its hunt's floor or more. Each hunt keeps its own (contract 2, numbers.alert_floor),
# which the eval alone reads (house/evals.py); an older site sends none, and its hunts read as this.
ALERT_FLOOR: int = json.loads((schema.ROOT / "schema" / "alert-rule.json").read_text(encoding="utf-8"))["floor"]

HUNT_ID = re.compile(r"h_[a-z0-9]{10}")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
HUNT_NAME = 9                                      # under 10 characters, as the database checks
PERSON_NAME = 30
_NAME_MARKS = frozenset(" &'’.,-")


def clean_name(raw: str, most: int) -> str | None:
    """The name as the site writes it (site/worker/names.ts cleanName), or None when the rule refuses
    it: NFC; spaces trimmed at both ends and each run of them made one, never any other white space;
    1 to `most` code points; each a letter or mark, a decimal digit, a space, or one of & ' ’ . , -
    Python 3.11's unicodedata is Unicode 14: a letter added since passes at the site, and the run
    leaves that hunt out, saying why."""
    s = re.sub(" {2,}", " ", unicodedata.normalize("NFC", raw).strip(" "))
    if not s or len(s) > most:
        return None
    for ch in s:
        cat = unicodedata.category(ch)
        if not (ch in _NAME_MARKS or cat[0] in "LM" or cat == "Nd"):
            return None
    return s


@dataclass(frozen=True)
class Member:
    id: str
    name: str
    for_them: bool
    removed: bool


@dataclass(frozen=True)
class Hunt:
    id: str
    name: str
    members: tuple[Member, ...]
    guidance_version: int
    guidance: str
    scope_version: int | None
    scope: dict | None
    stations: tuple[Station, ...]
    ride_km: float
    price_centre: int
    price_per_km: int
    share: int
    # Its places, in their order of importance, and the version of them the site sent; None
    # when the site sent none.
    places: tuple[Place, ...] = ()
    places_version: int | None = None
    # Its push floor: what the eval measures agreement by. No judge reads it (judge.build_input, judge_version).
    alert_floor: int = ALERT_FLOOR

    @property
    def people(self) -> tuple[str, ...]:
        """Whom the hunt is for: its members in it for themselves and not removed, by when they joined
        (the site lists them so). Not the owner helping in someone else's hunt."""
        return tuple(m.name for m in self.members if m.for_them and not m.removed)


def called(h: Hunt) -> str:
    """How a judge's task names the hunt, each name quoted: 'the house hunt "Mom & Dad" ("Mom" and
    "Dad")', or with three people '("A", "B" and "C")'; with nobody in it for themselves, the name
    alone. A task's words are in no judge_version (judge.py), so this judges nothing again."""
    people = [f'"{p}"' for p in h.people]
    who = f"{', '.join(people[:-1])} and {people[-1]}" if len(people) > 1 else "".join(people)
    return f'the house hunt "{h.name}"' + (f" ({who})" if who else "")


def to_state(h: Hunt) -> dict:
    """A hunt as the run keeps it in run.json (an entry of `st["hunts"]`), read once at its start."""
    return dataclasses.asdict(h)


def from_state(d: dict) -> Hunt:
    """The hunt a run kept: as it was read at the run's start, whatever the site says since. The
    entry may hold more than the hunt (what the run says of it); only the hunt's fields are read.
    One kept before places (an old run.json or eval/cases.json) says nothing of where the hunt looks,
    and is refused: read as a hunt with no places, its homes would be told of none. A field
    with a default reads as it when the copy is older than the field: one kept before floors has
    none, and reads at the one every hunt starts at."""
    fields = {f.name: d[f.name] if f.default is dataclasses.MISSING else d.get(f.name, f.default)
              for f in dataclasses.fields(Hunt) if f.name not in ("places", "places_version")}
    stations = tuple((s[0], float(s[1]), float(s[2])) for s in d["stations"])
    if d.get("places") is None:
        raise HuntError(f"hunt {d['id']} was kept before hunts had places: read it from the site again")
    places = tuple(Place(id=p["id"], name=p["name"], limit_km=None if p["limit_km"] is None else float(p["limit_km"]), added=p["added"],
                         points=tuple((q[0], float(q[1]), float(q[2]), q[3]) for q in p["points"])) for p in d["places"])
    return Hunt(**{**fields, "members": tuple(Member(**m) for m in d["members"]), "stations": stations,
                   "places": places, "places_version": d.get("places_version")})


class HuntError(Exception):
    """A hunt the run cannot read, or the read itself failing: said with the hunt and the field."""


@dataclass(frozen=True)
class Unreadable:
    """A row of kind=hunts the run cannot read: named as far as it can be (its id, if that is one;
    its name, if that is one, else its id), and why. The run leaves it out and judges the others."""
    id: str | None
    name: str
    why: str


def reserved(hs: list[Hunt], cap: int) -> list[int]:
    """What each hunt keeps of a run's cap (of assessments, or of final calls): its share of it, in
    whole homes, rounded down. What no hunt keeps goes to whichever hunt reaches it first."""
    return [cap * h.share // 100 for h in hs]


def _whole(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and v not in (float("inf"), float("-inf"))


def _name(v: Any, most: int) -> bool:
    """A hunt's or a member's name, only as the site writes it: the run never cleans one."""
    return isinstance(v, str) and clean_name(v, most) == v


def _station(v: Any) -> bool:
    """A station's name keeps its own rule: 1 to 40 characters, none a control character. Only the
    owner writes them, on The search."""
    return isinstance(v, str) and v.strip() != "" and len(v) <= 40 and not CONTROL.search(v)


PLACE_ID = re.compile(r"pl_[a-z]{6,8}")
MOST_PLACES = MOST_POINTS = 8
PLACE_NAME = 20


def _nth(n: int) -> str:
    """1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st (site/worker/lib/places.ts ordinal)."""
    return f"{n}{'th' if 11 <= n % 100 <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def _point(v: Any, anywhere: bool = False) -> hunt_places.Point | str:
    """A place's location as contract 2 sends it, or why the site would not keep it: a name of none or by the stations'
    rule, a latitude and a longitude in Belgium's box, each a number before any float(), and `from` station, centre or
    none. Its key, and any other key the run doesn't know, are ignored. `anywhere`: for a home outside Belgium, of which
    no site is told (house/my_home.py), its places may lie outside the box."""
    if not isinstance(v, dict):
        return "its location must be an object"
    name = v.get("name")
    if not (name is None or _station(name)):
        return "its location must have a name of 1 to 40 characters with no control character, or none"
    lat, lon = v.get("lat"), v.get("lon")
    if not (_number(lat) and _number(lon)):
        return "its location must have a latitude and a longitude"
    if not anywhere and not (49.4 <= lat <= 51.6 and 2.5 <= lon <= 6.5):
        return "its location is not in Belgium"
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return "its location must have a latitude of -90 to 90 and a longitude of -180 to 180"
    came = v.get("from")
    if came not in (None, "station", "centre"):
        return "its location's from must be station or centre"
    return (name, float(lat), float(lon), came)


def from_numbers(raw: Any, hunt: str, anywhere: bool = False) -> tuple[Place, ...]:
    """A hunt's places as contract 2 sends them (`numbers.places`), in their order of importance, held to the rules the
    site keeps them by (site/worker/numbers.ts cleanPlaces): at most 8; ids pl_ and 6 to 8 lowercase letters, none
    twice; names as the site writes them, 1 to 20, none twice in any case; a limit of none or 0,5 to 50 km in whole
    tenths; `added` a whole number from 1, none twice; 1 to 8 locations each. A key the run doesn't know is ignored.
    A place it can't keep makes the hunt unreadable (read_each): HuntError naming the hunt by its id and the place by
    its position, never its name or any value, which may be where someone lives."""
    if not (isinstance(raw, list) and len(raw) <= MOST_PLACES):
        raise HuntError(f"hunt {hunt}: numbers.places must be a list of at most {MOST_PLACES} places")
    out: list[Place] = []
    for i, p in enumerate(raw):
        the = f"hunt {hunt}: the {_nth(i + 1)} place"
        if not isinstance(p, dict):
            raise HuntError(f"{the} must be an object")
        pid, name, limit, added, points = p.get("id"), p.get("name"), p.get("limit_km"), p.get("added"), p.get("points")
        if not (isinstance(pid, str) and PLACE_ID.fullmatch(pid)):
            raise HuntError(f"{the}: its id must be pl_ and 6 to 8 lowercase letters")
        if any(q.id == pid for q in out):
            raise HuntError(f"{the}: its id is another place's too")
        if not _name(name, PLACE_NAME):
            raise HuntError(f"{the}: its name must be a name as the site writes it: 1 to {PLACE_NAME} letters, digits, spaces and & ' ’ . , -")
        if any(q.name.lower() == name.lower() for q in out):
            raise HuntError(f"{the}: its name is another place's too, ignoring case")
        if not (limit is None or (_number(limit) and 0.5 <= limit <= 50 and abs(limit * 10 - round(limit * 10)) < 1e-9)):
            raise HuntError(f"{the}: its limit must be none, or 0,5 to 50 km in whole tenths")
        if not (_whole(added) and added >= 1):
            raise HuntError(f"{the}: its added must be a whole number from 1")
        if any(q.added == added for q in out):
            raise HuntError(f"{the}: its added is another place's too")
        if not (isinstance(points, list) and 1 <= len(points) <= MOST_POINTS):
            raise HuntError(f"{the}: it must have 1 to {MOST_POINTS} locations")
        kept = [_point(q, anywhere) for q in points]
        why = next((k for k in kept if isinstance(k, str)), None)
        if why is not None:
            raise HuntError(f"{the}: {why}")
        out.append(Place(id=pid, name=name, limit_km=None if limit is None else float(limit), added=added, points=tuple(kept)))
    return tuple(out)


def from_row(row: dict) -> Hunt:
    """A row of `kind=hunts`, checked. Whole numbers stay whole; the ride limit and the coordinates
    are floats, so a hunt written 6 and one written 6.0 are the same hunt."""
    if not isinstance(row, dict):
        raise HuntError("a hunt must be an object")
    hid = row.get("id")
    if not isinstance(hid, str) or not HUNT_ID.fullmatch(hid):
        raise HuntError(f"a hunt's id must be h_ and 10 letters or digits, not {str(hid)[:40]!r}")

    def bad(field: str, why: str) -> HuntError:
        return HuntError(f"hunt {hid}: {field} {why}")

    if not _name(row.get("name"), HUNT_NAME):
        raise bad("name", f"must be a name as the site writes it: 1 to {HUNT_NAME} letters, digits, spaces and & ' ’ . , -")
    members = row.get("members")
    if not isinstance(members, list):
        raise bad("members", "must be a list")
    people = []
    for i, m in enumerate(members):
        if not (isinstance(m, dict) and isinstance(m.get("id"), str) and m["id"] and _name(m.get("name"), PERSON_NAME)
                and isinstance(m.get("for_them"), bool) and isinstance(m.get("removed"), bool)):
            raise bad(f"members[{i}]", f"must have an id, a name as the site writes it (1 to {PERSON_NAME} letters, digits, spaces and & ' ’ . , -), "
                                       "for_them and removed")
        people.append(Member(m["id"], m["name"], m["for_them"], m["removed"]))
    g = row.get("guidance")
    if not (isinstance(g, dict) and _whole(g.get("version")) and g["version"] >= 0 and isinstance(g.get("text"), str)):
        raise bad("guidance", "must have a whole version from 0 and its text")
    s = row.get("search")
    if s is not None and not (isinstance(s, dict) and _whole(s.get("version")) and s["version"] >= 1 and isinstance(s.get("scope"), dict)):
        raise bad("search", "must be null, or have a whole version from 1 and its scope")
    n = row.get("numbers")
    if not isinstance(n, dict):
        raise bad("numbers", "must be an object")
    stations = n.get("stations")
    if not isinstance(stations, list):
        raise bad("numbers.stations", "must be a list")
    where = []
    for i, st in enumerate(stations):
        if not (isinstance(st, dict) and _station(st.get("name")) and _number(st.get("lat")) and _number(st.get("lon"))):
            raise bad(f"numbers.stations[{i}]", "must have a name of 1 to 40 characters with no control character, a latitude and a longitude")
        where.append((st["name"], float(st["lat"]), float(st["lon"])))
    if not (_number(n.get("ride_km")) and n["ride_km"] > 0):
        raise bad("numbers.ride_km", "must be a number above 0")
    for field in ("price_centre", "price_per_km"):
        if not (_whole(n.get(field)) and n[field] > 0):
            raise bad(f"numbers.{field}", "must be a whole number of euros above 0")
    if not (_whole(n.get("share")) and 0 <= n["share"] <= 100):
        raise bad("numbers.share", "must be a whole percent, 0 to 100")
    # Its places when the site sends them (contract 2), [] for a hunt with none; none too from a
    # site that says nothing of places.
    if "places" in n:
        places = from_numbers(n["places"], hid)
        version = n.get("places_version")
        if not (_whole(version) and version >= 0):
            raise bad("numbers.places_version", "must be a whole number from 0")
    else:
        places, version = (), None
    # Its floor; an older site sends none, and the hunt reads as the one every hunt starts at. The
    # words name the field, never its value.
    floor = n.get("alert_floor", ALERT_FLOOR)
    if not (_whole(floor) and 0 <= floor <= 100):
        raise bad("numbers.alert_floor", "must be a whole number, 0 to 100")
    return Hunt(id=hid, name=row["name"], members=tuple(people), guidance_version=g["version"], guidance=g["text"],
                scope_version=None if s is None else s["version"], scope=None if s is None else s["scope"],
                stations=tuple(where), ride_km=float(n["ride_km"]), price_centre=n["price_centre"],
                price_per_km=n["price_per_km"], share=n["share"], places=places, places_version=version, alert_floor=floor)


def read_each(api: Site) -> list[Hunt | Unreadable]:
    """Every hunt the run's key may read, in the site's order (the oldest first): a row it cannot read
    is set aside with why, so that one hunt never stops another. HuntError when the read fails."""
    a = api.hunts()
    if not a.ok:
        raise HuntError(f"reading the hunts failed: {a}")
    if not isinstance(a.data, list):
        raise HuntError("reading the hunts failed: the site's answer holds no list of rows")
    out: list[Hunt | Unreadable] = []
    for r in a.data:
        try:
            out.append(from_row(r))
        except HuntError as e:
            row = r if isinstance(r, dict) else {}
            hid = row.get("id") if isinstance(row.get("id"), str) and HUNT_ID.fullmatch(row["id"]) else None
            # Named by its id: its name only when the rule passes it as written, never what it holds.
            out.append(Unreadable(hid, row["name"] if _name(row.get("name"), HUNT_NAME) else hid or "a hunt", str(e)))
    return out


def read(api: Site) -> list[Hunt]:
    """Every hunt the run's key may read, in the site's order: HuntError on the first it cannot read."""
    found = read_each(api)
    bad = next((h for h in found if isinstance(h, Unreadable)), None)
    if bad is not None:
        raise HuntError(bad.why)
    return found
