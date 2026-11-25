"""The scheduled run's upkeep.

The steps of a collecting run (`start --collect`), each printed by `house next` as a `run:` line (`compare`,
`sun`, `readings` and `rooms` are in files of their own, the other three here):

    dedupe --run      after the load, before the queue: homes stored twice joined (house/dedupe.py),
                      then the queue decided, so no home is judged, or pushed, twice. Photos only
                      their prints can settle are printed first, for at most PRINTS_FOR
    compare --run     after the last judge: the pairs still open, for a model to look at (house/look.py)
    addresses --run   then each home's address in the official register (house/addresses.py)
    place --run       then what each home's address hides, from the map services (house/place.py)
    sun --run         then how much sun each side of a home gets (house/sun/step.py)
    readings --run    then which rooms the homes worth opening have, read from their photos (house/readings.py)
    rooms --run       then on which sides of the building those rooms are (house/sun/rooms.py)

Those after the judging change nothing a judge reads, and they spend minutes on other people's services: put
before the screen, they would only hold back the run's pushes. If the judges come to read the place,
`place --run` moves before the screen.

Each works in the run's own lease and under its id: no lease of its own, no run of its own. Each
does at most a run's share (MERGES_PER_RUN, ADDRESSES_PER_RUN, PLACES_PER_RUN homes, the
opportunities first) and asks for at most its minutes (PRINTS_FOR, ADDRESSES_FOR, PLACES_FOR), well inside
the ten a command may take. The register not answering for UNANSWERED homes in a row stops its step,
and the rest waits for the next run; a map service that gave so many homes no answer, or an error, is
not asked again in the run, and only the homes that need it wait. The site is written in batches, because each batch
costs it a look at every home.

Like every step of the run: before a batch is sent it is noted in out/run/run.json, and a step started
again asks the site what of it landed, so nothing is sent twice and nothing is counted twice; a
step started twice that never finished is skipped by `next`. A step never stops the judging: a site
it cannot read, a batch the site refuses or a service that is down is said in its line, and the run
goes on. Only a lease lost stops the run, as everywhere.

Each step says itself in one line, on screen and on the run (`steps`, which Health draws), and the
run's summary ends with them. No line names an address: the run's log is kept in the cloud.
"""

from __future__ import annotations

from collections import Counter
from itertools import count
from typing import Callable, Iterator

from house import addresses, dedupe, hunt_places, hunts, judge, look, place, run, scope, site
from house.identity import address_parts
from house.registers import FOUND, NOT_FOUND

MERGES_PER_RUN = 200          # bound the reads needed to join new ads to known homes, in batches of four
PRINTS_FOR = 4 * 60_000       # ms a step prints photos for, before it plans: what is left, the next run prints
ADDRESSES_PER_RUN = 500       # maximum homes to check before ADDRESSES_FOR runs out
REGISTER_A_BATCH = 25         # ids and addresses asked about, a batch
ADDRESSES_FOR = 5 * 60_000    # ms a step asks the register for
PLACES_PER_RUN = 240          # maximum homes to look up on the maps within PLACES_FOR
PLACES_A_BATCH = 10           # places a batch
PLACES_FOR = 6 * 60_000       # ms a step looks up for
UNANSWERED = 3                # homes in a row a service did not answer for: the step stops asking it
PLACE_AGAIN_AFTER = 86_400_000   # a look that failed is asked again by a run this much later
PLACE_AGAIN_EVERY = 4         # and one look in so many is such a home, while there are others: 60 of a run's 240


def upkeep_hunts(st: dict) -> list[hunts.Hunt]:
    """The hunts upkeep orders by: those the run judges; else, in a catch-up that judges nothing (a
    new hunt's first sweep, before its guidance), the catch-up's hunt alone; else none."""
    judged = run.judged_hunts(st)
    if judged or not st.get("only"):
        return judged
    return [run.hunt_of(st, st["only"])]


def order(props: list[dict], hs: list[hunts.Hunt]) -> Callable[[dict], tuple]:
    """The order the homes are looked after in: those a hunt is likeliest to open first. `hs` are the
    hunts upkeep orders by (`upkeep_hunts`). Each home (a row of kind=properties, with each hunt's
    verdict) takes its smallest key over them: that hunt's tier of it (opportunities, the final
    call's first, then maybes, then homes not judged yet, then those left out, then homes it has not
    judged outside its search, a place's limit included: not its homes), then that hunt's own queue
    order (judge.priority: its km to its first place and its price centre). A catch-up orders by one
    hunt: its homes come first."""
    ranks = [(h, judge.priority(props, h)) for h in hs]

    def key(p: dict) -> tuple:
        keys = []
        for h, rank in ranks:
            v = (p.get("verdicts") or {}).get(h.id) or {}
            tier = v.get("tier")
            first = (0 if v.get("stage") == "final" else 1) if tier == "opportunity" else 2 if tier == "maybe" else 4 if v else \
                3 if (h.scope is None or scope.within(p, h.scope)) and not hunt_places.outside(p, h.places) else 5
            keys.append((first, *rank(p)))
        return min(keys) if keys else (3, p["id"])
    return key


def _begin(ctx, name: str):
    """The run, the step's own state, and None; or an exit code when the step is not to run now."""
    st = run.load(ctx)
    if run.expected(ctx, st) != (name,):
        return st, None, run._refuse(ctx, st, f"{name} --run")
    u = st["upkeep"][name]
    if u["done"]:
        return st, u, None
    u["tries"] += 1
    run.save(ctx, st)
    a = ctx.site.start(run.lease_head(st), run.LEASE_MINUTES)     # the lease is kept for the minutes this step may ask
    if a.outcome == site.BUSY:
        return st, u, run._trouble(ctx, st, f"{name}: the lease was lost: {a.detail}")
    if a.ok:
        st["lease_until"] = a.data.get("lease_until")
        run.save(ctx, st)
    if name in run.AFTER_JUDGING and not st.get("judged_said"):
        # The judges are done: said once, and the site tells people of the run's homes now, not after these steps, which can
        # take over half an hour. A site that does not hear it is told by the next step, or by the end of the run.
        if ctx.site.ingest({"run": {**run.run_head(st), "judged": True}}).ok:
            st["judged_said"] = True
            run.save(ctx, st)
    return st, u, None


def _end(ctx, st: dict, name: str, report: dict) -> int:
    u = st["upkeep"][name]
    u.update(done=True, pending=None, report=report)
    run.save(ctx, st)
    ctx.site.ingest({"run": run.run_head(st)})   # on the site at once: Health has it if the run stops later
    ctx.say(f"{name}: {report['line']}")
    return 0


def _batch_failed(a: site.Answer) -> str:
    # What the site quotes from the batch must not reach the session through the step's report.
    return "the site refused a batch" if a.outcome in (site.REFUSED, site.AGAIN) else f"the site did not take a batch ({a.outcome})"


def _skipped(c: dict, why: str) -> dict:
    return run.upkeep_report("skipped", c.get("done", 0), c.get("asked", 0), None, c.get("pairs", 0), f"skipped: {why}")


def _add(c: dict, more) -> None:
    for k, n in dict(more).items():
        c[k] = c.get(k, 0) + n


def _join(parts: list, left: int | None, stopped: str | None) -> str:
    parts = [p for p in parts if p]
    if left:
        parts.append(f"{left} wait for the next run")
    if stopped:
        parts.append(f"stopped: {stopped}")
    return "; ".join(parts)


def _plural(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


# ---------------------------------------------------------------- dedupe --run

def cmd_dedupe(ctx) -> int:
    st, u, code = _begin(ctx, "dedupe")
    if code is not None:
        return code
    if not u["done"]:
        report = _dedupe(ctx, st, u)
        if isinstance(report, int):
            return report
        _end(ctx, st, "dedupe", report)
    return run._decide(ctx, st, f"judging {st['id']}", "dedupe")


def _dedupe(ctx, st: dict, u: dict):
    c = u["counts"]
    got, failed = dedupe.read(ctx)
    if failed:
        return _skipped(c, f"the site's {failed[0]} could not be read: {failed[1]}")
    if u["pending"]:              # a batch under way when the step stopped: what of it landed
        merged = {p["id"]: p.get("merged_into") for p in got["properties"]}
        stored = {tuple(sorted((x["a"], x["b"]))) for x in got["candidates"]}
        landed = [m for m in u["pending"].get("merges", []) if merged.get(m[0]) == m[1]]
        _add(c, {"done": len(landed), "sent": len(landed), "pairs": sum(tuple(sorted(p)) in stored for p in u["pending"].get("pairs", []))})
        for m in landed:
            c.setdefault("rules", {})[m[2]] = c.get("rules", {}).get(m[2], 0) + 1
        u["pending"] = None
        run.save(ctx, st)
    got["addresses"] = dedupe.right_addresses(got, ctx.resolve)
    seen, failed_prints = dedupe.photos(ctx, got, run.run_head(st), PRINTS_FOR / 1000)
    if failed_prints is not None and failed_prints.outcome == site.BUSY:
        return run._trouble(ctx, st, "dedupe: the lease was lost")
    _add(c, {"printed": seen["printed"]})
    rows, made, _ = dedupe.planned(got)
    c["asked"] = len(rows)
    room = max(0, MERGES_PER_RUN - c.get("sent", 0))
    # Of more than fit, first those with a home no judge has read yet: left for the next run, it would be judged, and pushed, by itself.
    merges = sorted(made.merges, key=lambda m: not all(rows[i].get("status") != "gone" for i in (m.source, m.into))
                    or all(rows[i].get("verdicts") for i in (m.source, m.into)))
    merges, left = merges[:room], max(0, len(merges) - room)
    stopped, refused = None, None

    def send(part: str, body_rows: list, pending: dict):
        u["pending"] = pending
        run.save(ctx, st)
        return dedupe._send(ctx, lambda: ctx.site.ingest({"run": run.run_head(st), part: body_rows}))

    for i in range(0, len(merges), dedupe.MERGES_A_BATCH):
        batch = merges[i:i + dedupe.MERGES_A_BATCH]
        a = send("merges", dedupe.merge_rows(batch), {"merges": [[m.source, m.into, m.rule] for m in batch]})
        if a.outcome == site.BUSY:
            return run._trouble(ctx, st, "dedupe: the lease was lost")
        if a.ok:
            held = {(h.get("from"), h.get("into")) for h in a.held}
            made_now = [m for m in batch if (m.source, m.into) not in held]
            _add(c, {"done": len(made_now), "held": len(held), "sent": len(batch)})
            for m in made_now:
                c.setdefault("rules", {})[m.rule] = c.get("rules", {}).get(m.rule, 0) + 1
        elif a.outcome in (site.REFUSED, site.AGAIN):    # nothing of it stored; the next run plans again
            _add(c, {"unstored": len(batch), "sent": len(batch)})
            refused = _batch_failed(a)
        else:
            stopped = _batch_failed(a)
        u["pending"] = None
        run.save(ctx, st)
        if stopped:
            break
    fresh = [] if stopped else dedupe.new_pairs(made, got)
    for i in range(0, len(fresh), dedupe.PAIRS_A_BATCH):
        part = fresh[i:i + dedupe.PAIRS_A_BATCH]
        a = send("candidates", dedupe.pair_rows(part), {"pairs": [[p.a, p.b] for p in part]})
        if a.outcome == site.BUSY:
            return run._trouble(ctx, st, "dedupe: the lease was lost")
        if a.ok:
            _add(c, {"pairs": len(part)})
        elif a.outcome in (site.REFUSED, site.AGAIN):
            refused = _batch_failed(a)
        else:
            stopped = _batch_failed(a)
        u["pending"] = None
        run.save(ctx, st)
        if stopped:
            break
    # Questions the rules now settle as two homes, or leave open again. Sent again after a stop, it
    # lands once: the site sets what it is sent.
    settle = [] if stopped else dedupe.settled_rows(got)
    for i in range(0, len(settle), dedupe.PAIRS_A_BATCH):
        part = settle[i:i + dedupe.PAIRS_A_BATCH]
        a = send("settled", part, {})
        if a.outcome == site.BUSY:
            return run._trouble(ctx, st, "dedupe: the lease was lost")
        if a.ok:
            _add(c, {"settled": sum(1 for r in part if r["rule"]), "reopened": sum(1 for r in part if not r["rule"])})
        elif a.outcome in (site.REFUSED, site.AGAIN):
            refused = _batch_failed(a)
        else:
            stopped = _batch_failed(a)
        u["pending"] = None
        run.save(ctx, st)
        if stopped:
            break

    # Each home at the address its ads give, after the pairs: a home put in another's address gets a slot
    # of its own, and from then on the rules take the two for two and ask nothing. Sent again after a
    # stop, it lands once: a home already there is not in the rows.
    anew = [] if stopped else dedupe.address_rows(got, made.merges)
    if anew:
        put, unput, failed = dedupe.send_addresses(lambda batch: send("readdressed", batch, {}), anew)
        if failed is not None and failed.outcome == site.BUSY:
            return run._trouble(ctx, st, "dedupe: the lease was lost")
        _add(c, {"anew": put, "unput": len(unput)})
        if failed is not None and failed.outcome in (site.REFUSED, site.AGAIN):
            refused = _batch_failed(failed)
        elif failed is not None:
            stopped = _batch_failed(failed)
        u["pending"] = None
        run.save(ctx, st)

    # The questions left are for a model to look at, after the judging (house/look.py).
    st["upkeep"].setdefault("compare", run._fresh_upkeep())["pairs"] = look.open_pairs(got, made, fresh, settle)
    rules = ", ".join(f"{n} by {rule}" for rule, n in sorted(c.get("rules", {}).items()))
    parts = [f"{c['done']} joined ({rules})" if c.get("done") else "",
             _plural(c["held"], "held by your answer", "held by your answers") if c.get("held") else "",
             f"{c['unstored']} not stored" if c.get("unstored") else "",
             refused or "",
             _plural(c["anew"], "address put right", "addresses put right") if c.get("anew") else "",
             _plural(c["unput"], "address another home holds", "addresses another home holds") if c.get("unput") else "",
             _plural(c["pairs"], "new pair for you to decide", "new pairs for you to decide") if c.get("pairs") else "",
             dedupe.settled_said(c.get("settled", 0), c.get("reopened", 0))]
    # A line holds 300 characters: what was not done comes before what is only good to know.
    more = [dedupe.doubtful_said(*dedupe.doubtful(got, made.merges)),
             (f"photos: {c['printed']} printed" if c.get("printed") else "photos: none printed")
             + (f", {seen['spared']} not needed" if seen["spared"] else "")
             + (f", {seen['left']} wait" if seen["left"] else "") if c.get("printed") or seen["left"] else "",
             "photos: the site did not take the prints" if failed_prints else "photos: the site's photos could not be read" if seen["said"] else ""]
    if not any(parts) and not any(more) and not left and not stopped:
        parts = ["none stored twice"]
    line = f"{c['asked']} homes: " + "; ".join(x for x in (_join(parts, left, stopped), *more) if x)
    return run.upkeep_report("stopped" if stopped else "ok", c.get("done", 0), c["asked"], left, c.get("pairs", 0), line)


# ---------------------------------------------------------------- addresses --run

def cmd_addresses(ctx) -> int:
    st, u, code = _begin(ctx, "addresses")
    if code is not None:
        return code
    report = _addresses(ctx, st, u)
    return report if isinstance(report, int) else _end(ctx, st, "addresses", report)


def _addresses(ctx, st: dict, u: dict):
    c = u["counts"]
    a = ctx.site.properties()
    if not a.ok:
        return _skipped(c, f"the site's homes could not be read: {a}")
    props = a.data                # in the order a hunt of the run is likeliest to open them
    if u["pending"]:              # a batch under way when the step stopped: what of it landed
        by_id = {p["id"]: p for p in props}
        pend = u["pending"]
        ids = [r for r in pend["ids"] if (by_id.get(r["property_id"]) or {}).get("address_id") == r["address_id"]]
        checked = [r for r in pend["checked"] if (by_id.get(r["property_id"]) or {}).get("register_checked") == r["address_key"]]
        if ids or checked:
            _add(c, {"asked": pend["counts"].get("asked", 0), "done": len(ids), "missing": len(checked),
                     "unanswered": pend["counts"].get("unanswered", 0)})
        u["pending"] = None
        run.save(ctx, st)

    # A home without a pin first: the register's point is the only one it can get,
    # and until then the map cannot draw it. Then the homes a hunt is likeliest to open.
    worth = order(props, upkeep_hunts(st))
    # A home that has its id and waits only for its point comes after those that have neither.
    askable = sorted((p for p in props if addresses.askable(p)), key=lambda p: (p.get("lat") is not None and p.get("lon") is not None, bool(p.get("address_id")), *worth(p)))
    take = askable[:max(0, ADDRESSES_PER_RUN - c.get("asked", 0))]
    began, in_a_row, stopped, refused, resolved = ctx.now(), 0, None, None, 0
    ids, checked, counts = [], [], Counter()
    u_keys: list = []             # each home asked about, with its address as the site keys it

    def flush():
        """The homes asked since the last batch, to the site. A reason to stop, an exit code, or None."""
        nonlocal ids, checked, counts, resolved
        if not ids and not checked:
            _add(c, counts)
            ids, checked, counts = [], [], Counter()
            run.save(ctx, st)
            return None
        u["pending"] = {"ids": ids, "checked": checked, "counts": dict(counts)}
        run.save(ctx, st)
        out = addresses.store(ctx, run.run_head(st), ids, checked, size=REGISTER_A_BATCH)
        if out.failed is not None and out.failed.outcome == site.BUSY:
            return run._trouble(ctx, st, "addresses: the lease was lost")
        twins = {t[0]: t for t in out.twins}
        _add(c, {"asked": counts["asked"], "unanswered": counts["unanswered"], "done": len(out.stored),
                 "missing": len(out.checked), "unstored": len(out.unstored)})
        resolved += len(out.stored) + len(out.checked)
        u["pending"] = None
        run.save(ctx, st)
        why = None
        if out.failed is not None:
            why = _batch_failed(out.failed)
        elif twins:
            # Each home whose register address another home holds: a pair for a person, and its address noted as asked,
            # in one batch, so the home is not asked again without its question standing.
            noted = [r for r in u_keys if r["property_id"] in twins]
            a = dedupe._send(ctx, lambda: ctx.site.ingest({"run": run.run_head(st), "candidates": addresses.pairs(list(twins.values())),
                                                           "register_checked": noted}))
            if a.outcome == site.BUSY:
                return run._trouble(ctx, st, "addresses: the lease was lost")
            if a.ok:
                _add(c, {"pairs": len(twins)})
                resolved += len(twins)
            else:
                why = _batch_failed(a)
        ids, checked, counts = [], [], Counter()
        run.save(ctx, st)
        return why

    for n, p in enumerate(take):
        if ctx.now() - began >= ADDRESSES_FOR:
            break
        if in_a_row >= UNANSWERED:
            stopped = f"the register did not answer {UNANSWERED} times in a row"
            break
        if n:
            ctx.sleep(addresses.PAUSE)
        street, number, box = address_parts(p.get("street"), p.get("number"), p.get("box"))
        pin = (p["lat"], p["lon"]) if p.get("lat") is not None and p.get("lon") is not None else None
        got = ctx.building(p.get("postcode"), street, number, box, near=pin)
        counts["asked"] += 1
        u_keys.append(addresses.placed(p, got))
        if got.outcome == FOUND and got.id:
            ids.append(addresses.register_row(p, got))
            in_a_row = 0
        elif got.outcome in (FOUND, NOT_FOUND):
            checked.append(addresses.placed(p, got))
            in_a_row = 0
        else:
            counts["unanswered"] += 1
            in_a_row += 1
        if len(ids) + len(checked) >= REGISTER_A_BATCH:
            why = flush()
            if isinstance(why, int):
                return why
            if why:
                refused = why
                break
    if not refused:
        why = flush()
        if isinstance(why, int):
            return why
        refused = why
    left = max(0, len(askable) - resolved)
    parts = [f"asked {c.get('asked', 0)}: {c.get('done', 0)} stored, {c.get('missing', 0)} not in the register, "
             f"{c.get('unanswered', 0)} unanswered",
             _plural(c["pairs"], "pair for you to decide", "pairs for you to decide") if c.get("pairs") else "",
             f"{c['unstored']} not stored" if c.get("unstored") else ""]
    outcome = "stopped" if stopped or refused else "ok"
    line = _join(parts, left, stopped or refused)
    return run.upkeep_report(outcome, c.get("done", 0), c.get("asked", 0), left, c.get("pairs", 0), line)


# ---------------------------------------------------------------- place --run

def cmd_place(ctx) -> int:
    st, u, code = _begin(ctx, "place")
    if code is not None:
        return code
    report = _place(ctx, st, u)
    return report if isinstance(report, int) else _end(ctx, st, "place", report)


def _by_turns(new: list, again: list, waits: Callable[[dict], bool]) -> Iterator[dict]:
    """The homes to look up, one by one: every PLACE_AGAIN_EVERY-th of `again`, the others of `new`, and all
    of the one when the other has none left. By turns, and not the one after the other, so that a run cut
    by its count or by the clock has both. Whether a home `waits` for a service that is out is asked when
    its turn comes: it is passed over, and takes no other home's turn."""
    left = [(r for r in new if not waits(r)), (r for r in again if not waits(r))]
    for n in count(1):
        first = 1 if n % PLACE_AGAIN_EVERY == 0 else 0
        r = next(left[first], None) or next(left[1 - first], None)
        if r is None:
            return
        yield r


def _place(ctx, st: dict, u: dict):
    c = u["counts"]
    a = ctx.site.places()
    if not a.ok:
        return _skipped(c, f"the site's places could not be read: {a}")
    b = ctx.site.properties()
    if not b.ok:
        return _skipped(c, f"the site's homes could not be read: {b}")
    if u["pending"]:              # a batch under way when the step stopped: what of it landed
        at = {r.get("property_id"): r.get("looked_up_at") for r in a.data if isinstance(r, dict)}
        landed = [r for r in u["pending"]["rows"] if at.get(r[0]) == r[1]]
        if landed:
            _add(c, {"asked": len(landed), "done": sum(1 for r in landed if not r[2]), "unread": sum(1 for r in landed if r[2])})
        u["pending"] = None
        run.save(ctx, st)

    s = place.sort_out(a.data)
    rows = b.data                 # in the order a hunt of the run is likeliest to open them
    props = {p["id"]: p for p in rows}
    key = order(rows, upkeep_hunts(st))

    def worth(r: dict) -> tuple:
        p = props.get(r["property_id"])
        return key(p) if p else (5, r["property_id"])

    new = sorted(s.never + s.moved, key=worth)
    again = sorted((r for r in s.failed if (r.get("looked_up_at") or 0) <= ctx.now() - PLACE_AGAIN_AFTER), key=worth)
    failed = {r["property_id"] for r in again}
    waiting = len(s.never) + len(s.moved) + len(s.failed)
    room = max(0, PLACES_PER_RUN - c.get("asked", 0))
    watch = place.Watch(UNANSWERED)
    began, stopped, asked, complete = ctx.now(), None, False, 0
    batch: list = []

    def flush() -> str | int | None:
        """The homes looked up since the last batch, to the site. A reason to stop, an exit code, or None."""
        nonlocal batch, complete
        if not batch:
            return None
        u["pending"] = {"rows": [[r["property_id"], r["looked_up_at"], bool(r["error"])] for r in batch]}
        run.save(ctx, st)
        looked, unread_by_site, refused, notes = len(batch), [], [], []
        a = place.store(ctx, run.run_head(st), batch, unread_by_site, refused, say=notes.append)
        if a is not None and a.outcome == site.BUSY:
            return run._trouble(ctx, st, "place: the lease was lost")
        why = None
        if a is not None and not a.ok:
            why = _batch_failed(a)
        else:
            done = sum(1 for r in batch if not r["error"])
            _add(c, {"asked": looked, "done": done, "unread": len(batch) - done, "refused": len(refused)})
            complete += done
        u["pending"] = None
        batch = []
        run.save(ctx, st)
        return why

    def waits(r: dict) -> bool:
        """Whether looking this home up now would give nothing: every service it needs is out, or, of a home
        whose last look failed, every one it still has nothing of."""
        wants = place.lacks(r) if r["property_id"] in failed else place.needs(r)
        return bool(wants) and wants <= watch.out().keys()

    for n, r in enumerate(_by_turns(new, again, waits)):
        if n >= room or ctx.now() - began >= PLACES_FOR:
            break
        if place.asks(r) and asked:
            ctx.sleep(place.PAUSE)          # one home, then the next: never two at once
        asked = asked or place.asks(r)
        row = place.row_of(ctx, r, ctx.place_get, watch)
        batch.append(row)
        if len(batch) >= PLACES_A_BATCH:
            why = flush()
            if isinstance(why, int):
                return why
            if why:
                stopped = why
                break
    if not stopped or batch:
        why = flush()
        if isinstance(why, int):
            return why
        stopped = stopped or why
    out = [f"{place.NAMES[service]} {why}" for service, why in watch.out().items()]
    if out:
        stopped = "; ".join([*([stopped] if stopped else []), *out])
    left = max(0, waiting - complete)
    parts = [f"{c.get('asked', 0)} looked up: {c.get('done', 0)} complete"
             + (f", {c['unread']} with something not read" if c.get("unread") else "")
             + (f", {c['refused']} the site would not take" if c.get("refused") else "")]
    line = _join(parts, left, stopped)
    return run.upkeep_report("stopped" if stopped else "ok", c.get("done", 0), c.get("asked", 0), left, 0, line)
