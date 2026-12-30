"""Grades your own property listings with an AI model and ranks them: opportunity, maybe or no, a score out of 100, what decides it and what to ask the agent.

    open-house rank listings.json --must "Two bedrooms" --must "At most €350,000 with everything we have to buy" --prefer "Outside space"

    from house.grade import rank

    for home in rank(listings, must=["Two bedrooms"], prefer=["Outside space"]):
        print(home.score, home.verdict, home.name, home.why)

A listing is a dict with the fields you have, whatever they are called: the model gets each as `name: value`. A few names mean something here:

    home, name, title, address, url     the first of these that is there is the home's name (NAMES)
    ads                                 a list with several ads of this one home, each a text or a dict, the one you ask about first
    id                                  comes back with the answer, and isn't sent
    country                             picks the skill's notes on buying or renting there. Without it the home gets none
    price, asking_price, vraagprijs …   what the home costs (PRICES), for the sum with what has to be bought along with it (house/ads.py). `currency`, if you have it, says in what

The question is the prompt of the skill, plugins/open-house/skills/open-house/prompt.md, word for word, with the notes on buying or renting in the home's country where there are any. The model
reads words only: links to photos stay out. It gets no tools, and what it answers is printed without the signs that steer a terminal. docs/parts.md says the rest. It needs Python alone."""

from __future__ import annotations

import argparse
import csv
import hashlib
import html
import io
import json
import math
import os
import re
import shutil
import sys
import tempfile
import textwrap
import threading
import unicodedata
from collections import Counter
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from concurrent.futures import CancelledError, ThreadPoolExecutor, as_completed
from contextlib import contextmanager, nullcontext, suppress
from dataclasses import asdict, dataclass, field, replace
from datetime import date
from itertools import chain
from pathlib import Path
from typing import BinaryIO, NamedTuple
from urllib.parse import unquote

from house import ask as asking
from house import countries
from house.ads import cost
from house.ask import HOME, Refused, clean, plain

HERE = Path(__file__).resolve().parent
# The prompt and the notes have one place, the skill. The wheel takes them from there (pyproject.toml), and then they lie beside this file.
SKILL = next((at for at in (HERE / "skill", HERE.parent / "plugins" / "open-house" / "skills" / "open-house") if (at / "prompt.md").is_file()), HERE / "skill")
BLANK, MARK = re.compile(r"\{\{(\w+)\}\}"), re.compile(r"<(?=/?(?:what_we_want|notes|home|ads|photos)>)", re.I)
NAMES = ("home", "name", "title", "address", "naam", "titel", "adres", "nom", "titre", "adresse", "url")
PRICES = ("price", "askingprice", "saleprice", "listprice", "priceeur", "vraagprijs", "prijs", "verkoopprijs", "koopprijs", "prix", "prixdevente", "preis", "kaufpreis", "precio", "prezzo")
CURRENCIES = ("currency", "pricecurrency", "currencycode", "valuta", "munt", "devise", "monnaie", "wahrung", "waehrung", "moneda")
COUNTRIES = ("country", "countrycode", "addresscountry", "pays", "pais", "paese", "landcode", "ulke")
NOTHING = frozenset("n/a nan nat none null unknown onbekend inconnu unbekannt".split())      # what such a field holds when it says nothing, beside a zero and signs
TEXTS = ("text", "description", "words", "body", "beschrijving", "omschrijving", "tekst", "texte", "beschreibung", "descripcion", "descrizione", "descricao")
ADDRESSES = ("address", "adres", "adresse", "location", "propertyaddress")
PICTURES = re.compile(r"photo|image|picture|foto|\bimg|thumbnail|bild|afbeelding|gallery|media", re.I)
LINK = re.compile(r"(?:\b[a-z][\w+.-]*:)?//\S+|\bwww\.\S+|\b(?:[\w-]+\.)+[a-z]{2,63}(?::\d+)?/\S*|data:image/\S+", re.I)
PICTURE = re.compile(r"(?:https?:)?//\S+\.(?:jpe?g|png|webp|gif|avif|heic)(?:[?#]\S*)?|data:image/\S+", re.I)
# What a list of homes is called, in JSON that people and sites write. And what one home has several of.
LISTS = frozenset("listings homes houses flats apartments results searchresults hits woningen huizen panden appartementen resultaten zoekresultaten annonces biens logements appartements maisons "
                  "resultats immobilien wohnungen ergebnisse inmuebles viviendas pisos resultados immobili annunci risultati".split())
PARTS = re.compile(r"room|kamer|pi[eè]ce|zimmer|video|plan|floor|verdiep|feature|amenit|kenmerk|equip|document|file|agent|makelaar|seller|broker|contact|histor|price|prijs|visit"
                   r"|tag|school|near|similar|related|recommend|address|adres|locat|region|energ|cost|detail", re.I)
# What a link has in it that opens something for whoever holds it, by the name of the value or by the look of it.
SECRET = re.compile(r"sig|token|secret|credential|passw|session|hmac|jwt|auth|api.?key|access.?key|(?:^|[^a-z])(?:key|sid|pwd|pass|code|hash|policy|expires?|s|se|sp|sv)$", re.I)
MIXED = re.compile(r"(?=\D*\d)(?=[^a-z]*[a-z])[\w%+/=.~:-]{20,}", re.I)
ORDER = tuple(asking.VERDICTS)
# What one home took, at list price and in seconds: docs/any-ai.md, on questions of so many characters.
MEASURED, LONG = {"claude-opus-5-6": (0.032, 8), "claude-sonnet-5-6": (0.016, 11), "claude-haiku-5-5": (0.003, 22)}, 7_200
# How many characters go in a token, and how many tokens an answer takes. Claude Sonnet 5.6 counted 2.1 characters of our questions to a token and wrote 1,100 to 1,600 tokens, thinking and all.
# Others count up to 4, answer without thinking, or think for longer (docs/any-ai.md).
A_TOKEN, WRITES = (4, 2), (500, 5_000)
NOT_THERE = f" How to install it: https://code.claude.com/docs/en/setup. How to ask another model: {HOME}/blob/main/docs/any-ai.md"


@dataclass(frozen=True)
class Home:
    """One listing with its answer."""
    row: int                    # which listing it was, counted from 1
    id: object                  # its own `id`, if it has one
    name: str
    verdict: str | None = None  # "opportunity", "maybe" or "no". None: there is no answer, and `fault` says why
    score: int | None = None    # out of 100
    why: str = ""               # what decides it, in the model's words
    ask: list[str] = field(default_factory=list)        # what isn't known yet and would change the verdict
    to_pay: int | None = None   # in euros, with what has to be bought along with it. Our code reads it in the ad, and None means that it can't tell
    must_buy: list[str] = field(default_factory=list)   # what that is: "the parking space for €19,000"
    answer: str = ""            # the whole answer, in Markdown
    fault: str = ""             # why there is no verdict
    model: str = ""
    asked: str = ""             # the day of the answer


class Question(NamedTuple):
    row: int
    listing: Mapping
    name: str
    text: str                   # what the model gets
    key: str                    # the same for the same question to the same model, on whatever day


# ------------------------------------------------------------ a listing, as the model gets it

def _called(name: object) -> str:
    """A field's name without what people write differently: "Asking price (€)" is askingprice."""
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", str(name)).lower())


TAG, ENDS = re.compile(r"<(script|style)\b.*?</\1\s*>|</?(?:a|article|aside|b|blockquote|br|button|div|dd|dl|dt|em|figcaption|figure|font|footer|h[1-6]|header|hr|i|iframe|img|label|li|main|nav|ol|p|picture|section|small|source|span|strong|svg|table|tbody|td|th|thead|tr|u|ul|video)\b[^<>]*>", re.I | re.S), re.compile(r"<br\b[^<>]*>|</(?:div|h[1-6]|li|p|tr)>", re.I)


def _decoded(word: str) -> str:
    for _ in range(5):
        if "%" not in word:
            break
        word = unquote(word)            # "%2573ig" is "sig"
    return word


def _signed(word: str) -> bool:
    """Whether a word is a link that looks signed: with a name and a password in it, with a value that is called a key, a token or the like, or with one that is as long and as mixed as those are."""
    word = _decoded(word)
    way, *values = re.split(r"[?#&;]", word)
    if "//" not in way and not re.search(r"\?\S*=", word):
        return False
    host, *folders = way.partition("//")[2].split("/")
    return "@" in host or any("-" not in f and MIXED.fullmatch(f) for f in folders) or any(v and SECRET.search(name) or MIXED.fullmatch(v) for name, _, v in (v.partition("=") for v in values))


def _kept(word: str) -> str:
    """Leave out photos and signed links. Even a short key can go by any name in a query or a fragment."""
    if not LINK.search(_decoded(word)):
        return word
    if _signed(word):
        return ""
    word = PICTURE.sub("", word)
    if re.fullmatch(r"[^?#%]+\?page=\d+", word):
        return word
    return re.split(r"[?#]|%(?:25)*(?:3f|23)", word, maxsplit=1, flags=re.I)[0]


def _words(text: str) -> str:
    """A text as it is read, also where it came as HTML."""
    if TAG.search(text):
        text = re.sub(r"[ \t]*\n[ \t\n]*", "\n", TAG.sub(" ", ENDS.sub("\n", text)))
    text = re.sub(r"&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z]\w*);", lambda m: html.unescape(m[0]), text, flags=re.I).strip()
    if "//" in text or any(c in text for c in "?#%"):
        text = re.sub(r"\S+", lambda m: _kept(m[0]), text).strip()
    return text.encode("utf-8", "replace").decode("utf-8")          # half a sign is left where a text was cut in the middle of an emoji


def _said(value: object) -> str:
    """A field's value in words. Nothing, where there is nothing in it."""
    if value is None or isinstance(value, float) and not math.isfinite(value):
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, Mapping):
        return "; ".join(f"{k}: {said}" for k, said in _fields(value).items())
    if isinstance(value, (list, tuple, set)):
        return "; ".join(said for v in value if not (isinstance(v, str) and PICTURE.fullmatch(v.strip())) and (said := _said(v)))
    return _words(str(value))


def _leaves(value: object) -> list[str]:
    if isinstance(value, (Mapping, list, tuple)):
        return [leaf for v in (value.values() if isinstance(value, Mapping) else value) for leaf in _leaves(v)]
    return [str(value)] if value not in (None, "") else []


def _is_pictures(name: object, value: object) -> bool:
    """Links to photos, which this can't open."""
    leaves = [[word for word in re.split(r"[\s,;|\[\]{}\"'<>]+", leaf) if word] for leaf in _leaves(value)]          # a cell of a CSV file can hold several, also as a list
    return bool(leaves) and (all(words and all(map(PICTURE.fullmatch, words)) for words in leaves) or bool(PICTURES.search(str(name))) and any(words and all(map(LINK.fullmatch, words)) for words in leaves))


def _fields(listing: Mapping) -> dict[str, str]:
    """What is in a listing, or in an object in it, but for its number, its photos and what is empty."""
    return {" ".join(_words(str(k)).split()): said for k, v in listing.items() if _called(k) != "id" and not _is_pictures(k, v) and (said := _said(v))}


def _lines(fields: Mapping[str, str]) -> str:
    """The boxes of an ad, and then its longer texts."""
    short = [f"{k}: {v}" for k, v in fields.items() if len(v) <= 200 and "\n" not in v]
    return "\n\n".join(["\n".join(short)] * bool(short) + [f"{k}: {v}" for k, v in fields.items() if len(v) > 200 or "\n" in v])


def _ads(listing: Mapping) -> list[Mapping]:
    """The ads of a home, the one that is asked about first."""
    its = listing.get("ads")
    ads = [ad if isinstance(ad, Mapping) else {"text": ad} for ad in its if ad] if isinstance(its, (list, tuple)) else []
    return ads or [listing]


def _find(listing: Mapping, names: Sequence[str]) -> tuple[str, object]:
    """The first of these fields that has something in it, by its own name, in the listing or in its first ad."""
    for fields in (listing, _ads(listing)[0]):
        called = {_called(k): k for k in reversed(list(fields)) if _said(fields[k])}
        for name in names:
            if name in called:
                return str(called[name]), fields[called[name]]
    return "", None


def _name(listing: Mapping) -> str:
    value = _find(listing, NAMES)[1]
    return ", ".join(_fields(value).values()) if isinstance(value, Mapping) else _said(value)


def filled(today: str, wishes: str, home: str, ads: str, notes: str = "") -> str:
    """The prompt with its blanks filled in. What a seller wrote can't close the place it stands in."""
    its = {"TODAY": today, "WISHES": wishes, "NOTES": notes.strip() or "We have none on this place.", "HOME": MARK.sub("‹", home), "ADS": MARK.sub("‹", ads), "PHOTOS": "We were not given any photos."}
    return BLANK.sub(lambda m: its[m[1]], (SKILL / "prompt.md").read_text(encoding="utf-8"))


def message(listing: Mapping, wishes: str, notes: str = "", today: str = "") -> str:
    """What the model gets about one listing."""
    ads, name = _ads(listing), _name(listing)
    more = {k: v for k, v in _fields({k: v for k, v in listing.items() if k != "ads"}).items() if v != name} if ads != [listing] else {}
    words = "\n\n---\n\n".join(f"Ad {n}\n\n{_lines(_fields(ad))}" for n, ad in enumerate(ads, 1))
    return filled(today, wishes.strip(), "\n".join(filter(None, [name, _lines(more)])) or "We know no more than the ads say.", words, notes)


def wanted(must: Iterable[str] | str = (), prefer: Iterable[str] | str = ()) -> str:
    """Limits and hopes as the text of the wishes."""
    its = [(head, [w.strip() for w in ([said] if isinstance(said, str) else said or ()) if w.strip()]) for head, said in (("What it must have:", must), ("What we would like:", prefer))]
    return "\n\n".join(f"{head}\n" + "\n".join(f"- {w}" for w in words) for head, words in its if words)


def notes_on() -> dict[str, Path]:
    """The files in the skill's notes/, each by the two letters of its country."""
    return {code: at for at in sorted((SKILL / "notes").glob("*.md")) if (code := countries.country(at.stem))}


def _the(code: str) -> str:
    name = countries.NAMES[code]
    return "the " * name.startswith(("United ", "Netherlands")) + name


def _named(value: object) -> str:
    """What a field for the country holds: a word, or, as pages write it for search engines, an object with a name or a code. "" if it says nothing. An object that has neither says something else."""
    if isinstance(value, Mapping):
        its = [_named(value.get(k)) for k in ("code", "name")]
        return next(filter(countries.country, its), "") or next(filter(None, its), "") or str(dict(value)) * any(map(_named, _leaves(value)))
    if isinstance(value, (list, tuple)):
        return ", ".join(dict.fromkeys(filter(None, map(_named, value))))
    said = str(value).strip()
    return said if re.search(r"[^\W0_]", said) and said.lower() not in NOTHING else ""


def _says(listing: Mapping) -> str:
    """What stands in the field for the country: the listing's own, or that of an address which is an object, or an ad's. "" if there is none, or an empty one."""
    for fields in (listing, *_ads(listing)):
        its = [(called, _named(v)) for at in (fields, *(v for k, v in fields.items() if _called(k) in ADDRESSES and isinstance(v, Mapping))) for k, v in at.items() if (called := _called(k)) in (*COUNTRIES, "land")]
        # "land" is a country in Dutch and German, and a plot in English: a name or a code counts there. "No" is no country, and "NO" is Norway.
        for said in (*(v for called, v in its if called != "land"), *(v for called, v in its if called == "land" and countries.country(v) and (v == "NO" or countries.spelling(v) != "no"))):
            if said:
                return said
    return ""


def country(listing: Mapping) -> str | None:
    """The country that a listing says it is in, by its two letters: "" if what it says is no country, None if it says nothing.

    Nothing is guessed from an address, a town, a postcode, a price or a link: the rules of a wrong country are worse than none."""
    said = _says(listing)
    return countries.country(said) if said else None


# ------------------------------------------------------------ what has to be paid

EURO, OTHER = re.compile(r"€|\beuros?\b|\beur\b", re.I), re.compile(r"[$£¥₺₽₹₴]|\b(?:USD|GBP|CHF|CAD|AUD|NOK|SEK|DKK|PLN|CZK|HUF|RON|TRY|kr|zł)\b")
AMOUNT = re.compile(r"(?<![\d.,])(\d{1,3}(?:[.,'’ \u00a0\u202f]\d{3})+|\d{4,})(?:[.,]\d{1,2}|[.,]-+)?(?![\d])(?!\s?(?:k|m|mio|mln|miljoen|millions?)\b(?!\.))(?!\s*(?:€|euros?|eur)?\s*(?:/|per\b|par\b))", re.I)
READS = {"Dutch": "het een van met voor niet zijn bij ook wordt aan naar op te uit", "French": "le les du et une avec est pour dans au sur", "English": "the and with of is to for has on you",
         "German": "der die das und mit ist im für ein eine zum auf", "Spanish": "el los las y con del una por muy se su", "Italian": "il di e con della nel un gli ed che sono", "Portuguese": "o os as e com em uma do da para"}
# Words and signs of a price that isn't one amount: "from €350,000", "€350,000–400k", "€350,000+".
OPEN = re.compile(r"\d|[+–—~]|\b(?:from|over|between|up to|vanaf|v\.a|tussen|tot|à partir|dès|entre|jusqu|ab|zwischen|bis|desde|hasta|da|fino)\b", re.I)
NUMBER = re.compile(r"(?<![\d.,])(\d{1,3}(?:[.,'’ \u00a0\u202f]\d{3})+|\d+(?:[.,]\d+)?)(\s?k\b)?(?!\s?(?:m²|m2|sqm|kwh|km)\b)", re.I)
MONEY = r"\s*(?:€|euros?\b|eur\b)"
# What stands before an amount that isn't the only one, and what stands after it: "from €19,000", "€19,000–€25,000", "€19,000+", "€19,000 or more".
BEGIN = r"from|starting(?: at| from)?|(?:offers |bids )?(?:over|above|in excess of)|at least|minimum|min\.?|vanaf|v\.a\.|minstens|minimaal|ten minste|à partir de|dès|au moins"
MORE = r"\+(?!\s*(?:€|eur)?\s*\d)|(?:or|of|ou)\s+(?:more|meer|plus)\b|and up\b|en hoger\b|et plus\b"
BEGINS, AND_UP = re.compile(rf"(?:\b(?:{BEGIN})|[≥>])\s*(?:of|van|de)?\s*(?:€|euros?|eur)?\s*$", re.I), re.compile(rf"(?:{MONEY})?\s*(?:{MORE})", re.I)
SPAN = re.compile(rf"(?:\d\s?k?\s*(?:€|euros?|eur)?\s*[-–—]|\b(?:{BEGIN}|between|tussen|entre)|[≥>~±])\s*(?:of|van|de)?\s*(?:€|euros?|eur)?\s*$", re.I)
ON = re.compile(rf"(?:{MONEY})?\s*(?:[-–—]{MONEY}?\s*(?:\d{{1,3}}(?:[.,'’ \u00a0\u202f]\d{{3}}|\s?k\b)|\d{{4,}})|{MORE})", re.I)          # and not "€350,000 - 2 bedrooms"
THINGS = {"parking": "the parking space", "storage": "the store room", "furniture": "the furniture"}


def _euros(ads: list[Mapping], every: str) -> int | None:
    """The asking price, where it is one amount and in euros. With a second number beside it, or a word such as "from", it isn't."""
    first = lambda names: next((pair for ad in ads if (pair := _find(ad, names))[0]), ("", None))
    name, value = first(PRICES)
    said, currency = _said(value), _said(first(CURRENCIES)[1])
    if currency:
        euros = bool(EURO.fullmatch(currency))
    elif EURO.search(f"{name} {said}") or _called(name).endswith("eur"):
        euros = not OTHER.search(f"{name} {said}")
    else:
        euros = bool(EURO.search(every)) and not OTHER.search(every)
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        amounts = [round(value)]
    else:
        amounts = [int(re.sub(r"\D", "", m[1])) for m in AMOUNT.finditer(said) if not OPEN.search(said[:m.start()] + " " + said[m.end():])]
    return amounts[0] if euros and len(amounts) == 1 and amounts[0] >= 20_000 else None          # less is a rent


def _amounts(words: str) -> Iterator[tuple[int, re.Match[str]]]:
    """What is written like an amount of money: with a euro sign, with its thousands parted, in thousands ("25k"), or in five figures."""
    for m in NUMBER.finditer(words):
        whole = re.fullmatch(r"\d+(?:[.,]\d{1,2})?", m[1])
        n = round(float(m[1].replace(",", ".")) * (1000 if m[2] else 1)) if whole else int(re.sub(r"\D", "", m[1]))
        if m[2] or not whole or n >= 10_000 or n >= 1_000 and (re.search(MONEY + r"\s*$", words[:m.start()], re.I) or re.match(MONEY, words[m.end():], re.I)):
            yield n, m


def _from(price: int, words: str) -> bool:
    """Whether the words say that the price is only where it begins."""
    return any(n == price and (BEGINS.search(words[:m.start()]) or AND_UP.match(words[m.end():])) for n, m in _amounts(words))


def _one_price(price: int, extras: Sequence, words: str) -> bool:
    """Whether the words give one price for each thing that has to be bought. "€19,000–€25,000", "from €19,000" and two prices for one thing are more than one."""
    must = [e for e in extras if e.must]
    known, sentences = {price, price + sum(e.price for e in must), *(e.price for e in extras)}, re.split(r"(?i:(?<=[.!?])(?<!min\.)(?<!v\.a\.)\s+)|\n", words)
    for s in sentences:
        its = list(_amounts(s))
        if any(n == e.price for n, _ in its for e in must) and any(n not in known or SPAN.search(s[:m.start()]) or ON.match(s[m.end():]) for n, m in its):
            return False
    return all({x.price for s in sentences for x in cost(price, s).extras if x.must and x.what == e.what} <= {e.price} for e in must)


def to_pay(listing: Mapping) -> tuple[int | None, list[str]]:
    """What a home costs with what has to be bought along with it, and what that is. None where one of the prices isn't one amount in euros, or the ad isn't in Dutch, French or English."""
    ads = _ads(listing)
    if ads[0] is not listing:
        ads.insert(0, {k: v for k, v in listing.items() if k != "ads"})
    fields = dict.fromkeys((k, v) for ad in ads for k, v in _fields(ad).items())
    price = _euros(ads, " ".join(v for _, v in fields))
    words = "\n\n".join(f"{k}: {v}" for k, v in fields if re.search(r"[^\W\d_]", v))
    seen = Counter(re.findall(r"[^\W\d]+", words.lower()))
    if price is None or max(READS, key=lambda language: sum(seen[w] for w in READS[language].split())) not in ("Dutch", "French", "English"):
        return None, []
    its = cost(price, words)
    if _from(price, words) or any(extra.must for extra in its.extras) and not _one_price(price, its.extras, words):
        return None, []
    return its.to_pay, [f"{THINGS[extra.what]} for €{extra.price:,}" for extra in its.extras if extra.must]


# ------------------------------------------------------------ the answer

ASKS = re.compile(r"\b(?:ask|question|(?:na)?vra(?:ag|gen)|demand|(?:nach|rück)?frag|pregunt|chied|domand|pergunt|zapyt|pyta|fråg|spør|sor)", re.I)     # "Ask the agent", in the language of the wishes
HEADING = re.compile(r"\s*(?:#+\s*(.+?)|\*\*([^*]+)\*\*:?)\s*")


def _parts(answer: str) -> tuple[str, list[str]]:
    """What decides it, and what to ask."""
    words = asking.THOUGHTS.sub("", answer).strip()
    found = asking.head(words)
    under: list[tuple[str, list[str]]] = [("", [])]         # each heading, and the lines under it. The first lines stand under none
    for n, line in enumerate((words[found.end():] if found else "").splitlines()):
        if n and (head := HEADING.fullmatch(line)) and not (head[1] or head[2]).rstrip().endswith(("?", ".")):
            under.append((head[1] or head[2], []))
        else:
            under[-1][1].append(line.replace("**", ""))
    why, points = re.split(r"\n\s*\n", re.sub(r"\A[\s.*_:,]*(?:[–—-]\s+)?", "", "\n".join(under[0][1])))[0], []
    for line in filter(str.strip, next((lines for head, lines in under[1:] if ASKS.search(head)), [])):
        point = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", line)
        if point == line and line[0].isspace() and points:
            points[-1] += f" {line.strip()}"            # a point that goes on
        else:
            points.append(point.strip())
    return " ".join(why.split()), points


def _id(listing: Mapping) -> object:
    """The number or object to give back, exactly as it came."""
    return next((v for fields in (listing, _ads(listing)[0]) for k, v in fields.items() if _called(k) == "id" and v not in (None, "")), None)


def _home(q: Question, model: asking.Model, answer: str, fault: str = "", asked: str = "") -> Home:
    euros, must_buy = to_pay(q.listing)
    home = Home(q.row, _id(q.listing), q.name, to_pay=euros, must_buy=must_buy, answer=(answer := clean(answer)), model=model.name, asked=asked)
    if (said := asking.verdict(answer)) is None:
        return replace(home, fault=fault or ("this answer isn't counted as a verdict. It has to begin with Opportunity, Maybe or No and a score that goes with that word, in one of the languages that we know"
                                             if answer.strip() else "the answer is empty"))
    why, points = _parts(answer)
    return replace(home, verdict=said[0], score=said[1], why=why, ask=points)


# ------------------------------------------------------------ asking

def _about(value: object) -> bool:
    """What remains after leaving out identifiers, service messages and links."""
    if isinstance(value, Mapping):
        return any(_about(v) for k, v in value.items() if _called(k) not in ("id", "status", "error", "errors", "message", "code", "reason", "url", "link"))
    if isinstance(value, (list, tuple)):
        return any(map(_about, value))
    return bool(re.search(r"\w", LINK.sub("", _said(value))))


def questions(listings: Iterable[Mapping | str], wishes: str, model: asking.Model, notes: str | None = None, first: int | None = None, there: str | None = None) -> list[Question]:
    """What the model is asked about each listing. `notes`: a text that goes with every home in place of the skill's own, "" for none. `there`: the country of the homes that don't say it."""
    today, out = date.today(), []
    ours = notes_on()
    rows = zip(listings.numbers, listings) if isinstance(listings, _Sheet) else enumerate(listings, 1)
    for row, listing in rows:
        listing = {"text": listing} if isinstance(listing, str) else listing
        if not isinstance(listing, Mapping):
            raise ValueError(f"listing {row} isn't an object with fields")
        if not _about(listing):
            hint = " This command doesn't open links. Give it the ad text or facts such as price or size." if any(map(LINK.search, _leaves(listing))) else ""
            raise ValueError(f"row {row} says nothing about a home.{hint} Nothing was asked")
        if first is not None and len(out) >= first:
            continue
        name = plain(_name(listing), 120) or f"Listing {row}"
        its = there if (said := country(listing)) is None else said
        about = notes if notes is not None else ours[its].read_text(encoding="utf-8") if its in ours else ""
        same = json.dumps([model.at or model.through, model.name, model.more, asking.SYSTEM, message(listing, wishes, about)], sort_keys=True, ensure_ascii=False)
        out.append(Question(row, listing, name, message(listing, wishes, about, f"{today.day} {today:%B %Y}"), hashlib.sha256(same.encode()).hexdigest()))
    return out


def kept(path: Path, since: int = 0) -> dict[str, dict]:
    """The answers up to 30 days old, by their questions, from that byte on. The last one of a question counts. A line that broke off, when the computer did, is passed over."""
    today = date.today()
    out, begins = {}, '{"key": "'
    for line in path.read_bytes()[since:].decode("utf-8", "replace").split("\n") if path.exists() else []:
        try:
            its = json.loads(line) if line.startswith(begins) else {} if not begins.startswith(line.strip()) else None
            if its is not None and (key := its["key"]) and asking.verdict(str(its["answer"])):
                asked = str(its["asked"])
                if 0 <= (today - date.fromisoformat(asked)).days <= 30:
                    out[key] = {"answer": str(its["answer"]), "asked": asked}
        except KeyError:
            raise ValueError(f"{path} has something else in it than the answers that this program keeps") from None
        except ValueError:
            continue
    return out


def _lock(f: BinaryIO) -> None:
    try:
        import fcntl
    except ImportError:                 # Windows, where this wasn't tried
        import msvcrt
        f.seek(1 << 30)                 # a place that no answer reaches
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)


@contextmanager
def _draft(path: Path) -> Iterator[Path]:
    """A private file beside its destination, taken away if it never got there."""
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=path.suffix, delete=False) as f:
        draft = Path(f.name)
    try:
        yield draft
    finally:
        draft.unlink(missing_ok=True)


@contextmanager
def _alone(path: Path) -> Iterator[tuple[BinaryIO | None, str]]:
    """Holds the file of the answers from before it is read until the last one is in it, so that no two commands pay for the same home. The hold ends with the program, however that ends.
    Without it nobody is asked. Gives the reason where nothing can be written in the file: then the answers that are there can still be read."""
    if path == Path(os.devnull):
        yield None, ""
        return
    ours = not path.exists()
    try:
        f = path.open("a+b")
    except OSError as why:
        yield None, plain(why)
        return

    def tidy() -> None:
        if ours and path.is_file() and not path.stat().st_size:
            with suppress(OSError):
                path.unlink()           # nothing came that is worth keeping
    busy = f"Another command is asking about homes, and it keeps its answers in {path.name} too. Nothing was asked. Try again when that one has ended."
    with f:
        try:
            _lock(f)
        except (BlockingIOError, PermissionError):
            raise Refused(busy) from None
        except (OSError, ImportError) as why:
            tidy()
            raise Refused(f"This system can't lock {path.name}, so two commands could pay for the same home. Nothing was asked: {plain(why)}") from None
        if not path.exists() or not os.path.samestat(os.fstat(f.fileno()), path.stat()):
            raise Refused(busy)         # that one ended a moment ago, and took the empty file away
        try:
            yield f, ""
        finally:
            tidy()


def _keep(save: BinaryIO, q: Question, model: asking.Model, said: asking.Answer) -> None:
    its = {"key": q.key, "home": q.name, "model": model.name, "through": model.through, "asked": date.today().isoformat(), "dollars": said.dollars, "took": said.took or None, "wrote": said.wrote or None,
           "seconds": round(said.seconds, 1), "answer": said.words}
    if save.seek(0, os.SEEK_END):
        save.seek(-1, os.SEEK_END)
        if save.read(1) != b"\n":
            save.write(b"\n")          # a previous run broke off in the middle of a line
    save.write((json.dumps(its, ensure_ascii=False) + "\n").encode())
    save.flush()


def answers(qs: Sequence[Question], model: asking.Model, before: Mapping[str, dict], keep: BinaryIO | None, wait: float, warn: Callable[[str], None] | None = None) -> Iterator[tuple[Home, asking.Answer | None]]:
    """Each home as its answer comes, with that answer, or with None where there was one already. What is there twice is asked once.
    A service failure or three replies in a row without a verdict stop new questions. Raises Refused if the service refuses every question."""
    ask: dict[str, list[Question]] = {}
    for q in qs:
        if its := before.get(q.key):
            yield _home(q, model, its["answer"], asked=its["asked"]), None
        else:
            ask.setdefault(q.key, []).append(q)
    good, refused, left = any(q.key in before for q in qs), "", []
    over, lock, misses = threading.Event(), threading.Lock(), 0

    def put(text: str) -> asking.Answer:
        nonlocal misses
        if over.is_set():
            raise CancelledError
        try:
            said = model.ask(text, wait, over)
        except Refused:
            over.set()
            raise
        # Count replies as they come, before this worker can take another question.
        with lock:
            misses = 0 if asking.verdict(said.words) else misses + 1
            failed = said.fault and not said.bad_reply
            if not over.is_set() and (failed or misses == 3):
                over.set()
                if warn:
                    warn("Nothing more was asked because " + ("the question that failed may have cost money." if failed else "three answers in a row gave no verdict."))
        return said

    pool = ThreadPoolExecutor(model.at_once)
    try:
        coming = {pool.submit(put, its[0].text): its for its in ask.values()}
        for one in as_completed(coming):
            try:
                said = one.result()
            except (Refused, CancelledError) as why:
                refused = refused or str(why)
                left += [(q, "" if isinstance(why, CancelledError) else str(why)) for q in coming[one]]
                for other in coming:
                    other.cancel()
                continue
            if asking.verdict(said.words) and not said.fault:
                good = True
                if keep:
                    _keep(keep, coming[one][0], model, said)
            for n, q in enumerate(coming[one]):
                yield _home(q, model, said.words, said.fault, date.today().isoformat()), None if n else said
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    if refused and not good:
        raise Refused(refused)
    for q, why in left:
        yield _home(q, model, "", why or (f"not asked: {refused}" if refused else "not asked")), None


def _place(home: Home) -> tuple:
    return (ORDER.index(home.verdict) if home.verdict else len(ORDER), -(home.score or 0), home.row)


def _separate(path: Path, **inputs: Path | None) -> None:
    """Two names, even in different folders, can point to the same file."""
    for name, source in inputs.items():
        if source and (path.resolve() == source.resolve() or path.exists() and source.exists() and path.samefile(source)):
            raise ValueError(f"{path.name} would write over your {name}")


def _there(said: str) -> str:
    """The two letters of the country that somebody names for a whole list. There have to be notes on it."""
    ours = notes_on()
    if (code := countries.country(said)) in ours:
        return code
    *most, last = map(_the, ours)
    raise ValueError(f"there are no notes on {plain(said, 60)}, only on {', '.join(most)} and {last}. Leave the country out, or give notes of your own")


def rank(listings: Iterable[Mapping | str] | str | Path, must: Iterable[str] | str = (), prefer: Iterable[str] | str = (), *, wishes: str = "", model: str | None = None, api: str | None = None,
         key_from: str | None = None, price: asking.Price | None = None, more: dict | None = None, country: str = "", notes: str | None = None, keep: str | Path | None = None, again: bool = False,
         wait: float = 600, each: Callable[[Home], object] | None = None) -> list[Home]:
    """Your listings, graded and in order: by verdict, then by score, and those without an answer last. They are dicts, a DataFrame, or the name of a file that `read` can read.

    must, prefer    the limits and the hopes, each a text or a list of them. Or `wishes`: all of it in your own words
    model           Claude Sonnet 5.6 through Claude Code if you don't say. `api`, `key_from`, `price` and `more` are for others: house/ask.py
    country         where the homes are that don't say it themselves, by name or as in "be": it picks the skill's notes on buying or renting there
    notes           a text on buying or renting there that goes with every home, in place of the skill's own
    keep            a file of answers to use for up to 30 days, as long as the question stays the same: the listing, your wishes, and our prompt and notes. `again` asks all the same. One call at a time can use a file
    wait            how many seconds an answer may take
    each            is called with each home as its answer comes

    Raises Refused when nobody can be asked: the program isn't there, the key isn't right, or another command is using the file of `keep`."""
    who = asking.model(model, api=api, key_from=key_from, price=price, more=more)
    if not (wishes := wishes.strip() or wanted(must, prefer)):
        raise ValueError("say what you want: `must`, `prefer` or `wishes`")
    if country and notes is not None:
        raise ValueError("`notes` gives every home your own text, so `country` has nothing to do")
    there = _there(country) if country else None
    if hasattr(listings, "to_dict") and hasattr(listings, "columns"):       # a DataFrame
        listings = listings.to_dict("records")
    if isinstance(listings, (str, Path)):
        if keep:
            _separate(Path(keep), listings=Path(listings))
        listings = read(Path(listings))
    elif isinstance(listings, Mapping):
        listings = _pages(_unwrapped(dict(listings), "what you gave"), "what you gave")
    elif not isinstance(listings, _Sheet):
        listings = _pages(its := list(listings), "what you gave", len(its) == 1)
    qs, path, homes = questions(listings, wishes, who, notes, there=there), Path(keep) if keep else None, []
    with _alone(path) if path else nullcontext((None, "")) as (save, shut):
        before = kept(path) if path else {}
        if again:
            before = {}
        if shut and any(q.key not in before for q in qs):
            raise OSError(f"the answers can't be kept, so nothing was asked: {shut}")
        for home, _ in answers(qs, who, before, save, wait):
            homes.append(home)
            if each:
                each(home)
    return sorted(homes, key=_place)


# ------------------------------------------------------------ the command

STOPPED = 130               # how a program ends that was stopped with Ctrl-C


def _speaks(its: object) -> bool:
    """Whether an object has a name, a price or the words of an ad of its own."""
    return isinstance(its, dict) and bool(_find(its, (*NAMES, *PRICES, *TEXTS))[0])


def _is_listing(its: object) -> bool:
    """Whether an object looks like a home for sale or rent, and not like a room or a photo of one."""
    return isinstance(its, dict) and bool(_find(its, PRICES)[0] or _find(its, NAMES)[0] and len(its) > 2)


def _several(v: object, told: bool) -> list | None:
    """What a value holds several of, where those could be homes: a list with objects in it, or an object with one for each number or name. One that says so by its name counts with anything in it."""
    if told and v is None:
        return []
    if isinstance(v, list):
        return v if told or any(isinstance(x, (dict, list)) for x in v) else None
    if isinstance(v, dict) and (any(isinstance(x, dict) for x in v.values()) and not _told(_lists(v)) if told else sum(map(_speaks, v.values())) > 1):
        return [{"id": k} | x if isinstance(x, dict) else x for k, x in v.items()]
    return None


def _lists(its: dict, at: str = "") -> dict[str, list]:
    """The lists in an object that could be of homes, each with the way to it."""
    out = {}
    for k, v in its.items():
        if k == "ads" or PICTURES.search(str(k)):
            continue
        if (several := _several(v, _called(k) in LISTS)) is not None:
            out[f"{at}{k}"] = several
        elif isinstance(v, dict):
            out |= _lists(v, f"{at}{k}.")
    return out


def _told(lists: dict[str, list]) -> list[str]:
    """Those of them that say by their name that they are."""
    return [at for at in lists if _called(at.rpartition(".")[2]) in LISTS]


def _like(lists: dict[str, list]) -> list[str]:
    """Those of them where most have a name or a price."""
    return [at for at, v in lists.items() if sum(map(_speaks, v)) * 2 > len(v)]


def _texts(v: object) -> bool:
    """Whether it holds two texts or more and no name for what they are, so that each could be the ad of a home."""
    its = v.values() if isinstance(v, dict) and not _speaks(v) else v if isinstance(v, list) else ()
    return sum(isinstance(x, str) and bool(x.strip()) and not PICTURE.fullmatch(x.strip()) for x in its) > 1


def _loose(its: dict, own: bool) -> bool:
    """Whether there are such texts in it, at any depth, under a name for homes, or under any name where the whole isn't `own`: a home itself."""
    return any((not own or _called(k) in LISTS) and _texts(v) or isinstance(v, dict) and _loose(v, own or _speaks(v)) for k, v in its.items() if k != "ads")


def _homes(v: object) -> bool:
    """Whether there could be homes in it: objects with a name or a price at any depth, or the rows of a table."""
    if isinstance(v, dict):
        return _speaks(v) or any(map(_homes, v.values()))
    return isinstance(v, list) and any(_homes(x) or isinstance(x, list) and any(isinstance(cell, str) for cell in x) for x in v)


def _unclear(name: str, what: Iterable[object]) -> ValueError:
    return ValueError(f"{name} is one object with more in it ({', '.join(map(str, what))}), and I can't tell whether that is one home. If it has a list of your homes, put that list alone in a file. "
                      "If all of it is one home, put square brackets around it")


def _unwrapped(its: dict, name: str) -> list:
    """The listings in one object: those of the list that it holds, or one for each number or name, as pandas and others write them. Or it is a listing itself, with its rooms and photos.
    A list that is called `listings` or the like comes first. Where it could be either, ValueError says what to do: a whole collection taken for one home would be sent and paid for at once."""
    inside = list(its.values())
    if its.get("type") == "FeatureCollection" and isinstance(its.get("features"), list):
        return its["features"]
    if len(its) > 1 and all(isinstance(v, dict) for v in inside):
        rows = {k: None for v in inside for k in v}
        if rows and all(str(k).isdigit() for k in rows):                    # a column each, as pandas does it
            return [{column: values.get(row) for column, values in its.items()} for row in rows]
        if all(map(_is_listing, inside)):
            return [{"id": k} | v for k, v in its.items()]
    bare = {k: v for k, v in its.items() if k != "ads"}
    own, ads = _speaks(bare), {_name(ad) for ad in _ads(its)} - {""} if "ads" in its else set()
    priced = bool(_find(bare, PRICES)[0])

    def part(at: str, v: list) -> bool:
        """A home has rooms, agents and visits. One that gives no price may as well be a search with homes in it."""
        if priced:
            return bool(PARTS.search(at))
        return bool(PARTS.search(at.rpartition(".")[2])) and not any(_find(x, NAMES)[0] and _find(x, PRICES)[0] for x in v if isinstance(x, dict))
    lists = {at: v for at, v in _lists(its).items() if not own or not part(at, v)}
    told, like = _told(lists), _like(lists)
    if len(told) == 1 and not (own and "." in told[0]) and (told == like or not priced or not lists[told[0]]):
        return lists[told[0]]
    if len(like) == 1 and not told and not own and "ads" not in its:
        return lists[like[0]]
    if told or like or any(map(_homes, lists.values())) or not own and (lists and "ads" not in its or len(ads) > 1):
        raise _unclear(name, told or like or lists or its)
    prices, maps = _find(bare, PRICES)[1], [v for k, v in bare.items() if isinstance(v, dict) and not PARTS.search(str(k)) and not PICTURES.search(str(k))]
    columns = len(its) > 1 and all(isinstance(v, list) for v in inside) and len(set(map(len, inside))) == 1 and len(inside[0]) > 1 or isinstance(prices, list) and len(prices) > 1
    # Without a price of its own, two objects of the same kind in it could be two homes, whatever is in them.
    alike = len(maps) > 1 and (not own or sum(map(_speaks, maps)) > 1 or len(set().union(*maps)) < sum(map(len, maps))) or own and any(sum(isinstance(x, dict) for x in v) > 1 for v in lists.values())
    texts = _loose(its, own or "ads" in its) or not own and "ads" not in its and _texts(its)
    if columns or texts or not priced and alike:
        raise _unclear(name, its)
    return [its]


def _pages(its: list, name: str, sure: bool = False) -> list:
    """The listings of a list, also where it is one of pages or searches that hold them. An object with a price of its own is a listing. ValueError says which row is something else than a home.
    `sure`: somebody put square brackets around one object, to say that it is one home."""
    pages = []
    for x in its:
        lists = _lists(x) if isinstance(x, dict) and not _find(x, PRICES)[0] else {}
        told = _told(lists)
        pages.append(lists[told[0]] if len(told) == 1 and not ("." in told[0] and _speaks(x)) else None)
        if not sure and pages[-1] is None and not _speaks(x) and (more := [at for at, v in lists.items() if not PARTS.search(at.rpartition(".")[2]) and _homes(v)]):
            raise ValueError(f"{name}: row {len(pages)} holds a list of its own ({', '.join(more)}), so I can't tell whether it is one home. Nothing was asked")
        if not sure and pages[-1] is None and isinstance(x, dict) and _loose(x, True):
            raise ValueError(f"{name}: row {len(pages)} holds several texts under a name for homes, so I can't tell whether it is one home. Nothing was asked")
    if any(page is not None for page in pages):
        if None in pages:
            n = pages.index(None) + 1
            raise ValueError(f"{name}: row {n} is a home, or something else, among rows that hold lists of homes. Put the homes in one list. Nothing was asked")
        its = [x for page in pages for x in page]
    texts = all(isinstance(x, str) for x in its)
    for n, x in enumerate(its, 1):
        if not isinstance(x, Mapping) and not texts:
            raise ValueError(f"{name}: row {n} is {'empty (null)' if x is None else 'a list' if isinstance(x, (list, tuple)) else plain(json.dumps(x, default=str), 40)}, and not a home with fields. Nothing was asked")
    return its


class _Sheet(list[dict]):
    """CSV data rows numbered from one, leaving gaps for empty rows."""

    def __init__(self, rows: list[list[str]]):
        self.numbers = [n for n, row in enumerate(rows, 1) if any(cell.strip() for cell in row)]
        self.skipped = len(rows) - len(self.numbers)
        super().__init__({} for _ in self.numbers)


def _sheet(text: str, delimiter: str, name: str) -> _Sheet:
    csv.field_size_limit(10_000_000)
    # A final blank record disappears only if an open quote swallowed it. Strict mode also rejects '"sunny" flat'.
    rows = []
    try:
        rows.extend(csv.reader(chain(io.StringIO(text, newline=""), [""]), delimiter=delimiter))
        if rows.pop():
            raise csv.Error("unclosed quote")
    except csv.Error as why:
        raise ValueError(f"{name}: row {max(1, len(rows))} can't be read: {why}. Nothing was asked") from None
    header = rows.pop(0) if rows else []
    out = _Sheet(rows)
    data = [rows[n - 1] for n in out.numbers]
    names = set()
    for i, label in enumerate([*header, ""]):          # the last takes whatever ran past the header
        if i == len(header):
            values = [row[i:] for row in data]
        else:
            values = [row[i] if i < len(row) else "" for row in data]
        if not label.strip():
            # pandas often writes its zero-based row index in an unnamed column.
            if not any(values) or any(all(v == str(n) for n, v in enumerate(values, start)) for start in (0, 1)):
                continue
            label = "more"
        key, count = label, 1
        while key in names:
            count += 1
            key = f"{label} {count}"
        names.add(key)
        for listing, value in zip(out, values):
            if value or label != "more":
                listing[key] = value
    return out


def read(path: Path) -> list[dict]:
    """The listings in a file: JSON (a list of objects, an object that holds one such list, or an object a line) or CSV."""
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", "replace")          # a spreadsheet on Windows
    if path.suffix.lower() in (".csv", ".tsv", ".txt"):
        its = re.match(r"sep=(.)\r?\n", text, re.I)      # Excel's own first line
        text = text[its.end():] if its else text
        return _sheet(text, its[1] if its else max(",;\t", key=text.partition("\n")[0].count), path.name)
    try:
        its = json.loads(text)
    except ValueError as why:
        try:
            its = [json.loads(line) for line in text.split("\n") if line.strip()]
        except ValueError:
            raise ValueError(f"{path.name} is neither JSON nor a .csv file: {why}") from None
    sure = isinstance(its, list) and len(its) == 1
    if isinstance(its, dict):
        its = _unwrapped(its, path.name)
    if not isinstance(its, list):
        raise ValueError(f"{path.name} has no list of listings, each an object with fields")
    its = [{"text": x} if isinstance(x, str) else x for x in _pages(its, path.name, sure)]
    return [x["properties"] | {"coordinates": (x.get("geometry") or {}).get("coordinates")} if x.get("type") == "Feature" and isinstance(x.get("properties"), dict) else x for x in its]     # GeoJSON


def _understood(path: Path, listings: list[dict], own_notes: bool = False, there: str | None = None, first: int | None = None) -> list[str]:
    """What the program made of the file, for whoever runs it."""
    n, (names, prices) = len(listings), (Counter(plain(_find(x, its)[0], 60) for x in listings) for its in (NAMES, PRICES))
    unnamed, unpriced = names.pop("", 0), prices.pop("", 0)
    name, price = (" or ".join(f'"{called}"' for called, _ in its.most_common(3)) for its in (names, prices))
    out = [f"{path.name}: {n} listing{'s' * (n != 1)}."]
    if isinstance(listings, _Sheet) and listings.skipped:
        out.append(f"Skipped {listings.skipped} empty row{'s' * (listings.skipped != 1)}.")
    out.append(f"{name} names the home{f', and {unnamed} have no name' * bool(unnamed)}." if name else "No field names the home, so they are called Listing 1 and so on.")
    out.append(f"{price} holds the price{f', and {unpriced} have none' * bool(unpriced)}." if price else "No field that I know holds the price.")
    out = [" ".join(out)]
    if any(_is_pictures(k, v) for x in listings for ad in (x, *_ads(x)) for k, v in ad.items() if k != "ads"):
        out.append("Links to photos stay out: the model gets words only.")
    if not own_notes:
        ours, said = notes_on(), Counter((there if (its := country(x)) is None else its or _says(x)) for x in listings[:first])
        lost, others = said.pop(None, 0), [countries.NAMES.get(its) or plain(its, 40) for its in said if its not in ours]
        if len(others) < len(said):
            out.append(" ".join(f"Our notes on {_the(its)} go with {k} of them." for its, k in said.items() if its in ours))
        if others:
            out.append(f"We have no notes on {', '.join(others[:3])}{f' and {len(others) - 3} more' * (len(others) > 3)}.")
        if lost:
            out.append(f"{lost} of them {'don' if lost > 1 else 'doesn'}'t say the country, so our notes on local rules stay out. If it's one of ours, add it, as in --country be.")
    return out


def _time(seconds: float) -> str:
    return f"{max(5, round(seconds / 5) * 5)} seconds" if seconds < 90 else f"{round(seconds / 60)} minutes"


def _money(dollars: float) -> str:
    return f"${dollars:.2f}" if dollars >= 0.1 or not dollars else f"${dollars:.2g}"


def _estimate(ask: list[Question], model: asking.Model) -> str:
    """What the questions will take. For the models of docs/any-ai.md, from what they took there to twice that, since most of it goes by how much the model writes. For others, what is sent."""
    if model.through == "Claude Code" and model.name in MEASURED:
        dollars, seconds = MEASURED[model.name]
        least = sum(dollars * max(1, len(q.text) / LONG) for q in ask)
        return f"It takes ${least:.2f} to ${2 * least:.2f} at list price, and about {_time(math.ceil(len(ask) / model.at_once) * seconds * 1.5)}."
    sent = [max(100, round(sum(len(q.text) for q in ask) / n, -2)) for n in A_TOKEN]
    its = f"It sends {sent[0]:,.0f} to {sent[1]:,.0f} tokens, by how this model counts them"
    if model.price is None:
        return f"{its}, and the answers come on top. I don't know its price: with --price I can say what this costs before anything is sent."
    took, wrote = (each / 1e6 for each in model.price)
    least, most = (_money(n * took) for n in sent)
    few, many = (_money(len(ask) * n * wrote) for n in WRITES)
    return f"{its}: {least} to {most} at the price you gave. The answers add {few} to {many}, at {WRITES[0]:,} to {WRITES[1]:,} tokens each."


def _verdict(h: Home) -> str:
    return h.verdict or ("no verdict" if h.answer.strip() else "no answer")


def listed(homes: list[Home], width: int) -> str:
    """The sorted list: a line for each home, and under it the whole reason and what our own code added up."""
    out = []
    for h in homes:
        its = f"row {h.row}" + (f", id {plain(h.id, 40)}" if h.id is not None else "")
        out.append(f"{'–' if h.score is None else h.score:>3}  {_verdict(h):<11}  {h.name}  ({its})")
        says = [plain(h.why if h.verdict else h.fault, 1000)]
        if not h.verdict and h.answer.strip():          # somebody paid for it
            says[0] += ":"
            says += [plain(line, len(line)) for line in h.answer.splitlines() if line.strip()]
        if h.must_buy:
            says.append(f"To pay: €{h.to_pay:,} with {' and '.join(h.must_buy)}, which {'have' if len(h.must_buy) > 1 else 'has'} to be bought too.")
        out += [f"     {line}" for one in says for line in textwrap.wrap(one, max(min(width, 110) - 5, 30), break_on_hyphens=False)]
    return "\n".join(out)


def _write(path: Path, homes: list[Home]) -> None:
    """Every home with all there is to it, as JSON or CSV."""
    rows = [{"rank": n} | asdict(h) for n, h in enumerate(homes, 1)]
    if path.suffix.lower() == ".json":
        path.write_text(json.dumps(rows, indent=2, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
        return
    for row in rows:
        if isinstance(row["id"], (list, dict)):
            row["id"] = json.dumps(row["id"], ensure_ascii=False)
    # A cell that begins like a formula would be worked out by a spreadsheet, and the ads are strangers' text.
    safe = lambda v: "" if v is None else "\n".join(v) if isinstance(v, list) else v
    guard = lambda v: f"'{v}" if isinstance(v, str) and v[:1] in tuple("=+-@\t\r") else v
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        out = csv.writer(f)
        out.writerow(rows[0])
        out.writerows([guard(safe(v)) for v in row.values()] for row in rows)


def command() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="open-house rank", formatter_class=argparse.RawDescriptionHelpFormatter,
                                description="Grades the property listings in a file with an AI model and ranks them:\nopportunity, maybe or no, a score out of 100, what decides it and what to ask.",
                                epilog=f"How it works: {HOME}/blob/main/docs/parts.md")
    p.add_argument("file", type=Path, help="your listings: JSON or CSV, with the fields you have")
    p.add_argument("--must", action="append", default=[], metavar="WORDS", help="something it must have, or a limit. As often as you like")
    p.add_argument("--prefer", action="append", default=[], metavar="WORDS", help="something you would like. As often as you like")
    p.add_argument("--wishes", type=Path, metavar="FILE", help="all that you want, in your own words, in place of --must and --prefer")
    p.add_argument("--first", type=int, metavar="N", help="only the first N listings, to try it")
    p.add_argument("--show", action="store_true", help="print what the model would get about the first listing, and ask nobody")
    p.add_argument("--out", type=Path, metavar="FILE", help="write every home with the whole answer to this .json or .csv file")
    p.add_argument("--again", action="store_true", help="ask about every home, also where an answer is kept")
    p.add_argument("--country", metavar="NAME", help="where the homes are that don't say it themselves, such as be, nl, de, fr, uk or us, for our notes on buying or renting there")
    p.add_argument("--notes", metavar="FILE", help='your notes on buying or renting there, for every home, in place of ours. "none" sends none')
    asking.options(p)
    return p


def main(argv: list[str] | None = None) -> int:
    p = command()
    a = p.parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    if bool(a.wishes) == bool(a.must or a.prefer):
        p.error("say what you want: with --must and --prefer, or with --wishes FILE")
    if a.country and a.notes:
        p.error("--notes gives every home your own text, so --country has nothing to do")
    if a.first is not None and a.first < 1:
        p.error("--first is 1 or more")
    if a.out and (a.out.suffix.lower() not in (".json", ".csv") or not a.out.parent.is_dir()):
        p.error("--out is a .json or .csv file in a folder that is there")
    if a.out and a.out.exists() and (not a.out.is_file() or not os.access(a.out, os.W_OK)):
        p.error(f"{plain(a.out)} can't be written")
    who, path = asking.chosen(p, a), a.file.with_name(f"{a.file.stem}.answers.jsonl")
    try:
        note = Path(a.notes) if a.notes is not None and a.notes != "none" else None
        inputs = dict(listings=a.file, wishes=a.wishes, notes=note)
        _separate(path, **inputs)
        if a.out:
            _separate(a.out, answers=path, **inputs)
        listings = read(a.file)
        wishes = a.wishes.read_text(encoding="utf-8").strip() if a.wishes else wanted(a.must, a.prefer)
        notes = note.read_text(encoding="utf-8") if note else "" if a.notes == "none" else None
        if not listings or not wishes:
            p.error(f"there is nothing in {(a.wishes if listings and a.wishes else a.file).name}")
        there = _there(a.country) if a.country else None
        qs = questions(listings, wishes, who, notes, a.first, there)
    except FileNotFoundError as why:
        p.error(f"there is no file {plain(why.filename)}")
    except (OSError, ValueError) as why:
        p.error(plain(why, 600))
    if a.show:
        print(clean(qs[0].text))
        return 0
    if a.out:
        for q in qs:
            try:
                json.dumps(_id(q.listing), ensure_ascii=False, allow_nan=False).encode()
            except ValueError:
                p.error(f"the id in row {q.row} can't be written to {plain(a.out)}")
    try:
        with _draft(a.out) if a.out else nullcontext() as draft, _alone(path) as (save, shut):
            try:
                before = kept(path)
            except (OSError, ValueError) as why:
                p.error(plain(why, 600))
            end = _run(a, who, qs, listings, before if not a.again else {}, path, save, shut, draft)
    except (OSError, ValueError, csv.Error, Refused) as why:
        print(plain(why), file=sys.stderr)
        return 2
    if end == STOPPED:
        sys.stdout.flush()
        os._exit(end)               # a question that is still out would hold the program up
    return end


def _bill(spent: list[asking.Answer]) -> Iterator[str]:
    """What the answers cost, those that were of no use among them."""
    paid, unknown, count = [x.dollars for x in spent if x.dollars is not None], [x for x in spent if x.dollars is None], lambda n: f"{n} answer{'s' * (n != 1)}"
    if paid:
        yield f"{_money(sum(paid))} at list price for {count(len(paid))}."
    if unknown:
        told = all(x.took and x.wrote for x in unknown)
        yield f"Cost unknown for {count(len(unknown))}: " + (f"{sum(x.took for x in unknown):,} tokens read and {sum(x.wrote for x in unknown):,} written, and nobody gave the price." if told
                                                             else "the service didn't say how many tokens it took.")


def _run(a: argparse.Namespace, who: asking.Model, qs: list[Question], listings: list[dict], before: dict[str, dict], path: Path, save: BinaryIO | None, shut: str, draft: Path | None) -> int:
    """Asks, and says what it does while it does it. What is said goes to stderr, and the sorted list alone to stdout. `shut` is why no answer can be kept, if none can."""
    say = lambda *words: print(*words, file=sys.stderr, flush=True)
    for line in _understood(a.file, listings, a.notes is not None, _there(a.country) if a.country else None, a.first):
        say(line)
    ask, since = list({q.key: q for q in qs if q.key not in before}.values()), path.stat().st_size if path.exists() else 0
    had = sum(q.key in before for q in qs)
    kept_now = f"Keeping {had} of {len(qs)} answers in {path.name}. We ask again after 30 days, or when the listing, your wishes or our text has changed."
    if ask and shut:
        say(f"The answers can't be kept, so nothing was asked: {shut}")
        return 2
    if ask:
        say(f"Asking {plain(who.name, 80)} through {plain(who.through, 80)} about {len(ask)} home{'s' * (len(ask) != 1)}. {kept_now}")
        say(_estimate(ask, who))
    else:
        say(f"{kept_now} With --again every home is asked about anew.")
    homes, spent, done, stopped, came = [], [], 0, False, answers(qs, who, before, save, a.wait, say)
    try:
        for home, said in came:
            homes.append(home)
            if said:
                done += 1
                spent += [said] * bool(not said.fault or said.dollars or said.took)          # one that was cut off was paid for too
                say(f"{f'[{done}/{len(ask)}]':>9}  {'–' if home.score is None else home.score:>3}  {_verdict(home):<11}  {home.name[:60]}")
    except Refused as why:
        say(f"{why} No home was graded." + NOT_THERE * (str(why) == "Claude Code isn't installed here."))
        for line in _bill(spent):
            say(line)
        return 1
    except KeyboardInterrupt:           # an answer can have been kept a moment before it would have been said. One from an earlier run is none of this one with --again
        stopped, there, its = True, {h.row for h in homes}, before | kept(path, since)
        homes += [_home(q, who, its[q.key]["answer"], asked=its[q.key]["asked"]) if q.key in its else _home(q, who, "", "you stopped it before the answer came") for q in qs if q.row not in there]
    homes.sort(key=_place)
    say()
    print(listed(homes, shutil.get_terminal_size((100, 24)).columns), flush=True)
    say()
    for line in _bill(spent):
        say(line)
    have, bare = kept(path), {h.row for h in homes if not h.verdict}            # what the file holds is what the next command goes by
    left = len({q.key for q in qs} - have.keys())
    those = f"about the {left} homes without a verdict" if left > 1 else "about the one home without a verdict"
    if draft:
        _write(draft, homes)
        draft.replace(a.out)
        say(f"Every home with its whole answer is in {a.out}")
    elif any(h.verdict for h in homes):
        say(f"To read the whole answers, add --out ranked.json{' and leave --again out' * a.again}. {f'That asks again {those}' if left else 'Nobody is asked again'}.")
    if left and (a.out or not any(h.verdict for h in homes)):
        say(f"The next time it asks again {those}.")
    if a.again and any(q.row in bare and q.key in have for q in qs):
        say(f"Where no new answer came, the one from before is still in {path.name}. To see it, leave --again out.")
    return STOPPED if stopped else 0 if all(h.verdict for h in homes) else 1


if __name__ == "__main__":
    sys.exit(main())
