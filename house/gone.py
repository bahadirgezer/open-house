"""When an ad is gone: absent from its source's results, and its own
page says so, in the same run. The one place a run counts it.

Read the page as soon as the search misses an ad. The page can confirm a removal
right away, and waiting would leave dead ads on the site.

A run says nothing about an ad it could not have seen. A miss counts only when the ad's source
ended OK and its search read the ad's part of the search, its postcode and its type, to the end by
the portal's own count of its results (`Getter.covered`). A search stopped at its page cap, a
source refused or not understood, an ad whose own facts put it outside the search or that names no
postcode, not even in its link (house/collect.py): each leaves the count where it was. A search
that returned the ad sets it back to 0, whether or not its page was read this run (MAX_DETAILS).
The count lives on the site (`listings.missed_runs`) and the run sends it as a number, never as a
step, so a batch sent twice lands where it landed the first time.

Some sources no run can count (`UNCOUNTED`): the ads of one come by mail, and the search of another
leaves out ads that are still for sale. By itself an ad of theirs would keep its home for good. It goes
with the home's other ads (`left`).
"""

from __future__ import annotations

import json
from pathlib import Path

from house.sources import UNCOUNTED

RULE = json.loads((Path(__file__).resolve().parent.parent / "schema" / "gone-rule.json").read_text(encoding="utf-8"))
GONE_AFTER: int = RULE["after"]
OPTION_GONE_AFTER: int = RULE["after_option"]
SUDDEN, SUDDEN_SHARE, SUDDEN_AFTER = 40, 0.05, 3     # more ads of a source than this, and than this share of them, not there at once: they wait for this run
BECAUSE: tuple[str, ...] = tuple(RULE["because"])
MISSING, SOLD, UNDER_OPTION, OTHERS = BECAUSE
MAX_CHECKS = 300   # listing pages a source reads in a run to see whether an ad is gone, while there is time (collect.CHECKED_BY); the rest
                   # wait their turn so a backlog after a pause cannot hold up the run


def cell(postcode: str, kind: str) -> str:
    """One part of the search, a postcode and a type, as a source says it read it to the end."""
    return f"{postcode}:{kind}"


def cells(cfg, postcodes=None) -> set[str]:
    """The parts of the search, or those of the postcodes given."""
    codes = [a.postcode for a in cfg.areas] if postcodes is None else postcodes
    return {cell(pc, kind) for pc in codes for kind in cfg.types}


def expected(row: dict, cfg, covered: set[str]) -> bool:
    """Whether this run's search of its source should have returned the ad: its facts as the site
    holds them are in the search, and every part of the search it may be in was read to the end."""
    postcode = row.get("postcode")
    if not postcode or not cfg.wants(row):
        return False
    kinds = [row["type"]] if row.get("type") else list(cfg.types)
    return all(cell(postcode, kind) in covered for kind in kinds)


def counted(held: list[dict], seen: set[str], covered: set[str], ok: bool, cfg) -> dict[str, int]:
    """Listing key -> its missed runs after this run, for each ad of one source whose count moves:
    0 when its search returned it, one more when its search should have and did not. `held` is
    what the site holds of that source, `seen` every row its searches returned, `ok` whether it
    ended OK. An ad already gone is left alone: it is read in full if a search returns it again."""
    out: dict[str, int] = {}
    for row in held:
        if row.get("gone"):
            continue
        was = int(row.get("missed_runs") or 0)
        if row["key"] in seen:
            if was:
                out[row["key"]] = 0
        elif ok and expected(row, cfg, covered):
            out[row["key"]] = was + 1
    return out


def due(counts: dict[str, int]) -> list[str]:
    """The ads whose page is read this run: GONE_AFTER missed runs or more, the longest absent
    first, at most MAX_CHECKS."""
    return sorted((k for k, n in counts.items() if n >= GONE_AFTER), key=lambda k: (-counts[k], k))[:MAX_CHECKS]


def after(because: str) -> int:
    """The runs in a row an ad was absent before it is gone for what its page says. One under option is there still, and a
    search is taken as whole at 95 % of its count: missed once, it is under option, and gone at the third."""
    return OPTION_GONE_AFTER if because == UNDER_OPTION else GONE_AFTER


def sudden(said: dict[str, str], counts: dict[str, int], held: list[dict]) -> list[str]:
    """Keep ads missing for fewer than `SUDDEN_AFTER` runs when too many disappear together.
    A temporary fault can affect both the search and the ad pages on the same portal."""
    fresh = [k for k, why in said.items() if why == MISSING and counts[k] < SUDDEN_AFTER]
    return fresh if len(fresh) > max(SUDDEN, SUDDEN_SHARE * sum(not r.get("gone") for r in held)) else []


def options(held: list[dict], stubs: list, read: set[str], known: dict[str, str]) -> list[str]:
    """The ads for sale on the site that their own search row (of `stubs`, those inside the search) now shows under option,
    but for those read in full this run, and those whose page was read with this very row (`known`): that page has spoken.
    The search can show the mark while the ad waits for its turn to be read. Use it straight away.
    A portal may move the mark, so only the ad's own page can put it back up for sale."""
    marked = {stub.key for stub in stubs if stub.row.get("status") == UNDER_OPTION and known.get(stub.key) != stub.row_hash()}
    return [r["key"] for r in held if r["key"] in marked and r["key"] not in read and not r.get("gone") and r.get("status") == "for_sale"]


def left(held: list[dict], out: dict, cfg) -> dict[str, int]:
    """The ads no run can count whose home has no other ad left: key -> the fewest runs any of those
    others was absent, `GONE_AFTER` or more. `held` is every ad the site holds, `out` what this collect
    found. One stays when this run showed it, when its source did not end OK or was not asked where it
    is, and when a mail or a search showed it after the others had gone: that home is for sale again.
    A home known from no other source stays too, as nothing says it went."""
    shown, read = set(out["seen"]), {l["key"] for l in out["listings"]}
    ended = {h["source"] for h in out["health"] if h["outcome"] == "ok"}
    homes: dict[str, list[dict]] = {}
    for row in held:
        if row.get("property_id"):
            homes.setdefault(row["property_id"], []).append(row)
    went: dict[str, int] = {}
    for ads in homes.values():
        others = [r for r in ads if r["source"] not in UNCOUNTED]
        now = [r for r in others if r["key"] in out["gone"]]
        if not others or not all(r["key"] not in read and (r.get("gone") or r in now) for r in others):
            continue
        # When the last of them went, in ms: this run, or as the site stored it. One it says nothing of takes no ad with it.
        last = float("inf") if now else max((r.get("last_seen") or float("-inf") for r in others))
        fewest = min(out["missed"].get(r["key"], r.get("missed_runs") or 0) for r in others)
        went |= {r["key"]: fewest for r in ads if r["source"] in UNCOUNTED and not r.get("gone") and r["source"] in ended
                 and r["key"] not in shown and cfg.wants(r) and (r.get("seen_in_search") or 0) < last}
    return went
