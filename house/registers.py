"""The official address registers: the Flemish Adressenregister and Brussels' UrbIS.

Both are public and free and need no key. A register turns an address into its id: the same id
for every spelling, for the Dutch and the French name of one Brussels street, and a different id
for every box in a building. Both also say where the address stands (`Official.lat`, `lon`): the
point that places a home whose ad gives no pin (house/addresses.py `register_row`). An id is taken only when the answer's own fields are the address
that was asked for (street, number and box, compared the way `identity.address_key` compares
them): the register's score is never trusted on its own, and an answer that is only close is
not an answer.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, replace
from typing import Callable

import httpx

from house.fetch import USER_AGENT, once_more
from house.identity import _box, _fold, _fold_box, metres

FLANDERS = "https://api.basisregisters.vlaanderen.be/v2/adresmatch"
BRUSSELS = "https://geoservices.irisnet.be/localization/Rest/Localize/getaddresses"

FOUND = "found"
NOT_FOUND = "not_found"            # the register answered every question and does not have this address
UNREACHABLE = "unreachable"        # no answer: not the same as not having it

IN_USE = ("inGebruik", "voorgesteld")   # in use, or proposed (a new build); retired addresses are not it


@dataclass(frozen=True)
class Official:
    outcome: str
    id: str | None = None          # be-vl:7000001, be-bru:10001053-16/5
    street: str | None = None      # as the register spells them
    number: str | None = None
    box: str | None = None
    detail: str = ""
    postcode: str | None = None    # the register's own: portals often write a town's main postcode for all of it
    lat: float | None = None       # where the register puts the address
    lon: float | None = None
    ask_pin: bool = False          # `building` alone: to be taken only when the ad's own pin stands in the same building


def ask(url: str, params: dict, timeout: float = 20, client: httpx.Client | None = None) -> dict | None:
    """One GET, as ourselves: on `client`, whose connection the run keeps (run.services), else on a
    connection of its own. Made once more when no answer came back at all (fetch.once_more). None
    for anything but a JSON answer."""
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    try:
        r = once_more(lambda: (client.get(url, params=params, headers=headers, timeout=timeout) if client is not None
                               else httpx.get(url, params=params, headers=headers, timeout=timeout)))
        return r.json() if r.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        return None


OTHER_POSTCODE_M = 250     # an address under another postcode than asked is the home only this close to its pin
OTHER_NAME_M = 60          # one in a street the register offers under another name, for its building alone: only this close
ON_THE_POINT_M = 3         # a pin this close to the register's point was put there by the same look-up: it is no second witness


def lambert72(x: float, y: float) -> tuple[float, float]:
    """Belgian Lambert 72 metres, as the Flemish register gives a point, to latitude and longitude
    (WGS 84), by the national institute's formulas with the standard three-parameter shift. Within
    a few metres: checked on four homes against the portals' own pins."""
    n, a, f = 0.7716421928, 6378388.0, 1 / 297
    e2 = 2 * f - f * f
    e = math.sqrt(e2)
    dx, dy = x - 150000.01256, 5400088.4378 - y
    lon = 0.076042943 + (0.000142043 + math.atan(dx / dy)) / n
    half = (math.hypot(dx, dy) / 11565915.812935) ** (1 / n)
    lat = 2 * math.atan(half)
    for _ in range(50):
        s = e * math.sin(lat)
        nxt = math.pi / 2 - 2 * math.atan(half * ((1 - s) / (1 + s)) ** (e / 2))
        done = abs(nxt - lat) < 1e-11
        lat = nxt
        if done:
            break
    tx, ty, tz, da, df = -125.8, 79.9, -100.5, -251.0, -0.000014192702
    sl, cl, sg, cg = math.sin(lat), math.cos(lat), math.sin(lon), math.cos(lon)
    rn = a / math.sqrt(1 - e2 * sl * sl)
    rm = a * (1 - e2) / (1 - e2 * sl * sl) ** 1.5
    adb = 1 / (1 - f)
    dlat = (-tx * sl * cg - ty * sl * sg + tz * cl + da * rn * e2 * sl * cl / a + df * (rm * adb + rn / adb) * sl * cl) / rm
    dlon = (-tx * sg + ty * cg) / (rn * cl)
    return math.degrees(lat + dlat), math.degrees(lon + dlon)


def _point(match: dict) -> tuple[float, float] | tuple[None, None]:
    found = re.search(r"<gml:pos>\s*([0-9.]+)\s+([0-9.]+)\s*</gml:pos>", ((match.get("adresPositie") or {}).get("geometrie") or {}).get("gml") or "")
    return lambert72(float(found.group(1)), float(found.group(2))) if found else (None, None)


def _degrees(point) -> tuple[float, float] | tuple[None, None]:
    """UrbIS's point, asked for in degrees (`spatialReference` 4326): `x` is the longitude, `y` the
    latitude. Anything but two numbers on the globe is no point."""
    x, y = (point or {}).get("x"), (point or {}).get("y")
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in (x, y)):
        return None, None
    return (float(y), float(x)) if abs(y) <= 90 and abs(x) <= 180 else (None, None)


def region(postcode) -> str | None:
    code = int(postcode) if str(postcode or "").strip().isdigit() else 0
    if 1000 <= code <= 1299:
        return "brussels"
    if 1500 <= code <= 3999 or 8000 <= code <= 9999:
        return "flanders"
    return None


def _number(text) -> str:
    return re.sub(r"[^0-9a-z-]+", "", str(text or "").lower())


def _same_street(asked: str, answered: str) -> bool:
    """The same name word for word, or with words cut short by a dot: "Burgem." for
    "Burgemeester", "J.P." for "Jean-Pierre". A word that merely begins another is another
    street: "Rue de la Loi" is not "Rue de la Loire"."""
    words: list[tuple[str, bool]] = []                      # (the word folded, was it cut short)
    for piece in re.split(r"[\s\-']+", asked.strip()):
        bits = piece.split(".")
        for n, bit in enumerate(bits):
            folded = _fold(bit).replace(" ", "")
            if folded:
                words.append((folded, n < len(bits) - 1))
    theirs = _fold(answered).split()
    return len(words) == len(theirs) and all(mine == word or (short and word.startswith(mine))
                                             for (mine, short), word in zip(words, theirs))


def resolve(postcode, street, number, box, near: tuple[float, float] | None = None,
            get: Callable[[str, dict], dict | None] = ask) -> Official:
    """The register's id for an address given in parts (as `identity.address_parts` gives them). A
    building with several numbers ("142-144") is asked as it is written, then by its first number, then
    by its last: UrbIS holds each number by itself and no range, so without this none of them had an
    id, a point, or a building anyone could look up."""
    said = _resolve(postcode, street, number, box, near, get)
    ends = re.fullmatch(r"(\d+[A-Z]?)(?:-\d+[A-Z]?)*-(\d+[A-Z]?)", str(number or ""), re.I)
    for end in ends.groups() if ends and said.outcome == NOT_FOUND else ():
        one = _resolve(postcode, street, end, box, near, get)
        if one.outcome != NOT_FOUND:
            return replace(one, detail=one.detail or f"the register has it as number {end}") if one.outcome == FOUND else one
    return said


def _resolve(postcode, street, number, box, near: tuple[float, float] | None, get: Callable[[str, dict], dict | None]) -> Official:
    """`resolve`, for one house number.
    `near` is the listing's pin: asked with a postcode that has no such street, the Flemish register
    looks through the whole municipality, so an address it has under another postcode is taken
    only when it lies at the pin."""
    where = region(postcode)
    if where is None or not street or not number:
        return Official(NOT_FOUND, detail=f"no register for postcode {postcode}" if where is None else "no street or number")
    postcode, box = str(postcode).strip(), _box(box)
    if where == "flanders":
        params = {"postcode": postcode, "straatnaam": street, "huisnummer": number}
        if box:
            params["busnummer"] = box
        answer = get(FLANDERS, params)
        if answer is None:
            return Official(UNREACHABLE)
        fits: dict[str, Official] = {}                      # every address in the answer that is the one asked for, by id
        for m in answer.get("adresMatches") or []:
            found = (m.get("identificator") or {}).get("objectId")
            name = (((m.get("straatnaam") or {}).get("straatnaam") or {}).get("geografischeNaam") or {}).get("spelling")
            if (found and name and m.get("adresStatus") in IN_USE and _same_street(street, name)
                    and _number(m.get("huisnummer")) == _number(number) and _fold_box(m.get("busnummer")) == _fold_box(box)):
                theirs = str((m.get("postinfo") or {}).get("objectId") or "")
                lat, lon = _point(m)
                fits.setdefault(found, Official(FOUND, f"be-vl:{found}", name, m.get("huisnummer"), m.get("busnummer"), postcode=theirs or None, lat=lat, lon=lon))
        here = [o for o in fits.values() if o.postcode == postcode]
        if len(here) == 1:
            return here[0]
        if not here and len(fits) == 1:
            # Not in the postcode asked: portals write a town's 2800 for a street in 2801. But it
            # may as well be the street of that name in another part of the municipality.
            only = next(iter(fits.values()))
            where = f"the register has it in {only.postcode}, not {postcode}"
            if near is None or None in near or only.lat is None:
                return Official(NOT_FOUND, detail=f"{where}, and there is no pin to check it against")
            apart = metres(near, (only.lat, only.lon))
            if apart > OTHER_POSTCODE_M:
                return Official(NOT_FOUND, detail=f"{where}, {apart / 1000:.1f} km from the listing's pin")
            return Official(FOUND, only.id, only.street, only.number, only.box, where, only.postcode, only.lat, only.lon)
        return Official(NOT_FOUND)
    answered = 0
    for language in ("nl", "fr"):
        answer = get(BRUSSELS, {"spatialReference": "4326", "language": language, "address": f"{street} {number}, {postcode}"})
        if answer is None:
            continue
        answered += 1
        for r in answer.get("result") or []:
            address = r.get("address") or {}
            name, code = (address.get("street") or {}).get("name"), (address.get("street") or {}).get("postCode")
            if (r.get("adNc") and name and code == postcode and _same_street(street, name)
                    and _number(address.get("number")) == _number(number)):
                building = "-".join(str(r["adNc"]).split())
                lat, lon = _degrees(r.get("point"))
                return Official(FOUND, f"be-bru:{building}" + (f"/{_fold_box(box)}" if box else ""), name, address.get("number"), box,
                                lat=lat, lon=lon)
    # Absent only when both answered: a street is found under its own language's name, and the other
    # language answers with other streets, so one answer alone says nothing of the address.
    return Official(NOT_FOUND if answered == 2 else UNREACHABLE)


# ------------------------------------------------------------ which building, for the sun

def _every(url: str, answer: dict) -> list[Official]:
    """All that an answer offers, whatever was asked: the addresses in use that have a point (FOUND), and the streets it names without one
    (NOT_FOUND). For a number it does not have Flanders names the street alone, and Brussels a place between two it has (no `adNc`)."""
    out = []
    for m in answer.get("adresMatches") or [] if url == FLANDERS else ():
        name = (((m.get("straatnaam") or {}).get("straatnaam") or {}).get("geografischeNaam") or {}).get("spelling")
        if name and (m.get("adresStatus") in IN_USE or not m.get("huisnummer")):
            out.append((name, m.get("huisnummer"), (m.get("postinfo") or {}).get("objectId"), _point(m)))
    for r in answer.get("result") or [] if url == BRUSSELS else ():
        address = r.get("address") or {}
        street = address.get("street") or {}
        if street.get("name"):
            out.append((street["name"], address.get("number") if r.get("adNc") else None, street.get("postCode"), _degrees(r.get("point"))))
    return [Official(FOUND if number and lat is not None else NOT_FOUND, None, name, str(number or ""), postcode=str(code or ""), lat=lat, lon=lon)
            for name, number, code, (lat, lon) in out]


def _one_letter_off(a: str, b: str) -> bool:
    """Two names alike but for one letter: "Rue du Modèle" and "Rue de Modèle", "Wilgelaan" and "Wilgenlaan"."""
    a, b = sorted((_fold(a).replace(" ", ""), _fold(b).replace(" ", "")), key=len)
    if len(b) - len(a) > 1:
        return False
    at = next((n for n, (x, y) in enumerate(zip(a, b)) if x != y), len(a))
    return a[at + (len(a) == len(b)):] == b[at + 1:]


_LOT = re.compile(r"\b(lot|kavel)\b", re.I)      # a plot of a new development: its number is none of the street's
_LOT_BOX = re.compile(r"\b(?:lot|kavel)\W*(\d+)", re.I)      # "3, lot 3" is one number said twice; "14, lot 3" is a house number and a lot


def building(postcode, street, number, box, near: tuple[float, float] | None = None,
             get: Callable[[str, dict], dict | None] = ask) -> Official:
    """Locate the building for the sun calculation and the map pin. Only `resolve` identifies
    the home. A different postcode or a variation in the street or box can prevent an exact match
    even when the register returns the right building.

    What the register offers with the same house number is taken when one thing more says it is the one: the street and the postcode are
    both as written, or the ad's pin is near (250 m for the same street or one a letter off; 60 m for any other, and none where the
    register has the street as written, with that number or without). The point is always the register's. A number whose letter the register
    does not have, even when written as a box, is offered without it and marked `ask_pin`.
    The letter may distinguish another building at the same number."""
    offered: list[Official] = []

    def listen(url: str, params: dict) -> dict | None:
        answer = get(url, params)
        offered.extend(_every(url, answer or {}))
        return answer

    said = resolve(postcode, street, number, box, near, listen)
    heard = [o for o in offered if o.outcome == FOUND]
    lot = _LOT.search(f"{street} {number}") or (m := _LOT_BOX.search(str(box or ""))) and m[1] == str(number or "").strip()
    if said.outcome != NOT_FOUND or not heard or lot:
        return said
    pin = None if near is None or None in near else near

    def apart(o: Official) -> float:
        return metres(pin, (o.lat, o.lon)) if pin else math.inf

    def as_written(o: Official) -> bool:
        return _same_street(street, o.street) and o.postcode == str(postcode).strip()

    # Flanders gives no postcode with a street alone: it is one of the town that was asked.
    has_it = any(as_written(o) or _same_street(street, o.street) and not o.postcode for o in offered)
    other_name = -1.0 if has_it else OTHER_NAME_M

    def its(o: Official) -> bool:
        return as_written(o) or apart(o) <= (OTHER_POSTCODE_M if _same_street(street, o.street) or _one_letter_off(street, o.street) else other_name)

    def nearest(*numbers: str) -> Official | None:
        return min((o for o in heard if _number(o.number) in numbers and its(o)), key=apart, default=None)

    mine, letter = _number(number), _fold_box(_box(box)) or ""
    whole = mine + letter if mine.isdigit() and re.fullmatch("[a-z]|bis|ter", letter) else mine       # "220" with box "B" is 220B
    lettered = re.fullmatch(r"(\d+)([a-z]|bis|ter)", whole)
    several = re.findall(r"\d+[a-z]?", mine) if re.fullmatch(r"\d+[a-z]?(-\d+[a-z]?)+", mine) else []
    best = nearest(lettered[0]) if lettered else nearest(mine, *several)
    if best:
        return replace(best, box=box, detail=f"the register has it as {best.street} {best.number}, {best.postcode}")
    best = nearest(lettered[1]) if lettered else None
    if best and ON_THE_POINT_M < apart(best) < math.inf:
        return replace(best, box=box, ask_pin=True, detail=f"the register has no such letter at {best.street} {best.number}, {best.postcode}")
    return said
