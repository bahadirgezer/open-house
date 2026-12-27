"""What Look shows, worked out once and committed: `python bench/build_look.py` writes examples/look/. So `node look.mjs` needs no Python.

    hunt.json       the example hunt as rows for the site's database: homes, ads, what happened, the sums of the sun (bench/example_hunt.py)
    searches.json   the hunts beside it, over the same homes (examples/searches/)
    streets.json    the made-up streets (bench/places.py): each building with its heights, the trees and the street, for the maps that bench/example-streets.mjs draws

tests/test_examples.py makes both again and compares: whoever changes an example home, a street or the sums runs this too."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bench import example_hunt, examples, places  # noqa: E402

LOOK = examples.EXAMPLES / "look"


def _lines(value: dict) -> str:
    """JSON with a line for each row, so that a change can be read in a diff."""
    say = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))  # noqa: E731
    parts = [say(k) + ":" + ("[\n" + ",\n".join(say(r) for r in v) + "\n]" if isinstance(v, list) else say(v)) for k, v in value.items()]
    return "{\n" + ",\n".join(parts) + "\n}\n"


def streets() -> dict:
    """Each made-up neighbourhood once: two flats of one building stand in the same. `u` along the street and `v` away from the home's front, in metres (places.Block),
    are turned onto the map by `x`, `y` and `turn`. `heights` are a few points worked out here, by which a test holds the drawing's own sums to these."""
    out, seen = [], set()
    for home in examples.homes().values():
        if home.where["street"] is None or (at := (home.where["lat"], home.where["lon"])) in seen:
            continue
        seen.add(at)
        t = places.Town(home)
        points = [t.on_map(u, v) for u, v in ((0, -5), (3, 4), (20, t.place["street"] + 3), (-41, -t.place["deep"] - t.place["behind"][0] - 4), *((tu, tv) for tv, tu, *_ in t.trees))]
        out.append({"street": t.street, "x": round(t.x, 3), "y": round(t.y, 3), "turn": round(t.turn, 9), "wide": t.place["street"], "long": places.LONG,
                    "blocks": [[round(n, 3) for n in (b.u0, b.v0, b.u1, b.v1, b.high, b.ridge)] for b in t.blocks], "trees": t.trees,
                    "heights": [[round(x, 3), round(y, 3), round(t.height(x, y), 2)] for x, y in points]})
    return {"ground": places.GROUND, "door": places.DOOR, "streets": out}


def files() -> dict[str, str]:
    return {"hunt.json": _lines(example_hunt.rows()), "searches.json": _lines({"searches": example_hunt.searches()}), "streets.json": _lines(streets())}


if __name__ == "__main__":
    LOOK.mkdir(exist_ok=True)
    for name, text in files().items():
        (LOOK / name).write_text(text, encoding="utf-8")
        print(f"examples/look/{name}: {len(text.encode()) // 1000} kB")
