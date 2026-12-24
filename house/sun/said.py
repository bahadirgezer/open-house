"""What an ad's own words say of a home's rooms and floor, read by code: the direction it states for a room, the
floor it names, and the same words with every direction taken out, which is how the reader of rooms gets them. The ad can give the wrong
direction. Keep it from the reader so the photos provide an independent check."""

from __future__ import annotations

import html
import re

TEXT = 6000                   # characters of an ad's words that are read


def words(text: str | None) -> str:
    """An ad's words without its markup, at most TEXT of them."""
    t = re.sub(r"<(br|/p|/li|/h\d)[^>]*>", "\n", text or "", flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    t = re.sub(r"[ \t\xa0]+", " ", t)
    return re.sub(r"\s*\n\s*", "\n", t).strip()[:TEXT]


# ---------------------------------------------------------------- the direction it states

_DASH = r"[\s\u2010-\u2015/-]*"
_NS = r"zuid|noord|sud|nord|south|north"
_EW = r"oost|west|ouest|est|east"
_TAIL = r"(?:elijke?|ern|erly|ers?|en)?"
# A way of the compass: "zuidwest", "sud-ouest", "South East", "noordelijk"; `est` alone is a French verb, so it needs a word beside it that says it faces.
_ROOM_ON = r"(?:terras(?:sen|je)?|balkon(?:s|netje)?|tuin(?:en|tje)?|gevel)\b"         # "zuidterras", but not "Westtuinstraat"
_ON = rf"(?=\b|gericht|geori|kant|zijde|facing|{_ROOM_ON})"                        # "zuidgericht": written as one word
_WAY = re.compile(rf"\b(?:(?P<ns>{_NS}){_TAIL}{_DASH})?(?P<ew>{_EW}){_TAIL}{_ON}|\b(?P<only>{_NS}){_TAIL}{_ON}", re.I)
_QUARTER = {"zuid": 180, "sud": 180, "south": 180, "noord": 0, "nord": 0, "north": 0, "oost": 90, "est": 90, "east": 90, "west": 270, "ouest": 270}
_ROOM = {"living": r"living(?:[ /-]?room|[ /-]?area|[ /-]?space)?|leefruimte|woonkamer|zitplaats|zithoek|salon|s[ée]jour|sitting[ -]?room|lounge|leefkamer",
         "terrace": r"\w*terras\b|terrasse?s?|terraces?|balcon\w*|balkon\w*|loggia", "garden": r"\w*tuin\b|gardens?|jardin|koer|patio|courtyard",
         "kitchen": r"keuken|kitchen|cuisine", "bedroom": r"(?:\w*slaapkamer|bedroom|chambre)s?"}
_ANY = re.compile("|".join(rf"(?P<{room}>\b(?:{word}))" for room, word in _ROOM.items()), re.I)
_ONE_WORD = re.compile(rf"(?={_ROOM_ON})(?:(?P<terrace>terras|balkon)|(?P<garden>tuin))", re.I)              # the room a way is written together with
# "a south-facing terrace", "zuidgerichte tuin": the room comes after the way
_BEFORE_ROOM = re.compile(rf"^{_DASH}(?:facing|gerichte?|geori[eë]nteerde?|orient(?:ated|ed)|exposed){_DASH}(?:(?!and\b|en\b|et\b|with\b|met\b|avec\b)[\w²'-]+[ ,]+){{0,3}}$", re.I)
# "terrace facing south", "terras op het zuiden", "séjour orienté plein sud": the room comes before it
_SAID_BEFORE = re.compile(r"(?:facing|gericht|geori[eë]nteerd|ori[eë]nt\w*|exposée?s?|exposition|ligging|gelegen|plein|pal|volle?|op het|op de|naar het|naar de)"
                          r"(?:\s+(?:op|naar|het|de|the|au|le|plein|pal|full|due|towards?|vers|is|:))*[\s:]*$", re.I)
_SAID_AFTER = re.compile(rf"^{_DASH}(?:facing|gericht|geori|orient|ori[eë]nt|exposure|exposed|ligging|kant|zijde)", re.I)


def _degrees(m: re.Match) -> int:
    ns = _QUARTER.get((m["ns"] or m["only"] or "").lower())
    ew = _QUARTER.get((m["ew"] or "").lower())
    if ns is None or ew is None:
        return ew if ns is None else ns
    return {(180, 90): 135, (180, 270): 225, (0, 90): 45, (0, 270): 315}[(ns, ew)]


def stated(text: str) -> dict[str, set[int]]:
    """The directions an ad states for a room, in degrees: `{"terrace": {225}}`. Only what is said to face that way counts, and it belongs to the
    room it stands with: the one after it in "a south-facing terrace", the nearest before it in "séjour de 40 m², orienté sud"."""
    out: dict[str, set[int]] = {}
    for sentence in re.split(r"[.!?;•\n](?!\d)|\s[–-]\s", text):
        rooms = [(q.start(), q.end(), q.lastgroup) for q in _ANY.finditer(sentence)]
        for m in _WAY.finditer(sentence):
            if one := _ONE_WORD.match(sentence, m.end()):
                out.setdefault(one.lastgroup, set()).add(_degrees(m))
                continue
            after = [r for r in rooms if r[0] >= m.end() and _BEFORE_ROOM.match(sentence[m.end():r[0]])]
            before = [r for r in rooms if r[1] <= m.start() and m.start() - r[1] <= 90]
            if after:
                room = after[0][2]
            elif before and (_SAID_BEFORE.search(sentence[:m.start()]) or _SAID_AFTER.match(sentence[m.end():])):
                room = before[-1][2]
            else:
                continue
            out.setdefault(room, set()).add(_degrees(m))
    return out


# words that say at what hour the sun is there say as much as a direction, and go with the part of the sentence they are in
_PART = re.compile(r"[^.,;:!?()\n\u2013\u2022]+")
_HOURS = re.compile(r"ochtend|morning|namiddag|afternoon|middagzon|midday|avond(?:zon|licht)|zomeravond|evenings?\b|end of the day|einde van de dag"
                    r"|breakfast to|ontbijt tot|petit[- ]d[ée]jeuner (?:au|à)|soleil (?:du|couchant|levant)|matin|soir[ée]e?|fins? de (?:la )?journ|sunset|sunrise"
                    r"|zonsonder|zonsop|all day|hele dag|(?:toute|long de) la journ|throughout the day|'s (?:morgens|middags|avonds)", re.I)
_SHORT = re.compile(r"\b(?:[NZS][\s./-]{0,2}[OEW]|plein midi|expos\w* (?:au )?midi|zuiders\w*|zonnekant)\b")
# "Bsouth-facing": two words run together
_STUCK = re.compile(r"\w*(?:zuid|noord|oost|west|south|north|east|ouest|sud|nord)\w*[\s-]{0,2}(?:facing|gericht\w*|geori\w*|ori[eë]nt\w*|expos\w*)", re.I)


def mask(text: str) -> str:
    """An ad's words with every direction taken out: what is left leads nobody to a side."""
    text = _PART.sub(lambda m: " […]" if _HOURS.search(m[0]) else m[0], text)
    return _STUCK.sub("[…]", _SHORT.sub("[…]", _WAY.sub("[…]", text)))


# ---------------------------------------------------------------- the floor it names

_ORDINALS = {w: n for n, ws in enumerate((
    "", "eerste premier première first", "tweede deuxième second seconde", "derde troisième third", "vierde quatrième fourth", "vijfde cinquième fifth",
    "zesde sixième sixth", "zevende septième seventh", "achtste huitième eighth", "negende neuvième ninth", "tiende dixième tenth", "elfde onzième eleventh",
    "twaalfde douzième twelfth")) for w in ws.split()}
_TH = r"(?:ste|de|ième|ieme|ème|eme|ère|er|th|st|nd|rd|e|ᵉ|è|°)?"
_NTH = rf"(?:(?P<figure>\d{{1,2}})\s?{_TH}|(?P<word>{'|'.join(sorted(_ORDINALS, key=len, reverse=True))}))"
_AND_NEXT = rf"(?:\s?(?:en|et|and|&|\+|/|-|tot|à)\s?(?:de |the |le |au )?(?:\d{{1,2}}|{'|'.join(_ORDINALS)})\s?{_TH})?"            # "2de en 3de": a duplex
_AND_TOP = r"(?:(?:en|et|and|&|\+)?\s*(?:tevens|also|également)?\s*\(?(?:de |the |le )?(?:laatste|bovenste|hoogste|dernier|last|top|highest|uppermost)\)?\s*)?"
_FLOOR = re.compile(rf"\b{_NTH}{_AND_NEXT}\s*[,(-]?\s*{_AND_TOP}(?:verdiepingen|verdieping|verdiep\b|verd\.|[ée]tages?\b|floors?\b|niveau\b)"
                    r"|\b(?:verdieping|[ée]tage|floor)\s*:?\s*(?P<after>\d{1,2})\b(?!\s*(?:m²|m2|slaap|bed|chamb|ste|de|e|th))", re.I)
_GROUND = re.compile(r"gelijkvloers|rez[- ]de[- ](?:chauss|jardin)|ground[- ]floor|begane grond", re.I)
_HIGHEST = re.compile(r"\b(?:bovenste|hoogste|laatste|dernier|top|highest|uppermost)[ -](?:en \w+ )?(?:verdieping|[ée]tage|floor)\b|\bpenthouse\b", re.I)
_COUNTED = re.compile(r"\d+\s*(?:verdiepingen|[ée]tages|floors)", re.I)                                                         # "a building of 5 floors"
# what is on the ground floor of a flat's building and is not the flat
_NOT_THE_HOME = re.compile(r"supermarkt|supermarket|winkel|handels|commerc|shop|store\b|magasin|berging|berg(?:ruimte|plaats)|kelder|fiets|vélo|velo\b|bike|bicycl"
                           r"|garage|parking|staanplaats|inkomhal van|lobby|apothe|bakker|praktijk|kantoor|bureaux|offices|restaurant|horeca|storage|laundry|wasruimte"
                           r"|buanderie|local |concierge|crèche|gemeenschap|commun|vrij beroep|liberal|libérale", re.I)
_CELLAR = re.compile(r"\b(?:cellar|cave)\b", re.I)          # "a cellar on the ground floor", but not "a ground-floor flat with a cellar"


def floor_said(text: str, top: int | None = None) -> int | None:
    """The floor a flat is on, as its ad's words say it, 0 for the ground: the first that is not a shop's or a store room's, the lowest of two, and
    the building's highest (`top`) where they only say that it is the top one. None when they do not say."""
    for m in sorted([*_FLOOR.finditer(text), *_GROUND.finditer(text)], key=lambda m: m.start()):
        if m.re is _GROUND:
            begin = max(0, m.start() - 90, *(text.rfind(c, 0, m.start()) for c in ".\n;•|"))
            end = min([len(text), m.end() + 60, *(e for c in ".\n;•|" if (e := text.find(c, m.end())) >= 0)])
            if _NOT_THE_HOME.search(text[begin:end]) or _CELLAR.search(text[begin:m.start()]):
                continue
            return 0
        if _COUNTED.fullmatch(m[0]):
            continue
        n = int(m["figure"] or m["after"]) if m["figure"] or m["after"] else _ORDINALS[m["word"].lower()]
        if n <= 40 and not re.search(r"\b(?:telt|heeft|compte|comporte|has|van|with|avec|met|sur|over)\s+$", text[max(0, m.start() - 12):m.start()], re.I):
            return n
    return top if top and _HIGHEST.search(text) else None
