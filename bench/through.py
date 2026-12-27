"""One example home through every step that asks a model, as a run takes them, and what each left behind.

    python bench/through.py <home> ...                    once, to examples/results/, which the example site shows
    python bench/through.py --counted 5 [--at-once 6]     every home that often, to a folder beside the results
    python bench/through.py --search robin [<home> ...]   the judges of another search, on what was read of each home before, to examples/searches/robin/results/

A search reads no photo's rooms or sides again, for no reader is shown any wishes: its judges go by the reading in examples/results/. Where its people said something of a
home (answers.toml), the home is judged a second time, as a run does when an answer has come: <home>.answered.json. What is there is not made again.

The steps are those of `house try` (house/try_home.py), a run's own in a run's order. Only the outside world is another: photos come from examples/photos/,
maps from bench/places.py, the wishes from examples/wishes.md. Nothing is sent anywhere but to the model. No agent is shown the answer key, or a file of this
folder. Every call is kept with its model, its list price and its seconds."""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bench import examples, places  # noqa: E402
from house import agents, hunts, try_home  # noqa: E402
from house.sun import orient  # noqa: E402

RESULTS = examples.EXAMPLES / "results"
COUNTED = examples.EXAMPLES / "readers" / "house-hunt"
CALLED = try_home.CALLED


class Judging(try_home.Judging):
    """The judges of Lena and Tom's hunt."""

    def __init__(self, home: examples.Example, folder: Path, read: dict):
        super().__init__(home, examples.hunt(), CALLED, folder, read)


call = agents.priced


def through(home: examples.Example) -> dict:
    """The home from its photos to its verdict, in its made-up neighbourhood: a file of results."""
    maps = try_home.made_up(home)
    return try_home.through(home, examples.hunt(), CALLED, maps, try_home.sun(home, maps), lambda t: print(f"  {home.name}: {t.strip()}", flush=True))


def judged(home: examples.Example, search: str, first: dict | None = None) -> dict:
    """The home as another search's judges see it. `first`: its verdict from before its people spoke; then the judges are told what they said."""
    read, hunt = json.loads((RESULTS / f"{home.name}.json").read_text(encoding="utf-8"))["reading"], examples.hunt(search)
    with tempfile.TemporaryDirectory(prefix="search-") as tmp:
        j = try_home.Judging(home, hunt, hunts.called(hunt), Path(tmp).resolve(), read)
        if first:
            last = first["verdicts"][-1]
            j.home |= {**examples.said(search)[home.name], "verdict": {"stage": last["stage"], "tier": last["verdict"]["tier"], "score": last["verdict"]["score"]}}
        given, version = j.all()
        return {"home": home.id, "input": given.text, "judge": version, "near": j.near, "verdicts": j.out, "calls": j.calls}


def searched(job: tuple[str, examples.Example]) -> str:
    """Both of a home's results in a search, or the one, where nobody said anything of it."""
    search, home = job
    folder, told = examples.EXAMPLES / "searches" / search / "results", []
    first = None
    for file in [folder / f"{home.name}.json", *([folder / f"{home.name}.answered.json"] if home.name in examples.said(search) else [])]:
        if not file.exists():
            try:
                r = judged(home, search, first)
            except Exception as e:
                return "; ".join([*told, f"{search} {file.stem}: FAILED: {type(e).__name__}: {e}"[:400]])
            folder.mkdir(parents=True, exist_ok=True)
            file.write_text(json.dumps(r, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        first = json.loads(file.read_text(encoding="utf-8"))
        told.append(f"{search} {file.stem}: {'near the line, ' if first['near'] else ''}{[(v['verdict']['tier'], v['verdict']['score']) for v in first['verdicts']]}, {len(first['calls'])} calls, "
                    f"${sum(c['list_price_usd'] or 0 for c in first['calls']):.2f}")
    return "; ".join(told)


def said(name: str, home: examples.Example, r: dict, seconds: float) -> str:
    sun = places.sun(home)
    truth, sides = places.sides(home, sun) if sun else {}, r["sides"] or {}
    return (f"{name}: {r['reading'].get('why') or 'read'}, sides {sides.get('rooms')} (true: { {k: [orient.key(sun['sides'][n]) for n in v] for k, v in truth.items()} if sun else 'no street' }), "
            f"{'near the line, ' if r['near'] else ''}{[(v['verdict']['tier'], v['verdict']['score']) for v in r['verdicts']]}, {len(r['calls'])} calls, "
            f"${sum(c['list_price_usd'] or 0 for c in r['calls']):.2f}, {seconds:.0f} s")


def one(job: tuple[str, examples.Example, Path]) -> str:
    """A result that is there is not made again, so a batch that was cut short goes on where it stopped."""
    name, home, file = job
    if file.exists():
        return f"{name}: there already"
    began = time.time()
    try:
        r = through(home)
    except Exception as e:
        return f"{name}: FAILED: {type(e).__name__}: {e}"[:400]
    if "reading" not in r["reading"] or home.where["street"] and not r["sides"] or any(c["list_price_usd"] is None for c in r["calls"]):
        return f"{name}: FAILED: a step left nothing: {r['reading'].get('why')} {r['reading'].get('error')} {[c['who'] for c in r['calls'] if c['list_price_usd'] is None]}"[:400]
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(r, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return said(name, home, r, time.time() - began)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("homes", nargs="*")
    p.add_argument("--counted", type=int, metavar="TIMES")
    p.add_argument("--search", choices=examples.searches())
    p.add_argument("--at-once", type=int, default=2)
    a = p.parse_args()
    agents.calls = []
    every = examples.readable() if a.counted else examples.homes()
    names = a.homes or list(every)
    if a.search:
        with ThreadPoolExecutor(a.at_once) as pool:
            for line in pool.map(searched, [(a.search, every[n]) for n in names]):
                print(line, flush=True)
        return
    jobs = [(f"{n}.{k}", every[n], COUNTED / f"{n}.{k}.json") for k in range(1, a.counted + 1) for n in names] if a.counted else [(n, every[n], RESULTS / f"{n}.json") for n in names]
    if not a.counted:
        for _, _, file in jobs:
            file.unlink(missing_ok=True)
    with ThreadPoolExecutor(a.at_once) as pool:
        for line in pool.map(one, jobs):
            print(line, flush=True)


if __name__ == "__main__":
    main()
