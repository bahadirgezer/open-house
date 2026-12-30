"""Check VAT against the ad and calculate it as a percentage of the asking price."""

from __future__ import annotations

import re

from house import price, schema

EDITION = 1  # Stored with each answer.
VAT = ("on_top", "in_price", "none", "unsaid")
PARTS = ("whole", "building", "unsaid")
RATES, LOWER = (6, 12, 21), (6, 12)
FULL = 21  # Belgian standard rate when the ad gives none.
OWN, OWN_MOST_M2 = 6, 175  # For a buyer's only home (config/my.toml only_home), up to this living area. The site has the same two: site/worker/lib/vat.ts.
NEAR = 0.01  # Allow for rounding in the land and building prices.
EMPTY = {"rate": None, "lower": None, "part": "unsaid", "land": None, "building": None, "share": None, "total": None}
_EUROS = {"type": ["integer", "null"], "minimum": 1}
SHAPE = {"type": "object", "additionalProperties": False, "required": ["vat", *EMPTY, "quote"], "properties": {
    "vat": {"enum": list(VAT)}, "rate": {"enum": [*RATES, None]}, "lower": {"enum": [*LOWER, None]}, "part": {"enum": list(PARTS)}, "land": _EUROS, "building": _EUROS,
    "share": {"type": ["number", "null"], "minimum": 1, "maximum": 100}, "total": _EUROS, "quote": {"type": "string", "minLength": 1}}}

MEANS = """A new building is sold under VAT: all of its price, or the building alone, with registration duties (registratierechten, verkooprechten, droits d'enregistrement) on the land. A home that was lived in before is sold under registration duties. Its ad may name VAT all the same: that of a fee or of works, or to say that none is due.

"vat"
- "on_top": the ad says that VAT is due on this home. Its sale, its price, its project or its construction falls under VAT, is subject to it or is sold at a rate of it; or the price of a new building is without it (excl. btw, hors TVA, + VAT); or the ad names the full rate beside a lower one ("6% instead of 21%"). So too when it does not say in so many words that the VAT comes on top of the price.
- "in_price": the ad says that the amount in "box" holds the VAT ("VAT included", "btw inbegrepen", "TVAC"). Not when it names a higher amount with VAT.
- "none": the ad says that no VAT is due on this sale ("no VAT", "geen btw", "btw niet van toepassing", "Sale under VAT: no"); or it says of an ordinary home, that was lived in before, that its price is without VAT ("zonder btw", "exclusief btw").
- "unsaid": none of these. The VAT it names is that of something else: a fee of an agency or a service, a surveyor, a deed, a notary, monthly costs, a rent, works, or a garage, a cellar or furniture sold beside the home. Or it is a stock phrase for any home ("registration duties and/or VAT"). Or the ad offers a lower rate to buyers who qualify ("6% VAT possible", "6% btw mogelijk mits voorwaarden", "reduced rate for first-time buyers"), and says nowhere that VAT is due nor what the full rate is.

"rate": 6, 12 or 21, where the ad names it as the rate of this sale for every buyer; null where it names none. Never a rate that only some buyers get or that the ad calls reduced (verlaagd, réduit), and never that of the registration duties, a loan or a yield.

"lower": a lower rate that only some buyers can get: possible, mogelijk, eligible, komt in aanmerking, under conditions, for first-time buyers. A rate that the ad calls reduced is one of these, also where it does not say who gets it. Null where the ad offers none, or says that it can not be had.

"part": what the VAT of this home is on, by the words of the ad
- "whole": the sale, the price, the home or the project, without more. "Sale subject to VAT" is "whole".
- "building": the building or the construction alone, or the ad puts the land apart: under registration duties, or at an amount of its own. Also where it says that the sale falls under registration duties and VAT together.
- "unsaid": the ad does not say, as in a bare "6% btw" or "price excl. VAT"; and where it speaks of no VAT on this home.

"land", "building": the amounts without tax that the ad gives for the land and for the building of this home, in whole euros, the cents left out; null where it gives none. Where an ad sells a plot with a list of formulas, the building is the one that makes the amount in "box" together with the land.
"share": how many per cent of the price the VAT is on, where the ad says so ("on the construction, 80% of the price"); null otherwise.
"total": the amount that the ad gives for this home with the VAT in it, at the full rate, in whole euros, the cents left out; null where it gives none, or only one at a rate that some buyers get.

"quote": the words of the ad that the answer rests on, copied exactly, letter for letter, from one place in the text, at most 200 characters, with its word for VAT among them. Do not translate, shorten with dots or join two places."""

_FOR_JUDGE = """An ad names VAT. The assessor says in `facts.vat` what that ad says of the VAT (btw, TVA) on the sale of this home; a final call only reads it there. The answer is {"ad": its number, "vat": ..., "rate": ..., "lower": ..., "part": ..., "land": ..., "building": ..., "share": ..., "total": ..., "quote": "..."}. Where several ads name VAT, take the one with the lowest `price`, and of the same price the one that says most of it; none that is gone. "box" is that ad's `price`.

""" + MEANS + """

Say nothing that the ad does not say, and work nothing out: our code looks up the quote, the rates and the amounts in that ad, makes the sum and adds it to the price on our page. What does not hold is lost. Nothing was added yet to the price in `home`: where VAT comes on top, judge the home at the price with it."""
_ONLY_HOME = f"""

This buyer owns no other home and will live in this one, so they get the {OWN}% that an ad offers to some buyers, up to {OWN_MOST_M2} m² of living area. Where "lower" is {OWN}, judge the home at the price with {OWN}%. The answer itself says what the ad says, as before."""


def for_judge(only_home: bool) -> str:
    return _FOR_JUDGE + (_ONLY_HOME if only_home else "")


QUOTE = 200
_AMOUNT = re.compile(r"(?<!\d)(\d{1,3}(?:[.,\s'’]\d{3}){1,3}|\d{1,10})(?:[.,]\d{1,2})?(?!\d)")
_NAMES = re.compile(r"\bb\.?\s?t\.?\s?w\b|btw|\bh?\.?t\.?\s?v\.?\s?a\b|\bh?tva\w?\b|\bv\.?\s?a\.?\s?t\b|\bttc\b|omzetbelasting|toegevoegde waarde|valeur ajout|value[ -]added tax|mwst|mehrwertsteuer", re.I)
_PER_CENT = r"\s?(?:%|procent\b|percent\b|per\s?cent\b|pour\s?cents?\b|pct\b)"
_SHARE = re.compile(rf"(?<![\d.,])(\d{{1,3}}(?:[.,]\d{{1,2}})?)(?={_PER_CENT}|\s?(?:/|of|or|ou|en|and|et|-|à|to|tot)\s?\d{{1,3}}(?:[.,]\d{{1,2}})?{_PER_CENT})", re.I)          # "21 or 6%" names both
_AT_THE_WORD = re.compile(r"\b(?:btw|tva|vat)\W{0,4}(6|12|21)\b(?![.,]?\d)|(?<![\d.,])(6|12|21)\W{0,3}(?:btw|tva|vat)\b", re.I)          # "VAT 21"


def names(text: str | None) -> bool:
    return isinstance(text, str) and bool(_NAMES.search(text))


def per_cents(text: str) -> set[float]:
    """Read percentages and rates written as “VAT 21”."""
    return {float(m[1].replace(",", ".")) for m in _SHARE.finditer(text)} | {float(m[1] or m[2]) for m in _AT_THE_WORD.finditer(text)}


def numbers(text: str) -> set[int]:
    """Read whole euros, ignoring cents and thousands separators."""
    return {int(re.sub(r"\D", "", m[1])) for m in _AMOUNT.finditer(text)}


def found(quote: str, text: str) -> str | None:
    """Keep the original spelling and spacing for the site's exact match."""
    words = quote.split()
    if not words or len(quote) > QUOTE:
        return None
    match = re.search(r"\s+".join(map(re.escape, words)), text, re.I)
    return match[0] if match else None


# What a quote says against the answer that rests on it. "€300,000 excl. VAT, €363,000 incl. VAT" names both amounts, and there the VAT does come on top.
_TAX = rf"(?:\d{{1,2}}{_PER_CENT}\s+(?:de\s+)?)?(?:{_NAMES.pattern})\.?"
_IN_IT = re.compile(rf"\btvac\b|\b(?:incl\w*|y compris)\.?\s*{_TAX}|{_TAX}\s+(?:(?:is|est|al|already|déjà|de|van|at|\d{{1,2}}{_PER_CENT})\s+){{0,3}}(?:in de (?:vraag|verkoop)?prijs\s+)?(?:included|inbegrepen|compris\w*|inclus\w*)", re.I)
_NOT_IN_IT = re.compile(rf"\bhtva\b|(?:\+|\b(?:excl\w*|hors|sans|zonder|without)\.?)\s*{_TAX}|{_TAX}\s+(?:(?:is|est)\s+)?(?:not|niet|non|pas|excl)|(?:\b(?:not|niet|non|pas)|n['’]t)\s+(?:incl|compris)\w*\.?\s*{_TAX}", re.I)
_SIX = rf"(?<![\d.,])6{_PER_CENT}(?:\s+(?:{_NAMES.pattern})\.?)?"
_FOR_SOME = re.compile(rf"{_SIX}\s+(?:(?:is|est|also|ook)\s+)?(?:mogelijk|possib|eligib)|{_SIX}\s*[,(:]?\s*(?:mits|only if|(?:onder|under|sous)\s+(?:\w+\s+)?(?:voorwaarde|condition|réserve))"
                       rf"|\b(?:mogelijk|possib|eligib)\w*\s+(?:(?:aan|tot|voor|van|for|at|of|the|de|een|a|à)\s+){{0,2}}{_SIX}", re.I)


def problems(said: dict, text: str, box: int | None) -> list[str]:
    """Give the reader corrections for unsupported claims."""
    out, quote, amounts, shares = [], said["quote"], numbers(text), per_cents(text)
    if found(quote, text) is None:
        out.append(f'the quote "{quote[:120]}" does not stand in the ad: copy its words exactly, from one place')
    elif not names(quote):
        out.append(f'the quote "{quote[:120]}" holds no word for VAT: quote the words that do')
    elif said["vat"] == "on_top" and _IN_IT.search(quote) and not _NOT_IN_IT.search(quote):
        out.append("the quote says that the price holds the VAT")
    if said["rate"] == 6 and (_FOR_SOME.search(quote) or 21 in per_cents(quote)):          # "21%, or 6% for eligible buyers"
        out.append('the quote gives 6% to some buyers only: that is "lower", and "rate" is null where the ad names no other')
    for name in ("rate", "lower", "share"):
        if said[name] is not None and said[name] not in shares and (name, said[name], said["part"]) != ("share", 100, "whole"):          # "on all of the price" gives no number
            out.append(f'the ad names no {said[name]}%: "{name}" is null where the ad gives none')
    for name in ("land", "building", "total") if said["vat"] == "on_top" else ():
        if said[name] is not None and not amounts & {said[name], said[name] - 1}:                  # rounded up from its cents
            out.append(f'the amount {said[name]} of "{name}" does not stand in the ad')
    if said["lower"] is not None and said["rate"] is not None and said["lower"] >= said["rate"]:
        out.append('"lower" is a rate under "rate"')
    if said["vat"] == "on_top" and box and said["total"] is not None and said["total"] <= box:
        out.append(f'"total" is the price with the VAT in it, and {said["total"]} is not above the {box} of the box')
    elif said["vat"] == "on_top" and box and said["total"] is not None and said["lower"] and said["total"] <= box * (1 + said["lower"] / 100) + 1:
        out.append(f'"total" is the one at the full rate, and {said["total"]} is no more than the price at the lower one: null where the ad gives no other')
    return out


def on_box(said: dict, box: int | None, sold: list[dict] | None = None) -> tuple[float, bool] | None:
    """Return the percentage and whether it is an upper bound, or None if VAT cannot be added.

    Use the building price or the advertised total when available. For an unknown
    rate or taxable share, use the standard rate or the whole price."""
    if said["vat"] != "on_top":
        return None
    rate, open_ = said["rate"] or FULL, said["rate"] is None
    land, building, total = said["land"], said["building"], said["total"]
    if box:
        if building is None and land and land < box and said["part"] == "building":
            building = box - land
        if building and building <= box and (not land or abs(land + building - box) <= NEAR * box):
            return 100 * building / box * rate / 100, open_
        if total and box < total <= box * (1 + rate / 100) + 1:
            # A compulsory garage may already be in the total. Count it separately.
            if not any(t.get("what") == "place" and t.get("must") and not t.get("held") for t in sold or [] if isinstance(t, dict)):
                return 100 * (total - box) / box, False
    if said["share"] and said["share"] <= 100:
        return said["share"] * rate / 100, open_
    return float(rate), open_ or said["part"] != "whole"


def euros(per_cent: float, box: int) -> int:
    """Round as in the site’s SQL."""
    return int(box * per_cent / 100 + 0.5)


def row(said: dict, text: str, box: int | None, sold: list[dict] | None = None) -> dict:
    """Store the original quote so the site can check it against later edits."""
    if said["total"] and sold is None:
        sold = price.read_ad("ad", text, box)[1]
    top = on_box(said, box, sold)
    return {"vat": said["vat"], "rate": said["rate"], "lower": said["lower"], "part": said["part"], "per_cent": round(top[0], 6) if top else None, "most": bool(top and top[1]),
            "quote": found(said["quote"], text)[:QUOTE], "chars": len(text), "edition": EDITION, "box": box}


def of_verdict(answer: dict, doc: dict) -> tuple[dict, list[str]]:
    """Drop unsupported VAT without losing the verdict or logging the ad."""
    facts = answer.get("facts")
    if not isinstance(facts, dict) or facts.get("vat") is None:
        return answer, ["facts.vat: an ad names VAT, and nothing is said of it"] if isinstance(facts, dict) and "vat" in doc else []
    said, ads = facts["vat"], doc.get("listings") or []
    n = said.get("ad") if isinstance(said, dict) else None
    ad = ads[n - 1] if type(n) is int and 1 <= n <= len(ads) else None
    said = {k: v for k, v in said.items() if k != "ad"} if isinstance(said, dict) else said
    why = ("there is no such ad" if isinstance(said, dict) and ad is None else "it is not of the shape asked for" if schema.validate(said, SHAPE)
           else "that ad is gone" if ad.get("gone")
           else "it does not hold against the ad" if problems(said, ad.get("description") or "", ad.get("price")) else None)
    kept = None if why else {"listing": ad["key"], **row(said, ad["description"], ad.get("price"))}
    return {**answer, "facts": {**facts, "vat": kept}}, [f"facts.vat: {why}"] if why else []
