"""What an ad's own words say of the facts its form has a box for: the energy label and use, the building year, a renovation, the
bedrooms, the living area, a price, a garden, a balcony, a terrace, and whether the ad sells several homes.

By patterns, sentence by sentence, in Dutch, French and English. They speak only where the words give one answer: a missed word leaves the form's value, a wrong one
would replace it with a mistake. Each answer comes with the words it rests on.
"""

from __future__ import annotations

import re

_SENTENCE = re.compile(r"(?<!\d)[.!?;](?!\d)|(?<=\d)[.!?;](?=\s+[A-ZÀ-Ý])|\n+|[•·▪✔✓●■]")
QUOTE = 160

# What a renovation would bring, what the law asks for, or another home's number, is not what this home is.
_NOT_NOW = re.compile(
    r"verplicht|plicht\b|obligation|renoveren (?:tot|naar|binnen)|\bbinnen (?:de )?(?:\d+|vijf|zes) jaar|\bwithin (?:\d+|five|six) years|\bdans les (?:\d+|cinq|six) ans"
    r"|\bna (?:de )?(?:\w+ )?(?:werken|renovatie|verbouwing)|\baprès\b|\bafter (?:the )?(?:works?|renovation)|haalba|achievable|réalisable|simul|potent|verwacht|te behalen|objecti[fv]|streef|\btot (?:een )?(?:epc|peb|label)|vrijgesteld|attribu|vervallen|verlopen|expired|périmé|\bobtenir|en cours\b|\baims?\b|expected|\bwordt\b|\bzal\b|will be|\bsera\b|\bbefore\b|\bv[oó]{1,2}r (?:de )?(?:renovatie|werken|verbouwing)|\bavant\b"
    # An appliance's label, and the parts that all flats share.
    r"|warmtepomp|heat pump|pompe à chaleur|toestel|appliance|électroménager|airco|vaatwas|koelkast|dishwasher|gemene delen|gemeenschappelijke delen|common (?:parts|areas)|parties communes"
    r"|\b(?:20[3-9]\d)\b|\bkan\b|\bcould\b|\bpourrai", re.I)
# A project's range or the labels of several flats: "EPC A or B", "PEB A- tot B+", "PEB G, D, E et G". None of them is this home's.
_RANGE = re.compile(r"(?<![\w'’])[A-G](?:\+{1,2}|-)?\s*(?:,|/|&|\b(?:en|and|et|tot|to|à|of|or|ou)\b)\s*[A-G](?:\+{1,2}|-)?(?![\w'’])")
_KWH = re.compile(r"(?<![\d.,])(\d{1,4})(?:[.,]\d{1,2})?\s*kwh?\s*(?:/|per|\\|par)?\s*\(?\s*m\s*(?:²|2|\^2)", re.I)
_LABEL = re.compile(r"(?:\b(?:EPC|PEB|EPB|[Ee]pc|[Pp]eb|[Ee]pb)\)?(?:[\s-]?(?:label|score|waarde|certificaat|certificate|rating|klasse|classe|class))?|\b(?:[Ee]nergie|[Ee]nergy)[\s-]?(?:label|klasse|class|rating|score)|\b[Ee]nergieprestatie(?:label)?|\b[Cc]lasse [ée]nerg[ée]tique|\bLabel|\blabel)"
                    r"\s*(?:(?:is|est|van|of|:|=|–|-|\()\s*){0,3}(?:(?:label|klasse|classe|class|score|cat[ée]gorie)\s*:?\s*)?[“\"'‘(]?([A-G](?:\+{1,2}|-(?!\w))?)(?![\w'’+]|-\w)")
# The use beside a label, without its unit or with half of it: "EPC rating: B (131)", "EPB: D (175 Kwh - 40 Co2)", "PEB B : 220 kwh/an".
_BESIDE = re.compile(r"\b(?:EPC|PEB|EPB)\b[^.\n]{0,24}?[A-G][+-]{0,2}\s*(?:\(\s*|:\s*:?\s*)(\d{2,3})(?![.,]?\d{3})(?:[.,]\d{1,2})?\s*(?:\)|kwh\b)", re.I)
_ENERGY = re.compile(r"\b(?:EPC|PEB|EPB|[Ee]pc|[Pp]eb|[Ee]pb|[Ee]nergie\w*|[Ee]nergy|[ÉEée]nerg[ée]tique|[Ll]abel)\b")
_LETTER = re.compile(r"(?<![\w'’])([A-G])(?:\+{1,2}|-)?(?![\w'’])")
_OF_FLOODS = re.compile(r"\b[PG][\s-]?(?:score|waarde|label)|overstroming|flood|inondation|watertoets", re.I)
_BUILT = re.compile(r"\b(?:bouwjaar|(?:gebouwd|opgetrokken) (?:in|rond|omstreeks)|built (?:in|around|circa)|year (?:of construction|built)|construction year|construite? (?:en|vers)|année de construction"
                    r"|(?:gebouw|residentie|woning|huis|pand|appartement\w*|building|residence|house|condominium|immeuble|résidence|maison|villa)\b[^.,;\n]{0,25}?\b(?:daterend (?:van|uit)|datant de|dating (?:from|back to)|dateert (?:van|uit)|uit|de|from))"
                    r"\s*(?::|van|uit|in|de|±|\+/-|ca\.?|circa|rond)?\s*((?:18|19|20)\d\d)\b(?!\s?(?:m²|m2|€|eur))", re.I)
_A_PART = re.compile(r"keuken|kitchen|cuisine|badkamer|bathroom|salle de bain|ra(?:am|men)\b|windows?|ch[âa]ssis|fen[êe]tre|\bdak|roof|toit|ketel|boiler|chaudi[èe]re|gevel|facade|façade|straat|street|\brue\b|lift|ascenseur|elektri|electri|vloer", re.I)
_ONE_FLOOR = re.compile(r"gelijkvloers|verdieping|\bfloor\b|étage|rez-de|niveau|souterrain|kelder|duplex", re.I)
_RENOVATED = re.compile(r"\b(?:gerenoveerd|vernieuwd|verbouwd|renovated|refurbished|rénovée?s?|renovatie|renovation|rénovation)\b[^.;\n]{0,25}?\b((?:19|20)\d\d)\b|\b((?:19|20)\d\d)\b[^.;\n]{0,18}?\b(?:gerenoveerd|vernieuwd|renovated|refurbished|rénovée?)\b", re.I)
_RENOVATION = re.compile(r"\b(?:volledig|totaal|grondig|recent|fully|completely|entirely|recently|entièrement|totalement|récemment|complètement)\s*(?:\w+\s+){0,2}(?:ge)?r[ée]nov\w*|totaalrenovatie|\b(?:gerenoveerd|renovated|rénovée?s?)\b|total renovation|rénovation complète", re.I)
_NEW = re.compile(r"nieuwbouw|new[\s-]?build|new construction|newly built|neuve?s?\b(?! p)|construction neuve|in aanbouw|under construction|op plan|off[\s-]?plan|sur plan|oplevering|eerste bewoner|first occup|btw[\s-]?(?:regime|stelsel)|21 ?% (?:btw|tva|vat)", re.I)
_NUMBER = {"een": 1, "één": 1, "eén": 1, "twee": 2, "drie": 3, "vier": 4, "vijf": 5, "zes": 6, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5, "six": 6, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
_N = r"(\d|een|één|eén|twee|drie|vier|vijf|zes|une|deux|trois|quatre|cinq|six|one|two|three|four|five)"
_HOME = r"(?:\w*appartement|\w*woning|huis|flat|duplex|penthouse|villa|maison|apartment|house|home|property|studio|triplex|loft|bel-étage|dakappartement)"
# The count of the home as a whole stands beside the word for the home: "2-bedroom flat", "appartement met 3 slaapkamers", "maison 4 chambres". One bedroom in a sentence about a floor is no count.
_BEDS = re.compile(rf"(?<![\w,./-]){_N}[\s-]+(?:slaapkamer|bedroom|chambre|slk|slpk)s?[\s-]*{_HOME}\b"
                   rf"|\b{_HOME}\s+(?:van\s+\S+\s+m²\s+)?(?:met|with|de|à|avec|:|-|–)?\s*{_N}[\s-]+(?:[^\W\d_]+[\s-]+){{0,2}}?(?:slaapkamers|bedrooms|chambres|slpks?|slks?)\b", re.I)
_NOT_ITS_BEDS = re.compile(r"\bkan\b|kunnen|mogelijk|omgevormd|oorspronkelijk|vroeger|potentieel|\bextra\b|bijkomende|andere|overige|possib|pourrai|transform|aménageable|supplémentaire|à l'origine|\bcould\b|\bcan\b|convert|potential|additional|other|original"
                           r"|\b(?:or|of|ou|à|tot|to|en|et|and) (?:\d|two|three|twee|drie|deux|trois)\b|\d\s*(?:à|-|/|of|ou|or|tot|to|en|et|and)\s*\d|\bunits?\b|\bstudio|appartementen\b|appartements\b|apartments\b|\bflats\b|residentie\b|résidence\b|beschikbaar|disponible|verdieping|étage|floor|niveau|waarvan|dont|of which|\blegal|officie|officially|derde|vierde|third|fourth|troisi[eè]me|quatri[eè]me|mezzanine|zolder|attic|grenier|combles|erkend|vergund|stedenbouw|urbanis|recogni|reconnu", re.I)
# A bedroom by its number in a list of rooms: "slaapkamer 1 (12 m²), slaapkamer 2 (9 m²)", "2de slaapkamer". Not its size: "slaapkamer 4 m²", "slaapkamer 3 x 4".
_BED_NO = re.compile(r"\b(?:slaapkamer|slpk|slk|chambre|bedroom)\s*(?:n[°r.]*\s*)?([1-6])\b(?!\s?(?:m²|m2|x\s?\d)|[.,]\d)|\b([1-6])(?:e|de|ste|st|nd|rd|th|ère|ième|ème)\s+(?:slaapkamer|slpk|slk|chambre|bedroom)\b", re.I)
_MAYBE_A_ROOM = re.compile(r"\bkan\b|kunnen|mogelijk|omgevormd|omvormen|om te (?:vormen|bouwen)|verbouwen|potenti|possib|pourrai|transform|aménageable|\bcould\b|\bcan\b|convert|oorspronkelijk|vroeger|à l'origine|original", re.I)
_BEDS_NAMED = re.compile(rf"(?<![\w,./-]){_N}[\s-]+(?:[^\W\d_]+[\s-]+){{0,3}}?(?:slaapkamer|bedroom|chambre|slk|slpk)", re.I)
_ONE_BED = re.compile(r"\b(?:a|the|een|de|une|la)\s+(?:[^\W\d_]+\s+){0,2}(?:slaapkamer|bedroom|chambre)\b(?!s)", re.I)
_SQUARE = re.compile(r"(?<![\d.,])(\d{2,3})(?:[.,]\d{1,2})?\s?m\s?(?:²|2)", re.I)
_WITH_OTHER = re.compile(r"(?:inclusief|incl\.?|including|y compris|avec) (?:\w+ ){0,2}(?:garage|terras|terrace|kelder|cellar|cave|tuin|garden)", re.I)
_AREA = re.compile(r"\b(?:bewoonbare? (?:oppervlakte|opp\.?)|woonoppervlakte|netto[\s-]?(?:vloer|woon)?oppervlakte|total living area|habitable (?:surface|area|space)|surface habitable|superficie habitable)\b[^\d\n]{0,25}(\d{2,3})(?:[.,]\d{1,2})?\s?m\s?(?:²|2)", re.I)
_PRICE = re.compile(r"\b(?:vraagprijs|richtprijs|verkoopprijs|asking price|guide price|sale price|selling price|prix (?:de vente|demandé|indicatif)|prijs(?: appartement| woning)?|price|prix)\b\s*(?:(?:is|van|of|bedraagt|:|=|-)\s*){0,2}€?\s?(\d{3}(?:[.,\s\u00a0]\d{3})+|\d{6,7})(?!\d)", re.I)
_NOT_ITS_PRICE = re.compile(r"grond|terrain|\bland\b|btw|tva|\bvat\b|ruwbouw|vanaf|à partir|\bfrom\b|vroeger|was\b|oude prijs|ancien prix|waarde", re.I)
_GARDEN = re.compile(r"\b(?:\w*tuin(?:tje|en)?|gardens?|jardins?|jardinet|gazon|lawn)\b", re.I)
_NO_GARDEN = re.compile(r"\b(?:geen|zonder|no|sans|pas de|without) (?:\w+ )?(?:tuin|garden|jardin)", re.I)
_NOT_ITS_GARDEN = re.compile(r"tuincentrum|plantentuin|kruidtuin|botanische|jardin botanique|botanical|proeftuin|moestuinen in|tuinen van|uitzicht op|zicht op|vue sur|view (?:of|over|on)|overlooking|gemeenschappelijke? (?:\w+ )?tuin|communal|shared garden|jardin (?:commun|partagé)|speeltuin|tuinwijk|cité[- ]jardin", re.I)
_BALCONY = re.compile(r"\b(?:balkon(?:netje|s)?|balcon(?:s|y|ies)?)\b", re.I)
_TERRACE = re.compile(r"\b(?:\w*terras(?:je|sen)?|terraces?|terrasses?)\b", re.I)
_SEVERAL = re.compile(r"\b(?:nog|only|slechts|encore|still)?\s*(?:\d+|twee|drie|vier|vijf|two|three|four|five|deux|trois|quatre|cinq|enkele|several|plusieurs)\s+(?:\w+\s+){0,2}(?:appartementen|apartments|appartements|units?|wooneenheden|flats|studio['’]?s|woningen|logements|lots)\s+(?:\w+\s+){0,3}(?:te koop|beschikbaar|for sale|available|left|à vendre|disponibles?|restants?)"
                      r"|(?:appartement|apartment|unit|lot|type|app\.?)\s*(?:[A-Z]?\d(?:[.,/]\d{1,2})?|[A-Z])\s*[:=-][^\n]{0,80}€[^\n]{0,60}\n(?:[^\n]*\n)?\s*(?:appartement|apartment|unit|lot|type|app\.?)\s*(?:[A-Z]?\d(?:[.,/]\d{1,2})?|[A-Z])\s*[:=-][^\n]{0,80}€", re.I)


def _amount(s: str) -> int:
    return int(re.sub(r"\D", "", s))


def _shown(s: str, m: re.Match) -> str:
    """The sentence a fact stands in, or the part of it round the fact."""
    if len(s) <= QUOTE:
        return s
    a = max(0, min(m.start() - QUOTE // 3, len(s) - QUOTE))
    return s[a:a + QUOTE].strip()


def of(text: str | None) -> dict:
    """{fact: {"is": value, "quote": words}}, of the facts the words settle on one value; and "named": {fact: every value of it that stands anywhere in the text}, looser
    by far. A form whose own value is named is not contradicted: a text for a whole project names its penthouse too."""
    said: dict[str, dict] = {}
    sentences = [" ".join(s.split()) for s in _SENTENCE.split(text or "") if s.strip()]

    def add(name: str, value, s: str, m: re.Match) -> None:
        said.setdefault(name, {}).setdefault(value, _shown(s, m))

    for s in sentences:
        if not _NOT_NOW.search(s):
            for m in (*_KWH.finditer(s), *_BESIDE.finditer(s)):
                add("epc_kwh", int(m[1]), s, m)
            if not _OF_FLOODS.search(s) and not _RANGE.search(s):
                for m in _LABEL.finditer(s):
                    add("epc_label", m[1], s, m)
        other = s                                 # without the years it gives as the building's: "a renovated house dating from 1911" was not renovated in 1911
        for m in _BUILT.finditer(s):
            if not _A_PART.search(m[0]):
                add("build_year", int(m[1]), s, m)
                other = other[:m.start(1)] + "    " + other[m.end(1):]
        for m in _RENOVATED.finditer(other):
            add("renovated", int(m[1] or m[2]), s, m)
        if not _NOT_ITS_BEDS.search(s):
            for m in _BEDS.finditer(s):
                add("bedrooms", _NUMBER.get((m[1] or m[2]).lower()) or int(m[1] or m[2]), s, m)
        for m in () if _WITH_OTHER.search(s) else _AREA.finditer(s):
            if not _ONE_FLOOR.search(m[0]):
                add("living_m2", int(m[1]), s, m)
        if not _NOT_ITS_PRICE.search(s):
            for m in _PRICE.finditer(s):
                if 90_000 <= _amount(m[1]) <= 5_000_000:
                    add("price", _amount(m[1]), s, m)
        for name, pattern in (("garden", _GARDEN), ("balcony", _BALCONY), ("terrace", _TERRACE)):
            if (m := pattern.search(s)) and not (name == "garden" and (_NOT_ITS_GARDEN.search(s) or _NO_GARDEN.search(s))):
                add(name, True, s, m)
        if m := _NO_GARDEN.search(s):
            add("no_garden", True, s, m)
    if (k := said.get("epc_kwh")) and max(k) - min(k) <= 2:              # rounded two ways
        said["epc_kwh"] = {next(iter(k)): next(iter(k.values()))}
    out = {k: {"is": next(iter(v)), "quote": next(iter(v.values()))} for k, v in said.items() if len(v) == 1}
    if len(said.get("bedrooms") or ()) > 1:                              # "2 slaapkamers" of the home beside "1 slaapkamer" of a sentence about one of them: the most, where it is said first
        first = next(iter(said["bedrooms"]))
        if first == max(said["bedrooms"]):
            out["bedrooms"] = {"is": first, "quote": said["bedrooms"][first]}
    if "bedrooms" not in said:
        listed = {int(m[1] or m[2]): (s, m) for s in reversed(sentences) for m in reversed(list(_BED_NO.finditer(s))) if not _MAYBE_A_ROOM.search(s[max(0, m.start() - 45):m.start()])}
        if len(listed) > 1 and set(listed) == set(range(1, len(listed) + 1)):
            out["bedrooms"] = {"is": len(listed), "quote": _shown(*listed[len(listed)]), "listed": True}
    if "epc_label" not in out and len(said.get("epc_label") or ()) == 2 and len({x[0] for x in said["epc_label"]}) == 1:       # E and E+: the exact one
        exact = max(said["epc_label"], key=len)
        out["epc_label"] = {"is": exact, "quote": said["epc_label"][exact]}
    if (m := _RENOVATION.search(text or "")) and not _NEW.search(text or ""):
        out.setdefault("renovated", {"is": None, "quote": _shown(" ".join((text or "")[max(0, m.start() - 60):m.end() + 60].split()), m)})
    if _NEW.search(text or ""):
        out["new"] = {"is": True, "quote": _NEW.search(text or "")[0]}
    if "garden" in out and "no_garden" in out:
        out.pop("garden"), out.pop("no_garden")
    named = {"epc_label": set(), "epc_kwh": set(), "bedrooms": set(), "living_m2": set()}
    for s in sentences:
        named["epc_kwh"] |= {int(m[1]) for m in (*_KWH.finditer(s), *_BESIDE.finditer(s))}
        named["bedrooms"] |= {_NUMBER.get(m[1].lower()) or int(m[1]) for m in _BEDS_NAMED.finditer(_BED_NO.sub(" ", s))} | ({1} if _ONE_BED.search(s) else set())
        named["living_m2"] |= {int(m[1]) for m in _SQUARE.finditer(s)}
        if (e := _ENERGY.search(s)) and not _OF_FLOODS.search(s):
            named["epc_label"] |= {m[1] for m in _LETTER.finditer(s, e.end())}
    out["named"] = {k: sorted(v) for k, v in named.items()}
    if m := _SEVERAL.search(text or ""):
        out["several"] = {"is": True, "quote": " ".join(m[0].split())[:QUOTE]}
    return out
