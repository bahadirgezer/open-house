"""A model that looks at the photos of two ads, for the questions the rules leave open.

    compare --run    after the last judge: of the pairs that wait for an answer, the newest that no model has looked at with the ads
                     they have now, at most PAIRS_A_RUN: both homes read, their first photos fetched and put on one sheet a
                     side, beside what each ad says
    compare <n>      (the model's turn: a reader looks at the pairs of a sheet folder, at most PAIRS_A_READER)
    compared         its answers checked, and stored beside the questions

Same home? shows the suggestion beside the question and keeps it with the answer.
Even a confident reader can mistake two flats for one, so a suggestion never joins
homes, settles a question or changes the order.

Nothing here stops a run: a photo that cannot be fetched, an answer that does not fit or a site that does not take it leaves
the question as it was, for the next run. Only a lease lost stops it, as everywhere. No line names an address.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from house import photos, run, site, upkeep
from house.fetch import property_client

PAIRS_A_RUN = 20              # limit the cost of reading photos, leaving further questions for later runs
PAIRS_A_READER = 10           # bound the number of sheets a reader sees at once
PHOTOS_A_SIDE = 9
CELL = (300, 225)             # a photo's room on the sheet, three across and three down
TEXT = 900                    # characters of an ad's text
FETCH_FOR = 5 * 60_000        # ms the step fetches photos for, a request a second a site: what is left, the next run looks at
PHOTO_WAIT = 10               # seconds a photo may keep the step waiting: a slow host never holds it past the ten minutes a command may take
WHY = 200                     # characters of a reason
MOST = 3_900                  # characters of a pair's evidence: the site takes 4,000
SAYS = ("same", "other", "unsure")


# ---------------------------------------------------------------- which questions

def open_pairs(got: dict, made, fresh: list, settled: list) -> list[dict]:
    """The questions that wait for an answer and that no model has looked at with the ads they have now, those of this run first, then
    the newest: from what the dedupe step read, and what it did. Both homes are for sale; nobody has said anything of the pair, no
    rule settles it, and its ads are where they were when it was raised."""
    rows = {p["id"]: p for p in got["properties"]}
    ads: dict[str, list] = {}
    for l in got["listings"]:
        ads.setdefault(l["property_id"], []).append(l["key"])
    moved = {i for m in made.merges for i in (m.source, m.into)}
    settles = {tuple(sorted((r["a"], r["b"]))) for r in settled if r["rule"]}

    def asks(a: str, b: str) -> bool:
        return (not {a, b} & moved and tuple(sorted((a, b))) not in settles
                and all((rows.get(i) or {}).get("status") == "for_sale" and not rows[i].get("merged_into") for i in (a, b)))

    out = [{"a": c.a, "b": c.b, "reason": c.reason, "evidence": None} for c in fresh if asks(c.a, c.b)]
    for c in sorted(got["candidates"], key=lambda c: -(c.get("id") or 0)):
        if _done_with(c) or not asks(c["a"], c["b"]):
            continue
        if not looked_at(c.get("evidence"), {i: ads.get(i, []) for i in (c["a"], c["b"])}):
            out.append({"a": c["a"], "b": c["b"], "reason": c["reason"], "evidence": c.get("evidence")})
    return out


def looked_at(evidence: dict | None, ads: dict[str, list]) -> bool:
    """A model looked at this pair, with these ads in its two homes."""
    was = ((evidence or {}).get("looked") or {}).get("ads")
    return isinstance(was, dict) and {i: sorted(k) for i, k in was.items()} == {i: sorted(k) for i, k in ads.items()}


# ---------------------------------------------------------------- compare --run

def cmd_compare(ctx) -> int:
    st, u, code = upkeep._begin(ctx, "compare")
    if code is not None:
        return code
    groups, stopped = _prepare(ctx, st, u)
    if not groups:
        return upkeep._end(ctx, st, "compare", _report(u, stopped))
    u.update(groups=groups, why=stopped)
    run.save(ctx, st)
    n = sum(len(g["pairs"]) for g in groups)
    ctx.say(f"compare: {upkeep._plural(n, 'pair', 'pairs')} ready for {upkeep._plural(len(groups), 'reader', 'readers')}")
    return 0


def _prepare(ctx, st: dict, u: dict) -> tuple[list[dict], str | None]:
    """The pairs with a sheet a side, in groups of a reader's; and why it stopped early, or None."""
    hunts = run.judged(st) or st["hunts"]
    root, until = run.compare_dir(ctx, st), ctx.now() + FETCH_FOR
    if root.exists():
        shutil.rmtree(root)
    # What stands now: somebody may have answered since the dedupe step, and a pair it sent may be one the site does not ask, or one
    # that already carries what a run counted.
    now = ctx.site.candidates()
    if not now.ok:
        return [], f"the site's pairs could not be read: {now.detail}"[:120]
    stands = {tuple(sorted((c["a"], c["b"]))): c for c in now.data if not _done_with(c)}
    ready: list[dict] = []
    homes: dict[str, dict | None] = {}
    unread = 0
    client = ctx.photo_client or property_client(PHOTO_WAIT)
    for p in u["pairs"]:
        row = stands.get(tuple(sorted((p["a"], p["b"]))))
        if row is None:
            continue
        p = {**p, "evidence": row.get("evidence")}
        if len(ready) == PAIRS_A_RUN or ctx.now() >= until:
            break
        for i in (p["a"], p["b"]):
            if i not in homes:
                a = ctx.site.home(i, hunts[0]["id"])
                homes[i] = a.data if a.ok else None
                unread = 0 if a.ok else unread + 1
        if unread >= upkeep.UNANSWERED:
            return _grouped(ready), f"the site did not answer for {unread} homes in a row"
        pair = [homes[i] for i in (p["a"], p["b"])]
        if not all(h and h["property"].get("status") == "for_sale" and photos.photo_urls(h) for h in pair):
            continue
        n = len(ready) + 1
        p.update(n=n, ads={h["property"]["id"]: sorted(l["key"] for l in h["listings"]) for h in pair})
        if _length(json.dumps(_evidence(ctx, p, {"answer": "unsure", "sure": 100, "why": "x" * WHY}), ensure_ascii=False)) > MOST:
            continue          # no room beside what the run counted for it
        folder = root / str((n - 1) // PAIRS_A_READER + 1)
        if not all(ctx.now() < until and _sheet(photos.fetch_photos(photos.photo_urls(h), run.photo_dir(ctx, h["property"]["id"]), client=client,
                                                                   sleep=ctx.sleep)["files"], folder / f"{n:02d}{side}.jpg") for h, side in zip(pair, "ab")):
            continue
        run._write(folder / f"{n:02d}.txt", f"PAIR {n}\n\n" + "\n\n".join(_words(h, side) for h, side in zip(pair, "AB")) + "\n")
        ready.append(p)
    return _grouped(ready), None


def _done_with(c: dict) -> bool:
    """A pair that is no question now: answered or touched by a person, settled by a rule, or its ads moved by a join."""
    return any(c.get(k) for k in ("decided", "his", "settled", "apart", "moved"))


def _length(text: str) -> int:
    """Characters as the site counts them (JavaScript's: an emoji is two)."""
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def _grouped(ready: list[dict]) -> list[dict]:
    return [{"n": i // PAIRS_A_READER + 1, "pairs": ready[i:i + PAIRS_A_READER], "asked": 0, "refused": 0, "unsent": 0, "done": False, "why": None}
            for i in range(0, len(ready), PAIRS_A_READER)]


def _sheet(files: list[str], out: Path) -> bool:
    """The first photos on one sheet, three across; False when none of them is a picture."""
    from PIL import Image, UnidentifiedImageError

    pics = []
    for f in files:
        if len(pics) == PHOTOS_A_SIDE:
            break
        try:
            with Image.open(f) as im:
                im.draft("RGB", (CELL[0] * 2, CELL[1] * 2))
                pic = im.convert("RGB")
                pic.thumbnail(CELL)
                pics.append(pic)
        except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
            continue
    if not pics:
        return False
    w, h = CELL[0] + 4, CELL[1] + 4
    sheet = Image.new("RGB", (3 * w, 3 * h), "white")
    for i, pic in enumerate(pics):
        sheet.paste(pic, (2 + i % 3 * w + (CELL[0] - pic.width) // 2, 2 + i // 3 * h + (CELL[1] - pic.height) // 2))
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, "JPEG", quality=82)
    return True


def _words(home: dict, side: str) -> str:
    """What one side's ads say: a line of facts an ad, then the start of the first text."""
    v = lambda x: "?" if x is None or x == "" else " ".join(str(x).split())
    live = [l for l in home["listings"] if not l.get("gone")] or home["listings"]
    lines = []
    for l in live:
        d = l.get("data") or {}
        lines.append(f"AD {side} ({v(l.get('source'))}): price {v(d.get('price'))}, {v(d.get('street'))} {v(d.get('number'))} box {v(d.get('box'))}, "
                     f"{v(d.get('postcode'))}, living area {v(d.get('living_m2'))} m2, bedrooms {v(d.get('bedrooms'))}, energy use {v(d.get('epc_kwh'))} kWh, "
                     f"built {v(d.get('build_year'))}, floor {v(d.get('floor'))}, agency {v(d.get('agency'))}, {len(d.get('photos') or [])} photos")
    text = next((str(l["data"]["description"]) for l in live if (l.get("data") or {}).get("description")), "")
    return "\n".join([*lines, text[:TEXT]])


# ---------------------------------------------------------------- compared

def problems(answer, pairs: list[dict]) -> list[str]:
    """What is wrong with a reader's answer; none when every pair of its folder is answered once, in the form it was given."""
    if not isinstance(answer, list) or not all(isinstance(x, dict) for x in answer):
        return ["the file must be one JSON list of objects"]
    out, want, seen = [], {p["n"] for p in pairs}, [x.get("n") for x in answer]
    out += [f"pair {n}: not answered" for n in sorted(want) if n not in seen]
    out += [f"pair {n}: not one of yours, or answered twice" for n in dict.fromkeys(map(str, seen)) if n not in map(str, want) or list(map(str, seen)).count(n) > 1]
    for x in answer:
        at = f"pair {x.get('n')}"
        if set(x) != {"n", "answer", "sure", "why"}:
            out.append(f'{at}: exactly the fields "n", "answer", "sure" and "why"')
            continue
        if x["answer"] not in SAYS:
            out.append(f'{at}: "answer" is "same", "other" or "unsure"')
        if type(x["sure"]) is not int or not 0 <= x["sure"] <= 100:
            out.append(f'{at}: "sure" is a whole number, 0 to 100')
        if not isinstance(x["why"], str) or not x["why"].strip() or _length(x["why"]) > WHY or any("\ud800" <= ch <= "\udfff" for ch in x["why"]):
            out.append(f'{at}: "why" is one plain line, at most {WHY} characters')
    return out


def _fitting(answer, pairs: list[dict]) -> list[dict]:
    """The entries of an answer that are in their form, each pair's by itself."""
    return [x for p in pairs for x in [[x for x in answer if isinstance(x, dict) and x.get("n") == p["n"] and type(x.get("n")) is int]]
            if len(x) == 1 and not problems(x, [p]) for x in x] if isinstance(answer, list) else []


def cmd_compared(ctx) -> int:
    """Every answer the readers wrote, checked and stored beside its questions. Sent again, it lands where it landed."""
    st = run.load(ctx)
    if run.expected(ctx, st) != ("compared",):
        return run._refuse(ctx, st, "compared")
    u = st["upkeep"]["compare"]
    u["checks"] = u.get("checks", 0) + 1      # back to none at the end: `next` ends a check that dies MAX_ASKS times running
    run.save(ctx, st)
    said, code = [], 0
    for g in [g for g in u["groups"] if not g["done"]]:
        file = run.compare_answer(ctx, g["n"])
        if not file.exists():
            continue
        try:
            answer = json.loads(file.read_text(encoding="utf-8"))
            wrong = problems(answer, g["pairs"])
        except (ValueError, RecursionError, OSError) as e:
            answer, wrong = None, [f"the file is not JSON that can be read: {type(e).__name__}"]
        fits = _fitting(answer, g["pairs"])
        if wrong and not (fits and g["refused"] + 1 >= run.MAX_ASKS):     # the second time, what fits is taken and the rest is left
            run._kept(run.compare_dir(ctx, st) / str(g["n"]), file)
            run._write(run.compare_dir(ctx, st) / str(g["n"]) / "problems.txt", "".join(f"- {p[:200]}\n" for p in wrong).encode("utf-8", "replace").decode())
            g["refused"] += 1
            if g["refused"] >= run.MAX_ASKS:
                g.update(done=True, why="a reader's answers did not fit")
            said.append(f"compared: the answer of reader {g['n']} does not fit; nothing of it was sent")
            code = 1
        else:
            by = {x["n"]: x for x in fits}
            rows = _rows(ctx, g["pairs"], by)
            a = ctx.site.ingest({"run": run.run_head(st), "candidates": rows})
            if a.outcome in (site.REFUSED, site.AGAIN) and len(rows) > 1:   # somebody joined two of them while the reader looked: the others stand
                each = [ctx.site.ingest({"run": run.run_head(st), "candidates": [r]}) for r in rows]
                kept = {r["a"] + r["b"] for r, x in zip(rows, each) if x.ok}
                by = {p["n"]: by[p["n"]] for p in g["pairs"] if p["a"] + p["b"] in kept}
                a = next((x for x in each if x.outcome == site.BUSY), None) or next((x for x in each if x.ok), a)
            if a.outcome == site.BUSY:
                return run._trouble(ctx, st, "compared: the lease was lost")
            if a.ok:
                g["done"] = True
                upkeep._add(u["counts"], {"looked": len(by), **{s: sum(x["answer"] == s for x in by.values()) for s in SAYS}})
                said.append(f"compared: {upkeep._plural(len(by), 'pair', 'pairs')} of reader {g['n']}")
            else:
                g["unsent"] += 1
                if a.outcome in (site.REFUSED, site.AGAIN) or g["unsent"] >= run.MAX_ASKS:
                    g.update(done=True, why=f"the site did not take a reader's answers ({a.outcome})")
                said.append(f"compared: the site did not take the answers of reader {g['n']}")
                code = 1
        run.save(ctx, st)
    u["checks"] = 0
    run.save(ctx, st)
    if all(g["done"] for g in u["groups"]):
        return upkeep._end(ctx, st, "compare", _report(u, next((g["why"] for g in u["groups"] if g["why"]), None) or u.get("why")))
    ctx.say("\n".join([*said, f"Run `{run.HOUSE} next`."]))
    return code


def _rows(ctx, pairs: list[dict], by: dict[int, dict]) -> list[dict]:
    """Each pair as a question the site holds, what the run counted for it kept, and what the model said beside it, with the ads
    it was said of: with another ad in either home it no longer stands."""
    return [{"a": p["a"], "b": p["b"], "reason": p["reason"], "evidence": _evidence(ctx, p, by[p["n"]])} for p in pairs if p["n"] in by]


def _evidence(ctx, p: dict, x: dict) -> dict:
    return {**(p["evidence"] or {}), "looked": {"says": x["answer"], "sure": x["sure"], "why": " ".join(x["why"].split()), "ads": p["ads"],
                                                "model": run.models(ctx, "compare"), "at": ctx.now()}}


def _report(u: dict, stopped: str | None) -> dict:
    c = u["counts"]
    asked = sum(len(g["pairs"]) for g in u.get("groups") or [])
    left = max(0, len(u["pairs"]) - c.get("looked", 0))
    parts = [f"{c['looked']} compared: {c['same']} look like one home, {c['other']} like two, {c['unsure']} cannot be told" if c.get("looked") else "none compared" if asked or stopped
             else "none compared: no pair with photos to look at"]
    return run.upkeep_report("stopped" if stopped else "ok", c.get("looked", 0), asked, left, 0, upkeep._join(parts, left, stopped))
