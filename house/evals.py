"""The eval: a hunt's answered homes judged again by the judges as their files are now, and the
answers that a change flips.

A case is a home the hunt answered. It holds what stands there: the hunt's latest answer that was
not taken back (Worth a visit or Not for me); the verdict it was given on (its id, stage, tier,
score, judge and input hash); that input's exact text, under its hash; and the photos the input
names, fetched once and kept, so a case is judged on the same files however often, also once the ad
is gone. A verdict made from the reading of a home's photos names none: its case keeps the input as it
was, and beside it the same facts with the photos the home's ads have when the case is made. Who gave each answer is kept beside the cases, in eval/cases.json, never in them: a name
changes no case. Cases live in eval/ (gitignored): the answers, the inputs and the photos never
reach the repository.

    eval cases [--hunt <id>]   a hunt's answers that stand, read from the site, each kept as a case
                     on disk, with the hunt's guidance and numbers as they stand (the first hunt's
                     by default)
    eval --dry-run   the cases, what each would cost, and the estimate; nothing is judged
    eval next        the one next step, as `house next` prints the run's:
      eval start [--hunt <id>] [--guidance <file>]   an eval of every case, by the judges' files as
                     they are here and the hunt's guidance as the cases were read with it, or the
                     draft named: out/eval/<stamp>/
      judge <case> <stage>   (the model's turn: a subagent writes its verdict file)
      eval verdicts  every verdict of the window checked by the run's own rules (house/schema.py);
                     a refused one is asked for once more, and a second refusal leaves the case out
      done           the report: each flip, and how often the answers agree with the verdicts before and after
    eval report      the report of the last finished eval again, from its stored verdicts: no model, no site
    eval fail "<why>"  end the eval under way, for a driver that cannot go on

Every assessment first, then the final calls: a case whose verdict was a final gets one when its
new assessment is an opportunity, as the run would give it one, and the final's tier and score are
its new ones. A case from a reading is assessed from it, as in a run (`judge.READING_ASSESSOR`, on the one
scale), and on its photos after all when that comes near the line (`judge.photos_decide`); any other case's are its assessment's. A case's verdict and its answer agree when
what is alerted meets Worth a visit, or what is held back meets Not for me. Only an opportunity
that scores the floor or more is alerted (the site's push rule), so one under it, a
maybe or a no is on the Not-for-me side, as on the site (site/worker/judges.ts). The floor is the one
the eval's hunt had when its cases were read (`eval cases`; each hunt has its own, and older cases
or evals schema/alert-rule.json's), kept with the eval as it starts, so its
report reads the same however the floor moves since. A flip is a case whose new verdict stands on the other side of its answer
than the old one did, in either direction, a score that crosses the floor included; it says each
verdict's tier and score, and whether it now agrees or now disagrees.

Nothing here writes to the site or pushes: `eval cases` only reads it, through the token holder
(house/site.py), and the eval itself reads only what is on disk.

Its judges read only the guidance and the cases in out/eval/<stamp>/ (.claude/hooks/run_agents.py):
`eval start` puts there the guidance they judge by and each case's input and photos, and their task
is the run's own (`run.task`). No answer is in their reach: the cases in eval/ and the eval's own
state, out/eval-state/<stamp>/ (eval.json, report.txt), hold them, and no judge reads either; and an
earlier answer or a note of the hunt inside a kept input, which the live judge is meant to weigh, is
left out of the copy an eval's judge reads (`_ready`), for it would tell the judge what it is measured
by. An eval of a draft measures what saving it would change; its report stands until an eval is started by hand.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from house import hunts, judge, photos, run, schema, site

HOUSE = run.HOUSE
STEPS = ("cases", "next", "start", "verdicts", "report", "fail")
ANSWERS = {1: "Worth a visit", -1: "Not for me"}
ID = re.compile(r"[A-Za-z0-9_-]{1,64}")   # the site's ids: a case's folder is named by one
HASH = re.compile(r"[0-9a-f]{32}")
REFUSALS = 2                               # as the run: the second refused answer leaves the case out
# What is pushed (site/worker/store.ts, TELLABLE): an opportunity that scores its hunt's floor or more. Every hunt
# starts at schema/alert-rule.json's, which house/hunts.py reads (no import goes from it
# to here); each keeps its own, and an eval measures by the one its hunt had when its cases were read.
ALERT_FLOOR: int = hunts.ALERT_FLOOR

# Estimated share of the weekly Claude limit per Sonnet assessment with photos.
# Use ten-thousandths of a percent to keep the sums exact.
ASSESSMENT = (75, 100)
# An Opus final call reads what an assessment reads, and Opus 5.5's list price per token is twice
# Sonnet 5.5's ($4 and $20 a million tokens in and out, against $2 and $10). Use that ratio as an estimate.
FINAL = (2 * ASSESSMENT[0], 2 * ASSESSMENT[1])
# Fewer answers than this, and one flip moves the agreement by more than two points: the number of
# answers waited for before suggestions become weekly.
ENOUGH = 50


# ---------------------------------------------------------------- where things are

def index_path(ctx: run.Ctx) -> Path:
    return ctx.cases / "cases.json"


def case_dir(ctx: run.Ctx, case_id: str) -> Path:
    return ctx.cases / case_id


def eval_dir(ctx: run.Ctx, st: dict) -> Path:
    """What this eval's judges read and where they write: never an answer of the hunt's."""
    return ctx.out / "eval" / st["id"]


def state_dir(ctx: run.Ctx, eval_id: str) -> Path:
    """The eval's own state, the answers among it, and its report: where no judge reads
    (.claude/hooks/run_agents.py)."""
    return ctx.out / "eval-state" / eval_id


def _states(ctx: run.Ctx) -> list[Path]:
    """Every eval's eval.json, the newest first: by the stamps, in the order they were made. It was once in
    the folder its judges read; one left there is still read here, and the guard keeps it from every judge."""
    found = [*(ctx.out / "eval-state").glob("*/eval.json"), *(ctx.out / "eval").glob("*/eval.json")]
    return sorted(found, key=lambda p: p.parent.name, reverse=True)


def answer_path(ctx: run.Ctx, st: dict, case_id: str, stage: str) -> Path:
    return eval_dir(ctx, st) / case_id / f"{stage}.json"


def guidance_path(ctx: run.Ctx, st: dict) -> Path:
    """The guidance this eval's judges read: the words it measures (`_guidance`), put in its folder."""
    return eval_dir(ctx, st) / "guidance.md"


def _read(path: Path):
    """A JSON file of ours, or None when it is not there or not whole."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _stored(folder: Path, input_hash: str) -> str | None:
    """A case's input text, when it is there and still hashes to what it was judged under."""
    try:
        text = (folder / "stored.json").read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None
    return text if judge.input_hash(text) == input_hash else None


def photos_named(doc: dict) -> list[str]:
    """The photos an input names, as its judge was given them: every photo of its live ads (of
    every ad, when all are gone), in the ads' order, each once, at most photos.MAX_PHOTOS. From the
    input alone, the list judge.build_input took from the home."""
    listings = doc.get("listings") or []
    live = [l for l in listings if not l.get("gone")] or listings
    urls: list[str] = []
    for l in live:
        for u in l.get("photo_urls") or []:
            if isinstance(u, str) and u not in urls:
                urls.append(u)
    return urls[:photos.MAX_PHOTOS]


def _version(cases: list[dict]) -> str:
    """Which cases these are: a new answer, or a verdict or input of another, is another set. Who
    answered is in none of it (`cmd_cases`'s `by`)."""
    keys = [[c["id"], c["answer"]["id"], c["answer"]["thumb"], c["verdict"]["id"], c["verdict"]["input_hash"]] for c in cases]
    return hashlib.sha256(judge.canonical(keys).encode()).hexdigest()[:12]


def _by(index: dict, case_id: str) -> str:
    """Who gave a case's answer, as the cases were last read; "someone" for cases kept before the
    names were."""
    return (index.get("by") or {}).get(case_id) or "someone"


# ---------------------------------------------------------------- the cases, from the site

def cmd_cases(ctx: run.Ctx, hunt_id: str | None = None) -> int:
    """A hunt's answers that stand (the first hunt's by default), each kept as a case: run where the
    site's token is held. The hunt's guidance and numbers are kept with them, as they stand: what a
    plain eval measures. A case already kept, whose answer and verdict are the ones that stand, is
    left exactly as it is: its photos are never fetched again. The list of cases (eval/cases.json)
    is written last, so a build cut short leaves the last one in force, and the cases it finished
    are kept for the next."""
    h = ctx.site.hunts()
    if not h.ok:
        ctx.say(f"not built: reading the hunts failed: {run._describe(ctx, h)}")
        return 1
    rows = h.data or []
    row = next((r for r in rows if isinstance(r, dict) and r.get("id") == hunt_id), None) if hunt_id else (rows[0] if rows else None)
    try:
        hunt = hunts.from_row(row) if row is not None else None
    except hunts.HuntError as e:
        hunt, why = None, str(e)
    else:
        why = f"the site holds no hunt {hunt_id}" if hunt_id else "the site holds no hunt"
    if hunt is None:
        ctx.say(f"not built: {why}")
        return 1
    a = ctx.site.answers(hunt.id)
    if not a.ok:
        ctx.say(f"not built: reading the hunt's answers failed: {run._describe(ctx, a)}")
        return 1
    cases, not_cases, counts = [], [], {"new": 0, "changed": 0, "kept": 0}
    by: dict[str, str] = {}   # who gave each case's answer, as a judge's input names them: beside the cases, never in them
    for row in sorted(a.data, key=lambda r: str(r.get("property_id"))):
        case, why = _case_of(row)
        if why:
            not_cases.append({"id": str(row.get("property_id"))[:64], "why": why})
            continue
        by[case["id"]] = judge._who(hunt, (row.get("answer") or {}).get("by"))
        folder = case_dir(ctx, case["id"])
        old = _read(folder / "case.json")
        if old is not None and {k: old.get(k) for k in case} == case and _intact(folder, old):
            counts["kept"] += 1
            cases.append(old)
            continue
        made, why = _make(ctx, folder, case, hunt.id)
        if made is None and why is None:
            return 1   # the site could not be read: said; nothing of the list changes
        if why:
            not_cases.append({"id": case["id"], "why": why})
            continue
        counts["changed" if old is not None else "new"] += 1
        cases.append(made)
    index = {"built": ctx.now(), "version": _version(cases), "ids": [c["id"] for c in cases], "not_cases": not_cases,
             "hunt": hunts.to_state(hunt), "by": {c["id"]: by[c["id"]] for c in cases}}
    run._write(index_path(ctx), json.dumps(index, indent=2, ensure_ascii=False) + "\n")
    ctx.say("\n".join([
        f"{len(cases)} cases: {counts['new']} new, {counts['changed']} changed, {counts['kept']} kept as they were",
        *(f"{c['id']}  {c['verdict']['stage']} {c['verdict']['tier']}, {by[c['id']]} said {ANSWERS[c['answer']['thumb']]}; {c['photos']}"
          for c in cases),
        *(f"not a case: {n['id']}: {n['why']}" for n in not_cases)]))
    return 0


def _case_of(row: dict) -> tuple[dict | None, str | None]:
    """A row of GET /api/state?kind=answers as a case, or why it is none."""
    cid, answer, v = row.get("property_id"), row.get("answer") or {}, row.get("verdict")
    if not isinstance(cid, str) or not ID.fullmatch(cid):
        return None, "its home id cannot name a folder"
    if answer.get("thumb") not in ANSWERS:
        return None, "the answer is neither Worth a visit nor Not for me"
    if v is None:
        return None, ("answered with no verdict in front of them" if answer.get("verdict_id") is None
                      else "the verdict it was answered on is not on the site")
    if v.get("stage") not in schema.STAGES or v.get("tier") not in schema.TIERS or not HASH.fullmatch(str(v.get("input_hash"))):
        return None, "its verdict has no stage, tier or input the run knows"
    return {"id": cid, "answer": {k: answer.get(k) for k in ("id", "at", "thumb", "reason", "because")},
            "verdict": {k: v.get(k) for k in ("id", "stage", "tier", "score", "judge_version", "input_hash")}}, None


def _intact(folder: Path, case: dict) -> bool:
    """A kept case is whole: its input hashes as it did and every photo it fetched is there."""
    record = _read(folder / "photos" / "photos.json")
    text = _stored(folder, case["verdict"]["input_hash"])
    return (text is not None and _seen(folder, json.loads(text)) is not None and isinstance(record, dict)
            and all((folder / "photos" / Path(f).name).exists() for f in record.get("files") or []))


def _from_reading(doc: dict) -> bool:
    return doc.get("v") == judge.READING_INPUT


def _seen(folder: Path, doc: dict) -> dict | None:
    """What a judge who looks at the photos reads of a case: its input, or, where that is of the reading, the one kept beside it."""
    return _read(folder / "looks.json") if _from_reading(doc) else doc


def _with_photos(doc: dict, home: dict) -> dict:
    """An input of the reading as judge.build_input would have made it for one who looks: the facts as they were judged, and each
    ad's address and photos as the site has them now, for the input names none."""
    ads = {(l.get("source"), l.get("key")): l for l in home.get("listings") or []}
    rows = []
    for l in doc.get("listings") or []:
        ad = ads.get((l.get("source"), l.get("key"))) or {}
        urls = list((ad.get("data") or {}).get("photos") or [])
        rows.append({**l, "url": ad.get("url"), "photos": len(urls), "photo_urls": urls})
    version = judge.PLACES_INPUT if "places" in doc["around"] else judge.INPUT_VERSION
    return {**{k: x for k, x in doc.items() if k != "reading"}, "v": version, "listings": rows}


def _make(ctx: run.Ctx, folder: Path, case: dict, hunt_id: str) -> tuple[dict | None, str | None]:
    """The case on disk: its input (read from the site unless it is kept already) and its photos;
    case.json last, so a case cut short is made again. (case, None), (None, why it is no case), or
    (None, None) when the site could not be read, which is said."""
    want = case["verdict"]["input_hash"]
    text = _stored(folder, want)
    if text is None:
        got = ctx.site.judged_input(want)
        if got.outcome == site.NOT_FOUND:
            return None, "the input its verdict was made on is not on the site"
        if not got.ok:
            ctx.say(f"not built: reading the input of {case['id']} failed: {run._describe(ctx, got)}")
            return None, None
        text = got.data.get("json") if isinstance(got.data, dict) else None
        if not isinstance(text, str) or judge.input_hash(text) != want:
            return None, "the site's input does not hash to the hash its verdict names"
        run._write(folder / "stored.json", text)
    try:
        doc = json.loads(text)
    except ValueError:
        return None, "its input is not JSON"
    reading = _from_reading(doc)
    if reading:
        got = ctx.site.home(case["id"], hunt_id)
        if got.outcome == site.NOT_FOUND:
            return None, "it was judged from the reading of its photos, and the site no longer has the home they belong to"
        if not got.ok:
            ctx.say(f"not built: reading the photos of {case['id']} failed: {run._describe(ctx, got)}")
            return None, None
        doc = _with_photos(doc, got.data)
        run._write(folder / "looks.json", judge.canonical(doc))
    record = photos.fetch_photos(photos_named(doc), folder / "photos", client=ctx.photo_client, sleep=ctx.sleep)
    made = {**case, "photos": record["note"], **({"reading": True} if reading else {})}
    run._write(folder / "case.json", json.dumps(made, indent=2, ensure_ascii=False) + "\n")
    return made, None


# ---------------------------------------------------------------- what it would cost

def cmd_dry_run(ctx: run.Ctx) -> int:
    """How many cases, what each would cost and the estimate, from the cases on disk. Nothing is
    judged and nothing is asked of the site."""
    index = _read(index_path(ctx))
    if not isinstance(index, dict):
        ctx.say(f"no cases yet: run `{HOUSE} eval cases` where the site's token is held")
        return 1
    cases = [c for c in (_read(case_dir(ctx, cid) / "case.json") for cid in index["ids"]) if isinstance(c, dict)]
    n = len(cases)
    finals = sum(c["verdict"]["stage"] == "final" for c in cases)
    lines = [f"{n} {'case' if n == 1 else 'cases'}: the hunt's answers that stand, each with the verdict it was given on"]
    for c in cases:
        final = c["verdict"]["stage"] == "final"
        calls = ("an assessment" + (" from its reading, and one on its photos if it comes near the line" if c.get("reading") else "")
                 + (", and a final call if the assessment is an opportunity" if final else ""))
        look = (0, ASSESSMENT[1] if c.get("reading") else 0)
        lines.append(f"{c['id']}  {c['verdict']['stage']} {c['verdict']['tier']}, {_by(index, c['id'])} said {ANSWERS[c['answer']['thumb']]}: "
                     f"{calls}, {_pct(_add(_add(ASSESSMENT, look), FINAL if final else (0, 0)), 3)}")
    looks = sum(bool(c.get("reading")) for c in cases)
    total = (n * ASSESSMENT[0] + finals * FINAL[0], (n + looks) * ASSESSMENT[1] + finals * FINAL[1])
    again = f", at most {looks} more on the photos of homes judged from their reading," if looks else ""
    lines.append(f"estimate: {n} assessments (Sonnet){again} and at most {finals} final calls (Opus): {_pct(total, 2)} of a week's "
                 "Claude limit (0.75–1% for 100 assessments, as measured; a final call counted as two, by Opus's list price)")
    if len(cases) < len(index["ids"]):
        lines.append(f"not whole: {len(index['ids']) - len(cases)} of the cases listed; run `{HOUSE} eval cases` again")
    if index.get("not_cases"):
        lines.append(f"not cases: {len(index['not_cases'])} of the hunt's answers ({', '.join(x['id'] for x in index['not_cases'])}); "
                     f"`{HOUSE} eval cases` says why")
    lines.append(_words_line(ctx))
    if n < ENOUGH:
        move = f"in {n} cases one flip moves the agreement by {_half_up(Decimal(100) / n)} points" if n else "no answer stands yet"
        lines.append(f"measuring needs more answers: {move}; from {ENOUGH} answers, by {100 // ENOUGH} at most")
    ctx.say("\n".join(lines))
    return 0


def kept_hunt(ctx: run.Ctx) -> hunts.Hunt | None:
    """The hunt the cases were read for, as it stood then; None for cases read before hunts had places."""
    index = _read(index_path(ctx))
    try:
        return hunts.from_state(index["hunt"])
    except (KeyError, TypeError, ValueError, hunts.HuntError):
        return None


def _guidance(ctx: run.Ctx) -> str:
    """The words a plain eval measures: the guidance of the hunt the cases were read for, as it stood
    then."""
    h = kept_hunt(ctx)
    return h.guidance if h is not None else ""


def _judge_version(ctx: run.Ctx) -> str:
    return judge.judge_version(_guidance(ctx), ctx.root)


def _moved(ctx: run.Ctx, st: dict) -> bool:
    """The judge this eval names is not the one its judges would be now: its guidance as staged, or
    the files every judge reads, changed since it started."""
    try:
        words = guidance_path(ctx, st).read_text(encoding="utf-8")
    except OSError:
        return True
    return judge.judge_version(words, ctx.root) != st["judge_version"] or _reader_moved(st, words, ctx)


def _reader_moved(st: dict, words: str, ctx: run.Ctx) -> bool:
    """The same of who judges from a reading: named by an eval that has such a case alone."""
    return bool(st.get("reading_version")) and judge.reading_version(words, ctx.root) != st["reading_version"]


def _words_line(ctx: run.Ctx) -> str:
    h = kept_hunt(ctx)
    if h is None:
        return f"the cases were read before hunts had places: run `{HOUSE} eval cases` again"
    return (f"the judges would read the guidance of {hunts.called(h)} as it stood on the site when the cases were read, "
            f"version {h.guidance_version} (judge {_judge_version(ctx)}); a draft is measured with "
            f"`{HOUSE} eval start --guidance <file>`")


def _add(a: tuple, b: tuple) -> tuple:
    return (a[0] + b[0], a[1] + b[1])


def _half_up(x: Decimal, places: int = 0) -> Decimal:
    return x.quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP)


def _pct(units: tuple, places: int) -> str:
    lo, hi = (_half_up(Decimal(u) / 10_000, places) for u in units)
    return f"{lo}–{hi}%"


# ---------------------------------------------------------------- the eval's state

def latest(ctx: run.Ctx) -> dict | None:
    """The newest eval's state."""
    return next((json.loads(p.read_text(encoding="utf-8")) for p in _states(ctx)), None)


def save(ctx: run.Ctx, st: dict) -> None:
    run._write(state_dir(ctx, st["id"]) / "eval.json", json.dumps(st, indent=2, ensure_ascii=False) + "\n")


def _case(st: dict, case_id: str) -> dict:
    return next(c for c in st["cases"] if c["id"] == case_id)


def owed(c: dict, st: dict) -> str | None:
    """The stage this case still owes the eval, if any: its assessment; then, once every case is
    assessed, a final call when its verdict was a final and its new assessment is an opportunity."""
    if c.get("failed"):
        return None
    a, f = c["stages"]["assess"], c["stages"]["final"]
    if not a["done"]:
        return "assess"
    if c["verdict"]["stage"] == "final" and a["tier"] == "opportunity" and not f["done"] and not _assessing(st):
        return "final"
    return None


def _assessing(st: dict) -> bool:
    return any(not c.get("failed") and not c["stages"]["assess"]["done"] for c in st["cases"])


def window(st: dict) -> list:
    """The cases judged together now: the first of those that owe a stage, at most AT_ONCE."""
    return [c for c in st["cases"] if owed(c, st)][:st["at_once"]]


def new_tier(c: dict) -> str:
    f = c["stages"]["final"]
    return f["tier"] if f["done"] else c["stages"]["assess"]["tier"]


def new_score(c: dict) -> int:
    f = c["stages"]["final"]
    return f["score"] if f["done"] else c["stages"]["assess"]["score"]


def alerted(tier: str, score: int, floor: int) -> bool:
    """What is pushed, as the site's push rule says it: an opportunity at its hunt's floor or more."""
    return tier == "opportunity" and score >= floor


def agrees(tier: str, score: int, thumb: int, floor: int) -> bool:
    """The site's rule (site/worker/judges.ts): only what is alerted is on the Worth-a-visit side, so
    an opportunity under the floor, a maybe or a no is on the Not-for-me side."""
    return alerted(tier, score, floor) == (thumb == 1)


def _old(c: dict) -> tuple:
    return c["verdict"]["tier"], c["verdict"]["score"]


def _new(c: dict) -> tuple:
    return new_tier(c), new_score(c)


def _due(ctx: run.Ctx, st: dict) -> bool:
    """A new eval is due once the judges' files, the hunt's guidance kept with the cases, or the
    cases are not what the last one judged, when that one finished or never started. One that
    stopped or failed waits for `eval start` by hand, and so does every eval after one of a draft,
    or of cases read before hunts had places: a driver never pays for an eval again on its own."""
    if st["status"] not in ("done", "not_started") or st.get("draft") or kept_hunt(ctx) is None:
        return False
    index = _read(index_path(ctx))
    return (_judge_version(ctx) != st["judge_version"] or _reader_moved(st, _guidance(ctx), ctx)
            or (index.get("version") if isinstance(index, dict) else None) != st.get("cases_version"))


CHANGED = "the judge's files (its guidance, context, agents or schema) changed during the eval"


# ---------------------------------------------------------------- what comes next

def expected(ctx: run.Ctx, st: dict | None) -> tuple:
    if st is None:
        return ("start",)
    if st["phase"] == "ended":
        return ("start",) if _due(ctx, st) else ("done",)
    win = window(st)
    if not win:
        return ("done",)
    # Only an answer written after its judge was asked: `eval next` clears the file as it asks.
    answered = tuple((c["id"], owed(c, st)) for c in win
                     if c["stages"][owed(c, st)]["asked"] > 0 and answer_path(ctx, st, c["id"], owed(c, st)).exists())
    if answered:
        return ("verdicts", answered)
    return ("judge", tuple((c["id"], owed(c, st)) for c in win))


def instruction(ctx: run.Ctx, st: dict | None, step: tuple) -> str:
    kind = step[0]
    if kind == "start":
        return f"run: {HOUSE} eval start"
    if kind == "verdicts":
        return f"run: {HOUSE} eval verdicts"
    if kind == "judge":
        return "\n\n".join([*(_judge_text(ctx, st, case_id, stage) for case_id, stage in step[1]),
                            f"then: start every judge above at the same time, wait until all have answered, "
                            f"then run {HOUSE} eval next"])
    if st["status"] == "done":
        return report(st)
    return f"done ({st['status'].replace('_', ' ')}): {st['why']}"


def _judge_text(ctx: run.Ctx, st: dict, case_id: str, stage: str) -> str:
    """The same task the run gives for a home (`run.task`), on the case's frozen input and photos."""
    c = _case(st, case_id)
    d = eval_dir(ctx, st) / case_id
    problems = d / f"{stage}.problems.txt"
    reads = bool(c.get("from_reading")) and stage == "assess"
    prompt = run.task(case_id, stage, st["called"], guidance_path(ctx, st), d / "input.json", None if reads else d / "photos", c["photos_note"],
                      answer_path(ctx, st, case_id, stage), assessor=d / "assessor.json" if stage == "final" else None,
                      unseen=bool(c.get("from_reading")),
                      problems=problems if c["stages"][stage]["refused"] and problems.exists() else None)
    return "\n".join([f"judge {case_id} {stage}", f"  agent:    {judge.READING_ASSESSOR if reads else run.AGENTS[stage]}", f"  prompt:   {prompt}"])


def report(st: dict) -> str:
    """Each flip, as the old verdict and the new (tier and score) against its answer and who gave it,
    and how often the verdicts agree with the answers before and after: over the cases judged again,
    nothing else. Home ids and members' names only; "someone" for a case of an eval from before the
    names were kept."""
    judged = [c for c in st["cases"] if not c.get("failed")]
    left = sorted([c["id"] for c in st["cases"] if c.get("failed")] + [x["id"] for x in st.get("left_out") or []])
    floor = st.get("floor", ALERT_FLOOR)   # kept as it started; an older eval kept none, and measured by the shared file's
    flips = [c for c in judged if agrees(*_old(c), c["thumb"], floor) != agrees(*_new(c), c["thumb"], floor)]
    n = len(judged)
    head = f"done: {len(flips)} {'flip' if len(flips) == 1 else 'flips'} in {n} {'case' if n == 1 else 'cases'}"
    if left:
        head += f"; not judged: {', '.join(left)}"
    before = sum(agrees(*_old(c), c["thumb"], floor) for c in judged)
    after = sum(agrees(*_new(c), c["thumb"], floor) for c in judged)
    return "\n".join([head,
                      *(f"{c['id']}: {_said(*_old(c))} → {_said(*_new(c))}, {c.get('by') or 'someone'} said {ANSWERS[c['thumb']]}, "
                           f"now {'agrees' if agrees(*_new(c), c['thumb'], floor) else 'disagrees'}"
                        for c in sorted(flips, key=lambda c: c["id"])),
                      f"agreement before: {_share(before, n)}", f"agreement after: {_share(after, n)}",
                      # The line moves with the hunt's share (site/worker/push-line.ts): an eval says by which one it measured.
                      f"measured with {f'pushes from a score of {floor}' if floor else 'every opportunity pushed'}"])


def _said(tier: str, score: int) -> str:
    return f"{tier} ({score})"


def _share(k: int, n: int) -> str:
    return f"{k} of {n}" + (f" ({_half_up(Decimal(100 * k) / n)}%)" if n else "")


def cmd_report(ctx: run.Ctx) -> int:
    """The report of the newest finished eval, again, from the verdicts it stored."""
    for p in _states(ctx):
        st = json.loads(p.read_text(encoding="utf-8"))
        if st.get("status") == "done":
            ctx.say(report(st))
            return 0
    ctx.say(f"no finished eval to report (ask `{HOUSE} eval next`)")
    return 1


def _refuse(ctx: run.Ctx, st: dict | None, asked: str) -> int:
    step = expected(ctx, st)
    wanted = (f"judge {', '.join(f'{c} {s}' for c, s in step[1])} (ask `{HOUSE} eval next`)" if step[0] == "judge"
              else f"nothing: the eval is done (ask `{HOUSE} eval next`)" if step[0] == "done"
              else instruction(ctx, st, step))
    ctx.say(f"refused: `{asked}` is not the step the eval expects. Expected: {wanted}")
    return 2


# ---------------------------------------------------------------- the commands

def cmd_next(ctx: run.Ctx) -> int:
    st = latest(ctx)
    if st is not None and st["phase"] != "ended" and _moved(ctx, st):
        _end(ctx, st, "stopped", CHANGED)   # before a judge is paid for on files this eval does not name
    while True:
        step = expected(ctx, st)
        if step[0] != "judge":
            break
        over = [(cid, stage) for cid, stage in step[1] if _case(st, cid)["stages"][stage]["asked"] >= run.MAX_ASKS]
        if not over:
            for cid, stage in step[1]:
                answer_path(ctx, st, cid, stage).unlink(missing_ok=True)   # whatever was there, no judge asked wrote it
                _case(st, cid)["stages"][stage]["asked"] += 1
            save(ctx, st)
            break
        for cid, stage in over:
            _case(st, cid)["failed"] = f"{stage}: the judge was asked {run.MAX_ASKS} times and gave no answer that was accepted"
        save(ctx, st)
    if step[0] == "done" and st["phase"] != "ended":
        _end(ctx, st, "done")
    ctx.say(instruction(ctx, st, step))
    return 0


def cmd_start(ctx: run.Ctx, hunt_id: str | None = None, draft: Path | None = None) -> int:
    """An eval of every case, by the judges' files as they are here and the guidance of the hunt the
    cases were read for, as they were read with it, or the draft named: it names that judge by its
    version, and a change to it during the eval stops it. The guidance, and each case's input with
    its photos, are put where its judges read them. A new eval may start whenever the last one has
    ended."""
    st = latest(ctx)
    if st is not None and st["phase"] != "ended":
        return _refuse(ctx, st, "eval start")
    now = ctx.now()
    stamp = datetime.fromtimestamp(now / 1000, timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    n = 1
    taken = {p.parent.name for p in _states(ctx)}
    while (stamp if n == 1 else f"{stamp}-{n}") in taken:
        n += 1
    index, h = _read(index_path(ctx)), kept_hunt(ctx)
    st = {"id": stamp if n == 1 else f"{stamp}-{n}", "started": now, "judge_version": _judge_version(ctx),
          "hunt": h.id if h is not None else None, "called": hunts.called(h) if h is not None else None,
          "floor": h.alert_floor if h is not None else ALERT_FLOOR,   # its report measures by it, however the hunt's moves
          "draft": str(draft) if draft is not None else None,
          "cases_version": index.get("version") if isinstance(index, dict) else None, "at_once": run.AT_ONCE,
          "phase": "running", "status": None, "ended": None, "why": None, "cases": [], "left_out": []}
    if not isinstance(index, dict):
        return _not_started(ctx, st, f"no cases: run `{HOUSE} eval cases` where the site's token is held")
    if h is None:
        return _not_started(ctx, st, f"the cases were read before hunts had places: run `{HOUSE} eval cases` again")
    if hunt_id is not None and hunt_id != h.id:
        return _not_started(ctx, st, f"the cases are those of {h.name} ({h.id}): run `{HOUSE} eval cases --hunt {hunt_id}` first")
    words = h.guidance
    if draft is not None:
        try:
            words = Path(draft).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as e:
            return _not_started(ctx, st, f"the draft {draft} cannot be read: {e}")
        st["judge_version"] = judge.judge_version(words, ctx.root)
    if not index["ids"]:
        return _not_started(ctx, st, "no cases: no answer stands yet")
    run._write(guidance_path(ctx, st), words)
    for cid in index["ids"]:
        c, why = _ready(ctx, st, cid, _by(index, cid))
        if why:
            st["left_out"].append({"id": cid, "why": why})
        else:
            st["cases"].append(c)
    if not st["cases"]:
        return _not_started(ctx, st, f"no case could be read ({len(st['left_out'])} left out); run `{HOUSE} eval cases` again")
    readings = sum(c["from_reading"] for c in st["cases"])
    if readings:
        st["reading_version"] = judge.reading_version(words, ctx.root)
    save(ctx, st)
    ctx.say("\n".join([f"started eval {st['id']}: {len(st['cases'])} cases, by judge {st['judge_version']}"
                       + (f", {readings} of them from their reading, by judge {st['reading_version']}" if readings else ""),
                       *(f"left out: {x['id']}: {x['why']}" for x in st["left_out"])]))
    return 0


def _ready(ctx: run.Ctx, st: dict, case_id: str, by: str) -> tuple[dict | None, str | None]:
    """One case for this eval: its input and photos where its judge reads them, and who gave its
    answer; or why it cannot be."""
    folder = case_dir(ctx, case_id)
    c = _read(folder / "case.json")
    if not isinstance(c, dict):
        return None, f"its case is not whole: run `{HOUSE} eval cases` again"
    text = _stored(folder, c["verdict"]["input_hash"])
    if text is None:
        return None, "its input does not hash to the hash its verdict names"
    record = _read(folder / "photos" / "photos.json")
    if not isinstance(record, dict):
        return None, "its photos were never fetched"
    files = [folder / "photos" / Path(f).name for f in record.get("files") or []]
    if not all(f.exists() for f in files):
        return None, "a photo it was given is missing"
    doc = json.loads(text)
    reads = _from_reading(doc)
    if _seen(folder, doc) is None:
        return None, f"its case is not whole: run `{HOUSE} eval cases` again"
    if reads:   # its photos wait: they are put there only for a judge who looks at them
        _lay(ctx, st, case_id, judge.for_judge(judge.Input(doc, text, c["verdict"]["input_hash"], []), None))
    note = None if reads else _lay_photos(ctx, st, case_id)
    return {"id": case_id, "thumb": c["answer"]["thumb"], "by": by, "verdict": c["verdict"], "photos_note": note, "from_reading": reads,
            "failed": None, "stages": {s: {"asked": 0, "refused": 0, "done": False, "tier": None, "score": None}
                                       for s in ("assess", "final")}}, None


def _lay(ctx: run.Ctx, st: dict, case_id: str, doc: dict) -> None:
    """A case's input where its judge reads it, without an earlier answer on this home or a note: those say what this case measures by."""
    seen = {**doc, "answers": []}
    seen.pop("notes", None)
    run._write(eval_dir(ctx, st) / case_id / "input.json", json.dumps(seen, indent=2, ensure_ascii=False) + "\n")


def _lay_photos(ctx: run.Ctx, st: dict, case_id: str) -> str:
    """A case's photos, and its input that names them, where a judge who looks reads them; and how many could be read. For a case from
    a reading only once a judge looks: at a verdict near the line, or for its final call."""
    folder = case_dir(ctx, case_id)
    doc = _seen(folder, json.loads((folder / "stored.json").read_text(encoding="utf-8")))
    record = _read(folder / "photos" / "photos.json")
    files = [folder / "photos" / Path(f).name for f in record.get("files") or []]
    staged = [eval_dir(ctx, st) / case_id / "photos" / f.name for f in files]
    for f, to in zip(files, staged):
        _place(f, to)
    text = judge.canonical(doc)
    seen = judge.for_judge(judge.Input(doc, text, judge.input_hash(text), photos_named(doc)),
                           {"files": [str(f) for f in staged], "of": record.get("of", len(files)), "read": len(files)})
    _lay(ctx, st, case_id, seen)
    return seen["photos_read"]


def _place(src: Path, dst: Path) -> None:
    """A kept photo in the eval's folder: the same file, linked, or a copy where it cannot be."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.unlink(missing_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)


def cmd_verdicts(ctx: run.Ctx) -> int:
    """Every verdict the window's judges wrote, checked by the run's own rules. One that passes is
    the case's new verdict for that stage (an assessment is also what its final call reads); one
    that does not is kept aside with its problems, and the judge is asked once more."""
    st = latest(ctx)
    step = expected(ctx, st)
    if step[0] != "verdicts":
        return _refuse(ctx, st, "eval verdicts")
    code, said = 0, []
    for case_id, stage in step[1]:
        c, file = _case(st, case_id), answer_path(ctx, st, case_id, stage)
        try:
            v = json.loads(file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            said.append(f"refused: {file} does not exist. The judge must write its verdict there.")
            code = max(code, 1)
            continue
        except (ValueError, UnicodeDecodeError) as e:
            code = max(code, _reject(ctx, st, c, stage, file, [f"the file is not JSON: {e}"], said.append))
            continue
        problems = schema.check_verdict(v, stage, c["stages"]["assess"]["tier"] if stage == "final" else None)
        if problems:
            code = max(code, _reject(ctx, st, c, stage, file, problems, said.append))
            continue
        if _moved(ctx, st):
            return _stop(ctx, st, CHANGED, said)
        if _stored(case_dir(ctx, case_id), c["verdict"]["input_hash"]) is None:
            return _stop(ctx, st, f"the kept input of {case_id} was changed during the eval", said)
        if stage == "assess" and c.get("from_reading"):   # as a run takes it (run._checked)
            v = judge.on_the_scale(v)
            looks = judge.photos_decide(v)
            if looks or (v["tier"] == "opportunity" and c["verdict"]["stage"] == "final"):
                c["photos_note"] = _lay_photos(ctx, st, case_id)
            if looks:
                kept = state_dir(ctx, st["id"]) / case_id / "assess.reading.json"   # where the next judge can't read it
                kept.parent.mkdir(parents=True, exist_ok=True)
                file.replace(kept)
                c["from_reading"] = False
                c["stages"][stage].update(asked=0, refused=0)
                save(ctx, st)
                said.append(f"judged: {case_id} {stage} {v['tier']} ({int(v['score'])}) from its reading is near the line: its photos decide")
                continue
        c["stages"][stage].update(done=True, tier=v["tier"], score=int(v["score"]))
        if stage == "assess":
            run._write(eval_dir(ctx, st) / case_id / "assessor.json", json.dumps(v, indent=2, ensure_ascii=False) + "\n")
        save(ctx, st)
        said.append(f"judged: {case_id} {stage} {v['tier']} ({int(v['score'])})")
    ctx.say("\n".join(said))
    return code


def cmd_fail(ctx: run.Ctx, why: str) -> int:
    st = latest(ctx)
    if st is None or st["phase"] == "ended":
        ctx.say("no eval is under way; nothing to fail")
        return 0
    why = run._quote(why) or "no reason given"
    _end(ctx, st, "failed", why)
    ctx.say(f"failed: {why}")
    return 0


def _reject(ctx: run.Ctx, st: dict, c: dict, stage: str, file: Path, problems: list[str], say) -> int:
    hs = c["stages"][stage]
    n = 1
    while file.with_name(f"{file.name}.rejected-{n}").exists():
        n += 1
    kept = file.with_name(f"{file.name}.rejected-{n}")
    file.replace(kept)
    notes = eval_dir(ctx, st) / c["id"] / f"{stage}.problems.txt"
    run._write(notes, "".join(f"- {p}\n" for p in problems))
    hs["refused"] += 1
    if hs["refused"] >= REFUSALS:
        c["failed"] = f"{stage}: two answers were refused"
        then = (f"This is the second refusal for {c['id']} {stage}: the case is not judged in this eval. "
                f"Run `{HOUSE} eval next`.")
    else:
        then = f"This is the first refusal for {c['id']} {stage}. Run `{HOUSE} eval next`: it asks the judge again."
    save(ctx, st)
    say("\n".join([f"refused: {file} does not fit the verdict schema and its rules.", *(f"- {p}" for p in problems),
                   f"Kept as {kept}; the problems are in {notes}.", then]))
    return 1


def _stop(ctx: run.Ctx, st: dict, why: str, said: list) -> int:
    _end(ctx, st, "stopped", why)
    ctx.say("\n".join([*said, f"stopped: {why}. Run `{HOUSE} eval next`."]))
    return 1


def _not_started(ctx: run.Ctx, st: dict, why: str) -> int:
    _end(ctx, st, "not_started", why)
    ctx.say(f"not started: {why}")
    return 1


def _end(ctx: run.Ctx, st: dict, status: str, why: str | None = None) -> None:
    st.update(phase="ended", status=status, ended=ctx.now(), why=why)
    save(ctx, st)
    if status == "done":
        run._write(state_dir(ctx, st["id"]) / "report.txt", report(st) + "\n")
