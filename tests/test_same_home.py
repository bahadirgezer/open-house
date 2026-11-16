"""Which rows are one home: decided by rules on stored fields, and checked on a first load of 11
rows, made up, where 7 homes are stored up to three times."""

import json
from dataclasses import replace
from pathlib import Path

from house.identity import DIFFERENT, SAME, UNSURE, Home, compare, place, plan

LOAD = json.loads((Path(__file__).parent / "fixtures" / "identity" / "load.json").read_text(encoding="utf-8"))
ROWS = {r["id"]: r for r in LOAD["homes"]}
HOMES = [Home.of(r, certificates=r["epc_refs"]) for r in LOAD["homes"]]
CLICKS = {r["id"]: r["clicks"] for r in LOAD["homes"]}
SEEN = {r["id"]: r["first_seen"] for r in LOAD["homes"]}


def live(tail: str) -> Home:
    return next(h for h in HOMES if h.id.endswith(tail))


def flat(home_id="p_a", street="Modelstraat", number="26", box="0405", **over) -> Home:
    row = dict(id=home_id, postcode="2800", street=street, number=number, box=box, lat=51.02638, lon=4.46720,
               type="apartment", bedrooms=2, living_m2=84, price=490000)
    certificates = over.pop("certificates", ())
    row.update(over)
    return Home.of(row, certificates=certificates)


# ---------------------------------------------------------------- a first load, whole

def test_a_first_load_of_11_rows_is_7_homes():
    made = plan(HOMES, clicks=CLICKS, first_seen=SEEN)
    groups: dict[str, set[str]] = {}
    for m in made.merges:
        groups.setdefault(m.into, {m.into}).add(m.source)
    assert sorted(map(sorted, groups.values())) == sorted(map(sorted, LOAD["same"]))
    assert len(made.merges) == 4 and len(HOMES) - len(made.merges) == 7
    assert made.candidates == [], "nothing in the first load is a close call"


def test_the_home_he_answered_on_is_the_one_that_stays():
    made = plan(HOMES, clicks=CLICKS, first_seen=SEEN)
    into = {m.into for m in made.merges}
    assert live("b4").id in into and live("b2").id in into, "his 6 clicks and his 3 clicks stay where they are"
    assert all(CLICKS[m.source] == 0 for m in made.merges), "no home he answered on is merged away"


def test_every_merge_says_which_rule_made_it():
    made = plan(HOMES, clicks=CLICKS, first_seen=SEEN)
    assert {m.rule for m in made.merges} <= {"address", "certificate"}
    assert [m.rule for m in made.merges if ROWS[m.source]["epc_refs"]] == ["certificate"], "a flat whose ads name no box, by the certificate both give"


def test_the_flat_he_saw_twice_is_one_home_in_all_three_spellings():
    web, vlan, scoop = live("b3"), live("b4"), live("b5")
    assert web.key == vlan.key == scoop.key == "2800|voorbeeldlaan|62|405"
    assert compare(web, vlan) == (SAME, "address") and compare(vlan, scoop) == (SAME, "address")


def test_neighbours_alike_in_everything_but_the_address_stay_two_homes():
    a, b = live("b8"), live("b9")          # Voorbeeldstraat 25 box 0101 and 27 box 0102, a new build
    assert compare(a, b) == (DIFFERENT, "different address")
    # Without their addresses nothing here could tell them apart: 10 m apart, 2 bedrooms, 96 and
    # 94 m2, 398 and 392 thousand. Two flats that alike are a question for him, never a merge.
    assert compare(replace(a, key=None), replace(b, key=None)) == (UNSURE, "same place")
    as_houses = replace(a, key=None, type="house"), replace(b, key=None, type="house")
    assert compare(*as_houses) == (SAME, "place and facts"), "two houses that alike, that close, are one house"


# ---------------------------------------------------------------- the rules, one at a time

def test_two_flats_in_one_building_are_two_homes_however_alike():
    assert compare(flat(), flat("p_b", box="0305")) == (DIFFERENT, "different address")


def test_a_listing_without_its_box_and_the_same_facts_may_be_the_flat_next_door():
    # Flats in one building mirror each other. Facts that agree are not proof: it is a question.
    assert compare(flat(), flat("p_b", box=None)) == (UNSURE, "same building")


def test_two_flats_at_one_number_without_a_box_are_a_question_however_alike():
    # Identical units of a new build, both listed without their box: 85 and 87 m2, 300 and 310 thousand.
    a = flat(street="Modellaan", number="10", box=None, living_m2=85, price=300000)
    assert compare(a, replace(a, id="p_b", living_m2=87, price=310000)) == (UNSURE, "same address, no box")


def test_a_listing_without_its_box_and_other_facts_is_another_flat():
    assert compare(flat(), flat("p_b", box=None, living_m2=120, price=650000, bedrooms=3))[0] == DIFFERENT


def test_a_listing_without_its_box_and_facts_half_known_is_a_question():
    assert compare(flat(), flat("p_b", box=None, living_m2=None, bedrooms=None)) == (UNSURE, "same building")


def test_a_house_number_holds_one_house():
    a = flat(street="Kladstraat", number="42", box=None, type="house", living_m2=77, price=350000)
    assert compare(a, replace(a, id="p_b", price=345000)) == (SAME, "address")


def test_two_houses_of_one_project_at_one_number_are_two_homes_by_their_living_areas():
    a = flat(street="Nieuwbouwlaan", number="1", box=None, type="house", living_m2=120, price=400000)
    b = replace(a, id="p_b", living_m2=180, price=560000)
    assert compare(a, b) == (DIFFERENT, "living area apart")


def test_two_houses_at_one_number_priced_apart_are_a_question_not_a_merge():
    a = flat(street="Nieuwbouwlaan", number="1", box=None, type="house", living_m2=120, price=400000)
    assert compare(a, replace(a, id="p_b", price=560000)) == (UNSURE, "same address, different facts")


def test_the_same_certificate_is_the_same_home_when_no_address_says_otherwise():
    a = flat(certificates=["20240215-0003456789-RES-1"])
    b = flat("p_b", street=None, number=None, box=None, lat=None, lon=None, living_m2=None, certificates=["20240215 0003456789 res-1"])
    assert b.key is None
    assert compare(a, b) == (SAME, "certificate")


def test_the_same_certificate_at_two_addresses_is_a_question():
    a, b = flat(certificates=["20240215-0003456789-RES-1"]), flat("p_b", number="64", certificates=["20240215-0003456789-RES-1"])
    assert compare(a, b) == (UNSURE, "same certificate, different address")


def test_an_empty_certificate_number_matches_nothing():
    a = flat(street=None, number=None, box=None, certificates=["", None, " "])
    b = flat("p_b", street=None, number=None, box=None, lat=51.05, lon=4.57, certificates=[""])
    assert a.certificates == frozenset()
    assert compare(a, b)[0] == DIFFERENT


def test_without_an_address_two_houses_in_one_place_with_the_same_facts_are_one_house():
    a = flat(street=None, number=None, box=None, type="house")
    assert compare(a, replace(a, id="p_b", lat=a.lat + 0.0001)) == (SAME, "place and facts")     # 11 m north


def test_without_an_address_two_flats_in_one_place_with_the_same_facts_are_a_question():
    a = flat(street=None, number=None, box=None)
    assert compare(a, replace(a, id="p_b", lat=a.lat + 0.0001)) == (UNSURE, "same place")


def test_without_an_address_a_price_ten_percent_off_is_a_question():
    a = flat(street=None, number=None, box=None)
    assert compare(a, replace(a, id="p_b", price=540000)) == (UNSURE, "same place")


def test_without_an_address_fifty_metres_away_is_another_home():
    a = flat(street=None, number=None, box=None)
    assert compare(a, replace(a, id="p_b", lat=a.lat + 0.00045))[0] == DIFFERENT


def test_a_chain_that_would_join_two_addresses_is_held_for_a_person():
    a = flat("p_a", street="Voorbeeldsesteenweg", number="125", box=None, type="house")
    c = flat("p_c", street="Voorbeeldsesteenweg", number="127", box=None, type="house")
    between = flat("p_b", street=None, number=None, box=None, type="house")              # no address, like both
    assert compare(a, between)[0] == compare(between, c)[0] == SAME and compare(a, c)[0] == DIFFERENT
    made = plan([a, between, c], clicks={}, first_seen={})
    assert made.merges == []
    assert {(x.a, x.b) for x in made.candidates} == {("p_a", "p_b"), ("p_b", "p_c")}


def test_the_home_he_answered_on_stays_though_it_is_newer_and_sorts_last():
    old, his = flat("p_a"), flat("p_z")
    made = plan([old, his], clicks={"p_z": 2}, first_seen={"p_a": 1000, "p_z": 2000})
    assert [(m.source, m.into) for m in made.merges] == [("p_a", "p_z")]


def test_a_certificate_field_that_holds_no_number_matches_nothing():
    a = flat(street=None, number=None, box=None, certificates=["n/a", "-", "0", "geen"])
    assert a.certificates == frozenset()


def test_with_no_clicks_the_home_seen_first_stays():
    a, b = flat("p_new"), flat("p_old")
    made = plan([a, b], clicks={}, first_seen={"p_new": 2000, "p_old": 1000})
    assert [(m.source, m.into) for m in made.merges] == [("p_new", "p_old")]


# ---------------------------------------------------------------- a new listing

def test_a_new_listing_at_a_held_address_goes_to_that_home():
    got = place(flat("?", postcode="2800", street="Voorbeeldlaan 62", number="0405", box=None), HOMES)
    assert got.rule == "address" and got.home in {h.id for h in HOMES if h.key == "2800|voorbeeldlaan|62|405"}


def test_a_new_listing_nowhere_known_is_a_new_home():
    got = place(flat("?", street="Modellaan", number="1", box=None, lat=51.0290, lon=4.4790), HOMES)
    assert (got.home, got.slot, got.candidates) == (None, 0, [])


def test_another_house_at_a_held_number_is_a_new_home_in_the_next_slot_and_a_question():
    held = flat("p_a", street="Nieuwbouwlaan", number="1", box=None, type="house", living_m2=120, price=400000)
    got = place(replace(held, id="?", price=560000), [held])
    assert (got.home, got.slot) == (None, 1)
    assert [(c.a, c.reason) for c in got.candidates] == [("p_a", "same address, different facts")]


# ---------------------------------------------------------------- cases the rules once had wrong

def house(home_id, **over):
    return flat(home_id, street="Kladstraat", number="42", box=None, type="house", **over)


def test_a_row_in_the_middle_does_not_join_two_homes_the_rules_are_unsure_of():
    a, b, c = house("p_a", living_m2=50, price=180000), house("p_b", living_m2=None, price=None, bedrooms=None), house("p_c", living_m2=50, price=600000)
    assert compare(a, c) == (UNSURE, "same address, different facts")
    assert compare(a, b)[0] == compare(b, c)[0] == SAME
    made = plan([a, b, c], clicks={"p_a": 2, "p_c": 5}, first_seen={})
    assert made.merges == [], "A and C are not known to be one home: nothing in their group is merged"
    assert {(x.a, x.b) for x in made.candidates} == {("p_a", "p_b"), ("p_a", "p_c"), ("p_b", "p_c")}


def test_two_homes_he_answered_on_are_never_merged_by_a_rule():
    x, y = house("p_x"), house("p_y")
    made = plan([x, y], clicks={"p_x": 3, "p_y": 6}, first_seen={})
    assert made.merges == []
    assert [(c.a, c.b, c.reason) for c in made.candidates] == [("p_x", "p_y", "address, and you answered on both")]


def test_what_he_said_about_a_pair_stands_over_the_rules():
    x, y = house("p_x"), house("p_y")
    apart = plan([x, y], clicks={}, first_seen={}, decided={("p_x", "p_y"): "different"})
    assert (apart.merges, apart.candidates) == ([], []), "he said they differ: not merged, not asked again"
    joined = plan([x, y], clicks={"p_x": 3, "p_y": 6}, first_seen={}, decided={("p_y", "p_x"): "same"})
    assert [(m.source, m.into, m.rule) for m in joined.merges] == [("p_x", "p_y", "you said so")]
    far = flat("p_far", street="Kladstraat", number="1")
    assert plan([x, far], clicks={}, first_seen={}, decided={("p_far", "p_x"): "same"}).merges[0].rule == "you said so"


def test_a_question_about_a_row_that_is_merged_away_is_asked_about_the_home_it_became():
    a, b = house("p_a"), house("p_b")
    d = flat("p_d", street=None, number=None, box=None, type="house", living_m2=84, price=540000)   # no address, same place, 9 % dearer: unsure
    made = plan([a, b, d], clicks={}, first_seen={"p_a": 2, "p_b": 1})
    assert [(m.source, m.into) for m in made.merges] == [("p_a", "p_b")]
    assert [(x.a, x.b) for x in made.candidates] == [("p_b", "p_d")], "once, and under the id that stays"


def test_a_placeholder_is_not_a_certificate_and_joins_nothing():
    a = flat(street=None, number=None, box=None, type="house", certificates=["In aanvraag"])
    b = flat("p_b", street=None, number=None, box=None, lat=50.85, lon=4.27, certificates=["In aanvraag"])
    assert a.certificates == frozenset() and compare(a, b)[0] == DIFFERENT


def test_one_certificate_on_two_rows_whose_facts_say_two_homes_is_a_question():
    cert = ["20240215-0003456789-RES-1"]
    a = flat(street="Blok", number="1", box=None, certificates=cert)
    b = replace(a, id="p_b", living_m2=140, price=900000, bedrooms=4)
    assert compare(a, b) == (UNSURE, "same certificate, different facts")
    with_box = flat(street="Blok", number="1", box="1", bedrooms=1, living_m2=55, certificates=cert)
    assert compare(with_box, replace(b, bedrooms=3, living_m2=130)) == (UNSURE, "same certificate, different facts")


def test_one_certificate_on_two_rows_far_apart_is_a_question():
    cert = ["20240215-0003456789-RES-1"]
    a = flat(certificates=cert)
    b = flat("p_b", street=None, number=None, box=None, lat=50.81, lon=4.37, certificates=cert)     # some 25 km away
    assert compare(a, b) == (UNSURE, "same certificate, far apart")


def test_a_new_listing_at_an_address_two_stated_homes_share_is_a_question_not_a_pick():
    first = house("p_1", living_m2=120, price=400000)
    second = replace(house("p_2", living_m2=180, price=560000), slot=1)
    got = place(house("?", living_m2=None, price=None, bedrooms=None), [first, second])
    assert got.home is None and got.slot == 2
    assert {c.a for c in got.candidates} == {"p_1", "p_2"}


def test_a_question_that_becomes_one_he_already_answered_is_not_asked_again():
    a, b = house("p_a"), house("p_b")
    c = flat("p_c", street=None, number=None, box=None, type="house", price=540000)        # unsure against both, by the rules
    made = plan([a, b, c], clicks={}, first_seen={"p_a": 2, "p_b": 1}, decided={("p_b", "p_c"): "different"})
    assert [(m.source, m.into) for m in made.merges] == [("p_a", "p_b")]
    assert made.candidates == [], "the question about p_a and p_c is now about p_b and p_c, which he settled"


def test_one_certificate_and_no_address_on_one_side_is_still_a_question_when_the_facts_say_two():
    cert = ["20240215-0003456789-RES-1"]
    a = flat(certificates=cert)
    b = flat("p_b", street=None, number=None, box=None, living_m2=140, price=900000, certificates=cert)
    assert compare(a, b) == (UNSURE, "same certificate, different facts")


def test_two_houses_in_one_place_are_one_only_when_area_and_price_are_both_known():
    a = flat(street=None, number=None, box=None, type="house")
    assert compare(a, replace(a, id="p_b", living_m2=None)) == (UNSURE, "same place")
    assert compare(a, replace(a, id="p_b", price=None)) == (UNSURE, "same place")


def test_one_street_and_number_under_two_postcodes_of_one_place_is_a_question():
    # Portals write a town's first postcode for addresses the register has in its second.
    a = flat(street="Kapitein Voorbeeldstraat", number="48", box=None, type="house")
    b = flat("p_b", street="Kapitein Voorbeeldstraat", number="48", box=None, type="house", postcode="2801")
    assert a.key != b.key
    assert compare(a, b) == (UNSURE, "same street and number, another postcode")


def test_one_street_name_in_two_towns_is_two_addresses():
    a = flat(street="Kerkstraat", number="5", box=None, type="house", postcode="2801")
    b = flat("p_b", street="Kerkstraat", number="5", box=None, type="house", postcode="2812", lat=51.0587, lon=4.4790)   # 3.6 km north
    assert compare(a, b) == (DIFFERENT, "different address")
    assert compare(replace(a, lat=None), replace(b, lat=None)) == (DIFFERENT, "different address"), "nothing says they are near"


def test_a_flat_with_its_box_under_one_postcode_and_without_it_under_another_is_a_question():
    a = flat(street="Modelstraat", number="26", box="0405")
    b = flat("p_b", street="Modelstraat", number="26", box=None, postcode="2801")
    assert compare(a, b) == (UNSURE, "same street and number, another postcode")


def test_two_boxes_are_two_flats_under_two_postcodes_as_well():
    a = flat(street="Modelstraat", number="26", box="0405")
    b = flat("p_b", street="Modelstraat", number="26", box="0305", postcode="2801")
    assert compare(a, b) == (DIFFERENT, "different address")
    c = flat("p_c", street="Modelstraat", number="26", box=None, postcode="2801", living_m2=140, price=900000, bedrooms=4)
    assert compare(a, c)[0] == DIFFERENT, "facts far apart: another flat in the building"
