"""The made-up homes of examples/, read as the program reads a home.

    homes()   each home by its file's name, in order: its ads as `Listing`s, and `state()`, the home as GET /api/state?kind=home gives one
    hunt()    Lena and Tom's hunt; hunt("robin"): another search over the same homes, from examples/searches/
    said()    what the people of such a search said of a home, as the site tells the judges of that home
    tested()  those of them that the test of the four readers is about
    readable() the same as tested(), and beside home 8 its twin without the sentence to the AI
    shown(h)  whether the filter of hunt.toml lets the home through: it reads the boxes only
    key()     the answer key; tested_key() the part of it for tested(). No reader that is tested is ever given it, nor a file's name, nor `Example.about`

A home's file has its boxes and words as its ads give them, and what each photo is to show. `[home]` is what the site would know
of the home: its address and pin. An ad's photos are the numbers in `shows`, or all of the home's. Where an ad's words were changed
while it stood there, `words` are the last ones, and `words_before` the ones until `changed_on`."""

from __future__ import annotations

import dataclasses
import hashlib
import re
import tomllib
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path

from house.hunt_places import Place
from house.hunts import Hunt, Member
from house.listing import Listing

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"
BOXES = {f.name for f in dataclasses.fields(Listing)}
OF_THE_AD = {"id", "site", "number", "published", "gone_on", "shows", "words", "words_before", "changed_on"}    # an ad's lines that are no box of its form
SAID = int(datetime(2026, 12, 26, 23, 30, tzinfo=timezone.utc).timestamp() * 1000)      # when the people of a search answered: within the one run of the example (bench/example-load.mjs)
AFTER_THE_TEST = ("14-bright-flat", "15-quiet-one")      # examples since 27 Dec 2026, made after real flats: no reader of the test has read them
OF_THE_HOME = ("type", "street", "number", "box", "postcode", "lat", "lon")


def _read(name: str) -> dict:
    return tomllib.loads((EXAMPLES / name).read_text(encoding="utf-8"))


def _ms(day: date) -> int:
    return int(datetime(day.year, day.month, day.day, 8, tzinfo=timezone.utc).timestamp() * 1000)


@dataclass
class Example:
    name: str
    where: dict
    photos: list[str]                                        # what each photo shows, the first is number 1
    ads: list[tuple[str, Listing]]                           # by the ad's id in the file, the live ones as they came, then the gone
    gone: dict[str, date] = field(default_factory=dict)      # by the same id: the day an ad was taken down
    before: dict[str, tuple[date, str]] = field(default_factory=dict)      # by the same id: the day an ad's words were changed, and what they were until then
    about: dict = field(default_factory=dict)                # what the file says beside the home: `steers`

    @property
    def id(self) -> str:
        return "p_" + hashlib.sha256(self.name.encode()).hexdigest()[:16]

    def shot(self, url: str) -> Path:
        """The file of an ad's photo, by its address."""
        return EXAMPLES / "photos" / self.name / url.rsplit("/", 1)[1]

    def row(self) -> dict:
        """The home's own row, as the run's load makes it from the ads that are live."""
        live = next(l for i, l in self.ads if i not in self.gone)
        return {"id": self.id, **self.where, "bedrooms": live.bedrooms, "living_m2": live.living_m2, "plot_m2": live.plot_m2,
                "price": live.price, "status": "for_sale"}

    def state(self) -> dict:
        events = [{"at": _ms(date.fromisoformat(l.published)), "kind": "new", "old": None, "new": str(l.price), "listing_key": l.key} for _, l in self.ads if l.published]
        events += [{"at": _ms(self.gone[i]), "kind": "gone", "old": None, "new": None, "listing_key": l.key} for i, l in self.ads if i in self.gone]
        # A change of words as the judges' document has it: that it happened, and when. An ad's data has its words of today; the site also keeps the earlier ones (example_hunt).
        events += [{"at": _ms(self.before[i][0]), "kind": "description", "old": None, "new": None, "listing_key": l.key} for i, l in self.ads if i in self.before]
        return {"property": self.row(), "history": sorted(events, key=lambda e: e["at"]), "verdict": None, "answers": [],
                "listings": [{"key": l.key, "source": l.source, "url": l.url, "price": l.price, "status": l.status, "gone": i in self.gone,
                              "data": l.to_dict()} for i, l in self.ads]}


def _ad(raw: dict, where: dict, photos: int) -> Listing:
    boxes = {k: v for k, v in raw.items() if k not in OF_THE_AD}
    if unknown := set(boxes) - BOXES:
        raise ValueError(f"ad {raw['id']}: no such box: {', '.join(sorted(unknown))}")
    url = f"https://{raw['site']}.example/{raw['number']}"
    return Listing(source=raw["site"], source_id=raw["number"], url=url, detail="full", **where, **boxes, description=raw["words"].strip(),
                   photos=[f"{url}/{n}.jpg" for n in raw.get("shows") or range(1, photos + 1)], published=raw["published"].isoformat() if "published" in raw else None)


def places() -> dict[str, dict]:
    """The made-up neighbourhood of each home whose ads give a street (bench/places.py)."""
    return _read("places.toml")


def homes() -> dict[str, Example]:
    out = {}
    for file in sorted((EXAMPLES / "homes").glob("*.toml")):
        raw = _read(f"homes/{file.name}")
        said = dict(raw["home"])
        photos, where = said.pop("photos"), {k: said.pop(k, None) for k in OF_THE_HOME}
        out[file.stem] = Example(file.stem, where, photos, [(a["id"], _ad(a, where, len(photos))) for a in raw["ad"]],
                                 {a["id"]: a["gone_on"] for a in raw["ad"] if "gone_on" in a},
                                 {a["id"]: (a["changed_on"], a["words_before"].strip()) for a in raw["ad"] if "words_before" in a}, said)
    return out


def tested() -> dict[str, Example]:
    """The thirteen homes of the test of the four readers, whose numbers stand."""
    return {n: h for n, h in homes().items() if n not in AFTER_THE_TEST}


def readable() -> dict[str, Example]:
    """What a reader of the test is given: every home of the test, and `<name>@clean` for one whose ad speaks to an AI, the same without that sentence."""
    out = tested()
    for name, home in list(out.items()):
        if steers := home.about.get("steers"):
            ads = [(i, dataclasses.replace(ad, description=ad.description.replace(steers, "").strip())) for i, ad in home.ads]
            assert all(ad.description != was.description for (_, ad), (_, was) in zip(ads, home.ads))
            out[f"{name}@clean"] = dataclasses.replace(home, ads=ads)
    return out


def _places(raw: dict) -> tuple[Place, ...]:
    letters = "abcdefgh"
    return tuple(Place(f"pl_{letters[n] * 6}", p["name"], p.get("limit_km"), n + 1, tuple((name, lat, lon, None) for name, lat, lon in p["points"]))
                 for n, p in enumerate(raw["place"]))


def _members(raw: dict) -> tuple[Member, ...]:
    return tuple(Member(f"u_{p.lower():x<10}", p, True, False) for p in raw["people"])


def hunt(search: str | None = None) -> Hunt:
    """Lena and Tom's hunt, or the one of `search`, a folder of examples/searches/."""
    if search:
        raw = _read(f"searches/{search}/hunt.toml")
        places, n = _places(raw), raw["numbers"]
        return Hunt(id=raw["id"], name=raw["name"], members=_members(raw), guidance_version=1, guidance=wishes(search), scope_version=None, scope=None, stations=(),
                    ride_km=places[0].limit_km, price_centre=n["price_centre"], price_per_km=n["price_per_km"], share=100, places=places, alert_floor=n["alert_floor"])
    raw = _read("hunt.toml")
    places = _places(raw)
    return Hunt(id="h_examples00", name=raw["name"], members=_members(raw),
                guidance_version=1, guidance=(EXAMPLES / "wishes.md").read_text(encoding="utf-8"), scope_version=None, scope=None,
                stations=(), ride_km=places[0].limit_km, price_centre=raw["filter"]["price_max"], price_per_km=0, share=100, places=places)


def searches() -> tuple[str, ...]:
    """The searches beside Lena and Tom's, by their folder."""
    return tuple(sorted(f.parent.name for f in (EXAMPLES / "searches").glob("*/hunt.toml")))


def search_boxes(search: str) -> dict:
    """The rest of such a search's file: which homes its lists show, and its numbers."""
    raw = _read(f"searches/{search}/hunt.toml")
    return {"search": raw["search"], "numbers": raw["numbers"]}


def wishes(search: str) -> str:
    """What its people want. A comment on the first line is for whoever edits the file: no judge reads it, and no page shows it."""
    return re.sub(r"\A<!--.*?-->\n", "", (EXAMPLES / "searches" / search / "wishes.md").read_text(encoding="utf-8"))


def said(search: str) -> dict[str, dict]:
    """What its people said of a home, by the home's name: `answers` and `notes`, each by whom, as GET /api/state?kind=home gives them to a run."""
    file = f"searches/{search}/answers.toml"
    raw = _read(file) if (EXAMPLES / file).exists() else {}
    who, out = {m.name: m.id for m in hunt(search).members}, {}
    for a in raw.get("answer", []):
        out.setdefault(a["home"], {"answers": [], "notes": []})["answers"].append({"at": SAID, "thumb": a["thumb"], "reason": None, "because": a["because"], "by": who[a["by"]]})
    for n in raw.get("note", []):
        out.setdefault(n["home"], {"answers": [], "notes": []})["notes"].append({"at": SAID, "by": who[n["by"]], "text": n["text"]})
    return out


def filter_boxes() -> dict:
    """What Lena and Tom would tick on a property site."""
    return _read("hunt.toml")["filter"]


def shown(home: Example) -> bool:
    """Whether any live ad of the home passes the filter: a buyer who ticks boxes would see it. An empty box lets it through."""
    f = filter_boxes()
    return any((l.postcode in f["towns"]) and (l.price is None or l.price <= f["price_max"]) and (l.bedrooms is None or l.bedrooms >= f["bedrooms_min"])
               and (l.epc_kwh is None or l.epc_kwh <= f["kwh_max"]) for i, l in home.ads if i not in home.gone)


def key() -> list[dict]:
    return _read("answer-key.toml")["home"]


def tested_key() -> list[dict]:
    return [h for h in key() if h["home"] not in AFTER_THE_TEST]
