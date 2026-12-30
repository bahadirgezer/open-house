"""Settle conflicting facts before judging a home.

A live ad comes first, then its words and the facts that fit together.
Add compulsory purchases to the lowest price box. Keep the box alone for price per m².
Keep unresolved values by source and say what was set aside.
"""

from __future__ import annotations

import re
from itertools import combinations

from house import parking, price, words
from house.sources import REGISTRY

SITE = {s["name"]: s["label"] for s in REGISTRY}
MOST_KWH = 2_000          # Ignore implausible figures per m².
LATE = 2024               # A fixed cut-off keeps inputs stable at New Year.
# The state of a home in the sites' own words, worst first: of two the more modest is told, and the photos decide.
STATES = (("TO_RESTORE",), ("TO_RENOVATE", "Te renoveren"), ("TO_BE_DONE_UP", "Op te frissen"), ("GOOD", "Goede staat", "Normaal"), ("Zeer goede staat", "Uitstekend"),
          ("AS_NEW",), ("JUST_RENOVATED", "Gerenoveerd", "Volledig gerenoveerd"), ("FIRST_TIME_USED", "Nieuwbouw", "Nieuw pand"))
ADDRESS = ("postcode", "street", "number", "box")
NUMBERS = {"price": 1, "living_m2": 1, "plot_m2": 1, "epc_kwh": 0, "bedrooms": 0, "build_year": 1000}      # the least a form's number can be: a box nobody filled in says 0
THING = {"place": "the place for a car", "store": "the cellar or store room", "furniture": "the furniture", "other": "what else is sold with it"}
WORST = {"flood_g": "DCBA", "flood_p": "DCBA"}


def _euro(n: int) -> str:
    return f"€{n:,}"


def _and(names: list[str]) -> str:
    return " and ".join([", ".join(names[:-1]), names[-1]] if len(names) > 1 else names)


def _same(v):
    return v.strip().casefold() if isinstance(v, str) else v


def _given(name: str, data: dict):
    """What a form gives for a fact, or None: an empty box, and a number that is no number or can be none, are nothing."""
    v = data.get(name)
    if v in (None, "") or isinstance(v, (dict, list)):
        return None
    if name in NUMBERS and (isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or v < NUMBERS[name]):
        return None
    return v


class _Ads:
    """The ads that count, each with what its form and its words say."""

    def __init__(self, listings: list[dict]):
        live = [l for l in listings if not l.get("gone")] or listings
        # An ad known only from an alert mail is as it was on the day of the mail: nobody reads it again, so it speaks where no ad on a site does.
        read = [l for l in live if (l.get("data") or {}).get("detail") != "mail"]
        self.mails, live = [(l, l.get("data") or {}) for l in live if l not in read] if read else [], read or live
        self.ads = []
        for l in live:
            data = l.get("data") or {}
            try:
                text = data.get("description")
                if not isinstance(text, str | None):
                    raise TypeError(f"expected text, got {type(text).__name__}")
                facts = words.of(text)
            except Exception as e:
                price.log_once(f"{l['key']}: cannot read description ({type(e).__name__}: {e})")
                data, facts = {**data, "description": None}, words.of(None)
            self.ads.append((l, data, facts))
        self.old = sum(bool(l.get("gone")) for l in listings) if any(not l.get("gone") for l in listings) else 0
        self.several = any("several" in w for _, _, w in self.ads)

    def form(self, name: str) -> list[tuple[str, object]]:
        """[(site, value)] of every ad whose form gives it; an alert mail fills what no other says."""
        return [(l["source"], v) for l, d, _ in self.ads if (v := _given(name, d)) is not None] or [(l["source"], v) for l, d in self.mails if (v := _given(name, d)) is not None]

    def words(self, name: str) -> dict:
        """{value: [site]} of what the words say. Of a house, not what they say of a flat in it."""
        out: dict = {}
        for l, d, w in self.ads:
            if name == "bedrooms" and d.get("type") == "house" and re.search(r"ap+art|flat|studio", w.get(name, {}).get("quote", ""), re.I):
                continue
            if w.get(name, {}).get("listed") and any(v >= w[name]["is"] for _, v in self.form(name)):
                continue                                            # a list of rooms may leave one out: it is believed where it names more than the form
            if name in w and w[name]["is"] is not None:
                out.setdefault(w[name]["is"], []).append(l["source"])
        return out

    def named(self, name: str, value) -> bool:
        """Whether a value a form gives stands somewhere in the words of an ad."""
        return any(value in w["named"][name] for _, _, w in self.ads)

    def by(self, name: str) -> dict:
        """Every value by its source, as it is told where it is open."""
        stated = self.form(name)
        sources = [s for s, _ in stated]
        keys = [l["key"] for l, d, _ in self.ads if _given(name, d) is not None] or [l["key"] for l, d in self.mails if _given(name, d) is not None]
        return {(k if sources.count(s) > 1 else s): v for (s, v), k in zip(stated, keys)}


def _site(name: str) -> str:
    return SITE.get(name, name.replace("-", " ").title() if name.startswith("site-") else name)


def _sites(pairs, value) -> str:
    return _and(list(dict.fromkeys(_site(s) for s, v in pairs if _same(v) == _same(value))))


def _forms(pairs) -> str:
    """"Site A's form says A, Site B's B": what the forms say, for the sentence that sets it aside."""
    values = list(dict.fromkeys(v for _, v in pairs))
    return ", ".join(f"{_sites(pairs, v)}'s form says {v}" for v in values)


def _letter(label) -> str:
    return str(label).strip().upper()[:1]


def _goes(scale, label, kwh) -> bool:
    """Whether a label may stand for an energy use: an ad rounds, so one within 1 of a limit goes with either letter."""
    if scale is None or label is None or kwh is None:
        return True
    _, bands, last = scale
    def of(k):
        return next((letter for letter, top in bands if k <= top), last)
    return _letter(label) in {of(kwh + d)[0] for d in (-1, 0, 1)}


def settle(home: dict, listings: list[dict], scale=None) -> dict:
    """`home`: the home's own row. `scale`: its region's energy scale, or None."""
    a, facts, said, material = _Ads(listings), {}, [], False

    def tell(sentence: str, weighs: bool = True) -> None:
        nonlocal material
        said.append(sentence)
        material = material or weighs

    # The judge counts compulsory purchases only. A box taken for a typing error counts for nothing.
    box = a.form("price")
    typed = price.slips([(v, d.get("description")) for _, d, _ in a.ads if (v := _given("price", d))])
    kept = [(s, v) for s, v in box if v not in typed]
    alone = min((v for _, v in kept), default=None)
    places, purchases = [], []
    for l, d, _ in a.ads:
        v = _given("price", d)
        place, extras = price.read_ad(l["key"], d.get("description"), v)
        if place:
            places.append(place)
        purchases.append((v, extras))
    sold = price.together(purchases, alone)
    owed = [t for t in sold if t["must"]]
    if box:
        facts["price"] = pay = alone + sum(t["price"] for t in owed)
        sums = {alone + sum(t["price"] for t in some) for n in range(len(sold) + 1) for some in combinations(sold, n)}
        others = [v for v in dict.fromkeys(v for _, v in kept) if v not in sums]
        lowest = f"the lowest it is offered for, on {_sites(box, alone)}; " + ", ".join(f"{_euro(v)} on {_sites(box, v)}" for v in others) + "." if others else "in the price box."
        if owed:
            with_it = _and([THING[t["what"]] + " for " + _euro(t["price"]) for t in owed])
            tell(f"price: {_euro(pay)} to pay. The home is {_euro(alone)}, {lowest} With it must be bought: {with_it}.")
        elif others:
            tell(f"price: {_euro(alone)}, {lowest}")
        if typed:
            less = _forms([(s, _euro(v)) for s, v in box if v in typed])
            tell(f"price: {_euro(alone)}. {less}, which is taken for a typing error: more than a fifth under an amount that a text names, while no text names it.")
        # Ignore totals the extras explain and older prices when the text confirms the box.
        named = set(a.words("price"))
        if named and not a.several and not named & (sums | {v for _, v in box}):
            tell(f"price: {_euro(alone)}, in the price box. The text names {_euro(max(named))}.")

    # ---- energy: the words' number and letter, else the form's that go together
    label_w, kwh_w, label_f = a.words("epc_label"), {k: v for k, v in a.words("epc_kwh").items() if k <= MOST_KWH}, a.form("epc_label")
    kwh_f = [(s, v) for s, v in a.form("epc_kwh") if isinstance(v, (int, float)) and v <= MOST_KWH]
    kwh = next(iter(kwh_w)) if len(kwh_w) == 1 else None
    # A letter the words name beside a form's own is no word against it; nor is one that does not go with the words' own number.
    label_w = {x: s for x, s in label_w.items() if not any(_letter(v) != _letter(x) and a.named("epc_label", _letter(v)) for _, v in label_f) and _goes(scale, x, kwh)}
    letters_w = {_letter(x) for x in label_w}
    label = None
    if len(letters_w) == 1:
        label = max(label_w, key=len)
    elif letters_w and kwh is not None:
        label = next((x for x in label_w if _goes(scale, x, kwh)), None)
    if label is None and label_f:
        values = list(dict.fromkeys(v for _, v in label_f))
        number = kwh if kwh is not None else next(iter({v for _, v in kwh_f})) if len({v for _, v in kwh_f}) == 1 else None
        fit = [v for v in values if scale is not None and number is not None and _goes(scale, v, number)]
        label = values[0] if len({_letter(v) for v in values}) == 1 else fit[0] if fit and len({_letter(v) for v in fit}) == 1 else None
    # A form's letter that does not go with the number the words give is of no home with that number.
    if kwh_w and kwh is not None and not label_w and label_f and not any(_goes(scale, v, kwh) for _, v in label_f):
        tell(f"energy label: not known. {_forms(label_f)}, which does not go with the {kwh} kWh/m² of the text.")
        label, label_f = None, []
    if label is None and label_f:
        facts["epc_label"] = a.by("epc_label")
    elif label is not None:
        facts["epc_label"] = label
        other = [(s, v) for s, v in label_f if _letter(v) != _letter(label)]
        if not label_f:
            tell(f"energy label: {label}, in the text.", False)
        elif other:
            tell(f"energy label: {label}, " + (f"in the text; {_forms(other)}." if label_w else f"which goes with its energy use; {_forms(other)}."))
    if kwh is None:
        numbers = list(dict.fromkeys(v for _, v in kwh_f))
        fit = [v for v in numbers if _goes(scale, label, v)]
        if numbers and not fit and label_w:                     # the words give a letter alone: the form's number is of no home with that letter
            tell(f"energy use: not known. {_forms([(s, f'{v:g} kWh/m²') for s, v in kwh_f])}, which does not go with label {label}.")
        elif numbers and not fit:                               # a letter and a number of one form that do not go together: nothing here says which
            facts["epc_kwh"] = numbers[0] if len(numbers) == 1 else a.by("epc_kwh")
        elif len(fit) == 1 or fit and max(fit) - min(fit) <= 1:
            kwh = fit[0]
            if len(numbers) > 1 and max(numbers) - min(numbers) > 1:
                tell(f"energy use: {kwh:g} kWh/m², which goes with label {label}; {_forms([(s, f'{v:g}') for s, v in kwh_f if v != kwh])}.")
        elif fit:
            facts["epc_kwh"] = a.by("epc_kwh")
    elif any(abs(v - kwh) > 1.5 for _, v in kwh_f):
        tell(f"energy use: {kwh} kWh/m², in the text; {_forms([(s, f'{v:g}') for s, v in kwh_f if abs(v - kwh) > 1.5])}.")
    elif not kwh_f:
        odd = [(s, f"{v:,.0f}") for s, v in a.form("epc_kwh") if isinstance(v, (int, float))]            # a whole home's use in the box for one m²'s
        tell(f"energy use: {kwh} kWh/m², in the text{f'; {_forms(odd)}, which can be no use a m²' if odd else ''}.", False)
    if kwh is not None:
        facts["epc_kwh"] = kwh

    # ---- the building year: the words'; one of the last years beside a renovation is the renovation's
    year_f, year_w = [(s, v) for s, v in a.form("build_year") if isinstance(v, int) and v > 1000], a.words("build_year")
    years = {v for _, v in year_f}
    renovated = [w["renovated"]["is"] for _, _, w in a.ads if "renovated" in w]
    new = any(_state(c) == len(STATES) - 1 for _, c in a.form("condition")) and any(w.get("new") for _, _, w in a.ads)
    year_w = {y: s for y, s in year_w.items() if y not in renovated}          # one text calls it the building's, another the renovation's
    if len(year_w) == 1:
        facts["build_year"] = next(iter(year_w))
        if not years:
            tell(f"building year: {facts['build_year']}, in the text.", False)
        if years - {facts["build_year"]}:
            newer = max(years) - facts["build_year"] > 20 and renovated
            tell(f"building year: {facts['build_year']}, in the text; {_forms([(s, v) for s, v in year_f if v != facts['build_year']])}" + (", the year of its renovation." if newer else "."), max(years | {facts["build_year"]}) - min(years | {facts["build_year"]}) > 5)
    elif years and renovated and (max(years) >= LATE or max(years) in renovated) and not new:
        tell(f"building year: not known. {_forms([(s, v) for s, v in year_f])}, but the text speaks of a renovation: that is its year, and the building is older.")
    elif len(years) == 1:
        facts["build_year"] = next(iter(years))
    elif years and max(years) <= 1900:
        facts["build_year"] = max(years)                       # the sites' own marks for "the nineteenth century or before"
        tell(f"building year: before {max(years) + 1}: {_forms(year_f)}, as each site writes an old building.", False)
    elif years:
        facts["build_year"] = a.by("build_year")

    # ---- bedrooms and living area: the words', but not of an ad that sells several homes
    for name, unit, near in (("bedrooms", "", 0.0), ("living_m2", " m²", 0.03)):
        form, text = a.form(name), {} if a.several else a.words(name)
        values = {v for _, v in form if isinstance(v, (int, float))}
        what = {"bedrooms": "bedrooms", "living_m2": "living area"}[name]
        if any(a.named(name, x) for x in values) or near and any(abs(n - x) <= 0.1 * x for _, _, w in a.ads for n in w["named"][name] if n not in text for x in values):
            text = {v: s for v, s in text.items() if v in values}
        if name == "living_m2":
            text = {v: s for v, s in text.items() if not values or any(x > 0 and 0.7 <= v / x <= 1.4 for x in values)}
        far = lambda x, y: abs(x - y) > (max(2, near * max(x, y)) if near else 0)
        if len(text) == 1:
            v = next(iter(text))
            close = [x for x in values if not far(x, v)]
            facts[name] = close[0] if close and near else v
            if not values:
                tell(f"{what}: {v}{unit}, in the text.", False)
            if any(far(x, v) for x in values):
                tell(f"{what}: {facts[name]}{unit}, in the text; {_forms([(s, f'{x}{unit}') for s, x in form if far(x, v)])}.")
        elif values and not any(far(x, y) for x in values for y in values):
            facts[name] = min(values)
        elif values:
            facts[name] = a.by(name)
        elif text:                                                      # no form gives it, and the words of the ads differ
            said_by = [(l["source"], l["key"], w[name]["is"]) for l, _, w in a.ads if w.get(name, {}).get("is") in text]
            twice = [s for s, _, _ in said_by]
            facts[name] = min(text) if near and not any(far(x, min(text)) for x in text) else {(k if twice.count(s) > 1 else s): v for s, k, v in said_by}

    # ---- the state, by the forms: the more modest one; the photos say it better
    states = a.form("condition")
    if states:
        facts["condition"] = min((c for _, c in states), key=lambda c: _state(c) if _state(c) is not None else 99)
        if len({_state(c) for _, c in states}) > 1:
            tell(f"state: {facts['condition']}, the more cautious description ({', '.join(f'{_site(s)} {c}' for s, c in states)}). Check the photos.", False)

    # ---- a place for the car: the words, over the forms' counts
    best = parking.best([p for p in places if p["kind"]])
    counts = {n: a.form(n) for n in ("garage_box", "parking_indoor", "parking_outdoor")}
    for name, form in counts.items():
        if form:
            facts[name] = max(v for _, v in form if isinstance(v, (int, float)) or v is True)
    if box and any(t["what"] == "place" for t in owed):
        pass                                                   # said with the price
    elif best and best["how"] == "extra" and any(v for form in counts.values() for _, v in form):
        what = {"closed": "a place inside", "unsaid": "a place", "open": "a place outside"}[best["kind"]]
        tell(f"parking: {what} at a price of its own{', ' + _euro(best['price']) if best['price'] else ''}, in the text; the forms only count it.", False)
    elif not best and places and any(v for name in ("garage_box", "parking_indoor") for _, v in counts[name]):
        tell("parking: no garage, in the text; a form counts one.")
        facts.pop("garage_box", None), facts.pop("parking_indoor", None)      # "Geen garage" says nothing against a place outside

    # ---- where it is: the home's own row, which the register's address has corrected
    for name in ADDRESS:
        form = a.form(name)
        if home.get(name) not in (None, ""):
            facts[name] = home[name]
        elif form:
            facts[name] = form[0][1]

    # ---- the rest, as the forms give it: official figures at their worst, else open where two differ
    for name in ("type", "region", "plot_m2", "epc_ref", "renovation_obligation", "asbestos_cert", "flood_g", "flood_p", "flood_zone"):
        form = a.form(name)
        values = list(dict.fromkeys(v for _, v in form))
        if not values:
            continue
        if len({_same(v) for v in values}) == 1:
            facts[name] = values[0]
        elif name in WORST and all(str(v)[:1] in WORST[name] for v in values):
            facts[name] = min(values, key=lambda v: WORST[name].index(str(v)[:1]))
            tell(f"{name}: {facts[name]}, the worse of two; {_forms([(s, v) for s, v in form if v != facts[name]])}.", False)
        elif name == "renovation_obligation":
            facts[name] = True
        elif name == "epc_ref":
            facts[name] = values[0]                             # a number nobody weighs
        elif name == "type" and home.get("type"):
            facts[name] = home["type"]
        else:
            facts[name] = a.by(name)
    if a.several:
        tell("several homes: this ad sells more than one. The facts here are this home's; what the text says of the others is not.", False)
    if a.old:
        said.append(f"old ads: {a.old} of its ads {'was' if a.old == 1 else 'were'} taken off {'its site' if a.old == 1 else 'their sites'}. Where {'it says' if a.old == 1 else 'they say'} otherwise, count on the ads still there.")
    return {"facts": facts, "settled": said, "material": material, "alone": alone}


def _state(c) -> int | None:
    return next((n for n, names in enumerate(STATES) if c in names), None)
