"""Three questions about ads that you have yourself: what a home costs with what has to be bought along with it, which ads are of one home, and
what counts where they contradict each other.

    from house.ads import cost, same_home, settled

    cost(342000, words)         # .fixed_total: None for a price range. .to_pay keeps the first amount. .extras lists the purchases
    found = same_home(ads)      # found.homes: the ads of each home. found.joined: why. found.open: the pairs that a person has to look at
    settled(ads_of_one_home)    # .facts: what counts. .because: a sentence for each thing that was set aside

For the last two an ad is a dict. It needs an `id` of its own and the `site` it is on; whatever else you know goes in under these names, and what you do not
know you leave out:

    where    postcode, street, number, box, lat, lon
    what     type ("house" or "apartment"), price, living_m2, bedrooms, build_year, condition, garage_box, parking_indoor, parking_outdoor
    energy   epc_label, epc_kwh (kWh/m² a year), epc_ref (the number of the certificate)
    the ad   description (its words), photos (their prints, by house/photos.py `photo_print`), gone (True once it is off its site)

The rules are the program's own: house/price.py, house/identity.py and house/settle.py. Nothing is asked of anybody, and nothing is stored."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass
from typing import Iterable, Iterator, Mapping

from house import identity, parking, settle
from house import price as prices

NAMED = {"place": "parking", "store": "storage", "furniture": "furniture"}


@dataclass(frozen=True)
class Extra:
    """Something that an ad sells beside the home, at a price of its own."""
    what: str                   # "parking", "storage" (a cellar or a store room) or "furniture"
    price: int
    must: bool | None           # True: whoever buys the home has to buy it. False: only who wants it. None: the words do not say


@dataclass(frozen=True)
class Cost:
    to_pay: int                 # the asking price, and what has to be bought along with the home
    extras: list[Extra]
    variable: bool = False      # variable prices, conflicting amounts or incomplete input

    @property
    def fixed_total(self) -> int | None:
        """None for a variable price or an extra with unclear terms. Unrecognised purchases still need checking."""
        return None if self.variable or any(e.must is None for e in self.extras) else self.to_pay


@dataclass(frozen=True)
class Pair:
    """Two ads, by their ids, and the rule that joined them or left them open."""
    a: str
    b: str
    why: str


@dataclass(frozen=True)
class Homes:
    homes: list[list[str]]      # the ids of each home's ads, in the order they came
    joined: list[Pair]          # an ad, the one it was joined to, and the rule that says so
    open: list[Pair]            # what the rules cannot settle, for a person. The two stay apart: a wrong join hides a home, a missed one shows it twice


@dataclass(frozen=True)
class Settled:
    facts: dict                 # what counts. Where nothing settles a fact, what each site says of it
    because: list[str]          # what was set aside, and why
    alone: int | None           # the price of the home alone. `facts["price"]` has what must be bought with it too


NUMBER = re.compile(r"(?<![\d.,])(\d{1,3}(?:[.,'’ \u00a0\u202f]\d{3})+|\d+(?:[.,]\d+)?)(\s?k\b)?(?!\s?(?:m²|m2|sqm|kwh|km)\b)", re.I)
MONEY = r"\s*(?:€|euros?\b|eur\b)"
# What stands before an amount that isn't the only one, and what stands after it: "from €19,000", "€19,000–€25,000", "€19,000+", "€19,000 or more".
BEGIN = r"from|starting(?: at| from)?|(?:offers |bids )?(?:over|above|in excess of)|at least|minimum|min\.?|vanaf|v\.a\.|minstens|minimaal|ten minste|à partir de|dès|au moins|ab\b|mindestens"
MORE = r"\+(?!\s*(?:€|eur)?\s*\d)|(?:or|of|ou)\s+(?:more|meer|plus)\b|and up\b|en hoger\b|et plus\b"
BEGINS, AND_UP = re.compile(rf"(?:\b(?:{BEGIN})|[≥>])\s*(?:of|van|de)?\s*(?:€|euros?|eur)?\s*$", re.I), re.compile(rf"(?:{MONEY})?\s*(?:{MORE})", re.I)
SPAN = re.compile(rf"(?:\d\s?k?\s*(?:€|euros?|eur)?\s*[-–—]|\b(?:{BEGIN}|between|tussen|entre)|[≥>~±])\s*(?:of|van|de)?\s*(?:€|euros?|eur)?\s*$", re.I)
ON = re.compile(rf"(?:{MONEY})?\s*(?:[-–—]{MONEY}?\s*(?:\d{{1,3}}(?:[.,'’ \u00a0\u202f]\d{{3}}|\s?k\b)|\d{{4,}})|{MORE})", re.I)          # and not "€350,000 - 2 bedrooms"


def _amounts(words: str) -> Iterator[tuple[int, re.Match[str]]]:
    """What is written like an amount of money: with a euro sign, with its thousands parted, in thousands ("25k"), or in five figures."""
    for m in NUMBER.finditer(words):
        if len(m[1]) > 48:  # no listing price has that many digits
            continue
        whole = re.fullmatch(r"\d+(?:[.,]\d{1,2})?", m[1])
        n = round(float(m[1].replace(",", ".")) * (1000 if m[2] else 1)) if whole else int(re.sub(r"\D", "", m[1]))
        if m[2] or not whole or n >= 10_000 or n >= 1_000 and (re.search(MONEY + r"\s*$", words[:m.start()], re.I) or re.match(MONEY, words[m.end():], re.I)):
            yield n, m


def _from(price: int, words: str) -> bool:
    """Whether the words say that the price is only where it begins."""
    return any(n == price and (BEGINS.search(words[:m.start()]) or AND_UP.match(words[m.end():])) for n, m in _amounts(words))


def _one_price(price: int, extras: list[Extra], words: str) -> bool:
    """Whether the words give one price for each thing that has to be bought. "€19,000–€25,000", "from €19,000" and two prices for one thing are more than one."""
    must = [e for e in extras if e.must]
    known, sentences = {price, price + sum(e.price for e in must), *(e.price for e in extras)}, re.split(r"(?i:(?<=[.!?])(?<!min\.)(?<!v\.a\.)\s+)|\n", words)
    for s in sentences:
        its = list(_amounts(s))
        if any(n == e.price for n, _ in its for e in must) and any(n not in known or SPAN.search(s[:m.start()]) or ON.match(s[m.end():]) for n, m in its):
            return False
    return all({x.price for s in sentences for x in _extras(price, s) if x.must and x.what == e.what} <= {e.price} for e in must)


def _extras(price: int, words: str) -> list[Extra]:
    _, sold = prices.read_ad("ad", words, price)
    return [Extra(NAMED[t["what"]], t["price"], t["must"]) for t in prices.together([(price, sold)], price)]


def cost(price: int, words: str) -> Cost:
    """What a home costs at this asking price, by the words of its ad. What they say is in the price already is not counted again
    (house/price.py)."""
    words = words or ""
    truncated = len(words) > parking.WHOLE
    words = words[:parking.WHOLE]
    extras = _extras(price, words)
    variable = truncated or _from(price, words) or (any(e.must for e in extras) and not _one_price(price, extras, words))
    return Cost(price + sum(extra.price for extra in extras if extra.must), extras, variable)


def same_home(ads: Iterable[Mapping], decided: Mapping[tuple[str, str], str] | None = None) -> Homes:
    """Which of these ads are of one home. `decided`: what a person said of a pair, "same" or "different", which stands over every rule."""
    ads = _named(ads)
    codes = _codes(ads)
    rows = {ad["id"]: {**ad, "postcode": codes.get(ad.get("postcode"))} for ad in ads}
    keys = {i: identity.address_key(r["postcode"], *identity.address_parts(r.get("street"), r.get("number"), r.get("box"))) for i, r in rows.items()}
    shared = identity.shared_certificates((r.get("epc_ref"), keys[i]) for i, r in rows.items())
    new = {i: identity.newly_built(r.get("build_year"), r.get("condition")) for i, r in rows.items()}
    projects = identity.new_buildings((keys[i], new[i]) for i in rows)             # one ad of a building says it is new, and the next does not
    homes = [identity.Home.of(r, certificates=[r.get("epc_ref")], kwh=[r.get("epc_kwh")], shared=shared, portals=[] if r.get("gone") else [r["site"]],
                              new_build=new[i] or bool(keys[i]) and tuple(keys[i].split("|")[1:3]) in projects,
                              photos=[[int(p, 16) for p in r.get("photos") or ()]]) for i, r in rows.items()]
    made = identity.plan(homes, {}, {i: n for n, i in enumerate(rows)}, decided)
    into = {m.source: m.into for m in made.merges}
    groups: dict[str, list[str]] = {}
    for i in rows:
        groups.setdefault(into.get(i, i), []).append(i)
    return Homes(list(groups.values()), [Pair(m.source, m.into, "you said so" if m.rule == identity.HE_SAID else m.rule) for m in made.merges], [Pair(c.a, c.b, c.reason) for c in made.candidates])


def settled(ads: Iterable[Mapping], scale: Mapping[str, float | None] | None = None) -> Settled:
    """What counts of the ads of one home, and why. `scale`: your country's energy labels, best first, each with the highest use it stands for
    and the last with None: {"A": 100, "B": 200, "C": None}. With it a label and a use that do not go together are told apart."""
    bands = list((scale or {}).items())
    said = settle.settle({}, [{"source": ad["site"], "key": ad["id"], "gone": bool(ad.get("gone")), "data": ad} for ad in _named(ads)],
                         ("", tuple(bands[:-1]), bands[-1][0]) if bands else None)
    return Settled(said["facts"], said["settled"], said["alone"])


def _named(ads: Iterable[Mapping]) -> list[Mapping]:
    ads = list(ads)
    if any(not ad.get(name) for ad in ads for name in ("id", "site")):
        raise ValueError("every ad needs an `id` and a `site`")
    if len({ad["id"] for ad in ads}) < len(ads):
        raise ValueError("two ads have the same `id`")
    return ads


def _codes(ads: list[Mapping]) -> dict:
    """Each postcode as the rules know one, by its four digits. One of another form gets four digits that no other has: all that counts is whether two are the same.
    So do 1012 AB and 1012 CD, where both are there. One alone is the same as 1012. B-2800 is 2800, but where L-2800 is there too they are three."""
    found = {p: re.fullmatch(r"(?:([A-Z]{1,2})-(?=\d))?(.*)", str(p).strip().upper(), re.S) for p in dict.fromkeys(ad.get("postcode") for ad in ads) if p}
    of = {p: (m[1] or "", re.sub(r"[^0-9A-Z]", "", m[2])) for p, m in found.items()}
    lands = Counter(code for land, code in set(of.values()) if land)
    plain = {p: f"{land}-{code}" if land and lands[code] > 1 else code for p, (land, code) in of.items()}
    letters = Counter(c[:4] for c in set(plain.values()) if re.fullmatch(r"\d{4}[A-Z]{2}", c))
    known = {c: c[:4] for c in plain.values() if re.fullmatch(r"\d{4}([A-Z]{2})?", c) and (len(c) == 4 or letters[c[:4]] == 1)}         # 2800, and 1012 AB
    free = (n for n in map("{:04d}".format, range(10_000)) if n not in known.values())
    for c in plain.values():
        if c not in known:
            known[c] = next(free)
    return {p: known[c] for p, c in plain.items()}
