"""What `house try` leaves in out/try/ of one home, for whoever wants to see it: `node look.mjs out/try` (bench/own-site.mjs).

    <name>-<print>.json       what came of the last try: the verdicts, the readings, and under `look` the home and its hunt as rows for a site's database
    photos/<name>-<print>/    its photos as they were read, so that a photo's number stays that photo's, whatever becomes of the folder it came from

`<print>` is of the whole path of the home's folder: two homes whose folders have one name stay two."""

from __future__ import annotations

import hashlib
import json
import shutil
import time
from pathlib import Path

from house.hunts import Hunt


def called(asked: Path) -> str:
    """A home's name in out/try/, by where its folder is."""
    whole = asked.resolve()
    return f"{whole.name}-{hashlib.sha256(str(whole).encode()).hexdigest()[:12]}"


def lacking(r: dict) -> list[str]:
    """What the readers could not do, in a sentence each."""
    out = []
    if r["reading"].get("why") == "photos":
        return out      # it has none, and that was said before anything was asked
    if "reading" not in r["reading"]:
        out.append(f"Its photos were not read ({r['reading'].get('error') or r['reading'].get('why')}).")
    elif (r["sides"] or {}).get("why"):
        out.append(f"Which way its rooms face was not read ({r['sides'].get('error') or r['sides']['why']}).")
    return out


def keep(out: Path, asked: Path, home, hunt: Hunt, row: dict | None, r: dict, lacks: list[str], made_up: bool, failed: str | None = None) -> Path | None:
    """Writes it. `lacks`: what there was not, for the page to say. `failed`: why there is no verdict; the verdict of an earlier try then stays, and is told to be of that one,
    and where nothing was read either there is nothing to show."""
    from bench import example_hunt

    name, now = called(asked), int(time.time() * 1000)
    file, shots = out / f"{name}.json", out / "photos" / name
    if failed:
        try:
            was = json.loads(file.read_text(encoding="utf-8"))
            if was["verdicts"] and "look" in was:
                _write(file, {**was, "later": {"at": now, "failed": failed}})
                return file
        except (OSError, ValueError, KeyError, TypeError):
            pass
        if "reading" not in r["reading"]:
            return None
    shutil.rmtree(shots, ignore_errors=True)
    shots.mkdir(parents=True)
    urls = {u: home.shot(u) for _, ad in home.ads for u in ad.photos}
    copies = {shot: f"photos/{name}/{n:02d}{shot.suffix.lower()}" for n, shot in enumerate(dict.fromkeys(s for s in urls.values() if s.exists()), 1)}
    for shot, copy in copies.items():
        shutil.copyfile(shot, out / copy)
    photos = {u: copies[s] for u, s in urls.items() if s in copies}
    rows: dict = {"properties": [], "listings": [], "events": [], "sun": []}
    example_hunt.add(rows, home, row, now)
    there = getattr(home, "there", None)      # outside Flanders and Brussels: what a page is to know, for no table of a site has it
    look = {"at": now, "name": home.name, "whose": str(asked.resolve().parent), "made_up": made_up, "lacks": [*lacks, *lacking(r)], **({"failed": failed} if failed else {}), "photos": photos, **rows,
            **({"there": {"country": there.country, "name": there.short, "currency": there.currency}} if there else {}),
            "hunt": {"name": hunt.name, "places": example_hunt.places_of(hunt, example_hunt.PUBLIC if made_up else {})},
            "guidance": hunt.guidance}
    _write(file, {**r, "look": look})
    return file


def _write(file: Path, doc: dict) -> None:
    file.parent.mkdir(parents=True, exist_ok=True)
    draft = file.with_suffix(".tmp")
    draft.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    draft.replace(file)
