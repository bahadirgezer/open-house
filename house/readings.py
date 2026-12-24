"""`house readings`: which rooms a home has and which photo shows which, read once from its photos.

    python -m house readings --run                    the scheduled run's step after `sun --run`, in that run's lease
    python -m house readings [--apply] [--most N]     by hand, on a Mac where Claude Code is signed in: the homes that wait, in a lease of its own

The run's step is a command that `next` prints again after every round of agents. Each time it checks what they wrote (house/reading.py), sends the
homes that are done, and lays out others in their place, AT_ONCE homes at a time; `next` then starts the agents that are due, all together: for a new
home its reader and its checker, who know nothing of each other, and for one where an alarm rang its examiner. An answer that breaks what others read
goes back once, with what is wrong. Without a reader's answer there is no reading; without the checker's or the examiner's there is one all the same,
and what stays open is told in it. A home whose photos were all read before gets no agent: only their new addresses are sent.

Which homes, and the best first, is the site's answer. A home whose portal keeps photos back or takes too long over them, or whose reader wrote nothing
at all, comes again a day later; one whose reader's two answers were refused, when it has more to read.

Each agent finds its own folder under out/rooms/<run>/<home>/ and nothing else (.claude/hooks/run_agents.py). What the folders were made from, and
each answer that stands, lies beside the run's state, where no agent comes. By hand the agents are programs, `claude -p`, with the same files as their
instructions and the same two tools.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from house import agents, photos, reading, run, site, upkeep
from house.place import NoAnswer, _send
from house.sun import step

READINGS_PER_RUN = 20         # homes a run has read: a day's new ones worth opening, and some of those that wait
READINGS_FOR = 4 * 60_000     # ms a command lays homes out for: none is begun after them. One takes about half a minute, and five where a portal is silent
HOME_FOR = 5 * 60_000         # ms a home's photos may take, twice what the longest ad needs: with those before it still inside the ten minutes of a command
A_BATCH = 5                   # rows a call: the site takes eight, and a reading is some 15 KB
HANDED = 40                   # homes a call: the site hands out no more
PROGRAMS = 5                  # by hand: agents at the same time
LAID_OUT = 2                  # by hand: homes laid out at the same time, so a portal is asked for two photos a second at most
AGENT_FOR = 600               # seconds an agent by hand has
# why a home is left with no reading. The first three stand until the home has more to read; the last is tried again a day later
LEFT = {"answer": "whose reader gave no answer that could be", "photos": "with no photo left to read", "refused": "the site would not take",
        "portal": "that could not be read now"}
TOLD = ("property_id", "read_at", "reader", "ads")      # what every row has


def _kept(ctx, st: dict, home_id: str) -> Path:
    """What a home's folders were made from, and the answers of its agents that stand."""
    return run.run_dir(ctx) / st["id"] / "readings" / home_id


def _put(file: Path, doc) -> None:
    run._write(file, json.dumps(doc, ensure_ascii=False))


def _got(file: Path):
    return json.loads(file.read_text(encoding="utf-8")) if file.exists() else None


def _row(ctx, r: dict, more: dict) -> dict:
    return {"property_id": r["property_id"], "read_at": ctx.now(), "reader": reading.EDITION, "ads": reading.counted(r["listings"]), **more}


def _none(ctx, r: dict, why: str, error: str | None = None) -> dict:
    """The row of a home left without a reading."""
    return _row(ctx, r, {"why": why, **({"error": reading.fit(error, 200)} if error else {})})


def _asks(*who: str) -> dict:
    return {w: {"asked": 0, "state": "wait"} for w in who}


def _lay_out(ctx, st: dict, r: dict) -> dict | int:
    """One home's folders, and how many photos it has; or, when every photo was read before, its row at once. Raises NoAnswer when its portal keeps
    some back, TimeoutError when they take longer than HOME_FOR, and reading.NoPhotos when none is left."""
    kept, shown = _kept(ctx, st, r["property_id"]), run.rooms_dir(ctx, st, r["property_id"])
    fetched, until = kept / "fetched", (ctx.now() + HOME_FOR) / 1000
    shutil.rmtree(kept, ignore_errors=True)

    def fetch(urls: list[str], folder: Path) -> dict:
        got = {}
        for _ in range(2):      # one that stumbled is asked for once more; those that came are on disk. A host that answers nothing is left alone
            got = photos.fetch_photos(urls, folder, client=ctx.photo_client, sleep=ctx.sleep, clock=lambda: ctx.now() / 1000, most=len(urls),
                                      give_up=photos.UNANSWERED, until=until)
            if not 0 < got["silent"] < photos.UNANSWERED:
                break
        return got

    try:
        shots, there = reading.gathered(r["listings"], fetched, fetch)
        if (same := reading.known(shots, r.get("prints"))) is not None:
            return _row(ctx, r, {"same": same})
        reading.lay_out(kept, shown, r, shots)
    finally:
        shutil.rmtree(fetched, ignore_errors=True)
    _put(kept / "made.json", {"row": r, "all": there, "shots": [[s.print, s.url, s.w, s.h] for s in shots]})
    return len(shots)


def _checked(who: str, file: Path, kept: Path, many: int) -> tuple[object, list[str]]:
    """What one agent wrote, cut to what may be sent, and what is wrong with it."""
    try:
        said = json.loads(file.read_text(encoding="utf-8"))
        said = reading.trimmed(said, reading.shape(who))
        json.dumps(said, ensure_ascii=False).encode("utf-8")      # half a sign is JSON, and can be sent to nobody
    except (OSError, ValueError, RecursionError) as e:
        return None, [f"the file is not JSON that can be read: {e}"[:300]]
    if who == "examiner":
        return said, reading.examined_problems(said, _got(kept / "reader.json"), _got(kept / "points.json"), many)
    return said, (reading.problems if who == "reader" else reading.check_problems)(said, many)


def _taken(ctx, st: dict, home_id: str, h: dict) -> dict | None:
    """The row of one home of the window, or None while an agent of it is to be asked (again)."""
    kept, shown, asks = _kept(ctx, st, home_id), run.rooms_dir(ctx, st, home_id), h["asks"]
    made = _got(kept / "made.json")
    turn = {"examiner": asks["examiner"]} if "examiner" in asks else asks      # what the first two write once it looks is compared with nothing
    for who, a in turn.items():
        file, last = shown / who / reading.ANSWERS[who], a["asked"] >= run.MAX_ASKS
        if a["state"] == "done" or not a["asked"] or a["state"] == "failed" and not file.exists():      # `next` gave it up, and it may have answered since
            continue
        said, found = _checked(who, file, kept, h["photos"]) if file.exists() else (None, None)
        if found:
            file.replace(file.with_name(reading.REFUSED))
            run._write(file.with_name(reading.WRONG), "\n".join(found) + "\n")
        if found or found is None:
            a["state"] = "failed" if last else "wait"
        else:
            if who == "reader":
                said, h["mended"] = reading.mended(said)
                said = reading.spared(said, made["row"].get("bedrooms"))
            _put(kept / f"{who}.json", said)
            a["state"] = "done"
    if asks["reader"]["state"] == "failed":
        wrong = shown / "reader" / reading.WRONG
        return _none(ctx, made["row"], "answer", wrong.read_text(encoding="utf-8")) if wrong.exists() else _none(ctx, made["row"], "portal", "its reader wrote no answer")
    if any(a["state"] == "wait" for a in asks.values()):
        return None
    first, second = _got(kept / "reader.json"), _got(kept / "checker.json")
    if "examiner" not in asks and (points := reading.alarms(first, second, made["row"].get("bedrooms"), reading.show_flat(made["row"]["listings"]))):
        _put(kept / "points.json", points)
        reading.lay_open(kept, shown, first, points)
        asks |= _asks("examiner")
        return None
    points, examined = _got(kept / "points.json") or [], _got(kept / "examiner.json")
    after, rang, moved = reading.settled(first, examined, points) if points else (first, [], [])
    after, drawn = reading.own(after, made["row"].get("bedrooms"), reading.outside(made["row"]["listings"]))
    shots = [reading.Shot(*s) for s in made["shots"]]
    return _row(ctx, made["row"], {"reading": reading.reading(after, shots, rang, made["all"]),
                                   "trace": reading.trace(checker=second, points=points, examiner=examined, moved=moved, mended=[*h["mended"], *drawn], asks={w: a["asked"] for w, a in asks.items()})})


def _come(ctx, st: dict, home_id: str, h: dict) -> dict | None:
    """The same, whatever is in an answer: a mistake of ours costs that home and not the step. What the mistake says may be an agent's words, and is said nowhere."""
    try:
        return _taken(ctx, st, home_id, h)
    except Exception as e:
        return _none(ctx, _got(_kept(ctx, st, home_id) / "made.json")["row"], "portal", f"{type(e).__name__} in what its agents wrote")


def _store(ctx, run_id: str, rows: list[dict]) -> tuple[site.Answer, list[str]]:
    """The rows to the site, A_BATCH a call, until a call fails, and the homes it would not take because their ads were parted meanwhile. When it refuses
    a call, each of its rows goes by itself, and the one it refuses again as a home left without a reading: else that home would come back in every run."""
    stale: list[str] = []

    def send(some: list[dict]) -> site.Answer:
        a = _send(ctx, lambda: ctx.site.readings(run_id, some))
        if a.ok:
            stale.extend(a.data.get("stale") or [])
        return a

    for start in range(0, len(rows), A_BATCH):
        some = rows[start:start + A_BATCH]
        a = send(some)
        if a.outcome == site.REFUSED:
            for i, r in enumerate(some, start):
                a = send([r])
                if a.outcome == site.REFUSED:
                    ctx.say(f"readings: the site refused {r['property_id']}")
                    rows[i] = {k: r[k] for k in TOLD} | {"why": "refused", "error": reading.fit(a.detail or "", 200) or None}
                    a = send([rows[i]])
                if not a.ok:
                    return a, stale
        if not a.ok:
            return a, stale
    return a, stale


def _counted(rows: list[dict], stale: list[str]) -> dict:
    here = [r for r in rows if r["property_id"] not in stale]
    traces = [r["trace"] for r in here if "reading" in r]
    return {"asked": len(rows), "stale": len(rows) - len(here), "read": len(traces), "same": sum("same" in r for r in here), "unchecked": sum("checker" not in t for t in traces),
            "examined": sum("points" in t for t in traces), "again": sum(n > 1 for t in traces for n in t["asks"].values()), **{why: sum(r.get("why") == why for r in here) for why in LEFT}}


def _said(c: dict) -> list[str]:
    more = {"examined": "in doubt, and looked into", "unchecked": "without a second look", "again": "asked twice", "same": "with nothing new", **LEFT,
            "stale": "whose ads were parted meanwhile"}
    return [f"{c.get('read', 0)} {'home' if c.get('read') == 1 else 'homes'} read", *(f"{c[k]} {said}" for k, said in more.items() if c.get(k))]


def _forget(ctx, st: dict, home_id: str) -> None:
    for folder in (run.rooms_dir(ctx, st, home_id), _kept(ctx, st, home_id)):
        shutil.rmtree(folder, ignore_errors=True)


def cmd_run(ctx) -> int:
    st, u, code = upkeep._begin(ctx, "readings")
    if code is not None:
        return code
    report = _run(ctx, st, u)
    if report is None:           # agents are to be started, or asked again, and then the step goes on: that is no step that never finishes
        u["tries"] = 0
        run.save(ctx, st)
        ctx.say(f"readings: {len(u['window'])} {'home' if len(u['window']) == 1 else 'homes'} to be looked at now")
        return 0
    return report if isinstance(report, int) else upkeep._end(ctx, st, "readings", report)


def _run(ctx, st: dict, u: dict):
    """The step's report once it is done, None while agents are to be started, or an exit code when the lease was lost."""
    c, window, taken, began = u["counts"], u.setdefault("window", {}), u.setdefault("taken", []), ctx.now()

    def send(rows: list[dict]) -> int | str | None:
        """Sent, then counted: stopped between the two, the step sends them once more, and the site keeps one row a home. What ends the step, or None."""
        a, stale = _store(ctx, st["id"], rows) if rows else (None, [])
        if a is not None and a.ok:
            upkeep._add(c, _counted(rows, stale))
            for r in rows:
                window.pop(r["property_id"], None)
                _forget(ctx, st, r["property_id"])
        run.save(ctx, st)
        if a is None or a.ok:
            return None
        return run._trouble(ctx, st, "readings: the lease was lost") if a.outcome == site.BUSY else upkeep._batch_failed(a)

    stopped = send([row for i, h in list(window.items()) if (row := _come(ctx, st, i, h))])
    if isinstance(stopped, int):
        return stopped
    room = 0 if stopped else max(0, min(run.AT_ONCE - len(window), READINGS_PER_RUN - len(taken)))
    if window and not room and not stopped:
        return None
    a = ctx.site.readings_to_do(reading.EDITION, room and min(HANDED, room + len(window) + c.get("stale", 0)))      # those it does not know to be read yet come first again
    if not a.ok and window and not stopped:
        return None              # those that are laid out are read first
    if not a.ok:
        return upkeep._skipped(c, stopped or f"the site's homes could not be read: {a}")
    left, missed = [], u.setdefault("missed", [])      # over all its commands: one has time for two homes of a portal that is silent
    for r in [r for r in a.data.get("rows", []) if r["property_id"] not in taken][:room]:      # once a run, whatever the site made of it
        if len(missed) >= upkeep.UNANSWERED or ctx.now() - began >= READINGS_FOR:
            break
        taken.append(r["property_id"])
        run.save(ctx, st)      # cut off in the middle of it, the step goes on with the next
        try:
            laid = _lay_out(ctx, st, r)
            if isinstance(laid, dict):
                left.append(laid)
            else:
                window[r["property_id"]] = {"photos": laid, "asks": _asks("reader", "checker")}
            missed.clear()
        except reading.NoPhotos:
            left.append(_none(ctx, r, "photos"))
            missed.clear()
        except Exception as e:   # a portal that is silent, or one odd home: neither stops the step, and three in a row do
            missed.append(type(e).__name__)
            left.append(_none(ctx, r, "portal", f"{type(e).__name__}: {e}"[:200]))
        run.save(ctx, st)
    lost = send(left)
    if isinstance(lost, int):
        return lost
    # A site that takes no answers ends the step, whoever still waits to be sent: asked for ever, it would keep the lease from the next run.
    stopped = stopped or lost
    if (window or left and len(missed) < upkeep.UNANSWERED) and not stopped:
        return None
    stopped = stopped or (f"three homes in a row could not be laid out ({missed[-1]})" if len(missed) >= upkeep.UNANSWERED else None)
    waiting = max(0, a.data.get("waiting", 0) - len(left))
    return run.upkeep_report("stopped" if stopped else "ok", c.get("read", 0), c.get("asked", 0), waiting, 0, upkeep._join(_said(c), waiting, stopped))


# ---------------------------------------------------------------- by hand

def by_itself(agent: str, folder: Path, task: str) -> str:
    """One agent as a program of its own: its file as its instructions, the model that names, one folder, and Read and Write alone. What the program said
    when it failed; never what the agent said, who has read strangers' words."""
    _, head, told = (reading.ROOT / ".claude" / "agents" / f"{agent}.md").read_text(encoding="utf-8").split("---\n", 2)
    model = re.search(r"^model:\s*(\S+)", head, re.M)[1]
    try:
        done = agents.run(["-p", task, "--model", model, "--system-prompt", told, "--tools", "Read,Write", "--permission-mode", "acceptEdits", "--restricted",
                           "--strict-mcp-config", "--no-session-persistence"], folder, AGENT_FOR)
    except subprocess.TimeoutExpired:
        return f"stopped after {AGENT_FOR} s"
    if not done.returncode:
        return "it ended without one"
    why = done.stdout.strip() or done.stderr.strip()      # that nobody is signed in stands in the first
    return reading.fit(f"exit {done.returncode}" + (f": {why}" if why else ""), 200)


def _by_hand(ctx, st: dict, r: dict, laying_out: threading.Semaphore, programs: threading.Semaphore) -> dict:
    """One home from its photos to its row, whatever comes of it."""
    home_id = r["property_id"]
    shown = run.rooms_dir(ctx, st, home_id)

    def ask(who: str) -> None:
        a, folder = h["asks"][who], shown / who
        with programs:
            last = by_itself(reading.AGENTS[who], folder, reading.task(who, ".", h["photos"], (folder / reading.WRONG).exists()))
        a["asked"] += 1
        if not (folder / reading.ANSWERS[who]).exists():        # not signed in, or its hours used up: whoever runs this has to read why
            ctx.say(f"  readings: a {reading.AGENTS[who]} wrote no answer: {last}")

    try:
        with laying_out:
            laid = _lay_out(ctx, st, r)
        if isinstance(laid, dict):
            return laid
        h = {"photos": laid, "asks": _asks("reader", "checker")}
        while True:
            with ThreadPoolExecutor(2) as pool:
                list(pool.map(ask, [who for who, a in h["asks"].items() if a["state"] == "wait"]))
            if row := _come(ctx, st, home_id, h):
                return row
    except reading.NoPhotos:
        return _none(ctx, r, "photos")
    except Exception as e:
        return _none(ctx, r, "portal", f"{type(e).__name__}: {e}")
    finally:
        _forget(ctx, st, home_id)


def cmd_readings(ctx, apply: bool = False, most: int | None = None) -> int:
    a = ctx.site.readings_to_do(reading.EDITION, 0)
    if not a.ok:
        ctx.say(f"readings: reading the site's homes failed: {a}")
        return 1
    waiting = a.data.get("waiting", 0)
    ctx.say(f"{waiting} home{'' if waiting == 1 else 's'} to read")
    if not apply:
        ctx.say("nothing read, nothing sent: run it again with --apply")
        return 0
    now = ctx.now()
    start = step.next_run(now)
    until = int(start.timestamp() * 1000) - step.BEFORE_A_RUN
    head = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": "mac", "started": now, "sha": ctx.sha(), "hunts": []}

    def lease() -> site.Answer:
        """For as long as a batch may take, and over before the run starts, also when this pass dies and never gives it back."""
        return ctx.site.start(head, max(1, min(step.LEASE_MINUTES, (int(start.timestamp() * 1000) - ctx.now()) // 60_000 - 1)))

    if now >= until or not (a := lease()).ok:
        ctx.say(f"readings: the run of {start:%H:%M} is about to start: run it again after that" if now >= until else f"readings: the lease was not given: {a}")
        return 1
    c, why, taken = {}, None, set()
    laying_out, programs = threading.Semaphore(LAID_OUT), threading.Semaphore(PROGRAMS)
    try:
        while why is None and ctx.now() < until and (most is None or len(taken) < most):
            n = min(2 * run.AT_ONCE, (most or 10**6) - len(taken))
            a = ctx.site.readings_to_do(reading.EDITION, min(HANDED, n + c.get("stale", 0)))
            waiting = a.data.get("waiting", 0) if a.ok else waiting
            rows = [r for r in a.data["rows"] if r["property_id"] not in taken][:n] if a.ok else []
            if not rows:
                why = None if a.ok else f"the site's homes could not be read: {a}"
                break
            taken |= {r["property_id"] for r in rows}
            with ThreadPoolExecutor(run.AT_ONCE) as pool:
                rows = list(pool.map(lambda r: _by_hand(ctx, head, r, laying_out, programs), rows))
            a, stale = lease(), []
            if a.ok:
                a, stale = _store(ctx, head["id"], rows)
            if not a.ok:
                why = f"the site did not take a batch ({a})"
                break
            upkeep._add(c, _counted(rows, stale))
            waiting -= len(rows) - len(stale)
            ctx.say(f"  readings: {upkeep._join(_said(c), max(0, waiting), None)}")
            if sum(r.get("why") == "portal" for r in rows) == len(rows) >= upkeep.UNANSWERED:
                why = f"not one home of a batch could be read ({rows[-1]['error']})"
    except BaseException as e:     # stopped by a hand or a mistake: the lease keeps nobody out
        why = f"by {type(e).__name__}"
        raise
    finally:
        shutil.rmtree(run.run_dir(ctx) / head["id"], ignore_errors=True)
        said = "readings: " + upkeep._join(_said(c), max(0, waiting), why)
        done = _send(ctx, lambda: ctx.site.finish(head, "failed" if why else "done", said[:2000], ctx.now()))
        ctx.say(said + ("" if done.ok else f"; ending the run failed: {done}"))
    return 1 if why else 0
