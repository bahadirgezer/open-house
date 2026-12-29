"""The command `open-house`, for whoever installs this as a package (pyproject.toml).

    open-house rank listings.json --must "Two bedrooms" ...      house/grade.py

`rank` works wherever the package is. The other commands, such as `try` and `setup`, read files that stand beside the program, so they run from a copy of the repository:
house/__main__.py."""

from __future__ import annotations

import importlib.util
import sys

from house.ask import HOME

USE = f"""usage: open-house rank FILE --must WORDS --prefer WORDS

  rank   grade the property listings in a JSON or CSV file with an AI model, and rank them: open-house rank --help

The other commands need the files of the repository: git clone {HOME}, and there: uv run python -m house --help"""


def main(argv: list[str] | None = None) -> int:
    typed = sys.argv[1:] if argv is None else argv
    if typed[:1] == ["rank"]:
        from house import grade
        return grade.main(typed[1:])
    if not typed or typed[0] in ("-h", "--help", "help"):
        print(USE)
        return 0 if typed else 2
    if importlib.util.find_spec("house.__main__"):
        from house.__main__ import main as every
        return every(typed)
    print(f"open-house {''.join(c for c in typed[0] if c.isprintable())[:40]} isn't in this package, which has `rank`. The other commands need the files of the repository: git clone {HOME}, "
          "and there: uv run python -m house --help", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
