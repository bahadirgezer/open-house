"""`house rooms`: on which sides of its building each of a home's rooms is, read from its photos.

    python -m house rooms --run                    the scheduled run's last step, after `readings --run`, in that run's lease
    python -m house rooms [--apply] [--most N]     by hand, on a Mac where Claude Code is signed in: the homes that wait, in a lease of its own

The run's step is a command that `next` prints again after every window of readers. Each time it checks what the readers of the last window
wrote (house/sun/orient.py `problems`), sends what stands, and prepares the folders of the next homes; `next` then starts a reader for
each, AT_ONCE of them together. An answer that cannot be so goes back to its reader once, with what is wrong. Which homes, and the best
first, is the site's answer: homes worth opening, whose sides the maps gave and whose photos were read room by room (house/readings.py), and
which no reader of this edition has looked at with that reading and that building. A home where a person set a room is read too: their word
stands over the reader's, and the other rooms get filled in. A row goes back with the reading it is of (`of`): where the photos were read anew
meanwhile the site calls it stale and stores nothing of it, and the home comes again, in the next run.

By hand each home is read by a `claude -p` of its own, READERS of them at once, with the same instructions and the same two tools.

A reader can open nothing but what is in out/rooms/ (.claude/hooks/run_agents.py), and is told the name of its own home's folder alone.
What that was made from stays beside the run's state, where no reader can touch it: an answer is held against that, never against a file
its reader could write.
"""

from __future__ import annotations

import json
import shutil
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from house import photos, reading, readings, run, site, upkeep
from house.place import NoAnswer, _send
from house.sun import maps, orient, step, sums

ROOMS_PER_RUN = 20            # homes a run has read: a day's new ones worth opening, and some of those that wait
ROOMS_FOR = 6 * 60_000        # ms a command prepares homes for: none is begun after them, and one takes about half a minute
AT_A_TIME = 5                 # rows a call: the site works out each home's hours of sun in the same request
MOST = 40                     # homes the site hands out a call (site/worker/lib/sun-read.ts MOST)
PAUSES = (3, 6)               # seconds before a map that stumbled is asked again
READERS = 5                   # by hand: readers at the same time
LAID_OUT = 2                  # by hand: homes laid out at the same time, so a portal is asked for two photos a second at most
# why a home is left with no sides. The first three stand until its photos are read anew; a map, a portal or a reader that gave nothing is asked again a day later
LEFT = {"answer": "whose reader gave no answer that could be", "photos": "with no photo left to read", "refused": "the site would not take",
        "maps": "that could not be read now"}
STALE = "whose photos were read anew meanwhile"


def _made(ctx, st: dict, home_id: str) -> Path:
    """What a home's folder was made from: the row the site gave, home.json as its reader got it, and what each side looks on."""
    return run.run_dir(ctx) / st["id"] / "rooms" / f"{home_id}.json"


def _facts(r: dict) -> dict:
    """The home as its reader is told it: the site's facts, and the two an ad's own fields have."""
    ads = [l.get("data") or {} for l in r["listings"]]
    return {**{k: r.get(k) for k in ("type", "bedrooms", "living_m2", "box")},
            **{k: next((d[k] for d in ads if d.get(k) is not None), None) for k in ("build_year", "floor")}}


def _patient(ctx):
    """The maps, each asked up to three times: the aerial photos' service answers 502 now and then. One that is silent is not asked again."""
    def get(url: str, params, client=None):   # the heights are asked for with a client: the run has its own
        for pause in PAUSES:
            try:
                return ctx.sun_get(url, params)
            except (maps.Gone, maps.TooLong):
                raise
            except NoAnswer:
                ctx.sleep(pause)
        return ctx.sun_get(url, params)
    return get


def _living(r: dict) -> list[str]:
    return [room["id"] for room in r["reading"]["rooms"] if "living" in room["is"]]


def _nothing_to_see(ctx, r: dict) -> dict | None:
    """The row of a home none of whose photos can tell a side, or that has no room to ask about: no reader is started for it."""
    if orient.asked(r["reading"]) and any(orient.to_open(r["reading"])):
        return None
    return _row(ctx, r, {**orient.kept({"seen": [], "rooms": [], "open": [], "floor": None}, r["sun"], r["listings"], r["reading"]), "looks": {}})


def _prepare(ctx, st: dict, r: dict) -> None:
    """One home's folder. Raises NoAnswer when a map or its photos' portal does not answer, and orient.NoPhotos when none of its photos is left."""
    made, shown = _made(ctx, st, r["property_id"]), run.rooms_dir(ctx, st, r["property_id"])
    shutil.rmtree(shown, ignore_errors=True)

    def fetch(urls: list[str], _: Path) -> dict:
        return photos.fetch_photos(urls, made.with_suffix(""), client=ctx.photo_client, sleep=ctx.sleep, most=orient.PHOTOS, give_up=photos.UNANSWERED)

    try:
        doc, looks = orient.prepare(shown, _facts(r), r["listings"], r["sun"], r["reading"], _patient(ctx), fetch)
    finally:
        shutil.rmtree(made.with_suffix(""), ignore_errors=True)
    run._write(made, json.dumps({"row": r, "doc": doc, "looks": looks}, ensure_ascii=False))


def _row(ctx, r: dict, more: dict) -> dict:
    """A home's row for the site. `of` is the reading it is of, whatever came of the look; `ads` and `photos` are the site's own count of what the home
    had when it handed it out."""
    return {"property_id": r["property_id"], "read_at": ctx.now(), "reader": orient.version(), "building": r["sun"]["building"], "of": r["of"],
            "ads": r["ads"], "photos": r["photos"], **more}


def _answer(ctx, st: dict, home_id: str, h: dict) -> dict | None:
    """The row of one home of the window, or None while its reader is to be asked (again). What an answer had better say otherwise (orient.wording) is asked
    for once, like an answer that cannot be so; it is no reason to lose the answer."""
    made = json.loads(_made(ctx, st, home_id).read_text(encoding="utf-8"))
    shown, r = run.rooms_dir(ctx, st, home_id), made["row"]
    file = shown / run.SIDES
    if h["asked"] and file.exists():
        try:
            said = json.loads(file.read_text(encoding="utf-8"))
            json.dumps(said, ensure_ascii=False).encode("utf-8")      # half a sign is JSON, and can be sent to nobody
            found = orient.problems(said, made["doc"], r["reading"]) or (orient.wording(said, r["reading"]) if h["asked"] < run.MAX_ASKS else [])
        except (ValueError, RecursionError) as e:
            found = [f"the file is not JSON that can be read: {e}"]
        if not found:
            floor = orient.the_floor(_facts(r), orient.texts(r["listings"]), r["sun"]["top"])
            return _row(ctx, r, {**orient.kept(said, r["sun"], r["listings"], r["reading"], floor, r.get("type") == "house"), "looks": made["looks"]})
        file.replace(shown / "refused.json")
        run._write(shown / run.WRONG, "\n".join(found) + "\n")
        h["failed"] = h["asked"] >= run.MAX_ASKS
    if not h["failed"]:
        return None
    # A reader that wrote nothing, asked twice, says nothing of the home: its session was over, or its hours used up.
    return _row(ctx, r, {"why": "answer"} if (shown / run.WRONG).exists() else {"why": "maps", "error": "its reader wrote no answer"})


def _come(ctx, st: dict, home_id: str, h: dict) -> dict | None:
    """The same, whatever is in an answer: a mistake of ours costs that home and not the step. What the mistake says may be an agent's words, and is said nowhere."""
    try:
        return _answer(ctx, st, home_id, h)
    except Exception as e:
        made = json.loads(_made(ctx, st, home_id).read_text(encoding="utf-8"))
        return _row(ctx, made["row"], {"why": "maps", "error": f"{type(e).__name__} in what its reader wrote"})


def _store(ctx, run_id: str, rows: list[dict], stale: set[str]) -> site.Answer:
    """The rows to the site, AT_A_TIME a call, until a call fails. When it refuses a call, each of its rows goes by itself, and the one it
    refuses again as a home left without sides: else that home would come back in every run. The homes whose reading is another one now are added
    to `stale`: nothing of them is stored."""
    def send(some: list[dict]) -> site.Answer:
        a = _send(ctx, lambda: ctx.site.rooms(run_id, some))
        stale.update(a.data.get("stale") or () if a.ok else ())
        return a

    for start in range(0, len(rows), AT_A_TIME):
        some = rows[start:start + AT_A_TIME]
        a = send(some)
        if a.outcome == site.REFUSED:
            for i, r in enumerate(some, start):
                a = send([r])
                if a.outcome == site.REFUSED:
                    ctx.say(f"rooms: the site refused {r['property_id']}")
                    rows[i] = r = {k: r[k] for k in ("property_id", "read_at", "reader", "building", "of", "ads", "photos")} | {"why": "refused", "error": (a.detail or "")[:200]}
                    a = send([r])
                if not a.ok:
                    return a
        if not a.ok:
            return a
    return a


def _counted(rows: list[dict], living: dict[str, list[str]], stale: set[str]) -> dict:
    """What some rows came to. `living`: the ids of each home's living rooms."""
    took = [r for r in rows if r["property_id"] not in stale]
    return {"asked": len(rows), "living": sum(1 for r in took if not set(living.get(r["property_id"]) or ()).isdisjoint(r.get("rooms") or ())),
            "placed": sum(len(r.get("rooms") or ()) for r in took), "stale": len(rows) - len(took), **{why: sum(1 for r in took if r.get("why") == why) for why in LEFT}}


def _said(c: dict) -> list[str]:
    n = c.get("asked", 0) - sum(c.get(why, 0) for why in (*LEFT, "stale"))
    more = c.get("placed", 0) - c.get("living", 0)
    return [f"{n} {'home' if n == 1 else 'homes'} read: the living room of {c.get('living', 0)}" + (f" and {more} other room{'' if more == 1 else 's'}" if more else ""),
            *(f"{c[why]} {said}" for why, said in (*LEFT.items(), ("stale", STALE)) if c.get(why)),
            *([f"{c['unread']} passed over: nobody has read their photos yet"] if c.get("unread") else [])]


def _unread(ctx, st: dict) -> str | None:
    """How many homes wait for a reading, where the site holds that step back from the run: no other line of the run says it then. One from before
    the readings does not know, and says no."""
    if "readings" in (st.get("steps_known") or ()):
        return None
    a = ctx.site.readings_to_do(reading.EDITION, 0)
    n = a.data.get("waiting", 0) if a.ok else 0
    return f"{upkeep._plural(n, 'home waits', 'homes wait')} for a reading of {'its' if n == 1 else 'their'} photos, which the site holds back" if n else None


def cmd_run(ctx) -> int:
    st, u, code = upkeep._begin(ctx, "rooms")
    if code is not None:
        return code
    report = _run(ctx, st, u)
    if report is None:           # readers are to be started, or asked again, and then the step goes on: that is no step that never finishes
        u["tries"] = 0
        run.save(ctx, st)
        ctx.say(f"rooms: {len(u['window'])} to be read now")
        return 0
    return report if isinstance(report, int) else upkeep._end(ctx, st, "rooms", report)


def _run(ctx, st: dict, u: dict):
    """The step's report once it is done, None while readers are to be started, or an exit code when the lease was lost."""
    c, window, taken, began = u["counts"], u.setdefault("window", {}), u.setdefault("taken", []), ctx.now()

    def send(rows: list[dict]) -> int | str | None:
        """Sent, then counted: stopped between the two, the step sends them once more, and the site keeps one row a home. What ends the step, or None."""
        stale: set[str] = set()
        a = _store(ctx, st["id"], rows, stale) if rows else None
        if a is not None and a.ok:
            upkeep._add(c, _counted(rows, {i: h.get("living") or [] for i, h in window.items()}, stale))
            for r in rows:
                window.pop(r["property_id"], None)
                shutil.rmtree(run.rooms_dir(ctx, st, r["property_id"]), ignore_errors=True)
        run.save(ctx, st)
        if a is None or a.ok:
            return None
        return run._trouble(ctx, st, "rooms: the lease was lost") if a.outcome == site.BUSY else upkeep._batch_failed(a)

    stopped = send([row for i, h in list(window.items()) if (row := _come(ctx, st, i, h))])
    if isinstance(stopped, int) or window and not stopped:
        return stopped
    room = 0 if stopped else max(0, min(run.AT_ONCE, ROOMS_PER_RUN - c.get("asked", 0)))
    a = ctx.site.rooms_to_do(sums.VERSION, orient.version(), room and room + c.get("stale", 0))      # those that were stale come first again
    if not a.ok:
        return upkeep._skipped(c, stopped or f"the site's homes could not be read: {a}")
    left, missed = [], []
    for r in [r for r in a.data.get("rows", []) if r["property_id"] not in taken][:room]:      # once a run, whatever the site made of it
        if len(missed) >= upkeep.UNANSWERED or ctx.now() - began >= ROOMS_FOR:
            break
        taken.append(r["property_id"])
        run.save(ctx, st)      # cut off in the middle of it, the step goes on with the next
        if not r.get("reading"):       # a site from before the readings, or one whose reading went meanwhile: it comes again when it has one
            upkeep._add(c, {"unread": 1})
            continue
        try:
            if row := _nothing_to_see(ctx, r):
                left.append(row)
                continue
            _prepare(ctx, st, r)
            window[r["property_id"]], missed = {"asked": 0, "failed": False, "living": _living(r)}, []
        except orient.NoPhotos:
            left.append(_row(ctx, r, {"why": "photos"}))
        except Exception as e:   # a map that is silent, or one odd home: neither stops the step, and three in a row do
            missed.append(type(e).__name__)
            left.append(_row(ctx, r, {"why": "maps", "error": f"{type(e).__name__}: {e}"[:200]}))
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
    return run.upkeep_report("stopped" if stopped else "ok", c.get("living", 0), c.get("asked", 0), waiting, 0, upkeep._join([*_said(c), _unread(ctx, st)], waiting, stopped))


# ---------------------------------------------------------------- by hand

def by_itself(folder: Path, task: str) -> str:
    """One reader as a program of its own, as the agents that read the photos are."""
    return readings.by_itself(orient.AGENT.stem, folder, task)


def _by_hand(ctx, st: dict, r: dict, laying_out: threading.Semaphore) -> dict:
    """One home from its photos to its row, whatever comes of it."""
    home_id, h = r["property_id"], {"asked": 0, "failed": False}
    folder = run.rooms_dir(ctx, st, home_id)
    try:
        if row := _nothing_to_see(ctx, r):
            return row
        with laying_out:
            _prepare(ctx, st, r)
        while True:
            last = by_itself(folder, orient.task(".", run.WRONG if (folder / run.WRONG).exists() else None))
            h["asked"] += 1
            if not (folder / run.SIDES).exists():
                h["failed"] = h["asked"] >= run.MAX_ASKS
                ctx.say(f"  rooms: a reader wrote no answer: {last}")      # not signed in, or its hours used up: whoever runs this has to read why
            if row := _answer(ctx, st, home_id, h):
                return row
    except orient.NoPhotos:
        return _row(ctx, r, {"why": "photos"})
    except Exception as e:
        return _row(ctx, r, {"why": "maps", "error": f"{type(e).__name__}: {e}"[:200]})
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def cmd_rooms(ctx, apply: bool = False, most: int | None = None) -> int:
    a = ctx.site.rooms_to_do(sums.VERSION, orient.version(), 0)
    if not a.ok:
        ctx.say(f"rooms: reading the site's homes failed: {a}")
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
        ctx.say(f"rooms: the run of {start:%H:%M} is about to start: run it again after that" if now >= until else f"rooms: the lease was not given: {a}")
        return 1
    c, why, laying_out, stale, taken = {}, None, threading.Semaphore(LAID_OUT), set(), set()
    try:
        while why is None and ctx.now() < until and (most is None or c.get("asked", 0) < most):
            n = min(2 * READERS, (most or 10**6) - c.get("asked", 0))
            a = ctx.site.rooms_to_do(sums.VERSION, orient.version(), min(MOST, n + len(stale)))
            waiting = a.data.get("waiting", 0) if a.ok else waiting
            some = [r for r in a.data["rows"] if r["property_id"] not in taken][:n] if a.ok else []      # once a pass, whatever the site made of it
            taken.update(r["property_id"] for r in some)
            upkeep._add(c, {"unread": sum(1 for r in some if not r.get("reading"))})
            some = [r for r in some if r.get("reading")]
            if not some:
                why = None if a.ok else f"the site's homes could not be read: {a}"
                break
            with ThreadPoolExecutor(READERS) as pool:
                rows = list(pool.map(lambda r: _by_hand(ctx, head, r, laying_out), some))
            # If the map service handled part of the batch, retry the rest now to avoid waiting for another run.
            if 0 < sum(r.get("why") == "maps" for r in rows) < len(rows):
                rows = [_by_hand(ctx, head, r, laying_out) if row.get("why") == "maps" else row for r, row in zip(some, rows)]
            a = lease()
            before = len(stale)
            a = _store(ctx, head["id"], rows, stale) if a.ok else a
            if not a.ok:
                why = f"the site did not take a batch ({a})"
                break
            upkeep._add(c, _counted(rows, {r["property_id"]: _living(r) for r in some}, stale))
            waiting -= len(rows) - (len(stale) - before)
            ctx.say(f"  rooms: {upkeep._join(_said(c), max(0, waiting), None)}")
            if sum(r.get("why") == "maps" for r in rows) == len(rows) >= upkeep.UNANSWERED:
                why = f"not one home of a batch could be read ({rows[-1]['error']})"
    except BaseException as e:     # stopped by a hand or a mistake: the lease keeps nobody out
        why = f"by {type(e).__name__}"
        raise
    finally:
        shutil.rmtree(run.run_dir(ctx) / head["id"], ignore_errors=True)
        said = "rooms: " + upkeep._join(_said(c), max(0, waiting), why)
        done = _send(ctx, lambda: ctx.site.finish(head, "failed" if why else "done", said[:2000], ctx.now()))
        ctx.say(said + ("" if done.ok else f"; ending the run failed: {done}"))
    return 1 if why else 0
