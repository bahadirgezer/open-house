"""Somebody's own ads (house/ads.py): what has to be bought along is in the price, ads become homes, and what they contradict is settled, just as the
program does it with the ads of the example homes."""

import pytest

from bench import examples
from house import dedupe, settle
from house.ads import Cost, Extra, Pair, cost, same_home, settled
from house.photos import photo_print

HOMES = examples.homes()
SCALE = {"A+": 0, "A": 100, "B": 200, "C": 300, "D": 400, "E": 500, "F": None}
FACTS = {"price": 300_000, "living_m2": 80, "bedrooms": 2, "type": "apartment", "postcode": "2800"}


@pytest.fixture(scope="module")
def ads():
    """Every ad of the example homes, as somebody would give it."""
    return [{**{k: v for k, v in ad.to_dict().items() if v is not None and k not in ("key", "source", "source_id", "photos", "region")}, "id": f"{name}/{i}",
             "site": ad.source, "gone": i in home.gone, "photos": [photo_print(home.shot(u).read_bytes()) for u in ad.photos]} for name, home in HOMES.items() for i, ad in home.ads]


def ad(name, site, **more):
    return {"id": name, "site": site, **FACTS, **more}


def two(a: dict, b: dict) -> str:
    """What becomes of two ads, on two sites, that are the same but for what is given."""
    found = same_home([ad("a", "one.example", **a), ad("b", "two.example", **b)])
    return found.joined[0].why if found.joined else f"open: {found.open[0].why}" if found.open else "two homes"


# ------------------------------------------------------------ what must be bought with the home

def test_the_bright_flat_costs_more_once_its_parking_space_is_compulsory():
    flat = HOMES["14-bright-flat"]
    words = {name: ad.description for name, ad in flat.ads}
    assert cost(342_000, flat.before["a-old"][1]) == Cost(342_000, [Extra("parking", 19_000, False)])
    assert cost(342_000, words["a-old"]) == cost(342_000, words["a"]) == Cost(361_000, [Extra("parking", 19_000, True)])


@pytest.mark.parametrize("words, to_pay, extras", [
    ("Emplacement de parking obligatoire : 19.000 €.", 361_000, [("parking", 19_000, True)]),
    ("Emplacement de parking en option : 19.000 €.", 342_000, [("parking", 19_000, False)]),
    ("Parking space in the basement: €19,000.", 342_000, [("parking", 19_000, None)]),
    ("L'emplacement de parking doit être acheté avec l'appartement, pour 19.000 €. La cave est obligatoire aussi : 4.500 €.", 365_500, [("parking", 19_000, True), ("storage", 4_500, True)]),
    ("The furniture must be taken over for €3,000.", 345_000, [("furniture", 3_000, True)]),
    ("Der Kellerraum muss für 6.000 € gekauft werden.", 348_000, [("storage", 6_000, True)]),
    ("Der Keller muss für 6.000 € gekauft werden.", 348_000, [("storage", 6_000, True)]),
    ("Der Keller ist optional für 6.000 € erhältlich.", 342_000, []),
    ("Der Kauf des Kellers für 7.000 € ist verpflichtend.", 349_000, [("storage", 7_000, True)]),
    ("A compra da garagem é obrigatória por mais 28.000 € (carregador incluído no preço).", 370_000, [("parking", 28_000, True)]),
    ("De garage kan, maar moet niet mee aangekocht worden voor € 18.000.", 342_000, [("parking", 18_000, False)]),
    ("U moet weten dat de garage apart aan te kopen is voor € 18.000.", 342_000, [("parking", 18_000, False)]),
    ("U dient bij uw bod te vermelden of u de garage wenst aan te kopen voor € 23.000.", 342_000, [("parking", 23_000, False)]),
    ("U moet er snel bij zijn om de laatste garage aan te kopen voor € 24.000.", 342_000, [("parking", 24_000, False)]),
    ("Bij interesse in de garage dient u dit te melden bij uw bod (optioneel aan te kopen voor € 25.000).", 342_000, [("parking", 25_000, False)]),
    ("De koper moet zelf instaan voor de afwerking, parking optioneel aan te kopen voor € 16.000.", 342_000, [("parking", 16_000, False)]),
    ("A compra da garagem é obrigatória por mais 30.000 €, com carregador incluído no preço.", 372_000, [("parking", 30_000, True)]),
    ("Der separate Kellerabstellraum muss für 8.500 € mitgekauft werden.", 350_500, [("storage", 8_500, True)]),
    ("Faut-il prévoir d’autres frais en plus de l’achat obligatoire de la cave à 6 000 € ?", 348_000, [("storage", 6_000, True)]),
    ("The garage must be bought separately for €29,000 (EV charger is included at no extra cost).", 371_000, [("parking", 29_000, True)]),
    ("The mandatory garage costs €24,000 and shelving is included at no extra cost.", 366_000, [("parking", 24_000, True)]),
    ("A parking space can be purchased for €20,000 if required.", 342_000, [("parking", 20_000, False)]),
    ("Optional garage at €23,000, a day's notice is required.", 342_000, [("parking", 23_000, False)]),
    ("The garage is to be purchased with the flat for €27,500 as required by the seller.", 369_500, [("parking", 27_500, True)]),
    ("Optional garage €22,000 (separate contract required – ask if interested).", 342_000, [("parking", 22_000, False)]),
    ("Garage available for €23,000 (appointment compulsory, please let us know if interested).", 342_000, [("parking", 23_000, False)]),
    ("Photo ID is mandatory for viewings, please let us know if you also wish to see the garage for sale at €25,000.", 342_000, [("parking", 25_000, False)]),
    ("Parking bay must be purchased separately for €17,500, charging point included in the price at no extra cost.", 359_500, [("parking", 17_500, True)]),
    ("The garage must be purchased separately for €25,000 but outdoor parking is included in the price at no extra cost.", 367_000, [("parking", 25_000, True)]),
    ("Flat for sale only with the adjoining garage at an extra €25,000, 24 hours’ notice required for viewings.", 367_000, [("parking", 25_000, True)]),
    ("Apartment and garage (€22,000 extra) to be sold as one lot, 48 hours’ notice required.", 364_000, [("parking", 22_000, True)]),
    ("The flat is sold with or without the garage (€23,000), no permit required for street parking.", 342_000, [("parking", 23_000, False)]),
    ("Purchase of the garage is required: €22,000.", 364_000, [("parking", 22_000, True)]),
    ("Die Kellersanierung ist verpflichtend und kostet 6.000 €.", 342_000, []),
    ("L'acquisto del garage è obbligatorio: 19.000 € non inclusi nel prezzo.", 361_000, [("parking", 19_000, True)]),
    ("Das Kellerabteil muss für 6.000 € gekauft werden.", 348_000, [("storage", 6_000, True)]),
    ("The price includes the compulsory cellar at no extra cost, garage must be purchased separately for €19,000.", 361_000, [("parking", 19_000, True)]),
    ("Two parking spaces must be bought, €19,000 each.", 380_000, [("parking", 38_000, True)]),
    ("A mandatory garage for £19k.", 342_000, []),
    ("The parking space must be bought for $19,000.", 342_000, []), ("", 342_000, []),
])
def test_what_the_words_sell_beside_the_home(words, to_pay, extras):
    assert cost(342_000, words) == Cost(to_pay, [Extra(*extra) for extra in extras])


def test_what_the_price_has_in_it_already_is_not_counted_again():
    for words in ("€342,000 for the flat and €19,000 for the parking space, which must be bought.", "Price €361,000, including the parking space of €19,000.", "Parking space included in the price."):
        assert cost(361_000, words) == Cost(361_000, []), words


@pytest.mark.parametrize("words, must", [
    ("Parking obligatoire à 20 000 € et cave en option à 5 000 €.", [("parking", 20_000)]), ("Mandatory parking at €20,000 and optional cellar at €5,000.", [("parking", 20_000)]),
    ("Verplichte staanplaats aan € 20.000 en optionele berging aan € 5.000.", [("parking", 20_000)]), ("Optional cellar at €5,000, compulsory parking at €20,000.", [("parking", 20_000)]),
    ("Optional parking at €20,000 and compulsory cellar at €5,000.", [("storage", 5_000)]), ("Verplichte garage € 25.000, een tweede staanplaats kan bijgekocht worden voor € 15.000.", [("parking", 25_000)]),
    ("Garage (€ 25.000) en kelder (€ 5.000) zijn verplicht aan te kopen.", [("parking", 25_000), ("storage", 5_000)]), ("The garage (€25,000) and the cellar (€5,000) must be bought.", [("parking", 25_000), ("storage", 5_000)])])
def test_each_thing_in_a_sentence_has_its_own_terms(words, must):
    its = cost(350_000, words)
    assert [(e.what, e.price) for e in its.extras if e.must] == must and its.to_pay == 350_000 + sum(price for _, price in must)


@pytest.mark.parametrize("codes, homes", [(("1012 AB", "1012 CD"), 2), (("1012 AB", "1012ab"), 1), (("1012", "1012 AB"), 1), (("B-2800", "2800"), 1), (("B-2800", "L-2800"), 2), (("B-2800", "b-2800"), 1), (("LS1 4AP", "LS1 4AQ"), 2), (("LS1 4AP", "LS14AP"), 1)])
def test_two_postcodes_that_differ_in_their_letters_are_two_places(codes, homes):
    ads = [{"id": site, "site": site, "postcode": code, "street": "Madeupstreet", "number": "5", "box": "1", "price": 300_000} for site, code in zip(("a", "b"), codes)]
    assert len(same_home(ads).homes) == homes


@pytest.mark.parametrize("text", [
    "The compulsory parking space costs €19,000–€25,000.",
    "The mandatory garage costs between €19,000 and €25,000.",
    "Verplichte garage vanaf € 19.000.",
    "Le garage obligatoire coûte entre 19.000 € et 25.000 €.",
    "Der Stellplatz muss ab 19.000 € mitgekauft werden.", "Der Stellplatz muss für mindestens 19.000 € mitgekauft werden.",
])
def test_a_variable_price_has_no_fixed_total(text):
    from house.grade import to_pay
    found = cost(342_000, text)
    assert found.to_pay == 361_000 and found.variable and found.fixed_total is None
    assert to_pay({"price": 342000, "text": text}) == (None, [])


def test_a_budget_check_does_not_assume_unclear_parking_is_optional():
    from house.grade import to_pay
    found = cost(342_000, "Parking space in the basement: €19,000.")
    assert found.to_pay == 342_000 and found.fixed_total is None
    long = "A large apartment. " * 600
    assert cost(342_000, long).fixed_total is None
    assert to_pay({"price": 342000, "ads": [{"text": long}, {"text": "From €342,000."}]}) == (None, [])


def test_the_asking_price_can_also_be_a_minimum():
    assert cost(342_000, "From €342,000.").fixed_total is None
    assert cost(342_000, "The compulsory garage costs €19,000.").fixed_total == 361_000
    assert cost(342_000, "An optional garage at €19,000, appointment required.").fixed_total == 342_000
    from house.grade import to_pay
    assert to_pay({"price": 342000, "text": "You have to buy the garage for €19,000."})[0] == 361_000


def test_the_limits_of_the_price_that_the_page_names():
    """When one of these is mended, the page has to say so (docs/parts.md)."""
    assert cost(361_000, "€361,000, including the compulsory parking space of €19,000") == Cost(361_000, [])
    assert cost(342_000, "The parking space must be bought for 19,000 USD.") == Cost(342_000, [])
    assert cost(342_000, "You pay €19,000 for a place to park").extras == []
    assert cost(342_000, "The compulsory parking space costs €19,000–€25,000.").to_pay == 361_000, "the first amount of the two"
    assert cost(342_000, "The furniture can be bought for €3,000.").extras == [] and cost(342_000, "The cellar can be bought for €4,500.").extras == []


def test_one_ad_costs_what_the_program_settles_for_it(ads):
    for one in ads:
        assert cost(one["price"], one["description"]).to_pay == settled([one]).facts["price"], one["id"]


# ------------------------------------------------------------ which ads are of one home

@pytest.mark.parametrize("photos", [True, False])
def test_the_example_ads_become_the_homes_that_the_program_makes_of_them(ads, photos):
    ads = [a if photos else {**a, "photos": []} for a in ads]
    rows = [{**a, "key": a["id"], "property_id": a["id"], "source": a["site"], "merged_into": None, "status": "for_sale", "address_slot": 0, "first_seen": n} for n, a in enumerate(ads)]
    made = dedupe.planned({"properties": rows, "listings": rows, "actions": [], "candidates": [], "photos": {a["id"]: tuple(int(p, 16) for p in a["photos"]) for a in ads if a["photos"]}})[1]
    found = same_home(ads)
    assert found.joined == [Pair(m.source, m.into, m.rule) for m in made.merges] and found.open == [Pair(c.a, c.b, c.reason) for c in made.candidates]
    assert sorted(i for home in found.homes for i in home) == sorted(a["id"] for a in ads)
    if photos:
        assert {len({i.split("/")[0] for i in home}) for home in found.homes} == {1} and len(found.homes) == len(HOMES)
        assert [(p.a, p.b, p.why) for p in found.open] == [("05-two-flats-a/a", "05-two-flats-b/b", "same facts, other photos")]


@pytest.mark.parametrize("a, b, what", [
    ({"street": "Spinnewielstraat 22 bus 101"}, {"street": "Spinnewielstraat", "number": "22/101"}, "address"),
    ({"street": "Rue du Rémouleur 17 bte 5"}, {"street": "Rue du Remouleur", "number": "17", "box": "5"}, "address"),
    ({"street": "Spinnewielstraat", "number": "22", "box": "101"}, {"street": "Spinnewielstraat", "number": "22", "box": "102"}, "two homes"),
    ({"street": "Spinnewielstraat", "number": "22", "price": 310_000}, {"street": "Spinnewielstraat", "number": "22"}, "open: same address, no box"),
    ({"epc_kwh": 143}, {"epc_kwh": 143}, "same facts, one ad a portal"),
    ({"epc_kwh": 143}, {"epc_kwh": 144}, "two homes"),
    ({}, {}, "two homes"),
])
def test_what_becomes_of_two_ads(a, b, what):
    assert two(a, b) == what


@pytest.mark.parametrize("code, same, other", [("10115", "D-10115", "10117"), ("SW1A 1AA", "sw1a1aa", "SW1A 2AA"), ("2800", "B-2800", "2801"), ("75001", 75001, "75002")])
def test_a_postcode_may_be_of_any_country(code, same, other):
    home = {"street": "High Street", "number": "12", "box": "3"}
    assert two({**home, "postcode": code}, {**home, "postcode": same}) == "address"
    assert two({**home, "postcode": code}, {**home, "postcode": other}) == "two homes"


def test_a_postcode_of_five_digits_is_never_taken_for_one_of_four():
    home = {"street": "High Street", "number": "12", "box": "3"}
    assert len(same_home({**ad(code, code, **home), "postcode": code} for code in ("10115", "0000", "0001")).homes) == 3


def test_flats_of_a_new_building_and_a_certificate_that_two_boxes_share_join_nothing():
    twins = {"epc_kwh": 143}
    assert two({**twins, "build_year": 2027}, twins) == "two homes"
    sheet = "20250312-0001234567-RES-1"
    assert two({"epc_ref": sheet}, {"epc_ref": sheet}) == "certificate"
    boxes = [{**ad(i, "x", epc_ref=sheet), "street": "Spinnewielstraat", "number": "22", "box": i} for i in ("1", "2")]
    assert len(same_home([*boxes, ad("3", "y", epc_ref=sheet)]).homes) == 3


def test_what_a_person_said_stands_over_the_rules():
    pair = [ad("a", "x", street="Spinnewielstraat", number="22"), ad("b", "y", street="Spinnewielstraat", number="22", price=310_000)]
    assert len(same_home(pair).homes) == 2
    assert same_home(pair, {("a", "b"): "same"}).homes == [["a", "b"]]
    one = [{**p, "box": "101"} for p in pair]
    assert same_home(one).homes == [["a", "b"]] and same_home(one, {("a", "b"): "different"}).homes == [["a"], ["b"]]


# ------------------------------------------------------------ what counts of one home's ads

def test_the_example_homes_are_settled_as_the_program_settles_them(ads):
    for name, home in HOMES.items():
        its = [a for a in ads if a["id"].startswith(f"{name}/")]
        got = settled(its, SCALE)
        want = settle.settle({}, [{"source": a["site"], "key": a["id"], "gone": a["gone"], "data": a} for a in its], ("", tuple(list(SCALE.items())[:-1]), "F"))
        assert (got.facts, got.because, got.alone) == (want["facts"], want["settled"], want["alone"])


def test_a_live_ad_s_words_count_before_its_form_and_what_has_to_be_bought_is_in_the_price():
    got = settled([{"id": "1", "site": "one.example", "price": 342_000, "epc_label": "A", "epc_kwh": 212, "description": "EPC 212 kWh/m² (label C). The parking space must be bought with the flat for €19,000."},
                   {"id": "2", "site": "two.example", "price": 329_000, "bedrooms": 3, "gone": True}], SCALE)
    assert got.facts == {"price": 361_000, "epc_label": "C", "epc_kwh": 212} and got.alone == 342_000
    assert [b.split(":")[0] for b in got.because] == ["price", "energy label", "old ads"] and "one.example's form says A" in got.because[1]


def test_what_nothing_settles_is_given_site_by_site():
    got = settled([{"id": "1", "site": "one.example", "bedrooms": 2}, {"id": "2", "site": "two.example", "bedrooms": 3}])
    assert got.facts == {"bedrooms": {"one.example": 2, "two.example": 3}} and got.because == [] and got.alone is None


def test_a_label_that_does_not_go_with_the_use_needs_your_country_s_scale_to_be_seen():
    pair = [{"id": "1", "site": "one.example", "epc_label": "B", "epc_kwh": 150}, {"id": "2", "site": "two.example", "epc_label": "E", "epc_kwh": 150}]
    assert settled(pair, SCALE).facts["epc_label"] == "B"
    assert settled(pair).facts["epc_label"] == {"one.example": "B", "two.example": "E"}


@pytest.mark.parametrize("ask", [same_home, settled])
def test_ads_that_cannot_be_told_apart_are_refused(ask):
    for wrong, says in (([{"site": "x"}], "an `id` and a `site`"), ([{"id": "1"}], "an `id` and a `site`"), ([{"id": "1", "site": "x"}] * 2, "the same `id`")):
        with pytest.raises(ValueError, match=says):
            ask(wrong)
