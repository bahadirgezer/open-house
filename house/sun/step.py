"""`house sun`: each home's sun worked out once, and kept on the site.

    python -m house sun [--apply] [--only HOME]    by hand, in a lease of its own: every home the site asks for
    python -m house sun --run                      the scheduled run's step, in that run's lease: a run's share of them

Which homes, and the best first, is the site's answer: never worked out, or by older sums, for another address or another
building, or a day after a map did not answer. A home takes about a second: the register's point, the outlines round it, three
squares of heights, and arithmetic. The flats of one building share all of it. Stopped, it begins again where it was, because the
site then asks only for what it does not have.

A service that gives three homes in a row no answer, or one that cannot be used, is not asked again, and the homes that need it
wait. A home whose maps did not all answer is kept as a failure with its reason, never as an open sky.
"""

from __future__ import annotations

import re
import sys
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from house import registers, run, site, upkeep
from house.place import NoAnswer, Watch, _send
from house.sun import maps, sums
from house.sun.lambert import to_lambert

SUNS_PER_RUN = 120            # homes a run works out: well inside SUNS_FOR at a second or two a home
SUNS_FOR = 6 * 60_000         # ms a run's step works them out for: no home is begun after them
HOME_UNTIL = 8 * 60_000       # ms after which it asks nothing more for a home begun before, and leaves it to the next run
STEP_FOR = 9 * 60_000         # ms after which it makes no more scores anew: a session's command has ten minutes
SUNS_A_BATCH = 10
PAUSE = 0.3                   # seconds between two homes
LEASE_MINUTES = 20
RENEW = 5 * 60_000            # ms after which a pass by hand renews its lease
RESCORES = 60                 # times a run asks the site to score homes again, eight a time
RUNS_AT = (8, 13)             # o'clock in Brussels: when the scheduled runs start (ROUTINE.md)
BEFORE_A_RUN = 15 * 60_000    # ms before that a pass by hand ends: the run then finds its place free, and the maps rested
POINTS_KEPT = 200             # points whose sides are kept while a pass goes on: the flats of one building come one after another
REFUSED_ROW = re.compile(r"sun (\d+) \(")

HEIGHTS = "the height map"
MAP = {"be-vl": "Flanders' building map", "be-bru": "Brussels' building map"}
REGISTER = {"be-vl": "Flanders' address register", "be-bru": "Brussels' address register"}
SUMS = "the sums"             # our own: a mistake of theirs is watched as a service is


class Late(Exception):
    """The step's time is spent in the middle of a home."""


def _region(r: dict) -> str:
    return "be-bru" if registers.region(r.get("postcode")) == "brussels" else "be-vl"


def needs(where: str) -> set[str]:
    """What a home of a region cannot do without."""
    return {HEIGHTS, SUMS, MAP[where], REGISTER[where]}


class Worker:
    """Works homes out one by one. It keeps how each service does, and what it found at a point. `until`: when it asks no more."""

    def __init__(self, ctx, until: int | None = None):
        self.ctx, self.watch, self.until = ctx, Watch(upkeep.UNANSWERED), until
        self.found: OrderedDict[tuple, dict] = OrderedDict()
        self.failed_at: tuple | None = None       # the building the last home failed at

    def open(self) -> list[str]:
        """The regions whose homes can be worked out: no service they need is out."""
        return [where for where in MAP if not needs(where) & self.watch.out().keys()]

    def waits(self, r: dict) -> bool:
        """Whether a service this home needs is out: it would only fail."""
        return _region(r) not in self.open()

    def row(self, r: dict) -> dict | None:
        """One home's row for the site: what the maps say, or the reason they do not. None when the time was spent halfway."""
        head = {"property_id": r["property_id"], "looked_up_at": self.ctx.now(), "address_key": r.get("address_key"), "asked": r.get("building")}
        asked: set[str] = set()
        failed: dict[str, str] = {}
        out = self.watch.out()
        building = tuple(r.get(k) for k in ("postcode", "street", "number"))
        last: str | None = None       # the service asked last: where its answer is no use, it is the one at fault

        def call(name: str, ask):
            nonlocal last
            if name in out:
                last = None
                raise NoAnswer(f"{name} was not asked: it {out[name]}")
            if self.until is not None and self.ctx.now() >= self.until:
                raise Late
            asked.add(name)
            last = name
            try:
                answer = ask()
            except maps.Gone:         # an answer: it does not have what was asked for
                raise
            except NoAnswer as e:
                failed[name] = f"did not answer ({e})"
                raise type(e)(f"{name}: {e}") from None
            failed.pop(name, None)
            return answer

        def get(url, params, client=None):
            name = HEIGHTS if url == maps.HEIGHTS else MAP["be-vl"] if url == maps.GRB else MAP["be-bru"] if url == maps.URBIS else REGISTER["be-vl"]
            return call(name, lambda: self.ctx.sun_get(url, params))

        def find(*address):
            def ask():
                said = self.ctx.building(*address)
                if said.outcome == registers.UNREACHABLE:
                    raise NoAnswer("no answer")
                return said
            return call(REGISTER[_region(r)], ask)

        try:
            at = maps.point(r, get, find)
            if at is None and r.get("lat") is not None and r.get("lon") is not None:
                at = maps.Place(*to_lambert(r["lat"], r["lon"]), known=False)
            if at is None or not (at.known or maps.covers(at.x, at.y)):
                return {**head, "version": sums.VERSION, "why": "address"}
            row = {**head, **self.at(at, r.get("building"), get, {"apartment": True, "house": False}.get(r.get("type")), r.get("year"))}
            asked.add(SUMS)
            return row
        except Late:
            return None
        except NoAnswer as e:
            if last is not None and last not in failed:
                failed[last] = f"gave an answer that is no use ({e})"
                return {**head, "error": f"{last}: {e}"[:300]}
            return {**head, "error": str(e)[:300]}
        except Exception as e:        # one odd home never stops the step: it is a failed look, and three in a row stop it
            asked.add(SUMS)
            failed[SUMS] = f"failed ({type(e).__name__}: {e})"[:200]
            return {**head, "error": f"{SUMS}: {type(e).__name__}: {e}"[:300]}
        finally:
            # The flats of one building fail together: of a service that says no more than one home does.
            if not failed or building != self.failed_at:
                self.watch.saw(asked, failed)
            self.failed_at = building if failed else None

    def at(self, at: maps.Place, wanted: str | None, get, flat: bool | None, built: int | None) -> dict:
        key = (round(at.x, 1), round(at.y, 1), wanted, at.known, at.also, at.unit, flat, built)
        if key not in self.found:
            self.found[key] = sums.work_out(at.x, at.y, None, get, wanted, at.known, self.ctx.sleep, at.also, at.unit, flat, built)
            while len(self.found) > POINTS_KEPT:
                self.found.popitem(last=False)
        return self.found[key]


def store(ctx, run_id: str, rows: list[dict]) -> tuple[site.Answer, dict[str, str]]:
    """A batch to the site. A row it refuses goes again as a failed look with the site's reason, once; refused as that too, it is
    left out. The last answer, and the homes refused, each with the site's words."""
    rows, said = list(rows), {}
    while True:
        a = _send(ctx, lambda: ctx.site.suns(run_id, rows))
        named = REFUSED_ROW.match(a.detail or "") if a.outcome == site.REFUSED else None
        n = int(named.group(1)) - 1 if named else -1
        if not 0 <= n < len(rows):
            return a, said
        r = rows[n]
        said[r["property_id"]] = a.detail
        if r.get("error"):
            rows.pop(n)
        else:
            rows[n] = {**{k: r[k] for k in ("property_id", "looked_up_at", "address_key", "asked")}, "error": f"the site refused it: {a.detail}"[:300]}


def _tally(rows: list[dict], refused: dict | None = None) -> dict:
    took = [r for r in rows if r["property_id"] not in (refused or {})]
    return {"asked": len(rows), "done": sum(1 for r in took if not r.get("error") and not r.get("why")),
            "unsure": sum(1 for r in took if r.get("why")), "unread": sum(1 for r in took if r.get("error")), "refused": len(rows) - len(took)}


def _others(ctx, worker: Worker, had: int, waiting: int) -> list[dict]:
    """Where a map of one region is out and the list is longer than its page, the homes of the other region by themselves: the
    page may have held none of them."""
    left = worker.open()
    a = ctx.site.sun_to_do(sums.VERSION, region=left[0]) if len(left) == 1 and had < waiting else None
    return a.data.get("rows", []) if a is not None and a.ok else []


def _said(c: dict) -> list[str]:
    return [f"{c.get('asked', 0)} worked out: {c.get('done', 0)} with their sides"
            + (f", {c['unsure']} whose building is not certain" if c.get("unsure") else "")
            + (f", {c['unread']} a map did not answer for" if c.get("unread") else "")
            + (f", {c['refused']} the site would not take" if c.get("refused") else "")]


def _rescore(ctx, run_id: str, most: int, until: int) -> site.Answer | None:
    """The scores that no longer stand for their rooms or the points, made anew on the site, home after home from where it was. The
    answer that stopped it, or None."""
    after: bool | str = True
    for _ in range(most):
        if ctx.now() >= until:
            return None
        a = _send(ctx, lambda: ctx.site.suns(run_id, [], rescore=after))
        if not a.ok:
            return a
        after = a.data.get("next")
        if not after:
            return None
    return None


def _no_use(c: dict) -> str | None:
    """Why the step is not well though nothing stopped it: not one home it looked at came to anything."""
    return "not one home came to anything" if c.get("asked") and not c.get("done") and not c.get("unsure") else None


# ---------------------------------------------------------------- the run's step

def cmd_run(ctx) -> int:
    st, u, code = upkeep._begin(ctx, "sun")
    if code is not None:
        return code
    report = _run(ctx, st, u)
    return report if isinstance(report, int) else upkeep._end(ctx, st, "sun", report)


def _run(ctx, st: dict, u: dict):
    c = u["counts"]
    a = ctx.site.sun_to_do(sums.VERSION)
    if not a.ok:
        return upkeep._skipped(c, f"the site's homes could not be read: {a}")
    todo, waiting = a.data.get("rows", []), a.data.get("waiting", 0)
    if u["pending"]:              # a batch under way when the step stopped: the site no longer asks for what landed
        still = {r["property_id"] for r in todo}
        upkeep._add(c, _tally([r for r in u["pending"] if r["property_id"] not in still]))
        u["pending"] = None
        run.save(ctx, st)

    began, stopped = ctx.now(), None
    worker = Worker(ctx, began + HOME_UNTIL)
    room, batch, looked = max(0, SUNS_PER_RUN - c.get("asked", 0)), [], 0

    def flush() -> int | None:
        nonlocal batch, stopped, waiting
        u["pending"] = [{k: r[k] for k in ("property_id", "why", "error") if r.get(k)} for r in batch]
        run.save(ctx, st)
        a, refused = store(ctx, st["id"], batch)
        if a.outcome == site.BUSY:
            return run._trouble(ctx, st, "sun: the lease was lost")
        if a.ok:
            upkeep._add(c, _tally(batch, refused))
            waiting -= len(batch)
            if len(refused) == len(batch):
                stopped = f"the site refused a whole batch ({len(refused)} homes)"
        else:
            stopped = upkeep._batch_failed(a)
        batch, u["pending"] = [], None
        run.save(ctx, st)
        return None

    def homes():
        yield from todo
        yield from _others(ctx, worker, len(todo), waiting)

    seen: set[str] = set()
    for r in homes():
        if stopped or looked >= room or ctx.now() - began >= SUNS_FOR:
            break
        if r["property_id"] in seen or worker.waits(r):
            continue
        seen.add(r["property_id"])
        if looked:
            ctx.sleep(PAUSE)
        row = worker.row(r)
        if row is None:
            break
        batch.append(row)
        looked += 1
        if len(batch) >= SUNS_A_BATCH and (code := flush()) is not None:
            return code
    if batch and not stopped and (code := flush()) is not None:
        return code
    if not stopped:
        a = _rescore(ctx, st["id"], RESCORES, began + STEP_FOR)
        if a is not None and a.outcome == site.BUSY:
            return run._trouble(ctx, st, f"sun: the lease was lost: {a.detail}")
        stopped = f"scores were not made anew ({a})" if a is not None else None
    out = [f"{name} {why}" for name, why in worker.watch.out().items()]
    stopped = "; ".join([*([stopped] if stopped else []), *out]) or _no_use(c)
    line = upkeep._join(_said(c), max(0, waiting), stopped)
    return run.upkeep_report("stopped" if stopped else "ok", c.get("done", 0), c.get("asked", 0), max(0, waiting), 0, line)


# ---------------------------------------------------------------- by hand

def next_run(now: int) -> datetime:
    """When the next scheduled run starts, on Brussels' clock."""
    here = datetime.fromtimestamp(now / 1000, ZoneInfo("Europe/Brussels"))
    starts = [(here + timedelta(days=d)).replace(hour=h, minute=0, second=0, microsecond=0) for d in (0, 1) for h in RUNS_AT]
    return next(s for s in starts if s > here)


def cmd_sun(ctx, apply: bool = False, only: str | None = None) -> int:
    a = ctx.site.sun_to_do(sums.VERSION, only)
    if not a.ok:
        ctx.say(f"sun: reading the site's homes failed: {a}")
        return 1
    todo, waiting = a.data.get("rows", []), a.data.get("waiting", 0)
    if only and not todo:
        ctx.say(f"sun: the site has no home {only} with a street and a number that is still for sale")
        return 1
    ctx.say(f"{waiting} home{'' if waiting == 1 else 's'} to work out")
    if not apply:
        ctx.say("nothing asked, nothing sent: run it again with --apply")
        return 0

    now = ctx.now()
    start = next_run(now)
    until = int(start.timestamp() * 1000) - BEFORE_A_RUN
    if now >= until and not only:
        ctx.say(f"sun: the run of {start:%H:%M} is about to start, and this would keep it out: run it again after that")
        return 1
    head = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": "mac", "started": now, "sha": ctx.sha(), "hunts": []}

    def minutes() -> int:
        """How long a lease to ask for: over before the run starts, also when this pass dies and never gives it back."""
        return max(1, min(LEASE_MINUTES, (int(start.timestamp() * 1000) - ctx.now()) // 60_000 - 1))

    a = ctx.site.start(head, minutes())
    if not a.ok:
        ctx.say(f"sun: the lease was not given: {a}")
        return 1
    worker, c, renewed, ended, tried = Worker(ctx, None if only else until), {}, now, False, set()

    def end(status: str, said: str) -> int:
        nonlocal ended
        ended = True
        a = _send(ctx, lambda: ctx.site.finish(head, status, said[:2000], ctx.now()))
        ctx.say(said + ("" if a.ok else f"; ending the run failed: {a}"))
        return 0 if status == "done" and a.ok else 1

    def line(stopped: str | None = None) -> str:
        return "sun: " + upkeep._join(_said(c), max(0, waiting), stopped)

    batch: list[dict] = []

    def flush() -> str | None:
        """The batch to the site; why the pass ends here, or None."""
        nonlocal batch, renewed, waiting
        if not batch:
            return None
        if ctx.now() - renewed >= RENEW:
            renewed = ctx.now()
            ctx.site.start(head, minutes())
        a, refused = store(ctx, head["id"], batch)
        for text in refused.values():
            ctx.say(f"  the site refused {text}")
        if not a.ok:
            return f"the site did not take a batch ({a})"
        upkeep._add(c, _tally(batch, refused))
        waiting -= len(batch)
        whole, batch = len(refused) == len(batch) > 1, []
        ctx.say(f"  {line()}")
        return "the site refused a whole batch" if whole else None

    try:
        late = False
        while todo and not late:
            for r in todo:
                tried.add(r["property_id"])
                if worker.waits(r):
                    continue
                if c or batch:
                    ctx.sleep(PAUSE)
                late = not only and ctx.now() >= until or (row := worker.row(r)) is None
                if late:
                    break
                batch.append(row)
                if len(batch) >= SUNS_A_BATCH and (why := flush()):
                    return end("failed", line(why))
            if why := flush():
                return end("failed", line(why))
            left = worker.open()
            if only or late or not left:
                break
            a = ctx.site.sun_to_do(sums.VERSION, region=left[0] if len(left) == 1 else None)
            if not a.ok:
                return end("failed", line(f"reading the site's homes failed ({a})"))
            waiting = a.data.get("waiting", 0) if len(left) > 1 else waiting
            todo = [r for r in a.data.get("rows", []) if r["property_id"] not in tried]
        a = _rescore(ctx, head["id"], 1000, until)
        why = [f"{name} {said}" for name, said in worker.watch.out().items()]
        if late:
            why.append(f"the run of {start:%H:%M} comes first, so go on after it")
        if a is not None:
            why.append(f"scores were not made anew ({a})")
        return end("done", line("; ".join(why) or _no_use(c)))
    finally:
        if not ended:          # stopped by a hand or a mistake: the run ends, so its lease keeps nobody out
            e = sys.exc_info()[1]
            why = "by hand" if isinstance(e, KeyboardInterrupt) else f"by {type(e).__name__}: {e}"
            ctx.site.finish(head, "failed", f"sun stopped {why}, after {c.get('asked', 0)} homes"[:500], ctx.now())
