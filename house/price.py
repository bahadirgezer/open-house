"""Read separately priced purchases and flag those included in the asking price.
The site adds the garage. The judge counts compulsory purchases only.
"""

from __future__ import annotations

import functools
import re
import sys

from house import parking
from house.parking import must

READING = 2  # Setup refreshes older readings of parking and prices.
WHAT = ("place", "store", "furniture", "other")
ELSE_PRICE = (1_000, 40_000)        # what a cellar or the furniture costs


@functools.lru_cache(maxsize=256)
def log_once(line: str) -> None:
    """One line even when several readers encounter the same ad."""
    print(" ".join(line.splitlines())[:300], file=sys.stderr)


def read_ad(key: str, text: str | None, box: int | None) -> tuple[dict | None, list[dict]]:
    """Read parking and extra purchases together. A failed pattern leaves this ad its price box."""
    try:
        text = parking.euros(text)
        return parking.said(text, box), on_top(text, box)
    except Exception as e:
        log_once(f"{key}: cannot read parking and prices ({type(e).__name__}: {e})")
        return None, []


def _first(things: list[dict]) -> dict:
    """Prefer compulsory purchases, then the better kind of parking, then the lower price."""
    kinds = lambda t: parking.KINDS.index(t["kind"]) if t["kind"] in parking.KINDS else 0
    one = min(things, key=lambda t: (t["must"] is not True, kinds(t), t["price"]))
    kind = min((t for t in things if t["price"] == one["price"]), key=kinds)["kind"]  # A second ad may specify the kind.
    says = {t["must"] for t in things}
    return {**one, "kind": kind, "must": True if one["must"] else False if False in says else None}


def on_top(text: str | None, box: int | None = None) -> list[dict]:
    """Read separately priced purchases. Mark amounts already included in the box as held."""
    text = (text or "")[:parking.WHOLE]
    its, place = parking.mentions(text), parking.said(text)
    _, about = parking._its_place(its)
    owed = [m for m in its if m["price"] and must(m["words"])]
    sold = [m for m in about if m["price"]] if place and place["how"] == "extra" else []
    places = [{"what": "place", "kind": m["kind"], "price": m["price"], "must": must(m["words"])} for m in (*owed, *(m for m in sold if m not in owed))]
    out = []
    if places:
        one = _first(places)
        # Combine the terms and kind from descriptions of the same space.
        if one["must"] is not True and any(must(m["words"]) for m in about if not m["none"]):
            one["must"] = True
        if place and place["kind"] == "closed" and one["kind"] == "unsaid" and place["how"] == "extra":
            one["kind"] = "closed"
        out.append(one)
    elif worth := next((m for m in its if m["worth"] and (parking.held(text, box, m["worth"]) or parking.for_the_home(m["words"], box))), None):
        out.append({"what": "place", "kind": worth["kind"], "price": worth["worth"], "must": None})
    for s in parking.sentences(text):
        if must(s) is not True:
            continue
        for what, n, value in parking.offers(s):
            if value and not parking.owed(s):
                continue                                    # "sold with the furniture (worth €9,000)": it comes with the home
            if what in ("store", "furniture") and ELSE_PRICE[0] <= n <= ELSE_PRICE[1] and not any(t["what"] == what for t in out):
                out.append({"what": what, "kind": None, "price": n, "must": True})
    within = parking.within(text, box)
    return sorted(({**t, "held": True} if t["price"] in within or parking.held(text, box, t["price"]) else t for t in out), key=lambda t: WHAT.index(t["what"]))


TYPED = 0.8                         # a box under this share of another ad's may be a slip of the keyboard: two ads of one home differ by far less
_PARTS = str.maketrans("", "", ".,'’ \u00a0\u202f")          # what may part the thousands of an amount


def names(text: str | None, amount: int) -> bool:
    """Whether a text gives an amount, however its thousands are parted, and not as a part of another: 31,200 does not stand in 312,000 (site/worker/joins.ts NAMED says the same in
    SQL)."""
    return bool(re.search(rf"(?<!\d){int(amount)}(?!\d)", (text or "").translate(_PARTS), re.A))


def slips(ads: list[tuple[int, str | None]]) -> set[int]:
    """Of the price boxes of one home's ads, each with its text, those to take for a typing error: more than a fifth under another ad's, whose amount a text names, while no text
    names this one."""
    boxes = {box for box, _ in ads}
    said = {box for box in boxes if any(names(text, box) for _, text in ads)}
    return {box for box in boxes - said if any(box < TYPED * other for other in said)}


def together(ads: list[tuple[int | None, list[dict]]], alone: int | None = None) -> list[dict]:
    """Count each purchase once, on top of the home's own price (`alone`, else the lowest box), unless the box of that price includes it."""
    alone, out = alone or min((box for box, _ in ads if box), default=None), []
    for what in WHAT:
        its = [(box, t) for box, things in ads for t in things if t["what"] == what]
        if its and not any(t.get("held") and box and box <= alone for box, t in its):
            one = _first([t for _, t in its])
            out.append({k: one[k] for k in ("what", "kind", "price", "must")})
    return out


def counts(thing: dict) -> bool:
    """Include optional parking unless the ad places it outdoors."""
    return thing["must"] is True or thing["what"] == "place" and thing["kind"] != "open"
