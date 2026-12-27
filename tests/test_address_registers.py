"""The official address registers (house/registers.py): Flanders' and Brussels'. Every street, number and id is made up, and the answers are written
here in the shape in which the two send them. What is the address that was asked for and what is only close; where it stands; and which building it is in."""

import httpx
import pytest

from house import run
from house.fetch import USER_AGENT
from house.identity import metres
from house.registers import BRUSSELS, FLANDERS, FOUND, NOT_FOUND, UNREACHABLE, _same_street, ask, building, lambert72, resolve
from house.sun.lambert import to_lambert

PIN = (51.0400, 4.4700)


def flemish(*addresses) -> dict:
    """Flanders' answer: (id, street, number, box, postcode, status, where), the best first. A street it has without the number comes as the street
    alone: no id, no status, no number and no point, and at times no postcode."""
    def street_alone(street, postcode) -> dict:
        return {"@type": "Adres", "straatnaam": {"straatnaam": {"geografischeNaam": {"spelling": street, "taal": "nl"}}}, "score": 62.6, **({"postinfo": {"objectId": postcode}} if postcode else {})}
    return {"adresMatches": [street_alone(street, postcode) if number is None else {
        "@type": "Adres", "identificator": {"objectId": str(key)}, "postinfo": {"objectId": postcode},
        "straatnaam": {"straatnaam": {"geografischeNaam": {"spelling": street, "taal": "nl"}}}, "huisnummer": number, **({"busnummer": box} if box else {}),
        "adresPositie": {"geometrie": {"gml": "<gml:Point><gml:pos>{:.2f} {:.2f}</gml:pos></gml:Point>".format(*to_lambert(*where))}, "positieSpecificatie": "gebouweenheid"},
        "adresStatus": status, "score": 97.0} for key, street, number, box, postcode, status, where in addresses]}


def urbis(*addresses) -> dict:
    """Brussels' answer: (building, street, number, postcode, where), the best first."""
    return {"result": [{"address": {"street": {"name": street, "postCode": postcode}, "number": number}, "adNc": f"{key}  {number}", "score": 78,
                        "point": {"x": lon, "y": lat}} for key, street, number, postcode, (lat, lon) in addresses], "error": False, "status": "success"}


def says(answer):
    """A register that answers with this, whatever it is asked. `asked` keeps what it was."""
    def get(url, params):
        get.asked.append((url, params))
        return answer
    get.asked = []
    return get


USED, OLD = "inGebruik", "gehistoreerd"
FLATS = flemish(("7000105", "Voorbeeldstraat", "12", "0405", "2800", USED, PIN), ("7000101", "Voorbeeldstraat", "12", "0105", "2800", USED, PIN),
                ("7000100", "Voorbeeldstraat", "12", None, "2800", USED, PIN))
OTHER_BOXES = flemish(*((f"70002{n}", "Burgemeester Karel Voorbeeldlaan", "56", f"0{n}", "2801", USED, PIN) for n in range(101, 111)))
ELSEWHERE = flemish(("7000300", "Adjudant Modelstraat", "49", None, "2801", USED, PIN))
SQUARE = (50.8950, 4.3500)
IN_DUTCH, IN_FRENCH = urbis(("90000001", "Modelstraat", "16", "1000", SQUARE)), urbis(("90000001", "Rue du Modèle", "16", "1000", SQUARE))
NOISY = urbis(("90000002", "Avenue du Modèle", "200", "1210", PIN), ("90000003", "Rue du Modèle", "200", "1080", PIN), ("90000008", "Avenue Exemples", "200", "1080", PIN),
              ("90000009", "Avenue Exemple", "200", "1020", PIN), ("90000004", "Avenue Exemple", "200", "1080", SQUARE), ("90000005", "Avenue Exemple", "202", "1080", PIN))


# ------------------------------------------------------------ Flanders: the address that was asked for, and no other

def test_a_flat_is_its_own_address():
    get = says(FLATS)
    got = resolve("2800", "Voorbeeldstraat", "12", "0405", get=get)
    assert (got.outcome, got.id, got.street, got.number, got.box) == (FOUND, "be-vl:7000105", "Voorbeeldstraat", "12", "0405")
    assert (got.postcode, got.detail) == ("2800", ""), "in the postcode asked it needs no pin, and nothing is said of the postcode"
    assert get.asked == [(FLANDERS, {"postcode": "2800", "straatnaam": "Voorbeeldstraat", "huisnummer": "12", "busnummer": "0405"})], "in parts, never as one line"


def test_a_house_is_found_and_its_retired_boxes_are_not_it():
    retired = flemish(("7000401", "Voorbeeldstraat", "42", "0101", "2800", OLD, PIN), ("7000402", "Voorbeeldstraat", "42", None, "2800", OLD, PIN),
                      ("7000403", "Voorbeeldstraat", "42", None, "2800", USED, PIN))
    got = resolve("2800", "Voorbeeldstraat", "42", None, get=says(retired))
    assert (got.outcome, got.id, got.box) == (FOUND, "be-vl:7000403", None)
    proposed = flemish(("7000404", "Voorbeeldstraat", "42", None, "2800", "voorgesteld", PIN))
    assert resolve("2800", "Voorbeeldstraat", "42", None, get=says(proposed)).id == "be-vl:7000404", "a new build"


def test_one_address_that_the_register_has_twice_is_no_answer():
    twice = flemish(("7000405", "Voorbeeldstraat", "42", None, "2800", USED, PIN), ("7000406", "Voorbeeldstraat", "42", None, "2800", USED, PIN))
    assert resolve("2800", "Voorbeeldstraat", "42", None, near=PIN, get=says(twice)).outcome == NOT_FOUND, "two ids, and nothing says which"


def test_the_register_writes_the_box_its_own_way_and_it_is_still_that_box():
    dotted = flemish(("7000500", "Voorbeeldstraat", "33", "0302", "2800", USED, PIN))
    got = resolve("2800", "Voorbeeldstraat", "33", "03.02", get=says(dotted))
    assert (got.outcome, got.id, got.box) == (FOUND, "be-vl:7000500", "0302")


def test_an_answer_that_is_only_close_is_not_an_answer():
    asked = ("2801", "Burgem. Karel Voorbeeldlaan", "56")
    assert resolve(*asked, "201", get=says(OTHER_BOXES)).outcome == NOT_FOUND, "ten other boxes, each with a score of 97"
    assert resolve(*asked, "0105", get=says(OTHER_BOXES)).id == "be-vl:70002105", "and one of the ten is found by the street cut short"
    assert resolve("2800", "Voorbeeldstraat 12", "0405", None, get=says(FLATS)).outcome == NOT_FOUND, "an address split the wrong way"
    only_streets = flemish(*((None, street, None, None, code, None, None) for street, code in (("Modelstraat", None), ("Lotusstraat", "2800"), ("Geenstraat", None))))
    for nothing in ({"adresMatches": []}, only_streets):
        assert resolve("2800", "Geenstraat", "999", None, get=says(nothing)).outcome == NOT_FOUND
        assert building("2800", "Geenstraat", "999", None, PIN, says(nothing)).outcome == NOT_FOUND
    near = flemish(("7000601", "Voorbeeldstraatje", "12", None, "2800", USED, PIN), ("7000602", "Voorbeeldenstraat", "12", None, "2800", USED, PIN),
                   ("7000603", "Voorbeeldstraat", "12A", None, "2800", USED, PIN))
    assert resolve("2800", "Voorbeeldstraat", "12", None, near=PIN, get=says(near)).outcome == NOT_FOUND, "near spellings at the very pin"
    assert resolve("2800", "Voorbeeldstraat", "12", None, near=PIN, get=says({"adresMatches": near["adresMatches"] + FLATS["adresMatches"]})).id == "be-vl:7000100"


def test_a_street_is_the_same_street_only_word_for_word_or_cut_short_with_a_dot():
    assert _same_street("Burgem. Karel Voorbeeldlaan", "Burgemeester Karel Voorbeeldlaan")
    assert _same_street("J.P. Voorbeeldstraat", "Jean-Pierre Voorbeeldstraat")
    assert _same_street("CHAUSSEE D EXEMPLE", "Chaussée d'Exemple")
    assert not _same_street("Rue de la Loi", "Rue de la Loire")
    assert not _same_street("Model", "Modelstraat") and not _same_street("Rue de la", "Rue de la Loi")


def test_a_register_s_point_is_turned_into_degrees():
    # PROJ 9, EPSG:31370 to EPSG:4326, for four points of the map's grid; the register's own formulas are within a few metres.
    for xy, there in (((104704, 193792), (51.05251591, 3.72274558)), ((149248, 170240), (50.84256835, 4.35807521)),
                      ((152000, 212000), (51.21794543, 4.39738248)), ((240000, 200000), (51.10307807, 5.65376857))):
        assert metres(lambert72(*xy), there) < 5
    got = resolve("2800", "Voorbeeldstraat", "12", "0405", get=says(FLATS))
    assert metres((got.lat, got.lon), PIN) < 5


# ------------------------------------------------------------ the same street under another postcode

def test_a_listing_with_the_town_s_main_postcode_gets_the_address_when_its_pin_is_there():
    # Asked with a postcode that has no such street, the register looks through the whole municipality.
    got = resolve("2800", "Adjudant Modelstraat", "49", None, near=PIN, get=says(ELSEWHERE))
    assert (got.outcome, got.id, got.postcode) == (FOUND, "be-vl:7000300", "2801") and "2801" in got.detail and "2800" in got.detail


@pytest.mark.parametrize("north, taken", [(240, True), (260, False)])
def test_that_address_is_this_home_only_within_250_m_of_its_pin(north, taken):
    got = resolve("2800", "Adjudant Modelstraat", "49", None, near=(PIN[0] + north / 111_195, PIN[1]), get=says(ELSEWHERE))
    assert (got.outcome == FOUND) is taken and "2801" in got.detail
    assert taken or "0.3 km from the listing's pin" in got.detail


def test_without_a_pin_or_with_two_of_them_it_is_not_taken():
    got = resolve("2800", "Adjudant Modelstraat", "49", None, get=says(ELSEWHERE))
    assert (got.outcome, got.id) == (NOT_FOUND, None) and "no pin" in got.detail
    two = flemish(("7000300", "Adjudant Modelstraat", "49", None, "2801", USED, PIN), ("7000301", "Adjudant Modelstraat", "49", None, "2812", USED, PIN))
    got = resolve("2800", "Adjudant Modelstraat", "49", None, near=PIN, get=says(two))
    assert (got.outcome, got.id) == (NOT_FOUND, None), "one street and number in two postcodes is no answer"


# ------------------------------------------------------------ Brussels: two languages, one id

def test_brussels_gives_one_id_for_the_dutch_and_the_french_name():
    nl, fr = resolve("1000", "Modelstraat", "16", None, get=says(IN_DUTCH)), resolve("1000", "Rue du Modèle", "16", None, get=says(IN_FRENCH))
    assert nl.outcome == fr.outcome == FOUND and nl.id == fr.id == "be-bru:90000001-16"
    assert (nl.lat, nl.lon) == (fr.lat, fr.lon) == SQUARE


def test_brussels_is_asked_without_the_box_and_the_box_is_kept_in_the_id():
    get = says(IN_FRENCH)
    assert resolve("1000", "Rue du Modèle", "16", "bte 5", get=get).id == "be-bru:90000001-16/5"
    assert get.asked[0] == (BRUSSELS, {"spatialReference": "4326", "language": "nl", "address": "Rue du Modèle 16, 1000"})


def test_the_right_address_is_picked_out_of_a_noisy_answer_by_its_parts():
    got = resolve("1080", "Avenue Exemple", "200", None, get=says(NOISY))        # the fifth of six: a near spelling and the same street in another municipality come before it
    assert (got.outcome, got.id, got.street) == (FOUND, "be-bru:90000004-200", "Avenue Exemple")
    assert resolve("1080", "Avenue du Modèle", "200", None, get=says(NOISY)).outcome == NOT_FOUND, "that street is offered in another postcode"


def test_brussels_lacks_an_address_only_when_both_languages_answered():
    # A street is found under its own language's name, and the other language answers with other streets.
    def by(**answers):
        return lambda url, params: answers.get(params["language"])
    asked = ("1080", "Avenue du Modèle", "200", None)
    assert resolve(*asked, get=by(nl=NOISY)).outcome == resolve(*asked, get=by(fr=NOISY)).outcome == UNREACHABLE
    assert resolve(*asked, get=by(nl=NOISY, fr=NOISY)).outcome == NOT_FOUND
    got = resolve("1000", "Rue du Modèle", "16", None, get=by(fr=IN_FRENCH))
    assert (got.outcome, got.id) == (FOUND, "be-bru:90000001-16"), "one that does not answer does not keep the other from finding it"


def test_a_building_with_several_numbers_is_found_by_the_one_the_register_holds():
    # Brussels holds 142 and 144 of a street, and no 142-144.
    asked = []

    def register(url, params):
        asked.append(params["address"].split(",")[0])
        number = asked[-1].split()[-1]
        return urbis(("90000006", "Rue Exemple", number, "1000", SQUARE)) if number in ("142", "144", "5") else urbis()
    whole = resolve("1000", "Rue Exemple", "142-144", None, get=register)
    assert (whole.outcome, whole.id, whole.detail) == (FOUND, "be-bru:90000006-142", "the register has it as number 142")
    assert asked == ["Rue Exemple 142-144", "Rue Exemple 142-144", "Rue Exemple 142"], "as it is written first, in both languages"
    assert resolve("1000", "Rue Exemple", "3-4-5", None, get=register).id == "be-bru:90000006-5"
    asked.clear()
    assert resolve("1000", "Rue Exemple", "7", None, get=register).outcome == NOT_FOUND and len(asked) == 2, "a single number is asked once in each"
    assert resolve("1000", "Rue Exemple", "142-144", None, get=says(None)).outcome == UNREACHABLE


# ------------------------------------------------------------ no register, and one that does not answer

def test_wallonia_has_no_register_here_and_says_so():
    got = resolve("4000", "Rue Exemple", "1", None, get=lambda url, params: 1 / 0)
    assert (got.outcome, got.detail) == (NOT_FOUND, "no register for postcode 4000")


def test_a_register_that_does_not_answer_is_unreachable_not_absent():
    assert resolve("2800", "Voorbeeldstraat", "12", "0405", get=says(None)).outcome == UNREACHABLE


def test_the_register_is_asked_on_the_client_given_and_once_more_when_the_line_was_cut():
    tries = []

    def cut(times):
        def handler(request):
            tries.append(request)
            if len(tries) <= times:
                raise httpx.ConnectError("connection reset", request=request)
            return httpx.Response(200, json={"result": []})
        return httpx.MockTransport(handler)
    with httpx.Client(transport=cut(1)) as client:
        assert ask(BRUSSELS, {"language": "nl"}, 10, client=client) == {"result": []}
    assert len(tries) == 2 and tries[1].headers["user-agent"] == USER_AGENT and tries[1].extensions["timeout"]["read"] == 10
    tries.clear()
    with httpx.Client(transport=cut(9)) as client:
        assert ask(BRUSSELS, {"language": "nl"}, 10, client=client) is None
    assert len(tries) == 2


# ------------------------------------------------------------ which building it is, for the sun

def offers(*rows, status=USED):
    """A register that answers with these, whatever it is asked: street, number, postcode, metres north of PIN; `None` for the metres where
    it has no such number and says a place between two. `status`: what Flanders says of each."""
    def get(url, params):
        at = [(s, n, c, (PIN[0] + (m or 0) / 111_195, PIN[1]), m is not None) for s, n, c, m in rows]
        if url == FLANDERS:
            return flemish(*((k, s, n if has else None, None, c, status, where) for k, (s, n, c, where, has) in enumerate(at)))
        answer = urbis(*(("90000007", s, n, c, where) for s, n, c, where, _ in at))
        return {"result": [r if has else {**r, "adNc": ""} for r, (*_, has) in zip(answer["result"], at)]}
    return get


def test_a_box_written_another_way_leaves_the_building_known():
    asked = ("2801", "Burgem. Karel Voorbeeldlaan", "56", "201")
    assert resolve(*asked, get=says(OTHER_BOXES)).outcome == NOT_FOUND
    got = building(*asked, get=says(OTHER_BOXES))
    assert (got.outcome, got.id, got.number, got.ask_pin) == (FOUND, None, "56", False) and metres((got.lat, got.lon), PIN) < 5


@pytest.mark.parametrize("asked, offered, near, far", [
    (("1000", "Rue du Modèle", "4"), ("Rue du Modèle", "4", "1210"), 240, 260),                                 # the city's main postcode
    (("1080", "Rue du Modèle", "70"), ("Rue de Modèle", "70", "1080"), 240, 260),                               # a letter off
    (("2800", "Jean-Baptist Voorbeeldstraat", "125"), ("Jean-Baptiste Voorbeeldstraat", "125", "2800"), 240, 260),
    (("1080", "Voorbeeld", "23"), ("Eugène Voorbeeldplein", "23", "1080"), 55, 65),                             # a name of its own
    (("1970", "Champ des Exemples", "22"), ("Voorbeeldenveld", "22", "1970"), 55, 65),                          # the other language's
])
def test_a_street_written_another_way_is_the_building_s_where_the_ad_s_pin_is(asked, offered, near, far):
    assert building(*asked, None, PIN, offers((*offered, near))).street == offered[0]
    assert building(*asked, None, PIN, offers((*offered, far))).outcome == NOT_FOUND
    assert building(*asked, None, None, offers((*offered, 0))).outcome == NOT_FOUND, "without a pin one witness is left"
    assert resolve(*asked, None, PIN if near < 100 else None, offers((*offered, 0))).outcome == NOT_FOUND, "which home it is stays as strict"


@pytest.mark.parametrize("street, number", [("voorbeeldstraat lot", "1"), ("voorbeeldstraat", "LOT 1"), ("Voorbeeldstraat kavel", "1"), ("Voorbeeldstraat", "kavel 1")])
def test_a_lot_of_a_new_development_is_no_house_number(street, number):
    one = lambda name, n, metres_off: offers((name, n, "2800", metres_off))
    assert building("2800", street, number, None, PIN, one("Voorbeeldstraat", "1", 1)).outcome == NOT_FOUND
    assert building("2800", "Lotusstraat", "1", None, PIN, one("Lotusstraat", "1", 1)).outcome == FOUND
    assert building("2800", "Voorbeeldstraat", "3", "lot 3", PIN, one("Voorbeeldstraat", "3", 800)).outcome == NOT_FOUND, "one number, said twice"
    assert building("2800", "Voorbeeldstraat", "14", "lot 3", PIN, one("Voorbeeldstraat", "14", 1)).outcome == FOUND


def test_another_number_and_a_number_the_register_does_not_have_are_no_building():
    assert building("1000", "Rue du Modèle", "2", None, PIN, offers(("Rue du Modèle", "4", "1000", 1), ("Rue du Modèle", "12", "1000", 1))).outcome == NOT_FOUND
    assert building("1000", "Rue du Modèle", "21", None, PIN, offers(("Rue du Modèle", "21", "1080", None))).outcome == NOT_FOUND
    assert building("1000", "Rue du Modèle", "1", None, PIN, says(None)).outcome == UNREACHABLE


def test_an_address_out_of_use_is_no_building_and_half_an_answer_is_none():
    asked, there = ("2800", "Voorbeeldstraat", "2", None, PIN), ("Voorbeeldstraat", "2", "2801", 5)
    assert building(*asked, offers(there)).outcome == FOUND
    assert building(*asked, offers(there, status=OLD)).outcome == NOT_FOUND
    nowhere = {"adresMatches": [{**m, "adresPositie": None} for m in offers(there)(FLANDERS, {})["adresMatches"]]}
    assert building("2801", "Voorbeeldstraat", "2", "0101", PIN, offers(there)).outcome == FOUND
    assert building("2801", "Voorbeeldstraat", "2", "0101", PIN, says(nowhere)).outcome == NOT_FOUND, "in use, and without a point"
    # Brussels is asked in two languages: what one of them offers under another postcode says nothing while the other is silent.
    asked, both = ("1000", "Rue du Modèle", "4", None, PIN), offers(("Rue du Modèle", "4", "1210", 5))
    assert building(*asked, both).outcome == FOUND
    assert building(*asked, lambda url, params: both(url, params) if params["language"] == "fr" else None).outcome == UNREACHABLE


def test_another_street_is_not_it_where_the_register_has_the_street_as_written():
    square = ("Place Exemple", "9", "1080", 45)
    assert building("1080", "Rue Exemple", "9", None, PIN, offers(square)).street == "Place Exemple"
    assert building("1080", "Rue Exemple", "9", None, PIN, offers(square, ("Rue Exemple", "11", "1080", 50))).outcome == NOT_FOUND
    # Brussels says a street it has without the number by a place between two, and Flanders by the street alone, at times without its postcode.
    assert building("1080", "Rue Exemple", "9", None, PIN, offers(square, ("Rue Exemple", "9", "1080", None))).outcome == NOT_FOUND
    plein = ("Voorbeeldplein", "9", "2801", 45)
    assert building("2801", "Voorbeeldstraat", "9", None, PIN, offers(plein, ("Voorbeeldstraat", "9", None, None))).outcome == NOT_FOUND
    assert building("2801", "Voorbeeldstraat", "9", None, PIN, offers(plein, ("Voorbeeldstraat", "9", "2812", None))).street == "Voorbeeldplein", "in another village"


def test_the_run_asks_with_the_ad_s_pin(monkeypatch):
    asked = []
    monkeypatch.setattr(run.registers, "building", lambda *a, get: asked.append((*a, get)))
    run._building("1080", "Rue Exemple", "9", None, PIN)
    assert asked == [("1080", "Rue Exemple", "9", None, PIN, run._ask_register)]


def test_the_nearest_of_those_that_fit_is_it_and_a_letter_in_the_box_s_field_is_the_number_s():
    both = offers(("Rue Exemple", "221", "1080", 200), ("Rue Exemple", "221", "1210", 9))
    assert building("1000", "Rue Exemple", "221", None, PIN, both).postcode == "1210"
    lettered = offers(("Modelstraat", "220", "2800", 1), ("Modelstraat", "220B", "2800", 4))
    assert building("2800", "Modelstraat", "220", "B", PIN, lettered).number == "220B"
    assert building("2800", "Modelstraat", "220", "0301", PIN, lettered).number == "220"
    got = building("1000", "Avenue Exemple", "11", "1A", PIN, offers(("Avenue Exemple", "11", "1020", 9)))
    assert (got.outcome, got.number, got.ask_pin) == (FOUND, "11", False), "box 1A is no letter, and no part of the number"
    several = offers(("Rue du Modèle Exemple", "112", "1000", 2))
    assert building("1000", "Modèle Exemple", "110-112", None, PIN, several).number == "112"


def test_a_number_without_its_letter_is_offered_for_the_pin_to_say():
    """The register has 165 alone: 165B may be in its building, and 165G in another, far down the street."""
    asked, bare = ("1210", "Avenue Exemple", "165B", None), ("Avenue Exemple", "165", "1210", 9)
    got = building(*asked, PIN, offers(bare))
    assert (got.outcome, got.number, got.ask_pin) == (FOUND, "165", True)
    assert building(*asked, PIN, offers((*bare[:3], 1))).outcome == NOT_FOUND, "the pin was looked up without the letter too"
    assert building(*asked, None, offers(bare)).outcome == NOT_FOUND
    assert building(*asked, PIN, offers(bare, ("Avenue Exemple", "165B", "1210", 40))).ask_pin is False
    for letter in ("B", "bis"):          # written in the box's field it says as little
        assert building("2800", "Modelstraat", "220", letter, PIN, offers(("Modelstraat", "220", "2800", 40))).ask_pin is True, letter
        assert building("2800", "Modelstraat", "220", letter, None, offers(("Modelstraat", "220", "2800", 40))).outcome == NOT_FOUND, letter
