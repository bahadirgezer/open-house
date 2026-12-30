"""The skill's grading rules, with the passages specific to the local skill removed literally."""

from __future__ import annotations

import unicodedata
from pathlib import Path

from open_house.countries import REGIONS

SKILL = Path("plugins/open-house/skills/open-house")
START = "## Before you judge"
# Keys are verbatim passages. The two short joins keep the surrounding sentences grammatical.
LEFT_OUT = {
    ", or from `wishes.md` in the working folder. If there is neither": ". If they haven't said",
    " If [notes/](notes) is available, look there first. If the home is in one of them, read that file before you judge. For a home anywhere else": " Use any local notes below. Otherwise",
    ", in a fresh context for each if you can start helpers": "",
    """**Keeping it.** If you work in a folder, offer once to keep their wishes in `wishes.md`, in their own words, and each answer in `homes/<short-name>.md` with its date, so that a new price or a changed ad can be held against it later. Write nothing before they say yes. If the folder is a git repository, say that these files hold private details and that they shouldn't commit them.

""": "",
    """**Once, after the third home** that you graded for them: if something they said about a home doesn't fit their wishes, and you haven't asked about it yet, ask. One short message, two questions at most, each with answers to pick from. They can skip it.

- They want to see a home that breaks one of their limits: would they go that far for any home, or only for what this one has (name it)?
- They passed on a home that fits their wishes: was it one of these two (the likeliest reasons in its ad), or something else?

Once they have answered, ask whether that goes for other homes too. Their wishes and your verdicts stay as they are until they say yes. After a yes, say which verdicts change.

""": "",
    " This skill is a part of Open House (bahadirgezer/open-house on GitHub).": "",
}


def spelling(name: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", name.strip().casefold()) if not unicodedata.combining(c)).replace("’", "'")


NAMES = {row[:2]: row.split("|")[1] for row in REGIONS.splitlines()}
CODES = {spelling(name): row[:2] for row in REGIONS.splitlines() for name in row.split("|")}
CODES.update(uk="GB", usa="US", bel="BE", belgio="BE", belgica="BE", belcika="BE")


def country(value: object) -> str:
    if isinstance(value, str) and len(value) <= 60 and value.isprintable():
        return CODES.get(spelling(value), "")
    return ""


def root() -> Path:
    """Where the skill lies: in the repository, and at Cloudflare beside the server, where take.py puts a copy. A copy may be older, so the skill itself goes first."""
    above = Path(__file__).resolve().parents
    return next(above[n] for n in (3, 1) if n < len(above) and (above[n] / SKILL / "SKILL.md").exists()) / SKILL


def guide() -> str:
    """The skill's own words, without the sentences of LEFT_OUT. A sentence that isn't one of them to the letter stays in."""
    said = (root() / "SKILL.md").read_text(encoding="utf-8")
    said = said[said.index(START):].strip()
    for passage, join in LEFT_OUT.items():
        said = said.replace(passage, join, 1)
    return said


def notes() -> dict[str, Path]:
    """Only files in the skill can supply notes. A request never supplies a path."""
    files = {}
    for path in sorted((root() / "notes").glob("*.md")):
        code = country(path.stem) or country(path.stem.replace("-", " "))
        if code:
            files[code] = path
    return files


def told(value: object = "") -> str:
    """An unrecognised country gets exactly the guide sent when no country was given."""
    code = country(value)
    files = notes()
    known = ", ".join(sorted(NAMES[key] for key in files))
    if code in files:
        path = files[code]
        last = f"notes/{path.name}:\n\n{path.read_text(encoding='utf-8').strip()}"
    elif not files:
        last = "There are no local notes here."
    elif code:
        last = f"There are no notes on that country here, only on {known}."
    else:
        last = f"So far there are notes on the rules in: {known}. They come with this guide when the home is there."
    return f"If you show a card, skip the answer form and ranking table. Write only what the card leaves out, and from the second home on the order to see them.\n\n{guide()}\n\n---\n\n{last}"
