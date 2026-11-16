"""`python -m house addresses`: each home's address, looked up in the official register.

A register id is the same for every spelling of an address, and for the Dutch and the French
name of one Brussels street, so two homes that end up with the same id are one address whatever
their text says. The site keeps the id on the home and refuses a second home under it.

Reads the homes that have no id yet, or have one and still stand at a portal's pin, asks the register about each (in parts, one at a time, with
a pause, telling it where the listing's pin is), says what it found, and with --apply stores each
id that was found. The id is sent (`register_ids`), REGISTER_A_BATCH homes a batch, and with it the
register's point of the address, which is the home's pin from then on, whatever its ads say: each
fact from who knows it best. An ad can have its address right and its pin on the building next door,
and another ad of that flat the pin right and the address misread. An address whose flat number the
register does not have, though it has the building, gives no id, and the home stands at the building's point (`placed`):
every ad of a flat can have its pin more than a kilometre off, and the plot, the flood map and every distance
were then read there. Nothing else about a home is touched, not
its status, not its postcode, not when it was last seen. Each
batch requires a look at every home, so send several ids together to share the cost. A
refusal names the home it is about, which is left out, and the rest of its batch is sent again:
a home the site refuses does not hold back the rest. A refusal because another home already has
that id is the register saying two stored homes share an address: that pair is stored as a
question, never merged here. Where the register has the address under another postcode than the
listing wrote, that is said and not stored: the portals keep writing their postcode, and a home
re-keyed under the register's would let the portals' spelling of it in as a second home.

By hand it asks about every home without an id, in its own lease. In the scheduled run it is the
step `addresses --run` (house/upkeep.py), which also notes on the site each address the register
gave nothing to store for (`register_checked`), so a run does not ask about it again until the
address changes.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone

from house.dedupe import LEASE_MINUTES, PAIRS_A_BATCH, _send, _where
from house.identity import address_parts
from house.registers import FOUND, NOT_FOUND, UNREACHABLE, Official, building, region
from house.site import REFUSED, Answer

PAUSE = 0.3             # seconds between two questions to a register
REGISTER_A_BATCH = 25   # ids a batch: each batch costs the site a look at every home
SAME_ADDRESS = "same register address"


@dataclass
class Stored:
    """What `store` did: the homes whose id, or whose address asked about, landed; the pairs of
    homes that share a register address; the homes the site left out, with its reason; and the
    answer that ended it early (a refusal that names no home of the batch, or no answer), if one did."""
    stored: list = field(default_factory=list)
    checked: list = field(default_factory=list)
    twins: list = field(default_factory=list)
    unstored: list = field(default_factory=list)
    failed: Answer | None = None


_NAMES = re.compile(r"register (?:id|check) for ([A-Za-z0-9_-]+): ")


def _named(a: Answer, batch: list) -> int | None:
    """Where in the batch the home is that a refusal names, or None when it names none of it."""
    if a.outcome != REFUSED:
        return None
    named = a.data.get("property") if isinstance(a.data, dict) else None
    if not named:
        m = _NAMES.match(a.detail or "")
        named = m[1] if m else None
    return next((n for n, (_, row) in enumerate(batch) if row["property_id"] == named), None)


def register_row(home: dict, official: Official) -> dict:
    """What a batch says of one home the register found: its id, and where the register puts the
    address, which is the home's pin from then on (store.ts, `register_ids`)."""
    return {"property_id": home["id"], "address_id": official.id, **point(official)}


def point(official: Official) -> dict:
    """The register's point of an address as a batch carries it; nothing when it gave none."""
    if official.lat is None or official.lon is None:
        return {}
    return {"lat": round(official.lat, 7), "lon": round(official.lon, 7)}


def placed(home: dict, official: Official) -> dict:
    """What a batch says of one home whose address the register does not have as it is written (store.ts,
    `register_checked`): that it was asked, and where the register has the building, when it has it. Not one it
    offers only for the ad's pin to settle (`ask_pin`)."""
    return {"property_id": home["id"], "address_key": home["address_key"], **({} if official.ask_pin else point(official))}


def askable(p: dict) -> bool:
    """A home whose address the register can be asked about, and was not asked about yet: on its site
    still, with a street and a number in Flanders or Brussels, its address keyed. One that has an id
    and no point of the register yet is asked once more, for the point: its pin is a portal's until then."""
    street, number, _ = address_parts(p.get("street"), p.get("number"), p.get("box"))
    return (not p.get("merged_into") and p.get("status") != "gone" and bool(street) and bool(number)
            and region(p.get("postcode")) is not None and bool(p.get("address_key")) and p.get("register_checked") != p.get("address_key"))


def store(ctx, run: dict, ids: list[dict], checked: list[dict] = (), size: int = REGISTER_A_BATCH) -> Stored:
    """Register ids (`{"property_id", "address_id"}`, with `"lat"` and `"lon"` for a home without a
    pin: `register_row`) and addresses the register gave none for
    (`{"property_id", "address_key"}`) to the site under `run`, `size` rows a batch. A refusal that
    names a home of the batch leaves that home out and sends the rest again: a home whose register
    address another home holds is a pair (`twins`), any other is said in `unstored`. A refusal that
    names none, or a site that does not answer, ends it (`failed`)."""
    out = Stored()
    rows = [("register_ids", r) for r in ids] + [("register_checked", r) for r in checked]
    for i in range(0, len(rows), size):
        batch = rows[i:i + size]
        while batch:
            body = {"run": run}
            for part, row in batch:
                body.setdefault(part, []).append(row)
            a = _send(ctx, lambda: ctx.site.ingest(body))
            if a.ok:
                out.stored += [row["property_id"] for part, row in batch if part == "register_ids"]
                out.checked += [row["property_id"] for part, row in batch if part == "register_checked"]
                break
            at = _named(a, batch)
            if at is None:
                out.failed = a
                return out
            part, row = batch.pop(at)
            same = a.data.get("same_as") if isinstance(a.data, dict) else None
            if part == "register_ids" and same:
                out.twins.append((row["property_id"], same, row["address_id"]))
            else:
                out.unstored.append((row["property_id"], a.detail))
    return out


def pairs(twins: list) -> list[dict]:
    """Each two homes at one register address, once, as the question a batch carries."""
    return [{"a": a, "b": b, "reason": SAME_ADDRESS} for a, b in sorted({tuple(sorted(t[:2])) for t in twins})]


def cmd_addresses(ctx, apply: bool = False) -> int:
    a = ctx.site.properties()
    if not a.ok:
        ctx.say(f"addresses: reading the site's homes failed: {a}")
        return 1
    homes = sorted((p for p in a.data if askable(p) or not (p.get("merged_into") or p.get("address_id"))), key=lambda p: p["id"])
    found: list[tuple[dict, Official]] = []
    near: list[dict] = []           # those whose building alone it has
    seen: Counter = Counter()
    for p in homes:
        pin = (p["lat"], p["lon"]) if p.get("lat") is not None and p.get("lon") is not None else None
        got = building(p.get("postcode"), *address_parts(p.get("street"), p.get("number"), p.get("box")), near=pin)
        exact = got.outcome != FOUND or bool(got.id)
        seen[got.outcome if exact else "building"] += 1
        elsewhere = got.postcode and got.postcode != str(p.get("postcode") or "")
        note = got.detail or (f"the register has it in {got.postcode}, not {p.get('postcode')}" if elsewhere else "")
        ctx.say(f"  {p['id']} {_where(p)}: {got.outcome}" + (f" {got.id}" if got.id else "") + (f" ({note})" if note else ""))
        if got.outcome == FOUND and exact:
            found.append((p, got))
        elif got.outcome == FOUND and p.get("address_key") and "lat" in (row := placed(p, got)):
            near.append(row)
        ctx.sleep(PAUSE)
    ctx.say(f"{len(homes)} homes without a register id or its point: {seen[FOUND]} found, {seen['building']} by their building alone, "
            f"{seen[NOT_FOUND]} not in the register, {seen[UNREACHABLE]} the register did not answer")
    if not found and not near:
        return 0
    if not apply:
        ctx.say("nothing sent: run it again with --apply")
        return 0

    now = ctx.now()
    run = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": "mac",
           "started": now, "sha": ctx.sha(), "hunts": []}   # a pass from the Mac: it judges for no hunt
    a = ctx.site.start(run, LEASE_MINUTES)
    if not a.ok:
        ctx.say(f"addresses: the lease was not given: {a}")
        return 1
    out = store(ctx, run, [register_row(p, official) for p, official in found])
    for pid, same, address_id in out.twins:
        ctx.say(f"  {pid} has the register address of {same} ({address_id}): a question, not stored")
    for pid, why in out.unstored:                           # merged away meanwhile, or given another id: said, and the rest goes on
        ctx.say(f"  {pid} not stored: {why}")
    if out.failed is not None:
        ctx.say(f"addresses: storing the ids failed: {out.failed}")
        ctx.site.finish(run, "failed", f"addresses stopped: {out.failed}"[:500], ctx.now())
        return 1
    # A home whose id another holds stands at the register's point all the same.
    held = {pid for pid, _, _ in out.twins}
    points = store(ctx, run, [], near + [{"property_id": p["id"], "address_key": p["address_key"], **point(official)}
                                         for p, official in found if p["id"] in held and p.get("address_key") and point(official)])
    if points.failed is not None:
        ctx.say(f"  the point of {len(held)} homes whose id another holds, and of {len(near)} known by their building, is not stored: {points.failed}")
    twins = pairs(out.twins)
    for i in range(0, len(twins), PAIRS_A_BATCH):
        a = _send(ctx, lambda: ctx.site.ingest({"run": run, "candidates": twins[i:i + PAIRS_A_BATCH]}))
        if not a.ok:
            ctx.say(f"addresses: storing the questions failed: {a}")
            ctx.site.finish(run, "failed", f"addresses stopped: {a}"[:500], ctx.now())
            return 1
    stored, skipped = len(out.stored), len(out.unstored)
    summary = (f"register ids: {stored} stored, {len(points.checked)} homes placed at their building, {len(twins)} pairs to decide, {skipped} not stored, "
               f"{seen[NOT_FOUND]} not in the register, {seen[UNREACHABLE]} unanswered")
    a = _send(ctx, lambda: ctx.site.finish(run, "done", summary, ctx.now()))
    if not a.ok:
        ctx.say(f"addresses: the ids are stored, but ending the run failed: {a}")
        return 1
    ctx.say(f"sent: {stored} stored, {len(points.checked)} placed at their building, {len(twins)} to decide, {skipped} not stored, in run {run['id']}")
    return 0
