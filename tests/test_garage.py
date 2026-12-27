"""What an ad's own words say of a garage (house/garage.py). The sentences are made up; each has the turn
that makes such a sentence hard to read, in the language in which ads have it."""
import pytest

from house.garage import said
from house.listing import Listing

YES = [
    "Met een eigen garage is deze gezinswoning helemaal af.",
    "Landhuis met binnenbad, wijnkelder en garage voor 5 wagens.",
    "What adds to its charm is a private garage next to a dry cellar.",
    "Zie zelf welke mogelijkheden deze flat met garagebox u biedt?",
    "Nieuwe voordeur - garage met automatische poort - houten vloeren.",
    "A calm 3-bedroom flat with a garage, set back from the road.",
    "Neat 2-bedroom duplex with garage and basement near Mechelen",
    "Onder het gebouw hoort er ook een ondergrondse, brede garagebox bij.",
    "De garagebox en een aparte fietskelder zijn bij deze flat inbegrepen in het bedrag.",
    "Inbegrepen bij de flat: een ondergrondse autostaanplaats en een kelder op slot.",
    "Handig is de inbegrepen ondergrondse autostaanplaats naast de lift.",
    "U koopt de flat met een ondergrondse staanplaats, dus geen parking meer zoeken.",
    "Onder de flat ligt een ondergrondse garagebox. De autostaanplaats vooraan kan aangekocht worden.",
    # One the buyer must take, at a price of its own, comes with the home all the same.
    "Zolder. Wasplaats. Garagebox verplicht bij te kopen aan €22.500.",
    "Un garage, puis un emplacement de parking intérieurs, supplément obligatoire de +41.500€.",
    "The garage space downstairs must be purchased too, for €27,500.",
    "Garagebox (n4) verplicht (+ 22.500 €). Verwarming op gas.",
    "The flat comes with a wide garage at street level, which must be purchased along with it for €22,500.",
    "De ondergrondse parkeerplaats moet verplicht mee aangekocht worden, aan €27.500.",
    "Bedrag: €348.000 (flat en zolder) + €27.500 (verplicht garage).",
    "Garage below the flat to be purchased mandatorily, its additional price being €22,500.",
    # A selling point, a status and the home's own price are no option on a garage.
    "An additional plus: a private garage beside a dry cellar.",
    "Sous-option Evere - rijhuis met 4 slaapkamers, garage en koer.",
    "Gerenoveerd rijhuis met garage te koop aan € 312.000.",
    "Dit appartement met 2 slaapkamers en garage kijkt uit op het water, vlak bij Mechelen.",
    # A garage's number is no "no".
    "Garage No. 6 behind the building, with a lock, free at the deed.",
    "Storage room (No. 52) and garage (No. 18), both included with the flat.",
    "Onder het gebouw hebt u een garagebox en een aparte bergkamer met extra opslagmogelijkheden voor fietsen.",
]

EXTRA = [
    "Hoekflat op de derde. Optioneel kan ook de garagebox worden aangekocht, aan € 32.500. Bel ons?",
    "Gesloten garage optioneel: met mogelijkheid om die garage aan te kopen aan € 27.500.",
    "Mogelijkheid tot aankoop van de garage achteraan: €27.500. EPC: C.",
    "Possibilité d'acquérir le garage du fond en supplément ( 27.500 €).",
    "Possibilité d’acheter le garage voisin en supplément. Locataire en place.",
    "Optioneel (+37.500 €): garage nr 9 met de mogelijkheid om een laadpaal te zetten.",
    "There is an optional garage with a door across the yard.",
    "Grenier de +/- 12 m² - garage de +/- 19 m² en option.",
    "Attic included. Optional garage (+ €17,500).",
    "Garage en sous-sol, en option pour 22.500€. Plans sur demande.",
    "The garage next door is an optional purchase for €22,500.",
    "Ondergrondse staanplaats aan 22.500 eur - niet inbegrepen in dat bedrag.",
    "The garage below the flat can be bought for 22.500 € extra.",
    "Brede garagebox afzonderlijk verkrijgbaar, inclusief oprit, voor € 37.500.",
    "L’appartement se vend avec un garage fermé, en supplément de 17.500 €.",
    "Ook nog: garagebox te krijgen met een meerprijs van €32.500, zolder, nieuw dak.",
    "Een eigen plaats in de ondergrondse garage (niet inbegrepen in het bedrag).",
    "The garage at the back comes for an additional fee of €27,500.",
    "Pour la voiture, possibilité d’acquérir aussi un emplacement de parking intérieur ( + 17.500€).",
    "Possibility garage 2 cars = 36.500€",
    "De aankoop van zo'n binnenstaanplaats is eveneens mogelijk, vraag ernaar.",
    "De garagebox links achteraan kan gekocht worden, voor 22.500€.",
    "2 slaapkamers • zolder + diepe garage ±22 m² (€27.500)",
    "De garage ernaast is apart aankoopbaar, handig voor een tweede wagen.",
    "Een garagebox met poort, aangeboden voor € 42.500, hoort bij het aanbod.",
    "Ook de garage op de hoek is te koop voor € 32.500.",
    "Bedrag: 352.000 € + gesloten garage/box voor 27.500 €",
    "Asking €276,000 + €27,500 for the garage (not compulsory).",
    "Garagebox vlakbij, met een meerprijs van 37.500 € (niet verplicht).",
    "Bedrag: 224.000 € voor de flat + 27.500 € extra voor een garagebox (de aankoop van die garage is niet verplicht).",
    "Un voisin propose de louer un garage à 120m.",
    "Parking spaces plus a garage, both at an additional cost of €32,500.",
    # A garage of its own, and a second one at a price: the second is what the words settle on.
    "Hoekflat met garagebox. Een tweede garagebox is er optioneel bij.",
    # Not part of the price, and for sale: a garage at a price of its own, not one the sale leaves out.
    "De achterste garage vormt geen deel van de verkoopprijs en is optioneel verkrijgbaar.",
]

NO = [
    "Separate meters. Cellar #12 downstairs. No garage. Bicycles in the hall.",
    "Geen garage, wel een carport naast het huis.",
    "Il n'y a pas de garage, on se gare dans la rue.",
    "Maison sans garage, avec une cour pavée.",
    "Het rijhuis heeft geen eigen garage.",
    "Garage: neen",
    # A garage the sale leaves out is none of the home's.
    "Vrij bij akte. De garage achteraan maakt geen deel uit van de verkoop. Plan uw bezoek?",
]

NONE = [
    None,
    "",
    "Grote moestuin en oprit voor 3 wagens.",
    "Carport voor 2 wagens naast een kippenhok.",
    "Parkeren doet u voor de deur; geen parkeerproblemen hier.",
    "Dus geen parking meer zoeken.",
    "Twee autostaanplaatsen buiten kunnen afzonderlijk worden aangekocht.",
    "Possibilité d’acquérir dehors un emplacement de parking, en supplément de 12 500 €.",
    "De autostaanplaats en de zolder zijn inbegrepen in het bedrag.",
]


@pytest.mark.parametrize("text", YES)
def test_a_garage_of_its_own(text):
    assert said(text) == "yes"


@pytest.mark.parametrize("text", EXTRA)
def test_a_garage_at_a_price_of_its_own_is_not_the_homes(text):
    assert said(text) == "extra"


@pytest.mark.parametrize("text", NO)
def test_no_garage(text):
    assert said(text) == "no"


@pytest.mark.parametrize("text", NONE)
def test_words_that_say_nothing_of_a_garage(text):
    assert said(text) is None


def test_the_listing_carries_what_its_words_say():
    a = Listing(source="site-a", source_id="1", url="https://x", detail="full", description="Optional garage (+ €17,500).")
    assert a.to_dict()["garage_said"] == "extra"
    assert Listing(source="site-a", source_id="2", url="https://x", detail="search").to_dict()["garage_said"] is None
    assert Listing.from_dict(a.to_dict()) == a
