"""This copy's own settings: config/my.toml.

    site = "https://…"        the address of your site, for the run (HOUSE_SITE goes before it)
    on = ["…"]                the readers that are on, by their names in schema/sources.json; none until you name one
    contact = "…"             said with every request beside the program's name, so that a site can ask you to stop:
                              an e-mail address, or a page that has one. A reader that is on needs it
    only_home = true          in Belgium: the home will be your only one and you will live in it, so the 6% VAT
                              that an ad offers for a new build counts, and not the 21%. The next run tells the site

Without the file nothing is on, and a step that needs one of these says which.
"""

from __future__ import annotations

import tomllib
from dataclasses import dataclass
from pathlib import Path

FILE = Path(__file__).resolve().parent.parent / "config" / "my.toml"
AGENT = "open-house/0.1"
KEYS = ("site", "on", "contact", "only_home")


class ConfigError(ValueError):
    pass


@dataclass(frozen=True)
class Settings:
    site: str | None = None
    on: tuple[str, ...] = ()
    contact: str | None = None
    only_home: bool = False


def read(path: Path | None = None) -> Settings:
    """The settings as the file has them now. A reader's name is held to the registry by house/sources."""
    path = FILE if path is None else path
    try:
        raw = tomllib.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return Settings()
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError) as e:
        raise ConfigError(f"{path} cannot be read: {e}") from e
    if strange := sorted(raw.keys() - set(KEYS)):
        raise ConfigError(f"{path}: unknown {', '.join(strange)}; it may hold {', '.join(KEYS)}")
    on = raw.get("on", [])
    if not isinstance(on, list) or not all(isinstance(name, str) for name in on) or len(set(on)) < len(on):
        raise ConfigError(f"{path}: on must be a list of readers' names, each once")
    only_home = raw.get("only_home", False)
    if not isinstance(only_home, bool):
        raise ConfigError(f"{path}: only_home must be true or false")
    words = {}
    for key in ("site", "contact"):
        value = raw.get(key)
        if value is not None and (not isinstance(value, str) or not value.isprintable() or not value.isascii()):
            raise ConfigError(f"{path}: {key} must be a line of plain letters in quotes")
        words[key] = (value or "").strip() or None
    if words["site"] is not None and not words["site"].startswith(("https://", "http://")):
        raise ConfigError(f"{path}: site must be an address that starts with https://")
    if on and words["contact"] is None:
        raise ConfigError(f"{path}: a reader that is on needs a contact, which every request carries: contact = \"you@example.com\"")
    return Settings(on=tuple(on), only_home=only_home, **words)


def agent(path: Path | None = None) -> str:
    """What every request says of who asks. A file that cannot be read adds nothing here: the step that needs it says so."""
    try:
        contact = read(path).contact
    except ConfigError:
        contact = None
    return f"{AGENT} ({contact})" if contact else AGENT
