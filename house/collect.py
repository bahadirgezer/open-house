"""Run every enabled source for the scope and gather what they found.

A listing page is read only when its search row is new or changed since the last run
(``known``: key → row hash), or when it is a row skipped before that the search now wants
(``skipped``: key → the facts it was left out for, or None when they were not kept): first the ads that
were under option and whose row no longer says so (their homes are hidden until the page is read), then new ads,
then changed ones, then those read again, within ``max_details``. The sources are read at the same time, each at its own polite pace:
politeness is owed to a site, not to the clock. One source failing never stops the others,
whatever it raises. A source that is challenged, refused or rate-limited stops for this run and
is not tried another way; so does one whose listing pages fail three times in a row.

Given what the site holds (``held``), it also counts each ad its source's search should have
returned and did not, and reads the page of each to see whether it is gone; and it names each ad that
its search row shows under option while the site has it for sale (house/gone.py).
"""

from __future__ import annotations

import base64
import dataclasses
import gzip
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from house import fetch, gone
from house.config import Search
from house.listing import FILL_FIELDS, filled_in
from house.sources import SOURCES
from house.sources.base import Getter, Health, SourceError, Stub

# After one of these the source is not asked again this run.
STOPS = (fetch.CHALLENGE, fetch.FORBIDDEN, fetch.EGRESS_BLOCKED, fetch.CONNECTION_ERROR,
         fetch.UNAUTHORIZED, fetch.ENDPOINT_UNREACHABLE)
MAX_FAILS_IN_A_ROW = 3
# Seconds after which a source opens no further ad: the rest wait for the next run, as past `max_details`. A run gives a
# collect up after run.COLLECT_MAX, and with it all it read, so a new area's first sweeps must end before that. A search
# that itself took most of that time still leaves its ads READ_LEAST, or a wide one would find homes and never open one.
READ_FOR = 40 * 60
READ_LEAST = 10 * 60
BACK_FIRST = 50         # of the ads whose row says they are sold, or under option no longer, those whose page is read before the new ads: a usual run
                        # has a few, and a portal that moved its mark has them all
CHECKED_BY = 90 * 60    # seconds after which a source opens no further page of an absent ad (gone.MAX_CHECKS): with a wide search
                        # and many new ads the collect still ends before run.COLLECT_MAX, and the rest wait for the next run
FACTS = ("postcode", "type", "price", "bedrooms")   # what a row left out is kept with: what `wants` reads
ENOUGH_ROWS = 20    # rows of a source's searches before one fact missing from all of them says its page changed
MOST = 0.75         # of ENOUGH_ADS new ads or more: what most of their pages say speaks of the pages, not of the ads
ENOUGH_ADS = 10     # a new building may offer several similar flats, and sold ads can linger
A_TEXT = 40               # minimum length to keep a placeholder from counting as a description
AS_LISTED = "as_listed"   # beside FILL_FIELDS: the share of ads read whose page did not contradict a new ad's row
CONTROLS = 3        # known ads opened, at most, to see whether an ad for sale still reads as one
ALL_GONE = f"every ad it opened is gone by its own page, {CONTROLS} it knew among them"
PARTS_NAMED = 30    # parts of the search not read to the end that its health names


@dataclasses.dataclass
class _Found:
    """What one source found."""
    health: Health
    listings: list = dataclasses.field(default_factory=list)
    seen: list = dataclasses.field(default_factory=list)
    row_hashes: dict = dataclasses.field(default_factory=dict)
    out_of_scope: dict = dataclasses.field(default_factory=dict)
    facts: dict = dataclasses.field(default_factory=dict)    # key -> the facts it was left out for
    pages: list = dataclasses.field(default_factory=list)
    mail: list = dataclasses.field(default_factory=list)
    missed: dict = dataclasses.field(default_factory=dict)   # key -> missed runs after this run
    gone: dict = dataclasses.field(default_factory=dict)     # key -> what its page said: missing, sold or under option
    off: list = dataclasses.field(default_factory=list)      # ads their search row says are sold and whose page is not there
    options: list = dataclasses.field(default_factory=list)  # the ads its search rows show under option, for sale on the site


def collect(cfg: Search, transport, known: dict[str, str], *, mail_dir: Path | None = None,
            raw_dir: Path | None = None, max_details: int | None = None,
            sources: dict | None = None, sleep=time.sleep, clock=time.monotonic, status_path: Path | None = None,
            held: list[dict] | None = None, skipped: dict[str, dict | None] | None = None) -> dict:
    """Returns the run's output: ``listings`` (in scope, read this run), ``seen`` (every row a
    search returned), ``row_hashes`` (key → row hash of every listing read or unchanged),
    ``out_of_scope`` (key → row hash of listings read and then found outside the scope: the
    caller must remember these too, or they are read again every run), ``out_of_scope_facts`` (key
    → the facts `cfg.wants` left each out for: postcode, type, price, bedrooms), ``pages`` (per source, the
    first page its parser could not read, gzipped in base64), ``mail`` (each alert mail read: its
    id, outcome and how many listings it gave, for the site to record) and ``health``.

    ``status_path`` is rewritten as each source finishes, so whoever started a long collect in
    the background can see how far it is.

    ``held`` is every ad the site holds (``GET /api/state?kind=listings``). With it the output also
    has ``missed`` (key -> missed runs after this run, for each ad whose count moves) and ``gone``
    (key -> what its page said, for each ad found gone, or that its home's other ads are); an ad whose
    page still shows it is read in full and is among ``listings``. ``options`` are the ads for sale on the site
    that their search row shows under option, and whose page was not read this run."""
    sources = SOURCES if sources is None else sources
    by_source: dict[str, list] = {}
    for row in held or []:
        by_source.setdefault(row.get("source") or row["key"].split(":", 1)[0], []).append(row)
    started = _now()
    status = _Status(status_path, started, cfg.sources)

    def one(name: str) -> _Found:
        found = _Found(Health(name))
        try:
            _read(name, found, cfg, transport, known, sources, mail_dir, raw_dir, max_details, sleep, clock,
                  by_source.get(name, []), skipped or {})
        except Exception as e:  # nothing a source does may stop the others
            found.health.outcome, found.health.detail = fetch.PARSE_ERROR, _crash(e)
        status.done(name, found.health)
        return found

    with ThreadPoolExecutor(max_workers=max(1, len(cfg.sources))) as pool:
        founds = list(pool.map(one, cfg.sources))  # in the order of cfg.sources, whoever finished first
    finished = _now()
    status.finish(finished)

    out: dict = {"started": started, "finished": finished, "listings": [], "seen": [], "row_hashes": {},
                 "out_of_scope": {}, "out_of_scope_facts": {}, "pages": [], "mail": [], "health": [], "missed": {},
                 "gone": {}, "options": []}
    for found in founds:
        out["listings"] += found.listings
        out["seen"] += found.seen
        out["row_hashes"].update(found.row_hashes)
        out["out_of_scope"].update(found.out_of_scope)
        out["out_of_scope_facts"].update(found.facts)
        out["pages"] += found.pages
        out["mail"] += found.mail
        out["missed"].update(found.missed)
        out["gone"].update(found.gone)
        out["options"] += found.options
        out["health"].append(dataclasses.asdict(found.health))
    for key, n in gone.left(held or [], out, cfg).items():
        out["missed"][key], out["gone"][key] = n, gone.OTHERS
    return out


def _read(name: str, found: _Found, cfg: Search, transport, known: dict[str, str], sources: dict,
          mail_dir: Path | None, raw_dir: Path | None, max_details: int | None, sleep, clock, held: list,
          skipped: dict) -> None:
    health = found.health
    module = sources.get(name)
    if hasattr(module, "from_mail_dir"):
        filled = {name: 0 for name in FILL_FIELDS if name != "floor"}      # no mail names one
        for listing in module.from_mail_dir(mail_dir, health, found.mail):
            found.seen.append(listing.key)
            _count(filled, listing)
            if cfg.wants(listing.to_dict()):
                found.listings.append(listing.to_dict())
        health.seen = health.read = len(found.seen)
        health.fill = _shares(filled, health.read)
        return
    if module is None:
        health.outcome, health.detail = fetch.NOT_CONFIGURED, "no such source"
        return
    get, began = Getter(transport, health, raw_dir / name if raw_dir else None, sleep), clock()
    health.cells, health.covered, health.missed, health.checked, health.gone = len(gone.cells(cfg)), 0, 0, 0, 0
    try:
        stubs = module.search(cfg, get)
    except SourceError as e:
        health.outcome, health.detail = e.outcome, e.detail
        _keep_page(found, get, e.outcome, e.detail)
        return
    except Exception as e:  # a parser met a page shape it does not know: this source only
        health.outcome, health.detail = fetch.PARSE_ERROR, _crash(e)
        _keep_page(found, get, fetch.PARSE_ERROR, health.detail)
        return

    until = max(began + READ_FOR, clock() + READ_LEAST)
    found.seen.extend(stub.key for stub in stubs)
    health.seen = len(stubs)
    in_scope = [stub for stub in stubs if cfg.wants(stub.row)]
    health.results = len(in_scope)
    odd = _misread(stubs, cfg, getattr(module, "COUNTS", False))
    if odd:     # what it can still read is read and kept; the source ends in trouble, and nothing is counted missed or gone
        health.outcome = fetch.PARSE_ERROR
        _note(health, odd)
        _keep_page(found, get, fetch.PARSE_ERROR, odd)
    said = health.detail   # of its searches: what a listing page says is added to it, never put in its place
    free = getattr(module, "FREE_DETAIL", False)  # its detail() makes no request
    filled = dict.fromkeys(FILL_FIELDS, 0)
    tried = deferred = fails_in_a_row = no_more = differ = fresh = down = first = 0
    todo = []
    under = {r["key"] for r in held if r.get("status") == gone.UNDER_OPTION and not r.get("gone")}
    when = {r["key"]: r.get("last_seen") for r in held}
    there = {r["key"]: r.get("status") for r in held if not r.get("gone")}
    back = []
    for stub in in_scope:
        row_hash = stub.row_hash()
        had = known.get(stub.key)
        now = stub.row.get("status")
        if now == gone.SOLD and stub.key not in there:
            continue        # a home already sold when its ad is first seen is no new home
        if had != row_hash and gone.SOLD in (now, there.get(stub.key)):     # sold, or its sale fell through
            back.append((stub, row_hash))
        elif had is None:
            todo.append((0, stub, row_hash))
        elif stub.key in under and now not in (gone.UNDER_OPTION, gone.SOLD):     # changed or not: the site took the mark from a row whose page it never read
            back.append((stub, row_hash))
        elif had != row_hash:
            todo.append((1, stub, row_hash))
        elif stub.key in skipped and (skipped[stub.key] is None or cfg.wants(skipped[stub.key])):
            todo.append((2, stub, row_hash))   # skipped before, and the searches now want it: or its facts were never kept
        else:
            found.row_hashes[stub.key] = row_hash
    back.sort(key=lambda b: when.get(b[0].key) or 0)      # the longest unread first, so that each run reads others
    todo += [(-1 if n < BACK_FIRST else 3, *b) for n, b in enumerate(back)]
    todo.sort(key=lambda t: t[0])   # sold or for sale again, new, changed, read again; each in the search's order
    for turn, stub, row_hash in todo:
        had = known.get(stub.key)
        if not free and ((max_details is not None and tried >= max_details) or clock() > until):
            deferred += 1
            continue
        if turn < 0 and down >= MAX_FAILS_IN_A_ROW:     # the portal, or these few: the new ads say which
            deferred += 1
            continue
        tried += 1
        first += turn < 0
        asked = health.requests
        try:
            listing = filled_in(module.detail(stub, get))
        except Exception as e:
            reason = e.detail if isinstance(e, SourceError) else _crash(e)
            outcome = e.outcome if isinstance(e, SourceError) else fetch.PARSE_ERROR
            status = getattr(e, "status", None)
            broken = status is not None and status >= 500
            if outcome in STOPS or status == 429 or (broken and turn >= 0):      # first in every run, one broken page would end the source each time
                health.outcome, health.detail = outcome, _joined(said, reason)
                break
            down = down + 1 if broken else 0
            if outcome == fetch.GONE or status in (404, 410):   # its page says it is not there any more:
                fails_in_a_row = 0                                # the search has not caught up, the source is fine
                no_more += turn >= 0
                if stub.row.get("status") == gone.SOLD:
                    found.off.append(stub.key)
                continue
            if free or health.requests > asked:  # the page this listing was read from, not an earlier one
                _keep_page(found, get, outcome, reason)
            health.parse_failures += 1
            health.detail = _joined(said, reason)
            fails_in_a_row += turn >= 0       # the same three would come first and stop the source in every run
            if fails_in_a_row >= MAX_FAILS_IN_A_ROW:
                health.outcome = outcome
                health.detail = _joined(said, f"{MAX_FAILS_IN_A_ROW} listing pages in a row failed: {reason}")
                break
            continue
        fails_in_a_row = down = 0
        health.read += 1
        _count(filled, listing)
        found.row_hashes[stub.key] = row_hash
        read = listing.to_dict()
        if cfg.wants(read):
            found.listings.append(read)
        else:
            found.out_of_scope[stub.key] = row_hash
            found.facts[stub.key] = {k: read.get(k) for k in FACTS}
            differ += had is None and _differs(stub.row, read, cfg)   # an ad the site holds may rise above the price, and comes back each run
        fresh += had is None
    filled[AS_LISTED] = health.read - differ     # the site pools it over runs: a small source brings too few in one
    health.fill = _shares(filled, health.read)
    # An ad or two are taken off, or change, between the search and its page. Most of them never do: then it is the page,
    # or our reading of it, that changed, and every new home is passed over with nothing said.
    opened = tried - first       # without those opened first: sold by their own rows, many of them may well be off
    enough = opened >= ENOUGH_ADS and no_more >= MOST * opened
    outside = fresh >= ENOUGH_ADS and differ >= MOST * fresh
    shown = [stub for stub in in_scope if stub.key in found.row_hashes] if not health.read else []   # known ads, unchanged
    offline = False
    if no_more and shown and health.outcome == fetch.OK:
        offline = _known_pages(module, get, shown) == fetch.GONE
        shown = []      # check once a run
    lost = ALL_GONE if offline else f"{no_more} of the {opened} ads it opened are gone by their own pages, though its searches had just returned them" if enough \
        else f"{differ} of the {fresh} new ads it read are outside the search by their own pages, though their rows were inside it" if outside \
        else None
    if lost and health.outcome == fetch.OK:
        health.outcome = fetch.PARSE_ERROR
        _note(health, lost)
        _keep_page(found, get, fetch.PARSE_ERROR, lost)
    if outside:     # not remembered as outside: a row that does not change is never read again, mended reader or not
        for key in found.out_of_scope:
            found.facts.pop(key, None)
        found.out_of_scope.clear()
    if deferred:
        _note(health, f"{deferred} deferred")
    if not odd:
        found.options = gone.options(held, in_scope, {l["key"] for l in found.listings}, known)
    _absent(found, module, cfg, get, held, free, shown, lambda: clock() > began + CHECKED_BY)


def _absent(found: _Found, module, cfg: Search, get: Getter, held: list, free: bool, shown: list, late) -> None:
    """The gone rule for one source (house/gone.py): count each ad it holds that its search should
    have returned this run and did not, and read the page of each, the longest absent first, until
    it is `late`. A page that says the ad is not there, or that it is sold, makes it gone, and one that
    says under option makes it under option, and gone at the third run (`gone.after`); a page that still
    shows it is read as any listing, which sets its count back to 0; a page that cannot say is read again
    next run. Too many not there at once wait (`gone.sudden`). A refusal while reading pages stops the
    source, and then this run counts only what it saw and what the pages before that said. A source whose detail() reads no page is never
    asked. In a run that read no ad, the first page that says an ad is gone is believed only once an
    ad it knows and the search still shows (`shown`) reads as one that is there. Otherwise a
    fault affecting every detail page could take live homes off the lists.

    An ad stored without the postcode its own link has (a page that hid the address) is counted by the link's, and its page is read again, after those the count
    reached and within their cap, until a read stores it with that postcode: a page that still
    shows it is read as any listing, and one that does not is left to the count, as the site takes
    no gone sooner."""
    health = found.health
    mine = gone.cells(cfg)
    covered = get.covered & mine
    health.covered = len(covered)
    if getattr(module, "COUNTS", False) and mine and not covered and health.outcome == fetch.OK:
        # If every search falls short of its own count, a page change may have cut off the results.
        health.outcome = fetch.PARSE_ERROR
        _note(health, f"none of its {len(mine)} searches was read to the end by the portal's own count")
    elif getattr(module, "COUNTS", False) and covered and covered != mine:
        # By name: the same town unread run after run is one it cannot read, and the site says so (site/worker/faults.ts).
        short = [part.replace(":", " ") for part in sorted(mine - covered)]
        _note(health, "not read to the end: " + ", ".join(short[:PARTS_NAMED])
              + (f" and {len(short) - PARTS_NAMED} more" if len(short) > PARTS_NAMED else ""))
    seen = set(found.seen)
    lost = _lost_postcodes(module, held)
    held = [{**r, "postcode": lost[r["key"]]} if r["key"] in lost else r for r in held]
    counts = gone.counted(held, seen, covered, health.outcome == fetch.OK, cfg)
    if health.outcome == fetch.OK:      # sold by its search's row, and its page is off: gone, though its search still shows it
        for key in found.off:
            counts[key], found.gone[key] = gone.GONE_AFTER, gone.MISSING
    rows = {r["key"]: r for r in held}
    due = [] if free else gone.due(counts)
    read_now = {l["key"] for l in found.listings}
    asking = not free and health.outcome == fetch.OK      # a source that refused a page this run is asked for no more
    again = [k for k in sorted(lost) if k not in read_now and k not in due][:max(0, gone.MAX_CHECKS - len(due))] if asking else []
    checked = off = errors = 0      # pages read of absent ads, those that say the ad is not there, sold or under option, and failures in a row
    for key in due + again:
        if late():
            break
        is_due = key in due
        checked += is_due
        # No search row here, and a reader may take the type from one: the one the site holds stands in
        stub = Stub(health.source, key.split(":", 1)[1], rows[key]["url"], {"type": rows[key].get("type")})
        try:
            listing = filled_in(module.detail(stub, get))
        except Exception as e:
            outcome = e.outcome if isinstance(e, SourceError) else fetch.PARSE_ERROR
            status = getattr(e, "status", None)
            errors = errors + 1 if status is not None and status >= 500 else 0      # one page that always fails is that page's
            if outcome == fetch.GONE or status in (404, 410):
                if shown:
                    check = _known_pages(module, get, shown)
                    if check == fetch.GONE:
                        health.outcome = fetch.PARSE_ERROR
                        _note(health, ALL_GONE)
                        _keep_page(found, get, fetch.PARSE_ERROR, ALL_GONE)
                        break
                    if check is None:
                        found.gone.clear()   # even the pages of ads marked sold may all look gone
                        break
                shown = []
                if is_due:
                    found.gone[key] = gone.MISSING
                    off += 1
            elif outcome in STOPS or status == 429 or errors >= MAX_FAILS_IN_A_ROW:
                health.outcome = outcome
                _note(health, e.detail if isinstance(e, SourceError) else _crash(e))
                break
            continue
        shown, errors = [], 0
        off += is_due and listing.status in (gone.SOLD, gone.UNDER_OPTION)
        if is_due and listing.status in (gone.SOLD, gone.UNDER_OPTION) and counts[key] >= gone.after(listing.status):
            found.gone[key] = listing.status
        elif is_due and listing.status == gone.UNDER_OPTION:      # there still, and missed by its search: counted on
            if rows[key].get("status") == "for_sale":
                found.options.append(key)
        else:
            found.listings.append(listing.to_dict())
            counts.pop(key, None)
    if health.outcome != fetch.OK:   # refused while reading pages: counted as a source that did not end OK, but for what they said by then
        counts = {**gone.counted(held, seen, covered, False, cfg), **{k: counts[k] for k in found.gone}}
    if wait := gone.sudden(found.gone, counts, held):
        for k in wait:
            del found.gone[k]
        _note(health, f"{len(wait)} ads gone at once: they wait until {gone.SUDDEN_AFTER} runs in a row missed them")
    read = {l["key"] for l in found.listings}
    found.missed = {k: n for k, n in counts.items() if k not in read}
    health.missed = sum(1 for n in found.missed.values() if n > 0)
    health.checked, health.gone = checked, off


MOST_UNDER_OPTION = 0.5     # A redesign can make ordinary ads look sold or under option.


def _misread(stubs: list, cfg: Search, by_postcode: bool) -> str | None:
    """What the rows of a source's searches show of a page that changed though it was read without an error: a fact not one
    of them states, or, of a source searched a postcode and a type at a time (`by_postcode`), rows of none that was asked
    for. A page changes for every row at once; that nothing is stated or nothing fits is never the market. None: nothing."""
    if len(stubs) < ENOUGH_ROWS:
        return None
    rows = [stub.row for stub in stubs]
    for name in ("postcode", "price"):
        states = sum(row.get(name) not in (None, "") for row in rows)
        if not states:
            return f"none of the {len(rows)} rows of its searches states its {name}"
        if by_postcode and name == "price" and states < len(rows) / 2:   # nearly every row states one
            return f"{states} of the {len(rows)} rows of its searches state a price, fewer than half"
    for name, asked in (("postcode", [a.postcode for a in cfg.areas]), ("type", list(cfg.types))) if by_postcode else ():
        stated = [row[name] for row in rows if row.get(name) not in (None, "")]
        if len(stated) >= ENOUGH_ROWS and not any(v in asked for v in stated):
            return f"none of the {len(rows)} rows of its searches has a {name} they asked for"
    marked = sum(row.get("status") in (gone.UNDER_OPTION, gone.SOLD) for row in rows)
    if marked > MOST_UNDER_OPTION * len(rows):      # believed, it would take every home of the source off the lists at once
        return f"{marked} of the {len(rows)} rows of its searches are under option or sold, more than ever are"
    return None


def _known_pages(module, get: Getter, shown: list) -> str | None:
    """OK, GONE, or None when the check failed. A refusal here stops the source just as on any other page. A page that
    fails some other way is that page's, and the next is asked: only when none of them can say has the check failed."""
    failed = None
    for stub in shown[:CONTROLS]:
        try:
            module.detail(stub, get)
        except Exception as e:
            if isinstance(e, SourceError) and (e.outcome == fetch.GONE or e.status in (404, 410)):
                continue
            failed = e
            if isinstance(e, SourceError) and (e.outcome in STOPS or e.status == 429):
                break
            continue
        return fetch.OK
    if failed is not None:
        get.health.outcome = failed.outcome if isinstance(failed, SourceError) else fetch.PARSE_ERROR
        _note(get.health, failed.detail if isinstance(failed, SourceError) else _crash(failed))
        return None
    return fetch.GONE if len(shown) >= CONTROLS else fetch.OK   # one or two may be sold and still be shown


def _differs(row: dict, read: dict, cfg: Search) -> bool:
    """Whether an ad that is outside the search by its page is so by a fact its row stated, and stated as inside it."""
    why = cfg.why_out(read)
    fact = {"area": "postcode", "above": "price", "below": "price"}.get(why[0], why[0]) if why else None
    return fact is not None and row.get(fact) is not None


def _count(filled: dict, listing) -> None:
    """Which facts this ad gives. A "-" is no text. Ground level counts as a floor.
    Only flats need a floor number, so more houses in the results should not lower the share."""
    gives = {"description": len(listing.description or "") >= A_TEXT, "floor": listing.floor is not None or listing.type == "house"}
    for name in filled:
        if gives.get(name, getattr(listing, name)) not in (None, "", [], 0):   # no bedroom, no price: how a page writes what it does not say
            filled[name] += 1


def _shares(filled: dict, read: int) -> dict:
    return {name: round(n / read, 2) for name, n in filled.items()} if read else {}


def _joined(*said: str) -> str:
    return "; ".join(x for x in said if x)


def _note(health: Health, said: str) -> None:
    """One more thing a source's health says, after what it says already."""
    health.detail = _joined(health.detail, said)


def _lost_postcodes(module, held: list) -> dict[str, str]:
    """Key -> the postcode in its own link, for each ad held without one and not gone, of a source
    whose links carry it (``link_postcode``)."""
    link = getattr(module, "link_postcode", None)
    if link is None:
        return {}
    found = {r["key"]: link(r.get("url")) for r in held if not r.get("postcode") and not r.get("gone")}
    return {k: pc for k, pc in found.items() if pc}


def _keep_page(found: _Found, get: Getter, outcome: str, detail: str) -> None:
    """Keep the page a parser could not read: the first of a source in a run, for whoever fixes
    the parser. A refusal or a dead connection is not a page."""
    if outcome != fetch.PARSE_ERROR or found.pages or get.last is None:
        return
    url, body = get.last
    packed = base64.b64encode(gzip.compress(body.encode("utf-8"))).decode("ascii")
    found.pages.append({"source": found.health.source, "url": url, "outcome": outcome, "detail": detail, "body": packed})


class _Status:
    """The status file: which sources are still being read. Written whole each time, so a
    reader never sees half of it."""

    def __init__(self, path: Path | None, started: str, names):
        self.path, self.lock = path, threading.Lock()
        self.state = {"started": started, "finished": None, "sources": {name: {"state": "running"} for name in names}}
        self._write()

    def done(self, name: str, health: Health) -> None:
        with self.lock:
            self.state["sources"][name] = {"state": "done", "outcome": health.outcome, "read": health.read}
            self._write()

    def finish(self, finished: str) -> None:
        with self.lock:
            self.state["finished"] = finished
            self._write()

    def _write(self) -> None:
        if self.path is None:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        draft = self.path.with_name(self.path.name + ".tmp")
        draft.write_text(json.dumps(self.state, indent=2) + "\n")
        draft.replace(self.path)


def _crash(e: Exception) -> str:
    return f"{type(e).__name__}: {e}"[:300]


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
