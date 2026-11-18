"""Every hunt's search, as it stands on the site, made what the collect searches for (``house collect --site``).

The collect reads once, over the union of every hunt's search (`union`), and keeps a row when any
one hunt wants it (`config.Search.parts`); each hunt then queues only the homes inside its own
search (`within`).

The site keeps a search as postcodes, a price range, a least number of bedrooms and the types
(``GET /api/state?kind=scope``, a new version each time it is saved). A property site asks for more:
a town by its own spelling, or a point and a distance. This module adds each postcode's name and
the middle of its area, from ``house/towns.json``; a reader makes its own searches of them
(house/sources/), so exactly the postcodes of the search are asked for.

That table names every postcode the site lets a search hold (``site/worker/lib/places.ts``; a test
keeps the two equal): all of Flanders and Brussels.
"""

from __future__ import annotations

import dataclasses
import json
from pathlib import Path
from typing import Mapping

from house import config, hunts, sources
from house.settings import ConfigError
from house.site import Site


def search(scope: dict) -> config.Search:
    """The site's scope object (types, postcodes, price_min, price_max, bedrooms_min) as a Search
    over every reader that is on. A postcode the table does not name is refused by name: the site lets
    a search hold only postcodes it names, so it is a table out of step, not a mistake in the search."""
    unknown = [pc for pc in scope.get("postcodes") or [] if pc not in config.TOWNS]
    if unknown:
        raise ConfigError(f"a hunt's search holds {', '.join(unknown)}, which has no town in house/towns.json")
    postcodes = sorted(set(scope.get("postcodes") or []))
    if not postcodes:
        raise ConfigError("no hunt's search names a postcode")
    return config.Search(
        areas=tuple(config.Area(pc, config.TOWNS[pc].name) for pc in postcodes),
        price_min=scope.get("price_min"), price_max=scope.get("price_max"), bedrooms_min=scope.get("bedrooms_min"),
        types=tuple(t for t in config.TYPES if t in (scope.get("types") or config.TYPES)),
        sources=sources.on())


def union(scopes: list[dict]) -> dict:
    """Every hunt's search as one, in the site's scope shape: their postcodes and their types
    together, the price and bedroom bounds widened to cover every hunt; a hunt with no bound leaves
    the union without it."""
    def low(key):
        values = [s.get(key) for s in scopes]
        return None if not values or None in values else min(values)

    def high(key):
        values = [s.get(key) for s in scopes]
        return None if not values or None in values else max(values)

    return {"types": [t for t in config.TYPES if any(t in (s.get("types") or config.TYPES) for s in scopes)],
            "postcodes": sorted({pc for s in scopes for pc in s.get("postcodes") or []}),
            "price_min": low("price_min"), "price_max": high("price_max"), "bedrooms_min": low("bedrooms_min")}


def _bounds(scope: dict) -> config.Search:
    """One hunt's search as a filter alone: what `Search.wants` reads of it, without the towns, so a
    postcode the table does not name refuses nothing here."""
    return config.Search(areas=tuple(config.Area(pc, "") for pc in sorted(set(scope.get("postcodes") or []))),
                         price_min=scope.get("price_min"), price_max=scope.get("price_max"),
                         bedrooms_min=scope.get("bedrooms_min"),
                         types=tuple(t for t in config.TYPES if t in (scope.get("types") or config.TYPES)))


def within(fields: Mapping, scope: dict) -> bool:
    """Whether a home is inside one hunt's search, by the fields it has: a field that is not known
    leaves no home out, as the collect reads a row."""
    return _bounds(scope).wants(fields)


def outside(fields: Mapping, scope: dict) -> config.Why | None:
    """Why a home is outside one hunt's search, by the fields it has, or None when it is inside: the
    first check `Search.wants` would drop it on, on the search `_bounds` makes (its types narrowed to
    the ones the run knows; none known lets no typed home through)."""
    return _bounds(scope).why_out(fields)


def wants_any(fields: Mapping, scopes: list[dict]) -> bool:
    """Whether any one hunt's search wants a home: what the collect's union keeps."""
    return any(within(fields, s) for s in scopes)


def searched(scopes: list[dict]) -> config.Search:
    """The collect's search: the union, made a search once (so a site searched round a point gets one radius), with
    each hunt's own search as its parts, so a row is kept only when one hunt wants it. An ad outside
    every hunt's search is `out_of_scope`."""
    if not scopes:
        raise ConfigError("no hunt has a search yet")
    return dataclasses.replace(search(union(scopes)), parts=tuple(_bounds(s) for s in scopes))


def from_site(api: Site) -> tuple[dict[str, int], config.Search]:
    """The search the collect reads, over every hunt's search as it stands on the site, and the
    version of each hunt's search in it."""
    try:
        found = hunts.read(api)
    except hunts.HuntError as e:
        raise ConfigError(f"the hunts' searches could not be read: {e}") from None
    found = [h for h in found if h.scope is not None and h.scope_version is not None]
    return {h.id: h.scope_version for h in found}, searched([h.scope for h in found])


def from_file(path: Path) -> tuple[dict[str, int], config.Search]:
    """The search a run holds (out/run/<run>/search.json, written by `start` from the hunts as it read
    them: every hunt with a search), and the version of each hunt's search in it: an edit on the site
    during the run reaches the next run."""
    try:
        rows = json.loads(Path(path).read_text(encoding="utf-8"))["hunts"]
        versions, scopes = {h["id"]: h["version"] for h in rows}, [h["scope"] for h in rows]
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise ConfigError(f"the search the run holds could not be read from {path}: {e!r}") from None
    if not all(isinstance(s, dict) for s in scopes):
        raise ConfigError(f"the search the run holds in {path} has a hunt with no scope")
    return versions, searched(scopes)


def known(api: Site) -> dict[str, str]:
    """Listing key -> row hash of every row the site has read: its listings, and the rows read once
    and found outside every hunt's search. A search row whose hash is here is not read again, but for
    a skipped row the searches now want (`site_knows`)."""
    return site_knows(api)[0]


def site_knows(api: Site) -> tuple[dict[str, str], list[dict], dict[str, dict | None]]:
    """What the site holds, read once: the row hashes `known` returns; every listing as the site
    states it, for the gone rule (house/gone.py); and each skipped row's facts, as it was read when it
    was left out (postcode, type, price, bedrooms), or None for a row skipped before the facts were
    kept. The collect reads a skipped row again when the searches now want its facts, or it has none.
    An ad that is gone has no row hash here: when a search returns it again its page is read in full,
    and the site hears it is back (`relisted`)."""
    listings = api.listings()
    skipped = api.skipped() if listings.ok else listings
    for a in (listings, skipped):
        if not a.ok:
            raise ConfigError(f"reading what the site knows failed: {a}")
    out = {r["key"]: r["row_hash"] for r in listings.data if r.get("row_hash") and not r.get("gone")}
    out.update({r["key"]: r["row_hash"] for r in skipped.data if r.get("row_hash")})
    facts = {r["key"]: r.get("facts") for r in skipped.data if r.get("row_hash")}
    return out, listings.data, facts
