"""What an ad's words say of its rooms and floor (house/sun/said.py). The sentences are made up."""

import pytest

from house.sun import said


def test_words_lose_their_markup_and_keep_their_lines():
    assert said.words("<p>Terras &amp; tuin</p><ul><li>Lift&nbsp;&#39;t is</li></ul>") == "Terras & tuin\nLift 't is"
    assert said.words(None) == "" and len(said.words("a " * 9000)) <= said.TEXT


# ---------------------------------------------------------------- the direction an ad states

@pytest.mark.parametrize("text, want", [
    ("Zuidgericht terras met zitbank op maat", {"terrace": {180}}),
    ("Terras op het zuidwesten", {"terrace": {225}}),
    ("South-west facing terrace and garden", {"terrace": {225}}),
    ("séjour de 40 m², orienté plein sud", {"living": {180}}),
    ("The living room faces the street", {}),
    ("Dicht bij Brussel-Zuid", {}),
    ("Le terrasse est grande", {}),                          # "est" is French for "is"
    ("gelegen in het westen van Mechelen", {}),
    ("Leefruimte. Zuidgerichte tuin", {"garden": {180}}),
    ("schuifraam naar een zuidterras met kruidenbakken", {"terrace": {180}}),
    ("Zuidwesttuin met terras", {"garden": {225}}),
    ("een zuiders terras in de Westtuinstraat", {}),
])
def test_an_ad_states_a_direction_only_when_a_room_is_said_to_face_it(text, want):
    assert said.stated(text) == want


@pytest.mark.parametrize("text", [
    "Zuidgericht terras", "terras op het zuidwesten", "South-West facing terrace", "séjour orienté plein sud", "exposition Nord-Est", "a west-facing garden",
    "Onesouth-facing balcony of 5 m²", "terras (ZW)", "terrasse exposée plein midi", "terras aan de zonnekant", "De ochtendzon valt binnen in de keuken.",
    "Enjoy the evening sun on the balcony.", "Terrasse avec soleil du matin.", "Zuidterras vernieuwd in 2025", "a bench to sit on at the end of the day",
    "un balcon pour les fins de journée dorées", "de erker vangt het laatste avondlicht", "Light fills the nook from breakfast to dusk",
])
def test_no_direction_is_left_in_what_the_reader_gets(text):
    left = said.mask(text)
    assert said.stated(left) == {} and "[…]" in left
    for word in ("zuid", "west", "sud", "nord", "south", "zw", "midi", "zonnekant", "ochtend", "evening", "matin", "end of the day", "avond", "journée", "breakfast"):
        assert word not in left.lower(), left


def test_the_rest_of_the_words_stays():
    assert said.mask("Leefruimte van 30 m² aan de straatzijde. Terras op het zuiden, achteraan.") == "Leefruimte van 30 m² aan de straatzijde. Terras op het […], achteraan."
    assert said.mask("The living room opens onto a terrace, ideal for the evening sun, at the rear.") == "The living room opens onto a terrace, […], at the rear."
    assert said.mask("Open keuken met ontbijttoog") == "Open keuken met ontbijttoog"


# ---------------------------------------------------------------- the floor

@pytest.mark.parametrize("text, want", [
    ("gelegen op de tweede verdieping van een hoekpand", 2),
    ("op de 7de verdieping", 7),
    ("situé au 11ᵉ étage d'un immeuble de 12 étages", 11),
    ("this first-floor apartment", 1),
    ("on the 2nd and 3rd floors", 2),                         # a duplex: its lowest
    ("Duplex op 7de/8ste verdieping", 7),
    ("Loft: vierde en hoogste verdieping", 4),
    ("Atelierflat: derde en tevens de bovenste verdieping", 3),
    ("Bel appartement, étage 4", 4),
    ("Gelijkvloers appartement met tuin", 0),
    ("situé au rez-de-chaussée", 0),
    ("Een winkel op het gelijkvloers. Het appartement ligt op de 3e verdieping.", 3),
    ("Lockable cellar at ground floor level", None),
    ("Ground-floor studio with a cellar under it", 0),
    ("un immeuble de 5 étages", None),
    ("gebouw van 4 verdiepingen", None),
    ("3 slaapkamers plus 2 badkamers", None),
    ("on the top floor of a corner house", 6),              # the building's highest
    ("prachtig penthouse", 6),
])
def test_the_floor_is_the_home_s_own(text, want):
    assert said.floor_said(text, 6) == want


def test_a_top_floor_says_nothing_where_the_building_s_height_is_not_known():
    assert said.floor_said("on the top floor") is None
