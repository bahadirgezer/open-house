"""The normalised listing every source is read into. Missing is None, never a guess."""

from __future__ import annotations

import dataclasses
import hashlib
import re
from dataclasses import dataclass, field

from house.price import READING, log_once, read_ad

# The facts a run counts: how many of the ads it read give each. It is a source's pulse: a parser
# whose page changed still parses, with these empty.
FILL_FIELDS = ("price", "postcode", "bedrooms", "living_m2", "epc_label", "lat", "photos", "description", "floor", "build_year", "condition")

# How much of an ad must change before the home is worth judging again.
PHOTO_SHARE = 0.25      # the photo count moves by more than this share of the larger count
SENTENCE_SHARE = 0.25   # more than this share of the description's sentences differ
# Words that change what an ad means while its status field stays "for sale". An ad that starts
# or stops using one is always worth another look, however little else changed.
STATUS_WORDS = ("verkocht", "vendu", "sold", "optie", "option", "compromis", "voorbehoud", "réserve",
                "opschortende", "suspensive")


def region_of(postcode: str | None) -> str | None:
    """Belgian region of a postcode: brussels, flanders or wallonia."""
    if not postcode or not postcode.isdigit():
        return None
    n = int(postcode)
    if 1000 <= n <= 1299:
        return "brussels"
    if 1300 <= n <= 1499 or 4000 <= n <= 7999:
        return "wallonia"
    if 1500 <= n <= 3999 or 8000 <= n <= 9999:
        return "flanders"
    return None


@dataclass
class Listing:
    source: str
    source_id: str
    url: str
    detail: str  # full | search | mail
    price: int | None = None
    type: str | None = None
    postcode: str | None = None
    street: str | None = None
    number: str | None = None
    box: str | None = None
    floor: int | None = None    # the floor a flat is on as its ad says it, 0 the ground
    lat: float | None = None
    lon: float | None = None
    bedrooms: int | None = None
    living_m2: int | None = None
    plot_m2: int | None = None
    # What the ad's own fields say of its outdoor space, beside its words: a side is n, ne, e, se, s, sw, w or nw.
    terrace: bool | None = None
    terrace_m2: int | None = None
    terrace_faces: str | None = None
    balcony: bool | None = None
    garden: bool | None = None
    garden_m2: int | None = None
    garden_faces: str | None = None
    front_faces: str | None = None
    back_faces: str | None = None
    epc_label: str | None = None
    epc_kwh: int | None = None
    epc_ref: str | None = None
    renovation_obligation: bool | None = None
    asbestos_cert: bool | None = None
    parking_indoor: int | None = None
    parking_outdoor: int | None = None
    garage_box: int | None = None
    flood_g: str | None = None
    flood_p: str | None = None
    flood_zone: str | None = None
    build_year: int | None = None
    condition: str | None = None
    description: str | None = None
    agency: str | None = None
    photos: list[str] = field(default_factory=list)
    published: str | None = None
    modified: str | None = None
    status: str = "for_sale"  # for_sale | under_option | sold

    @property
    def key(self) -> str:
        return f"{self.source}:{self.source_id}"

    @property
    def region(self) -> str | None:
        return region_of(self.postcode)

    def fingerprint(self) -> str:
        """What the ad says and shows, small enough to keep for every listing: the price, the
        status, how many photos, a short code per sentence of the description, and which of
        STATUS_WORDS it uses. Two of these are enough to say what changed (``material``),
        without the old text."""
        text = (self.description or "").lower()
        return "|".join(("f1", str(self.price), self.status, str(len(self.photos)),
                         ".".join(_sentence_codes(self.description)),
                         ",".join(str(i) for i, word in enumerate(STATUS_WORDS) if word in text)))

    def to_dict(self) -> dict:
        # parking_said: which place for a car the description names (house/parking.py), which the site's
        # Garage filter reads before the portal's figures.
        # Keep garage_said for sites still running the previous version.
        said, sold = read_ad(self.key, self.description, self.price)
        before = None if said is None else "no" if said["how"] == "none" else {"included": "yes", "extra": "extra"}[said["how"]] if said["kind"] == "closed" else None
        return {**dataclasses.asdict(self), "key": self.key, "region": self.region, "parking_said": said, "garage_said": before,
                "on_top": sold or None, "price_reading": READING}

    @classmethod
    def from_dict(cls, d: dict) -> Listing:
        names = {f.name for f in dataclasses.fields(cls)}
        return cls(**{k: v for k, v in d.items() if k in names})


def filled_in(l: Listing) -> Listing:
    """The ad without the zeros nobody filled in: a page writes 0 too for a price, a plot and an energy use it does not say. An energy use of 0 is true
    where the ad's own label is an A of any kind: others said 0 beside an E and a G."""
    if not isinstance(l.description, str | None):
        problem = f"{l.key}: expected text for the description, got {type(l.description).__name__}"
        log_once(problem)
        raise TypeError(problem)
    uses_none = str(l.epc_label or "").upper().startswith("A")
    return dataclasses.replace(l, price=l.price or None, plot_m2=l.plot_m2 or None, epc_kwh=l.epc_kwh if l.epc_kwh or uses_none else None)


def _sentence_codes(text: str | None) -> list[str]:
    """A three-character code per sentence, blind to case, punctuation and layout."""
    codes = []
    for sentence in re.split(r"[.!?\n\r]+", text or ""):
        plain = " ".join(re.sub(r"[^\w\s]", "", sentence.lower()).split())
        if len(plain) >= 3:
            codes.append(hashlib.sha1(plain.encode()).hexdigest()[:3])
    return codes


def wordless(fingerprint: str) -> bool:
    """Whether the ad had not one sentence when this was its fingerprint: no description, or a "-"."""
    parts = fingerprint.split("|")
    return len(parts) == 6 and not parts[4]


def material(old: str, new: str) -> list[str]:
    """What changed between two fingerprints enough to judge the home again, as event kinds:
    ``price``, ``status``, ``photos``, ``description``. Empty when nothing did. A fixed typo, a
    renamed image or one photo more is not a change; a fingerprint that cannot be read is.

    The description counts as changed when more than SENTENCE_SHARE of its sentences differ, when
    it gained a sentence outright (more new sentences than vanished ones: something was added,
    not reworded), or when it starts or stops using one of STATUS_WORDS."""
    if old == new:
        return []
    a, b = old.split("|"), new.split("|")
    if len(a) != 6 or len(b) != 6 or a[0] != "f1" or b[0] != "f1":
        return ["price", "status", "photos", "description"]
    changed = []
    if a[1] != b[1]:
        changed.append("price")
    if a[2] != b[2]:
        changed.append("status")
    before, after = int(a[3]), int(b[3])
    if (before == 0) != (after == 0) or abs(after - before) > PHOTO_SHARE * max(before, after):
        changed.append("photos")
    was, now = {c for c in a[4].split(".") if c}, {c for c in b[4].split(".") if c}
    longest = max(len(was), len(now))
    reworded = longest and 1 - len(was & now) / longest > SENTENCE_SHARE
    if reworded or len(now - was) > len(was - now) or a[5] != b[5]:
        changed.append("description")
    return changed
