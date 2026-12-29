"""Check a judge's verdict: against schema/verdict.schema.json, then against the rules a schema
cannot say. Every problem is one readable sentence that starts with where it is
("fit.light.score: 5 is more than 4"), so a judge can act on it.

The validator knows the part of JSON Schema (draft 2020-12) that the verdict schema uses: `type`
(one or a list, with "null"), `required`, `properties`, `additionalProperties: false`, `enum`,
`const`, `minimum`, `maximum`, `minLength`, `maxLength`, `maxItems`, `items`, and `$ref` to the
file's own `$defs`. Anything else in a schema is a mistake in the schema, and says so.
"""

from __future__ import annotations

import json
import re
from functools import cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERDICT_SCHEMA = ROOT / "schema" / "verdict.schema.json"
FINAL_SCHEMA = ROOT / "schema" / "final.schema.json"

TIERS = ("no", "maybe", "opportunity")  # low to high
STAGES = ("screen", "assess", "final")
FIT = ("location", "space", "light", "energy", "condition", "outdoor", "price")

_KNOWN = {"$schema", "$id", "$defs", "$ref", "title", "description", "type", "required", "properties",
          "additionalProperties", "enum", "const", "minimum", "maximum", "minLength", "maxLength", "maxItems", "items"}
_ARTICLE = {"integer": "an integer", "number": "a number", "string": "a string", "boolean": "a boolean",
            "array": "an array", "object": "an object", "null": "null"}


@cache
def verdict_schema() -> dict:
    return json.loads(VERDICT_SCHEMA.read_text(encoding="utf-8"))


@cache
def final_schema() -> dict:
    return json.loads(FINAL_SCHEMA.read_text(encoding="utf-8"))


def validate(instance, schema: dict) -> list[str]:
    """Every way `instance` breaks `schema`, as sentences."""
    out: list[str] = []
    _check(instance, schema, schema, "", out)
    return out


def check_verdict(verdict, stage: str, assessor_tier: str | None = None) -> list[str]:
    """Schema first; when the shape is right, the rules beside it."""
    found = validate(verdict, verdict_schema())
    return found or rules(verdict, stage, assessor_tier)


def check_answer(answer, stage: str, assessor_tier: str | None = None) -> list[str]:
    """What is wrong with what a judge wrote: the final call's small answer by its own schema, any other judge's as the verdict it is."""
    if stage != "final":
        return check_verdict(answer, stage)
    return validate(answer, final_schema()) or [*_one_line(answer), *_not_above(answer["tier"], assessor_tier)]


def _one_line(v: dict) -> list[str]:
    texts = {"why": v["why"], **{f"checks[{i}].{name}": r[name] for i, r in enumerate(v.get("checks") or []) for name in ("remark", "check")}}
    return [f"{at}: is more than one line; write one line" for at, text in texts.items() if "\n" in text or "\r" in text]


def _not_above(tier: str, assessor_tier: str | None) -> list[str]:
    if assessor_tier not in TIERS:
        return ["a final verdict needs the assessor's tier to be checked against"]
    return [f'tier: "{tier}" is above the assessor\'s "{assessor_tier}"; a final call may confirm or lower, never raise'] * (TIERS.index(tier) > TIERS.index(assessor_tier))


def rules(v: dict, stage: str, assessor_tier: str | None = None) -> list[str]:
    """What the schema cannot say. Assumes `v` already fits the schema."""
    out = []
    if stage not in STAGES:
        return [f"stage: {stage!r} is not one of {', '.join(STAGES)}"]
    out += _one_line(v)
    for name, d in (v.get("fit") or {}).items():
        if d["score"] is not None and d["basis"] is None:
            out.append(f"fit.{name}.basis: is null, but score is {d['score']}; "
                       "say what the score rests on (facts, text or photos)")
        if d["score"] is None and d["basis"] is not None:
            out.append(f"fit.{name}.basis: is {d['basis']}, but score is null; "
                       "an unknown rests on nothing, so basis must be null")
    if stage == "screen":
        for name in ("fit", "standout", "facts", "checks"):
            if name in v:
                out.append(f"{name}: a screen verdict carries no {name}")
        if v["tier"] != "no":
            out.append('tier: a screen verdict can only be "no"; leave every other home to the assessor')
        if "rule" not in v:
            out.append("rule: is missing; a screen drop must quote the written rule the home breaks")
        if "evidence" not in v:
            out.append("evidence: is missing; a screen drop must name the known value that breaks the rule")
        return out
    a = "an assess" if stage == "assess" else f"a {stage}"
    if "fit" not in v:
        out.append(f"fit: is missing; {a} verdict scores all seven dimensions")
    if "standout" not in v:
        out.append(f"standout: is missing; {a} verdict says in one phrase what sets the home apart")
    else:
        out.extend(_standout(v["standout"]))
    if "facts" not in v:
        out.append(f"facts: is missing; {a} verdict says what the ad says of parking and of a tenant")
    else:
        out.extend(_facts(v["facts"]))
    for name in ("rule", "evidence"):
        if name in v:
            out.append(f"{name}: only a screen verdict names {'a rule' if name == 'rule' else 'evidence'}")
    return out + (_not_above(v["tier"], assessor_tier) if stage == "final" else [])


# ---------------------------------------------------------------- standout and facts

# The row on the list shows a home's bedrooms, m², energy label, kWh, distance and price, so its
# standout never names them. Read case-blind, each in its stretch of the phrase: between two
# commas, "and"s or "with"s. Only a plain naming is refused, as every refusal costs a judge another
# look at the photos: "300 m² plot", "two terraces, 8 m² and 5 m²", a garden "40 m deep", a
# "terrace off two bedrooms" and a "garage in the price" all stay.
_NUMBER = r"(?:\d+(?:[.,]\d+)*|one|two|three|four|five|six|seven|eight|nine|ten)"
_BEDROOMS = re.compile(rf"(?<!off )(?<!from )(?<!of )(?<!in )(?<!to )(?<!per )(?<!by )\b{_NUMBER}\b[\s-]*"
                       r"(?:(?!(?:a|an|the|per|for|in|on|of|to|each|every)\b)[a-z]+[\s-]+)?"
                       r"(?:beds?|bedrooms?|bdrms?|slaapkamers?|chambres?)\b", re.I)
_KWH = re.compile(r"kwh(?:\s*(?:/|per)\s*m[²2](?!\w))?", re.I)         # with its "/m²", which is no area
_PER_M2 = re.compile(r"(?:/|\bper\s+)m[²2](?!\w)", re.I)                # a price per m²
_AREA = re.compile(r"(?<![^\W\d_])(?:m[²2]|sqm|sq\.?\s?m|square\s+met(?:re|er)s?)(?!\w)", re.I)
_PART = re.compile(r"\b(?:plot|garden|terrace|roof\s+terrace|balcony|balconies|patio|courtyard|yard|land|grounds|lot|meadow|"
                   r"orchard|woods?|woodland|pond|pool|cellar|basement|attic|mezzanine|garage|carport|parking|workshop|atelier|"
                   r"annexe?|shed|barn|stables?|storage|office|veranda|conservatory|(?:living\s+|bed|bath)?rooms?|kitchen|hall|"
                   r"tuin|terras|perceel|grond|kelder|zolder|jardin|terrasse|terrain|cave|grenier)s?\b", re.I)
_LIVING = re.compile(r"\b(?:living(?!\s+rooms?\b)|habitable|bewoonbare|total|floor\s*area|floorspace|inside|indoors)\b", re.I)
_LABEL = re.compile(r"\b(?:epc|peb|labels?|energy\s+class|energieklasse|energielabel)\b", re.I)
_FAR = re.compile(r"\d\s*(?:km|kilomet(?:re|er)s?|min|mins|minutes?)\b", re.I)
_METRES = re.compile(r"\d\s*(?:m|met(?:re|er)s?)(?!\w)", re.I)
_TOWARDS = re.compile(r"\b(?:from|to(?!\s+the\s+(?:north|south|east|west|front|back|rear)\b)|away|walk|walking|bike|biking|"
                      r"cycle|cycling|ride|drive|driving|station|centre|center|ring|within|near)\b", re.I)
_PRICE = re.compile(r"€|\beur(?:os?)?\b|\b\d+(?:[.,]\d+)?\s?k\b|\b\d{1,3}(?:[.,]\d{3})+\b(?!\s*(?:m[²2]|sqm|sq\.?\s?m|kwh|km|m\b))",
                    re.I)
_BETWEEN = re.compile(r"[,;&|]|\s[-–—]\s|\s(?:and|with|plus|or|but|incl\.?|including)\s", re.I)
_MONTH = re.compile(r"[0-9]{4}-(?:0[1-9]|1[0-2])")


def _standout(s: str) -> list[str]:
    """What is wrong with a standout: more than one line, blank, or naming what the row shows."""
    if "\n" in s or "\r" in s:
        return ["standout: is more than one line; write one line"]
    if not s.strip():
        return ["standout: is blank; say in one phrase what sets the home apart"]
    rest = _PER_M2.sub(" ", _KWH.sub(" ", s))
    # An area measures the part its stretch names, or a part named before it ("two terraces, 8 m²
    # and 5 m²"), and never the living space. The home's own m² is an area with no part.
    home_m2 = any(_LIVING.search(p) or not (_PART.search(p) or _PART.search(rest, 0, m.start()))
                  for m, p in _stretches(rest, _AREA))
    named = [what for what, found in (
        ("the bedrooms", _BEDROOMS.search(s)),
        ("the m²", home_m2),
        ("the energy label", _LABEL.search(s)),
        ("the kWh", _KWH.search(s)),
        ("a distance", _FAR.search(s) or any(_TOWARDS.search(p) for _, p in _stretches(s, _METRES))),
        ("the price", _PRICE.search(s) or _PER_M2.search(_KWH.sub(" ", s))),
    ) if found]
    return [f"standout: names {what}, which the row already shows; say what sets the home apart instead"
            + (', or say what the area measures ("300 m² plot")' if what == "the m²" else "") for what in named]


def _stretches(s: str, pattern: re.Pattern) -> list[tuple[re.Match, str]]:
    """Each match, with the stretch of the phrase it stands in: between two commas, "and"s or "with"s."""
    cuts = [0, *(i for m in _BETWEEN.finditer(s) for i in m.span()), len(s)]
    spans = [(cuts[i], cuts[i + 1]) for i in range(0, len(cuts), 2)]
    return [(m, s[a:b]) for m in pattern.finditer(s) for a, b in spans if a <= m.start() < b]


def _facts(f: dict) -> list[str]:
    out = []
    if f["parking_price"] is not None and f["parking"] != "extra":
        out.append(f'facts.parking_price: is {_show(f["parking_price"])}, but parking is {_show(f["parking"])}; '
                   'a price goes only with "extra", else null')
    named = f["parking"] in ("included", "extra")
    if "parking_kind" not in f:            # the schema lets it be, for the verdicts given before the judges were asked it
        out.append("facts.parking_kind: is missing; say which place it is (closed, open or unsaid), or null where parking is none or unknown")
    elif named != (f["parking_kind"] is not None):
        out.append(f'facts.parking_kind: is {_show(f["parking_kind"])}, but parking is {_show(f["parking"])}; '
                   + ('say which place it is: closed, open, or unsaid when nobody says' if named else 'a kind goes only with "included" or "extra", else null'))
    until = f["let_until"]
    if until is not None and f["tenancy"] != "let":
        out.append(f'facts.let_until: is {_show(until)}, but tenancy is {_show(f["tenancy"])}; '
                   'an end goes only with "let", else null')
    elif until is not None and not _MONTH.fullmatch(until):
        out.append(f"facts.let_until: {_show(until)} is not a month as YYYY-MM; write it as \"2027-06\", "
                   "or null when the ad names no end")
    return out


# ---------------------------------------------------------------- the validator

def _check(x, s: dict, root: dict, path: str, out: list[str]) -> None:
    unknown = set(s) - _KNOWN
    if unknown:
        raise ValueError(f"schema at {path or 'the top'} uses {', '.join(sorted(unknown))}, which this validator does not know")
    if "$ref" in s:
        _check(x, _resolve(s["$ref"], root), root, path, out)
        return
    where = path or "the verdict"
    if "type" in s:
        allowed = [s["type"]] if isinstance(s["type"], str) else list(s["type"])
        if not any(_is(x, t) for t in allowed):
            out.append(f"{where}: {_show(x)} is {_ARTICLE[_type(x)]}; it must be {' or '.join(_ARTICLE[t] for t in allowed)}")
            return
    if "const" in s and x != s["const"]:
        out.append(f"{where}: {_show(x)} is not {_show(s['const'])}")
        return
    if "enum" in s and not any(_same(x, e) for e in s["enum"]):
        out.append(f"{where}: {_show(x)} is not one of {', '.join(_show(e) for e in s['enum'])}")
        return
    if _is(x, "number"):
        if "minimum" in s and x < s["minimum"]:
            out.append(f"{where}: {_show(x)} is less than {s['minimum']}")
        if "maximum" in s and x > s["maximum"]:
            out.append(f"{where}: {_show(x)} is more than {s['maximum']}")
    if isinstance(x, str):
        n = len(x)
        if "minLength" in s and n < s["minLength"]:
            out.append(f"{where}: is empty; it needs at least {s['minLength']} character" + ("s" if s["minLength"] > 1 else "")
                       if n == 0 else f"{where}: is {n} characters; at least {s['minLength']}")
        if "maxLength" in s and n > s["maxLength"]:
            out.append(f"{where}: is {n} characters; at most {s['maxLength']}")
    if isinstance(x, list):
        if "maxItems" in s and len(x) > s["maxItems"]:
            out.append(f"{where}: has {len(x)} items; at most {s['maxItems']}")
        if "items" in s:
            for i, item in enumerate(x):
                _check(item, s["items"], root, f"{path}[{i}]", out)
    if isinstance(x, dict):
        props = s.get("properties", {})
        for name in s.get("required", []):
            if name not in x:
                out.append(f"{_join(path, name)}: is missing")
        if s.get("additionalProperties") is False:
            for name in x:
                if name not in props:
                    out.append(f"{_join(path, name)}: is not a field allowed here")
        for name, value in x.items():
            if name in props:
                _check(value, props[name], root, _join(path, name), out)


def _resolve(ref: str, root: dict) -> dict:
    if not ref.startswith("#/"):
        raise ValueError(f"only references inside the schema are known, not {ref}")
    node = root
    for part in ref[2:].split("/"):
        node = node[part]
    return node


def _join(path: str, name: str) -> str:
    return f"{path}.{name}" if path else name


def _type(x) -> str:
    if x is None:
        return "null"
    if isinstance(x, bool):
        return "boolean"
    if isinstance(x, int):
        return "integer"
    if isinstance(x, float):
        return "integer" if x.is_integer() else "number"
    if isinstance(x, str):
        return "string"
    if isinstance(x, list):
        return "array"
    if isinstance(x, dict):
        return "object"
    return type(x).__name__


def _is(x, t: str) -> bool:
    kind = _type(x)
    return kind == t or (t == "number" and kind == "integer")


def _same(a, b) -> bool:
    return _type(a) == _type(b) and a == b


def _show(x) -> str:
    text = json.dumps(x, ensure_ascii=False)
    return text if len(text) <= 60 else text[:57] + "..."
