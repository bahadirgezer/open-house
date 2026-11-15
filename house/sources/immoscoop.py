"""Immoscoop: path-style search pages with a JSON-LD ItemList, listing pages with JSON-LD and a
<dt>/<dd> spec table.

Every page of a search, up to MAX_PAGES: 23 rows a page, and the page's own pager links the
next one as `&page=2`.

One search a village and a type, not a postcode: `2800-mechelen` holds none of Walem's homes, which
stand under `2800-walem`. Several villages in one address answer too, but by a
redirect to `/zoeken/query`, which its robots.txt asks robots to leave alone, so they are asked one by one.
A village it does not know is answered with the whole country's homes, so take care with the names below.

A page's record of its search has had two shapes, both read: `searchResponse`, with a page count, and `total`
with `summaries`. A source whose every search is without one is in trouble (`COUNTS`, house/collect.py).
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

from house import fetch, gone
from house.config import TOWNS, Search
from house.listing import Listing
from house.sources.base import (Getter, SourceError, Stub, clean, find_nodes, json_ld,
                                outdoors, slug, split_street, to_int)

NAME = "immoscoop"
BASE = "https://www.immoscoop.be"
WORD = {"house": "woonhuis", "apartment": "appartement"}

# The site's Dutch search has one address per village. The postcode map also
# names city quarters, which do not have a search of their own.
_MUNICIPALITY = {"1760", "1790", "2040", "2390", "3350", "3380", "3550", "3630", "3650", "8420"}
_SPELLING = {
    "lillo-fort": "lillo", "orsmaal": "orsmaal-gussenhoven", "gutschoven": "gutshoven",
    "roesbrugge-hamme": "roesbrugge-haringe", "nieuwkerke-waas": "nieuwkerken-waas",
    "sint-gillis-bij-dendermonde": "sint-gillis-dendermonde",
}
# The site also searches these names where no matching OpenStreetMap place
# was found inside the postcode. Haren and Kolmont each have two searches.
_ALSO = {
    "3470": "sint-margriete-houtem", "3700": "haren", "3840": "kolmont",
    "3870": "bovelingen", "8600": "driekapellen",
}
# Where the town itself has no search, use the villages instead.
_INSTEAD = {
    "2050": "antwerpen",
    "3384": "attenrode",
    "8640": "oostvleteren westvleteren woesten",
    "8647": "lo noordschote pollinkhove reninge",
    "8791": "beveren",
    "8920": "bikschote langemark poelkapelle",
    "9042": "desteldonk mendonk sint-kruis-winkel",
    "9112": "sinaai-waas",
    "9506": "grimminge idegem nieuwenhove schendelbeke smeerebbe-vloerzegem waarbeke zandbergen",
    "9570": "deftinge sint-maria-lierde",
    "9630": "beerlegem dikkele hundelgem meilegem munkzwalm paulatem roborst rozebeke sint-blasius-boekel sint-denijs-boekel sint-maria-latem",
    "9667": "sint-kornelis-horebeke sint-maria-horebeke",
    "9690": "berchem kwaremont ruien zulzeke",
    "9790": "elsegem moregem ooike petegem-aan-de-schelde wortegem",
}


def _places() -> dict[str, list[str]]:
    """Other localities ('o') and municipalities come from the same OpenStreetMap data as TOWNS."""
    path = Path(__file__).resolve().parents[2] / "site/postcodes/belgium-postcodes.topo.json"
    topo = json.loads(path.read_text(encoding="utf-8"))
    areas = {g["id"]: g["properties"] for g in topo["objects"]["postcodes"]["geometries"]}
    villages = json.loads(Path(__file__).with_name("villages.json").read_text(encoding="utf-8"))["villages"]
    places = {}
    for pc, town in TOWNS.items():
        area = areas[pc]
        names = {slug(town.name)}
        if pc >= "1300" and town.name != "Antwerpen" and pc != "8954":
            names.update(slug(n) for n in area.get("o", []))
        if pc in _MUNICIPALITY:
            names.add(slug(topo["municipalities"][area["m"]]["nl"]))
        # A boundary can name the municipality in parentheses, e.g. Ooike (Oudenaarde).
        names.update(slug(n.partition(" (")[0]) for n in villages.get(pc, []))
        if pc in _ALSO:
            names.add(_ALSO[pc])
        places[pc] = sorted(_SPELLING.get(n, n) for n in names)
    places.update({pc: names.split() for pc, names in _INSTEAD.items()})
    return places


PLACES = _places()

_LINK = re.compile(r"/te-koop/(\d{4})-")      # an ad's own link: /te-koop/2800-mechelen/1000001
_PAIRS = re.compile(r"<dt[^>]*>(.*?)</dt>\s*<dd[^>]*>(.*?)</dd>", re.S)
COUNTS = True   # a search says how many homes it holds (house/collect.py)
PAGE_SIZE = 23
MAX_PAGES = 15  # 345 homes a search; past that the health says how many were left (tests/test_immoscoop.py)
# The button an ad's page shows when the ad is offline: "immoscoOEPS, het lijkt erop dat dit pand
# niet meer beschikbaar is", and no listing data. A live ad's page never has it.
OFFLINE = "property-detail:button:offline-search"


def _searches(cfg: Search) -> list[tuple[str, str, str]]:
    query = "&".join(f"{name}={value}" for name, value in
                     (("price.max", cfg.price_max), ("bedrooms.min", cfg.bedrooms_min))   # its own names
                     if value is not None)
    return [(kind, area.postcode, f"{BASE}/zoeken/te-koop/{area.postcode}-{village}/{WORD[kind]}"
                   + (f"?{query}" if query else ""))
            for area in cfg.areas for kind in ("house", "apartment") if kind in cfg.types
            for village in PLACES.get(area.postcode) or [slug(area.town)]]


def search_urls(cfg: Search) -> list[str]:
    return [url for _, _, url in _searches(cfg)]


def _page(url: str, n: int) -> str:
    """Page n of a search, as the page's own pager links it."""
    return f"{url}{'&' if '?' in url else '?'}page={n}"


def search(cfg: Search, get: Getter) -> list[Stub]:
    """Every page of each search, up to MAX_PAGES. One read to its last page by its own record
    (`pageCount`), having listed as many results as the record says it holds (`total`), is read to
    the end, and a postcode and type whose every village was: the gone rule may count in it
    (house/gone.py)."""
    stubs: dict[str, Stub] = {}
    projects: set[str] = set()
    short: set[str] = set()     # the parts with a village not read to its end
    parts: set[str] = set()
    for kind, postcode, url in _searches(cfg):
        cell = gone.cell(postcode, kind)
        parts.add(cell)
        response, read = _read_page(get(url), kind, stubs, projects)
        pages = response.get("pageCount") or 1  # the first page's count is the one followed
        for n in range(2, min(pages, MAX_PAGES) + 1):
            read |= _read_page(get(_page(url, n)), kind, stubs, projects)[1]
        if pages > MAX_PAGES:  # stopped at the cap: say so, never silently
            note = f"read {MAX_PAGES} of {pages} pages: {len(read)} of {response.get('total')} results"
            get.health.detail = "; ".join(x for x in (get.health.detail, note) if x)
        if not (_whole(response.get("pageCount")) and _whole(response.get("total"))
                and pages <= MAX_PAGES and len(read) >= response["total"]):
            short.add(cell)
    get.covered |= parts - short
    if projects:  # left out on purpose: say so, never silently
        n = len(projects)
        note = f"left out {n} new-build project{'s' if n > 1 else ''}, which " \
               f"{'have' if n > 1 else 'has'} no listing page of {'their' if n > 1 else 'its'} own"
        get.health.detail = "; ".join(x for x in (get.health.detail, note) if x)
    return list(stubs.values())


def _whole(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _read_page(body: str, kind: str, stubs: dict[str, Stub], projects: set[str]) -> tuple[dict, set[str]]:
    """One search page into `stubs`, its new-build projects into `projects`. Returns the search's
    own record (page count, total, prices) and the results the page listed, by their ids: a page served twice
    adds none, so a search is read to its end only by as many homes as it says it holds."""
    lists = find_nodes(json_ld(body), "ItemList")
    if not lists:
        raise SourceError(fetch.PARSE_ERROR, "no search results data in the Immoscoop page")
    response = _search_response(body)
    rows = response.get("data") or []
    prices = {str(r.get("id")): _price(r.get("price")) for r in rows if isinstance(r, dict)}
    elements = [el for lst in lists for el in lst.get("itemListElement") or []]
    for element in elements:
        item = element.get("item") or {}
        if not item.get("identifier") or not item.get("url"):
            continue
        if "/project/" in item["url"]:
            # A new-build project: its page lists its units and holds no listing of its own,
            # so reading it fails every run (Immovlan's projects and Immoweb's groups alike).
            projects.add(str(item["identifier"]))
            continue
        home = item.get("mainEntity") or {}
        address = home.get("address") or {}
        street, number = split_street(address.get("streetAddress"))
        plot = next((f.get("value") for f in home.get("amenityFeature") or []
                     if str(f.get("name", "")).startswith("Perceeloppervlakte")), None)
        label = ((home.get("hasCertification") or {}).get("certificationRating") or {}).get("ratingValue")
        row = {"type": kind, "postcode": address.get("postalCode") or link_postcode(item["url"]), "street": street,
               "number": number, "bedrooms": home.get("numberOfBedrooms"),
               "epc_label": label, "plot_m2": to_int(plot)}
        source_id = str(item["identifier"])
        row["price"] = prices.get(source_id)  # in the row, so a price change re-reads the page
        stubs.setdefault(source_id, Stub(NAME, source_id, item["url"],
                                         {k: v for k, v in row.items() if v is not None}))
    # A row the reader could not use is not one it read: its part of the search is then not read to the end, and that is said.
    items = [el.get("item") or {} for el in elements]
    return response, {str(item["identifier"]) for item in items if item.get("identifier") and item.get("url")}


def _price(p) -> int | None:
    """A row's price: "€ 374.900", or {"slug": "374900"}."""
    return to_int(p.get("slug") if isinstance(p, dict) else p)


def link_postcode(url: str | None) -> str | None:
    """The postcode in the ad's own link. An ad that hides its address leaves the postcode out of
    its address on the page and in the search; its link still has it."""
    m = _LINK.search(url or "")
    return m.group(1) if m else None


def detail(stub: Stub, get: Getter) -> Listing:
    body = get(stub.url)
    if OFFLINE in body:
        raise SourceError(fetch.GONE, "the page says the ad is not available any more")
    nodes = json_ld(body)
    products = find_nodes(nodes, "Product")
    if not products:
        raise SourceError(fetch.PARSE_ERROR, "no listing data in the Immoscoop page")
    product = products[0]
    # The home's own node is the one with its address and pin. A page that hides the address has
    # neither, and its home node holds only the bedrooms.
    home = (next((n for n in _dicts(nodes) if "address" in n and "geo" in n), None)
            or next((n for n in _dicts(nodes) if "numberOfBedrooms" in n), {}))
    address, geo = home.get("address") or {}, home.get("geo") or {}
    street, number = split_street(address.get("streetAddress"))
    table = {clean(label): clean(value) for label, value in _PAIRS.findall(body)}

    def first_word(label: str) -> str | None:
        return (table.get(label) or "").split()[0] if table.get(label) else None

    images = product.get("image") or []
    return Listing(
        source=NAME, source_id=stub.source_id, url=stub.url, detail="full",
        price=to_int((product.get("offers") or {}).get("price")),
        type=stub.row.get("type"),
        postcode=address.get("postalCode") or link_postcode(stub.url), street=street, number=number,
        floor=_positive(re.sub(r"^\s*-.*", "", str(table.get("Verdieping") or ""))),      # "-1", a cellar's, is no floor of a home
        lat=geo.get("latitude"), lon=geo.get("longitude"),
        bedrooms=home.get("numberOfBedrooms"),
        living_m2=_positive(table.get("Bewoonbare oppervlakte")),
        plot_m2=_positive(table.get("Perceeloppervlakte")), **outdoors(table),
        epc_kwh=_positive(table.get("EPC-score (kWh/(m² jaar))")),
        epc_label=table.get("EPC-label") or None,
        epc_ref=table.get("Unieke code EPC") or None,
        flood_g=first_word("G(ebouw)-score"), flood_p=first_word("P(erceel)-score"),
        asbestos_cert=True if "Datum asbestattest" in table else None,
        # "Aantal parkeerplaatsen" is left out: the page does not say indoor or outdoor.
        garage_box=_positive(table.get("Aantal garages")),
        build_year=_positive(table.get("Bouwjaar")), condition=table.get("Staat pand") or None,
        description=product.get("description"),
        photos=[images] if isinstance(images, str) else list(images),
    )


def _dicts(o):
    if isinstance(o, dict):
        yield o
        for v in o.values():
            yield from _dicts(v)
    elif isinstance(o, list):
        for v in o:
            yield from _dicts(v)


def _positive(value) -> int | None:
    """Immoscoop prints 0 for what it does not know: an EPC score of 0 beside an F label,
    "E-peil 0" on an old house. So 0 is no value. A real "no garage" becomes unknown, which the
    judge then asks about; a made-up "no garage" would have been worse."""
    return to_int(value) or None


_PUSH = re.compile(r"self\.__next_f\.push\((\[.*?\])\)</script>", re.S)


def _search_response(body: str) -> dict:
    """The search's own record in the page's Next.js payload: pageCount, total and the rows (`data`)
    with their prices, from either shape the page has had. Empty when it carries neither."""
    chunks = []
    for m in _PUSH.finditer(body):
        try:
            part = json.loads(m.group(1))
        except ValueError:
            continue
        if len(part) > 1 and isinstance(part[1], str):
            chunks.append(part[1])
    payload = "".join(chunks)
    at = payload.find('"searchResponse":')
    if at < 0:
        return _summaries(payload)
    try:
        found = json.JSONDecoder().raw_decode(payload[payload.index("{", at):])[0]
    except ValueError:
        return {}
    return found if isinstance(found, dict) else {}


_TOTAL = re.compile(r'"total":(\d+),"page":\d+,"summaries":(?=\[)')


def _summaries(payload: str) -> dict:
    """The record in its other shape, `"total":195,"page":1,"summaries":[…]`, as the one before it."""
    m = _TOTAL.search(payload)
    if not m:
        return {}
    try:
        rows = json.JSONDecoder().raw_decode(payload[m.end():])[0]
    except ValueError:
        return {}
    total = int(m.group(1))
    return {"total": total, "pageCount": max(1, math.ceil(total / PAGE_SIZE)), "data": rows}
