"""What a collect searches for: a hunt's search, made one by house/scope.py, or a file of your own (`collect --config`).

An example to copy: config/search.example.toml.
"""

from __future__ import annotations

import json
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, NamedTuple

from house import sources
from house.settings import ConfigError

TYPES = ("house", "apartment")


class Town(NamedTuple):
    name: str
    lat: float   # of the middle of its area
    lon: float


# Every postcode a search may hold: Flanders and Brussels
TOWNS: dict[str, Town] = {pc: Town(**t) for pc, t in json.loads(Path(__file__).with_name("towns.json").read_text(encoding="utf-8"))["towns"].items()}


@dataclass(frozen=True)
class Area:
    postcode: str
    town: str  # its name; a reader has the spelling its own site asks for

    @property
    def middle(self) -> tuple[float, float] | None:
        """Latitude and longitude of the middle of its area; None for a postcode that is not in the table."""
        town = TOWNS.get(self.postcode)
        return town and (town.lat, town.lon)


Why = tuple[str, int | None]
"""Why a home is outside a search, and the bound it fails: ("area", None), ("above", price_max),
("below", price_min), ("bedrooms", bedrooms_min) or ("type", None) (`Search.why_out`)."""


@dataclass(frozen=True)
class Search:
    areas: tuple[Area, ...]
    price_min: int | None = None
    price_max: int | None = None
    bedrooms_min: int | None = None
    types: tuple[str, ...] = TYPES
    sources: tuple[str, ...] = ()      # the readers to ask, in this order
    parts: tuple["Search", ...] = ()   # each hunt's own search, when this is their union (house/scope.py)

    def why_out(self, fields: Mapping) -> Why | None:
        """The first check a listing fails, in order, with the bound it fails: its postcode, a price
        above the highest, below the lowest, too few bedrooms, its type. A value the listing does not
        have fails none. The site says it in words by the same rule (site/worker/inside.ts), from the
        fixture both sides read (tests/fixtures/search.json). A union's parts play no part here."""
        postcode, price = fields.get("postcode"), fields.get("price")
        bedrooms, kind = fields.get("bedrooms"), fields.get("type")
        if postcode is not None and postcode not in {a.postcode for a in self.areas}:
            return ("area", None)
        if price is not None:
            if self.price_max is not None and price > self.price_max:
                return ("above", self.price_max)
            if self.price_min is not None and price < self.price_min:
                return ("below", self.price_min)
        if bedrooms is not None and self.bedrooms_min is not None and bedrooms < self.bedrooms_min:
            return ("bedrooms", self.bedrooms_min)
        if kind is not None and kind not in self.types:
            return ("type", None)
        return None

    def wants(self, fields: Mapping) -> bool:
        """The coarse filter. It drops a listing only on a value the listing has (`why_out`). A union
        keeps what any one of its parts wants: a home cheap enough for one hunt and in another's
        postcode is neither's."""
        if self.parts:
            return any(p.wants(fields) for p in self.parts)
        return self.why_out(fields) is None


def load(path: str | Path) -> Search:
    try:
        raw = tomllib.loads(Path(path).read_text(encoding="utf-8"))
    except OSError as e:
        raise ConfigError(f"cannot read the scope file {path}: {e}") from e
    except tomllib.TOMLDecodeError as e:
        raise ConfigError(f"{path} is not valid TOML: {e}") from e

    areas = raw.get("areas")
    if not isinstance(areas, list) or not areas:
        raise ConfigError(f"{path}: at least one [[areas]] entry is needed")
    return Search(
        areas=tuple(_area(a) for a in areas),
        price_min=_number(raw, "price_min"),
        price_max=_number(raw, "price_max"),
        bedrooms_min=_number(raw, "bedrooms_min"),
        types=_subset(raw, "types", TYPES),
        sources=sources.require_on(_subset(raw, "sources", tuple(sources.SOURCES))) if "sources" in raw else sources.on(),
    )


def _area(a: dict) -> Area:
    postcode, town = a.get("postcode"), a.get("town")
    if not (isinstance(postcode, str) and len(postcode) == 4 and postcode.isdigit()):
        raise ConfigError(f'an area\'s postcode must be four digits in quotes, got {postcode!r}')
    if not isinstance(town, str) or not town:
        raise ConfigError(f"area {postcode} needs a town, by its name")
    return Area(postcode, town.lower())


def _number(raw: dict, key: str) -> int | None:
    value = raw.get(key)
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ConfigError(f"{key} must be a whole number, got {value!r}")
    return value


def _subset(raw: dict, key: str, allowed: tuple[str, ...]) -> tuple[str, ...]:
    value = raw.get(key, list(allowed))
    if not isinstance(value, list) or not value:
        raise ConfigError(f"{key} must be a list of {', '.join(allowed)}")
    for item in value:
        if item not in allowed:
            raise ConfigError(f"{key}: unknown {item!r}; choose from {', '.join(allowed)}")
    return tuple(value)
