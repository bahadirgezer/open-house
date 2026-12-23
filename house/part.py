"""`python -m house part <home> <ad>...`: ads that are another flat's leave the home they were put in.

The site can undo a join with "Not this home". If ads were grouped when loaded, there is no join
to undo. Different flats can look like one home when a range of street numbers is read as a number
and a box, or when the same certificate covers every flat in a building. `dedupe` and Health flag
such homes. A person must decide which ads belong together, so a run never splits a home.

The ads named become a home of their own, made as `load` makes one: its row from the first of them, in the
next free place at its address, with a "new" event, so it is judged and shown as any new home. The home
they leave keeps its id, and its row is written again from an ad that stays. All of it is one batch.
Without --apply it says what it would do and sends nothing.

Only for a home nobody has looked at: one somebody acted on, one another home was joined into, and one whose
verdict is an opportunity (it may have been pushed) are refused, since what people said and were told hangs on
the home and would have to be shared out. A push of an older verdict is not something the site tells the
run: whether one was sent is for whoever runs this to look up. So is a split that leaves either side without an ad on its site.
The two stay apart while a fact says they are two; with every fact the same, `dedupe` would join them again
(identity.plan, slots)."""

from __future__ import annotations

from datetime import datetime, timezone

from house import load
from house.dedupe import LEASE_MINUTES, _held, _send, _where
from house.identity import address_key, address_parts
from house.listing import Listing


def cmd_part(ctx, home_id: str, ads: list[str], apply: bool = False) -> int:
    props, rows, hunts, acts = ctx.site.properties(), ctx.site.listings(), ctx.site.hunts(), ctx.site.actions()
    for what, a in (("homes", props), ("ads", rows), ("hunts", hunts), ("clicks", acts)):
        if not a.ok:
            ctx.say(f"part: reading the site's {what} failed: {a}")
            return 1
    by_id, by_key = {p["id"]: p for p in props.data}, {l["key"]: l for l in rows.data if l["property_id"] == home_id}
    new_id = next((i for i in map(load.new_home_id, ads) if i not in by_id), None)      # the home's own id is made of one of its ads
    why = ("no such home" if home_id not in by_id else "the home was joined into another" if by_id[home_id].get("merged_into")
           else f"not an ad of it: {', '.join(k for k in ads if k not in by_key)}" if set(ads) - set(by_key)
           else "one ad that is on its site still has to stay" if all(by_key[k].get("gone") for k in by_key if k not in ads)
           else "one of the ads named has to be on its site still" if all(by_key[k].get("gone") for k in ads)
           else "a home was joined into it: take that apart on the home's page, Not this home" if any(p.get("merged_into") == home_id for p in props.data)
           else "the home's id is made of that ad: name the others, or it with another" if new_id is None
           else "you acted on it" if any(a.get("property_id") == home_id for a in acts.data)
           else "its verdict is an opportunity, and may have been pushed" if any(v.get("tier") == "opportunity" for v in (by_id[home_id].get("verdicts") or {}).values())
           else "")
    if why:
        ctx.say(f"part: {home_id}: {why}")
        return 2
    read = ctx.site.home(home_id, hunts.data[0]["id"])
    if not read.ok:
        ctx.say(f"part: reading {home_id} failed: {read}")
        return 1
    full = {l["key"]: l for l in read.data["listings"]}
    listing = {k: Listing.from_dict(full[k]["data"]) for k in by_key}

    def first(keys: list[str]) -> Listing:              # one on its site still, when one is
        return listing[next((k for k in keys if not by_key[k].get("gone")), keys[0])]

    stay = [k for k in sorted(by_key) if k not in ads]
    leaves, stays = first(ads), first(stay)
    key = address_key(leaves.postcode, *address_parts(leaves.street, leaves.number, leaves.box))
    taken = {p.get("address_slot") or 0 for p in props.data if key and not p.get("merged_into")
             and address_key(p.get("postcode"), *address_parts(p.get("street"), p.get("number"), p.get("box"))) == key}
    row = {**load._home_row(new_id, leaves), "address_slot": next(n for n in range(len(taken) + 1) if n not in taken)}
    ctx.say(f"{home_id} ({_where(by_id[home_id])}) keeps {', '.join(stay)}: {stays.price} for {stays.living_m2} m2")
    ctx.say(f"{new_id} ({_where(row)}) is made of {', '.join(ads)}: {leaves.price} for {leaves.living_m2} m2")
    if not apply:
        ctx.say("nothing sent: run it again with --apply")
        return 0
    now = ctx.now()
    run = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": "mac", "started": now, "sha": ctx.sha(), "hunts": []}
    a = ctx.site.start(run, LEASE_MINUTES)
    if not a.ok:
        ctx.say(f"part: the lease was not given: {a}")
        return 1
    kept = {k: v for k, v in load._home_row(home_id, stays).items() if k not in load.ADDRESS}     # where it is stays; dedupe looks at that
    batch = {"properties": [row, kept],
             "listings": [{"key": k, "property_id": new_id, "source": full[k]["source"], "source_id": listing[k].source_id, "url": full[k]["url"],
                           "data": full[k]["data"], "hash": full[k]["hash"], "row_hash": by_key[k].get("row_hash") or "", "price": full[k]["price"],
                           "status": full[k]["status"], "missed_runs": by_key[k].get("missed_runs") or 0, "gone": bool(by_key[k].get("gone")), "seen": False}
                          for k in ads],
             "events": [{"property_id": new_id, "listing_key": leaves.key, "at": now, "kind": "new", "old": None, "new": None if leaves.price is None else str(leaves.price)}]}
    a = _send(ctx, lambda: ctx.site.ingest({"run": run, **batch}))
    said = f"{home_id} parted: {', '.join(ads)} are {new_id}" if a.ok and not a.held else \
        f"not parted: {'; '.join(_held(h) for h in a.held)}" if a.ok else f"not parted: {a}"
    ctx.site.finish(run, "done" if a.ok else "failed", said[:2000], ctx.now())
    ctx.sleep(1)                      # a run is named by its second: the next command's is another
    ctx.say(said)
    return 0 if a.ok and not a.held else 1
