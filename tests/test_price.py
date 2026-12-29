"""Which purchases count towards the price of a home."""
import json
import time
from pathlib import Path

import pytest

from house import judge, price
from house.listing import Listing
from tests.homes import OWNERS, home, listing

CASES = json.loads((Path(__file__).parent / "fixtures/on_top_cases.json").read_text(encoding="utf-8"))

MUST = [
    ("Garagebox verplicht bij te kopen voor €24.000.", 24000), ("Een ondergrondse staanplaats dient verplicht mee aangekocht te worden voor €29.000.", 29000),
    ("A cellar and a mandatory parking space (+ €27.000) are sold with the flat.", 27000), ("An indoor parking space must be purchased with the flat (€23,000).", 23000),
    ("La vente du bien est indissociablement liée à l’achat d’une place de parking au prix de 28.000 €.", 28000), ("Un garage est vendu obligatoirement avec ce logement, en supplément au prix de 26.000 €.", 26000),
    ("De parkeerplaats is een onlosmakelijk deel van de verkoop, voor €14.000 bovenop de prijs.", 14000), ("Optional garage (mandatory) for + €25,000", 25000),
    ("Garage box with compulsory supplement (€37,000).", 37000), ("Obligation to buy the garage for €28.000", 28000),
    ("De staanplaats onder het gebouw maakt integraal deel uit van de koop, voor een bijkomend bedrag van € 25.000.", 25000), ("L'appartement est vendu avec son garage fermé, en supplément au prix de 21.000 €.", 21000),
    ("Le bien a un box garage au sous-sol. Obligation d'achat avec le bien au prix de 32.000 €.", 32000),
]
MAY = [
    ("An optional garage is offered at €24,000.", 24000), ("Un garage optionnel à 24.000 €.", 24000),
    ("Een garagebox is optioneel te koop voor € 24.000.", 24000), ("Possibilité d'acquérir un garage en supplément (28.000 €).", 28000), ("Price: €274,000 + €26,000 for the garage (not compulsory).", 26000),
    ("Underground parking available for €31,000.", 31000), ("Een staanplaats kan afzonderlijk aangekocht worden voor € 19.000 (geen aankoopverplichting).", 19000),
]
UNSAID = [("Asking price: €219,000 + locked garage at €30,000.", 30000), ("Kelder + ruime garage ±16 m² (€27.000)", 27000)]


@pytest.mark.parametrize("text, amount", MUST)
def test_a_place_that_must_be_bought(text, amount):
    assert [(t["what"], t["price"], t["must"]) for t in price.on_top(text, 310_000)] == [("place", amount, True)]


@pytest.mark.parametrize("text, amount", MAY)
def test_an_optional_space(text, amount):
    assert [(t["what"], t["price"], t["must"]) for t in price.on_top(text, 310_000)] == [("place", amount, False)]


@pytest.mark.parametrize("text, amount", UNSAID)
def test_a_space_with_a_price_but_no_terms(text, amount):
    assert [(t["price"], t["must"]) for t in price.on_top(text, 310_000)] == [(amount, None)]


@pytest.mark.parametrize("text", [
    None, "", "Garage inbegrepen in de prijs.", "Garage te huur voor 95 euro per maand.", "Parking at a surcharge.", "Geen garage.", "Woning met garage te koop aan € 312.000.",
    "Geen renovatieverplichting. Vraagprijs: 275.000 euro.", "Compulsory service contract of €1,400 a month.", "A cellar can be bought for €5,000."])
def test_what_adds_nothing(text):
    assert price.on_top(text, 312_000) == []


@pytest.mark.parametrize("text", [
    "De garage (€ 25.000) is inbegrepen in de vraagprijs.", "Price: €315,000, garage included (value €25,000).", "The flat is sold with the garage (value €25,000).",
    "Appartement met garage, momenteel verhuurd voor € 12.000 per jaar.", "Appartement met garage. Een tweede garagebox is te koop voor € 24.000.",
    "The price includes an underground parking space (€25,000).", "Price: €315,000 including garage (€25,000).", "De prijs omvat ook een garage van € 25.000.", "Prijs met inbegrip van garage (€ 25.000).",
    "Le prix de vente inclut un garage de 25.000 €.", "Huurinkomsten garage en appartement: € 13.200.", "Loyer annuel appartement + garage: 12.000 €.", "Appartement met garage, nu € 15.000 goedkoper!",
    "Appartement met garage, prijs verlaagd met € 15.000!", "Appartement met parking, bespaar € 25.000 op de registratierechten.", "Wordt verkocht met de inboedel ter waarde van € 10.000.",
    "The flat is sold with the furniture (worth €10,000).", "Prijs is inclusief 1 garage, een 2de garage is mogelijk voor € 24.000.", "Dak van de garage vernieuwd in 2021 (€ 8.500).",
    "Garage te koop mits meerprijs. Reservekapitaal: € 45.000.", "Possibilité d'acheter un garage. Frais d'acte estimés à 15.000 €.",
    "Appartement met garage. Zonnepanelen mogelijk mits meerprijs van € 8.000.", "Parking en sous-sol. Travaux de toiture obligatoires votés: 12.000 €.", "Garage en gebouw met een reservefonds van € 45.000."])
def test_values_and_unrelated_costs_do_not_price_the_garage(text):
    assert price.on_top(text, 315_000) == []


@pytest.mark.parametrize("text", [
    "De garage moet niet verplicht mee aangekocht worden: € 24.000.", "Garagebox voor € 24.000, dient niet verplicht aangekocht te worden.", "The garage at €24,000 does not have to be bought.",
    "Garage: 24.000 €, aucune obligation d'achat.", "Garage niet-verplicht bij te kopen voor € 24.000.", "Een ondergrondse garagebox aan € 24.000, al is dit geenszins verplicht.",
    "Geen renovatieverplichting, garage mogelijk voor € 24.000.", "The flat is sold with a cellar, and a garage is optional for €24,000.", "Garage niet verplicht maar optioneel: € 24.000.", "Garage non obligatoire, en option pour 24.000 €.",
    "The price does not include the garage, which is optional (€24,000)."])
def test_a_denial_means_the_purchase_is_optional(text):
    assert [(t["what"], t["price"], t["must"]) for t in price.on_top(text, 315_000)] == [("place", 24000, False)]


@pytest.mark.parametrize("text, sold", [
    ("Garage verplicht aan te kopen voor € 25.000 (+ kosten € 4.500).", [("place", 25000, True)]),
    ("Garagebox te koop voor € 30.000. Staanplaats buiten te koop voor € 10.000.", [("place", 30000, False)]),
    ("Garage (€ 30.000) en autostaanplaats (€ 15.000) verplicht.", [("place", 45000, True)]),
    ("Verplicht: garage (€ 25.000) en kelder (€ 5.000).", [("place", 25000, True), ("store", 5000, True)]),
    ("Berging en inboedel verplicht over te nemen voor € 8.000.", [("store", 8000, True)]),
    ("Eén autostaanplaats is inbegrepen in de prijs. Een tweede autostaanplaats is verplicht: + € 25.000.", [("place", 25000, True)]),
    ("Garagebox die bijgekocht moet worden: € 25.000.", [("place", 25000, True)]), ("Ondergrondse garage die mee aangekocht moet worden (€ 25.000).", [("place", 25000, True)]),
    ("Le garage n'est pas vendu séparément: 25.000 €.", [("place", 25000, True)]), ("Garage te koop. De prijs is € 25.000.", [("place", 25000, False)]), ("Garage for sale. The price is €25,000.", [("place", 25000, False)]),
    ("Verplichte aankoop van 2 staanplaatsen aan € 15.000 per stuk.", [("place", 30000, True)]), ("Garage optioneel voor € 25.000. Appartement met garage en verplicht asbestattest.", [("place", 25000, False)]),
    ("Garage: EUR 25.000.", [("place", 25000, None)]), ("Garage: 25.000.", [("place", 25000, None)]),
    ("Garage at an additional cost of €25,000.", [("place", 25000, None)]), ("Parking souterrain: frais supplémentaires de 25.000 €.", [("place", 25000, None)]),
    ("A closed garage (now rented) is offered too, at an additional cost of €25,000.", [("place", 25000, None)]), ("30.000€ supplémentaires pour un garage fermé, idéal pour un vélo (pas obligatoire).", [("place", 30000, False)]),
    ("Optioneel (+ € 32.000): garage nr. 7.", [("place", 32000, False)]), ("Possibilité d'acquérir un box en supplément (+34 000 €).", [("place", 34000, False)])])
def test_each_amount_matches_its_purchase(text, sold):
    assert [(t["what"], t["price"], t["must"]) for t in price.on_top(text, 300_000)] == sold


def test_the_box_includes_several_purchases():
    assert price.together([(317_000, price.on_top("Appartement € 286.000, garage € 26.000, kelder € 5.000. Totaal € 317.000.", 317_000))]) == []


def test_what_the_price_box_holds_already_is_not_added_a_second_time():
    text = "A garage and a cellar are in the price (290.000 euro for the flat and the cellar - 20.000 euro for the garage)."
    held = price.on_top(text, 310_000)
    assert held == [{"what": "place", "kind": "closed", "price": 20000, "must": None, "held": True}] and price.together([(310_000, held)]) == []
    assert price.on_top(text, 290_000) == [{"what": "place", "kind": "closed", "price": 20000, "must": None}], "another site's box may be the flat alone"
    assert price.on_top("Price: €338,000, with the mandatory garage (+ €26,000).", 312_000)[0]["price"] == 26000, "the sum of the two is no word that the box holds it"


@pytest.mark.parametrize("text", [
    "€361,000, including the compulsory parking space of €19,000.", "Price: €361,000 including a compulsory parking space (€19,000).", "The price includes the compulsory garage of €19,000.",
    "Vraagprijs € 361.000, inclusief verplichte staanplaats van € 19.000.", "De prijs is inclusief de verplicht aan te kopen garage (€ 19.000).", "Prix : 361.000 €, y compris le parking obligatoire de 19.000 €.",
    "Prix de 361.000 € incluant l'emplacement de parking obligatoire de 19.000 €.", "€361,000, including the parking space of €19,000, which is compulsory.", "Vraagprijs € 361.000 inclusief staanplaats (verplicht, € 19.000).",
    "In de vraagprijs van € 361.000 is de verplichte staanplaats van € 19.000 inbegrepen.", "De verplichte garage (€ 19.000) is inbegrepen in de vraagprijs.", "The compulsory garage (€19,000) is included in the price.",
    "Le garage obligatoire (19.000 €) est compris dans le prix.",
    "Compulsory parking: €19,000 included in the price.", "Compulsory parking space at €19,000, already in the asking price.", "Compulsory parking €19,000 (incl. in the price).", "Verplichte staanplaats: € 19.000, inbegrepen in de prijs.",
    "Verplichte garage van € 19.000 inbegrepen in de vraagprijs.", "Parking obligatoire: 19.000 € compris dans le prix.", "Verplichte autostaanplaats van €19.000 is in de prijs inbegrepen."])
def test_a_compulsory_place_that_the_price_includes_is_not_added_to_it(text):
    (one,) = price.on_top(text, 361_000)
    assert (one["price"], one["must"], one.get("held")) == (19000, True, True) and price.together([(361_000, [one])]) == []


@pytest.mark.parametrize("text, box", [
    ("€361,000, including the compulsory parking space of €19,000.", 342_000),       # the box is the home alone: with the place it makes the price that the text names
    ("Price not including the compulsory parking space of €19,000.", 342_000), ("Exclusief verplichte staanplaats van € 19.000.", 342_000), ("Prix non compris le parking obligatoire de 19.000 €.", 342_000),
    ("Kitchen included, with a compulsory parking space at €19,000.", 342_000), ("De verplichte garage (€ 19.000) is niet inbegrepen.", 342_000),
    ("Asking price €342,000, which does not include the compulsory parking space of €19,000.", 342_000), ("The price does not include the compulsory parking space (€19,000).", 342_000),
    ("The price doesn't include the parking space, which must be bought for €19,000.", 342_000), ("De prijs omvat niet de verplicht aan te kopen garage (€ 19.000).", 342_000),
    ("De vraagprijs omvat niet de verplichte staanplaats van € 19.000.", 342_000), ("Le prix de 342.000 € ne comprend pas le parking obligatoire de 19.000 €.", 342_000),
    ("Le prix n'inclut pas le parking obligatoire (19.000 €).", 342_000), ("342.000 €, sans compter le parking obligatoire de 19.000 €.", 342_000), ("€ 342.000, exclusief de niet-optionele garage van € 19.000.", 342_000),
    ("The compulsory garage (€19,000) is not included in the price.", 342_000), ("Le garage obligatoire (19.000 €) n'est pas compris dans le prix.", 342_000), ("Price including VAT, compulsory parking space at €19,000.", 342_000),
    ("De verplichte garage (€ 19.000, kosten inbegrepen) komt bij de prijs.", 342_000), ("Compulsory parking: €19,000 not included in the price.", 342_000), ("Verplichte staanplaats: € 19.000, niet inbegrepen in de prijs.", 342_000), ("De verplichte garage (€ 19.000) is niet in de prijs inbegrepen.", 342_000),
    ("Kosten inbegrepen in de prijs. Verplichte garage: € 19.000.", 342_000),
    ("De garage is verplicht aan te kopen en kost € 19.000.", 342_000), ("The compulsory garage costs €19,000.", 342_000), ("The parking space, which must be bought, costs €19,000.", 342_000),
    ("Le garage obligatoire coûte 19.000 €.", 342_000), ("De vraagprijs omvat de verplichte berging, niet de verplichte garage van € 19.000.", 342_000),
    ("The price includes the compulsory cellar, not the compulsory garage of €19,000.", 342_000), ("Le prix comprend la cave obligatoire, pas le garage obligatoire de 19.000 €.", 342_000)])
def test_a_compulsory_place_beside_the_price_is_added_to_it(text, box):
    assert [(t["price"], t["must"], t.get("held")) for t in price.on_top(text, box)] == [(19000, True, None)]


@pytest.mark.parametrize("text", [
    "The parking space is not optional: €19,000.", "The garage (€19,000) is not optional.", "De garage is niet optioneel (€ 19.000).", "Le garage n'est pas optionnel : 19.000 €.",
    "The garage isn't optional: €19,000.", "The garage is not optional but mandatory (€19,000).", "De staanplaats is niet facultatief, prijs € 19.000.",
    "Le parking n'est pas en option : 19.000 €.", "The parking space is by no means optional (€19,000)."])
def test_what_is_not_optional_must_be_bought(text):
    assert [(t["what"], t["price"], t["must"]) for t in price.on_top(text, 342_000)] == [("place", 19000, True)]


def test_two_lines_that_a_site_glued_together_are_two():
    glued = "Meubilair: verplicht forfait van 7.900 € bovenop de vraagprijsMogelijkheid tot een parkeerplaats voor 24.000 €"
    assert [(t["what"], t["price"], t["must"]) for t in price.on_top(glued, 250_000)] == [("place", 24000, False), ("furniture", 7900, True)]


def test_the_cellar_and_the_furniture_only_where_they_must_be_bought():
    text = "Furniture: obligatory flat fee of €7,900 on top of the price. A cellar must be bought for €5,000. Parking possible at 24.000 €."
    assert price.on_top(text, 250_000) == [{"what": "place", "kind": "unsaid", "price": 24000, "must": False}, {"what": "store", "kind": None, "price": 5000, "must": True},
                                           {"what": "furniture", "kind": None, "price": 7900, "must": True}]


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_what_counts_in_the_price(case):
    """The same cases hold the site's SQL (site/worker/lib/price.test.ts): one rule, said twice."""
    its = [t for t in price.together([(ad["box"], ad["on_top"]) for ad in case["ads"]]) if price.counts(t)]
    assert its == case["counted"] and sum(t["price"] for t in its) == case["extra"] and sum(t["price"] for t in its if t["must"]) == case["must"]


def test_the_listing_carries_what_its_words_sell_on_top():
    a = Listing(source="site-a", source_id="1", url="https://x", detail="full", price=300_000, description="Garage verplicht bij te kopen voor € 26.000.")
    assert a.to_dict()["on_top"] == [{"what": "place", "kind": "closed", "price": 26000, "must": True}]
    held = Listing(source="site-a", source_id="2", url="https://x", detail="full", price=310_000, description="Garage in the price (€290,000 for the flat, €20,000 for the garage).")
    assert held.to_dict()["on_top"][0]["held"] is True and held.to_dict()["parking_said"] == {"kind": "closed", "how": "included", "price": None}


def test_the_judge_counts_the_garage_only_when_compulsory_and_never_per_square_metre():
    for terms, total in [("mandatory", 338_000), ("optional", 312_000)]:
        ad = listing(price=312_000, living_m2=80, description=f"A garage for €26,000 ({terms}).")
        doc = judge.build_input(home(listings=[ad]), OWNERS).doc
        assert doc["home"]["price"] == total
        assert doc["around"]["price_per_m2"] == 3900
        assert doc["listings"][0]["price"] == 312_000


def test_nobody_can_make_the_reader_crawl():
    began = time.time()
    for bit in ("Garage € " + "123 " * 1_500, "verplicht dient " * 3_000, "kelder verplicht € 5.000 " * 2_000, "niet " * 10_000):
        price.on_top((bit * (60_000 // len(bit) + 1))[:60_000], 300_000)
    assert time.time() - began < 6
