"""A home outside Flanders and Brussels, for `house try`: what this program knows of a country, and what is said in place of its Belgian sentences.

The program was made for Flanders and Brussels: its maps, its energy scales and its notes for the judges are of there. The rest works anywhere: reading ads and photos,
judging against somebody's wishes, distances. So a home elsewhere goes the same way, and differs in this file alone:

    COUNTRIES   what a country is called and what its prices are in, for the ones that are here. Any other works too, once ad.toml gives its currency
    SWAPS       the Belgian sentences in the judges' files and what stands there instead. They are swapped in the copy that the judges of this one home are
                given (`put`), never in the files themselves: those are the judges of every home, and a changed comma there is a new judge for them all
    given       a judge's input without the Belgian boxes, with the country and the currency
    bare        an ad's words for the readers of photos, without the address that ad.toml gives and without phone numbers
    metric      a judge's answer for the program's own check of it, which knows areas in m² alone

A home in Flanders or Brussels never comes here (tests/test_elsewhere.py holds that)."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from house import judge
from house.listing import region_of

HERE = ("flanders", "brussels")      # whose maps, energy scales and rules the program has
FT2 = 0.09290304                     # m² in a square foot
FEET = {f"{part}_ft2": f"{part}_m2" for part in ("living", "plot", "terrace", "garden")}      # what an ad outside Belgium may give in square feet
BELGIAN = ("region", "epc_ref", "renovation_obligation", "asbestos_cert", "flood_g", "flood_p", "flood_zone")      # facts of a home that only a Belgian ad has a box for

# By its currency (ISO 4217): each country (ISO 3166) and its name in a sentence.
_TABLE = """
EUR AD Andorra, AT Austria, BE Belgium, BG Bulgaria, CY Cyprus, DE Germany, EE Estonia, ES Spain, FI Finland, FR France, GR Greece, HR Croatia, IE Ireland, IT Italy
EUR LT Lithuania, LU Luxembourg, LV Latvia, MC Monaco, ME Montenegro, MT Malta, NL the Netherlands, PT Portugal, SI Slovenia, SK Slovakia
GBP GB the United Kingdom
USD US the United States
CAD CA Canada
AUD AU Australia
NZD NZ New Zealand
CHF CH Switzerland, LI Liechtenstein
SEK SE Sweden
NOK NO Norway
DKK DK Denmark
ISK IS Iceland
PLN PL Poland
CZK CZ Czechia
HUF HU Hungary
RON RO Romania
TRY TR Turkey
JPY JP Japan
INR IN India
BRL BR Brazil
MXN MX Mexico
ZAR ZA South Africa
"""
COUNTRIES = {c[:2]: (c[3:], line[:3]) for line in _TABLE.strip().splitlines() for c in line[4:].split(", ")}
ALSO = {"UK": "GB"}                  # what people write for the letters of the list
SIGNS = {"EUR": "€", "GBP": "£", "USD": "$"}      # of the others the letters: many countries call their money a dollar or a crown

NO_SUN = "The program has no maps of where this home is, so it counts no hours of sun and tells no room's direction. docs/your-region.md says how a region is added."
NO_PIN = "ad.toml gives no lat and lon, so how far it is from your places is not known."


@dataclass(frozen=True)
class There:
    """Where a home elsewhere is. `notes`: what somebody knows of buying there (my-homes/notes.md), or None."""
    country: str
    name: str
    currency: str
    notes: str | None = None

    @property
    def short(self) -> str:
        """Its country beside a postcode, for a page."""
        return COUNTRIES.get(self.country, (self.country,))[0].removeprefix("the ")

    def money(self, n: int) -> str:
        return f"{SIGNS.get(self.currency, self.currency + ' ')}{n:,}"


def country_of(raw: dict) -> str:
    """The country's two letters as [home] of ad.toml gives them, Belgium where it gives none."""
    said = str(raw.get("country") or "BE").strip().upper()
    return ALSO.get(said, said)


def there(raw: dict, notes: str | None = None) -> tuple[There | None, list[str]]:
    """Where [home] of ad.toml says the home is, None for Flanders and Brussels; and what is wrong with it."""
    code, money = country_of(raw), raw.get("currency")
    name, its = COUNTRIES.get(code, (f"the country with the letters {code} (ISO 3166)", None))
    if not re.fullmatch(r"[A-Z]{2}", code):
        return There(code, name, "", None), ["country is two letters, like \"PT\" for Portugal (ISO 3166)"]
    if money is not None and not (isinstance(money, str) and re.fullmatch(r"[A-Za-z]{3}", money.strip())):
        return There(code, name, its or "", None), ["currency is three letters, like \"EUR\" or \"GBP\" (ISO 4217)"]
    money = money.strip().upper() if money else its
    if money is None:
        return There(code, name, "", None), [f"currency is missing: three letters, like \"CHF\" (ISO 4217). What prices in {code} are in is not known here"]
    if code == "BE":
        wrong = [] if money == its else [f"currency is {its} for a home in Belgium"]
        region = region_of(str(raw.get("postcode") or "").strip())
        return (There(code, "Wallonia, in Belgium", money, notes) if region and region not in HERE else None), wrong
    return There(code, name, money, notes), []


def pin(raw: dict) -> tuple[dict, list[str]]:
    """The latitude and longitude that ad.toml gives, both or neither; and what is wrong with them."""
    lat, lon = raw.get("lat"), raw.get("lon")
    if lat is None and lon is None:
        return {"lat": None, "lon": None}, []
    if not all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in (lat, lon)) or not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return {"lat": None, "lon": None}, ["lat and lon are two numbers, like 41.15 and -8.61, or both left out"]
    return {"lat": float(lat), "lon": float(lon)}, []


# ---------------------------------------------------------------- what the readers of photos see

# A number to call, in any country's writing: nine figures or more in small groups, four pairs, or fewer figures behind a word that says it is one. A price of nine figures goes with them:
# nobody needs one to tell a kitchen from a bedroom.
_PHONE = re.compile(r"(?<![\w.,])(?:\+|\()?\d(?:[ \t().\-/]{0,2}\d){8,14}(?!\w)"
                    r"|(?<![\w.,])\d\d(?: \d\d){3}(?!\w| \d)"
                    r"|(?i:\b(?:tel|tél|tlf|tlm|telefon\w*|telemóvel|teléfono|móvil|phone|mobile|mob|cell|call|whatsapp|fax|handy)\b)[.:\s]{0,3}(?:us on |on |at )?[+(]?\d(?:[ \t().\-/]{0,2}\d){4,14}(?!\w)")


def _plain(text: str) -> str:
    """The same text in small letters without accents, letter for letter, so that a place in one is that place in the other."""
    def one(c: str) -> str:
        small = unicodedata.normalize("NFD", c)[0].lower()
        return small if len(small) == 1 else c
    return "".join(map(one, text))


def _loose(words: str) -> str:
    """A pattern for a street's name, however its words are spaced."""
    return r"[\s,.\-]*".join(re.escape(w) for w in re.split(r"[\s,.\-]+", _plain(words)) if w)


def _letters(code: str) -> str:
    """A pattern for a number, a box or a postcode, however its letters and figures are spaced and pointed."""
    return r"[\s.\-/]*".join(re.escape(c) for c in _plain(code) if c.isalnum())


def bare(text: str, where: dict) -> str:
    """An ad's words without the address that ad.toml gives, however it is spaced, and without phone numbers. What house/reading.py `bare` takes out goes after it."""
    text = unicodedata.normalize("NFC", text)
    cuts = []
    if where.get("street"):
        number = rf"(?:{_letters(where['number'])})(?!\w|\s?(?:m[²2]?\b|sq\b))" if where.get("number") else r"\d+[a-z]?\b"
        box = rf"(?:[\s,.\-/]*{_letters(where['box'])}(?!\w))?" if where.get("box") else ""
        cuts.append(rf"(?:(?<!\w){number}[\s,]*)?(?<!\w){_loose(where['street'])}(?!\w)(?:[\s,]*(?:n\s?[.º°o]*\s*)?{number}{box})?")
    if where.get("postcode"):
        cuts.append(rf"(?<!\w){_letters(where['postcode'])}(?!\w)")
    for cut in cuts:
        for m in reversed(list(re.finditer(cut, _plain(text)))):
            text = f"{text[:m.start()]}[…]{text[m.end():]}"
    return _PHONE.sub("[…]", text)


# ---------------------------------------------------------------- what the judges are given

def given(inp: judge.Input, state: dict, its: There) -> judge.Input:
    """A judge's input of a home elsewhere: without the Belgian boxes that nobody filled in, with its country and currency, and with each ad's square feet beside the metres counted from them."""
    feet = {l["key"]: {k: l["data"][k] for k in FEET if l["data"].get(k)} for l in state["listings"]}
    facts = {k: v for k, v in inp.doc["home"].items() if k != "region" and not (k in BELGIAN and v is None)}
    doc = {**inp.doc, "home": {"country": its.name, "currency": its.currency, **facts},
           "listings": [{**l, "form": {**l.get("form", {}), **feet[l["key"]]}} if feet.get(l["key"]) else l for l in inp.doc["listings"]]}
    text = judge.canonical(doc)
    return judge.Input(doc, text, judge.input_hash(text), inp.photo_urls, inp.places, numbers=inp.numbers)


def shown(doc: dict) -> dict:
    """The document as a judge opens it (house/judge.py `for_judge`), without the scales of Flanders and Brussels."""
    return {k: v for k, v in doc.items() if k != "energy_scale"}


_SQ_FT = re.compile(r"(?<![^\W\d_])(?:sq(?:uare)?\.?\s?f(?:ee|oo)?t|sf)\b", re.I)


def metric(answer):
    """A judge's answer as the program's own check is to read it (house/schema.py): that knows an area by its m² alone, and "7,200 sq ft lot" would be a price to it. As long as it was, for its length is checked too."""
    said = answer.get("standout") if isinstance(answer, dict) else None
    return {**answer, "standout": _SQ_FT.sub(lambda m: "m²".ljust(len(m[0])), said)} if isinstance(said, str) else answer


ASSESSOR, FINAL, CONTEXT, SCHEMA = ".claude/agents/assessor.md", ".claude/agents/final-call.md", "config/context.md", "schema/verdict.schema.json"
# (the file, its Belgian words, what stands there for a home elsewhere). {name}, {currency} and {thousands} are the home's own.
SWAPS = (
    (ASSESSOR, "We are looking for a home to buy in Belgium,", "We are looking for a home to buy in {name},"),
    (ASSESSOR, "`region` says which energy scale applies, and\n  `energy_scale` has its bands. `flood_p` and `flood_g`, the flood scores of the plot and of the building,\n  run from A (no known risk) to D (the worst).",
     "Every price is in `currency`. An energy label\n  is as the ad gives it, on the scale of its own country, which this program does not have."),
    (ASSESSOR, "(\"Parking must be bought: + €30,000\")", "(\"Parking must be bought: + {thousands}\")"),
    (ASSESSOR, "So with a duty to\nrenovate (label E or F in Flanders) where we set a limit on works:", "So with works that\nhave to be done where we set a limit on works:"),
    (ASSESSOR, "what you know of buying in Belgium;", "what you know of buying in {name};"),
    (ASSESSOR, "ask\nfor it, and give none but the rough cost in `energy`.", "ask\nfor it, and give none."),
    (ASSESSOR, "\"the energy label as read on its region's scale\" (150)", "\"the energy label or the energy use, as the ad gives it\" (150)"),
    (ASSESSOR, "\"parking_price\": euros or null", "\"parking_price\": a whole number of {currency} or null"),
    (ASSESSOR, "`energy` says too what the label obliges a buyer to, with a rough cost, when it does: `Flanders, 520 kWh/m²\n(F): renovation to D within 6 years, roughly €40,000 to €80,000`.",
     "`energy` says too what the label obliges a buyer to, where `config/context.md` tells of such a duty, and else\nnothing of one. null when no ad gives a label or an energy use."),
    (ASSESSOR, "the euros the ad names for that place.", "what the ad asks for that place, a whole number of {currency}."),
    (ASSESSOR, "`energy`: the kWh/m² on the region's scale;", "`energy`: the label and the energy use, as far as an ad gives them;"),
    (ASSESSOR, "the works that the label obliges\nincluded.", "the works that it needs\nincluded."),
    (FINAL, "2.7 km to\n   centre, EPC A`", "2.7 km to\n   centre, energy label A`"),
    (FINAL, "2.7 km to centre, EPC A\"", "2.7 km to centre, energy label A\""),
    (CONTEXT, """- **The energy label is two scales.** Flanders: A+ to F, from kWh/m² a year. Brussels: PEB A to G.
  The same letter means different things, so reason from the kWh/m² and use the letter only when
  the number is missing. Say which region's scale you read.
- **The Flemish renovation obligation.** Buying a home labelled E or F in Flanders obliges
  renovating it to D or better within six years of the deed. After a seller who bought it under
  the same duty, only what is left of their six years. There are a few exemptions. Flag it and give
  a rough cost range.
- **Flemish ads must disclose** the energy label, flood scores, permits and zoning. Use them when
  present; their absence is a question. An asbestos certificate is needed to sell a building from
  before 2001. It comes with the sale agreement, so an ad may leave it out: ask for it.
""", ""),
    (SCHEMA, "The euros the ad asks for that place:", "What the ad asks for that place, a whole number of {currency}:"),
    (SCHEMA, "The energy label read on its region's scale, with the renovation obligation and a rough cost range when it applies. null when the ad gives nothing to read.",
     "The energy label or the energy use, as the ad gives it. null when no ad gives either."),
)
NOTES = "\n## Buying in {name}\n\nWhat the hunt's people know of buying there. It is theirs, and it counts for this home.\n\n{notes}\n"
NO_NOTES = ("\n## Buying in {name}\n\nThere are no notes on buying there. No rule, tax, duty or energy scale of another country or region counts for this home. What you know yourself of\n"
            "buying in {name} may be out of date: put it as a question to ask, never as a fact.\n")


def put(base: Path, its: There) -> None:
    """The judges' files in `base`, the copy made for this one home, as they are for a home elsewhere."""
    words = {"name": its.name, "currency": its.currency, "thousands": its.money(30_000)}
    for path in dict.fromkeys(p for p, _, _ in SWAPS):
        text = (base / path).read_text(encoding="utf-8")
        for _, was, now in (s for s in SWAPS if s[0] == path):
            if text.count(was) != 1:
                raise ValueError(f"{path} does not have these words once: {was!r}. house/elsewhere.py SWAPS goes by them")
            text = text.replace(was, now.format(**words))
        (base / path).write_text(text, encoding="utf-8")
    more = (NOTES if its.notes else NO_NOTES).replace("{name}", its.name).replace("{notes}", its.notes or "")
    with (base / CONTEXT).open("a", encoding="utf-8") as f:
        f.write(more)
