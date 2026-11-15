"""Immoweb: the search JSON endpoint, then each listing page's ``window.classified``.

A search shows at most MAX_PAGES pages. One holding more is asked again as two halves of its
postcodes, until each part fits: then every row of the search is read, and each part read to its
last page, having listed the homes the search says it holds (`totalItems`), is one the gone rule may
count in (house/gone.py). An ad taken off Immoweb answers HTTP 404.
"""

from __future__ import annotations

import json

from house import fetch, gone
from house.config import Search
from house.listing import Listing
from house.sources.base import Getter, SourceError, Stub, to_int, window_json
from house.sun.said import floor_said, words

NAME = "immoweb"
SHOWN, LARGE = "/736x736/", "/1500x1500/"     # a photo's size stands in its address: the one on its page, and twice as large
BASE = "https://www.immoweb.be/en"
COUNTS = True   # a search says how many homes it holds (house/collect.py)
PAGE_SIZE = 60
MAX_PAGES = 20
# Of the homes a search says it holds, the share its pages must have listed to count as read to the end. Its count is
# exact, but an ad that comes or goes while up to twenty pages are read moves
# a row past the reader. Pages that hold fewer than PAGE_SIZE would list half of them.
LISTED = 0.95
# Take the first text at least two thirds as long as the longest. This skips placeholders
# and keeps a change of punctuation from switching the language between runs.
LANGUAGES = ("en", "nl", "fr", "de")
AS_FULL = 2 / 3
SIDES = {"NORTH": "n", "NORTH_EAST": "ne", "EAST": "e", "SOUTH_EAST": "se", "SOUTH": "s", "SOUTH_WEST": "sw", "WEST": "w", "NORTH_WEST": "nw"}


def search_url(cfg: Search, page: int, postcodes: list[str] | None = None) -> str:
    both = "house" in cfg.types and "apartment" in cfg.types
    segment = "house-and-apartment" if both else cfg.types[0]
    codes = [a.postcode for a in cfg.areas] if postcodes is None else postcodes
    url = (f"{BASE}/search-results/{segment}/for-sale?countries=BE"
           f"&postalCodes={','.join(codes)}&page={page}&orderBy=newest")
    for name, value in (("minPrice", cfg.price_min), ("maxPrice", cfg.price_max),
                        ("minBedroomCount", cfg.bedrooms_min)):
        if value is not None:
            url += f"&{name}={value}"
    return url


def search(cfg: Search, get: Getter) -> list[Stub]:
    stubs: dict[str, Stub] = {}
    _search(cfg, [a.postcode for a in cfg.areas], get, stubs, whole=True)
    return list(stubs.values())


def _search(cfg: Search, postcodes: list[str], get: Getter, stubs: dict[str, Stub], whole: bool) -> None:
    """Every page of one search of these postcodes, or of each half of them when it holds more
    than MAX_PAGES pages. A part of one postcode still too long is read up to the cap and said."""
    page, listed = 1, set()
    while True:
        total, rows = _results(get(search_url(cfg, page, postcodes)))
        _keep(rows, stubs)
        listed |= {str(row.get("id")) for row in rows}
        if page == 1 and total is not None and total > MAX_PAGES * PAGE_SIZE and len(postcodes) > 1:
            half = len(postcodes) // 2
            _search(cfg, postcodes[:half], get, stubs, whole=False)
            _search(cfg, postcodes[half:], get, stubs, whole=False)
            return
        if total is not None and page * PAGE_SIZE >= total:
            if len(listed) >= LISTED * total:
                get.covered |= gone.cells(cfg, postcodes)   # its last page, by its own count
            return
        if not rows or total is None:   # it ended short of its own count, or gave none
            return
        if page >= MAX_PAGES:
            get.health.detail = f"stopped at page {MAX_PAGES} of {total} results" + ("" if whole else f" for {','.join(postcodes)}")
            return
        page += 1


def _keep(rows: list, stubs: dict[str, Stub]) -> None:
    """The rows of one search page, as stubs: every ad but new-build groups, auctions and life annuities."""
    for row in rows:
        prop = row.get("property") or {}
        kind = prop.get("type") or ""
        if kind.endswith("_GROUP"):
            continue  # a new-build project: a container of units, with no price of its own
        flags = row.get("flags") or {}
        sale = (row.get("transaction") or {}).get("sale") or {}
        if "biddit_sale" in (flags.get("secondary") or []) or sale.get("publicSale"):
            continue  # an auction: its "price" is a starting bid, and Biddit is out of scope
        if sale.get("lifeAnnuity"):
            continue  # a life-annuity sale: its "price" is a lump sum, not the price of the home
        source_id = str(row.get("id"))
        stubs.setdefault(source_id, Stub(NAME, source_id, f"{BASE}/classified/{source_id}", {
            "price": (row.get("price") or {}).get("mainValue"),
            "type": kind.lower() or None,
            "postcode": (prop.get("location") or {}).get("postalCode"),
            "bedrooms": prop.get("bedroomCount"),
            "modified": (row.get("publication") or {}).get("lastModificationDate"),
            "status": "under_option" if flags.get("main") == "under_option" else "for_sale",
        }))


def _results(body: str) -> tuple[int | None, list]:
    """The search's own count of its results (None when it gives none) and this page's rows."""
    try:
        data = json.loads(body)
        rows = data["results"]
        if not isinstance(rows, list):
            raise TypeError("results is not a list")
    except (ValueError, KeyError, TypeError) as e:
        raise SourceError(fetch.PARSE_ERROR, f"Immoweb search did not return its JSON: {e}") from e
    total = data.get("totalItems")
    return (total if isinstance(total, int) and not isinstance(total, bool) else None), rows


def detail(stub: Stub, get: Getter) -> Listing:
    c = window_json(get(stub.url), "window.classified")
    prop = c.get("property") or {}
    loc = prop.get("location") or {}
    sale = (c.get("transaction") or {}).get("sale") or {}
    cert = (c.get("transaction") or {}).get("certificates") or {}
    permit = prop.get("constructionPermit") or {}
    building = prop.get("building") or {}
    publication = c.get("publication") or {}
    customers = c.get("customers") or [{}]
    kind, text = prop.get("type"), _text(prop)
    return Listing(
        source=NAME, source_id=stub.source_id, url=stub.url, detail="full",
        price=sale.get("price"),
        type=kind.lower() if kind else None,
        postcode=loc.get("postalCode"), street=loc.get("street"), number=loc.get("number"),
        box=loc.get("box"), floor=_floor(loc.get("floor"), kind, text), lat=loc.get("latitude"), lon=loc.get("longitude"),
        bedrooms=prop.get("bedroomCount"), living_m2=prop.get("netHabitableSurface"),
        plot_m2=(prop.get("land") or {}).get("surface"),
        terrace=prop.get("hasTerrace"), terrace_m2=to_int(prop.get("terraceSurface")) or None, terrace_faces=SIDES.get(str(prop.get("terraceOrientation"))),
        balcony=prop.get("hasBalcony"),
        garden=prop.get("hasGarden"), garden_m2=to_int(prop.get("gardenSurface")) or None, garden_faces=SIDES.get(str(prop.get("gardenOrientation"))),
        epc_label=cert.get("epcScore"), epc_kwh=cert.get("primaryEnergyConsumptionPerSqm"),
        epc_ref=cert.get("epcReference"), renovation_obligation=cert.get("renovationObligation"),
        asbestos_cert=(prop.get("propertyCertificates") or {}).get("hasAsbestosCertificate"),
        parking_indoor=prop.get("parkingCountIndoor"), parking_outdoor=prop.get("parkingCountOutdoor"),
        garage_box=prop.get("parkingCountClosedBox"),
        flood_g=permit.get("gScore"), flood_p=permit.get("pScore"), flood_zone=permit.get("floodZoneType"),
        build_year=building.get("constructionYear") or None, condition=building.get("condition"),
        description=text, agency=(customers[0] or {}).get("name"),
        photos=[p["largeUrl"] for p in (c.get("media") or {}).get("pictures") or [] if p.get("largeUrl")],
        published=publication.get("creationDate"), modified=publication.get("lastModificationDate"),
        status=_status(c.get("flags") or {}),
    )


def large(url: str) -> str:
    return url.replace(SHOWN, LARGE)


def _floor(said: int | None, kind: str | None, text: str | None) -> int | None:
    """An empty floor field can read as zero. Discard it when the ad puts the flat higher."""
    return None if said == 0 and kind == "APARTMENT" and floor_said(words(text)) else said


def _text(prop: dict) -> str | None:
    """Look through the translations too. The English page can have a blank or a dash for its text."""
    others = prop.get("alternativeDescriptions")
    texts = {**(others if isinstance(others, dict) else {}), "en": prop.get("description")}
    said = {language: t for language, t in texts.items() if isinstance(t, str) and t.strip()}
    longest = max(map(len, said.values()), default=0)
    in_order = sorted(said, key=lambda language: (LANGUAGES.index(language) if language in LANGUAGES else len(LANGUAGES), language))
    return next((said[language] for language in in_order if len(said[language]) >= AS_FULL * longest), None)


def _status(flags: dict) -> str:
    if flags.get("isSoldOrRented"):
        return "sold"
    return "under_option" if flags.get("isUnderOption") else "for_sale"
