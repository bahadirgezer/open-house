"""The made-up pages in tests/fixtures/pages/, one of a search and one of an ad for each site, and what a reader says of an ad."""

import dataclasses
from pathlib import Path

from house.config import Area, load
from house.listing import Listing

CFG = load("config/search.example.toml")      # 2000, 2800 and 2801, houses and flats, up to 510,000 euros, two bedrooms or more
ONE = dataclasses.replace(CFG, areas=(Area("2800", "mechelen"),), types=("house",))


def page(name: str) -> str:
    return (Path(__file__).parent / "fixtures" / "pages" / name).read_text(encoding="utf-8")


def swap(body: str, old: str, new: str) -> str:
    """The page with other words in one place. A page that does not hold them, or twice, would prove nothing."""
    assert body.count(old) == 1, f"{old!r} stands there {body.count(old)} times"
    return body.replace(old, new)


def said(ad: Listing) -> dict:
    """Every field of an ad that a page filled in. A test compares the whole of it, so one that a reader no longer finds is noticed, whichever it is."""
    blank = Listing(ad.source, ad.source_id, ad.url, ad.detail)
    return {f.name: getattr(ad, f.name) for f in dataclasses.fields(ad) if getattr(ad, f.name) != getattr(blank, f.name)}
