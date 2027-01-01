"""The commands of docs/deploy.md as they stand there, so that what is tried on a machine is what the guide says (.github/workflows/linux.yml).

    python3 deploy/steps.py "With containers" 2. 3.          the commands of these steps, one after the other
    python3 deploy/steps.py "With containers" "3.#2"         the second block of that step alone

The first word is a heading of the page. Each one after it is how a step under it begins, as it stands in bold. Only what the page marks as `bash` counts:
what is marked as `text` is for another computer, or needs something that no test has. A step that is not there stops it."""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "docs/deploy.md"
_DNS_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")


def site_name(value: str) -> str:
    """Return a validated lower-case bare ASCII DNS hostname, or raise ValueError."""
    if not isinstance(value, str):
        raise ValueError(f"site name must be a string, got {type(value).__name__}")
    if not value.isascii():
        raise ValueError(f"invalid site name (expected ASCII characters only): {value!r}")
    name = value.lower()
    if len(name) > 253:
        raise ValueError(f"site name must be at most 253 characters: {value!r}")
    labels = name.split(".")
    if len(labels) < 2 or not all(_DNS_LABEL.fullmatch(label) for label in labels):
        raise ValueError(f"invalid site name (expected a bare ASCII DNS hostname): {value!r}")
    return name


def steps(page: str, heading: str) -> dict[str, list[str]]:
    """The blocks under a heading, by the bold words before them."""
    under = re.search(rf"^## {re.escape(heading)}\n(.*?)(?=^## |\Z)", page, re.M | re.S)
    if not under:
        raise SystemExit(f"{PAGE.name} has no heading {heading}")
    out: dict[str, list[str]] = {}
    now = ""
    for bold, language, block in re.findall(r"^\*\*(.+?)\*\*|^```(\w*)\n(.*?)^```", under[1], re.M | re.S):
        if bold:
            now = bold
        elif language == "bash":
            out.setdefault(now, []).append(block)
    return out


def main(heading: str, *wanted: str) -> None:
    found = steps(PAGE.read_text(encoding="utf-8"), heading)
    for want in wanted or ("",):
        begins, _, nth = want.partition("#")
        blocks = next((b for name, b in found.items() if name.startswith(begins)), None)
        if blocks is None or (nth and int(nth) > len(blocks)):
            raise SystemExit(f"{PAGE.name}, {heading}: there is no step {want}. There are: {'; '.join(found)}")
        print("".join([blocks[int(nth) - 1]] if nth else blocks), end="")


if __name__ == "__main__":
    main(*sys.argv[1:])
