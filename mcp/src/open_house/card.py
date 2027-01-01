"""Check one to three home verdicts and return the figures the card can display."""

from __future__ import annotations

import re
import unicodedata
from decimal import Decimal
from pathlib import Path

from open_house import costs

URI = "ui://open-house/verdicts.html"
RESOURCE = {"uri": URI, "name": "Home verdicts", "mimeType": "text/html;profile=mcp-app"}
# The two chats give ui.domain different meanings. Put our domain under the key of the directory that asks for it.
META = {"ui": {"prefersBorder": False, "csp": {"connectDomains": [], "resourceDomains": [], "frameDomains": []}, "permissions": {"clipboardWrite": {}}},
        "openai/widgetDomain": "https://open-house.bgezer.com"}
TITLE = "Show home verdicts"
UNSAFE = re.compile(r"<[/!?a-z][^<>]*>|\[[^][]*\]\(|@(?!\d+(?:[.,]\d+)?%)\w|https?://|www\.", re.I)


def read() -> dict:
    return {"contents": [{**RESOURCE, "text": Path(__file__).with_name("verdicts.html").read_text(encoding="utf-8"), "_meta": META}]}


def field(aim: int, about: str) -> dict:
    return {"type": "string", "minLength": 1, "description": f"{about} Aim for {aim} characters."}


FIELDS = {
    "home": field(32, "Short name, distinct ignoring case and spacing. Omit addresses."),
    "score": {"type": "integer", "minimum": 0, "maximum": 100,
              "description": "Guide score. With a firm limit, 0–39 if certain costs exceed it, at most 74 if disputed costs could exceed it or any amount is unknown."},
    "why": field(42, "Deciding fact. Figures welcome. Leave arithmetic to costs."),
    "detail": field(56, "Supporting facts for a single home. Figures welcome."),
    "question": field(100, "Ask the agent what decides a Maybe (40–74). Required for a single Maybe. No contact details. Leave out their limit and the amount left after any payments."),
    "costs": costs.INPUT,
}


def schema(fields: dict) -> dict:
    homes = {"type": "array", "minItems": 1, "maxItems": 3, "items": costs.record(fields, "home", "score", "why"),
             "if": {"maxItems": 1}, "then": {"items": {
                 "if": {"properties": {"score": {"minimum": 40, "maximum": 74}}}, "then": {"required": ["question"]}}}}
    return {**costs.record({"homes": homes}),
            "description": "Use visible plain text throughout, including item names. No HTML, links, contact details or control codes."}


TOOL = {
    "name": "show_home_verdicts", "title": TITLE,
    "description": "Add the price and extras, check a firm limit and show one card for one to three homes scored with get_home_grading_guide. "
                   "Skip in a terminal or code editor, or if asked for “text only”. "
                   "Omit ads, photos, other wishes, addresses, contact details and links.",
    "inputSchema": schema(FIELDS),
    "outputSchema": schema({**FIELDS, "costs": costs.OUTPUT}),
    "annotations": {"title": TITLE, "readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
    "_meta": {"ui": {"resourceUri": URI}},
}


def refuse(change: str) -> dict:
    return {"isError": True, "content": [{"type": "text", "text": change}]}


def plain(value: object, key: str) -> str:
    text = " ".join(value.split()) if isinstance(value, str) else ""
    if not costs.visible(text).strip():
        raise ValueError(f"Give visible text for {key}.")
    if UNSAFE.search(text) or any(unicodedata.category(c) in ("Cc", "Cs") for c in text):
        raise ValueError(f"Remove HTML, links, contact details and control codes from {key}.")
    return text


# Compare complete figures, so 610,000 doesn't match 1,610,000 or the 61 in a date.
FIGURE = re.compile(r"(\d{1,3}(?:[., '’_]\d{3})+(?!\d)|\d+)(?:[.,](\d+))?"
                    r"(?: *(k|grand|thousand|mille|duizend|tausend|m|million|e[+-]?\d{1,4})\b)?", re.I)
# "Ft" is the forint. After "in" and the like, 2000 is a year.
SIZE = re.compile(r"[ -]*(?:[Ss]q|m2|qm|ft|feet|vierkante|mètres? carrés?|Quadratmeter)")
YEAR = re.compile(r"(?<![\w-])(?:in|since|sinds|uit|en|depuis|seit)$", re.I)
DATE = re.compile(r"(?<!\d)(?:\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d\d|(?:19|20)\d\d[./-]\d{1,2}[./-]\d{1,2})(?!\d)")
# A number that can be dialled from anywhere has nine digits or more. A pair of years has eight.
PHONE = re.compile(r"(?<!\d)\+?\d(?:[ ()./‐‑–-]*\d){8,14}(?!\w)")
CURRENCY = re.compile(r"dollars?|euros?|pounds?|francs?|pesos?|yen|yuan|rupees?|dinars?|dirhams?|pfund|livres?|pond", re.I)


def is_money(match) -> bool:
    before, after = match.string[max(0, match.start() - 12):match.start()].rstrip(), match.string[match.end():match.end() + 12].lstrip()
    if any(unicodedata.category(c) == "Sc" for c in before[-1:] + after[:1]):
        return True
    words = re.search(r"\w+$", before), re.match(r"\w+", after)
    return any(w and (w[0] in costs.DIGITS or CURRENCY.fullmatch(w[0])) for w in words)


def check_question(question: str, bill: dict) -> None:
    """Refuse what gives their limit or a number to call away. What is left may stand in the ad as another fact, so that is up to the chat."""
    text = " ".join(costs.visible(unicodedata.normalize("NFKC", question)).split()).replace("٬", ",").replace("٫", ".")
    if not all(map(is_money, PHONE.finditer(DATE.sub(" ", text)))):
        raise ValueError("Remove contact details from the question.")
    limit = Decimal(str(bill["limit"])) if "limit" in bill else None
    for match in FIGURE.finditer(text):
        whole, fraction, suffix = match.groups("")
        suffix = suffix.lower()
        scale = suffix[1:] if suffix.startswith("e") else (6 if suffix in ("m", "million") else 3 if suffix else 0)
        digits = re.sub(r"\D", "", whole)
        values = {Decimal(f"{digits}.{fraction}e{scale}")}
        # A single separator before three digits can also mean fractional units.
        if not fraction and re.fullmatch(r"\d{1,3}[.,]\d{3}", whole):
            values.add(Decimal(whole.replace(",", ".") + f"e{scale}"))
        year = re.fullmatch(r"(?:19|20)\d\d", match[0]) and YEAR.search(text[:match.start()].rstrip()) and not is_money(match)
        if limit in values and not year and not SIZE.match(text, match.end()):
            raise ValueError("Leave their limit out of the question.")


def sums(bill: dict) -> list[str]:
    parts = [bill["currency"] + (" per month" if bill["per"] == "month" else "")]
    rows = bill["outcomes"]
    items = {x["name"]: x for x in bill["items"]}
    for name in rows[0]["confirmed"] + rows[-1]["owed"] + rows[0]["missing"]:
        item = items[name]
        amount = "unknown" if item["amount"] is None else f"{item['amount']:,}"
        parts.append(f"{name} {amount}" + (" if owed" if item.get("unsure") else ""))
    if "limit" in bill:
        parts.append(f"{bill['limit']:,} limit")
    lines = [" · ".join(parts)]
    for row in rows:
        missing = " + ".join(row["missing"])
        parts = []
        if row["owed"]:
            parts.append(" + ".join(row["owed"]) + ", if you pay")
            if n := row.get("payments"):
                parts.append(f"{n} payment" + ("s" if n != 1 else ""))
            parts.append(f"{row['amount']:,}")
        label = "before " + missing if missing else "total" if row["owed"] or len(rows) == 1 else "certain"
        parts.append(f"{row['total']:,} {label}")
        if (left := row.get("left")) is not None:
            if left < 0:
                parts.append(("at least " if missing else "") + f"{-left:,} over")
            else:
                parts.append(f"{left:,} left" + (" for " + missing if missing else ""))
        if missing:
            parts.append("total unknown")
        lines.append(" · ".join(parts))
    return lines


def verdict(score: int) -> str:
    return "Worth a visit" if score >= 75 else "Maybe" if score >= 40 else "No"


def summary(homes: list[dict]) -> str:
    def level(a, b):
        return a - b <= 5 and verdict(a) == verdict(b)

    ranked = sorted(homes, key=lambda h: -h["score"])
    all_level = len(ranked) == 3 and level(ranked[0]["score"], ranked[-1]["score"])
    lines = []
    for i, home in enumerate(ranked):
        score = home["score"]
        parts = [home["home"], f"{verdict(score)} ({score}/100)"]
        if all_level and not i:
            parts.append("All level")
        elif not all_level and i and level(ranked[i - 1]["score"], score):
            parts.append(f"Level with {ranked[i - 1]['score']}")
        parts.append(home["why"])
        if "detail" in home:
            parts.append(home["detail"])
        lines.append(" · ".join(parts))
        if "costs" in home:
            lines.extend(sums(home["costs"]))
        if "question" in home:
            lines.append(home["question"])
    if any("costs" in h and "limit" not in h["costs"] for h in homes):
        lines.append("No firm maximum was given for these costs, so they weren't held against one.")
    return "\n".join(lines)


def show(asked: object) -> dict:
    """Reject the entire card on a mismatch. A ceiling can rule out a score, never raise one."""
    if not isinstance(asked, dict) or set(asked) != {"homes"} or not isinstance(asked["homes"], list) or not 1 <= len(asked["homes"]) <= 3:
        return refuse("Send just homes, a list of one to three homes.")
    single = len(asked["homes"]) == 1
    homes, names = [], set()
    for i, one in enumerate(asked["homes"], 1):
        if not isinstance(one, dict) or one.keys() - FIELDS.keys():
            return refuse(f"Use only home, score, why and, if needed, detail, question and costs for home {i}.")
        score = one.get("score")
        if not costs.whole(score, 0, 100):
            return refuse(f"Give home {i} a whole number from 0 to 100 for score.")
        score = int(score)
        try:
            home = {"home": plain(one.get("home"), "home"), "score": score, "why": plain(one.get("why"), "why")}
            if "costs" in one:
                home["costs"] = costs.calculate(one["costs"], score, plain)
            if isinstance(one.get("question"), str):
                check_question(one["question"], home.get("costs", {}))
            if single and "detail" in one:
                home["detail"] = plain(one["detail"], "detail")
            if 40 <= score <= 74 and (single or "question" in one):
                home["question"] = plain(one.get("question"), "question")
        except ValueError as mistake:
            return refuse(f"Home {i} — {mistake}")
        name = costs.name_key(home["home"])
        if name in names:
            return refuse(f"Give home {i} a distinct short name.")
        names.add(name)
        homes.append(home)
    return {"isError": False, "structuredContent": {"homes": homes}, "content": [{"type": "text", "text": summary(homes)}]}
