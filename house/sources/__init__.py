"""The readers, one module per property site, and what is known of each site without its reader (schema/sources.json).

A reader is imported when it is asked for by name and not before, and one whose file is not there is no reader: the program starts,
judges and shows its pages without any. Which are on is said in config/my.toml (house/settings.py); none is until you name it.
"""

from __future__ import annotations

import importlib
import importlib.util
import json
from pathlib import Path
from typing import Iterator, Mapping

from house import settings
from house.settings import ConfigError

_BESIDE = Path(__file__).with_name("sources.json")          # there where only the parts are installed (pyproject.toml), and no schema/ is
_LIST = _BESIDE if _BESIDE.is_file() else Path(__file__).resolve().parents[2] / "schema" / "sources.json"
_DATA = json.loads(_LIST.read_text(encoding="utf-8"))
REGISTRY: tuple[dict, ...] = tuple(_DATA["sources"])
PHOTO_HOSTS: dict[str, str] = _DATA.get("photo_hosts", {})
NAMES: tuple[str, ...] = tuple(s["name"] for s in REGISTRY)
BY_MAIL: tuple[str, ...] = tuple(s["name"] for s in REGISTRY if s.get("by_mail"))
UNCOUNTED: tuple[str, ...] = tuple(s["name"] for s in REGISTRY if s.get("uncounted"))


class Readers(Mapping):
    """The readers there are, by name. A name of the registry whose file is not there is not among them."""

    def __getitem__(self, name: str):
        if name not in NAMES or importlib.util.find_spec(f"{__name__}.{name}") is None:
            raise KeyError(name)
        return importlib.import_module(f"{__name__}.{name}")

    def __iter__(self) -> Iterator[str]:
        return (name for name in NAMES if importlib.util.find_spec(f"{__name__}.{name}") is not None)

    def __len__(self) -> int:
        return sum(1 for _ in self)


SOURCES = Readers()


def on() -> tuple[str, ...]:
    """The readers that are on, in the registry's order. A name in the settings that has no reader here is refused."""
    chosen, there = settings.read().on, tuple(SOURCES)
    if strange := [name for name in chosen if name not in there]:
        raise ConfigError(f"config/my.toml: no reader called {', '.join(strange)}; there {'is' if len(there) == 1 else 'are'} {', '.join(there) or 'none'}")
    return tuple(name for name in there if name in chosen)


def require_on(names: tuple[str, ...]) -> tuple[str, ...]:
    """A scope may narrow the choice in the settings and set the order."""
    enabled = on()
    for name in names:
        if name not in enabled:
            raise ConfigError(f"Switch on {name} in config/my.toml to read it.")
    return tuple(dict.fromkeys(names))  # never start two workers for one site


def none_on() -> str:
    """Said where a step reads property sites and none is on."""
    readers = tuple(SOURCES)
    there = ", ".join(readers)
    example = "notaris" if "notaris" in readers else next(iter(readers), "")
    return ("no property site is read: " + (f"no reader is on. There are {there}. Name those you want in config/my.toml, with a contact:\n"
            f'    on = ["{example}"]\n    contact = "you@example.com"' if there else "this copy has no reader (house/sources/)"))


def large(url: str) -> str:
    """A photo's address where the site has it larger than the size its page names: each reader knows its own."""
    for module in SOURCES.values():
        url = getattr(module, "large", str)(url)
    return url
