"""Immovlan: path-form search pages and listing pages, both carrying JSON-LD.

Its llms.txt calls query parameters unstable, so the scope's filters are not put in the URL;
the coarse filter runs in collect.

One search a postcode and a type; any one place of a postcode, by its exact name, answers for the whole of it,
and a name it does not know is a 404: said, and passed over, so one town never ends the rest. One that ends on a short page, having listed as many results as
its own list says it holds (`numberOfItems`), is read to the end: the gone rule may count in it
(house/gone.py). An ad taken off Immovlan answers with a redirect to its town's search.
"""

from __future__ import annotations

import json
import re

from house import fetch, gone
from house.config import TOWNS, Search
from house.listing import Listing
from house.sources.base import (Getter, SourceError, Stub, clean, find_nodes, json_ld,
                                outdoors, slug, split_street, to_int)
from house.sun.said import floor_said, words

NAME = "immovlan"
BASE = "https://immovlan.be/nl"
COUNTS = True          # a search says how many homes it holds (house/collect.py)
PAGE_SIZE = 20
MAX_PAGES = 35         # 700 results a search (tests/test_immovlan.py)
WORD = {"house": "huis", "apartment": "appartement"}

# One Dutch name suffices, even where the postcode covers several villages.
TOWN = {pc: slug(town.name) for pc, town in TOWNS.items()}
TOWN.update({
    "2050": "antwerpen", "3384": "attenrode", "8640": "oostvleteren", "8647": "lo",
    "8920": "bikschote", "9042": "desteldonk", "9180": "moerbeke-waas", "9506": "grimminge",
    "9570": "deftinge", "9630": "beerlegem", "9636": "nederzwalm", "9667": "sint-maria-horebeke",
    "9690": "berchem", "9790": "elsegem",
})
_DETAIL_URL = re.compile(r"/detail/([a-z-]+)/te-koop/(\d{4})/")
_GRID = re.compile(r'v3-detail-grid-label">(.*?)</span>\s*<span class="v3-detail-grid-value">(.*?)</span>',
                   re.S)
# An ad under option says so on its page's title and on its card in a search, never in the page's data.
_BADGE = re.compile(r'class="v3-detail-status-badge\b[^"]*"[^>]*>\s*([^<]*)<')
_CARD = re.compile(r'<article\b[^>]*?data-url="([^"]+)"(.*?)</article>', re.S)
_RIBBON = re.compile(r"v3-search-card-ribbon-(option|sold)\b")     # sold: it leaves the ad in its search for weeks
_SAYS = {"option": "under_option", "sold": "sold"}
# The words that name the flat itself as the ground floor's. floor_said hears none where a garage or a cellar stands in the same sentence.
_GROUND_FLAT = re.compile(r"\b(?:gelijkvloerse?|ground[- ]floor) (?:appartement|apartment|flat|studio|duplex|loft)\b"
                          r"|\b(?:gelijkvloers(?:e verdieping)?|begane grond|rez[- ]de[- ]chauss[ée]e|ground[- ]floor) (?:van een|d['’]une?|of an?)\b", re.I)
_STOREY = re.compile(r"(\d{1,2})(?:ste|de|e)?(?: verdieping)?", re.I)
_GALLERY = re.compile(r"GALLERY_IMAGES\s*=\s*(\[.*?\]);", re.S)


def _searches(cfg: Search) -> list[tuple[str, str, str]]:
    return [(kind, area.postcode, f"{BASE}/vastgoed/{WORD[kind]}/te-koop/{area.postcode}-{TOWN.get(area.postcode) or slug(area.town)}")
            for area in cfg.areas for kind in ("house", "apartment") if kind in cfg.types]


def search_urls(cfg: Search) -> list[str]:
    return [url for _, _, url in _searches(cfg)]


def search(cfg: Search, get: Getter) -> list[Stub]:
    stubs: dict[str, Stub] = {}
    for kind, postcode, url in _searches(cfg):
        page, listed, holds = 1, 0, None
        while True:
            try:
                body = get(url if page == 1 else f"{url}?page={page}")
            except SourceError as e:
                if e.status != 404:
                    raise
                note = f"no search at {url.rsplit('/', 1)[1]}"
                if note not in get.health.detail:
                    get.health.detail = "; ".join(x for x in (get.health.detail, note) if x)
                break
            items, count = _items(body)
            holds = count if page == 1 else holds
            listed += sum(1 for item in items if _url(item))   # a row the reader cannot use is not one it read
            says = {url: _SAYS[m[1]] for url, card in _CARD.findall(body) if (m := _RIBBON.search(card))}
            for item in items:
                stub = _stub(item, kind, says)
                if stub:
                    stubs.setdefault(stub.source_id, stub)
            if len(items) < PAGE_SIZE:
                if holds is not None and listed >= holds:
                    get.covered.add(gone.cell(postcode, kind))   # its last page, by its own count
                break
            if page >= MAX_PAGES:
                note = f"stopped at page {MAX_PAGES} of {url}"   # each one: never only the last
                get.health.detail = "; ".join(x for x in (get.health.detail, note) if x)
                break
            page += 1
    return list(stubs.values())


def _items(body: str) -> tuple[list, int | None]:
    """A search page's results, and how many the search holds by its own list (None: not said)."""
    nodes = json_ld(body)
    if not find_nodes(nodes, "SearchResultsPage"):
        # No results is a results page with an empty list. This is neither.
        raise SourceError(fetch.PARSE_ERROR, "no search results data in the Immovlan page")
    lists = find_nodes(nodes, "ItemList")
    counts = [lst.get("numberOfItems") for lst in lists]
    count = counts[0] if len(counts) == 1 and isinstance(counts[0], int) and not isinstance(counts[0], bool) else None
    return [el for lst in lists for el in lst.get("itemListElement") or []], count


def _url(item: dict) -> str | None:
    return item.get("url") or (item.get("item") or {}).get("url")


def _stub(item: dict, kind: str, says: dict[str, str]) -> Stub | None:
    inner, url = item.get("item") or {}, _url(item)
    if not url or "/projectdetail/" in url:
        return None   # a new-build project: its units, and no listing of its own (Immoweb's groups alike)
    return Stub(NAME, url.rstrip("/").rsplit("/", 1)[-1].upper(), url, {
        "price": (inner.get("offers") or {}).get("price"),
        # The search's own type. The URL's word is a subtype (villa, herenhuis, …), and taking
        # it as the type dropped those homes at the coarse filter.
        "type": kind,
        "postcode": link_postcode(url),
        # Said only when it is: a row for sale stays the row it was, and its page is not read again for nothing.
        **({"status": says[url]} if url in says else {}),
    })


def link_postcode(url: str | None) -> str | None:
    """The postcode in the ad's own link (`/detail/appartement/te-koop/1040/etterbeek/…`). An ad that
    hides its address leaves the postcode out of the page's address too; its link still has it."""
    m = _DETAIL_URL.search(url or "")
    return m.group(2) if m else None


def detail(stub: Stub, get: Getter) -> Listing:
    body = get(stub.url)
    nodes = json_ld(body)
    if find_nodes(nodes, "SearchResultsPage"):
        # The ad's address now opens its town's search: the ad is gone, and the listings on that
        # page are other homes, never this one.
        raise SourceError(fetch.GONE, "the ad's address opens a search page")
    found = find_nodes(nodes, "RealEstateListing")
    if not found:
        raise SourceError(fetch.PARSE_ERROR, "no listing data in the Immovlan page")
    node = found[0]
    home = node.get("mainEntity") or {}
    address, geo = home.get("address") or {}, home.get("geo") or {}
    street, number = split_street(address.get("streetAddress"))
    grid = [(clean(label), clean(value)) for label, value in _GRID.findall(body)]
    rows = dict(reversed(grid))      # by the whole label: "Aantal verdiepingen" is another fact than the floor a flat is on

    def row(start: str) -> str | None:      # by its beginning: a label with a "?" beside it holds that one's explanation too
        return next((v for label, v in grid if label.startswith(start) and v), None)

    gallery = _GALLERY.search(body)
    try:
        photos = [p["url"] for p in json.loads(gallery.group(1)) if p.get("url")] if gallery else []
    except ValueError:
        photos = []
    return Listing(
        source=NAME, source_id=stub.source_id, url=stub.url, detail="full",
        price=(node.get("offers") or {}).get("price"),
        type=stub.row.get("type"),
        postcode=address.get("postalCode") or link_postcode(stub.url), street=street, number=number,
        floor=_floor(stub, rows.get("Verdieping van het appartement"), node.get("description")),
        lat=geo.get("latitude"), lon=geo.get("longitude"),
        bedrooms=home.get("numberOfBedrooms"),
        living_m2=to_int((home.get("floorSize") or {}).get("value")),
        plot_m2=to_int(row("Totale grondoppervlakte")), **outdoors(rows),
        epc_label=_property(home, "energyPerformanceCertificate"),
        agency=((node.get("offers") or {}).get("offeredBy") or {}).get("name"),
        epc_kwh=to_int(row("Specifiek primair energieverbruik")),
        epc_ref=row("EPC-referentie"),
        flood_g=row("G-score"), flood_p=row("P-Score"),
        build_year=_year(rows.get("Bouwjaar")), condition=rows.get("Staat van het zoekertje") or None,
        description=node.get("description"), published=node.get("datePosted"),
        photos=photos, status=_status(body),
    )


def _floor(stub: Stub, said: str | None, text: str | None) -> int | None:
    """The floor a flat is on: the whole number in its row, 0 the ground. A 0 may be a field nobody filled in, so it counts only where the ad's
    own words (`text`) put the flat there. Without a row, a flat that the portal files under "gelijkvloers" is on the ground, unless its words
    name another floor. "-1", a cellar's, two floors in one row and a word nobody knows are no floor, and a house has none."""
    if stub.row.get("type") == "house":
        return None
    if not said and "/detail/gelijkvloers/" in stub.url:
        return None if floor_said(words(text)) else 0
    if said and said.lower().startswith("gelijkvloers"):
        return 0                                       # in words, so somebody filled it in
    storey = _STOREY.fullmatch(said or "")
    floor = int(storey[1]) if storey else None
    return None if floor == 0 and not _on_the_ground(text) else floor


def _on_the_ground(text: str | None) -> bool:
    """Check that the ad puts the flat itself on the ground floor. A cellar, garage or shop there says nothing about the flat."""
    said = floor_said(words(text))
    return said == 0 or said is None and bool(_GROUND_FLAT.search(words(text)))


def _year(said: str | None) -> int | None:
    return int(said) if re.fullmatch(r"[12]\d{3}", said or "") else None


def _status(body: str) -> str:
    said = " ".join(_BADGE.findall(body)).lower()
    return "sold" if "verkocht" in said else "under_option" if "optie" in said else "for_sale"


def _property(home: dict, property_id: str) -> str | None:
    for item in home.get("additionalProperty") or []:
        if item.get("propertyID") == property_id and isinstance(item.get("value"), str):
            return item["value"] or None
    return None
