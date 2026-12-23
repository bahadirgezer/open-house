"""One home at its right address, from what an ad says to what the site holds. One flat becomes two open homes when
one portal's ads are read as house 204 of a street "Modelstraat 7 bus", another's as they are, and nothing compares the
two. Every address here is made up."""

from dataclasses import replace

import pytest

from house import dedupe, load
from house.__main__ import main
from house.identity import (DIFFERENT, SAME, UNSURE, Home, Merge, address_key, address_parts, certificate, compare, looks_misread, photo_pairs,
                            place, plan, shared_certificates, two_flats)
from house.registers import FOUND, NOT_FOUND, UNREACHABLE, Official
from house.site import OK, REFUSED, Answer
from house.sources.base import split_street
from tests.test_dedupe import world
from tests.homes import DAY, T0, home, listing
from tests.test_identity import SHARED
from tests.test_same_photos import SET, prints, reencoded
from tests.test_upkeep import ADDRESSES, Upkeep, steps_of, through


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)          # the run keeps its state in out/


# ---------------------------------------------------------------- one flat, two addresses, end to end

FLAT = dict(price=264750, type="apartment", postcode="2800", bedrooms=1, living_m2=67, plot_m2=None, epc_kwh=167, build_year=1983,
            epc_ref="202404166-0007654321-RES-1", n_photos=31)
WITH_THE_WORD = dict(FLAT, source="site-c", lat=51.02009, lon=4.46007, street="Modelstraat 7 bus", number="204")
AS_IT_IS = dict(FLAT, source="site-a", source_id="90000058", street="Modelstraat", number="7", box="bus 204", lat=51.02000, lon=4.46000)
WRONG, RIGHT = "p_wrong", "p_right"


def one_flat():
    """The older record has a misread address in slot 1. Another home already held slot 0."""
    wrong = home(WRONG, [listing(**WITH_THE_WORD, source_id="90000021"), listing(**WITH_THE_WORD, source_id="90000023")], postcode="2800",
                 street="Modelstraat 7 bus", number="204", box=None, lat=51.02009, lon=4.46007, type="apartment", bedrooms=1, living_m2=67,
                 plot_m2=None, price=264750, first_seen=T0 - 11 * DAY, address_key="2800|modelstraat 7 bus|204|", address_slot=1)
    right = home(RIGHT, [listing(**AS_IT_IS)], postcode="2800", street="Modelstraat", number="7", box="204", lat=51.02000, lon=4.46000,
                 type="apartment", bedrooms=1, living_m2=67, plot_m2=None, price=264750, first_seen=T0 - 4 * DAY, address_slot=0, address_id="be-vl:7000002")
    return [wrong, right]


def test_the_page_gives_the_street_and_the_two_portals_give_one_address():
    street, number = split_street("Modelstraat 7 bus 204")           # one line of a page, as a reader takes it apart
    assert (street, number) == ("Modelstraat 7 bus", "204")
    assert address_key("2800", *address_parts(street, number, None)) == address_key("2800", *address_parts("Modelstraat", "7", "bus 204")) == "2800|modelstraat|7|204"


def test_the_merge_keeps_the_flat_with_actions_at_its_right_address():
    w = Upkeep(one_flat())
    w.site.actions = [{"property_id": RIGHT, "kind": "step", "at": T0 - day * DAY} for day in (3, 1)]
    through(w, ADDRESSES)
    homes = {i: h["property"] for i, h in w.site.homes.items()}
    assert homes[WRONG]["merged_into"] == RIGHT and homes[RIGHT]["merged_into"] is None
    assert {l["key"] for l in w.site.homes[RIGHT]["listings"]} == {"site-c:90000021", "site-c:90000023", "site-a:90000058"}
    assert (homes[RIGHT]["street"], homes[RIGHT]["number"], homes[RIGHT]["box"], homes[RIGHT]["address_id"]) == ("Modelstraat", "7", "204", "be-vl:7000002")
    assert steps_of(w)["dedupe"]["line"].startswith("2 homes: 1 joined (1 by address)")


def test_a_new_ad_of_the_flat_in_the_misread_shape_joins_its_home_at_once():
    w = Upkeep(one_flat()[1:])
    known, _ = load.read(w.ctx([]).site)
    out = {"listings": [listing(**WITH_THE_WORD, source_id="90000021")]}
    p = load.plan(out, known, T0)
    assert p.new_homes == 0 and p.rules == {"address": 1}
    assert p.batches[0]["listings"][0]["property_id"] == RIGHT


def test_a_misread_home_alone_is_put_at_its_right_address():
    w = Upkeep(one_flat()[:1])
    through(w, ADDRESSES)
    p = w.site.homes[WRONG]["property"]
    assert (p["street"], p["number"], p["box"], p["address_slot"]) == ("Modelstraat", "7", "204", 1)
    assert "1 address put right" in steps_of(w)["dedupe"]["line"]


def test_had_the_reader_missed_it_the_photos_and_the_certificate_would_have_asked():
    # The nets under the reader, with the address misread as it was: one certificate, typed with the same slip; else the photos.
    wrong = Home("p_a", key="2800|modelstraat 7 bus|204|", lat=51.02009, lon=4.46007, type="apartment", bedrooms=1, living_m2=67, price=264750,
                 postcode="2800", kwh=frozenset({167}), photos=(tuple(SET),))
    right = Home("p_b", key="2800|modelstraat|7|204", lat=51.02000, lon=4.46000, type="apartment", bedrooms=1, living_m2=67, price=264750,
                 postcode="2800", kwh=frozenset({167}), photos=(tuple(reencoded(SET)),))
    assert compare(wrong, right) == (UNSURE, "one set of photos, different address")
    assert photo_pairs([wrong, right]) == [("p_a", "p_b")], "their photos are printed, so the net is there the next run"
    one = frozenset({certificate("202404166-0007654321-RES-1")})
    assert None not in one
    assert compare(replace(wrong, photos=(), certificates=one), replace(right, photos=(), certificates=one)) == (UNSURE, "same certificate, different address")


def test_by_hand_the_repair_is_the_same(tmp_path):
    alone = one_flat()[0]
    site, ctx, said = world([*one_flat(), home("p_long", [listing(street="Rue du Modele", number="52/54", postcode="1030")], street="Rue du Modele", number="52", box="54",
                                                  postcode="1030", address_key="1030|rue du modele|52|54")], tmp_path)
    ctx.resolve = lambda *a, **k: Official(NOT_FOUND)
    site.actions = [{"id": 1, "at": 1, "kind": "react", "property_id": RIGHT, "data": {}}]
    assert main(["dedupe"], ctx=ctx) == 0 and site.writes == []
    assert "stood at Rue du Modele 52 bus 54, 1030: Rue du Modele 52-54, 1030" in "\n".join(said)
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert site.homes[WRONG]["property"]["merged_into"] == RIGHT
    assert (site.homes["p_long"]["property"]["number"], site.homes["p_long"]["property"]["box"]) == ("52-54", None)
    assert len(alone["listings"]) == 2 and main(["dedupe"], ctx=ctx) == 0 and said[-1] == "no home is stored twice"


def test_a_question_is_stored_before_the_slot_that_would_silence_it():
    # Two flats, one of whose address is read anew into the other's: the pair is asked, then the home gets its slot. If the site fails between
    # the two, the next run must still ask.
    kw = dict(postcode="1030", street="Rue du Modele", type="apartment", bedrooms=1, living_m2=64, plot_m2=None)
    flats = [home("p_a", [listing(source_id="1", number="52/54", price=241_000, **kw)], number="52-54", box=None, price=241_000, **kw),
             home("p_b", [listing(source_id="2", number="52/54", price=256_000, **kw)], number="52", box="54", price=256_000, address_key="1030|rue du modele|52|54", **kw)]
    w = Upkeep(flats)
    through(w, ADDRESSES)
    order = [k for b in w.site.ingests() for k in ("candidates", "readdressed") if b.get(k)]
    assert order == ["candidates", "readdressed"]
    assert w.site.homes["p_b"]["property"]["address_slot"] == 1


def test_a_lease_lost_while_the_addresses_are_written_stops_the_run():
    w = Upkeep(one_flat()[:1])
    take = w.site.ingest
    w.site.ingest = lambda body: (409, {"error": "another run holds the lease"}) if body.get("readdressed") else take(body)
    with pytest.raises(AssertionError):
        through(w, ADDRESSES)
    assert not steps_of(w).get("dedupe")


# ---------------------------------------------------------------- two addresses that may be one

def flat(home_id="p_a", ads=(), key="1030|rue de l exemple|23|", **over) -> Home:
    postcode = key.split("|")[0]
    lat, lon = {"1030": (50.856, 4.39), "1070": (50.82, 4.29), "1081": (50.864, 4.32),
                "1082": (50.862, 4.282), "1083": (50.872, 4.30), "2800": (51.04, 4.4259), "2801": (51.04, 4.4258)}[postcode]
    facts = dict(id=home_id, key=key, postcode=postcode, lat=lat, lon=lon, type="apartment", bedrooms=1, living_m2=71, price=208_000,
                 photos=tuple(tuple(a) for a in ads))
    return Home(**{**facts, **over})


def test_one_house_number_on_a_street_with_two_names_is_one_home_by_its_photos():
    a, b = flat(ads=[SET]), flat("p_b", [reencoded(SET)], key="1030|voorbeeldstraat|23|")
    assert compare(a, b) == (SAME, "photos")
    assert compare(flat(), flat("p_b", key="1030|voorbeeldstraat|23|")) == (DIFFERENT, "different address")


def test_two_rooms_of_one_building_shown_with_one_set_of_photos_stay_two_homes():
    # Two boxes of a student building: one price, one size, one energy use, every photo the same.
    a = flat(ads=[SET], key="2800|modelsesteenweg|18|101", kwh=frozenset({80}))
    b = flat("p_b", [reencoded(SET)], key="2800|modelsesteenweg|18|103", kwh=frozenset({80}))
    assert compare(a, b) == (DIFFERENT, "different address") and photo_pairs([a, b]) == []
    across = flat("p_b", [reencoded(SET)], key="2800|steenweg|18|103", kwh=frozenset({80}))
    assert compare(a, across) == (DIFFERENT, "different address"), "nor under another name of the street"


@pytest.mark.parametrize("over, said", [(dict(key="1030|rue de l exemple|25|"), (UNSURE, "one set of photos, different address")),
                                        (dict(key="1030|voorbeeldstraat|23|", lat=50.8564), (UNSURE, "one set of photos, different address")),   # 45 m: round a corner
                                        (dict(key="1030|voorbeeldstraat|23|", lat=50.8590), (DIFFERENT, "different address")),                   # 334 m
                                        (dict(key="1030|voorbeeldstraat|23|", lat=None, lon=None), (DIFFERENT, "different address")),
                                        (dict(key="1030|voorbeeldstraat|23|", new_build=True), (DIFFERENT, "different address")),
                                        (dict(key="1030|voorbeeldstraat|23|", kwh=frozenset({300})), (DIFFERENT, "different address")),
                                        (dict(key="1030|voorbeeldstraat|23|", price=238_000), (DIFFERENT, "different address")),
                                        (dict(key="1030|voorbeeldstraat|23|", bedrooms=2), (DIFFERENT, "different address"))])
def test_two_addresses_with_one_set_of_photos_ask_and_join_only_where_they_can_be_one(over, said):
    assert compare(flat(ads=[SET], kwh=frozenset({208})), flat("p_b", [reencoded(SET)], **over)) == said


@pytest.mark.parametrize("one, other", [("1083|dikke modellaan|26|l", "1083|dikke modellaan|26l|"), ("2800|kladstraat|1a|402", "2800|kladstraat|1|a402")])
def test_a_letter_in_the_number_or_in_the_box_is_a_question_the_photos_answer(one, other):
    assert compare(flat(key=one), flat("p_b", key=other)) == (UNSURE, "same building")
    assert compare(flat(key=one, ads=[SET]), flat("p_b", [reencoded(SET)], key=other)) == (SAME, "photos")


@pytest.mark.parametrize("one, other", [("1|214", "12|14"), ("1|a1.12", "1|a11.2"), ("2|2a", "22|a"), ("2-4|", "24|"), ("1|b-1", "1|b1"), ("9|b1.2", "9|1.2")])
def test_two_addresses_that_run_together_alike_are_two(one, other):
    a, b = flat(key=f"1030|rue de l exemple|{one}", ads=[SET]), flat("p_b", [reencoded(SET)], key=f"1030|rue de l exemple|{other}")
    assert compare(a, b)[0] != SAME


@pytest.mark.parametrize("one, other", [("70|b9", "70|9"), ("12-14|", "12|14")])
def test_a_b_grown_onto_the_box_and_two_numbers_read_as_a_box_are_questions_the_photos_answer(one, other):
    assert compare(flat(key=f"1030|rue de l exemple|{one}"), flat("p_b", key=f"1030|rue de l exemple|{other}")) == (UNSURE, "same building")
    assert compare(flat(key=f"1030|rue de l exemple|{one}", ads=[SET]), flat("p_b", [reencoded(SET)], key=f"1030|rue de l exemple|{other}")) == (SAME, "photos")


@pytest.mark.parametrize("number", ["A12", "N12", "Blok B 12", "bus 12", "z12"])
def test_a_house_number_that_is_none_breaks_nothing(number):
    # `compare` must not fail on such a number beside another home in the street, nor a run with it.
    key = address_key("1030", *address_parts("Rue de l'Exemple", number, None))
    odd, other = flat(key=key, ads=[SET]), flat("p_b", [reencoded(SET)], key="1030|rue de l exemple|12|3")
    assert key and compare(odd, other)[0] in (SAME, DIFFERENT, UNSURE)
    assert plan([odd, other], {}, {}) is not None and place(odd, [other]) is not None


def test_two_ranges_that_share_a_number_are_two_buildings():
    a, b = flat(key="1082|avenue x|10-12|", ads=[SET]), flat("p_b", [reencoded(SET)], key="1082|avenue x|12-14|")
    assert compare(a, b) == (UNSURE, "one set of photos, different address")


def test_one_number_of_a_building_with_several_is_that_building_only_by_its_photos():
    a, b = flat(key="1082|avenue x|15-17|", ads=[SET]), flat("p_b", [reencoded(SET)], key="1082|avenue x|15|")
    assert compare(a, b) == (SAME, "photos")
    assert compare(replace(a, photos=()), replace(b, photos=())) == (DIFFERENT, "different address"), "and no question without them"


def test_two_entrances_of_one_building_have_two_boxes_1():
    one, other = (address_key("2800", *address_parts("Kerkstraat 10-12", n, "1")) for n in ("10", "12"))
    assert (one, other) == ("2800|kerkstraat|10|1", "2800|kerkstraat|12|1")


@pytest.mark.parametrize("box", ["7ème", "rez", "1er", "2de verdieping", "Rez-de-chaussée", "1er étage", "2ème étage", "3e verdieping", "2e", "1st floor", "dernier étage", "gelijkvloers links"])
def test_a_floor_is_no_box_two_flats_on_it_are_asked_about(box):
    key = address_key("1070", "Avenue du Modele", "215", box)
    a, b = flat(key=key, living_m2=104, price=410_000, bedrooms=2), flat("p_b", key=key, living_m2=91, price=385_000)
    assert compare(a, b) == (DIFFERENT, "other bedrooms")
    assert compare(a, replace(b, bedrooms=2)) == (UNSURE, "same address, no box")
    assert compare(flat(key=key), flat("p_b", key=address_key("1070", "Avenue du Modele", "215", "3e"))) == (DIFFERENT, "different address")


def test_one_address_with_pins_far_apart_is_still_one_address():
    a, b = flat(ads=[SET]), flat("p_b", [reencoded(SET)], lat=50.8755)        # 2.2 km apart
    assert compare(a, b) == (SAME, "photos")


def test_an_address_hidden_under_another_postcode_is_one_home_only_with_one_energy_use():
    a = flat(ads=[SET], kwh=frozenset({233}))
    hidden = dict(key=None, postcode="1120", lat=None, lon=None)
    assert compare(a, replace(flat("p_b", [reencoded(SET)], kwh=frozenset({233})), **hidden)) == (SAME, "photos")
    assert compare(a, replace(flat("p_b", [reencoded(SET)]), **hidden)) == (DIFFERENT, "")


def test_photos_are_read_of_a_pair_under_two_postcodes_by_its_street_or_its_energy_use():
    street = [flat(key="2800|voorbeeldstraat|3|"), flat("p_b", key="2801|voorbeeldstraat|3|")]
    hidden = [replace(flat(i, kwh=frozenset({233})), key=None, postcode=code, lat=None, lon=None) for i, code in (("p_a", "1120"), ("p_b", "1030"))]
    assert photo_pairs(street) == photo_pairs(hidden) == [("p_a", "p_b")]
    assert photo_pairs([hidden[0], replace(hidden[1], kwh=frozenset())]) == []


def test_two_agencies_photos_of_one_flat_with_the_same_facts_to_the_digit_are_his_question():
    facts = dict(key=None, lat=None, lon=None, postcode="1070", kwh=frozenset({900}))
    a, b = (replace(flat(i, [prints(12, seed=n)]), **facts) for i, n in (("p_a", 30), ("p_b", 31)))
    assert compare(a, b) == (UNSURE, "same facts, other photos")
    assert compare(a, replace(b, price=209_000)) == (DIFFERENT, ""), "to the digit"
    assert compare(a, replace(b, photos=())) == (DIFFERENT, ""), "not before its photos are read: they may say one"


# ---------------------------------------------------------------- one box, two flats; one certificate, many rooms

def test_two_flats_typed_under_one_box_are_a_question_and_a_price_cut_is_not():
    # Two flats of other sizes and prices that ads give one box.
    big = flat(key="1081|avenue du modele|33|25", living_m2=112, price=268_000, bedrooms=3)
    assert compare(big, flat("p_b", key="1081|avenue du modele|33|25", living_m2=81, price=200_000)) == (UNSURE, "same address, different facts")
    assert compare(big, flat("p_b", key="1081|avenue du modele|33|25", living_m2=112, price=200_000, bedrooms=2)) == (SAME, "address")
    assert compare(big, flat("p_b", key="1081|avenue du modele|33|25", living_m2=81, price=268_000, bedrooms=3)) == (SAME, "address")


def test_a_certificate_on_two_boxes_of_a_building_is_no_flats():
    ref = "20230515-0002345678-RES-1"            # on every box of the building
    assert shared_certificates([(ref, "2800|modelsesteenweg|64|101"), (ref, "2800|modelsesteenweg|64|201")]) == {certificate(ref)}
    assert shared_certificates([(ref, "2800|modelsesteenweg|64|101"), (ref, "2800|modelsesteenweg|64|101"), (ref, "2800|modelsesteenweg|64|"), (ref, None)]) == frozenset()
    assert shared_certificates([(ref, "2812|modelstraat|35|"), (ref, "2812|modelstraat|53|")]) == frozenset(), "one house, its number typed wrong: a question"
    row = dict(postcode="2800", street="Modelsesteenweg", number="64", type="apartment", bedrooms=1, living_m2=17, price=195_000)
    a = Home.of({**row, "id": "p_a"}, [ref], shared=frozenset({certificate(ref)}))
    b = Home.of({**row, "id": "p_b", "box": "201", "living_m2": 16, "price": 206_000}, [ref], shared=frozenset({certificate(ref)}))
    assert compare(a, b) == (UNSURE, "same building")


def test_a_question_raised_by_a_certificate_every_room_has_leaves_his_stack():
    ref, other = "20230515-0002345678-RES-1", "20230101-0001234567-RES-1"
    rooms = [row(f"p_{n}", "Modelsesteenweg", "64", n) for n in ("101", "201")] + [row("p_a35", "Modelstraat", "35", None), row("p_a53", "Modelstraat", "53", None)]
    ads = [ad(f"site-a:{n}", f"p_{n}", street="Modelsesteenweg", number="64", box=n, epc_ref=ref) for n in ("101", "201")]
    ads += [ad(f"site-a:{n}", f"p_a{n}", street="Modelstraat", number=n, epc_ref=other) for n in ("35", "53")]
    world = got(rooms, ads)
    world["candidates"] = [{"a": a, "b": b, "reason": "same certificate, different address", "decided": None} for a, b in (("p_101", "p_201"), ("p_a35", "p_a53"))]
    assert dedupe.settled_rows(world) == [{"a": "p_101", "b": "p_201", "rule": "different address"}], "one house whose number was typed wrong is still asked about"


def test_a_certificate_typed_with_a_digit_too_many_is_no_other_certificate():
    slip, right = frozenset({certificate("202103125-0001234567-RES-1")}), frozenset({certificate("20210312-0001234567-RES-1")})
    a, b = flat(ads=[SET], certificates=slip), flat("p_b", [reencoded(SET)], certificates=right)
    assert compare(a, b) == (SAME, "photos")


# ---------------------------------------------------------------- slots

def test_two_slots_at_one_address_with_its_box_are_one_home():
    a, b = flat(key="2800|modelstraat|7|204"), flat("p_b", key="2800|modelstraat|7|204", slot=1)
    assert [(m.source, m.into, m.rule) for m in plan([a, b], {}, {"p_a": 1, "p_b": 2}).merges] == [("p_b", "p_a", "address")]


def test_two_homes_parted_at_one_box_stay_two_while_a_fact_says_so():
    # A box that is a floor: one size within a metre, two energy uses 2 kWh apart, no photo the same.
    a, b = flat(key="1082|avenue du modele|72|3", kwh=frozenset({117})), flat("p_b", key="1082|avenue du modele|72|3", slot=1, kwh=frozenset({119}))
    assert plan([a, b], {}, {}).merges == []
    near = replace(b, kwh=frozenset({117}), living_m2=69)
    made = plan([replace(a, key="1082|avenue du modele|72|33"), replace(near, key="1082|avenue du modele|72|33")], {}, {})
    assert made.merges == [] and [c.reason for c in made.candidates] == ["same address, different facts"], "facts close and not the same are his question"


def test_box_404_does_not_join_the_home_that_holds_box_403_however_alike_their_photos():
    # Two runs: an ad without a box and box 403's are one home by their photos; then box 404 comes, a room with the same set.
    ads = [ad("site-c:1", street="Kladstraat", number="36"), ad("site-a:1", street="Kladstraat", number="36", box="403"),
           ad("site-a:2", "p_b", street="Kladstraat", number="36", box="404")]
    facts = dict(type="apartment", bedrooms=1, living_m2=15, price=226_000)
    world = got([row(street="Kladstraat", number="36", box=None, **facts), row("p_b", "Kladstraat", "36", "404", **facts)], ads)
    world["photos"] = {a["key"]: tuple(SET) for a in ads}
    world["addresses"] = dedupe.right_addresses(world)
    assert world["addresses"]["p_a"]["box"] == "403"
    assert dedupe.planned(world)[1].merges == []


# ---------------------------------------------------------------- which address is right

def got(homes, ads):
    return {"properties": [dict(dict(merged_into=None, status="for_sale", address_slot=0, first_seen=1), **h) for h in homes],
            "listings": [dict(dict(gone=False, epc_ref=None, lat=None, lon=None, box=None), **l) for l in ads], "actions": [], "candidates": []}


def row(home_id="p_a", street="Rue du Modele", number="52", box="54", key=None, **over):
    return dict(dict(id=home_id, postcode="1030", street=street, number=number, box=box, lat=50.8560, lon=4.3900, address_key=key), **over)


def ad(key="site-a:1", home_id="p_a", street="Rue du Modele", number="52/54", box=None, postcode="1030", **over):
    return dict(dict(key=key, property_id=home_id, postcode=postcode, street=street, number=number, box=box, lat=50.8560, lon=4.3900), **over)


def right(*a, **kw):
    return {i: (r["street"], r["number"], r["box"]) for i, r in dedupe.right_addresses(*a, **kw).items()}


def test_an_address_none_of_its_ads_gives_is_theirs():
    assert right(got([row()], [ad()])) == {"p_a": ("Rue du Modele", "52-54", None)}


def test_an_address_an_ad_gives_stays_and_an_ad_that_hides_it_takes_nothing_away():
    assert right(got([row(number="52-54", box=None)], [ad(), ad("site-b:2", street=None, number=None)])) == {}
    assert right(got([row(street="Rue de Fiction", number="1", box=None)], [ad(street=None, number=None)])) == {}


def test_a_home_whose_first_ad_hid_the_address_gets_the_one_another_gives_with_its_pin():
    fixed = dedupe.right_addresses(got([row(street=None, number=None, box=None, lat=None, lon=None)], [ad(street=None, number=None), ad("site-b:2", number="5")]))
    assert fixed == {"p_a": {"postcode": "1030", "street": "Rue du Modele", "number": "5", "box": None, "lat": 50.8560, "lon": 4.3900}}


def test_of_two_addresses_the_one_the_register_knows_is_right_and_it_is_asked_only_then():
    asked = []

    def register(postcode, street, number, box, near=None):
        asked.append((street, number))
        return Official(FOUND if number == "7" else NOT_FOUND)

    ads = [ad("site-a:1", number="5"), ad("site-a:2", number="5"), ad("site-b:3", number="7")]
    assert right(got([row(number="9", box=None)], ads), register) == {"p_a": ("Rue du Modele", "7", None)}
    assert right(got([row(number="9", box=None)], ads)) == {"p_a": ("Rue du Modele", "5", None)}, "no register: what most of them say"
    asked.clear()
    five = dict(number="5", box=None, key="1030|rue du modele|5|")
    assert right(got([row(**five)], ads), register) == {} and asked == [], "an ad gives it, and the register was not asked yet"
    assert right(got([row(**five, register_checked="1030|rue du modele|9|")], ads), register) == {} and asked == [], "it was asked about another address"
    assert right(got([row(**five, register_checked="1030|rue du modele|5|", address_id="be-bru:1-5")], ads), register) == {} and asked == []
    assert right(got([row(**five, register_checked="1030|rue du modele|5|")], ads), register) == {"p_a": ("Rue du Modele", "7", None)}


def test_two_addresses_the_register_both_has_never_take_turns():
    # Its id is another home's, so none is stored and the address stays noted as asked: the home keeps the one it stands at.
    both = lambda *a, **k: Official(FOUND)
    ads = [ad("site-a:1", number="5"), ad("site-b:3", number="7"), ad("site-b:4", number="7")]
    for mine in ("5", "7"):
        assert right(got([row(number=mine, box=None, key=f"1030|rue du modele|{mine}|", register_checked=f"1030|rue du modele|{mine}|")], ads), both) == {}


def test_a_register_that_does_not_answer_is_asked_once_and_nothing_is_guessed():
    asked = []

    def down(*a, **k):
        asked.append(a)
        return Official(UNREACHABLE)

    homes = [row(f"p_{n}", number="9", box=None) for n in range(9)]
    ads = [ad(f"site-a:{n}{m}", f"p_{n}", number=m) for n in range(9) for m in ("5", "7")]
    assert right(got(homes, ads), down) == {} and len(asked) == 1


def test_a_home_at_its_address_without_a_pin_takes_its_ads():
    bare = row(number="52-54", box=None, lat=None, lon=None)
    fixed = dedupe.right_addresses(got([bare], [ad(lat=None, lon=None), ad("site-b:2")]))
    assert fixed == {"p_a": {"postcode": "1030", "street": "Rue du Modele", "number": "52-54", "box": None, "lat": 50.8560, "lon": 4.3900}}
    assert dedupe.right_addresses(got([bare], [ad(lat=None, lon=None)])) == {}


def test_an_address_its_ad_gave_while_it_was_there_stays_until_another_says_otherwise():
    ads = [ad("site-a:1", number="28", box="2", gone=True), ad("site-b:3", number="28")]
    assert right(got([row(number="28", box="2")], ads)) == {}, "an ad without its box takes no box away"
    assert right(got([row(number="28", box=None)], ads)) == {"p_a": ("Rue du Modele", "28", "2")}
    ads = [ad("site-a:1", number="5", gone=True), ad("site-b:3", number="7")]
    assert right(got([row(number="5", box=None)], ads)) == {"p_a": ("Rue du Modele", "7", None)}


def test_a_home_at_its_building_takes_the_one_box_its_ads_name_and_none_of_two():
    one, two = ad("site-a:1", number="155", box="102"), ad("site-a:2", number="155", box="303")
    assert right(got([row(number="155", box=None)], [ad("site-c:1", number="155"), one])) == {"p_a": ("Rue du Modele", "155", "102")}
    assert right(got([row(number="155", box=None)], [ad("site-c:1", number="155"), one, two])) == {}


def test_a_gone_home_is_left_as_it_is_but_for_its_box():
    assert right(got([row(status="gone")], [ad()])) == {}
    ads = [ad("site-c:1", number="36", gone=True), ad("site-a:1", number="36", box="403", gone=True)]
    assert right(got([row(status="gone", number="36", box=None)], ads)) == {"p_a": ("Rue du Modele", "36", "403")}, "or box 404 would come back as it, with the answer Not for me"


def test_one_box_spelt_two_ways_is_one_box():
    ads = [ad("site-c:1", number="70"), ad("site-a:1", number="70", box="b9"), ad("site-e:1", number="70", box="9"), ad("site-a:2", number="70", box="9")]
    assert right(got([row(number="70", box=None)], ads)) == {"p_a": ("Rue du Modele", "70", "9")}


def test_a_home_costs_what_its_ads_ask_now():
    # Stored at one price, its one ad still on a portal asks less, as the ad of its twin does.
    ads = [ad("site-a:1", number="60", box="2", price=340_000, gone=True), ad("site-a:2", number="60", box="2", price=310_000), ad("site-b:1", "p_b", number="60", box="2", price=310_000)]
    facts = dict(number="60", box=None, type="house", bedrooms=4, living_m2=130)
    world = got([row(**facts, price=430_000), row("p_b", **facts, price=310_000)], [{**a, "box": None} for a in ads])
    assert [m.rule for m in dedupe.planned(world)[1].merges] == ["address"], "at 430,000 the two would be a question"


def test_a_pin_moves_with_the_address_only_when_it_is_somewhere_else():
    near = dedupe.right_addresses(got([row(lat=50.8561, lon=4.3901)], [ad()]))
    far = dedupe.right_addresses(got([row(lat=50.8681, lon=4.3901)], [ad()]))
    assert "lat" not in near["p_a"] and far["p_a"]["lat"] == 50.8560


def test_a_site_that_does_not_say_its_ads_addresses_changes_nothing():
    old = got([row()], [ad()])
    for l in old["listings"]:
        del l["street"]
    assert dedupe.right_addresses(old) == {}


def test_a_slot_given_at_a_misread_address_says_nothing_at_the_right_one():
    house = dict(type="house", bedrooms=3, living_m2=120, price=400_000)
    ads = [ad("site-a:1", number="5"), ad("site-b:2", "p_b", number="5")]
    world = got([row(number="5", box=None, key="1030|rue du modele|5|", **house), row("p_b", "Rue du Modele 5 bus", None, None, key="1030|rue du modele 5 bus|x|", address_slot=1, **house)], ads)
    assert [(m.source, m.into, m.rule) for m in dedupe.planned(world)[1].merges] == [("p_b", "p_a", "address")]
    world["properties"][1].update(street="Rue du Modele", number="5", address_key="1030|rue du modele|5|")
    assert dedupe.planned(world)[1].merges == [], "given at this address, it does"


def test_a_home_takes_the_place_its_twin_leaves():
    two = got([row(number="5", box=None, key="1030|rue du modele|5|"), row("p_b", "Rue du Modele 5 bus", None, None, key=None, first_seen=0)], [])
    assert [(r["property_id"], r["address_slot"]) for r in dedupe.address_rows(two, [])] == [("p_b", 1)]
    assert [(r["property_id"], r["address_slot"]) for r in dedupe.address_rows(two, [Merge("p_a", "p_b", "address")])] == [("p_b", 0)]


def test_two_flats_left_at_one_address_each_get_a_slot_and_a_home_already_right_is_not_sent():
    # Two flats whose address was one unread line, neither keyed.
    two = got([row("p_a", "22-24 Rue du Modele", None, None, first_seen=1), row("p_b", "22-24 Rue du Modele", None, None, first_seen=2),
               row("p_c", "Rue de Fiction", "3", None, key="1030|rue de fiction|3|")], [])
    rows = dedupe.address_rows(two, [])
    assert [(r["property_id"], r["street"], r["number"], r["box"], r["address_slot"]) for r in rows] == [
        ("p_a", "Rue du Modele", "22-24", None, 0), ("p_b", "Rue du Modele", "22-24", None, 1)]


def test_a_box_that_was_none_is_let_go():
    w = Upkeep([home("p_a", [listing(street="Rue du Modele", number="52/54", postcode="1030", box=None)], postcode="1030", street="Rue du Modele", number="52",
                     box="54", address_key="1030|rue du modele|52|54", address_slot=0, address_id="be-bru:7000010-52/54")])
    through(w, ADDRESSES)
    p = w.site.homes["p_a"]["property"]
    assert (p["number"], p["box"], p["address_id"]) == ("52-54", None, None), "the register is asked anew"


def test_an_address_another_home_holds_is_left_and_the_rest_is_stored():
    sent = []

    def send(batch):
        sent.append([r["property_id"] for r in batch])
        return Answer(OK, 200, {}) if len(batch) == 1 else Answer(REFUSED, 400, {"property": "p_a", "same_as": "p_z"}, "held")

    assert dedupe.send_addresses(send, [{"property_id": "p_a"}, {"property_id": "p_b"}]) == (1, [("p_a", "held")], None)
    assert sent == [["p_a", "p_b"], ["p_b"]]


# ---------------------------------------------------------------- the load: an ad that now gives another home's address

def test_an_ad_that_now_gives_an_address_another_home_holds_still_tells_its_price():
    # A site that refuses such a home whole, run after run, keeps an old price and old photos.
    hid = home("p_hid", [listing(source_id="1", street=None, number=None, price=301_000)], street=None, number=None, lat=None, lon=None)
    there = home("p_there", [listing(source_id="2")])
    w = Upkeep([hid, there])
    known, _ = load.read(w.ctx([]).site)
    p = load.plan({"listings": [listing(source_id="1", price=281_000)]}, known, T0)
    sent = p.batches[0]["properties"][0]
    assert sent["price"] == 281_000 and not {"street", "number", "box", "postcode", "lat", "lon"} & set(sent) and p.held == 1
    assert p.batches[0]["listings"][0]["data"]["street"] == "Voorbeeldstraat", "the ad says it, and dedupe reads it there"


def test_a_known_ad_that_moves_to_a_free_address_is_seen_by_the_ad_after_it():
    was = home("p_was", [listing(source_id="1", street="Kerkstraat", number="1", box="2")], street="Kerkstraat", number="1", box="2")
    w = Upkeep([was])
    known, _ = load.read(w.ctx([]).site)
    p = load.plan({"listings": [listing(source_id="1", box="7"), listing(source_id="9", box="7")]}, known, T0)
    assert p.new_homes == 0 and p.rules == {"address": 1}


# ---------------------------------------------------------------- said out loud

@pytest.mark.parametrize("case", SHARED["misread"], ids=[f"{c['street']} | {c['number']}" for c in SHARED["misread"]])
def test_an_address_that_still_looks_misread_is_said_and_a_street_named_with_a_number_is_not(case):
    assert looks_misread(case["street"], case["number"]) is case["is"]


def test_a_home_whose_ads_are_two_flats_is_said_by_its_id_and_nothing_is_done():
    w = Upkeep([home("p_a", [listing(source_id="1", box="102", street="Kladstraat", number="155"), listing(source_id="2", box="303", street="Kladstraat", number="155")],
                     street="Kladstraat", number="155")])
    through(w, ADDRESSES)
    assert "1 home looks like two flats (p_a)" in steps_of(w)["dedupe"]["line"]
    assert len(w.site.homes["p_a"]["listings"]) == 2


def test_one_flat_at_two_prices_is_not_two_flats():
    a = flat(key="1081|avenue du modele|31|7", price=347_000)
    assert two_flats(a, flat("p_b", key="1081|avenue du modele|31|7", price=287_000, bedrooms=3)) == ""


def test_a_building_certificate_places_no_ad_whichever_of_its_boxes_the_site_holds():
    # A home that stands at the building holds box 101's ad; box 201 comes with the certificate every room has.
    ref, room = "20230515-0002345678-RES-1", dict(street="Modelsesteenweg", postcode="2800", number="64", type="apartment", bedrooms=1, living_m2=16, price=228_000)
    w = Upkeep([home("p_room", [listing(source_id="1", **room, box="101", epc_ref=ref)], **{**room, "box": None})])
    known, _ = load.read(w.ctx([]).site)
    p = load.plan({"listings": [listing(source_id="2", **{**room, "price": 229_000}, box="201", epc_ref=ref)]}, known, T0)
    assert p.new_homes == 1 and p.joined == 0
