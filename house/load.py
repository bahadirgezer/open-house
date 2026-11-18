"""Send one collect to the site: the match and push steps.

    python -m house load <collect.json> [--kind normal|mac] [--dry]

What the site holds is read first (its homes and listings). Every listing the site does not know
is placed by the repo's own rule (``identity.place``) against the homes it holds and those this
collect has just made: a new ad at a known address joins its home, a home the rules cannot tell
apart from another becomes a pair for a person to decide, and a second home at one address takes the
next slot, on purpose. A batch that named a held address as a new home would be refused whole.

What is sent:

- a home row for a new home, and for a known ad only when it is its home's one ad: a row from one
  source never overwrites the address or the facts another source gave the same home. An ad that now
  gives an address another home holds (it hid its own, or corrected it) sends the row without the
  address: the site would refuse the home whole, its price and its photos with it, run after run.
  Whether the two are one home is the next step's to say, from the ad (``dedupe.right_addresses``);
- every listing read, as it was read now;
- for each ad the site holds whose count of runs absent from its search moved (house/gone.py), that
  count, beside its home's rows; and for an ad its page said is gone, that too, with a ``gone``
  event. The site makes a home gone when every ad of it is;
- events only for what changed: ``new``; ``price`` and ``status`` from the listing row the site
  holds; ``description`` and ``photos`` from the two fingerprints (``listing.material``), the first
  words of an ad that had none marked as such (``FIRST``);
  ``relisted`` for an ad that had gone;
- each home's rows together, at most 48 rows a batch (the site takes 50), then the pairs; a
  refused batch is sent again one home at a time, so one bad home does not cost the others;
- then the rows read and found outside every hunt's search (``skipped``), each with the facts it was
  left out for, the mails read (``mail``), and for a normal run each source's health and its first
  failing page. A ``mac`` pass only adds listings: health from it would make the site take it for a
  collecting run in which the other sources were silent, so it sends none, and it names no version of
  a hunt's search; nor does it send what it left out, read by a search that is not the hunts'.

What the site held back because a person's answer stands over it (``held``) is said, not counted as
refused. Nothing printed names an address. Exit 0 when everything was stored, 1 otherwise.
"""

from __future__ import annotations

import dataclasses
import hashlib
import json
import re
import time
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from house import gone, site
from house.identity import Home, address_key, address_parts, asked_now, new_buildings, newly_built, place, shared_certificates
from house.listing import Listing, material, wordless

BATCH = 48            # rows a batch: the site takes 50
LEASE_MINUTES = 30
WAITS = (2, 5, 10)    # seconds to wait before asking a busy site again
AGAIN = (site.CONNECTION_ERROR, site.SERVER_ERROR, site.AGAIN)
KINDS = ("normal", "mac")
FIRST = "first"       # what a `description` event says is new when the ad had no words before: nobody rewrote them
ADDRESS = ("postcode", "street", "number", "box", "lat", "lon")   # of a home row: where it is
_ADDRESS = re.compile(r'the home at .*? \("[^"]*"\)')   # as the site's refusal names the home that holds an address (store.ts addressed)


# ---------------------------------------------------------------- what the site holds

@dataclass
class Known:
    homes: list[Home]                                # every home not merged away
    into: dict = field(default_factory=dict)         # home id -> the home it was merged into, or None
    by_key: dict = field(default_factory=dict)       # listing key -> its row
    ads: Counter = field(default_factory=Counter)    # home id (live) -> how many ads it holds
    certificates: list = field(default_factory=list)   # each ad's certificate, with the address it stands on
    new: list = field(default_factory=list)            # each ad's address, with whether it says its flat is a new build

    def live(self, home_id: str) -> str:
        """The home an id stands for now: a home merged away points at the one it became."""
        seen = set()
        while self.into.get(home_id) and home_id not in seen:
            seen.add(home_id)
            home_id = self.into[home_id]
        return home_id


def read(api: site.Site) -> tuple[Known | None, site.Answer | None]:
    """The homes and the listings, every page of them; on a failed read, the answer that failed."""
    props = api.properties()
    if not props.ok:
        return None, props
    rows = api.listings()
    if not rows.ok:
        return None, rows
    known = Known(homes=[], into={p["id"]: p.get("merged_into") for p in props.data},
                  by_key={r["key"]: r for r in rows.data})
    ads: dict[str, list] = {}
    for r in rows.data:
        home = known.live(r["property_id"])
        known.ads[home] += 1
        ads.setdefault(home, []).append(r)
    known.homes = [Home.of(asked_now(p, rs), [r.get("epc_ref") for r in rs], [r.get("epc_kwh") for r in rs], any(_new(r) for r in rs),
                           portals={r["source"] for r in rs if not r.get("gone") and r.get("source")})
                   for p in props.data if not p.get("merged_into") for rs in [ads.get(p["id"], [])]]
    at = {h.id: h.key for h in known.homes}
    known.new = [(address_key(r.get("postcode"), *address_parts(r.get("street"), r.get("number"), r.get("box"))) or at.get(h), _new(r))
                 for h, rs in ads.items() for r in rs]
    known.certificates = [(r.get("epc_ref"), address_key(r.get("postcode"), *address_parts(r.get("street"), r.get("number"), r.get("box"))) or at.get(h))
                          for h, rs in ads.items() for r in rs if r.get("epc_ref")]
    return known, None


# ---------------------------------------------------------------- what to send

@dataclass
class Plan:
    batches: list[dict] = field(default_factory=list)   # homes with their listings and events, then pairs
    tail: list[dict] = field(default_factory=list)      # skipped, mail, health, pages
    read: int = 0
    new_homes: int = 0
    joined: int = 0
    known: int = 0
    pairs: int = 0
    skipped: int = 0
    changes: Counter = field(default_factory=Counter)   # event kind -> how many
    rules: Counter = field(default_factory=Counter)     # the rule that joined a new ad to a home -> how many
    rows_left_out: int = 0                              # known ads in a home of several: no home row sent
    held: int = 0                                       # known ads whose address another home holds: their home row without it
    absent: int = 0                                     # ads absent from a search that read their part to the end
    back: int = 0                                       # ads absent before, returned by their search again
    options: int = 0                                    # ads for sale that their search row shows under option
    gone: int = 0                                       # ads their page said are gone


def _new(row: dict) -> bool:
    """An ad says its home is a new build."""
    return newly_built(row.get("build_year"), row.get("condition"))


def new_home_id(key: str) -> str:
    return "p_" + hashlib.sha256(key.encode()).hexdigest()[:16]


def plan(out: dict, known: Known, now: int, kind: str = "normal") -> Plan:
    p = Plan()
    groups: dict[str, dict] = {}
    pairs: list[dict] = []
    # A certificate on two boxes of one building is no flat's, whether the site holds both or this collect brings one: it places no ad.
    shared = shared_certificates([*known.certificates, *((d.get("epc_ref"), address_key(d.get("postcode"), *address_parts(d.get("street"), d.get("number"), d.get("box"))))
                                                         for d in out["listings"])])
    projects = new_buildings([*known.new, *((address_key(d.get("postcode"), *address_parts(d.get("street"), d.get("number"), d.get("box"))), _new(d)) for d in out["listings"])])

    def as_known(h: Home) -> Home:
        """A home without the certificates that are no flat's, and new when its building is."""
        return dataclasses.replace(h, certificates=h.certificates - shared, brussels=h.brussels - shared,
                                   new_build=h.new_build or bool(h.key and tuple(h.key.split("|")[1:3]) in projects))

    known.homes = [as_known(h) for h in known.homes]
    mine = {h.id: h for h in known.homes}
    at = {(h.key, h.slot): h.id for h in known.homes if h.key}        # who holds an address

    def group(home_id: str) -> dict:
        return groups.setdefault(home_id, {"properties": [], "listings": [], "missed": [], "events": []})

    def event(home_id: str, l: Listing, what: str, old=None, new=None) -> dict:
        p.changes[what] += 1
        return {"property_id": home_id, "listing_key": l.key, "at": now, "kind": what,
                "old": None if old is None else str(old), "new": None if new is None else str(new)}

    for l in (Listing.from_dict(d) for d in out["listings"]):
        p.read += 1
        old = known.by_key.get(l.key)
        if old:
            home_id = known.live(old["property_id"])
            g = group(home_id)
            p.known += 1
            if known.ads[home_id] == 1:
                row, key = _home_row(home_id, l), address_key(l.postcode, *address_parts(l.street, l.number, l.box))
                if key and home_id in mine and at.get((key, mine[home_id].slot), home_id) != home_id:
                    row = {k: v for k, v in row.items() if k not in ADDRESS}
                    p.held += 1
                elif key and home_id in mine and key != mine[home_id].key:
                    # Its new address, for the ads that come after it in this collect.
                    moved = dataclasses.replace(mine[home_id], key=key, postcode=l.postcode or mine[home_id].postcode)
                    known.homes = [moved if h.id == home_id else h for h in known.homes]
                    mine[home_id] = moved
                    at[(key, moved.slot)] = home_id
                g["properties"].append(row)
            else:
                p.rows_left_out += 1
            g["events"] += [event(home_id, l, what, *values) for what, values in _changes(old, l)]
        else:
            fresh = new_home_id(l.key)
            new = as_known(Home.of({"id": fresh, "postcode": l.postcode, "street": l.street, "number": l.number, "box": l.box,
                           "lat": l.lat, "lon": l.lon, "type": l.type, "bedrooms": l.bedrooms,
                           "living_m2": l.living_m2, "price": l.price}, [l.epc_ref], [l.epc_kwh], _new(l.to_dict()), portals=[l.source]))
            placed = place(new, known.homes)
            if placed.home:
                home_id = placed.home
                # Its portal shows the home from now on: a second ad of that portal with these facts is another flat's.
                known.homes = [dataclasses.replace(h, portals=h.portals | {l.source}) if h.id == home_id else h for h in known.homes]
                p.joined += 1
                p.rules[placed.rule] += 1
            else:
                home_id = fresh
                group(home_id)["properties"].append({**_home_row(home_id, l), "address_slot": placed.slot})
                known.homes.append(dataclasses.replace(new, slot=placed.slot))
                at[(new.key, placed.slot)] = home_id
                p.new_homes += 1
                pairs += [{"a": c.a, "b": c.b, "reason": c.reason} for c in placed.candidates]
            known.ads[home_id] += 1
            group(home_id)["events"].append(event(home_id, l, "new", None, l.price))
        group(home_id)["listings"].append({
            "key": l.key, "property_id": home_id, "source": l.source, "source_id": l.source_id, "url": l.url,
            "data": l.to_dict(), "hash": l.fingerprint(), "row_hash": out.get("row_hashes", {}).get(l.key, ""),
            "price": l.price, "status": l.status, "missed_runs": 0, "gone": False})

    _missed(p, out, known, now, group)
    p.batches = _batches(groups) + [{"candidates": pairs[i:i + BATCH]} for i in range(0, len(pairs), BATCH)]
    p.pairs = len(pairs)
    facts = out.get("out_of_scope_facts") or {}
    skipped = [] if kind == "mac" else [{"key": k, "row_hash": h, "facts": facts.get(k)}
                                        for k, h in sorted((out.get("out_of_scope") or {}).items())]
    p.skipped = len(skipped)
    rows = [("mail", m) for m in out.get("mail") or []]
    rows += [("health", h) for h in (out.get("health") or [] if kind == "normal" else [])]
    rows += [("skipped", s) for s in skipped]
    for i in range(0, len(rows), BATCH):
        b: dict = {}
        for name, row in rows[i:i + BATCH]:
            b.setdefault(name, []).append(row)
        p.tail.append(b)
    if kind == "normal":
        p.tail += [{"pages": [page]} for page in out.get("pages") or []]   # a page can be large: one a batch
    return p


def _missed(p: Plan, out: dict, known: Known, now: int, group) -> None:
    """The counts the collect made (house/gone.py), for ads the site holds as not gone and that
    were not read in full this run: a listing row read now carries its own (0). Gone is said only
    at the count the site asks for, with the event that says it; and so is an ad for sale that its
    search row, or the page of one its search missed, shows under option."""
    read = {d["key"] for d in out["listings"]}
    said, options = out.get("gone") or {}, set(out.get("options") or ())
    counts = out.get("missed") or {}
    for key in sorted(counts.keys() | options):
        old = known.by_key.get(key)
        if old is None or old.get("gone") or key in read:
            continue
        home_id = known.live(old["property_id"])
        option = key in options and old.get("status") == "for_sale"
        if key not in counts and not option:
            continue
        n = counts.get(key, 0)      # one its search returned and that was at 0 has none to send
        row = {"key": key, "property_id": home_id, "missed_runs": n}
        if option:
            row["status"] = gone.UNDER_OPTION
            p.options += 1
            p.changes["status"] += 1
            group(home_id)["events"].append({"property_id": home_id, "listing_key": key, "at": now, "kind": "status",
                                             "old": old["status"], "new": gone.UNDER_OPTION})
        if said.get(key) in gone.BECAUSE and n >= gone.after(said[key]):
            row["gone"] = said[key]
            p.gone += 1
            p.changes["gone"] += 1
            group(home_id)["events"].append({"property_id": home_id, "listing_key": key, "at": now, "kind": "gone",
                                             "old": None, "new": said[key]})
        if n:
            p.absent += 1
        elif key in counts:
            p.back += 1
        group(home_id)["missed"].append(row)


def _home_row(home_id: str, l: Listing) -> dict:
    return {"id": home_id, "postcode": l.postcode, "street": l.street, "number": l.number, "box": l.box, "lat": l.lat,
            "lon": l.lon, "type": l.type, "bedrooms": l.bedrooms, "living_m2": l.living_m2, "plot_m2": l.plot_m2,
            "price": l.price, "status": "gone" if l.status == "sold" else l.status,
            "main_photo": l.photos[0] if l.photos else None}


def _changes(old: dict, l: Listing) -> list[tuple[str, tuple]]:
    """What changed in a known ad, as (event kind, (old, new)). Price and status from the listing
    row the site holds; text and photos from the fingerprints, when the old one can be read."""
    out = []
    if old.get("gone"):
        out.append(("relisted", (None, l.price)))
    if old.get("price") is not None and l.price is not None and old["price"] != l.price:
        out.append(("price", (old["price"], l.price)))
    if old.get("status") and old["status"] != l.status and not old.get("gone"):
        out.append(("status", (old["status"], l.status)))
    if str(old.get("hash") or "").startswith("f1|"):
        first = FIRST if wordless(old["hash"]) else None
        out += [(what, (None, first if what == "description" else None)) for what in material(old["hash"], l.fingerprint()) if what in ("description", "photos")]
    return out


def _batches(groups: dict[str, dict]) -> list[dict]:
    """Each home's rows together, as few batches as fit. A home with more rows than a batch fills
    batches of its own, its home row first, so every later row finds the home."""
    out: list[dict] = []
    cur: dict = {}
    size = 0

    def flush():
        nonlocal cur, size
        if size:
            out.append(cur)
        cur, size = {}, 0

    for g in groups.values():
        rows = [(name, row) for name in ("properties", "listings", "missed", "events") for row in g[name]]
        if size + len(rows) > BATCH:
            flush()
        for i in range(0, len(rows), BATCH):
            if i:
                flush()
            for name, row in rows[i:i + BATCH]:
                cur.setdefault(name, []).append(row)
            size += len(rows[i:i + BATCH])
    flush()
    return out


# ---------------------------------------------------------------- sending it

@dataclass
class Sent:
    stored: Counter = field(default_factory=Counter)
    refused: list[str] = field(default_factory=list)
    held: list[dict] = field(default_factory=list)
    lost: str | None = None       # the lease was lost: nothing more was sent


def send(api: site.Site, run_head: dict, p: Plan, sleep=time.sleep) -> Sent:
    sent = Sent()

    def put(batch: dict, what: str) -> bool:
        a = None
        for wait in (*WAITS, None):
            a = api.ingest({"run": run_head, **batch})
            if a.outcome not in AGAIN or wait is None:
                break
            sleep(wait)
        if a.ok:
            for name, n in (a.data.get("counts") or {}).items():
                sent.stored[name] += n
            if not a.data.get("counts"):   # a site that does not count: count what was sent
                for name, rows in batch.items():
                    sent.stored[name] += len(rows)
            sent.held += a.held
            return True
        if a.outcome == site.BUSY:
            sent.lost = str(a)
        sent.refused.append(f"{what}: {a}")
        return False

    for n, b in enumerate(p.batches, 1):
        if sent.lost:
            break
        if put(b, f"batch {n}") or "candidates" in b or sent.lost:
            continue
        sent.refused.pop()        # said again below, home by home
        for home_id in dict.fromkeys(r.get("id") or r.get("property_id") for rows in b.values() for r in rows):
            one = {name: [r for r in rows if (r.get("id") or r.get("property_id")) == home_id] for name, rows in b.items()}
            if not put({k: v for k, v in one.items() if v}, f"home {home_id}") and sent.lost:
                break
    for n, b in enumerate(p.tail, 1):
        if sent.lost:
            break
        put(b, f"{' and '.join(b)} {n}")
    return sent


def _n(count: int, word: str) -> str:
    return f"{count} {word if count == 1 else word + 's'}"


def summary(p: Plan, sent: Sent, scope_version: int | None, kind: str) -> str:
    n = _n
    made = f"collected with search version {scope_version}" if scope_version is not None else \
        ("a pass that only adds listings" if kind == "mac" else "collected")
    gone_ = f", {p.absent} absent from their search, {p.gone} gone" if p.absent or p.gone else ""
    gone_ += f", {p.options} under option by their search" if p.options else ""
    return (f"{made}: {n(p.read, 'listing')} read, {n(p.new_homes, 'new home')}, {p.joined} joining a home, "
            f"{p.known} known, {n(p.pairs, 'pair')} to decide{gone_}; {len(sent.refused)} refused")


def report(p: Plan, sent: Sent) -> tuple[str, int, int, int, int, str]:
    """The load as a step of the run (run.upkeep_report): `stopped` when the site refused any of it, with the first
    refusal's own words. Otherwise the reason disappears with the session and the site may keep missing
    a new price, a photo or the end of an ad. Keep the home id and remove any address the site named."""
    n, homes = len(sent.refused), sum(r.startswith("home ") for r in sent.refused)   # the rest: a batch of pairs, mails or health
    why = _ADDRESS.sub("the home at its address", sent.refused[0]) if n else ""
    line = f"{_n(p.read, 'listing')} read" + (f"; stopped: the site refused {n}: {why}" if n else "")
    return "stopped" if n else "ok", sent.stored.get("listings", 0), p.read, homes, 0, line


# ---------------------------------------------------------------- the command

def cmd_load(ctx, path: Path, kind: str = "normal", dry: bool = False) -> int:
    try:
        out = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        ctx.say(f"refused: cannot read the collect {path}: {e}")
        return 2
    meta = ctx.site.meta()
    if not meta.ok:
        ctx.say(f"not loaded: reading the site's state failed: {meta}")
        return 1
    if meta.data.get("contract") != site.CONTRACT:
        ctx.say(f"not loaded: the site speaks contract {meta.data.get('contract')}; this run speaks {site.CONTRACT}")
        return 1
    known, failed = read(ctx.site)
    if failed is not None:
        ctx.say(f"not loaded: reading what the site holds failed: {failed}")
        return 1
    ctx.say(f"site: {len(known.homes)} homes, {len(known.by_key)} listings")
    now = ctx.now()
    p = plan(out, known, now, kind)
    # The version of each hunt's search the collect read (contract 2 says them per hunt); a pass from the Mac reads none.
    versions = (out.get("scope_versions") or {}) if kind == "normal" else {}
    scope_version = next(iter(versions.values()), None)
    ctx.say(_counts(p))
    if dry:
        Path(f"{path}.plan.json").write_text(json.dumps({"batches": p.batches, "tail": p.tail}, ensure_ascii=False),
                                             encoding="utf-8")
        ctx.say(f"dry: {len(p.batches) + len(p.tail)} batches planned, nothing sent")
        return 0

    head = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": kind,
            "started": now, "sha": ctx.sha(), "hunts": [{"hunt": h, "scope_version": v} for h, v in versions.items()]}
    a = ctx.site.start(head, LEASE_MINUTES)
    if not a.ok:
        ctx.say(f"not loaded: the lease: {a}")
        return 1
    sent = send(ctx.site, head, p, ctx.sleep)
    text = summary(p, sent, scope_version, kind)
    status = "failed" if sent.lost or (sent.refused and not sent.stored.get("listings")) else "done"
    end = ctx.site.finish(head, status, text, ctx.now())
    ctx.say(_report(head["id"], sent, status if end.ok else f"{status}, but the site was not told: {end}"))
    return 1 if sent.refused or not end.ok else 0


def _counts(p: Plan) -> str:
    lines = [f"read {_n(p.read, 'listing')}: {_n(p.new_homes, 'new home')}, {p.joined} joining a home, {p.known} known, "
             f"{_n(p.pairs, 'pair')} to decide, {p.skipped} outside your search"]
    if p.changes:
        lines.append("changes: " + ", ".join(f"{n} {k}" for k, n in sorted(p.changes.items())))
    if p.rules:
        lines.append("joined by: " + ", ".join(f"{n} {k}" for k, n in sorted(p.rules.items())))
    if p.rows_left_out:
        lines.append(f"{p.rows_left_out} known ads in a home of several: their home row is not sent")
    if p.held:
        lines.append(f"{p.held} known {'ads give' if p.held != 1 else 'ad gives'} the address of another home: left to dedupe")
    if p.options:
        lines.append(f"{_n(p.options, 'ad')} under option by {'its' if p.options == 1 else 'their'} search")
    if p.absent or p.back or p.gone:
        lines.append(f"{_n(p.absent, 'ad')} absent from {'its' if p.absent == 1 else 'their'} search, {p.gone} gone, "
                     f"{p.back} back in {'its' if p.back == 1 else 'their'} search")
    lines.append(f"{len(p.batches)} {'batch' if len(p.batches) == 1 else 'batches'} of homes and pairs, {len(p.tail)} of the rest")
    return "\n".join(lines)


def _report(run_id: str, sent: Sent, status: str) -> str:
    lines = [f"run {run_id}: {status}; stored " + (", ".join(f"{n} {k}" for k, n in sorted(sent.stored.items())) or "nothing")]
    lines += [f"held: {h.get('kind')} {h.get('key') or h.get('from')} stays in {h.get('property_id') or h.get('into')}: "
              f"{h.get('reason')}" for h in sent.held]
    lines += [f"REFUSED {r[:300]}" for r in sent.refused]
    if sent.lost:
        lines.append(f"stopped: the lease was lost: {sent.lost}")
    return "\n".join(lines)
