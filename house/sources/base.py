"""What every source shares: the search stub, the health record, the paced getter and the
helpers that pull data out of a page.

A source module has ``NAME``, ``search(cfg, get) -> [Stub]`` and ``detail(stub, get) -> Listing``.
One whose ads' own links carry the postcode also has ``link_postcode(url) -> str | None``: an ad
stored without its postcode is counted and read again by it (house/collect.py). One whose site has a
photo larger than its page names it has ``large(url) -> str``. One that reads mails and makes no
search has ``from_mail_dir(mail_dir, health, mails) -> [Listing]`` and neither ``search`` nor ``detail``.
"""

from __future__ import annotations

import gzip
import hashlib
import html as htmllib
import json
import random
import re
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping

from house import fetch

LISTED = "listed.json"   # in a directory of saved mails: which were listed and which are new; never a mail itself
BLOCKS = (fetch.CHALLENGE, fetch.FORBIDDEN, fetch.EGRESS_BLOCKED)


@dataclass
class Stub:
    """One row of a search result. ``row`` holds what the row already says, in Listing's names."""

    source: str
    source_id: str
    url: str
    row: dict = field(default_factory=dict)

    @property
    def key(self) -> str:
        return f"{self.source}:{self.source_id}"

    def row_hash(self) -> str:
        """Moves when the search row changed, which is when its listing page is read again."""
        return hashlib.sha256(json.dumps(self.row, sort_keys=True).encode()).hexdigest()[:16]


@dataclass
class Health:
    source: str
    requests: int = 0
    results: int = 0
    parse_failures: int = 0
    blocks: int = 0
    outcome: str = "ok"
    detail: str = ""
    seen: int = 0       # rows the searches returned, in scope or not
    read: int = 0       # listings read in full this run
    fill: dict = field(default_factory=dict)  # of those: the share stating each of listing.FILL_FIELDS
    # The gone rule (house/gone.py). None: not reported (a reader of mails, which has no search).
    cells: int | None = None     # the parts of the search, a postcode and a type each
    covered: int | None = None   # of those, the parts its searches read to the end by the portal's own count
    missed: int | None = None    # ads it holds that were absent from a search that read their part to the end
    checked: int | None = None   # listing pages read to see whether such an ad is gone
    gone: int | None = None      # of those, the ads their page said are gone


class SourceError(Exception):
    def __init__(self, outcome: str, detail: str, status: int | None = None):
        super().__init__(f"{outcome}: {detail}")
        self.outcome, self.detail, self.status = outcome, detail, status


class Getter:
    """Fetch one page at a time, politely: 3 to 6 seconds between requests to a source.

    Anything but an ``ok`` raises SourceError; nothing is retried.
    """

    def __init__(self, transport, health: Health, raw_dir: Path | None = None,
                 sleep=time.sleep, rng=random.random):
        self.transport, self.health, self.raw_dir = transport, health, raw_dir
        self._sleep, self._rng = sleep, rng
        self.last: tuple[str, str] | None = None  # the last page that answered: (url, body)
        # The parts of the search ("2800:house") the searches read to the end, by the portal's own
        # count of its results: what the source puts here is all a run may count an ad missed in.
        self.covered: set[str] = set()

    def __call__(self, url: str) -> str:
        if self.health.requests:
            self._sleep(3 + self._rng() * 3)
        self.health.requests += 1
        res = self.transport.fetch(url)
        if not res.ok:
            if res.outcome in BLOCKS:
                self.health.blocks += 1
            raise SourceError(res.outcome, res.detail or f"HTTP {res.status}", res.status)
        body = res.html or ""
        self.last = (url, body)
        if self.raw_dir is not None:
            self.raw_dir.mkdir(parents=True, exist_ok=True)
            name = hashlib.sha256(url.encode()).hexdigest()[:16] + ".html.gz"
            with gzip.open(self.raw_dir / name, "wt", encoding="utf-8") as f:
                f.write(body)
        return body


# ---------------------------------------------------------------- the towns, as a site spells them

def slug(name: str) -> str:
    """A town's name as most sites write one in an address: "Sint-Agatha-Berchem" is sint-agatha-berchem."""
    plain = unicodedata.normalize("NFKD", name.lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")


# ---------------------------------------------------------------- reading a page

_SCRIPT = re.compile(r"<script\b[^>]*>(.*?)</script>", re.S | re.I)


def json_ld(html: str) -> list:
    """Every JSON-LD block of the page, parsed. Matched on content, not on the type attribute:
    one site writes it as ``ld&#x2B;json``."""
    out: list = []
    for m in _SCRIPT.finditer(html):
        text = m.group(1).strip()
        if text.startswith(("{", "[")) and '"@context"' in text:
            try:
                block = json.loads(text)
            except ValueError:
                continue
            out.extend(block if isinstance(block, list) else [block])
    return out


def find_nodes(nodes, type_: str) -> list[dict]:
    """Every dict of that ``@type``, at any depth."""
    found: list[dict] = []

    def walk(o):
        if isinstance(o, dict):
            if o.get("@type") == type_:
                found.append(o)
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(nodes)
    return found


def script_json(html: str, script_id: str):
    """The JSON inside ``<script id="...">``."""
    m = re.search(r'<script\b[^>]*\bid="' + re.escape(script_id) + r'"[^>]*>(.*?)</script>',
                  html, re.S | re.I)
    if not m:
        raise SourceError(fetch.PARSE_ERROR, f"no <script id={script_id!r}> in the page")
    try:
        return json.loads(m.group(1))
    except ValueError as e:
        raise SourceError(fetch.PARSE_ERROR, f"<script id={script_id!r}> is not JSON: {e}") from e


def window_json(html: str, name: str) -> dict:
    """The object assigned in ``name = {...}``, e.g. ``window.classified``."""
    at = html.find(name)
    start = html.find("{", at) if at >= 0 else -1
    if start < 0:
        raise SourceError(fetch.PARSE_ERROR, f"no {name} in the page")
    try:
        return json.JSONDecoder().raw_decode(html[start:])[0]
    except ValueError as e:
        raise SourceError(fetch.PARSE_ERROR, f"{name} is not JSON: {e}") from e


_NUMBER = re.compile(r"\d{1,3}(?:[ .  ]\d{3})+|\d+")


def to_int(value) -> int | None:
    """350 000 €, 1.234 €, 247 kWh/m²/jaar, 60m², 475000.0 → the whole number; else None."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return round(value)
    m = _NUMBER.search(str(value))
    return int(re.sub(r"\D", "", m.group(0))) if m else None


def split_street(text: str | None) -> tuple[str | None, str | None]:
    """"Modelstraat  2" → ("Modelstraat", "2"). The last word is the number if it starts
    with a digit."""
    parts = (text or "").split()
    if not parts:
        return None, None
    if len(parts) > 1 and parts[-1][0].isdigit():
        return " ".join(parts[:-1]), parts[-1]
    return " ".join(parts), None


def clean(fragment: str) -> str:
    """Text of an HTML fragment: tags out, entities unescaped, whitespace collapsed."""
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


# ---------------------------------------------------------------- the outdoor space, in a Dutch table of facts

_SIDES = {"noord": "n", "noordoost": "ne", "oost": "e", "zuidoost": "se", "zuid": "s", "zuidwest": "sw", "west": "w", "noordwest": "nw"}


def outdoors(rows: Mapping[str, str]) -> dict:
    """What the rows of an ad's table (its exact labels, and their values) say of the outdoor space and of which way the home looks, in Listing's
    names. A terrace or garden with a size or a side is there, whether or not a row says so; without any row nothing is known. Several terraces
    stand in one value ("8 m²; 6 m²"): the largest is kept."""
    out: dict = {"balcony": _yes(rows.get("Balkon"))}
    for name, word in (("terrace", "terras"), ("garden", "tuin")):
        m2 = max(to_int(size) or 0 for size in (rows.get(f"Oppervlakte {word}") or "").split(";")) or None
        faces, said = _side(rows.get(f"Oriëntatie {word}")), _yes(rows.get(word.capitalize()))
        out |= {name: True if said is None and (m2 or faces) else said, f"{name}_m2": m2, f"{name}_faces": faces}
    for name, word in (("front", "voorgevel"), ("back", "achtergevel")):
        out[f"{name}_faces"] = _side(rows.get(f"Oriëntatie {word}") or rows.get(f"Oriëntatie van de {word}"))
    return out


def _yes(said: str | None) -> bool | None:
    return {"ja": True, "nee": False}.get((said or "").lower())


def _side(said: str | None) -> str | None:
    return _SIDES.get(re.sub(r"[\s-]+", "", said or "").lower())
