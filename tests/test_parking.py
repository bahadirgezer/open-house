"""What place for a car an ad's own words name (house/parking.py). Every sentence is made up, in the ways ads have of saying it."""
import time

import pytest

from house.listing import Listing
from house.parking import best, said

INSIDE = [
    "A parking bay below the building.", "Eigen autostaanplaats in het gebouw.", "Parkeerplaats gelegen in de kelder.", "Emplacement de parking dans l'immeuble.",
    "Deze woning heeft een eigen garage achter in de tuin.",
    "Ruime villa met zwembad en garage voor 3 wagens.",
    "The house has a private garage and a dry cellar.",
    "Nieuw dak - garage met automatische deur - dubbel glas.",
    "Er is ook een ondergrondse garagebox bij het appartement.",
    "De garagebox en de berging zijn inbegrepen in de vraagprijs.",
    "Handig voor wie rijdt: de inbegrepen ondergrondse autostaanplaats.",
    "U koopt deze flat met een ondergrondse staanplaats: geen parkeerzorgen meer.",
    "Elk appartement heeft een ondergrondse parking en een berging.",
    "Une parking intérieur et une cave vont avec ce bien.",
    "The flat comes with an indoor parking space and a store room.",
    # A selling point, a status and the home's own price are no price on a garage.
    "Sous-option - maison avec 3 chambres, garage et jardin.",
    "Woning met garage te koop aan € 312.000.",
    "Lichte flat met garage en kelder te koop aan de Voorbeeldstraat 7.",
    # A garage's number is no "no".
    "Locked garage No. 3 in the rear yard, free at the deed.",
    "Store room (No. 12) and garage (No. 5), both included in the sale price.",
]

ON_TOP = [
    ("No parking included, not optional.", "unsaid", None),
    ("Een ondergrondse staanplaats is optioneel te koop voor 24.000 euro.", "closed", 24000),
    ("De garagebox kan optioneel worden aangekocht aan € 33.000.", "closed", 33000),
    ("Possibilité d'acquérir un garage en supplément ( 28.000 €).", "closed", 28000),
    ("Possibilité d’acheter un garage en supplément. Libre à l'acte.", "closed", None),
    ("Store room included. Optional garage (+ €19,000).", "closed", 19000),
    ("Ondergrondse staanplaats aan 22.000 eur - niet inbegrepen in de prijs.", "closed", 22000),
    ("2 slaapkamers • kelder + ruime garage ±16 m² (€27.000)", "closed", 27000),
    ("Een garage is apart aankoopbaar voor wie dat wenst.", "closed", None),
    ("Price: €274,000 + €26,000 for the garage (not compulsory).", "closed", 26000),
    ("Un box fermé va avec ce bien, au prix de 21.000 €.", "closed", 21000), ("Autobox te koop voor € 32.000.", "closed", 32000), ("Closed box at 29000€.", "closed", 29000),
    ("A parking space in the basement at a price of €31,000, and a cellar besides, at €6,000", "closed", 31000),
    ("Flat round a quiet inner courtyard, and a mandatory parking space (+€23,000)", "unsaid", 23000),
    ("Divers : grand parking couvert avec cave (23.000€) en option", "closed", 23000),
    ("Possibilité de louer un garage dans la rue voisine.", "closed", None),
    # Without its euro; of several amounts the lowest; and told in the sentence after the one that names it.
    ("Een afgesloten garagebox is optioneel verkrijgbaar tegen een meerprijs van 27.500.", "closed", 27500), ("The garage can be purchased separately for 34,000.", "closed", 34000),
    ("Ondergrondse parkeerplaats bij aan te kopen (€33.000 voor een ruime of €21.000 voor een compacte).", "closed", 21000),
    ("Appartement: €298.500 – ondergrondse staanplaats: €28.000 – motorplaats: €9.000.", "closed", 28000),
    ("Le bien dispose d'un box garage au sous-sol. Obligation d'achat avec le bien au prix de 32.000 €.", "closed", 32000),
    ("Ondergrondse parkeerplaats (optie, niet verplicht! 26.000 EUR)", "closed", 26000),
    ("Garage te koop voor € 24.000. De maandelijkse kosten zijn 180 euro, inclusief de kosten van de garage.", "closed", 24000),
    # One the buyer must take has a price of its own all the same.
    ("Droge kelder. Garagebox verplicht bij te kopen voor €24.000.", "closed", 24000),
    ("A private garage must be purchased for €31,000.", "closed", 31000),
    ("Een ondergrondse parkeerplaats dient verplicht aangekocht te worden voor €29.000.", "closed", 29000),
    # Not part of the price, and for sale: one at a price of its own, not one the sale leaves out.
    ("De box maakt geen deel uit van de aankoopprijs, de garagebox is dus optioneel te koop.", "closed", None),
    # Nobody says whether it is inside.
    ("Een staanplaats is optioneel te koop voor 24.000 euro", "unsaid", 24000),
    ("Possibilité d’acheter un emplacement de parking dehors, en supplément : 14 000 €.", "unsaid", 14000),
    ("Parking space available for €38,000.", "unsaid", 38000),
    ("Een of meer autostaanplaatsen kunnen afzonderlijk worden aangekocht.", "unsaid", None),
    ("Outdoor parking space available behind the house, for an additional fee", "open", None),
]

NONE_OF_IT = [
    "Aucun emplacement de parking", "The flat does not include private parking, but there is a large public parking garage near by", "No private parking.",
    "Er wordt bij deze flat geen vaste parkeerplaats of garagebox verkocht",
    "Cellar No. 9 in the basement. No garage. Open bicycle rack.",
    "Il n'y a pas de garage mais on se gare sans peine.",
    "Dit huis heeft geen eigen garage.",
    "Garage: neen",
    "Sans garage.",
    # A garage the sale leaves out is none of the home's.
    "De garage achteraan maakt geen deel uit van de verkoop. Kom gerust eens kijken.",
    # The denial comes after the thing.
    "Een garage is er niet.", "Een eigen plaats voor de wagen is er niet.", "Een staanplaats is er jammer genoeg niet.", "Een garage ontbreekt.", "Garage: niet aanwezig.", "Een parkeerplaats hoort er niet bij.",
    "Un garage, il n'y en a pas.", "Le garage n'existe pas.", "Garage: there isn't one.", "A garage is not available.",
    # Places that are nobody's to buy.
    "De staanplaatsen op de binnenplaats zijn aparte loten en geen daarvan wordt verkocht.", "Les garages dans la cour sont des lots séparés, aucun n'est à vendre.",
    "The garages behind the building are separate lots, and none of them is for sale.", "De garages zijn van andere eigenaars en worden niet verkocht.", "Alle staanplaatsen in de kelder zijn al verkocht.",
    # None, and one parks in the street: that is none of its own.
    "Er is geen garage, maar in de straat vindt u steeds een vrije parkeerplaats.", "No garage, but in the street you always find a parking space.", "Pas de garage, mais dans la rue on trouve toujours une place de parking.",
    "Een garage is er niet, maar in de buurt zijn er veel parkeerplaatsen.",
    "De studio beschikt niet over een zolder of parkeerplaats.", "The studio has no attic or parking.", "No attic or private parking.",
]

SAYS_NOTHING = [
    "Bathroom with a shower stall.",
    None, "", "Een droge kelder en een berging.",
    "Parkeren kan vlot in de straat; geen parkeerproblemen.",
    "Makkelijk parkeren in de straat voor de deur",
    "If you do drive, a large public car park is right across the road.",
    "The building also has a shared bicycle garage.",
    "There are covered cycle parking spaces at the back",
    "Het gebouw heeft overdekte fietsenstaanplaatsen",
    "Emplacement pour vélos à l'entrée",
    # A question, or an offer to find out.
    "Wilt u weten of er een plaats voor de wagen bij hoort? Bel ons.", "Vraag ons of er een garage te huur is in de buurt.", "Would you like to know whether a garage comes with it? Call us.",
    "Souhaitez-vous savoir si un garage est disponible ? Appelez-nous.", "Zoekt u ook een garage? Wij helpen u verder.", "Is er een garage bij? Vraag het ons.", "In de straat vindt u steeds een vrije parkeerplaats.",
    # A room for bicycles inside the building; one in a garage all share, whatever else is in it.
    "Overdekte fietsenstalling in de kelder.", "Er is een inpandige fietsenberging op het gelijkvloers.", "Een aandeel in de gemeenschappelijke garage die als fietsenstalling dient.",
    "Your bikes can be stored in the shared garage.", "In de gemeenschappelijke garage is er plaats voor fietsen en een aansluiting voor de wasmachine.", "Kleine staanplaats, ideaal voor een motor of fiets.",
    "Kelderberging in de garage van het gebouw.",
    # The slip road of a motorway.
    "Vlot bereikbaar, oprit E40 op 2 km.", "De oprit van de autosnelweg ligt vlakbij.", "Dicht bij de op- en afrit van de E314.", "Op 5 minuten van de oprit Voorbeeldstad.", "Nabij de E19 (oprit Voorbeeldstad-Noord).",
    "Close to the driveway of the E40 motorway.",
    # A public car park, one near by with or without a name, and one for visitors.
    "Openbare parking aan de overkant.", "Publieke parking in de buurt.", "Parking Voorbeeldplein op wandelafstand.", "Ondergrondse parking Voorbeeldplein op 200 m.", "Parking public à deux pas.", "Parkeergarage Centrum op 300 meter.",
    "Op 50 m zijn parkeerplaatsen te huur.", "Tal van parkeermogelijkheden vlak aan de woning.", "Een domein met tennis en parkings visiteurs.", "Vrij toegankelijke parkeerplaats voor gasten.", "Guest parking space in front.",
]


@pytest.mark.parametrize("text", INSIDE)
def test_a_place_inside_that_comes_with_the_home(text):
    assert said(text) == {"kind": "closed", "how": "included", "price": None}


@pytest.mark.parametrize("text, kind, price", ON_TOP)
def test_a_place_at_a_price_of_its_own_is_one_and_says_its_price(text, kind, price):
    assert said(text) == {"kind": kind, "how": "extra", "price": price}


@pytest.mark.parametrize("text", NONE_OF_IT)
def test_no_garage(text):
    assert said(text) == {"kind": None, "how": "none", "price": None}


@pytest.mark.parametrize("text", SAYS_NOTHING)
def test_words_that_name_no_place_for_a_car(text):
    assert said(text) is None


def test_none_and_another_place_after_all():
    assert said("No garage, but the flat comes with underground parking.") == {"kind": "closed", "how": "included", "price": None}
    assert said("Geen garage, wel een carport naast het huis.") == {"kind": "open", "how": "included", "price": None}


def test_nobody_can_make_the_reader_crawl_or_stop():
    began = time.process_time()          # its own work, whatever else the computer does
    for bit in ("parkeer", "Garage € " + "123 " * 1_500, "garage parking ", "emplacement de ", "box ", "1.234.567 € "):
        said((bit * (100_000 // len(bit) + 1))[:100_000])
    assert time.process_time() - began < 6


def test_a_place_of_the_home_beside_words_that_name_none():
    """What the words for bicycles, slip roads and public car parks may not take along."""
    for text, kind in (("Zoekt u een flat met garage? Dan is dit iets voor u.", "closed"), ("Een garage is er niet, wel een overdekte staanplaats.", "closed"), ("Vraag ons naar de garagebox die te koop is voor € 24.000.", "closed"),
                       ("In de omgeving van het station, met eigen staanplaats.", "unsaid"), ("In de buurt van scholen, autostaanplaats inbegrepen.", "unsaid"), ("Er is een garage bij.", "closed"), ("De garage wordt niet apart verkocht.", "closed"),
                       ("Oprit met plaats voor 2 wagens, vlot bereikbaar via de E40.", "open"), ("Eigen oprit en tuin.", "open"), ("Gemeenschappelijke garage met een staanplaats voor uw wagen en ruimte voor fietsen.", "closed"),
                       ("Garage voor 1 wagen en fietsen.", "closed"), ("Private parking in the building, and a public car park nearby.", "closed"), ("Ondergrondse parking in het gebouw.", "closed"), ("Dubbele gesloten box.", "closed")):
        assert (said(text) or {}).get("kind") == kind, text
    assert said("A nearby parking space can be purchased for €24,000.") == {"kind": "unsaid", "how": "extra", "price": 24000}, "one near by that is sold with the home"
    assert said("Garagebox op 150 m te koop voor € 24.000.") == {"kind": "closed", "how": "extra", "price": 24000}


def test_a_place_outside():
    for text in ("Diepe tuin en oprit voor 2 wagens.", "Carport voor 2 wagens en een tuinhuis.", "Buitenparkeerplaats", "Cellar and outdoor parking space"):
        assert said(text) == {"kind": "open", "how": "included", "price": None}, text


def test_a_place_named_in_one_sentence_and_sold_in_another_is_one_place():
    assert said("Flat met garage bij het park. De garage is te koop voor € 33.000.") == {"kind": "closed", "how": "extra", "price": 33000}
    assert said("Garage inbegrepen in de prijs. Een tweede staanplaats is te koop voor € 18.000.") == {"kind": "closed", "how": "included", "price": None}


def test_the_best_of_several_places():
    p = lambda kind, how, price=None: {"kind": kind, "how": how, "price": price}
    assert best([]) is None
    assert best([p("open", "included"), p("closed", "extra", 33000), p("unsaid", "included")]) == p("closed", "extra", 33000)
    assert best([p("closed", "extra"), p("closed", "extra", 39000), p("closed", "extra", 33000)]) == p("closed", "extra", 33000)
    assert best([p("closed", "unsaid"), p("closed", "included")]) == p("closed", "included")


def test_the_listing_carries_what_its_words_say():
    a = Listing(source="site-a", source_id="1", url="https://x", detail="full", description="Optional garage (+ €19,000).")
    assert a.to_dict()["parking_said"] == {"kind": "closed", "how": "extra", "price": 19000}
    assert a.to_dict()["garage_said"] == "extra", "for the site before, while it can be put back"
    assert Listing(source="site-a", source_id="2", url="https://x", detail="search").to_dict()["parking_said"] is None
    assert Listing.from_dict(a.to_dict()) == a
