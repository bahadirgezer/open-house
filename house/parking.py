"""Read parking terms in Dutch, French and English, plus some in German, Italian, Portuguese and Spanish.
A space can be included in the asking price or offered separately.
"""

from __future__ import annotations

import functools
import re

# Best first. A closed place is inside; an open one is outside; of an "unsaid" one the ad does not say which.
KINDS = ("closed", "unsaid", "open")
# In the price; sold or let apart, by choice or not; or the building has them and the ad does not say whether one goes with this home.
HOW = ("included", "extra", "unsaid")


def best(places: list[dict]) -> dict | None:
    """The place that says whether a home has a garage: a closed one before one that may be, and that before an open one; then the one that
    asks least of the buyer; then the cheapest."""
    return min(places, key=lambda p: (KINDS.index(p["kind"]), HOW.index(p["how"]), p["price"] or float("inf")), default=None)


# ---------------------------------------------------------------- the words, by patterns

# Split joined lines too, but keep amounts and abbreviations together.
_SHORT = re.compile(r"\b(nr|n°|no|ca|incl|excl|max|min|env|opp|app|resp|bv|nrs|m)\.\s*", re.I)
_FROM = re.compile(r"\bv\.\s?a\.(?=\s*(?:€|eur\b|\d))", re.I)          # "v.a. € 19.000" is "vanaf € 19.000"
_SENTENCE = re.compile(r"(?<!\d)[.!;](?!\d)|(?<=\d)[.!;](?=\s+[A-ZÀ-Ý])|(?<=[^\d]\?)(?!\d)|(?<=\d\?)(?=\s+[A-ZÀ-Ý])|\n+|[•·▪✔✓●■]|\s[-–]\s(?=[A-ZÀ-Ý])|(?<=[a-zà-ÿ])(?=[A-ZÀ-Ý][a-zà-ÿ]{2})")
# What is no place for this home's car: one for bicycles, the street's, one near by, and roads.
_NOT = re.compile(
    r"\b(?:shower|market|horse|bike|bicycle|visitor|guest) stalls?\b|"
    r"\b(?:fiets(?:en)?|bromfietsen?|motor(?:fietsen?)?|bike|bicycle|cycle|motorbike|v[ée]los?|motos?|deux-roues|2-roues)[\s-]*(?:/\s*\w+\s*)?(?:parking|parkeerplaats|staanplaats|stalplaats|stalling|garage|berging|local)\w*"
    r"|(?:parking|garage|local|emplacement|staanplaats|parkeerplaats|stalling)\w*\s+(?:\w+\s+)?(?:à|pour|de|voor|for)\s+(?:les\s+|de\s+|uw\s+)?(?:fietsen?|bikes?|bicycles?|v[ée]los?|motos?|deux-roues|2-roues)"
    r"|(?:geen|zonder|sans|pas de|no|without)\s+(?:enkel\s+)?park(?:eer|ing)\w*[\s-]*(?:problem|probl[eè]m|zorg|stress|issue)\w*"
    r"|park(?:eer|ing)\w*[\s-]*(?:problemen|probleem|zorgen|stress|druk|vergunning|kaart|beleid|permit|meters?)"
    r"|\b(?:betaal|bezoekers|rand|publieke?|openbare?|public|publics?|visitors?'?|free street|on-street|street|gratis)[\s-]+(?:car[\s-]?)?(?:park(?:ing|eer\w*|s)?|parkeren|stationnement)\w*(?:\s+garages?)?"
    r"|(?:parking|parkeerplaats|staanplaats)\w*\s+(?:voor|for|pour)\s+(?:de\s+|les\s+)?(?:bezoekers|visitors|visiteurs)|convenient\s+parking|parking (?:is )?(?:readily |easily )\w*|(?<!private )(?<!own )parking options"
    r"|(?:park(?:ing|eren|eer\w{1,60})|stationnement|parkeergelegenheid|parkeermogelijkhe\w+)\s+(?:is\s+|est\s+|kan\s+)?(?:\w+\s+){0,3}(?:in|op|dans|on|langs|along)\s+(?:de\s+|la\s+|the\s+)?(?:straat|rue(?!\s+d)|street|openbare weg|buurt|omgeving|quartier|wijk|area|neighbou?rhood)"
    r"|\b(?:vlot|makkelijk|gemakkelijk|eenvoudig|voldoende|ruim\w*|veel|easy|ample|plenty of|facile|ais[ée]|facilit[ée]s? de)\s+(?:gratis\s+|vrije?\s+|nearby\s+)?(?:te\s+)?(?:park(?:ing|eren|eer\w*)|stationn\w+)"
    r"|(?:park(?:ing|eren)|stationnement|se garer|parkeergelegenheid)\s*:?\s+(?:is\s+|est\s+|kan\s+)?(?:vlot|makkelijk|gemakkelijk|eenvoudig|easy|free and easy|facile|ais[ée])"
    # Visitors' and guests'; a public one; a shop's.
    r"|\b(?:guest|visitor|bezoekers|gasten)[s'’]*[\s-]*(?:car[\s-])?(?:park\w*|staanplaats\w*)|(?:parkings?|parkeerplaats\w*|staanplaats\w*|emplacements?|places?)\s+(?:(?:voor|for|pour)\s+)?(?:(?:de|les|the|uw|your)\s+)?(?:bezoekers|gasten|visitors?|guests?|visiteurs|invités)\b"
    r"|\b(?:talrijke|tal\s+van|numerous|nombreu(?:x|ses)|plenty\s+of)\s+(?:\w+\s+){0,2}?(?:park\w*|emplacements?)(?:\s(?:spaces?|spots?|places?))?|\bbewonerspark\w*|\bvia\s+residents?'?\s+park\w*|\b(?:\w*berging|storage|caves?|cellars?)\s+in\s+(?:de|the|la)\s+(?:\w+\s+)?garage\b"
    r"|\bparkings?\s+publi(?:c|cs|que|ques)\b|\b(?:gemeentelijke|betalende?|stads|city|municipal|commercial|commerciële)[\s-]*(?:parking|parkeer\w*)"
    # A slip road is no driveway.
    r"|\bop-?\s?(?:en|/|&)\s?-?afrit\w*|\boprit(?:ten|tencomplex)?\b(?=[^.;]{0,30}?(?:\b[EARN]\d{1,3}\b|auto(?:snel)?weg|autostrade|snelweg|\bde\s+ring\b|motorway|highway|autoroute))|\bdriveway\b(?=[^.;]{0,30}?(?:\b[EARN]\d{1,3}\b|motorway|highway))|(?:\b[EARN]\d{1,3}\b|auto(?:snel)?weg|snelweg|motorway|highway|slip\s+road)[^.;]{0,25}?\b(?:oprit\w*|driveway)"
    # Room for bicycles in a garage of the building.
    r"|(?:garage|parking|kelder)\w*\s+(?:die|dat|which|that|qui)\s+(?:\w+\s+){0,2}?(?:als|as|sert\s+de|voor|for|pour)\s+(?:\w+\s+)?(?:fiets\w*|bicycle|bike|v[ée]los?)\w*|\b(?:fiets(?:en)?|bicycles?|bikes?|v[ée]los?)\b[^.;]{0,40}?\b(?:gestald|stallen|stored|parked|kept|ranger|garer|plaatsen)\b[^.;]{0,30}?\b(?:garage|parking)\w*", re.I)
# A slip road by its name, where the sentence tells how to get about: "op 5 minuten van de oprit Voorbeeld".
_SLIP_NAMED = re.compile(r"\b[Oo]prit\s+(?:van\s+)?(?!(?:Voor|Vooraan|Met|En|Naar|Garage|Carport|Tuin|Terras|Achter|Achteraan|Naast|Privé|Eigen|Aan)\b)[A-Z][a-zà-ÿ]+")
_ON_THE_WAY = re.compile(r"bereik|\bmin(?:uten|\.)?\b|\bkm\b|afstand|nabij|dichtbij|verbinding|ontsluiting|toegang|E\d{2,3}", re.I)
# One near by, with or without a name: "Parking Voorbeeldplein op wandelafstand".
_NEAR_BY = re.compile(
    r"(?:\b(?:ondergrondse|overdekte|grote|ruime|large|underground|covered|grand)\s+)?(?:\bparkings?|\bparkeergarage|\bparkeerterrein|\bcar\s?park|\bparkeergelegenheid|\bparkeermogelijkhe\w+)\b(?:\s+[\w'’.&-]+){0,3}?\s+(?:op\s+(?:wandelafstand|loopafstand|stapafstand"
    r"|\d+\s?(?:m\b|meter|min\w*|stappen))|in\s+de\s+(?:\w+\s+)?(?:buurt|omgeving|nabijheid|wijk)|vlakbij|dichtbij|nabij|nearby|close\s+by|within\s+walking|at\s+\d+\s?(?:m\b|met|min)|à\s+(?:deux\s+pas|proximité|\d+\s?(?:m\b|min\w*|mètres))|aan\s+de\s+overkant"
    r"|vlak\s+(?:aan|bij|voor)|across\s+the|om\s+de\s+hoek|around\s+the\s+corner|at\s+the\s+foot\s+of|au\s+pied\s+de|op\s+(?:het|de)\s+(?:nabijgelegen|nabije))|\bop\s+\d+\s?(?:m|meter)\b[^.;]{0,20}?\bpark\w*|\b(?:nearby|nabijgelegen|nabije)\s+(?:\w+\s+)?(?:car\s?)?park\w*(?:\s(?:space|spot|place)s?)?"
    # In the street, whatever comes first: "in de straat vindt u steeds een vrije parkeerplaats".
    r"|\b(?:(?:in|op|langs)\s+(?:de|uw)\s+(?:\w+\s+)?(?:straat|openbare\s+weg|buurt|omgeving|wijk)|in\s+the\s+(?:\w+\s+)?(?:street|area|neighbou?rhood)|dans\s+(?:la\s+rue|le\s+quartier))\b(?:(?!eigen|priv|ondergronds|overdekt|own\b|underground|garage|box)[^.,;:]){0,45}?"
    r"\b(?:park\w*|staanplaats\w*|places?\s+de\s+(?:parking|stationnement)|emplacements?|stationne\w*)(?:\s(?:space|spot|place)s?)?", re.I)
_SOLD = re.compile(r"\bkop(?:en)?\b|\bkoop\b|aangekocht|purchase|\bbuy\b|\bbought\b|acqu[ée]rir|acheter|\bte koop\b|for sale|à vendre|meerprijs|suppl[ée]ment", re.I)
_ITS_CARS = re.compile(r"\bauto(?:'s|s)?\b|\bwagens?\b|\bcars?\b|\bvoitures?\b", re.I)
_SHARED_FOR_BIKES = re.compile(
    r"\b(?:gemeenschappelijke|common|shared|communal)\s+garage\b(?=[^.]{0,220}\b(?:fiets|bike|bicycle|v[ée]lo|wasmachine|washing machine|laundry))|\bgarage\s+commune?\b(?=[^.]{0,220}\bv[ée]lo)"
    r"|(?:parking|parkeer|staan|garage|emplacement|stalling)\w*(?:\s(?:space|spot|place))?\s*,?\s*(?:ideaal|id[ée]al|geschikt|suitable|convient)\s+(?:voor|for|pour)\s+(?:een\s|a\s|un\s|uw\s)?(?:motor\w*|motos?|fiets(?:en)?|bikes?|bicycles?|v[ée]los?|deux-roues)", re.I)


def _of_this_home(sentence: str) -> str:
    """A sentence without what is no place for this home's car: one for bicycles, the street's, a public one, a visitor's, a slip road, and
    one near by that the sentence does not sell."""
    if _ON_THE_WAY.search(sentence):
        sentence = _SLIP_NAMED.sub(" ", sentence)
    if not _ITS_CARS.search(sentence):
        sentence = _SHARED_FOR_BIKES.sub(" ", sentence)
    if not _SOLD.search(sentence):
        sentence = _NEAR_BY.sub(" ", sentence)
    return _NOT.sub(" ", sentence)
_GARAGE = re.compile(r"\bgarage(?!deur|poort|weg)\w*|\bgaraje\w*|\bautobox\w*|\b(?:closed|locked|lock-?up|enclosed|gesloten|afgesloten) box|\b(?:auto)?box(?:en|es|ing)?\b(?=[^.]{0,40}(?:€|\d{2}[., ]?000|auto|wagen|voiture|\bcar\b|garage|ferm[ée]))|\bbox ferm[ée]\w*|\binpandige garage", re.I)
_PLACE = re.compile(
    r"\bcars?\b[^.;]{0,40}\bplace under the building\b|garage|garaje|plazas?\s+de\s+aparcamiento|\b(?:auto)?box(?:en|es|ing)?\b(?=[^.]{0,40}(?:€|\d{2}[., ]?000|auto|wagen|voiture|\bcar\b|ferm[ée]))|\b(?:closed|locked|lock-?up|enclosed|gesloten|afgesloten) box|\bbox ferm[ée]|\bautobox|parkeerruimte|(?:auto)?sta(?:an|nd)plaats|autostalplaats|stalplaats|parkeerplaats|parkeerplek|parkeerkelder|\bparking\b(?!\s+(?:kan|is|in)\s+(?:de\s+)?(?:straat|buurt))|\bparkings\b"
    r"|emplacements?\s+(?:de\s+|pour\s+)?(?:parking|voiture|stationnement|garage)|emplacements?\s+(?:int[ée]rieur|ext[ée]rieur|couvert|ferm[ée])\w*|places?\s+de\s+(?:parking|stationnement|parc)"
    r"|\bstalls?\b|(?:tiefgaragen|außen|aussen|pkw[- ]?)?stellpl(?:atz|ätze?)\b|parking\s+(?:space|spot|place|bay|stall)s?|car\s?ports?|car\s?park\b|\boprit\b|\bdriveway\b|\ball[ée]e\s+(?:de\s+garage|carrossable|privative)|parkeergelegenheid|parkeermogelijkhe|parkingspace|autolift"
    r"|(?:plaats|ruimte)\s+(?:voor|om)\s+(?:\w+\s+){0,2}(?:auto|wagen)|plaats\s+voor\s+\d\s+wagens", re.I)
_INSIDE = re.compile(
    r"underground|under the building|tiefgarage|ondergronds|souterrain|sous[- ]sol|basement|binnen(?:auto)?(?:staan|stand|parkeer)plaats|inpandig|indoor|int[ée]rieur|overdekte?|covered|couverte?s?\b(?!\s+de)"
    r"|parkeerkelder|kelder(?:verdieping|niveau)|(?:niveau|level|verdieping|[ée]tage|floor)\s*[-–]\s?\d|\b[-–]\d\s*(?:verdieping|niveau|level)|autolift|car lift"
    r"|(?:afgesloten|gesloten|afsluitbare?|beveiligde?|ferm[ée]e?s?|s[ée]curis[ée]e?s?|secured?|enclosed|lockable|locked|gated)\s+(?:\w+\s+){0,2}(?:auto)?(?:sta(?:an|nd)plaats|parkeerplaats|parking|emplacement|place)"
    r"|(?:auto)?(?:sta(?:an|nd)plaats|parkeerplaats|parking|emplacement|place)\w*\s+(?:\w+\s+){0,1}(?:afgesloten|ferm[ée]e?s?|s[ée]curis[ée]e?s?)"
    r"|(?:parking(?: (?:space|spot|place|bay|stall))?|stall|sta(?:an|nd)plaats|parkeerplaats|parkeerplek|parkeerruimte|emplacement|place|stellplatz)\w*\s+(?:(?:located|situated|gelegen|situ[ée]e?s?)\s+)?"
    r"(?:(?:in|below|beneath) the (?:building|cellar)|(?:in|onder) (?:de kelder|het (?:appartements)?gebouw)|dans (?:la cave|le b[âa]timent|l['’]immeuble)|im (?:gebäude|keller))\b", re.I)
_OUTSIDE = re.compile(
    r"car\s?port|\boprit\b|driveway|\ball[ée]e\b|buiten(?:auto)?(?:staan|stand|parkeer)?|bovengronds|ext[ée]rieur|au(?:ß|ss)enstellplatz|outdoor|outside|exterior|open\s?lucht|open\s(?:parkeer|parking|staanplaats)|open air|en plein air"
    r"|(?:voor|naast|achter)\s+(?:de\s+|het\s+)?(?:deur|woning|huis|gebouw|garage)|devant\s+(?:la|le|l')|in front of|courtyard|\bkoer\b|binnenplein|binnenkoer|voortuin|\bcour\b|zijkant|achteraan|vooraan|front fa[çc]ade|(?:achter|voor) het gebouw", re.I)
_NO = re.compile(
    r"\b(?:geen|zonder|noch) (?:eigen |priv[ée]\w* )?(?:garage|parking|parkeerplaats|autostaanplaats|staanplaats)(?!\w*\s*(?:probl|zorg))|\b(?:pas de|sans|ni) (?:garage|parking|emplacement de parking)"
    r"|\bno (?:private |own )?(?:garage|parking|stall)|\bwithout (?:a )?(?:garage|parking)|\baucun(?:e)? (?:garage|parking|emplacement|place de parking)|(?:does not|doesn't|do not) (?:include|have|come with) (?:\w+ ){0,2}(?:garage|parking)"
    r"|beschikt niet over (?:(?!maar|wel|doch)\w+ ){0,5}?(?:garage|parking|parkeerplaats|autostaanplaats|staanplaats)|\b(?:geen|has no|have no|no|without|zonder) (?:(?!but|maar|wel)\w+ ){1,3}?(?:or|of|noch|ni) (?:an? |een )?(?:private |eigen |own |priv[ée]\w* )?(?:garage|parking|parkeerplaats|autostaanplaats|staanplaats)"
    r"|niet bij (?:het|de|dit|deze) \w+ (?:be)?hoor\w*|(?:be)?hoort niet (?:bij|tot)|does not belong to (?:the|this)|(?:garage|parking|parkeerplaats|autostaanplaats|staanplaats)\w* (?:is |zijn )?niet (?:aanwezig|voorzien)|geen (?:vaste )?(?:parkeerplaats|staanplaats|autostaanplaats) (?:of|noch)|(?:garage|parking) ?: ?(?:neen|nee|geen|non|no|/|0)\b(?!\.? ?\d)|geen (?:on)?deel (?:uit )?van de verkoop\b", re.I)
# The denial that comes after the thing: "een garage is er niet", "un garage, il n'y en a pas"; and places that are nobody's to buy: "aparte loten, en geen daarvan wordt verkocht".
_A_THING = r"(?:stall|stellplatz|garage|garaje|\bbox|parking|parkeerplaats|staanplaats|plaats voor (?:de|een|uw|je) (?:auto|wagen)|emplacement|place de parking|parking (?:space|place|spot)|carport)"
_NONE_AFTER = re.compile(
    rf"{_A_THING}\w*\s?[,:]?\s?(?:of (?:\w+\s){{1,2}})?(?:is|zijn|hoort|horen|zit|zitten) er (?:\w+\s){{0,3}}?niet(?: bij)?(?=\s*(?:[,.;!?()]|$|\b(?:en|maar|doch|wel)\b))|{_A_THING}\w*[^.;€]{{0,20}}?\s?\bontbre(?:ekt|ken)\b"
    rf"|{_A_THING}\w*\s?(?::|(?:is|zijn))\s?(?:\w+\s)?niet (?:aanwezig|voorzien|beschikbaar)\b"
    rf"|{_A_THING}\w*\s?[,:]?\s?(?:il n['’]y en a (?:pas|aucune?)|n['’]existe(?:nt)? pas|fait défaut|n['’]est pas (?:disponible|présente?|prévue?))"
    rf"|{_A_THING}\w*\s?[,:]?\s?(?:there (?:is|are)(?:n['’]t| not) (?:one|any)|there (?:is|are) none|(?:is|are)(?:n['’]t| not) available|does(?:n['’]t| not) exist|is (?:missing|lacking))"
    r"|\bgeen(?: enkele)? (?:daarvan|ervan|van (?:deze|hen|beide\w*|die))\b[^.;]{0,20}?\b(?:verkocht|te koop)\b|\bnone of (?:them|these|those|which)\b[^.;]{0,20}?\b(?:for sale|sold|available)\b|\baucune?(?: d['’]e(?:ux|lles)| de ces \w+)? n['’]est (?:à vendre|vendue?|disponible)"
    r"|\b(?:wordt|worden) niet verkocht\b|\bniet te koop\b|\bnot for sale\b|\bpas à vendre\b|\bne (?:sont|sera|seront) pas vendue?s\b"
    r"|\b(?:zijn|is) (?:al|reeds|allemaal|alle)(?: \w+)? verkocht\b|\b(?:is|are) (?:all|already)(?: \w+)? sold\b|\bsold out\b|\buitverkocht\b|\b(?:déjà|tous|toutes) vendue?s?\b", re.I)
# A question, or an offer to find out: it says nothing of the home.
_ASKS_ONLY = re.compile(
    r"^\W*(?:(?:wilt|wil|wenst|wens) (?:u|je) (?:graag )?(?:te )?weten|(?:vraag|contacteer|bel) ons|benieuwd|would you like to know|(?:do you )?want to know|ask us|(?:vous )?(?:voulez|souhaitez)(?:-vous)? savoir|demandez(?:-nous)?)\s+(?:of|whether|if|si)\b"
    r"|^\W*(?:zoekt u|zoek je|bent u op zoek naar|are you(?: also)? looking for|looking for|do you(?: also)? need|cherchez-vous)\s+(?:(?:ook|nog|also|aussi|encore|naar)\s+){0,2}(?:een|a|an|un|une)\s+(?:garage|box|staanplaats|autostaanplaats|parkeerplaats|parking|emplacement)\w*(?:\s(?:space|place|spot))?(?:\s(?:too|as well|erbij|bij))?\W*$"
    r"|^\W*(?:is er|zijn er|is there|are there|y a-t-il|est-ce qu)\b", re.I)
_EXTRA = re.compile(
    r"optione|(?<!sous-)(?<!sous )(?<!under )\boption|(?<!onder )\bopties?\b|\bfacultat"
    r"|(?:bij|aan|mee) te kopen|aangekocht|gekocht worden|koop(?:en|t) (?:van|je|u)|aankoop van|aankoopbaar|\bte koop\b(?=[^.]{0,12}(?:€|\d))|in aanvulling|mogelijkheid (?:tot|om|voor)|(?:is|zijn) (?:eveneens |ook |tevens )?mogelijk"
    r"|afzonderlijk|apart (?:te koop|verkrijgbaar|aan)|verkrijgbaar|aangeboden voor|beschikbaar (?:voor|aan|tegen|mits)|meerprijs|niet inbegrepen|niet in de prijs|bijkomend(?!e? (?:troef|troeven|pluspunt|voordeel|meerwaarde|comfort))|\bmits\b"
    r"|suppl[ée]ment|d['’]acqu[ée]rir|d['’]acheter|à acqu[ée]rir|à acheter|achat (?:d|possible)|acquisition|non compris|non inclus|pas compris|ne comprend pas|en sus|disponible (?:pour|à|au)|à vendre|possibilit[ée] (?:d|garage|parking)|hors prix"
    r"|(?:for|to) (?:purchase|buy)|be (?:purchased|bought|acquired)|for sale|available (?:for|at|as|separately)|in addition\b(?!,| to)|(?:is|are) also possible|additional (?:cost|fee|price|charge|€|\d)|(?:at )?extra (?:cost|charge)|not included|separately|sold apart|possibilit(?:y|ies) (?:of|to|garage|parking)"
    r"|\brequired\b|verpflicht|pflichtstellplatz|verplicht|obligatorisch|obligatoire|obligatori[oa]s?|opcional(?:es)?|no (?:est[aá] )?incluid[oa]s?|obligation (?:d['’]achat|to (?:buy|purchase))|mandator(?:y|ily)|compulsor(?:y|ily)|must be (?:purchased|bought)"
    r"|\bte huur\b|\bhuren\b|\bverhuurd\b|\blouer\b|\ben location\b|\b(?:to|for) rent\b|\brent(?:ed|al)\b|\( ?\+|\+ ?€|\+ ?\d|\+/- ?\d\d ?\d{3}", re.I)
_OF_ITS_OWN = re.compile(r"inbegrepen|inclusief(?!\s+(?:de\s+|alle\s+)?(?:gemeenschappelijke\s+)?(?:kosten|lasten|charges))|\bincl\b|\bincluded\b|\bcompris(?:es?)?\b|\binclus(?:es?)?\b|\bincluid[oa]s?\b|in de (?:vraag|verkoop|aankoop)?prijs|dans le prix|in the price|en el precio|hoort bij|horen bij"
                         r"|(?:price|prijs|prix|precio|€)[^;]{0,24}\b(?:including|met inbegrip van|y compris|incluant|incluyendo)\b|(?:price|prijs|prix|precio)\b[^.;€]{0,40}\b(?:includes?|omvat|bevat|inclut|comprend|incluye)\b", re.I)
_NOT_INCLUDED = re.compile(r"nicht (?:im (?:kauf)?preis )?(?:enthalten|inbegriffen)|niet (?:\w+ )?inbegrepen|niet in de|not included|(?:non|pas) (?:compris|inclus)|no (?:est[aá] )?incluid[oa]s?|exclusief|\bexcl\b", re.I)
# The home's own price, which says nothing of its garage: "woning met garage te koop aan € 312.000".
_THE_HOME = re.compile(r"(?:te koop|à vendre|for sale|(?:vraag|richt|start)?prijs|price|prix)[^.;]{0,30}?€?\s?\d{3}[.,\s\u00a0]\d{3}(?!\d)\s?€?", re.I)
_OTHER_MONEY = r"(?:[$£]|\b(?:USD|GBP|CAD|AUD|NZD|CHF)\b)"
_MONEY = rf"(?:€|eur(?:os?)?(?![a-z])|{_OTHER_MONEY})"
_NUMBER = r"(?:\d{1,3}(?:[.,\s'’]\d{3}){1,2}|\d{4,6})(?!\d)"
_PRICE = re.compile(rf"{_MONEY}\s?({_NUMBER})|({_NUMBER})(?:[,.]\d{{2}}|,-)?\s?{_MONEY}|\b(\d{{2}}(?:[.,]\d)?)\s?k\b", re.I)
_FOREIGN_AMOUNT = rf"(?:{_NUMBER}(?:[.,]\d{{2}})?|\d{{2}}(?:[.,]\d)?\s?k\b)"
_FOREIGN = re.compile(rf"{_OTHER_MONEY}\s?{_FOREIGN_AMOUNT}|{_FOREIGN_AMOUNT}\s?{_OTHER_MONEY}", re.I)


def euros(text: str | None) -> str:
    """Keep foreign amounts out of a euro total, even when their digits alone look like a price."""
    return _FOREIGN.sub(" ", (text or "")[:WHOLE])


# A price can appear without a currency after a sale term or a parking label.
_BARE = re.compile(r"(?:\b(?:meerprijs van|toeslag van|suppl[ée]ment de|additional|extra|separately for|apart voor|aan|voor|pour|for|at)\s+|(?:garage\w*|box|parking|plaats|emplacement)\s?[:=]\s?)(\d{2}[.,]\d{3})\b(?![.,]?\d|\s?(?:m²|m2|km|kwh|%))", re.I)
PLACE_PRICE = (4_000, 90_000)   # a place's own price; a home's asking price is above it
_BUT = re.compile(r"\b(?:maar|doch|wel|but|however|mais|toutefois)\b|,", re.I)
WHOLE = 10_000                  # Limit the text read from each ad.

# Remove denials before checking obligations. An option overrides “sold with”.
_ON = r"(?:[^.;]|(?<=\d)\.(?=\d))"   # Stay in the sentence past an amount such as € 25.000.
_NO_WORD = r"(?:nicht|niet|geen|geenszins|allerminst|nooit|not|no|never|without|zonder|non|pas|sans|aucune?|nullement|\w+n['’]t)"
_NOT_MUST = re.compile(
    rf"\b{_NO_WORD} (?:also )?have to (?:also )?(?:buy|purchase)\b|"
    rf"\b{_NO_WORD}[\s-]+(?!(?:\w+\s+)?(?:includ|inclus|inclui|incluy|inbegrepen|compris)|(?:de|het|the|les?|la)\s)(?:\w+\s+){{0,3}}?(?:verplicht\w*|\w*verplichting\w*|obligat\w*|mandatory|compulsory|required|verbindlich\w*|zwingend\w*)"
    rf"|\b(?:dient|dienen|moet|moeten|hoeft|hoeven|doit|does|do|need|needs|muss|müssen)\s+(?:(?:\w+|€|[\d.,]+\d)\s+){{0,5}}?(?:niet|not|pas|nicht)\b{_ON}{{0,60}}?(?:aangekocht|gekocht|afgenomen|bijgekocht|gekauft|bought|purchased|acquired|taken|achet[ée]\w*|acquis\w*)"
    rf"|\b\w+n['’]t\b{_ON}{{0,60}}?(?:bought|purchased|acquired|taken)|\bniet\s+(?:\w+\s+){{0,2}}?(?:aangekocht|gekocht|afgenomen|bijgekocht) (?:moet|moeten|dient|dienen)\b"
    r"|verplicht\w*\s+(?:\w+\s+)?(?:asbest|attest|epc|keuring|certifica|verzeker|bijdrage|syndic|renovatie)\w*|(?:mandatory|compulsory)\s+(?:\w+\s+)?(?:insurance|inspection|certificate|service|contribution)\w*", re.I)
_MUST = re.compile(
    r"\bacquisto del garage è obbligatorio\b|"
    r"\bcompra da garagem é obrigatória\b|"
    rf"\bverplicht\w*|verpflicht\w*|pflichtstellplatz|aankoopverplichting|obligatoire\w*|obligator(?:y|ily|isch\w*|i[oa]s?)|\b(?:verbindlich|zwingend)\w*|\bm(?:uss|üssen)\b{_ON}{{0,60}}\b(?:mit)?gekauft werden|obligation (?:to (?:buy|purchase)|d['’]achat)|mandator(?:y|ily)|compulsor(?:y|ily)|\brequired\b|\brequires?\b[^.;]{{0,20}}\bpurchase"
    # Match a direct statement, leaving questions and "may have to buy" undecided.
    r"|(?:^|:\s*)(?:you (?:will )?have|(?:the )?(?:buyer|purchaser) (?:has|will have)|(?:the )?(?:buyers|purchasers) (?:will )?have) to (?:also )?(?:buy|purchase)\b"
    r"|(?:^|:\s*)(?:u moet (?:ook )?(?:de|een) (?:garage(?:box)?|staanplaats|parkeerplaats) (?:bij)?kopen|vous devez (?:aussi )?acheter (?:le|la|un|une) (?:garage|parking|place de parking))\b"
    r"|\bmust (?:also )?(?:buy|purchase|take(?= (?:the |a )?(?:garage|parking space|stall)\b))\b|must (?:also |both )?be (?:\w+ )?(?:bought|purchased|acquired|taken)|(?:has|have|needs?) to be (?:\w+ )?(?:bought|purchased|taken)"
    rf"|\b(?:dient|dienen|moet|moeten)\b{_ON}{{0,60}}\b(?:aangekocht|gekocht|afgenomen|bijgekocht)|(?:aangekocht|gekocht|afgenomen|bijgekocht) (?:moet|moeten|dient|dienen)\b|doi(?:t|vent)\b{_ON}{{0,40}}?\bêtre (?:achet[ée]|acquis)|\bmitzukaufen\b"
    r"|onlosmakelijk|integraal deel|integral part|indissociable\w*|inseparable|not (?:be )?sold separately|niet (?:apart|afzonderlijk) (?:verkocht|te koop)|pas (?:être )?vendue?s? séparément|samen (?:met (?:het|de) \w+ )?aan te kopen", re.I)
_NOT_OPTIONAL = (r"(?:not|isn['’]t|aren['’]t|non|no means|niet|pas|geenszins|allerminst|nicht)[\s-]+"
                 r"(?:(?:at all|really|entirely|strictly|volledig|du tout|wirklich)\s+)?(?:optional\w*|optione\w*|optionnel\w*|facultati\w*|vrijblijvend|freiwillig)\b|pas en option\b")
_NOT_MAY = re.compile(rf"\b(?:{_NOT_OPTIONAL})", re.I)
_SOLD_WITH = re.compile(r"\bvendue?s? avec|\bverkocht met|\bsold (?:together )?with\b|\bsold together|samen (?:met (?:het|de) \w+ )?verkocht", re.I)
_MAY = re.compile(r"\bacquisto del garage (?:è opzionale|non è obbligatorio)\b|\bcompra da garagem (?:é opcional|não é obrigatória)\b|optione\w*|\boption(?:al|nel)\w*|\bopcional(?:es)?\b|\bopti(?:on|e)s?\b|facultati\w*|freiwillig|auf wunsch|erhältlich|wahlweise|vrijblijvend|desgewenst|eventueel|mogelijkheid|\bmogelijk\b|possib\w*|\bkan\b|\bkunnen\b|\bkunt\b|\bcan\b|\bpeut\b|pouvez|available|beschikbaar"
                  r"|verkrijgbaar|disponible|\bte koop\b|for sale|à vendre|aan te kopen|if (?:you )?(?:wish|desired)|si souhaité", re.I)


# A viewing requirement says nothing about whether a parking space is sold with a home.
_UNRELATED = re.compile(r"\b(?:references?|deposits?|appointments?|reservations?|viewings?|registration|proof of funds) (?:(?:is|are) )?required\b"
                        r"|\brequired (?:references?|deposits?|appointments?|reservations?|viewings?|registration|proof of funds)\b"
                        r"|\b(?:afspraak|bezichtiging|bezoek|reservatie) (?:is )?verplicht\b|\b(?:rendez-vous|visite|réservation) (?:est )?obligatoire\b"
                        r"|\b(?:certificado|seguro|inspecci[oó]n|cita|visita|reserva|fianza|dep[oó]sito|registro|cuota|contribuci[oó]n)(?:\s+(?!garaje|plaza|aparcamiento|parking)\w+){0,3}\s+(?:es\s+)?obligatori[ao]s?\b"
                        r"|\bobligatori[ao]s?\s+(?:(?:el|la|un|una)\s+)?(?:certificado|seguro|inspecci[oó]n|cita|visita|reserva|fianza|dep[oó]sito|registro|cuota|contribuci[oó]n)\b", re.I)
# More of them, in a sentence that doesn't tie the space to the home: "sold only with the garage, 24 hours' notice required" keeps its duty.
_UNRELATED_TOO = re.compile(r"\b(?:references?|deposits?|appointments?|reservations?|bookings?|viewings?|registration|proof of funds|notice) (?:by appointment )?(?:(?:is|are) )?(?:required|mandatory|compulsory)\b|\bpermits? (?:is|are) (?:required|mandatory|compulsory)\b"
                            r"|\b(?:if|where|when)\s+(?:(?:an?|the|any)\s+(?:\w+\s+){1,3}?(?:is\s+)?)?required\b", re.I)
_TIED = re.compile(r"\bonly\b|\btogether\b|\bjoint(?:ly)?\b|\bcombined\b|\bpackage\b|\bbundled?\b|\b(?:one|single|same) (?:lot|sale|unit|deed|transaction|purchase)\b|\bcondition\w*|\bsubject to\b|\bcomes? with\b|\bsold with\b|\balong with\b|\bwithout the\b", re.I)


def _about_the_space(sentence: str) -> str:
    """The sentence without duties that have nothing to do with the space."""
    sentence = _UNRELATED.sub(" ", sentence)
    return sentence if _TIED.search(sentence) else _UNRELATED_TOO.sub(" ", sentence)


# Only a question about the duty itself: "is de aankoop van de garage verplicht?", and not "is the garage, a compulsory purchase, heated?".
# What the rest of the sentence says still counts: "the garage is mandatory, ask if financing is available".
_ASKS_DUTY = re.compile(
    r"(?:^|:\s)\W*(?:(?:do|does|did|would|will)\s+(?:you|we|(?:the\s+)?(?:buyers?|purchasers?))|is\s+(?:buying|purchasing))\b[^?]*\?"
    r"|¿[^?]*\?"
    r"|(?:^|:\s)\W*is\s+(?:(?:het|u|je|men)\s+verplicht\b[^?]*|[^?]*\bverplicht(?:e\s+aankoop|ing)?(?:\s+of\s+\w+)?\s*)\?"
    r"|(?:^|:\s)\W*(?:moet|moeten|dient|dienen)\s[^?]*\b(?:aan|bij)?(?:kopen|gekocht)(?:\s+worden)?(?:\s+voor\b[^?]{0,20})?\s*\?"
    r"|\best-(?:il|elle)\s+(?:\w+\s+)?obligatoire\b[^?]*\?|\best-ce\s+qu[e'’][^?]*\bobligatoire\s*\?"
    r"|\b(?:faut|doit)-(?:il|elle|on)\s+(?:\w+\s+){0,2}?(?:acheter|acquérir)\b[^?]*\?"
    r"|(?:\b(?:ask|check|verify|confirm|find out|know|wonder(?:ing)?)\s+(?:if|whether)\b"
    r"|\b(?:pregunt\w*|consult\w*|comprob\w*|confirm\w*|verific\w*|saber)\s+si\b)"
    r"(?:(?!,\s*(?:the|an?|de|het|la|el|le)\b)[^;:])*",
    re.I,
)


def owed(sentence: str) -> bool:
    """Whether a sentence says in so many words that something must be bought."""
    rest = _ASKS_DUTY.sub(" ", sentence)
    if rest != sentence:            # Beside a question only the part that names the space counts: "photo ID is mandatory, let us know if you want to see the garage".
        parts = (p for p in re.split(r"[,(](?!\d)|;|\s[-–]\s", rest) if _PLACE.search(p) or _STORE.search(p))
        sentence = re.sub(r"\brequired\b(?!\s+(?:purchase|to\s+(?:be\s+)?(?:buy|purchase|bought)))", " ", ", ".join(parts), flags=re.I)
    return bool(_NOT_MAY.search(sentence) or _MUST.search(_NOT_MUST.sub(" ", _about_the_space(sentence))))


def must(sentence: str) -> bool | None:
    """Return True for compulsory, False for optional and None if unclear. What is called both is compulsory."""
    sentence = _about_the_space(sentence)
    may = bool(_NOT_MUST.search(sentence) or _MAY.search(sentence))
    if owed(sentence) or _SOLD_WITH.search(sentence) and not may:
        return True
    return False if may else None


# Separate purchases from rent, charges, funds, taxes and repairs.
_STORE = re.compile(r"\w*berging\w*|\bkelder\w*|\bkeller(?!sanierung|renovierung|abdichtung|dämmung|decke|wand|wände|treppe|arbeiten|trockenlegung|umbau)\w*|\bcaves?\b|\bcellars?\b|\bstorage\b|\bstore ?rooms?\b|\bdébarras\b", re.I)
_FURNITURE = re.compile(r"\bmeubil\w*|\bmeubel\w*|\binboedel\b|\bfurniture\b|\bfurnishings\b|\bmobilier\b", re.I)
_OTHER = re.compile(r"\bmotor\w*|\bmotos?\b|\bfiets\w*|\bbikes?\b|\bbicycles?\b|\bvélos?\b|\btuin\b|\bjardin\b|\bgarden\b|\bgrond\b|\bterrain\b|\bstudio\b|\batelier\b|\bworkshop\b|\bbureau\b|\boffice\b", re.I)
_NO_SALE = re.compile(
    r"(?<!additional )(?<!extra )(?<!bijkomende )(?<!added )(?<!flat )\b(?:kosten|kost|costs?|charges?|fees?)\b(?! suppl[ée]mentaires?)|\bfrais\b(?! suppl[ée]mentaires?)|\bco[uû]te(?:nt)?\b|\blasten\b|reserve\w*|\bfonds?\b|\bfunds?\b|provisie|provisions?|syndic\w*"
    r"|kadastr\w*|cadastr\w*|\bk\.?i\.?(?=\W)|\br\.?c\.?(?=\W)|voorheffing|précompte|\btax\w*|belasting|verhuurd\w*|\bhuur\w*|\blou[ée]e?s?\b|\bloyers?\b|\brent(?:ed|al|s)?\b|rendement|opbrengst|\byield|inkomst\w*|\bincome\b|\brevenus?\b"
    r"|korting|goedkoper|verlaagd|prijsdaling|bespaar|besparing|discount|reduced|reduction|\bsav(?:e|ings?)\b|réduction|\bbaisse|économi\w*", re.I)
# Works, named after the garage they were done to: "the garage's roof, renewed for €8,500".
_WORKS = re.compile(r"\bwerken\b|\btravaux\b|\bworks?\b|renovati\w*|rénov\w*|vernieuwd|herstel\w*|repara\w*|répara\w*|repairs?\b|gerenoveerd|\brenewed\b|\breplaced\b|\brepaired\b|refaite?s?\b|remplacée?s?\b|zonnepane\w*|\bsolar\b|panneaux", re.I)
_ITS_COST = re.compile(rf"\b(?:kost|costs|co[uû]te)\b(?=\W{{0,3}}(?:(?:between|from|tussen|vanaf|entre|dès|à partir de)\s+)?(?:{_MONEY}|\d))", re.I)       # the verb: "the compulsory garage costs €28,000"
_JUST_NAMED = re.compile(rf"\b\w*{_A_THING}\w*\s+$", re.I)
_PERIOD = re.compile(r"\s*(?:€|eur?\b|euros?\b)?\s*\)?\s*(?:/\s?|\bper\s|\bpar\s|\ba\s|\bp\.\s?)(?:jaar|year|an\b|annum|maand|month|mois|mnd|m\b|j\b)|\s*(?:€|eur?\b|euros?\b)?\s*(?:jaarlijks|maandelijks|annual|yearly|monthly|annuel|mensuel)", re.I)
# A sale price can follow a reference to rent.
_ASKED = re.compile(r"(?:(?:additional|extra|bijkomende?|added)\s(?:\w+\s)?(?:cost|costs|fee|charge|price|amount|kost|kosten|bedrag)|meerprijs|meerkost|toeslag|suppl[ée]ment\w*|surcharge|offered|te koop|for sale|à vendre|\+)\s?(?:of|van|de|for|aan|voor|at|à|\s)*\W*$", re.I)
_FOR = re.compile(r"\s*(?:€|eur?\b|euros?\b)?\s*(?:extra\s|more\s|meer\s|additional\s|suppl[ée]mentaires?\s|bijkomend\s)?(?:pour|voor|for)\s|\s*(?:€|eur?\b|euros?\b)?\s?\)?\s?[:=]\s?", re.I)
_MORE = re.compile(r"\s*(?:€|eur?\b|euros?\b)?\s*(?:suppl[ée]mentaires?|en plus|extra|additional|bijkomend|more\b|bovenop)", re.I)
_LESS = re.compile(r"\s*(?:€|eur?\b|euros?\b)?\s*(?:goedkoper|korting|lager|minder|less\b|off\b|cheaper|discount|moins|de moins|de réduction)", re.I)
_VALUE = re.compile(r"(?:\bvalue|\bwaarde|\bvaleur|\bworth|\bvalued|\bt\.?w\.?v\.?)\W{0,3}(?:of|van|de|at)?\W{0,3}$", re.I)
_EITHER = re.compile(r"\b(?:of|or|ou)\b", re.I)
NEAR = 40                       # characters before the word for a thing in which a rent or a cost still speaks of it: "rent of the flat and the garage: €900"
_THINGS = (("place", _PLACE), ("store", _STORE), ("furniture", _FURNITURE), ("other", _OTHER))


def _amounts(sentence: str) -> list[tuple[int, int, int]]:
    """Locate prices, falling back to amounts without a currency when needed."""
    its = [(m.start(), m.end(), int(float(m[3].replace(",", ".")) * 1000) if m[3] else int(re.sub(r"\D", "", m[1] or m[2]))) for m in _PRICE.finditer(sentence)]
    return its or [(m.start(1), m.end(1), int(re.sub(r"\D", "", m[1]))) for m in _BARE.finditer(sentence)]


def offers(sentence: str) -> list[tuple[str | None, int, bool]]:
    """Match each amount to an item and flag stated values. A shared price goes to parking first."""
    its = _amounts(sentence)
    if not its:
        return []
    words, no, works = ({what: [m.start() for m in r.finditer(sentence)] for what, r in _THINGS}, *([m.start() for m in r.finditer(sentence)] for r in (_NO_SALE, _WORKS)))

    its_own = owed(sentence)
    no = [i for i in no if not _ITS_COST.match(sentence, i) or not (its_own or _JUST_NAMED.search(sentence, 0, i)) or any(w < i for w in works)]

    def thing(a: int, b: int, asked: bool = False) -> str | None:
        there = {what: max(i for i in at if a <= i < b) for what, at in words.items() if any(a <= i < b for i in at)}
        last = max(there.values(), default=0)
        if not there or not asked and (any(max(a, last - NEAR) <= i < b for i in no) or any(last < i < b for i in works)):
            return None
        return next(w for w, _ in _THINGS if w in there)

    out = []
    for k, (a, b, n) in enumerate(its):
        start, end = its[k - 1][1] if k else 0, its[k + 1][0] if k + 1 < len(its) else len(sentence)
        before, what = sentence[start:a], None
        if not _PERIOD.match(sentence, b) and not _LESS.match(sentence, b):
            m = _FOR.match(sentence, b)
            what = (thing(m.end(), min(end, m.end() + 80)) if m else None) or thing(start, a, bool(_ASKED.search(before) or _MORE.match(sentence, b)))
            if what is None and not m and not _NO_SALE.search(before) and not _WORKS.search(before):
                # An amount can qualify the noun directly, as in "a $24,000 stall".
                if re.match(r"\s+(?:parking (?:stall|space|bay|spot)|stall|garage|stellplatz)s?\b", sentence[b:end], re.I):
                    what = "place"
            if what is None and out and _EITHER.search(before) and not _NO_SALE.search(before):
                what = out[-1][0]                                      # "€24,000, or €33,000 for a larger one"
        out.append((what, n, bool(_VALUE.search(before))))
    return out


_A_PIECE = re.compile(r"\b(?:2|two|both|twee|deux|zwei)\s+(?:\w+\s+){0,2}?\w*(?:plaats|garage|box|place|space|emplacement|parking|bay|stall|stellplätz)\w*.{0,60}\b(?:each|a piece|per stuk|elk|(?:la )?pièce|chacune?|je|pro stück)\b", re.I)


def _place_price(sentence: str) -> tuple[int | None, bool]:
    """Take the cheaper alternative or add compulsory spaces together. Flag stated values."""
    its = [(n, value) for what, n, value in offers(sentence) if what == "place" and PLACE_PRICE[0] <= n <= PLACE_PRICE[1]]
    if not its:
        return None, False
    each = [n for n, _ in its]
    if len(each) == 1 and _A_PIECE.search(sentence) and must(sentence) and 2 * each[0] <= PLACE_PRICE[1]:
        each *= 2                                   # "two places that must be bought, at €15,000 each"
    return (min(each) if _EITHER.search(sentence) else sum(each) if must(sentence) and sum(each) <= PLACE_PRICE[1] else each[0]), all(v for _, v in its)


# A sale term or price can continue a parking offer in the next sentence.
_GOES_ON = re.compile(
    r"\W*(?:(?:this|it|deze|die|dit|elle|il|ce(?:lui|lle)-ci)\s+(?:\w+\s+){0,3}?)?(?P<sale>obligation (?:d['’]achat|to (?:buy|purchase))|verplichte? (?:aankoop|aan te kopen|bij te kopen|af te nemen)|verplicht\b|mandatory|compulsory|obligatoire"
    r"|must be|dient|moet|aankoop|achat|purchase|offered|aangeboden|propos[ée]e?|te koop|for sale|à vendre|à acquérir|available|beschikbaar|disponible|optie\b|option\b|optional|optioneel|en option|meerprijs|supplément)"
    r"|\W*(?:(?:de|the|le)\s+)?(?:vraag|verkoop|aankoop)?(?:prijs|prix|price)|\W*(?:€|eur\b|\d)", re.I)
_ON_SALE = re.compile(r"\bte koop\b|\bfor sale\b|\bà vendre\b", re.I)
_SECOND = re.compile(r"\b(?:tweede|2de|2e|second|another|deuxième|2ème|nog een|extra|bijkomende|additional)\s+(?:\w+\s+){0,2}?(?:garage|box|parking|(?:auto)?(?:staan|parkeer)plaats|emplacement|place)", re.I)


def mentions(text: str | None) -> list[dict]:
    """Read each parking offer, including a price on the following line."""
    out, before = [], None
    for raw in sentences(text):
        s = "" if _ASKS_ONLY.search(raw) else _of_this_home(raw)
        if not _PLACE.search(s):
            m = _GOES_ON.match(s) if before and not before["price"] else None
            price = next((n for what, n, _ in offers(s) if PLACE_PRICE[0] <= n <= PLACE_PRICE[1] and what is None), None) if m and (m["sale"] or before["sells"] or _ON_SALE.search(before["words"])) else None
            if price and not _NO_SALE.search(s) and not _PERIOD.search(s):
                out.append({**before, "sells": True, "own": False, "price": price, "words": f"{before['words']} {s}"})
            before = None
            continue
        none = False
        if m := _NO.search(s) or _NONE_AFTER.search(s):
            none = True
            but = _BUT.search(s, m.end())           # "No garage, but there is a private underground place"
            s = s[but.end():] if but else ""
            if not _PLACE.search(s) or _NO.search(s) or _NONE_AFTER.search(s):
                out.append({"kind": None, "sells": False, "own": False, "price": None, "worth": None, "second": False, "none": True, "words": raw})
                before = None
                continue
        rest, (price, value) = _THE_HOME.sub(" ", s), _place_price(s)
        asks = bool(_EXTRA.search(rest) or _NOT_INCLUDED.search(rest))
        own, worth = bool(_OF_ITS_OWN.search(s)), None
        if not price and asks and _included_part(s):
            own, asks = True, False
        if price and not asks and (own or value):
            own, price, worth = True, None, price   # Keep the value for checking the total.
        elif price and own and _SECOND.search(s) and must(s) is not True:
            asks, price = False, None               # One space is included and a second one is for sale.
        before = {"kind": _where(s), "sells": asks or bool(price), "own": own and not asks and not price, "price": price, "worth": worth, "second": bool(_SECOND.search(s)), "none": none, "words": s}
        out.append(before)
    return out


def _its_place(its: list[dict]) -> tuple[str | None, list[dict]]:
    """Choose the best space and its descriptions. Ignore a second space if the first is known."""
    named = [m for m in its if m["kind"]]
    first = [m for m in named if not m["second"]] or named
    kind = next((k for k in KINDS if any(m["kind"] == k for m in first)), None)
    return kind, [m for m in first if m["kind"] == kind or kind == "closed" and m["kind"] == "unsaid"]


@functools.lru_cache(maxsize=256)
def amounts(text: str) -> frozenset[int]:
    """Collect the amounts in the ad, including the asking price."""
    return frozenset(int(float(m[3].replace(",", ".")) * 1000) if m[3] else int(re.sub(r"\D", "", m[1] or m[2])) for m in _PRICE.finditer(text[:WHOLE]))


def held(text: str, box: int | None, price: int) -> bool:
    """Check whether the home and its extras add up to the asking price."""
    named = amounts(text) if isinstance(box, int) and box else frozenset()
    if not named or box + price in named:
        return False
    small = {n for n in named if 1_000 <= n <= PLACE_PRICE[1] and n != price}
    left = {box - price - home for home in named if box / 2 <= home < box}
    return any(r == 0 or r in small or any(r - n in small and r - n != n for n in small) for r in left)


# What the asking price includes though it has to be bought: "including the compulsory parking space of €19,000", "the compulsory garage is included".
_DUTY = rf"(?:compulsory|mandatory|required|obligatory|must be (?:bought|purchased|taken)|verplicht\w*|obligatoires?|obligatorisch\w*|obligatori[oa]s?|verpflicht\w*|pflichtstellplatz|verbindlich\w*|zwingend\w*|{_NOT_OPTIONAL})\b"
_INCLUDED = r"(?:included|inbegrepen|compris(?:es?)?|inclus(?:es?)?|incluid[oa]s?|enthalten|inbegriffen)"
_SPANISH_NO = r"no\s+(?:(?:est[aá]n?|se|es|son|as[ií]|el|la|los|las|un|una)\b|inclui\w+|incluy\w+|comprend\w+)"
_SO_FAR = rf"(?:(?!\b(?:not|niet|pas|non|{_SPANISH_NO}|geen|nicht|{_DUTY})\b|n['’]t\b|,\s*(?:(?:de|een|the|an?|la|une)\s+)?(?:{_STORE.pattern}|{_FURNITURE.pattern})\s+(?:(?:is|est)\s+)?{_INCLUDED})[^;])"
_HOLDS = re.compile(
    r"\bacquisto del garage è obbligatorio[^;]{0,40}?(?<!\bnon )\binclus[oi] nel prezzo\b|"
    r"\bcompra da garagem é obrigatória(?:[^;,(]{0,20}\d\s*(?:€|euros?)?)?\s*[,(]?\s*(?:e\s+)?(?:já\s+|está\s+)?inclu[ií]d[oa]s? no preço\b|"
    r"(?<!not )(?<!n't )(?<!n’t )(?<!niet )(?<!non )(?<!no )\b(?:including|includes?|inclusief|incl\.?|met inbegrip van|omvat|bevat|y compris|incluant|inclut|comprend|incluye|incluyendo|enthält|inklusive)\s+(?!pas\b|niet\b|not\b|nicht\b)"
    rf"(?:(?:an?|the|de|het|een|le|la|el|une?|der|die|den|das)\s+|l['’])?(?:(?:\w+\s+){{0,3}}?{_DUTY}|(?:\w+\s+){{0,2}}?(?:{_MONEY}\s?{_NUMBER}\s+)?{_A_THING}\w*{_SO_FAR}{{0,40}}?\b{_DUTY})"
    rf"|\b{_DUTY}{_SO_FAR}{{0,60}}?\b(?:is|are|both|zijn|beide|est|sont|tous|toutes|ist|sind|es|est[aá]n?|son)\s+(?:(?!not|niet|pas|non|no|nicht)\w+\s+){{0,3}}?{_INCLUDED}\b"
    rf"|\b{_DUTY}{_SO_FAR}{{0,60}}?\b(?:{_INCLUDED}|incl\.?|begrepen|already|al|déjà|ya)\s+(?:in|dans|en)\s+(?:(?:the|de|het|le|el)\s+)?(?:(?:asking|sale)\s+|vraag|verkoop)?(?:price|prijs|prix|precio)\b"
    rf"|(?<!not )\bincluded\s+(?:in the (?:asking )?price\s+)?and (?:is |are )?{_DUTY}"
    rf"|\b{_DUTY}{_SO_FAR}{{0,60}}?\bim (?:kauf)?preis {_INCLUDED}\b"
    rf"|{_A_THING}\w*{_SO_FAR}{{0,40}}?\b{_INCLUDED}\b{_SO_FAR}{{0,30}}?\b(?:purchase|aankoop|achat)\s+(?:is\s+|est\s+)?{_DUTY}"
    rf"|\b(?:in the (?:asking )?price|in de (?:vraag|verkoop)?prijs|dans le prix|im (?:kauf)?preis)\b{_SO_FAR}{{0,60}}?\b{_DUTY}{_SO_FAR}{{0,60}}?\b{_INCLUDED}\b", re.I)
_DENIES = re.compile(rf"\b(?:not|niet|pas|non|{_SPANISH_NO}|sin|geen|nicht|excl\w*|without|zonder|sans|ohne)\b", re.I)
# What is said of the tax says nothing of the garage: "+ 21% VAT", "TVA en sus", "(VAT is included)".
_TAX = r"(?:b\.?t\.?w|t\.?v\.?a|v\.?a\.?t)\b\.?"
_OF_TAX = re.compile(rf"(?:\+|\b(?:plus|excl\w*|incl\w*|hors|zonder|without|y compris)\b\.?)\s*(?:\d{{1,2}}\s?%\s*(?:de\s+)?)?{_TAX}"
                     rf"|\b{_TAX}\s+(?:(?:is|est|not|niet|non|pas)\s+){{0,2}}(?:incl\w*|inbegrepen|compris\w*|excl\w*|en sus|en plus|extra|bovenop|on top)\b", re.I)
_ON_TOP = re.compile(rf"\+\s*{_MONEY}?\s*\d|\bextra\b|\badditional\b|bovenop|on top\b|en plus\b|en sus\b|suppl[ée]ment|meerprijs|toeslag|zzgl|zusätzlich", re.I)
_NO_EXTRA = re.compile(rf"(\b{_DUTY}\s+(?:\w+\s+)?{_A_THING}\w*(?:[^,;(]|,(?=\d)){{0,30}}\b(?:is|are) included in the price)[,;]?\s+(?:(?:at|with)\s+)?(?:no|without)\s+(?:any\s+)?extra\b", re.I)
# A list can continue after a comma. A separate sale has terms of its own.
_NEXT = re.compile(r"(?:[,;]\s*(?:(?:and|but|while|en|maar|terwijl|et|mais|und|aber)\s+)?|\b(?:and|but|while|en|maar|terwijl|et|mais|und|aber)\s+)(?=(?:the|an?|de|het|een|le|la|les|une?|der|die|das)\s|l['’])", re.I)
_BY_ITSELF = re.compile(
    r"\b(?:separately|apart|afzonderlijk|séparément|separat|for sale|te koop|à vendre|optione\w*|optional|optionnel\w*)\b"
    r"|(?<!which )(?<!that )(?<!die )(?<!dat )(?<!qui )\b(?:is|are|must|costs|zijn|moet|moeten|dient|dienen|komt|kost|est|sont|doit|doivent|co[uû]te|ist|sind|muss)\b", re.I)


def _included_part(s: str) -> str:
    """Keep the list of included purchases up to a denial, leaving out independent sales."""
    if not (m := _HOLDS.search(s)):
        return ""
    cuts = [n.start() for n in _NEXT.finditer(s)]
    if cuts:
        parts = [s[a:b] for a, b in zip([0, *cuts], [*cuts, len(s)])]
        s = "".join(part for part in parts if _HOLDS.search(part) or not (_BY_ITSELF.search(part) or _ON_TOP.search(part)))
        if not (m := _HOLDS.search(s)):
            return ""
    if _ON_TOP.search(_NO_EXTRA.sub(r"\1 ", s)):
        return ""
    but = _DENIES.search(s, m.end())
    return s[:but.start()] if but else s


def within(text: str, box: int | None) -> frozenset[int]:
    """Amounts included by the ad's words, unless adding them to the box gives a total the ad names."""
    if not box:
        return frozenset()
    its = set()
    for sentence in sentences(text):
        if not (s := _included_part(_OF_TAX.sub(" ", sentence))):
            continue
        its.update(n for what, n, _ in offers(s) if what)
        if total := _place_price(s)[0]:
            its.add(total)       # Two compulsory spaces can have one price each.
    return frozenset(its - {n - box for n in amounts(text)}) if its else frozenset()


def for_the_home(sentence: str, box: int | None) -> bool:
    """Check whether the ad quotes the asking price for the home alone."""
    return any(n == box and (f := _FOR.match(sentence, b)) and not _PLACE.search(re.split(r"[,;()]|\s[-–]\s|€|\d", sentence[f.end():])[0]) for _, b, n in _amounts(sentence))


def in_the_price(words: str) -> bool:
    """Check for inclusion without a separate charge."""
    return bool(_OF_ITS_OWN.search(words)) and not _EXTRA.search(words) and not _NOT_INCLUDED.search(words)


def _where(s: str) -> str:
    """Check for outdoor parking only in the clause that mentions parking."""
    if _GARAGE.search(s) or _INSIDE.search(s):
        return "closed"
    if any(_PLACE.search(part) and _OUTSIDE.search(part) for part in re.split(r"[,;:]|\s(?:en|and|et|met|with|avec)\s", s)):
        return "open"
    return "unsaid"


# "The price does not include the compulsory garage": a denial of the price, not of the garage or the duty. One way to say it, for all the rules that read the sentence.
_LEFT_OUT = re.compile(
    r"\b(?:do(?:es)?(?: not|n['’]t) include|(?:omvat|omvatten|bevat)\s+niet|exclusief|n['’]inclu(?:t|ent)\s+pas|ne\s+compren(?:d|nent)\s+pas|sans\s+compter)\b"
    r"(?=\s+(?:l['’])?(?:[\w'’]+\s+){0,4}?(?:compulsory|mandatory|required|obligatory|verplicht|obligatoire|(?:not|non|niet)[\s-]option))"
    r"|\b(?:isn['’]t|aren['’]t) included\b|\benthält nicht\b|(?:(?<=price )|(?<=prijs )|(?<=prix ))(?:do(?:es)?(?: not|n['’]t) include|(?:omvat|bevat)\s+niet|n['’]inclut\s+pas|ne\s+comprend\s+pas)\b", re.I)


_NO_IN_PRICE = re.compile(r"\b(?:no|geen) ((?:private |eigen )?(?:parking(?: (?:space|stall|bay))?|garage|stall|(?:auto)?(?:staan|parkeer)plaats)) (?:is )?(?:included|inbegrepen)\b", re.I)
_AND = re.compile(r"\s*[,;]\s+|\s+(?:en|et|and|maar|mais|but)\s+", re.I)


def _parts(sentence: str) -> list[str]:
    """A sentence that calls one thing compulsory and another optional, each at its price, is two: "compulsory parking at €20,000 and an optional cellar at €5,000"."""
    if _NO_IN_PRICE.search(sentence) and (owed(sentence) or _MAY.search(sentence)):
        sentence = _NO_IN_PRICE.sub(r"\1 not included", sentence)
    if len(sentence) <= 300 and owed(sentence) and _MAY.search(sentence):
        for m in _AND.finditer(sentence):
            one, rest = sentence[:m.start()], sentence[m.end():]
            if {must(one), must(rest)} == {True, False} and all(any(what for what, _, _ in offers(s)) for s in (one, rest)):
                return [one, *_parts(rest)]
    return [sentence]


def sentences(text: str | None) -> list[str]:
    """An ad's sentences, each on one line, with what the price leaves out said in one way. Only a question about a duty keeps its question mark."""
    whole = (_LEFT_OUT.sub("not included:", " ".join((raw if _ASKS_DUTY.search(raw) else raw.rstrip().removesuffix("?")).split())) for raw in _SENTENCE.split(_SHORT.sub(r"\1 ", _FROM.sub("vanaf", (text or "")[:WHOLE]))))
    return [part for s in whole for part in _parts(s)]


def said(text: str | None, box: int | None = None) -> dict | None:
    """Return the best space and its terms, an explicit absence or None if the ad is silent."""
    its = mentions(text)
    kind, about = _its_place(its)
    if kind is None:
        return {"kind": None, "how": "none", "price": None} if any(m["none"] for m in its) else None
    how = "extra" if any(m["sells"] for m in about) and not any(m["own"] for m in its) else "included"
    prices = [m["price"] for m in about if m["price"] and m["kind"] == kind] or [m["price"] for m in about if m["price"]]
    price = min(prices, default=None) if how == "extra" else None
    if price and (held(text or "", box, price) or price in within(text or "", box)):
        how, price = "included", None
    return {"kind": kind, "how": how, "price": price}
