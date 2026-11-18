"""The text screen: before any photo, the screener reads many homes at once, one line of facts
each, against the hunt's words, and leaves out only what a line of them already rules out. A line says
where the home is: the nearer city's centre and the nearest station, or one part per place.

Its answer is one JSON array, every home of the screen exactly once:
``{"id": ..., "keep": true}``, or ``{"id": ..., "keep": false, "why", "rule", "evidence"}`` where
``rule`` quotes those words as they were written (checked here against the hunt's guidance as the run
holds it, case, spacing, quote marks and Markdown's * and ` aside) and ``evidence`` is the known
value that breaks the line. A home left out becomes a
``screen`` verdict, ``no``, on the site; a kept home goes to the assessor. An unknown never leaves
a home out: that is the screener's rule, and a home with no stated value has nothing to quote.
"""

from __future__ import annotations

from collections import Counter

from house.rules import plain

WHY_MAX = 140
QUOTE_MAX = 200
TEXT = 300       # characters of the ad's text in a row


def _v(x) -> str:
    """A fact for a row: unknown is ?, ads that disagree show every value."""
    if x is None or x == "":
        return "?"
    if isinstance(x, dict):
        return "/".join(str(v) for v in x.values())
    return str(x)


def _words(x) -> str:
    """A name in a row: one line, and a | never adds a part."""
    return " ".join(str(x or "?").replace("|", "/").split())


def _where(a: dict) -> list[str]:
    """Where it is: the nearest city's centre and the nearest station, or one part per place, in
    the order the hunt added them ("School 1.8 km", or "Station: Mechelen 2.4 km", which names the
    nearest of the place's locations)."""
    if "places" in a:
        return [(f"{_words(p.get('name'))}: {_words(p['nearest'])}" if p.get("nearest") else _words(p.get("name")))
                + f" {_v(p.get('km'))} km" for p in a["places"]]
    return [f"{(a.get('city') or '?').title()}, centre {_v(a.get('centre_km'))} km",
            f"{a.get('station') or 'station ?'} {_v(a.get('station_km'))} km"]


def row(doc: dict) -> str:
    """One home in one line, no address: id | where it is: the nearest city's centre and the
    nearest station, or one part per place | type | price | bedrooms | living m² | price per m² |
    EPC | garage, indoor and outdoor places | build year | condition | postcode | the start of the
    ad's text."""
    h, a = doc["home"], doc["around"]
    live = [l for l in doc.get("listings") or [] if not l.get("gone")] or doc.get("listings") or []
    text = next((l["description"] for l in live if l.get("description")), "")
    text = " ".join(str(text).replace("|", "/").split())[:TEXT]
    return " | ".join([
        doc["id"],
        *_where(a),
        _v(h.get("type")), f"€{_v(h.get('price'))}", f"{_v(h.get('bedrooms'))} bed", f"{_v(h.get('living_m2'))} m²",
        f"€{_v(a.get('price_per_m2'))}/m²", f"EPC {_v(h.get('epc_label'))} {_v(h.get('epc_kwh'))} kWh/m²",
        f"garage {_v(h.get('garage_box'))}, indoor {_v(h.get('parking_indoor'))}, outdoor {_v(h.get('parking_outdoor'))}",
        f"built {_v(h.get('build_year'))}", f"condition {_v(h.get('condition'))}", f"pc {_v(h.get('postcode'))}", text])


def rows(docs: list[dict]) -> str:
    return "".join(row(d) + "\n" for d in docs)


def problems(answer, ids: list[str], words: str) -> list[str]:
    """Every way an answer breaks the screen's rules, one sentence each, starting with where."""
    if not isinstance(answer, list) or not all(isinstance(a, dict) for a in answer):
        return ["the answer: must be a JSON array, one object per home"]
    # A list or an object cannot even be counted. It costs the screener one answer like any other mistake.
    out = [f"answer {n}: id must be a string" for n, a in enumerate(answer, 1) if not isinstance(a.get("id"), str)]
    if out:
        return out
    counts = Counter(a["id"] for a in answer)
    out += [f"{i}: is missing; answer for every home exactly once" for i in ids if not counts[i]]
    for i, n in counts.items():
        if i not in ids:
            out.append(f"{i}: is no home of this screen")
        elif n > 1:
            out.append(f"{i}: is answered {n} times; answer for it once")
    said = plain(words)
    for a in answer:
        i = a.get("id")
        if i not in ids or counts[i] > 1:
            continue
        keep = a.get("keep")
        if not isinstance(keep, bool):
            out.append(f"{i}.keep: must be true or false")
            continue
        if keep:
            continue
        rule, evidence, why = a.get("rule"), a.get("evidence"), a.get("why")
        if not isinstance(rule, str) or not rule.strip():
            out.append(f"{i}.rule: is missing; quote the line of the hunt's guidance it breaks")
        elif len(rule) > QUOTE_MAX:
            out.append(f"{i}.rule: is {len(rule)} characters; at most {QUOTE_MAX}: quote the part that decides")
        elif plain(rule) not in said:
            out.append(f'{i}.rule: "{rule}" is not in the hunt\'s guidance; quote the line it breaks exactly as written')
        if not isinstance(evidence, str) or not evidence.strip():
            out.append(f"{i}.evidence: is empty; name the known value that breaks the line")
        elif len(evidence) > QUOTE_MAX:
            out.append(f"{i}.evidence: is {len(evidence)} characters; at most {QUOTE_MAX}")
        if not isinstance(why, str) or not why.strip():
            out.append(f"{i}.why: is empty; say in one line why it is left out")
        elif "\n" in why or "\r" in why:
            out.append(f"{i}.why: is more than one line; write one line")
        elif len(why) > WHY_MAX:
            out.append(f"{i}.why: is {len(why)} characters; at most {WHY_MAX}")
    return out


def verdict(a: dict) -> dict:
    """A home the screener left out, as a screen verdict (schema/verdict.schema.json)."""
    return {"tier": "no", "score": 0, "why": a["why"], "tradeoffs": [], "unknowns": [], "red_flags": [], "energy": None,
            "rule": a["rule"], "evidence": a["evidence"]}


