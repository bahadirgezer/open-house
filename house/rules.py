"""Before any judge: the lines of a hunt's guidance that code can apply to a home's facts, with no model.

A rule is on only while its line stands in the guidance, word for word (case, spacing and quote
marks aside): take the line out, and the rule stops. A home a rule leaves out gets a ``screen``
verdict, ``no``, naming the line and the known value that breaks it, sent with the input it was
read on: nothing vanishes unseen, and the site shows why. An unknown never leaves a home out.

    home   "A home to live in ourselves": the ad sells an annuity or bare ownership,
           which is no home to live in

The rule on the ride went when hunts got places: a home farther than a place's
limit is outside the hunt's search, and the queue never reads it (judge.queue).
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

NOT_A_SALE = re.compile(r"\b(lijfrente|naakte eigendom|vruchtgebruik|viager|nue[- ]propri[ée]t[ée]|usufruit)\b", re.I)


@dataclass(frozen=True)
class Rule:
    name: str
    line: str     # of the guidance, verbatim: the rule is on only while this stands in it


RULES = (
    Rule("home", "A home to live in ourselves"),
)

# The rules that went, each with the line it quoted, which no rule here reads. A rule's Noes stay on the site after it
# goes: the ride rule's still quote its line, and the site shows them as not judged
# (site/worker/store.ts RIDE_LINE, whose test pins it to this).
RETIRED = (
    Rule("ride", "The nearer to a station, the better."),
)


@dataclass(frozen=True)
class Drop:
    rule: str        # the rule's name
    line: str        # the line of the guidance it reads
    evidence: str    # the known value that breaks it
    why: str

    def verdict(self) -> dict:
        """As a screen verdict: `no`, with the line and the value (schema/verdict.schema.json)."""
        return {"tier": "no", "score": 0, "why": self.why[:140], "tradeoffs": [], "unknowns": [], "red_flags": [],
                "energy": None, "rule": self.line[:200], "evidence": self.evidence[:200]}


def spec() -> str:
    """Everything the rules decide by, so a changed rule is a new version of them. Rules 2 have the
    home rule alone: the version moves once, so the home rule's own drops are read again by the rules,
    with no judge, and a ride drop that a looser limit lets in goes to the judges."""
    return f"rules 2 | home: {NOT_A_SALE.pattern}"


def plain(text: str) -> str:
    """For finding a quote in the words: case, runs of spaces, curly quote marks and Markdown's * and `
    aside, so a quote of **bold** words matches without them."""
    for curly, straight in (("’", "'"), ("‘", "'"), ("“", '"'), ("”", '"')):
        text = text.replace(curly, straight)
    return " ".join(text.replace("*", "").replace("`", "").split()).casefold()


def active(words: str) -> list[Rule]:
    said = plain(words)
    return [r for r in RULES if plain(r.line) in said]


def version(words: str) -> str:
    """Who left a home out: these rules, on these words. Either changing reads those homes again."""
    return hashlib.sha256(f"{spec()}\n{words}".encode("utf-8")).hexdigest()[:12]


def check(doc: dict, words: str) -> Drop | None:
    """The first rule a home breaks, from its judge input (judge.build_input(home, hunt).doc), or None."""
    for rule in active(words):
        if rule.name == "home":
            text = " ".join(l.get("description") or "" for l in doc.get("listings") or [])
            m = NOT_A_SALE.search(text)
            if m:
                return Drop(rule.name, rule.line, f'the ad says "{m.group(0)}"',
                            "Not a home to live in: sold as an annuity or bare ownership")
    return None
