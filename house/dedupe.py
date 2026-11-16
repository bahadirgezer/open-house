"""`python -m house dedupe`: homes the site already holds twice become one.

Reads every home, every listing and everything the hunts' members did; `identity.plan` says which rows are one
home and which rule says so; with --apply the merges are sent under a lease, a few a batch, and
the run's summary names each one with its rule. What the rules cannot settle is stored as a
question and never merged. Without --apply nothing is sent.

What a member said stands over the rules, and the site holds them to it: a merge that would go against
such an answer comes back under `held`, not made. That is said here, with its reason, and the
run goes on. So does a batch the site refused or could not store: it is said, the batches after
it are sent, and the run ends as done with what was not stored in its summary (and exit 1). The
run ends as failed only when the site cannot be reached or the lease is lost.

By hand the run is of kind `mac`: a pass in which no source reports, so the site does not take it
for a collecting run that lost its sources. In the scheduled run it is the step `dedupe --run`
(house/upkeep.py), in that run's own lease: it reads and plans the same way, with `read` and
`planned` below.

A home stands at the address its first ad gave, and that ad may have been misread, or have hidden the
address another ad of the home gives. So each home is first read at the address its own ads give
(`right_addresses`; the official register says which where they differ), the plan is made on those,
and after the merges the site is told of each home whose address is to be written anew
(`address_rows`). What still looks wrong, an address with a number left in its street or a home whose
ads are two flats', is said by the home's id (`doubtful`).

A pair the site already holds is a question that stands: it is not sent again. The others go at
most PAIRS_A_BATCH a batch (the site takes 50 rows). Of the questions it holds, one of one address
or one place that nobody has said anything about and that the rules now answer as two homes by a fact
is settled (`settled_rows`): it leaves the stack of questions, and comes back to it should the rules leave it
open again.

Where no address settles a pair, the ads' photos may (identity.py, one set of photos). `photos`
reads the prints the site holds for the ads of those pairs, and only of those; in the scheduled
run it first prints the photos that have none, for at most its minutes, and stores the prints. Of
each two ads it compares, the one with more photos is printed whole first and the other photo by
photo after it, no further than the two can still be one set (`identity.no_set_possible`). By hand nothing is printed: the
plan is made on what the site holds.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import replace
from datetime import datetime, timezone

from house import photos as pictures, registers
from house.site import AGAIN, CONNECTION_ERROR, REFUSED, SERVER_ERROR
from house.identity import (BRUSSELS, DIFFERENT, IDENTITY_VERSION, ONE_CERTIFICATE, ONE_EACH, PHOTOS_SHARED, SAME, SAME_FACTS, to_the_digit, ONE_PLACE_M, PHOTO_QUESTIONS, Candidate, Home, Plan, address_key, address_parts,
                            asked_now, compare, looks_misread, metres, new_buildings, newly_built, no_set_possible, photo_pairs, plain_box, plan, shared_certificates, two_flats)

MERGES_A_BATCH = 4      # the site takes no more in one batch
# The marks of what somebody has read: actions, but no answer about a home,
# so they count as none of their clicks, as on the site (same.ts ACTED).
READ_MARKS = frozenset({"read", "unread", "read_all"})
PAIRS_A_BATCH = 40      # questions a batch: the site takes 50 rows
PRINTS_A_BATCH = 50     # photo prints a batch: the site takes 50 rows
ADDRESSES_A_BATCH = 20  # homes a batch whose address is written anew
NAMED = 3               # homes a line of the run names, of those that look wrong
PRINT = re.compile(r"[0-9a-f]{32}")
LEASE_MINUTES = 5
WAITS = (2, 5)          # seconds before sending a batch again when no answer came back


def _send(ctx, call):
    """Send, and send again when no answer came back or the site asks for it: a batch sent twice
    lands once, an answer that was lost says nothing about the batch, and a batch that lost a
    race to somebody's tap (`again`) is not stored at all: sent again, it is judged on what was
    said by then."""
    for wait in (*WAITS, None):
        a = call()
        if a.outcome not in (CONNECTION_ERROR, SERVER_ERROR, AGAIN) or wait is None:
            return a
        ctx.sleep(wait)


def _held(h: dict) -> str:
    """One thing the site did not do because a member's answer stands over it, in a line."""
    what = (f"{h.get('from')} is not merged into {h.get('into')}" if h.get("kind") == "merge"
            else f"{h.get('key')} stays in {h.get('property_id')}")
    return f"{what}: {h.get('reason') or 'you said otherwise'}"


def _where(row: dict) -> str:
    street, number, box = address_parts(row.get("street"), row.get("number"), row.get("box"))
    line = " ".join(x for x in (street, number, f"bus {box}" if box else None) if x)
    return ", ".join(x for x in (line, row.get("postcode")) if x) or "no address"


def read(ctx) -> tuple[dict | None, tuple | None]:
    """Every home, listing, click and pair the site holds, by what was read; or, when a read
    failed, (what, the site's answer)."""
    got = {}
    for what in ("properties", "listings", "actions", "candidates"):
        a = getattr(ctx.site, what)()
        if not a.ok:
            return None, (what, a)
        got[what] = a.data
    return got, None


def _key_of(row: dict) -> str | None:
    """The address key of a home or of an ad, as this version of the rules reads it."""
    return address_key(row.get("postcode"), *address_parts(row.get("street"), row.get("number"), row.get("box")))


def homes_of(got: dict) -> tuple[dict, list[Home]]:
    """The homes not merged away, by id, and each as identity reads it: at its right address
    (`got["addresses"]`, `right_addresses`), with what its ads say of it (certificates that are one
    dwelling's, energy use, a new build, the portals that show it now) and the prints of each ad in `got["photos"]`."""
    right = got.get("addresses") or {}
    rows = {p["id"]: {**p, **right.get(p["id"], {})} for p in got["properties"] if not p.get("merged_into")}
    certificates, kwh, new, ads, portals = defaultdict(list), defaultdict(list), set(), defaultdict(list), defaultdict(set)
    prints = got.get("photos") or {}
    its: dict[str, list] = defaultdict(list)
    for l in got["listings"]:
        its[l.get("property_id")].append(l)
    keys = {i: _key_of(p) for i, p in rows.items()}
    shared = shared_certificates((l.get("epc_ref"), _key_of(l) or keys.get(l.get("property_id"))) for l in got["listings"] if l.get("epc_ref"))
    # A building is new for every flat in it: one ad of it may say so and the next not.
    projects = new_buildings((_key_of(l) or keys.get(l.get("property_id")), newly_built(l.get("build_year"), l.get("condition"))) for l in got["listings"])
    new |= {i for i, key in keys.items() if key and tuple(key.split("|")[1:3]) in projects}
    for l in got["listings"]:
        home = l.get("property_id")
        certificates[home].append(l.get("epc_ref"))
        kwh[home].append(l.get("epc_kwh"))
        if newly_built(l.get("build_year"), l.get("condition")):
            new.add(home)
        if not l.get("gone") and l.get("source"):
            portals[home].add(l["source"])
        if prints.get(l.get("key")):
            ads[home].append(prints[l["key"]])
    stored = {p["id"]: p.get("address_key") for p in got["properties"]}
    homes = [Home.of(asked_now(p, its[i]), certificates[i], kwh[i], i in new, ads[i], shared, portals[i])
             for i, p in rows.items()]
    unread = got.get("unread") or ()
    homes = [replace(h, unread=True) if h.id in unread else h for h in homes]
    # A slot says "another home at this address": of the address it was given at, not of one read since.
    return rows, [replace(h, slot=None) if h.slot and stored[h.id] and h.key != stored[h.id] else h for h in homes]


def right_addresses(got: dict, resolve=None) -> dict[str, dict]:
    """The homes whose stored address none of their ads gives, by id, each with the address that is
    right: `postcode`, `street`, `number`, `box`, and `lat` and `lon` when the pin is to move with it.

    A home's address is written from its first ad and stays while others join it, so it is wrong when
    that ad was misread (Rue Modèle 126/128 kept as 126, box 128), when it hid the address another ad of
    the home gives, or when it is corrected later. Of the addresses the home's ads give (those on their
    site still, when any is), the one the official register knows is right (`resolve`, asked only where
    they differ), else the one most of them give, else one with its box. An address an ad gives, or gave
    while it was on its site and none contradicts since, stays, unless the register was asked about it
    and has it not, and has another the ads give. A home that stands at its building takes the one box
    its ads name: without it, box 404 of the building would join the home that holds box 403's ad, their
    photos being the same. The pin moves
    only to a home that has none, or whose pin is not at the ad's place at all: a portal's pin is
    often a house or two off, and judges read distances from it. A home that has its address and no pin
    takes the pin of an ad that gives both. A register that does not answer is not asked again in the
    pass: this step stands before the judging, and what it would have settled waits for the next run."""
    ads: dict[str, list[dict]] = defaultdict(list)
    for l in got["listings"]:
        if "street" not in l:
            return {}                    # an older site does not say its ads' addresses
        ads[l.get("property_id")].append(l)
    right, silent = {}, False

    def known(l: dict) -> bool | None:
        """Whether the register has the address an ad gives; None when it does not answer, now or before."""
        nonlocal silent
        if silent or resolve is None:
            return None
        pin = (l["lat"], l["lon"]) if l.get("lat") is not None and l.get("lon") is not None else None
        said = resolve(l.get("postcode"), *address_parts(l.get("street"), l.get("number"), l.get("box")), near=pin).outcome
        silent = said == registers.UNREACHABLE
        return None if silent else said == registers.FOUND

    def one(ls: list[dict]) -> dict:                             # of the ads that give one address, one with a pin
        return next((l for l in ls if l.get("lat") is not None and l.get("lon") is not None), ls[0])

    for p in got["properties"]:
        if p.get("merged_into"):
            continue
        ever: dict[str, list[dict]] = defaultdict(list)          # each address its ads give or gave
        for l in ads[p["id"]]:
            if key := _key_of(l):
                ever[key].append(l)
        said = {key: here for key, ls in ever.items() if (here := [l for l in ls if not l.get("gone")])} or ever
        mine = _key_of(p)
        building, box = mine.rsplit("|", 1) if mine else (None, "")
        boxes = sorted((k for k in ever if building and k.rsplit("|", 1)[0] == building and not k.endswith("|")), key=lambda k: (-len(ever[k]), k))
        if mine and not box and len({plain_box(k) for k in boxes}) == 1 and all(k.rsplit("|", 1)[0] == building for k in said):
            said, ranked, best = ever, boxes[:1], boxes[0]
        elif p.get("status") == "gone":                          # nobody looks at it: only its box matters, to an ad that comes back
            continue
        else:
            against = [k for k in said if k != mine and not (building and k == f"{building}|")]
            stands = mine in ever and not against or mine in said and (
                p.get("address_id") or all(k.rsplit("|", 1)[0] == building for k in said)
                # Asked about this very address, which it has not: an answer about an older one says nothing.
                or p.get("register_checked") != p.get("address_key") or p.get("address_key") != mine or known(one(said[mine])) is not False)
            if not said or stands:
                if mine in ever and (p.get("lat") is None or p.get("lon") is None) and one(ever[mine]).get("lat") is not None:
                    l, (street, number, box) = one(ever[mine]), address_parts(p.get("street"), p.get("number"), p.get("box"))
                    right[p["id"]] = {"postcode": p.get("postcode"), "street": street, "number": number, "box": box, "lat": l["lat"], "lon": l["lon"]}
                continue
            ranked = sorted((k for k in said if k != mine), key=lambda k: (-len(said[k]), k.endswith("|"), k))
            best = None if mine in said else ranked[0]
        if len(ranked) > 1 or best is None:
            found = next((k for k in ranked if known(one(said[k]))), None)
            best = found or (None if silent else best)
        if best is None:
            continue
        l = one(said[best])
        street, number, box = address_parts(l.get("street"), l.get("number"), l.get("box"))
        right[p["id"]] = {"postcode": l.get("postcode"), "street": street, "number": number, "box": box}
        if l.get("lat") is not None and l.get("lon") is not None and (
                p.get("lat") is None or p.get("lon") is None or metres((p["lat"], p["lon"]), (l["lat"], l["lon"])) > ONE_PLACE_M):
            right[p["id"]].update(lat=l["lat"], lon=l["lon"])
    return right


def address_rows(got: dict, merges: list) -> list[dict]:
    """The homes whose address the site is to write anew, once `merges` are made, as a batch carries
    them (`addresses`): the ones at another address than their ads give (`right_addresses`), the ones
    whose key an older reading made, and the ones that stand at one address in one slot with another
    home and are not that home, each in the next free slot. Whole: a box left out is no box."""
    going = {m.source for m in merges}
    rows, _ = homes_of(got)
    live = {i: p for i, p in rows.items() if i not in going}
    stored = {p["id"]: p.get("address_key") for p in got["properties"]}
    right = got.get("addresses") or {}
    keys = {i: _key_of(p) for i, p in live.items()}
    slot = {i: p.get("address_slot") or 0 for i, p in live.items()}
    still = [i for i in live if keys[i] and keys[i] == stored[i] and i not in right]
    taken = {(keys[i], slot[i]): i for i in still}
    out = []
    for i in sorted((i for i in live if i not in set(still) and (i in right or keys[i] != stored[i])),
                    key=lambda i: (live[i].get("first_seen") or 0, i)):
        if keys[i]:
            slot[i] = next(n for n in (slot[i], *range(len(live) + 1)) if (keys[i], n) not in taken)
            taken[(keys[i], slot[i])] = i
        p = live[i]
        street, number, box = address_parts(p.get("street"), p.get("number"), p.get("box"))
        out.append({"property_id": i, "postcode": p.get("postcode"), "street": street, "number": number, "box": box, "address_slot": slot[i],
                    **{k: right[i][k] for k in ("lat", "lon") if k in right.get(i, {})}})
    return out


def planned(got: dict) -> tuple[dict, Plan, Counter]:
    """The homes not merged away, by id; what the rules make of them; the members' clicks, by home."""
    rows, homes = homes_of(got)
    clicks = Counter(a["property_id"] for a in got["actions"] if a.get("property_id") and a.get("kind") not in READ_MARKS)
    decided = {(c["a"], c["b"]): c["decided"] for c in got["candidates"] if c.get("decided") in ("same", "different")}
    return rows, plan(homes, clicks, {i: p.get("first_seen") for i, p in rows.items()}, decided), clicks


def send_addresses(send, rows: list[dict]) -> tuple[int, list[tuple[str, str]], object | None]:
    """Addresses written anew, a batch at a time by `send(batch)`. A refusal that names a home of the
    batch (another holds its address: a merge an answer held, or that waits for the next run) leaves
    that home out and sends the rest. Returns how many are stored, the homes left out with why, and the
    site's answer to a batch it did not take, if any."""
    done, left = 0, []
    for i in range(0, len(rows), ADDRESSES_A_BATCH):
        batch = rows[i:i + ADDRESSES_A_BATCH]
        while batch:
            a = send(batch)
            if a.ok:
                done += len(batch)
                break
            named = (a.data.get("property") if isinstance(a.data, dict) else None) if a.outcome == REFUSED else None
            out = next((r for r in batch if r["property_id"] == named), None)
            if out is None:
                return done, left, a
            batch = [r for r in batch if r is not out]
            left.append((named, a.detail))
    return done, left, None


def doubtful(got: dict, merges: list = ()) -> tuple[list[str], list[str]]:
    """The homes that still look wrong once the step is done: the ones whose address looks misread
    (identity.looks_misread), and the ones whose ads look like two flats (identity.two_flats). By id,
    those on the site still. Nothing is done about them: they are said, so that someone looks."""
    into = {m.source: m.into for m in merges}
    rows, _ = homes_of(got)
    live = {i: p for i, p in rows.items() if i not in into and p.get("status") != "gone"}
    ads: dict[str, list[Home]] = defaultdict(list)
    for l in got["listings"]:
        if not l.get("gone") and "street" in l:
            ads[into.get(l.get("property_id"), l.get("property_id"))].append(Home.of({**l, "id": l["key"]}, [], [l.get("epc_kwh")]))
    misread = [i for i, p in sorted(live.items()) if looks_misread(*address_parts(p.get("street"), p.get("number"), p.get("box"))[:2])]
    mixed = [i for i in sorted(live) if any(two_flats(a, b) for n, a in enumerate(ads[i]) for b in ads[i][n + 1:])]
    return misread, mixed


def doubtful_said(misread: list[str], mixed: list[str]) -> str:
    """Homes that look wrong as a line says them, by id: no line of the run names an address."""
    def some(ids: list[str], one: str, many: str) -> str:
        return f"{len(ids)} {one if len(ids) == 1 else many} ({', '.join(ids[:NAMED])}{', …' if len(ids) > NAMED else ''})" if ids else ""
    return "; ".join(x for x in (some(misread, "address looks misread", "addresses look misread"),
                                 some(mixed, "home looks like two flats", "homes look like two flats")) if x)


def photos(ctx, got: dict, run: dict | None = None, budget: float | None = None) -> tuple[dict, object | None]:
    """The prints of the ads of every pair only photos can settle, into `got["photos"]`: by ad, the
    prints of an ad whose photos (its first MAX_PHOTOS) each have a print or are known not to be a
    picture. An ad with a photo not printed yet is left out, and so is its pair: two homes.
    Into `got["unread"]` the homes one by their facts with such an ad: a question until it is read.

    With `run` (the head of a run that holds the lease), the photos without a print are printed
    first, a pair's at a time, for at most `budget` seconds, and the prints go to the site
    PRINTS_A_BATCH a batch. Returns what it did, counted (`ads`, `compared`, `printed`, `left`,
    `said`), and the site's answer to a batch it did not take, if any."""
    got["photos"] = {}
    _, homes = homes_of(got)
    decided = {tuple(sorted((c["a"], c["b"]))) for c in got["candidates"] if c.get("decided") in ("same", "different")}
    got["unread"] = set()
    by_home = defaultdict(list)
    for l in sorted(got["listings"], key=lambda l: (bool(l.get("gone")), l["key"])):
        by_home[l.get("property_id")].append(l["key"])
    pairs = [pair for pair in photo_pairs(homes) if pair not in decided]
    keys = list(dict.fromkeys(k for pair in pairs for home in pair for k in by_home[home]))
    by_id = {h.id: replace(h, photos=()) for h in homes}
    facts = {pair for pair in pairs if compare(by_id[pair[0]], by_id[pair[1]]) in ((SAME, ONE_EACH), (SAME, BRUSSELS))}
    got["unread"] = {home for pair in facts for home in pair}          # until its photos are read, below
    report = {"ads": len(keys), "compared": 0, "printed": 0, "left": 0, "spared": 0, "said": ""}
    if not keys:
        return report, None
    a = ctx.site.photos(keys)
    if not a.ok:
        report["said"] = f"the site's photos could not be read: {a}"
        return report, None
    urls: dict[str, list[str]] = {}          # ad -> its photos, in its order
    known: dict[str, str | None] = {}         # url -> its print, or None: not a picture
    for r in a.data:
        if not isinstance(r, dict) or not isinstance(r.get("key"), str):
            continue
        ad = [p for p in r.get("photos") or [] if isinstance(p, dict) and isinstance(p.get("url"), str)][:pictures.MAX_PHOTOS]
        urls[r["key"]] = [p["url"] for p in ad]
        for p in ad:
            if isinstance(p.get("print"), str) and PRINT.fullmatch(p["print"]):
                known[p["url"]] = p["print"]
            elif p.get("error"):
                known.setdefault(p["url"], None)
    failed = None
    whole, wanted = _reading(pairs, by_home, urls, known, facts)
    missing = list(dict.fromkeys(u for k in keys for u in urls.get(k, []) if u not in known))
    missing.sort(key=lambda u: u not in whole)          # each host prints the whole ads first
    if run is not None and missing:
        made, report["left"] = pictures.print_photos(missing, client=ctx.photo_client, budget=budget, sleep=ctx.sleep,
                                                     clock=lambda: ctx.now() / 1000, wanted=wanted,
                                                     on_row=lambda r: known.__setitem__(r["url"], r.get("print")))
        report["printed"] = sum(1 for r in made if r.get("print"))
        report["spared"] = len(missing) - len(made) - report["left"]
        for i in range(0, len(made), PRINTS_A_BATCH):
            answer = _send(ctx, lambda: ctx.site.ingest({"run": run, "prints": made[i:i + PRINTS_A_BATCH]}))
            if not answer.ok:
                failed = answer
                report["said"] = f"the site did not take a batch of prints ({answer})"
                break
    elif missing:
        report["left"] = sum(1 for u in missing if wanted(u) is not False)
        report["spared"] = len(missing) - report["left"]
    for k in keys:
        if k in urls and urls[k] and all(u in known for u in urls[k]):
            prints = tuple(int(known[u], 16) for u in urls[k] if known[u])
            if prints:
                got["photos"][k] = prints
    got["unread"] = {home for home in got["unread"]
                     if any(len(urls.get(k, [])) >= PHOTOS_SHARED and any(u not in known for u in urls[k]) for k in by_home[home])}
    report["compared"] = len(got["photos"])
    return report, failed


def _reading(pairs: list, by_home: dict, urls: dict, known: dict, facts: set = frozenset()):
    """How the photos of the ads of `pairs` are read: of each two ads compared, one whole, the other
    photo by photo after it while the two may still be one set. The one read whole is the one
    already read, if one is (the usual pass: a new ad against the prints the site holds), else the
    one with more photos, which bounds the other more tightly (identity.no_set_possible). Of two homes one by
    their facts (`facts`) both are read whole: what counts there is whether they share any. Returns the
    photos of the ads read whole, and `wanted(url)` for the printer: True to read it now, False when
    no pair needs it any more, None when that waits on an ad not read whole yet. `known` is what is
    printed so far (url -> print, or None: no picture), and grows as the printer goes."""
    by_ad: dict[str, list[str]] = {}                    # an ad read photo by photo -> the ads it is read against
    whole_ads: set[str] = set()
    for a, b in pairs:
        for x in by_home[a]:
            for y in by_home[b]:
                if urls.get(x) and urls.get(y) and (a, b) in facts:
                    whole_ads |= {x, y}
                elif urls.get(x) and urls.get(y):
                    w, p = sorted((x, y), key=lambda k: (not all(u in known for u in urls[k]), -len(urls[k]), k))
                    whole_ads.add(w)
                    by_ad.setdefault(p, []).append(w)
    ads_of: dict[str, list[str]] = defaultdict(list)
    for ad in {*whole_ads, *by_ad}:
        for u in urls[ad]:
            ads_of[u].append(ad)

    def read(ad: str) -> bool:
        return all(u in known for u in urls[ad])

    def printed(ad: str) -> list[int]:
        return [int(known[u], 16) for u in urls[ad] if known.get(u)]

    def wanted(url: str) -> bool | None:
        ads = ads_of.get(url, [])
        if not ads or any(ad in whole_ads for ad in ads):
            return True
        answer = False
        for ad in ads:
            for w in by_ad[ad]:
                if not read(w):
                    answer = None
                elif not no_set_possible(printed(ad), sum(1 for u in urls[ad] if u not in known), printed(w)):
                    return True
        return answer

    return {u for ad in whole_ads for u in urls[ad]}, wanted


def new_pairs(made: Plan, got: dict) -> list[Candidate]:
    """The questions the site does not hold yet. One it holds stands as it was asked, but one whose ads a join has moved
    since (`moved`) no longer waits for an answer, and is asked anew of the homes as they are. One that waits only for
    photos to be read (`got["unread"]`) is nobody's yet: the run that reads them joins the two or asks."""
    held = {tuple(sorted((c["a"], c["b"]))) for c in got["candidates"] if not c.get("moved")}
    unread = got.get("unread") or ()
    waits = lambda c: c.reason in (ONE_EACH, BRUSSELS) and (c.a in unread or c.b in unread)
    return [c for c in made.candidates if tuple(sorted((c.a, c.b))) not in held and not waits(c)]


# The questions the rules may settle: those of one address or one place, which a fact both rows
# state tells apart (identity.two_homes); and those one certificate raised, once it is
# known to stand on other boxes of the building too, and so to be no flat's (shared_certificates). Not
# the register's, nor another of two addresses: there the rules see two homes, and that is what is asked.
SETTLES = PHOTO_QUESTIONS | {"same address, different facts", ONE_CERTIFICATE, "same certificate, different facts", ONE_EACH, BRUSSELS, SAME_FACTS}
FACTS_APART = "facts no longer the same"      # of a question facts raised, when an ad of either has said otherwise since


def settled_rows(got: dict) -> list[dict]:
    """The questions the site holds of one address or one place (`SETTLES`), with no word of a member's
    about them, whose answer by the rules is not what the site holds: two homes by a rule (`{a, b,
    rule}`), or, settled before and open now, a question again (`rule` None). One the rules
    make one home is left: it ends with its merge."""
    _, homes = homes_of(got)
    by_id = {h.id: h for h in homes}
    out = []
    for c in got["candidates"]:
        reason = c.get("reason") or ""
        if c.get("decided") or c.get("his") or not any(reason == q or reason.startswith(q + ", ") for q in SETTLES):
            continue
        a, b = by_id.get(c["a"]), by_id.get(c["b"])
        if a is None or b is None:
            continue
        answer, rule = compare(a, b)
        if answer == DIFFERENT and not rule and reason.startswith((ONE_EACH, SAME_FACTS)) and not to_the_digit(a, b):
            rule = FACTS_APART
        rule = rule if answer == DIFFERENT and rule else None
        if rule != c.get("settled"):
            out.append({"a": c["a"], "b": c["b"], "rule": rule})
    return out


def settled_said(settled: int, again: int) -> str:
    """Settled questions as a line says them: "3 settled as two homes, 1 his again"."""
    return ", ".join(x for x in (f"{settled} settled as two homes" if settled else "", f"{again} for you to decide again" if again else "") if x)


def _counted(rows: list[dict]) -> tuple[int, int]:
    return sum(1 for r in rows if r["rule"]), sum(1 for r in rows if not r["rule"])


def merge_rows(merges: list) -> list[dict]:
    """Merges as a batch carries them, each with the rule that made it: the site keeps the rule."""
    return [{"from": m.source, "into": m.into, "rule": m.rule} for m in merges]


def pair_rows(pairs: list) -> list[dict]:
    return [{"a": c.a, "b": c.b, "reason": c.reason} for c in pairs]


def cmd_dedupe(ctx, apply: bool = False, ask_registers: bool = False) -> int:
    got, failed = read(ctx)
    if failed:
        ctx.say(f"dedupe: reading the site's {failed[0]} failed: {failed[1]}")
        return 1
    got["addresses"] = right_addresses(got, ctx.resolve)
    seen, _ = photos(ctx, got)
    rows, made, clicks = planned(got)
    anew = address_rows(got, made.merges)
    fresh = new_pairs(made, got)
    settle = settled_rows(got)

    ctx.say(f"{len(rows)} homes, {len(made.merges)} to merge, {len(made.candidates)} to decide"
            + (f", {settled_said(*_counted(settle))}" if settle else "") + f" (identity {IDENTITY_VERSION})")
    if seen["ads"]:
        ctx.say(f"photos: {seen['compared']} of the {seen['ads']} ads only photos can settle are printed"
                + (f"; {seen['left']} photos wait for the scheduled run to print them" if seen["left"] else "")
                + (f"; {seen['spared']} need not be: their ads cannot be one set" if seen["spared"] else "")
                + (f"; {seen['said']}" if seen["said"] else ""))
    for m in made.merges:
        ctx.say(f"  {_where(rows[m.into])}: {m.source} is {m.into} ({m.rule})"
                + (f", which holds {clicks[m.into]} of your clicks" if clicks[m.into] else ""))
    for c in made.candidates:
        ctx.say(f"  to decide: {c.a} ({_where(rows[c.a])}) and {c.b} ({_where(rows[c.b])}): {c.reason}")
    for r in settle:
        ctx.say(f"  {r['a']} and {r['b']} ({_where(rows[r['a']])}): " + (f"two homes, {r['rule']}" if r["rule"] else "for you to decide again"))
    held_at = {p["id"]: p for p in got["properties"]}
    for a in anew:
        ctx.say(f"  {a['property_id']} stood at {_where(held_at[a['property_id']])}: {_where(a)}" + (f", home {a['address_slot'] + 1} there" if a["address_slot"] and _key_of(a) else ""))
    if wrong := doubtful_said(*doubtful(got, made.merges)):
        ctx.say(f"to look at: {wrong}")
    if ask_registers:
        _registers(ctx, rows)
    if not made.merges and not fresh and not settle and not anew:
        ctx.say("no home is stored twice" if not made.candidates
                else f"nothing to send: the {len(made.candidates)} pairs are already waiting for your decision")
        return 0
    if not apply:
        ctx.say("nothing sent: run it again with --apply")
        return 0

    now = ctx.now()
    run = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": "mac",
           "started": now, "sha": ctx.sha(), "hunts": []}   # a pass from the Mac: it judges for no hunt
    a = ctx.site.start(run, LEASE_MINUTES)
    if not a.ok:
        ctx.say(f"dedupe: the lease was not given: {a}")
        return 1
    batches = [{"merges": merge_rows(made.merges[i:i + MERGES_A_BATCH])} for i in range(0, len(made.merges), MERGES_A_BATCH)]
    batches += [{"candidates": pair_rows(fresh[i:i + PAIRS_A_BATCH])} for i in range(0, len(fresh), PAIRS_A_BATCH)]
    batches += [{"settled": settle[i:i + PAIRS_A_BATCH]} for i in range(0, len(settle), PAIRS_A_BATCH)]
    held: list[dict] = []             # merges a member's answers hold: not made, and not a failure
    unstored: list[dict] = []         # merges of a batch the site refused or could not store
    for batch in batches:
        a = _send(ctx, lambda: ctx.site.ingest({"run": run, **batch}))
        if a.ok:
            for h in a.held:
                held.append(h)
                ctx.say(f"  held: {_held(h)}")
            continue
        if a.outcome in (REFUSED, AGAIN):
            # The site said no to this batch and stored nothing of it. The run goes on: whatever a member
            # said, or whatever was joined meanwhile, the next pass reads.
            unstored += batch.get("merges", [])
            ctx.say(f"dedupe: the site {'refused' if a.outcome == REFUSED else 'could not store'} a batch, and stored nothing of it: {a}. "
                    "The rest goes on: run dedupe again to see what is left")
            continue
        if a.outcome in (CONNECTION_ERROR, SERVER_ERROR):
            ctx.say(f"dedupe: the site did not answer ({a}); the batch may be stored: run dedupe again to see what is left")
        else:
            ctx.say(f"dedupe: the run cannot go on: {a}")
        ctx.site.finish(run, "failed", f"dedupe stopped: {a}"[:500], ctx.now())
        return 1
    put, unput, failed = send_addresses(lambda b: _send(ctx, lambda: ctx.site.ingest({"run": run, "readdressed": b})), anew)
    for i, why in unput:
        ctx.say(f"  the address of {i} is not stored: {why}")
    if failed is not None:
        ctx.say(f"dedupe: the site did not take the addresses written anew: {failed}. The merges are stored; run dedupe again")
    left = {(m["from"], m["into"]) for m in (*held, *unstored)}
    merged = [m for m in made.merges if (m.source, m.into) not in left]
    rules = Counter(m.rule for m in merged)
    summary = (f"identity {IDENTITY_VERSION}: {len(merged)} rows were homes already stored ("
               + ", ".join(f"{n} by {rule}" for rule, n in sorted(rules.items())) + "): "
               + "; ".join(f"{m.source} is {m.into}" for m in merged)
               + (f". {len(held)} held by your answers: " + "; ".join(_held(h) for h in held) if held else "")
               + (f". {len(unstored)} not stored: the site refused or could not store their batch" if unstored else "")
               + (f". {len(made.candidates)} pairs left to decide" if made.candidates else "")
               + (f". Questions: {settled_said(*_counted(settle))}" if settle else "")
               + (f". {put} addresses written anew" if put else "") + (f", {len(unput)} not stored" if unput else ""))
    a = _send(ctx, lambda: ctx.site.finish(run, "done", summary[:2000], ctx.now()))
    if not a.ok:
        ctx.say(f"dedupe: the merges are stored, but ending the run failed: {a}")
        return 1
    ctx.say(f"sent: {len(merged)} merged, {len(made.candidates)} to decide" + (f", {settled_said(*_counted(settle))}" if settle else "")
            + (f", {len(held)} held by your answers" if held else "") + (f", {len(unstored)} not stored" if unstored else "")
            + (f", {put} addresses written anew" if put else "") + f", in run {run['id']}")
    return 1 if unstored or failed is not None else 0


def _registers(ctx, rows: dict) -> None:
    """Ask the official register about every home's address. Reads only; nothing is stored."""
    seen = Counter()
    for i, p in sorted(rows.items()):
        got = registers.resolve(p.get("postcode"), *address_parts(p.get("street"), p.get("number"), p.get("box")))
        seen[got.outcome] += 1
        ctx.say(f"  register: {i} {_where(p)}: {got.outcome}" + (f" {got.id}" if got.id else "") + (f" ({got.detail})" if got.detail else ""))
    ctx.say("registers: " + ", ".join(f"{n} {outcome}" for outcome, n in sorted(seen.items())))
