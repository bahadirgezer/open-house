"""One bill, in one currency. Do the arithmetic in whole minor units, including each possible instalment."""

from __future__ import annotations

import unicodedata
from decimal import Decimal

# ISO 4217 cash currencies, grouped by the number of decimal places in an amount.
DIGITS = {code: places for places, codes in {
    0: "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF",
    2: """AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CNY COP CRC CUP CVE CZK
          DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK
          LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD
          RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD UYU UZS VES WST XCD XCG YER ZAR ZMW ZWG""",
    3: "BHD IQD JOD KWD LYD OMR TND",
}.items() for code in codes.split()}
MAX_ITEMS = 10
MAX_AMOUNT = 100_000_000_000  # even ten three-decimal amounts round-trip through a JSON number
MONEY = {"type": "number", "minimum": 0, "maximum": MAX_AMOUNT}
NUMBER = {"type": "number"}
UNKNOWN = {"type": ["number", "null"]}
NAME = {"type": "string", "minLength": 1, "description": "Short label in the reader's language. Distinct ignoring case and spacing. Figures are fine."}
ITEM = {
    "name": NAME,
    "amount": {**MONEY, **UNKNOWN, "description": "Full amount in major currency units, including all parts. Omit or give null if unknown."},
    "unsure": {"type": "boolean", "description": "True only if it is unclear whether the buyer or tenant owes this extra."},
    "parts": {"type": "integer", "minimum": 2, "maximum": 12, "description": "Only for a positive one-off extra divisible exactly into this many equal payments in the currency. At most one unsure item can have them."},
}


def record(fields: dict, *required: str) -> dict:
    return {"type": "object", "additionalProperties": False, "properties": fields, "required": list(required or fields)}


BILL = {
    "currency": {"type": "string", "enum": sorted(DIGITS), "description": "Use up to two decimals except " +
                 " and ".join(f"{n} for " + ", ".join(code for code in DIGITS if DIGITS[code] == n) for n in (0, 3)) + "."},
    "per": {"type": "string", "enum": ["once", "month"]},
    "limit": {**MONEY, "description": "Only a stated firm maximum covering exactly these items together, in this currency and period. Omit for a target, a different scope or doubt."},
    "items": {"type": "array", "minItems": 1, "maxItems": MAX_ITEMS, "items": record(ITEM, "name"),
              "description": "Start with the price, rent or mortgage payment (positive or unknown, without unsure), then required or disputed extras. Omit optional purchases, duplicates and included items."},
}
INPUT = {**record(BILL, "currency", "per", "items"),
         "description": "One currency and period throughout. Keep monthly costs separate from purchases and deposits."}
NAMES = {"type": "array", "items": NAME}
OUTCOME = record({
    "confirmed": {**NAMES, "description": "Priced items definitely owed, listed once on the opening row."},
    "owed": {**NAMES, "description": "Disputed charges included in amount. Empty for the confirmed sum."}, "amount": NUMBER,
    "payments": {"type": "integer", "description": "Number of equal payments owed on the last named charge."},
    "total": NUMBER, "left": {**NUMBER, "description": "Limit minus total, negative when over. Omitted without a limit."},
    "missing": {**NAMES, "description": "Still unpriced. The total excludes these costs and any overrun is a minimum."},
    "bar": {"oneOf": [record({"room": NUMBER}), record({"covered": NUMBER, "gap": NUMBER})], "description": "Fractions of a shared scale."},
}, "owed", "total", "missing")
OUTPUT = record({**BILL, "items": {**BILL["items"], "items": record(ITEM, "name", "amount")},
                 "outcomes": {"type": "array", "minItems": 1, "items": OUTCOME, "description": "Confirmed, followed by conditional totals."}},
                "currency", "per", "items", "outcomes")


def visible(text: str) -> str:
    """Ignore formatting marks and variation selectors for comparison, preserving the original spelling for display."""
    return "".join(c for c in text if unicodedata.category(c) != "Cf" and c != "\u034f"
                   and not "\ufe00" <= c <= "\ufe0f" and not "\U000e0100" <= c <= "\U000e01ef")


def name_key(name: str) -> str:
    return unicodedata.normalize("NFC", " ".join(visible(name).casefold().split()))


def whole(value: object, low: int, high: int) -> bool:
    # JSON Schema integers include numbers written as 56.0.
    if isinstance(value, Decimal) and not value.is_finite():
        return False
    return type(value) in (int, float, Decimal) and low <= value <= high and value == int(value)


def calculate(bill: object, score: int, plain) -> dict:
    if not isinstance(bill, dict) or bill.keys() - BILL.keys():
        raise ValueError("Use only currency, per, items and an optional firm limit.")
    currency, period, items = bill.get("currency"), bill.get("per"), bill.get("items")
    if not isinstance(currency, str) or currency not in DIGITS or period not in ("once", "month"):
        raise ValueError("Give one currency code and one period (once or month) for the whole bill.")
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_ITEMS:
        raise ValueError(f"Give the price or rent followed by up to {MAX_ITEMS - 1} separate extras.")
    places = DIGITS[currency]
    unit = Decimal(1).scaleb(-places)
    scale = 10 ** places

    def money(value, field):
        if type(value) in (int, float, Decimal):
            number = Decimal(str(value)) if isinstance(value, float) else Decimal(value)
            if number.is_finite() and 0 <= number <= MAX_AMOUNT and number == number.quantize(unit):
                return int(number * scale)
        raise ValueError(f"Give {field} as a number from 0 to {MAX_AMOUNT:,} with at most {places} decimal places for {currency}.")

    def send(value):
        if value is None:
            return None
        return value // scale if value % scale == 0 else value / scale

    def fmt(value):
        return f"{Decimal(value) / scale:,.{places if value % scale else 0}f}"

    limit = money(bill["limit"], "limit") if "limit" in bill else None
    names, lines = set(), []
    fixed, disputed, missing = {}, {}, {}
    for i, item in enumerate(items, 1):
        if not isinstance(item, dict) or item.keys() - ITEM.keys():
            raise ValueError(f"Use only name, amount, unsure and parts for item {i}. Omit included costs and keep one currency and period.")
        name = plain(item.get("name"), "item name")
        key = name_key(name)
        if key in names:
            raise ValueError(f"Give item {i} a distinct name and count each cost once.")
        names.add(key)
        amount = None if item.get("amount") is None else money(item["amount"], f"item {i}")
        if type(item.get("unsure", False)) is not bool:
            raise ValueError(f"Use true or false for unsure on item {i}.")
        if i == 1 and (amount == 0 or item.get("unsure")):
            raise ValueError("Start with the price or rent, positive or unknown, without unsure.")
        if "parts" in item:
            parts = item["parts"]
            if i == 1 or period != "once" or not whole(parts, 2, 12) or not amount or amount % int(parts):
                raise ValueError(f"Use parts only for a one-off extra divisible into 2 to 12 equal payments in {currency}.")
            item = dict(item, parts=int(parts))
        lines.append({**item, "name": name, "amount": send(amount)})
        group = missing if amount is None else disputed if item.get("unsure") else fixed
        group[name] = amount

    sure, extras = sum(fixed.values()), sum(disputed.values())
    rows = []

    def outcome(due, owed, **parts):
        row = dict(total=send(sure + due), owed=owed, missing=list(missing), **parts)
        if owed:
            row["amount"] = send(due)
        if limit is not None:
            room = limit - sure
            row["left"] = send(room - due)
            if not missing and 0 <= room < extras:
                row["bar"] = ({"covered": min(due, room) / extras, "gap": max(0, due - room) / extras}
                              if owed else {"room": room / extras})
        rows.append(row)

    # What is certain, then with every ordinary dispute, then with each payment of the one that can be owed in part.
    outcome(0, [], confirmed=list(fixed))
    plans = {x["name"]: x["parts"] for x in lines if x.get("parts") and x.get("unsure")}
    if len(plans) > 1:
        raise ValueError("Give parts for one unsure item at most, and the others as one amount.")
    owed = [name for name in disputed if name not in plans]
    due = sum(disputed[name] for name in owed)
    if owed:
        outcome(due, owed)
    for name, parts in plans.items():
        for n in range(1, parts + 1):
            outcome(due + disputed[name] // parts * n, [*owed, name], payments=n)
    result = dict(currency=currency, per=period, items=lines, outcomes=rows)
    if limit is None:
        return result

    result["limit"] = send(limit)
    if sure > limit:
        if score >= 40:
            raise ValueError(f"{currency} {fmt(sure)} is certain, {fmt(sure - limit)} over the {fmt(limit)} limit. Use No (0–39).")
        del rows[1:-1]  # No choice between them changes the verdict.
    elif score >= 75 and (missing or sure + extras > limit):
        over = sure + extras - limit
        risk = f"disputed costs bring it to {fmt(sure + extras)}, {fmt(over)} over" if over > 0 else "an amount is unknown"
        raise ValueError(f"{currency} {fmt(sure)} is certain, leaving {fmt(limit - sure)} of {fmt(limit)}, but {risk}. Use at most 74 and give the deciding question for Maybe.")
    return result
