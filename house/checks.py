"""Check each quotation and photo against what the judge saw.

Keep the ad key or photo address alongside its number. The numbers can change
between judges. Drop a whole entry if any of its references fails.
"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

LEAST = 3                      # letters and digits that words must have to say where they stand
MOST = 200                     # characters of them
ENTRIES = 5                    # that a verdict holds (schema/verdict.schema.json)
# Leave out links and phone numbers, including those in quotations.
LINK = re.compile(r"https?://|\bwww\.|\b[\w-]+\.(?:be|com|eu|net|org|nl|fr|brussels|vlaanderen)\b", re.I)
PHONE = re.compile(r"(?:\+|\b00)\s?\d{2}(?:[\s./()-]*\d){7,}|\b0\d(?:[\s./-]?\d){7,8}\b")
_ALIKE = str.maketrans({**dict.fromkeys("‘’‚‛`´ʼ", "'"), **dict.fromkeys("“”„‟«»", '"'), **dict.fromkeys("‐‑‒–—−", "-"),
                        **dict.fromkeys(map(chr, (0xAD, 0x200B, 0x200C, 0x200D, 0xFEFF)), None)})


def _plain(text: str) -> str:
    """A text as it is compared: one space for any white, one sign for quotes and dashes that only look otherwise, no capitals."""
    return " ".join(unicodedata.normalize("NFKC", text).translate(_ALIKE).split()).casefold()


def numbered(files: list, urls: list[str]) -> dict[int, str]:
    out = {}
    for f in files or []:
        n = Path(f).stem
        if n.isdigit() and 1 <= int(n) <= len(urls):
            out[int(n)] = urls[int(n) - 1]
    return out


def _place(w, ads: list[dict], photos: dict[int, str]) -> tuple[dict | None, str]:
    """A place as it is kept, or None and why it does not hold."""
    if not isinstance(w, dict) or ("ad" in w) == ("photo" in w):
        return None, "a place is neither words of an ad nor a photo"
    n = w.get("photo", w.get("ad"))
    if type(n) is not int:
        return None, "a place has no number"
    if "photo" in w:
        return ({"photo": n, "url": photos[n]}, "") if n in photos else (None, f"there is no photo {n}")
    if not 1 <= n <= len(ads):
        return None, f"there is no ad {n}"
    words = " ".join(w["words"].split()).strip(' "“”„«».…') if isinstance(w.get("words"), str) else ""
    if len(words) > MOST or len(re.findall(r"\w", words)) < LEAST or _plain(words) not in _plain(ads[n - 1].get("description") or ""):
        return None, f"the words are not in ad {n}"
    return {"ad": n, "listing": ads[n - 1].get("key"), "words": words}, ""


def look_up(answer: dict, doc: dict, photos: dict[int, str]) -> tuple[dict, list[str]]:
    """Check the answer against the document and photos the judge saw.
    Report rejected entries by number so the session hears no words from an ad."""
    if "checks" not in answer:
        return answer, []
    ads, kept, left = doc.get("listings") or [], [], []
    for i, r in enumerate(answer["checks"]):
        places, why = [], "" if 1 <= len(r["where"]) <= 2 else "one place or two say where it is"
        for w in () if why else r["where"]:
            place, wrong = _place(w, ads, photos)
            places.append(place)
            why = why or wrong
        said = " ".join([r["remark"], r["check"], *(p.get("words", "") for p in places if p)])
        why = why or ("it holds a link" if LINK.search(said) else "it holds a phone number" if PHONE.search(said) else "")
        if why:
            left.append(f"checks[{i}]: {why}")
        else:
            kept.append({"where": places, "remark": r["remark"], "check": r["check"]})
    return {**answer, "checks": kept}, left


def given(entries: list | None, photos: dict[int, str]) -> list[dict]:
    """A photo that is not among the final call's files has its address and no number: that judge cannot look at it."""
    number = {url: n for n, url in photos.items()}

    def place(w: dict) -> dict:
        return w if "url" not in w else {**({"photo": number[w["url"]]} if w["url"] in number else {}), "url": w["url"]}
    return [{**r, "where": [place(w) for w in r["where"]]} for r in entries or []]


def joined(first: list | None, second: list | None) -> list[dict]:
    """ENTRIES at most. Where there are more, the assessor's lightest make room: each list has its weightiest first."""
    return [*(first or [])[:ENTRIES - len(second or [])], *(second or [])]
