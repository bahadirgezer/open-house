"""What an ad's own words say of a garage, sentence by sentence.

The garage count may be missing or include a garage sold separately. The Garage filter
shows homes that come with a garage, so check the terms of sale in the ad's own words
(site/worker/store.ts).

- "yes": a sentence names a garage, or an indoor parking place, that comes with the home: its
  own, one the price includes, or one the buyer must take at a price of its own ("verplicht").
- "extra": a sentence names one and says it is optional, for sale or rent apart, or gives it a
  price of its own (a garage's, €5,000 to €90,000; a home's own price is above that): the home
  does not come with it. A garage that comes with it wins over that; otherwise "extra" wins over
  a garage named in another sentence, as an ad that sells one apart names it there too.
- "no": a sentence says there is no garage, or that the sale leaves it out.

None when no sentence says either. A parking place not said to be indoor (an "autostaanplaats",
an "emplacement de parking"), a carport or a driveway is no garage: the words do not say.
"""
from __future__ import annotations

import re

# A sentence ends at . ! ? ; or a new line; not at the dot in a price, "€ 35.000".
_SENTENCE = re.compile(r"(?<!\d)[.!?;](?!\d)|\n+")
_GARAGE = re.compile(
    r"garage|parkeerkelder|binnenstaanplaats"
    r"|(ondergrondse|inpandige) (auto)?(staan|parkeer)plaats"
    r"|parking (intérieur|souterrain)|emplacements? de parking intérieurs?"
    r"|(underground|indoor) parking")
_NO = re.compile(
    r"\b(geen|zonder) (eigen )?garage|\b(pas de|sans) garage|\bno garage|\bwithout (a )?garage"
    r"|garage ?: ?(neen|nee|geen|non|no)\b"
    # The sale leaves it out; "geen deel uit van de aankoopprijs" is a price of its own, "extra".
    r"|geen (on)?deel (uit )?van de verkoop\b")
_EXTRA = re.compile(
    r"optione|(?<!sous-)(?<!sous )(?<!under )\boption|(?<!onder )\bopties?\b"
    r"|bij te kopen|aan te kopen|aangekocht|gekocht worden|aankoop van|aankoopbaar|mogelijkheid (tot|om)|is (eveneens |ook )?mogelijk"
    r"|afzonderlijk|apart (te koop|verkrijgbaar)|te koop voor|aangeboden voor|meerprijs|niet inbegrepen|niet in de prijs"
    r"|supplément|d['’]acqu[ée]rir|d['’]acheter|à acqu[ée]rir|non compris|pas compris|en sus"
    r"|for purchase|to purchase|be (purchased|bought)|additional (cost|fee|price|charge|€|\d)|extra cost|not included|separately"
    r"|\bte huur\b|\bhuren\b|\blouer\b|\b(to|for) rent\b"
    r"|\( ?\+|\+ ?€|\+ ?\d|\( ?€")
_MANDATORY = re.compile(r"verplicht|obligatoire|mandator(y|ily)|compulsor(y|ily)|must be purchased|required")
_NOT_MANDATORY = re.compile(
    r"(niet|noch|nog|geen) verplicht|(pas|non) obligatoire|not (mandatory|compulsory|required)|sans obligation|without obligation")
_INCLUDED = re.compile(r"inbegrepen|inclusief|included|compris|inclus")
# A price: "€ 35.000", "35.000 €", "€35,000", "25 000€", "30.000 euro", with or without ",00".
_PRICE = re.compile(r"€ ?(\d{1,3}(?:[., ]\d{3})+|\d{4,6})|(\d{1,3}(?:[., ]\d{3})+|\d{4,6})(?:,\d{2})? ?(?:€|eur\b|euro)")
GARAGE_PRICE = (5_000, 90_000)   # a garage's own price; a home's asking price is above it

# What the sentences that name a garage say, and which of those an ad's words come to.
_FIRST = (("comes", "yes"), ("extra", "extra"), ("no", "no"), ("yes", "yes"))


def _priced(sentence: str) -> bool:
    """A garage's own price in the sentence."""
    for m in _PRICE.finditer(sentence):
        value = int(re.sub(r"[., ]", "", m.group(1) or m.group(2)))
        if GARAGE_PRICE[0] <= value <= GARAGE_PRICE[1]:
            return True
    return False


def _kind(sentence: str) -> str:
    if _NO.search(sentence):
        return "no"
    if _MANDATORY.search(sentence) and not _NOT_MANDATORY.search(sentence):
        return "comes"
    if _EXTRA.search(sentence) or _priced(sentence):
        return "extra"
    return "comes" if _INCLUDED.search(sentence) else "yes"


def said(text: str | None) -> str | None:
    """"yes", "extra", "no" or None: what the words of one ad say of its garage."""
    kinds = {_kind(s) for s in (" ".join(x.split()) for x in _SENTENCE.split((text or "").lower())) if _GARAGE.search(s)}
    return next((answer for kind, answer in _FIRST if kind in kinds), None)
