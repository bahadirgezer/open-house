"""The fifteen homes against the three searches, for examples/README.md: each home's tier, its score and the judges' one line of why, from the stored verdicts.

    python bench/example_table.py          writes the tables between the marks in examples/README.md anew

Nothing in them is written by hand. tests/test_searches.py holds the page to what this makes."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bench import examples  # noqa: E402
from house.hunt_places import km_to, outside  # noqa: E402

README = examples.EXAMPLES / "README.md"
BEGIN, END = "<!-- made by bench/example_table.py: begin -->\n", "<!-- made by bench/example_table.py: end -->\n"
CALLED = {None: "Lena and Tom", "robin": "Robin", "nele-and-wout": "Nele and Wout"}      # the order of the columns
HOMES = {"01-sunny-flat": "The sunny flat", "02-honest-one": "The honest one", "03-typing-error": "The typing error", "04-hidden-good-one": "The hidden good one",
         "05-two-flats-a": "Two flats, the let one", "05-two-flats-b": "Two flats, the free one", "06-another-flats-photos": "Another flat's photos", "07-leased-land": "The leased land",
         "08-talks-to-the-ai": "The ad that talks to the AI", "09-house-with-garden": "A house with a garden", "10-too-far": "Too far", "11-over-budget": "Over the budget",
         "12-parking-told-plainly": "Parking told plainly", "14-bright-flat": "The bright flat", "15-quiet-one": "The quiet one"}


def verdict(home: str, search: str | None, answered: bool = False) -> dict:
    """The last word of a search's judges on a home: the second opinion's where there was one. `answered`: after its people had spoken."""
    folder = examples.EXAMPLES / "results" if search is None else examples.EXAMPLES / "searches" / search / "results"
    return json.loads((folder / f"{home}{'.answered' if answered else ''}.json").read_text(encoding="utf-8"))["verdicts"][-1]["verdict"]


def _says(v: dict, mark: str = "") -> str:
    return f"**{v['tier'].capitalize()} {v['score']}**{mark}<br>{v['why']}".replace("|", "\\|")


def tables() -> str:
    homes, out, far = examples.homes(), [], []
    assert list(homes) == list(HOMES) and set(CALLED) == {None, *examples.searches()}
    out += [f"| | Home | {' | '.join(CALLED.values())} |", "|---|---|---|---|---|"]
    for name, title in HOMES.items():
        row = homes[name].row()
        past = {s: place for s in CALLED if (place := outside(row, examples.hunt(s).places))}
        for s, place in past.items():
            its = next(p for p in examples.hunt(s).places if p.name == place)
            far.append(f"home {int(name[:2])} for {CALLED[s]} ({km_to(its, row['lat'], row['lon'])[0]:.1f} km from “{place}”, and the limit is {its.limit_km:g})")
        number = f"{int(name[:2])}{name[-1] if name.startswith('05') else ''}"
        out.append(f"| {number} | {title} | {' | '.join(_says(verdict(name, s), ' †' if s in past else '') for s in CALLED)} |")
    out += ["", f"† Beyond a limit of that search. **A real run would not have judged it at all**, and it is on no list of theirs. Here it was judged all the same: {', '.join(far)}.", ""]
    out += ["What Nele and Wout said of two homes, and what the judges made of it:", "", "| | Before | They said | After |", "|---|---|---|---|"]
    for s in examples.searches():
        who = {m.id: m.name for m in examples.hunt(s).members}
        for name, its in examples.said(s).items():
            words = [f"{who[a['by']]}: {'worth a visit' if a['thumb'] == 1 else 'not for us'}. “{a['because']}”" for a in its["answers"]] + [f"{who[n['by']]}, a note: “{n['text']}”" for n in its["notes"]]
            out.append(f"| {HOMES[name]} | {_says(verdict(name, s))} | {'<br>'.join(words)} | {_says(verdict(name, s, True))} |")
    return "\n".join(out) + "\n"


def page(text: str) -> str:
    """The README with the tables of today."""
    before, rest = text.split(BEGIN)
    return before + BEGIN + "\n" + tables() + "\n" + END + rest.split(END)[1]


if __name__ == "__main__":
    README.write_text(page(README.read_text(encoding="utf-8")), encoding="utf-8")
    print("examples/README.md: the tables are made anew")
