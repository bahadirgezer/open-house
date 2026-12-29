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
