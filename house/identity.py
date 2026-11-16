"""One home, one row. Which home a listing belongs to is decided here, by code, on stored fields.

An address reaches us as a portal wrote it: one says street "Modelstraat", number "84", box
"0306"; two others say street "Modelstraat 84", number "0306". `address_parts` makes
both the same three parts, and `address_key` makes of them one string that is equal exactly when
the address is. The site stores that key and refuses a second home under it
(site/worker/lib/address.ts is the same code in TypeScript; schema/address-cases.json holds the
cases both must pass).

`compare` then says whether two rows are one home, by rules in a fixed order, each with a name:

    two known, different addresses        two homes, whatever the facts say. One set of photos makes
                                          them one only where the two may be one address (a street under
                                          two names or two postcodes), else a question; never two boxes
                                          of one building, whose rooms may share one set
    the same EPC certificate              one home, unless the facts or the distance say otherwise, or
                                          it stands on two boxes of one building: then it says nothing
    the same address, with its box        one home, unless the facts say two flats under one box
    the same house number, two houses     one home, unless the facts say two
    flats without a box, or without an    never joined on facts alone: flats in one building
    address at all, in one place          mirror each other. Two homes when the energy use, the
                                          certificate, the bedrooms or the living area differ;
                                          one when the ads show one set of photos and the facts
                                          agree, unless either is a new build. Else a question.
    two houses without an address, in     one home
    one place, with the same facts
    no address settles it, and the ads    one home, unless the energy use, the certificate or the
    show one set of photos                facts say two, or either is a new build: the flats of
                                          one project are sold with its renders

What the rules cannot settle is `unsure`: the rows stay two homes and the pair is stored as a
question for a person. Photos make a question only of two known addresses: another pair they do not
settle stays what the rules made it without them. Two flats in one building can have identical
facts, and a developer can use the same pictures for both. A hunt member's answer stands over
every rule (`plan`'s `decided`). A wrong merge hides a home. A missed one only shows it twice.

IDENTITY_VERSION names these rules. A change that could make two homes one, or one home two,
raises it when it changes an address's key: the site re-keys every home made under an older one
(version 4: the shapes Nerfstraat 7 bus 202 and its like were misread in).
A rule that only compares rows does not:
the next `dedupe` pass applies it to every home, and raising it would re-key them all for nothing.
"""

from __future__ import annotations

import math
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field, replace
from functools import lru_cache
from typing import Iterable, Mapping, Sequence

IDENTITY_VERSION = 4

_BOX_WORD = r"(?:bus|bte|bt|boite|boîte|box|appartement|appart|appt|app|apt|bp|b)"
_LONG_WORD = r"(?:bus|bte|bt|boite|boîte|box|appartement|appart|appt|app|apt|bp)"       # one that is a word by itself: a "B" alone is a letter
_HOUSE_NO = r"\d+(?:\s?[A-Za-z])?(?:\s?-\s?\d+(?:\s?[A-Za-z])?)*"      # 62, 12A, 12 a, 47-49, 4-6-8
_LETTERED = r"[A-Za-z]{1,3}[.-]?\d[\w./-]*"                            # a box that tells itself from a number: A1.1, b14, Z.35, V5-U16-K6
_BOX_AFTER = rf"\s*(?:[-,/]\s*)?{_BOX_WORD}\b\.?\s*(?P<box>\S.*)|\s*/\s*(?P<slash>\S.*)|\s+(?P<lettered>{_LETTERED}|rez|rdc)|\s*-\s*(?P<letter>[A-Za-z])"
_BOX_PREFIX = re.compile(rf"^(?:{_BOX_WORD}\b|{_LONG_WORD}(?=\d))\.?\s*", re.I)          # "bus 0405", and "bte1" in one word
_NUMBER_SAID = re.compile(r"^(?:nr|no|n°|nummer|num[ée]ro)\.?\s*(?=\d)", re.I)         # "nr. 12"
_NAME_SAID = re.compile(r",?\s+(?:nr\.?|no\.|n°)$", re.I)                 # "Modelstraat nr." before its 14
_NUMBER_WITH_BOX = re.compile(rf"(?P<number>{_HOUSE_NO})(?:{_BOX_AFTER}|\s+-\s+(?P<dash>\S.*))", re.I)   # "317 bus 0202", "160/0202", "46 b15", "433 - 6ème"
_STREET_WITH_NUMBER = re.compile(rf"(?P<name>.*?[^\d\s])\s+(?P<number>{_HOUSE_NO})(?:{_BOX_AFTER}|(?P<word>\s*(?:[-,/]\s*)?{_LONG_WORD}\b\.?))?", re.I)
_LETTER_THEN_BOX = re.compile(r"(?P<name>.*?[^\d\s])\s+(?P<number>\d+(?:[A-Za-z]|\s(?:[AC-Zac-z]|B(?=\s+0\d))))\s+(?P<box>\d+)")   # "Inktstraat 3 A 0503", "12B 3", "3 B 0502"; "14 b 7" is a box
_STREET_WITH_BOX = re.compile(r"(?P<name>.*[^\d\s]{3})\s+(?P<box>[A-Z]\d[\d.]*)")                              # "Rue des Brouillons A722": a block and a flat, no house number
_TOWN_AFTER = re.compile(rf"(.*\s{_HOUSE_NO}),?\s+[1-9]\d{{3}}\s+[^\d\s][^\d]*")                               # "Rue Modèle Exemple 48 2800 Mechelen"
_NUMBER_FIRST = re.compile(rf"(?P<number>{_HOUSE_NO}),?\s+(?P<name>(?:avenue|av\.?|rue|boulevard|bd\.?|chauss[ée]e|place|square|clos|all[ée]e|quai|dr[èe]ve|chemin|parvis|impasse|venelle|sentier|cours|galerie|passage)\s[^\d]*?[^\d\s])(?P<word>,?\s+{_LONG_WORD}\b\.?(?:\s*(?P<box>\S+))?)?(?:,?\s+[1-9]\d{{3}}\s+[^\d]+)?", re.I)   # "22-24 Avenue X", "12 Avenue X bte 3, 2801 Heffen"
_MONTH = (r"(?:janvier|januari|f[\u00e9e]vrier|februari|mars|maart|avril|april|mai|mei|juin|juni|juillet|juli|ao[\u00fbu]t|augustus|"
          r"septembre|september|octobre|oktober|novembre|november|d[\u00e9e]cembre|december)")
_DATED = re.compile(rf"\b{_MONTH} ((?:18|19|20)\d\d)\b", re.I)     # "Place du 8 Mai 1945": the year is the street's
_DAY = re.compile(rf".*\d+(?:er)? {_MONTH}", re.I)                    # "Rue du 8 Mai", and the 1945 a reader took for its number
_YEAR = "\ue000"         # stands for that year while the rest is read
LONGEST = 200            # characters of an address that is read; a longer text is no address
RANGE_WITHIN = 10        # 218/224 is two numbers of one building; 12/60 is a house and its box


def _clean(value) -> str | None:
    """One line of plain characters: full-width digits and letters become the ordinary ones."""
    text = " ".join(unicodedata.normalize("NFKC", str(value)).replace("\ufeff", "").split()) if value is not None else ""
    return text or None


def _box(value: str | None) -> str | None:
    """A box without the word for it, however often it is said: "bus 0306" is "0306". What is
    left when only the word remains is kept: box "B" is a box. A box of nothing but zeros and
    signs ("0", "-") is a field nobody filled in, and none: two flats of one building that both stood
    under box 0 would be made one home."""
    while value:
        rest = _BOX_PREFIX.sub("", value)
        if not rest or rest == value:
            break
        value = rest
    return value if value and not re.fullmatch(r"[\s0./-]+", value) else None


def _number(value: str | None) -> str | None:
    """A house number as one token: "12 a" is "12A", "47 - 49" is "47-49"."""
    if value is None:
        return None
    return re.sub(r"\s*-\s*", "-", re.sub(r"(\d)\s+([A-Za-z])\b", r"\1\2", value)).upper()


def _range(number: str, slash: str | None) -> str | None:
    """Two house numbers written with a slash, as one number ("126/128" is 126-128); None when what
    follows the slash is a box. Numbers of one building are on one side of the street, both odd or
    both even, the second a little higher. Read as a box, the flats of such a building would
    all be "126, box 128" and become one home."""
    if not slash or not re.fullmatch(r"[1-9]\d*", number) or not re.fullmatch(r"[1-9]\d*", slash):
        return None
    up = int(slash) - int(number)
    return f"{number}-{slash}" if 0 < up <= RANGE_WITHIN and up % 2 == 0 else None


def _split(m: re.Match) -> tuple[str | None, str | None]:
    """The house number and the box a pattern found."""
    found = m.groupdict()
    number, slash = _number(m["number"]), found.get("slash")
    if both := _range(number, slash):
        return both, None
    if slash and (more := _NUMBER_WITH_BOX.fullmatch(slash)) and (both := _range(number, more["number"])):
        return both, _split(more)[1]                           # "12/14 bte 3"
    return number, _box(found.get("box") or slash or found.get("lettered") or found.get("letter") or found.get("dash"))


def address_parts(street, number, box) -> tuple[str | None, str | None, str | None]:
    """The street, the house number and the box, wherever the portal put them. Read again until a
    reading changes nothing: the run reads back what the site stored and parses it once more, and
    parts made of parts must be the same parts."""
    parts = _parts(street, number, box)
    for _ in range(4):
        again = _parts(*parts)
        if again == parts:
            break
        parts = again
    return parts


def _parts(street, number, box) -> tuple[str | None, str | None, str | None]:
    street, number, box = _clean(street), _clean(number), _box(_clean(box))
    if any(x and len(x) > LONGEST for x in (street, number, box)):
        return street, number, box
    if street and number and box is None and re.fullmatch(r"(?:18|19|20)\d\d", number) and _DAY.fullmatch(street):
        street, number = f"{street} {number}", None
    year = _DATED.search(street) if street else None
    if year:                                                   # the year of a dated street is no house number
        street = street[:year.start(1)] + _YEAR + street[year.end(1):]
    street, number, box = _taken_apart(street, number, box)
    return (street.replace(_YEAR, year.group(1)) if year and street else street), number, box


def _taken_apart(street: str | None, number: str | None, box: str | None) -> tuple[str | None, str | None, str | None]:
    if number:
        number = _NUMBER_SAID.sub("", number)
        if re.fullmatch(r"[\s0./-]+", number):                 # "0" and "-": a field nobody filled in
            number = None
    if street and number and re.search(r"\d\s*[-/]$", street):   # "Avenue Exemple 14 -" and 16
        street, number = street + number, None
    if street and (first := _NUMBER_FIRST.fullmatch(street)) and (number is None or (first["word"] and not first["box"] and box is None)):
        name = first["name"] if number or first["box"] else first["name"] + (first["word"] or "")       # "14 Rue du Bus" is a street
        street, number, box = name, _number(first["number"]), box or _box(first["box"]) or _box(number)
    if street and (town := _TOWN_AFTER.fullmatch(street)):
        street = town.group(1)
    if number and box and re.match(r"0+\d*[^\dA-Za-z]|[A-Za-z]", number) and re.search(r"\d", number) and re.fullmatch(r"[1-9]\d*[A-Za-z]?", box):
        number, box = box, number                              # each in the other's field: no house number is "04/309" or "B3.4"
    whole, own = number, None                                  # the number as written, which may be the box, and the box in it
    if number and box is None and not re.fullmatch(_HOUSE_NO, number, re.I) and (both := _NUMBER_WITH_BOX.fullmatch(number)):
        number, own = _split(both)
    number = _number(number)
    tail = (_LETTER_THEN_BOX.fullmatch(street) or _STREET_WITH_NUMBER.fullmatch(street)) if street else None
    if tail:
        name, (there, in_street) = _NAME_SAID.sub("", tail["name"]), _split(tail)
        if again := in_street and re.fullmatch(rf"(\S+)\s+{re.escape(there)}", in_street, re.I):
            in_street = again.group(1)                         # "35/001 35": the number said again after its box
        elif in_street and number is not None and number != there and _number(in_street) == there:
            in_street = None                                   # "30/bus 30" beside a box 302: and here in its place
        if number is None:                                     # "Proefstraat 36", "Modelstraat 84 bus 0306", "Rue de Brouillon 4 bte 4"
            return name, there, box or in_street
        if tail.groupdict().get("word") and box is None:       # "Nerfstraat 7 bus" and 202: what follows the word is the box
            return name, there, own if own and number == there else _box(whole)
        if number == there:                                    # the number said twice
            return name, there, box or own or in_street
        if number in there.split("-"):                         # one number of a building with several: that one
            return name, number, box or own or in_street
        if box is None and (in_street is None or _fold_box(_box(whole)) == _fold_box(in_street)):
            return name, there, in_street or _box(whole)       # the house number is in the street, so "number" is the box
        # A number, a box and a street that ends in a number: the street is named that way.
    elif street and number is None and (flat := _STREET_WITH_BOX.fullmatch(street)) and box in (None, flat["box"]):
        return flat["name"], None, flat["box"]
    if number:                                                 # "012" is 12, and a street before "nr." is without it
        street, number = street and (_NAME_SAID.sub("", street) or None), re.sub(r"^0+(?=[1-9]\d*[A-Za-z]?$)", "", number)
    return street, number, box or own


_DWELLING = (r"(?:kamer|chambre|studio|flat|unit|lot|blok|bloc|block|verd\w*|verdieping|[ée]tage|[ée]t|gelijkvloers|glv|rez\S*|rdc|niveau|niv|bis|ter|quater|"
             r"nr|no|n°|ingang|entr[ée]e|residentie|r[ée]sidence|res)")


def looks_misread(street: str | None, number: str | None) -> bool:
    """An address that, read, still looks like one that was not: something with a digit in it at the
    end of the street, or before a word for a box, a floor or a block ("Nerfstraat 7 bus" was one,
    and "Nerfstraat 7 kamer" would be), or a house number that is none or that runs backwards. A
    number inside a street's name is its own (Rue du 11 Novembre, Avenue des 6 Cahiers, Rue Philibert
    1er). Said on Health and by the run, so a shape no case in schema/address-cases.json knows is seen
    the day a portal first writes it."""
    if street:
        plain = _DATED.sub("", street)
        end = re.search(r"\d\S*$", plain)
        if (end and not re.fullmatch(r"\D*\d+(?:er|re|e|\u00e8me|eme|\u00e8|de|ste)", plain, re.I)) or re.search(
                rf"\d\S*\s*[-,/]?\s*(?:{_BOX_WORD}|{_DWELLING})(?!\w)", plain, re.I):
            return True
    if not number:
        return False
    if back := re.fullmatch(r"([0-9]+)-([0-9]+)", number):
        return int(back.group(2)) < int(back.group(1))
    return not re.fullmatch(rf"{_HOUSE_NO}(?:\s*[+,&]\s*{_HOUSE_NO})*|{_HOUSE_NO}\s?(?:bis|ter|quater)|z/?n", number, re.I)


def _fold(text: str) -> str:
    plain = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.category(c).startswith("M"))
    return " ".join(re.sub(r"[^0-9a-z]+", " ", plain.lower()).split())


def _fold_box(box: str | None) -> str | None:
    """A box as the key spells it: "" for no box, None for a box nothing can be made of.
    Leading zeros go (0306 is 306). A dot between two short numbers is floor.flat, which the
    register writes as four digits (02.04 is 0204); a flat 0 is not that. A minus in front is a
    basement and is kept; a slash and a hyphen are kept as they are, since nothing shows they
    mean what a dot means."""
    if not box:
        return ""
    text = re.sub(r"[^0-9a-z./-]", "", unicodedata.normalize("NFKC", str(box)).lower())
    text = re.sub(r"([./-])[./-]+", r"\1", text).strip("./").rstrip("-")
    text = re.sub(r"(?<![0-9])0+(?=[0-9])", "", text)
    if not re.search(r"[0-9a-z]", text):
        return None
    floor_flat = re.fullmatch(r"(-?)(\d{1,2})\.(\d{1,2})", text)
    if floor_flat and int(floor_flat.group(3)):
        return f"{floor_flat.group(1)}{int(floor_flat.group(2)) * 100 + int(floor_flat.group(3))}"
    return text


def _postcode(value) -> str | None:
    """A postcode as its four digits; None for anything else."""
    code = re.sub(r"[^0-9]", "", unicodedata.normalize("NFKC", str(value or "")))
    return code if len(code) == 4 else None


def address_key(postcode, street, number, box) -> str | None:
    """One string per address: equal exactly when the address is. None when the postcode, the
    street or the number is not known or cannot be read (no digit in the number, a box of
    characters nothing can be made of), and never a guess. Takes parts as `address_parts`
    gives them."""
    code = _postcode(postcode)
    if not code or not street or not number:
        return None
    name = _fold(street)
    house = re.sub(r"[^0-9a-z]+", "-", unicodedata.normalize("NFKC", str(number)).lower()).strip("-")   # 12+14 is 12-14, not 1214
    flat = _fold_box(box)
    if not name or not re.search(r"[0-9]", house) or flat is None:
        return None
    return "|".join((code, name, house, flat))


# ---------------------------------------------------------------- are two rows one home

SAME, DIFFERENT, UNSURE = "same", "different", "unsure"

NEAR_M = 30            # two rows without an address are in one place when this close
CERTIFICATE_M = 250    # two rows with one certificate are one dwelling only when no farther apart than a blurred pin
ONE_PLACE_M = 250      # one street and number under two postcodes is one place when the pins are this close

# How alike two rows must be to be one home where the address does not settle it, and how
# unlike before they are two. Between the two, nobody guesses: the pair is a question.
# These are the user's to tune: tighter means more homes shown twice, looser means a home
# may be hidden behind another.
AGREE_WITHIN = {"living_m2": 0.05, "price": 0.05}
APART_BEYOND = {"living_m2": 0.15, "price": 0.15}
BEDROOMS_APART = 2

# Two flats may share a photo of the facade. Compare whole sets by their prints (house/photos.py)
# so that a shorter ad can still match one with more pictures.
PHOTO_BITS = 10          # two prints this close are one picture
PHOTOS_SHARED = 4        # two ads show one set when they share at least this many pictures,
PHOTOS_COVER = 0.9       # and those are at least this share of the photos of the ad with fewer
PHOTOS_HALF = 0.5        # enough where the facts are the same to the digit on two portals (`_half_set`)
NEW_FROM = 2025          # a home built this year or later is a new build
NEW_SAID = frozenset({"FIRST_TIME_USED", "Nieuwbouw", "Nieuw pand"})   # a new build, as three sites say it; store.ts identityReport counts by the same


PRICE_CUT = 0.25         # one home relisted cheaper: all else the same to the digit, its price is this much lower at most
ROOM_M2 = 25             # a room of a student building: its rooms have one price, one size and one set of photos
STUDIO_M2 = 35           # and a studio: the same, where one portal shows two at once (the studios of one building, sold one by one)

_BRUSSELS = re.compile(r"20\d{19}")   # 20250312-0000123456-01-0, a Brussels energy certificate
_CERTIFICATE = re.compile(r"\d{17,19}RES\d{1,2}")   # 20210312-0001234567-RES-1: a date, ten digits, RES, a number; a digit more or less is a slip
_WELL_FORMED = re.compile(r"\d{18}RES\d{1,2}")
SPELT_M = 30           # a nearby pin supports two spellings of the same street at one house number


def asked_now(row: Mapping, ads: Iterable[Mapping]) -> Mapping:
    """A home's row at the price its ads on their site ask, when they ask one: the row keeps the price it was
    first stored with while others join it (house/load.py sends no row for a home of several ads). None, and
    said (`two_prices`), when one portal shows it at two prices now: it may be two flats joined once by a project's
    renders, and what is like one of them is not to be joined to both."""
    now: dict = defaultdict(set)
    for l in ads:
        if not l.get("gone") and l.get("price"):
            now[l.get("source")].add(l["price"])
    if any(len(prices) > 1 for source, prices in now.items() if source):
        return {**row, "price": None, "two_prices": True}
    prices = set().union(*now.values())
    return {**row, "price": next(iter(prices))} if len(prices) == 1 else row


def newly_built(build_year, condition) -> bool:
    """An ad says its home is a new build: built NEW_FROM or later, or new in so many words. The
    flats of one project are sold with the project's renders, so their photos are one set."""
    year = build_year if isinstance(build_year, int) and not isinstance(build_year, bool) else None
    if year is None and isinstance(build_year, str) and build_year.strip().isdigit():
        year = int(build_year)
    return (year is not None and year >= NEW_FROM) or condition in NEW_SAID


def certificate(ref) -> str | None:
    """A Flemish EPC certificate of one dwelling, as letters and digits; None for anything else.
    Portals put "In aanvraag" in the same field, and a building's common parts have a
    certificate of their own (GD) that every flat in it shares: neither is one dwelling. A number
    typed with a digit too many or too few is taken as it stands: every ad of a flat may
    say 202103125-0001234567-RES-1, and one slip on two ads is one certificate."""
    plain = re.sub(r"[^0-9A-Z]", "", str(ref or "").upper())
    return plain if _CERTIFICATE.fullmatch(plain) else None


def brussels_certificate(ref) -> str | None:
    """A Brussels energy certificate as its 21 digits; None for anything else. It is renewed and it is copied
    from one flat's ad to the next (two boxes of one building), so it never says two homes, and
    says one only with facts that are the same (`_one_brussels`)."""
    plain = re.sub(r"[^0-9A-Z]", "", str(ref or "").upper())
    return plain if _BRUSSELS.fullmatch(plain) and int(plain[8:18]) else None


def new_buildings(ads: Iterable[tuple[str | None, bool]]) -> frozenset:
    """The buildings, as (street, number), of which an ad says its flat is a new build, of ads as (address key,
    whether it does). One ad of a building may say it and the next not: two studios of one building at
    two prices, with one set of renders, would be one home, though another site's ads of that house say it is new."""
    return frozenset(tuple(key.split("|")[1:3]) for key, new in ads if key and new)


def shared_certificates(ads: Iterable[tuple[str | None, str | None]]) -> frozenset:
    """The certificates that are no one dwelling's, of ads as (certificate, address key): those that
    stand on two boxes of one building. A certificate shared by several student rooms
    cannot tell them apart."""
    boxes: dict[tuple[str, str], set] = defaultdict(set)
    for ref, key in ads:
        if (plain := certificate(ref) or brussels_certificate(ref)) and key and _has_box(key):
            boxes[(plain, _building(key))].add(key)
    return frozenset(plain for (plain, _), keys in boxes.items() if len(keys) > 1)


@dataclass(frozen=True)
class Home:
    """What identity needs of a home on the site, or of a listing looking for its home."""
    id: str
    key: str | None = None
    slot: int | None = 0                 # None: at an address read anew, where nobody has stated it to be another home
    lat: float | None = None
    lon: float | None = None
    type: str | None = None
    bedrooms: int | None = None
    living_m2: float | None = None
    price: float | None = None
    certificates: frozenset = field(default_factory=frozenset)
    postcode: str | None = None          # as stated, four digits
    kwh: frozenset = field(default_factory=frozenset)   # the energy use its ads state, kWh/m² a year
    new_build: bool = False              # an ad of it says it is a new build (`newly_built`)
    photos: tuple = ()                   # each ad's photos as prints (ints), for the ads whose photos were all read
    portals: frozenset = field(default_factory=frozenset)    # the portals that show an ad of it now
    brussels: frozenset = field(default_factory=frozenset)   # its Brussels energy certificates (`brussels_certificate`)
    unread: bool = False                 # an ad of it has photos to compare that were not all read yet
    two_prices: bool = False             # one portal shows it at two prices now (`asked_now`): photos only ask of it

    @classmethod
    def of(cls, row: Mapping, certificates: Iterable = (), kwh: Iterable = (), new_build: bool = False,
           photos: Iterable[Sequence[int]] = (), shared: frozenset = frozenset(), portals: Iterable[str] = ()) -> Home:
        """`shared`: the certificates that are no one dwelling's (`shared_certificates`), left out."""
        parts, certificates = address_parts(row.get("street"), row.get("number"), row.get("box")), list(certificates)
        return cls(id=row["id"], key=address_key(row.get("postcode"), *parts), slot=row.get("address_slot") or 0,
                   lat=row.get("lat"), lon=row.get("lon"), type=row.get("type"), bedrooms=row.get("bedrooms"),
                   living_m2=row.get("living_m2"), price=row.get("price"),
                   certificates=frozenset(c for c in map(certificate, certificates) if c) - shared, postcode=_postcode(row.get("postcode")),
                   kwh=frozenset(k for k in kwh if isinstance(k, (int, float)) and not isinstance(k, bool)), new_build=new_build,
                   photos=tuple(sorted(tuple(p) for p in photos if p)), portals=frozenset(portals), two_prices=bool(row.get("two_prices")),
                   brussels=frozenset(c for c in map(brussels_certificate, certificates) if c) - shared)


def _apart(x: float, y: float) -> float:
    return abs(x - y) / max(x, y)


def agrees(a: Home, b: Home) -> bool:
    """The facts say one home: living area and price both known on both sides and close, and
    type and bedrooms equal wherever both state them."""
    if a.type and b.type and a.type != b.type:
        return False
    if a.bedrooms is not None and b.bedrooms is not None and a.bedrooms != b.bedrooms:
        return False
    for name, most in AGREE_WITHIN.items():
        x, y = getattr(a, name), getattr(b, name)
        if not x or not y or _apart(x, y) > most:
            return False
    return True


def contradicts(a: Home, b: Home) -> bool:
    """The facts say two homes: something both state is far apart."""
    if a.bedrooms is not None and b.bedrooms is not None and abs(a.bedrooms - b.bedrooms) >= BEDROOMS_APART:
        return True
    return any(x and y and _apart(x, y) > least
               for name, least in APART_BEYOND.items() for x, y in [(getattr(a, name), getattr(b, name))])


def _a_room(h: Home, most: int = ROOM_M2) -> bool:
    return bool(h.living_m2 and h.living_m2 <= most)


def to_the_digit(a: Home, b: Home) -> bool:
    """Price, living area and bedrooms the same, and neither states another energy use."""
    return bool(a.price and a.price == b.price and a.living_m2 and a.living_m2 == b.living_m2 and a.bedrooms == b.bedrooms
                and not (a.kwh and b.kwh and not a.kwh & b.kwh))


def one_each(a: Home, b: Home, energy: bool = True) -> bool:
    """The same facts to the digit, with matching energy use too when `energy` is set.
    A portal usually lists a home once, so a portal showing both suggests two homes.
    Even an exact match can be a coincidence across postcodes or among rooms sold
    separately in the same building."""
    return bool(not (_a_room(a) or _a_room(b)) and a.portals and b.portals and not a.portals & b.portals and to_the_digit(a, b) and (not energy or a.kwh & b.kwh)
                and not _other_certificate(a, b))


def alike(a: Home, b: Home) -> bool:
    """The facts let one set of photos say one home: they agree (`agrees`), or living area and energy use are
    the same to the digit and one other thing is not, as one home's ads have it: its price was cut, one ad counts
    a room more, or calls the flat a house. Or one ad leaves
    out its living area or its price, and all that both state is the same, an energy use or the address with it."""
    if agrees(a, b):
        return True
    if bool(a.price and b.price) != bool(a.living_m2 and b.living_m2):
        return (a.bedrooms is not None and a.bedrooms == b.bedrooms and (a.price == b.price if a.price and b.price else a.living_m2 == b.living_m2)
                and not (a.type and b.type and a.type != b.type) and bool(a.kwh & b.kwh or (a.key and b.key)))
    if not (a.living_m2 and a.living_m2 == b.living_m2 and a.price and b.price):
        return False
    if not a.kwh & b.kwh:
        return False
    if a.bedrooms == b.bedrooms:
        return _apart(a.price, b.price) <= PRICE_CUT
    return a.price == b.price and a.bedrooms is not None and b.bedrooms is not None and abs(a.bedrooms - b.bedrooms) == 1


def _one_but_energy(a: Home, b: Home) -> bool:
    """Two rows of one address that agree in all but the energy use: a certificate made anew, or typed wrong
    (an energy use halved, one set of photos), or two flats. The photos make it a question."""
    if not (a.key and b.key and a.kwh and b.kwh and not a.kwh & b.kwh) or a.bedrooms != b.bedrooms:
        return False
    x, y = _parts_of(a.key), _parts_of(b.key)
    return bool((x.street, x.number) == (y.street, y.number) and _meet(x, y) and a.living_m2 and b.living_m2 and a.price and b.price
                and _apart(a.living_m2, b.living_m2) <= AGREE_WITHIN["living_m2"] and _apart(a.price, b.price) <= PRICE_CUT)


def _one_brussels(a: Home, b: Home) -> bool:
    """One Brussels certificate, the same living area and bedrooms, and a price within a cut
    of the other. Two flats of one size can share a certificate, so check the photos too."""
    return bool(a.brussels & b.brussels and a.living_m2 and a.living_m2 == b.living_m2 and a.bedrooms == b.bedrooms
                and a.price and b.price and _apart(a.price, b.price) <= PRICE_CUT and not (a.kwh and b.kwh and not a.kwh & b.kwh))


def metres(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Metres between two (latitude, longitude) points: plenty exact at the size of a town."""
    north = (a[0] - b[0]) * 111_320
    east = (a[1] - b[1]) * 111_320 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(north, east)


def _metres(a: Home, b: Home) -> float | None:
    if None in (a.lat, a.lon, b.lat, b.lon):
        return None
    return metres((a.lat, a.lon), (b.lat, b.lon))


def shared_pictures(x: Sequence[int], y: Sequence[int]) -> int:
    """How many pictures two ads share: photos of one within PHOTO_BITS of a photo of the other,
    each photo paired once, the closest first."""
    close = sorted((d, i, j) for i, p in enumerate(x) for j, q in enumerate(y) if (d := (p ^ q).bit_count()) <= PHOTO_BITS)
    paired_x, paired_y = set(), set()
    for _, i, j in close:
        if i not in paired_x and j not in paired_y:
            paired_x.add(i)
            paired_y.add(j)
    return len(paired_x)


def one_set_of_photos(x: Sequence[int], y: Sequence[int]) -> bool:
    """Two ads show one set of photos: they share PHOTOS_SHARED pictures or more, and those are
    PHOTOS_COVER or more of the photos of the ad with fewer."""
    if not x or not y:
        return False
    shared = shared_pictures(x, y)
    return shared >= PHOTOS_SHARED and shared / min(len(x), len(y)) >= PHOTOS_COVER


def half_a_set(x: Sequence[int], y: Sequence[int]) -> bool:
    """Two ads share PHOTOS_SHARED - 1 pictures or more, and those are half of the photos of the ad with fewer."""
    if not x or not y:
        return False
    shared = shared_pictures(x, y)
    return shared >= PHOTOS_SHARED - 1 and shared / min(len(x), len(y)) >= PHOTOS_HALF


def no_set_possible(seen: Sequence[int], unread: int, whole: Sequence[int]) -> bool:
    """Whether two ads can no longer show one set of photos, with every photo of one read (`whole`,
    its prints) and of the other the prints `seen` so far and `unread` photos not read yet. A seen
    photo no print of `whole` is near is one the two cannot share; when those leave too few to share
    however its unread photos turn out (a picture each, or none), no more of it need be read."""
    missing = sum(1 for p in seen if all((p ^ q).bit_count() > PHOTO_BITS for q in whole))
    for n in range(len(seen), len(seen) + unread + 1):      # the pictures it may turn out to have
        most = min(n - missing, len(whole))
        if most >= PHOTOS_SHARED and most / min(n, len(whole)) >= PHOTOS_COVER:
            return False
    return True


def photos_asked(a: Home, b: Home) -> bool:
    """Whether the photos may say something of two rows: facts that are one home's (`alike`), no energy use
    (but `_one_but_energy`) and no certificate both state that differ, neither a new build (but with the same facts on
    two portals and not at two numbers, `_by_facts`), and nothing in where they are that says two (`_where`). `compare` asks the photos only of a pair that nothing else settles; the
    run prints photos for no other pair (`photo_pairs`)."""
    if (a.new_build or b.new_build) and not (one_each(a, b, energy=not (a.key and b.key)) and _one_number(a, b) is not False):
        return False
    if _other_certificate(a, b) or _where(a, b) is None:
        return False
    return _one_but_energy(a, b) if a.kwh and b.kwh and not a.kwh & b.kwh else alike(a, b)


def _one_number(a: Home, b: Home) -> bool | None:
    """Whether two addresses are one street and number, or may be (`_meet`); None when one is hidden."""
    if not a.key or not b.key:
        return None
    x, y = _parts_of(a.key), _parts_of(b.key)
    return x.street == y.street and _meet(x, y)


def _where(a: Home, b: Home) -> str | None:
    """What their addresses and pins leave for the photos to settle, or None where they say two homes:
    "one" when one set of photos makes them one home, "ask" when it makes them a question.

    Portals can put the same address at different points. Require nearby pins when the
    postcodes differ. Distinct boxes rule out a match even with identical photos, since
    student rooms can share a set. Within one postcode, exact facts (`one_each`) can
    account for a mistyped number. At one point the same number on different streets
    can mean two names for the same street. Other nearby addresses leave a question.
    If an address is hidden, require postcodes and reject distant pins. Across postcodes
    require matching energy use or, if neither gives it, the same price, area and bedroom count."""
    gap = _metres(a, b)
    if a.key and b.key:
        x, y = _parts_of(a.key), _parts_of(b.key)
        near = gap is not None and gap <= ONE_PLACE_M
        if x.street == y.street and (_meet(x, y) or _one_of(x, y)):
            return "one" if near or x.code == y.code else None
        if x.box and y.box and _plain(x.box) != _plain(y.box):
            return None
        if x.code == y.code and one_each(a, b):
            return "one"
        if not near:
            return None
        return "one" if x.street != y.street and x.number == y.number and gap <= SPELT_M else "ask"
    if not a.postcode or not b.postcode or (gap is not None and gap > CERTIFICATE_M):
        return None
    return "one" if a.postcode == b.postcode or a.kwh & b.kwh or (to_the_digit(a, b) and a.bedrooms and not (a.kwh or b.kwh)) else None


def photo_pairs(homes: Iterable[Home]) -> list[tuple[str, str]]:
    """The pairs whose photos are to be read: without them `compare` says two homes for want of an
    address or for two addresses that may be one, or asks one of the questions photos answer
    (`PHOTO_QUESTIONS`), or says one home by its facts or a Brussels certificate alone, which other photos
    make a question again; and the photos may say something (`photos_asked`). Sorted. Looked for among homes of one
    postcode, of one energy use, of one street and number, or of one price, living area and number of bedrooms:
    no other pair can be one."""
    groups: dict[tuple, list[Home]] = defaultdict(list)
    for h in homes:
        h = replace(h, photos=())
        for g in {("code", h.postcode) if h.postcode else None, *(("kwh", k) for k in h.kwh),
                  ("at", *h.key.split("|")[1:3]) if h.key else None,
                  ("facts", h.price, h.living_m2, h.bedrooms) if h.price and h.living_m2 and h.bedrooms else None} - {None}:
            groups[g].append(h)
    pairs = set()
    for group in groups.values():
        group.sort(key=lambda h: h.id)
        for n, a in enumerate(group):
            for b in group[n + 1:]:
                if (a.id, b.id) not in pairs and photos_asked(a, b) and compare(a, b) in _PHOTOS_SETTLE:
                    pairs.add((a.id, b.id))
    return sorted(pairs)


# The questions one set of photos answers: rows at one address or in one place that no fact
# tells apart. The flats of one building show its hall and its view, but not one flat's rooms.
PHOTO_QUESTIONS = frozenset({"same address, no box", "same building", "same place"})
OTHER_POSTCODE = "same street and number, another postcode"
OTHER_ADDRESS = "different address"
ONE_CERTIFICATE = "same certificate, different address"
OTHER_FACTS = "same address, different facts"
ANOTHER_FLAT = "another flat in the building"
ONE_EACH = "same facts, one ad a portal"
ONE_EACH_ELSEWHERE = "same facts, different address"
BRUSSELS = "same Brussels certificate"
TWO_PRICES = "one set of photos, two prices"
TWO_ENERGIES = "one set of photos, another energy use"
ENERGY, ROOMS = "another energy use", "other bedrooms"
_PHOTOS_SETTLE = ({(SAME, ONE_EACH), (SAME, BRUSSELS)} | {(DIFFERENT, d) for d in ("", OTHER_ADDRESS, ANOTHER_FLAT, ENERGY, ROOMS)}
                  | {(UNSURE, q) for q in (*PHOTO_QUESTIONS, OTHER_POSTCODE, ONE_CERTIFICATE, OTHER_FACTS, ONE_EACH_ELSEWHERE, BRUSSELS)})


def _other_certificate(a: Home, b: Home) -> bool:
    """Each states a certificate and they share none; one typed with a digit too many or too few
    may be the other's, and says nothing."""
    return bool(a.certificates and b.certificates and not a.certificates & b.certificates
                and all(_WELL_FORMED.fullmatch(c) for c in a.certificates | b.certificates))


def two_homes(a: Home, b: Home) -> str:
    """Name the fact that distinguishes the homes, or return "" if none does.
    Flats in one project can share all the renders even when their layouts differ."""
    if a.kwh and b.kwh and not a.kwh & b.kwh:
        return ENERGY
    if _other_certificate(a, b):
        return "another certificate"
    if a.bedrooms is not None and b.bedrooms is not None and a.bedrooms != b.bedrooms:
        return ROOMS
    if a.living_m2 and b.living_m2 and _apart(a.living_m2, b.living_m2) > APART_BEYOND["living_m2"]:
        return "living area apart"
    return ""


def _two_under_one_box(a: Home, b: Home) -> bool:
    """Two rows at one address with one box that are not one flat all the same: living areas far
    apart, and the price, the bedrooms or the energy use another too. One of them alone is a slip or
    a price cut. Together they suggest that the ads give two flats the same box."""
    if not (a.living_m2 and b.living_m2 and _apart(a.living_m2, b.living_m2) > APART_BEYOND["living_m2"]):
        return False
    return bool((a.price and b.price and _apart(a.price, b.price) > APART_BEYOND["price"])
                or (a.bedrooms is not None and b.bedrooms is not None and a.bedrooms != b.bedrooms)
                or (a.kwh and b.kwh and not a.kwh & b.kwh))


def two_flats(a: Home, b: Home) -> str:
    """Why two ads of one home look like two flats, in a word; "" when they do not: two boxes of one
    building, or facts that no one flat has."""
    if a.key and b.key:
        x, y = _parts_of(a.key), _parts_of(b.key)
        if (x.street, x.number) == (y.street, y.number) and _names_a_flat(a.key) and _names_a_flat(b.key) and _plain(x.box) != _plain(y.box):
            return "two boxes"
    return "two sizes" if _two_under_one_box(a, b) else ""


def _one_set(a: Home, b: Home) -> str | None:
    """What one set of photos says of the pair (`_where`); None when the ads show none, or may not say. "ask"
    where they may be two flats all the same: one portal shows both now at two prices (two studios of one project),
    or shows two studios, whatever their price; they are rooms, and a student building has one set of photos for
    all of its; or the energy use differs."""
    if not a.photos or not b.photos or not photos_asked(a, b) or not any(one_set_of_photos(x, y) for x in a.photos for y in b.photos):
        return None
    prices = a.price and b.price and a.price != b.price and not (a.certificates & b.certificates or a.brussels & b.brussels)
    two = a.portals & b.portals and (prices or _a_room(a, STUDIO_M2) and _a_room(b, STUDIO_M2)) or _a_room(a) or _a_room(b) or a.two_prices or b.two_prices
    return "ask" if two or (a.kwh and b.kwh and not a.kwh & b.kwh) else _where(a, b)


def _by_photos_too(a: Home, b: Home, rule: str) -> tuple[str, str]:
    """Check a match by facts or Brussels certificate against the photos. Two flats may share
    a facade, so look for half a set. Leave the pair open while photos are unread or the sets
    differ too much. If either ad has too few photos to compare, rely on `rule` alone."""
    if any(half_a_set(x, y) for x in a.photos for y in b.photos):
        return SAME, PHOTOS
    if a.unread or b.unread:
        return UNSURE, rule
    compared = all(any(len(p) >= PHOTOS_SHARED for p in h.photos) for h in (a, b))
    return (UNSURE, SAME_FACTS if rule == ONE_EACH else rule) if compared else (SAME, rule)


def _by_facts(a: Home, b: Home, energy: bool = True) -> tuple[str, str] | None:
    """Check an exact match on separate portals (`one_each`) against the photos (`_by_photos_too`).
    In a new building several flats can have the same price and size. Require a whole set there,
    and leave the pair open if either address is hidden. A project can use the same pictures
    at different house numbers."""
    if not one_each(a, b, energy):
        return None
    if a.new_build or b.new_build:
        return (SAME if a.key and b.key else UNSURE, ONE_EACH) if _one_set(a, b) == "one" else None
    return _by_photos_too(a, b, ONE_EACH)


def _identical(a: Home, b: Home) -> bool:
    """The same price, living area, bedrooms and energy use to the last digit, all four stated, where
    the photos may be asked at all."""
    return bool(a.kwh & b.kwh and a.price == b.price and a.living_m2 == b.living_m2
                and a.bedrooms is not None and a.bedrooms == b.bedrooms and photos_asked(a, b))


def _asked(a: Home, b: Home, question: str) -> tuple[str, str]:
    """A question of two rows at one address or in one place, settled where the facts or the photos can: one
    home by facts the same to the digit with one ad a portal (`one_each`), by one set of photos, or by one Brussels
    certificate; two by a fact that differs, unless the photos or the certificate say otherwise; else the question."""
    if said := _by_facts(a, b, energy=False) if a.key and b.key else None:
        return said
    photos = None if a.new_build or b.new_build else _one_set(a, b)
    if photos == "one":
        return SAME, PHOTOS
    if _one_brussels(a, b) and not a.portals & b.portals:
        return _by_photos_too(a, b, BRUSSELS) if a.price == b.price else (UNSURE, BRUSSELS)
    if rule := two_homes(a, b):
        if photos == "ask" and rule == ENERGY:
            return UNSURE, TWO_ENERGIES
        return (UNSURE, BRUSSELS) if a.brussels & b.brussels and not contradicts(a, b) else (DIFFERENT, rule)
    return UNSURE, question


@dataclass(frozen=True)
class _Key:
    code: str
    street: str
    number: str
    box: str


@lru_cache(maxsize=50_000)
def _parts_of(key: str) -> _Key:
    return _Key(*key.split("|"))


def _plain(box: str) -> str:
    """A box without the b grown onto it: b9 is 9 (the register has number 70 box 9 for an ad's
    "70 b9"). Not so in the key, since a block B may number its flats too: the pair is asked."""
    return re.sub(r"^b(?=\d+$)", "", box)


def plain_box(key: str) -> str:
    """The box of an address key, without a b grown onto it."""
    return _plain(_parts_of(key).box)


def _meet(x: _Key, y: _Key) -> bool:
    """Two keys of one street that may be one address written two ways: one number, and one box or a box
    on one side only; a letter in the number here and in the box there (22L and 22 box L, 1A box 402 and
    1 box A402); two house numbers here, a number and a box there (12-14 and 12 box 14)."""
    if x.number == y.number:
        return not x.box or not y.box or _plain(x.box) == _plain(y.box)
    first = [re.search(r"[0-9]+", k.number).group() for k in (x, y)]        # a key has a digit in its number, wherever ("a12")
    if first[0] != first[1]:
        return False
    fused = [re.sub(r"[^0-9a-z]", "", k.number + k.box) for k in (x, y)]
    if fused[0] == fused[1] and re.search(r"[a-z]", fused[0]) and "-" not in x.number + y.number:
        return True
    return (not x.box and x.number == f"{y.number}-{y.box}") or (not y.box and y.number == f"{x.number}-{x.box}")


def _one_of(x: _Key, y: _Key) -> bool:
    """Two keys of one street of which one is a building with several numbers and the other one of
    those numbers (15-17 and 15), no two boxes on them: the photos may say one home; nothing asks."""
    return (x.number in y.number.split("-") or y.number in x.number.split("-")) and x.number != y.number and not (x.box and y.box and _plain(x.box) != _plain(y.box))


# As a key spells it, accents and spaces gone: "1er étage" is 1ertage, "2ème" 2me. "2e" may be flat E of the second floor: asked too.
_FLOOR = re.compile(r"rez.*|rdc.*|gelijkvloers.*|glv|dernier.*|\d{1,2}(?:er|me|eme|ieme|ste|de|st|nd|rd|th|e)(?:e?tage|etg|verd.*|floor)?")


def _names_a_flat(key: str) -> bool:
    """An address down to one flat. A floor where the box goes ("433 - 6ème", "12 rez") names its floor:
    two flats on it have one address, and are asked about as two without a box are."""
    box = _parts_of(key).box
    return bool(box) and not _FLOOR.fullmatch(box)


def _building(key: str) -> str:
    return key.rsplit("|", 1)[0]


def _has_box(key: str) -> bool:
    return not key.endswith("|")


def compare(a: Home, b: Home) -> tuple[str, str]:
    """Are these one home: SAME, DIFFERENT or UNSURE, and the rule that said so."""
    one_certificate = bool(a.certificates & b.certificates)
    if a.key and b.key and a.key != b.key:
        x, y = _parts_of(a.key), _parts_of(b.key)
        if x.code != y.code and (x.street, x.number) == (y.street, y.number):
            # The same street and number under two postcodes. Portals write a town's main postcode for
            # all of it (2800 for a street the register has in 2801), and one street name also exists
            # in two towns. With the pins close, the pair is judged as if under one postcode, and is
            # one home only when the ads show one set of photos; otherwise it is another address.
            gap = _metres(a, b)
            if gap is not None and gap <= ONE_PLACE_M:
                answer, rule = compare(a, replace(b, key="|".join([x.code, *b.key.split("|")[1:]])))
                if answer == DIFFERENT:
                    return DIFFERENT, rule
                if answer == SAME and (rule != "address" or (_names_a_flat(a.key) and not two_homes(a, b)) or one_each(a, b)):
                    return SAME, rule                 # agencies post one home under two postcodes to be found in both
                return (SAME, PHOTOS) if _one_set(a, b) == "one" else (UNSURE, OTHER_POSTCODE)
            return (UNSURE, ONE_CERTIFICATE) if one_certificate else (DIFFERENT, OTHER_ADDRESS)
        apart = contradicts(a, b)
        if not (x.code == y.code and x.street == y.street and _meet(x, y)):
            # Two known addresses that differ. No likeness of the facts makes them one home. One set
            # of photos does where the addresses may be one, a street under two names, and else asks
            # (`_where`); so does the same certificate on both: one of the two addresses is wrong.
            photos = _one_set(a, b)
            if photos == "one":
                return SAME, PHOTOS
            if one_certificate:
                return UNSURE, ONE_CERTIFICATE
            if photos == "ask":
                return UNSURE, PHOTOS_ELSEWHERE
            boxes = x.box and y.box and _plain(x.box) != _plain(y.box)
            gap = _metres(a, b)
            if x.number == y.number and gap is not None and gap <= SPELT_M and not boxes and (said := _by_facts(a, b)):
                return said                           # one number on a street with two names, one in each language
            return (UNSURE, ONE_EACH_ELSEWHERE) if x.code == y.code and not boxes and one_each(a, b) else (DIFFERENT, OTHER_ADDRESS)
        # One row names the flat, the other only the building, or both the same one in two ways.
        if one_certificate:
            return (UNSURE, "same certificate, different facts") if apart else (SAME, "certificate")
        # Flats in one building mirror each other: facts that agree are not proof.
        if apart:
            if _one_set(a, b) == "one":
                return SAME, PHOTOS
            return (UNSURE, BRUSSELS) if _one_brussels(a, b) else (DIFFERENT, ANOTHER_FLAT)
        return _asked(a, b, "same building")
    apart = contradicts(a, b)
    if a.key and b.key:
        if _names_a_flat(a.key):
            return (UNSURE, OTHER_FACTS) if _two_under_one_box(a, b) else (SAME, "address")
        if apart:                                   # several homes sold at one house number
            if one_certificate:
                return UNSURE, "same certificate, different facts"
            if _one_set(a, b) == "one":
                return SAME, PHOTOS
            return (DIFFERENT, rule) if (rule := two_homes(a, b)) else (UNSURE, OTHER_FACTS)
        if one_certificate:
            return SAME, "certificate"
        if a.type == b.type == "house":
            return SAME, "address"
        return _asked(a, b, "same address, no box")   # flats of one building listed without their box
    metres = _metres(a, b)
    if one_certificate:
        if apart:
            return UNSURE, "same certificate, different facts"
        if metres is not None and metres > CERTIFICATE_M:
            return UNSURE, "same certificate, far apart"
        return SAME, "certificate"
    if a.postcode and a.postcode == b.postcode and (said := _by_facts(a, b)):
        return said
    if metres is not None and metres <= NEAR_M:
        if agrees(a, b) and a.type == b.type == "house":
            return SAME, "place and facts"
        if not apart:
            return _asked(a, b, "same place")
    # No address settles it: the ads may show one set of photos. Two agencies photograph one home
    # twice: with every photo compared and none the same, identical facts are a person's to weigh.
    photos = _one_set(a, b)
    if photos == "one":
        return SAME, PHOTOS
    if a.postcode and a.postcode == b.postcode and _one_brussels(a, b) and not (a.new_build or b.new_build):
        return (UNSURE, BRUSSELS) if a.portals & b.portals or a.price != b.price else _by_photos_too(a, b, BRUSSELS)
    if photos == "ask":
        return UNSURE, TWO_PRICES
    return (UNSURE, SAME_FACTS) if a.photos and b.photos and _identical(a, b) else (DIFFERENT, "")


@dataclass(frozen=True)
class Merge:
    source: str        # the row that goes
    into: str          # the home that stays
    rule: str


@dataclass(frozen=True)
class Candidate:
    a: str
    b: str
    reason: str


@dataclass
class Plan:
    merges: list[Merge]
    candidates: list[Candidate]


HE_SAID = "you said so"
PHOTOS = "photos"
PHOTOS_ELSEWHERE = "one set of photos, different address"
SAME_FACTS = "same facts, other photos"


def _groups(homes: list[Home], same: Iterable[tuple[str, str]]) -> dict[str, str]:
    """Each home's group: the homes `same` joins, named by one of them."""
    group = {h.id: h.id for h in homes}

    def top(x: str) -> str:
        while group[x] != x:
            group[x] = group[group[x]]
            x = group[x]
        return x

    for a, b in same:
        group[top(b)] = top(a)
    return {h.id: top(h.id) for h in homes}


def _doubted(group: Mapping[str, str], same: Mapping[tuple[str, str], str]) -> set[str]:
    """The groups that hold a pair the rules did not call the same: known to differ, or unsure."""
    members: dict[str, list[str]] = defaultdict(list)
    for i in sorted(group):
        members[group[i]].append(i)
    return {top for top, ids in members.items() if any((a, b) not in same for n, a in enumerate(ids) for b in ids[n + 1:])}


def plan(homes: Iterable[Home], clicks: Mapping[str, int], first_seen: Mapping[str, int],
         decided: Mapping[tuple[str, str], str] | None = None) -> Plan:
    """Which of the homes already stored are one home.

    What a person said about a pair (`decided`: "same" or "different") stands over every rule. A group
    is merged only when nothing in it is in doubt: no two of its rows known to differ, none the
    rules are unsure of. No rule merges away a home with an answer when another
    in the group has one as well: that is a question for a person. The home with an answer stays, else the one
    seen first. A question about a row that is merged is asked about the home it became.

    Photos make a question only of two known addresses (`compare`). A pair one only by its photos is
    left as the rules made it without them (two homes, or the question it was) when both have an answer, and so is every
    such pair of a group that is in doubt: what the rules make of the rest is what they made of it
    before photos were read. So is, before them, a pair one by its facts and its portals alone (`one_each`). A
    pair one by both, with an answer on each, is a question.

    Two homes at one address in two slots are two homes: the load put the second in the next
    slot because no rule made it the first, and asked about the pair then, or a person parted them
    (house/part.py). Two things make them one all the same: one set of photos, read since, and an
    address down to the box with one living area; where the areas differ and no hard fact does, it is a
    question. A home whose address was read anew brings no slot (None): it may have stood in
    slot 1 of a street that is none."""
    homes = sorted(homes, key=lambda h: h.id)
    said = {tuple(sorted(pair)): answer for pair, answer in (decided or {}).items()}
    same: dict[tuple[str, str], str] = {}
    unsure: dict[tuple[str, str], str] = {}        # a pair in neither is two homes: nearly all of them are, so they are not kept

    def rules(a: Home, b: Home) -> tuple[str, str]:
        answer, rule = compare(a, b)
        if a.key and a.key == b.key and None not in (a.slot, b.slot) and a.slot != b.slot and (answer, rule) not in ((SAME, r) for r in (PHOTOS, ONE_EACH, BRUSSELS)):
            if answer != SAME or not _names_a_flat(a.key) or two_homes(a, b):
                return DIFFERENT, "stated as another home at the address"
            if not a.living_m2 or a.living_m2 != b.living_m2:       # a price alone never says two: one home is relisted cheaper
                return UNSURE, OTHER_FACTS
        return answer, rule

    for i, a in enumerate(homes):
        for b in homes[i + 1:]:
            his = said.get((a.id, b.id))
            if his == SAME:
                answer, rule = SAME, HE_SAID
            elif his == DIFFERENT:
                answer, rule = DIFFERENT, HE_SAID
            else:
                answer, rule = rules(a, b)
            if answer == SAME:
                same[(a.id, b.id)] = rule
            elif answer == UNSURE:
                unsure[(a.id, b.id)] = rule

    by_id = {h.id: h for h in homes}

    def two(pair: tuple[str, str]) -> None:       # as the rules made it without its photos and the portals that show it
        del same[pair]
        answer, rule = rules(*(replace(by_id[i], photos=(), portals=frozenset()) for i in pair))
        if answer == UNSURE or ((answer, rule) == (DIFFERENT, "") and one_each(by_id[pair[0]], by_id[pair[1]])):    # no address: nobody asked of it yet
            unsure[pair] = rule or f"{ONE_EACH}, in a group that is not settled"
        elif answer == SAME:
            same[pair] = rule

    for pair in [p for p, rule in same.items() if rule == PHOTOS and clicks.get(p[0]) and clicks.get(p[1]) and not one_each(by_id[p[0]], by_id[p[1]])]:
        two(pair)
    group = _groups(homes, same)
    doubted = _doubted(group, same)
    for weaker in (ONE_EACH, PHOTOS):              # twin flats: the facts are one for all their ads, the photos are not
        while gone := [p for p, rule in same.items() if rule == weaker and group[p[0]] in doubted]:
            for pair in gone:
                two(pair)
            group = _groups(homes, same)
            doubted = _doubted(group, same)

    members: dict[str, list[str]] = {}
    for h in homes:
        members.setdefault(group[h.id], []).append(h.id)

    merges: list[Merge] = []
    questions: dict[tuple[str, str], str] = dict(unsure)
    for top, ids in members.items():
        if len(ids) < 2:
            continue
        inside = set(ids)
        edges = {pair: rule for pair, rule in same.items() if pair[0] in inside}
        if top in doubted:
            questions.update({pair: f"{rule}, in a group that is not settled" for pair, rule in edges.items() if rule != HE_SAID})
            continue
        answered = [i for i in ids if clicks.get(i)]
        if any(said.get((x, y)) != SAME for n, x in enumerate(answered) for y in answered[n + 1:]):
            questions.update({pair: f"{rule}, and you answered on both" for pair, rule in edges.items()
                              if rule != HE_SAID and clicks.get(pair[0]) and clicks.get(pair[1])})
            continue
        stays = min(ids, key=lambda i: (-clicks.get(i, 0), first_seen.get(i) or math.inf, i))
        for i in ids:
            if i != stays:
                rule = same.get((min(i, stays), max(i, stays))) or next(r for (a, b), r in same.items() if i in (a, b))
                merges.append(Merge(i, stays, rule))

    became = {m.source: m.into for m in merges}
    asked: dict[tuple[str, str], str] = {}
    for (a, b), reason in sorted(questions.items()):
        pair = tuple(sorted((became.get(a, a), became.get(b, b))))
        if pair[0] != pair[1] and pair not in said:
            asked.setdefault(pair, reason)
    return Plan(sorted(merges, key=lambda m: (m.into, m.source)), [Candidate(a, b, reason) for (a, b), reason in sorted(asked.items())])


_RULES = ("address", "certificate", "building and facts", "place and facts", PHOTOS)


@dataclass
class Placement:
    home: str | None                  # the home this listing belongs to; None for a new home
    rule: str
    slot: int = 0                     # for a new home: its place among the homes at its address
    candidates: list[Candidate] = field(default_factory=list)


def place(new: Home, homes: Iterable[Home]) -> Placement:
    """The home a listing belongs to. When it is a new home at an address another home holds,
    `slot` is the next free one: a second home at an address is stated, never an accident. When
    it fits several homes that are stated to be different homes at one address, it is given to
    none of them: which one is a question. Nor is it given to a home by its facts or a Brussels certificate alone:
    the step after the load says, with the photos read (`dedupe --run`). What the load joins is joined for good, and
    its photos are never compared."""
    homes = list(homes)
    same: list[tuple[int, str, str]] = []
    candidates: list[Candidate] = []
    for h in homes:
        answer, rule = compare(new, h)
        if answer == SAME and rule not in _RULES:
            # At one address the two get two slots, and `plan` asks nothing of those: the question they always were. Any
            # other pair the step after the load joins or asks about, once their photos are read.
            if new.key and h.key == new.key:
                candidates.append(Candidate(h.id, new.id, "same address, no box"))
        elif answer == SAME:
            same.append((_RULES.index(rule), h.id, rule))
        elif answer == UNSURE:
            candidates.append(Candidate(h.id, new.id, rule))
    taken = {h.slot for h in homes if new.key and h.key == new.key}
    slot = next(n for n in range(len(taken) + 1) if n not in taken)
    by_id = {h.id: h for h in homes}
    fits = [by_id[home_id] for _, home_id, _ in same]
    if any(x.key and x.key == y.key and x.slot != y.slot for n, x in enumerate(fits) for y in fits[n + 1:]):
        return Placement(None, "", slot, [Candidate(h.id, new.id, "one of several homes at this address") for h in fits] + candidates)
    if same:
        _, home_id, rule = min(same)
        return Placement(home_id, rule)
    return Placement(None, "", slot, candidates)
