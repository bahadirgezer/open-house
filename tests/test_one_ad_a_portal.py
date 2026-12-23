"""What two ads say for nothing, before a photo is read: a portal lists a home once, a price is cut, a room is
counted or not, a certificate is copied (house/identity.py, `one_each`, `alike`, `_one_brussels`). The pairs of ads,
their streets and their numbers are made up."""

from dataclasses import replace
from pathlib import Path

import pytest

from house import dedupe, identity, load, photos
from house.identity import (DIFFERENT, SAME, UNSURE, Home, address_key, brussels_certificate, compare, new_buildings, photo_pairs, place, plan)
from tests.homes import T0, home, listing
from tests.pictures import as_jpeg, as_padded
from tests.neighbourhood import ad, got, row
from tests.test_same_photos import SET, ad_photos, by_hand, photo_server, prints, reencoded
from tests.test_upkeep import DEDUPE, Upkeep, through

WEB, VLAN, SCOOP = (frozenset({p}) for p in ("site-a", "site-b", "site-c"))
PEB, OTHER_PEB = (frozenset({brussels_certificate(c)}) for c in ("20250312-0000123456-01-0", "20210709-0000654321-01-6"))
SET2 = prints(18, seed=77)


def flat(home_id="p_a", portals=WEB, ads=(), **over) -> Home:
    """By default the ad names the street and number but no box."""
    key = over.get("key", "1070|avenue du modele|200|")
    postcode = over.get("postcode", key.split("|")[0] if key else "1070")
    lat, lon = (None, None) if key is None else {"1070": (50.82, 4.29), "1030": (50.856, 4.39), "1140": (50.869, 4.40),
                "2800": (51.04, 4.4259), "2801": (51.04, 4.4258), "2812": (50.994, 4.527)}[postcode]
    facts = dict(id=home_id, key=key, postcode=postcode, lat=lat, lon=lon, type="apartment", bedrooms=2,
                 living_m2=90, price=322_000, kwh=frozenset({152}), portals=portals, photos=tuple(tuple(a) for a in ads))
    return Home(**{**facts, **over})


HIDDEN = dict(key=None, lat=None, lon=None)


# ---------------------------------------------------------------- the same facts to the digit, one ad a portal

@pytest.mark.parametrize("over", [{}, HIDDEN, dict(key="1070|avenue du modele|200|12"), dict(kwh=frozenset())])
def test_the_same_facts_on_two_portals_are_one_home_when_no_photo_can_say(over):
    assert compare(flat(), flat("p_b", VLAN, **over)) == (SAME, "same facts, one ad a portal")


@pytest.mark.parametrize("over", [dict(portals=WEB), dict(portals=WEB | VLAN), dict(portals=frozenset())])
def test_a_portal_that_shows_both_says_two_and_a_home_no_portal_shows_says_nothing(over):
    # One portal can list two rooms of the same building with identical facts.
    assert compare(flat(), flat("p_b", **over)) == (UNSURE, "same address, no box")


def test_the_photos_are_read_all_the_same_and_under_half_shared_makes_it_a_question():
    # Twin flats can share photos of the building while showing different rooms.
    a, b = flat(ads=[SET]), flat("p_b", VLAN, [SET2])
    assert photo_pairs([replace(a, photos=()), replace(b, photos=())]) == [("p_a", "p_b")]
    assert compare(a, b) == (UNSURE, "same facts, other photos")
    assert compare(replace(a, **HIDDEN), replace(b, **HIDDEN)) == (UNSURE, "same facts, other photos")
    assert compare(a, replace(b, photos=(tuple(reencoded(SET)[:8] + SET2[:10]),))) == (UNSURE, "same facts, other photos"), "8 of 18: the building's"
    assert compare(a, replace(b, photos=(tuple(reencoded(SET)[:9] + SET2[:9]),))) == (SAME, "photos")
    assert compare(a, replace(b, photos=(tuple(SET2[:1]),))) == (SAME, "same facts, one ad a portal"), "an alert mail has one photo"
    assert compare(a, replace(b, photos=(), unread=True)) == (UNSURE, "same facts, one ad a portal"), "not before they are read"
    assert compare(replace(a, unread=True), replace(b, photos=(tuple(reencoded(SET)),))) == (SAME, "photos"), "what is read may do"


def test_a_new_building_has_several_flats_of_one_price_and_size():
    # One price and one size twice in one building, the bathrooms alone differ, most photos the same.
    a, b = flat(ads=[SET], new_build=True), flat("p_b", VLAN, [reencoded(SET)])
    assert compare(replace(a, photos=()), replace(b, photos=())) == (UNSURE, "same address, no box")
    assert photo_pairs([a, b]) == [("p_a", "p_b")]
    assert compare(a, b) == (SAME, "same facts, one ad a portal")
    assert compare(a, replace(b, photos=(tuple(reencoded(SET)[:12] + SET2[:6]),))) == (UNSURE, "same address, no box"), "a part of the set"
    assert compare(a, replace(b, portals=WEB)) == (UNSURE, "same address, no box")
    assert compare(a, replace(b, price=323_000)) == (UNSURE, "same address, no box"), "photos never join a new build: the facts must"
    hidden = replace(a, **HIDDEN), replace(b, **HIDDEN)
    assert compare(*hidden) == (UNSURE, "same facts, one ad a portal"), "new builds ask"
    assert compare(hidden[0], replace(hidden[1], photos=(tuple(SET2),))) == (UNSURE, "same facts, other photos"), "to the digit, and other photos: his to weigh"
    assert compare(hidden[0], replace(hidden[1], photos=())) == (DIFFERENT, ""), "not before they are read"


def test_two_buildings_of_one_project_are_two_whatever_their_renders():
    # Two numbers of one street: one price, one size, one energy use and one set of renders in both.
    a = flat(ads=[SET], new_build=True, key="1140|chemin du modele|14|", postcode="1140")
    b = flat("p_b", VLAN, [reencoded(SET)], new_build=True, key="1140|chemin du modele|22|", postcode="1140")
    assert compare(a, b) == (UNSURE, "same facts, different address")
    assert compare(a, replace(b, key="1140|boulevard de l exemple|14|"))[0] == UNSURE


@pytest.mark.parametrize("over", [dict(price=323_000), dict(living_m2=91), dict(bedrooms=None), dict(price=None)])
def test_to_the_digit(over):
    assert compare(flat(), flat("p_b", VLAN, **over))[0] == UNSURE


def test_two_boxes_are_two_flats_whatever_the_facts():
    a, b = flat(key="2800|modelstraat|18|102"), flat("p_b", VLAN, key="2800|modelstraat|18|103")
    assert compare(a, b) == (DIFFERENT, "different address")


def test_an_address_hidden_asks_more_of_the_facts():
    hidden = flat("p_b", VLAN, **HIDDEN)
    assert compare(flat(), replace(hidden, kwh=frozenset())) == (DIFFERENT, ""), "without an energy figure the other facts can coincide by chance"
    assert compare(flat(), replace(hidden, new_build=True)) == (DIFFERENT, ""), "the flats of a project repeat each other"
    assert compare(flat(), replace(hidden, postcode="1030")) == (DIFFERENT, ""), "chance across postcodes"


def test_two_known_addresses_with_the_same_facts_are_his_question_and_one_home_by_their_photos():
    # 35 and 53: one house, its number typed the wrong way round.
    a, b = flat(key="2812|modelsesteenweg|35|", postcode="2812"), flat("p_b", VLAN, key="2812|modelsesteenweg|53|", postcode="2812", lat=51.022, lon=4.516)
    assert compare(a, b) == (UNSURE, "same facts, different address")
    assert photo_pairs([a, b]) == [("p_a", "p_b")]
    assert compare(replace(a, photos=(tuple(SET),)), replace(b, photos=(tuple(reencoded(SET)),))) == (SAME, "photos")
    assert compare(a, replace(b, portals=WEB)) == (DIFFERENT, "different address")


def test_three_portals_are_one_home_and_a_second_ad_on_one_of_them_makes_the_group_a_question():
    three = [flat(), flat("p_b", VLAN, slot=1), flat("p_c", SCOOP, slot=2)]
    assert [(m.source, m.into) for m in plan(three, {}, {"p_a": 1, "p_b": 2, "p_c": 3}).merges] == [("p_b", "p_a"), ("p_c", "p_a")]
    twins = plan([*three, flat("p_d", VLAN, slot=3)], {}, {})
    assert twins.merges == [] and twins.candidates == [], "the load asked about each as it came"
    twins = plan([replace(h, slot=0, **HIDDEN) for h in (*three, flat("p_d", VLAN))], {}, {})
    assert twins.merges == [] and {c.reason for c in twins.candidates} == {"same facts, one ad a portal, in a group that is not settled"}


def test_of_twin_flats_the_photos_say_which_two_ads_are_one():
    # Two flats of one building: one certificate, one price, one size and one energy use, each on two portals, all but one or two photos the same.
    one, two = prints(8, seed=41), prints(8, seed=42)
    a1, a2 = flat("p_a1", ads=[one], brussels=PEB), flat("p_a2", ads=[two], brussels=PEB, slot=1)
    b1, b2 = flat("p_b1", VLAN, [reencoded(one[:7]) + prints(1, seed=43)], slot=2), flat("p_b2", VLAN, [reencoded(two[:6]) + prints(1, seed=44)], slot=3)
    made = plan([a1, a2, b1, b2], {}, {"p_a1": 1, "p_a2": 2, "p_b1": 3, "p_b2": 4})
    assert [(m.source, m.into, m.rule) for m in made.merges] == [("p_b1", "p_a1", "photos"), ("p_b2", "p_a2", "photos")]
    rooms = plan([replace(h, living_m2=20) for h in (a1, a2, b1, b2)], {}, {})
    assert rooms.merges == [], "rooms share the photos of their building"


@pytest.mark.parametrize("a, b, one", [(dict(living_m2=None), {}, True), (dict(price=None), {}, True), (dict(price=None), dict(living_m2=85), False),
                                       (dict(living_m2=None), dict(price=327_000), False), (dict(living_m2=None, **HIDDEN), HIDDEN, True),
                                       (dict(living_m2=None, kwh=frozenset(), **HIDDEN), HIDDEN, False), (dict(living_m2=None, price=None), {}, False)])
def test_an_ad_that_leaves_one_fact_out_is_left_to_the_photos(a, b, one):
    # One number on a square with two names, French and Dutch: one price, one energy use, no living area, every photo the same.
    x, y = flat(ads=[SET], **a), flat("p_b", ads=[reencoded(SET)], **b)
    assert (compare(x, y) == (SAME, "photos")) is one


def test_one_number_on_a_street_with_two_names_is_one_home_by_its_facts():
    a, b = flat(key="1030|avenue de l exemple|58|"), flat("p_b", VLAN, key="1030|voorbeeldlaan|58|")
    assert compare(a, b) == (SAME, "same facts, one ad a portal")
    assert compare(a, replace(b, lat=50.857)) == (UNSURE, "same facts, different address"), "111 m on: his question"


def test_one_flat_on_two_portals_with_an_old_ad_only_one_of_them_looks_like_is_not_left_without_a_word():
    # Most photos the same on two portals; the older, dearer ad has all of one's and most of the other's.
    ten = prints(10, seed=51)
    a, b = flat(ads=[ten], **HIDDEN), flat("p_b", VLAN, [reencoded(ten[:8]) + prints(2, seed=52)], **HIDDEN)
    old = flat("p_old", frozenset(), [reencoded(ten, seed=5)], price=347_000, **HIDDEN)
    made = plan([a, b, old], {}, {})
    assert made.merges == [] and [(c.a, c.b, c.reason) for c in made.candidates] == [("p_a", "p_b", "same facts, one ad a portal, in a group that is not settled")]


def test_two_homes_he_answered_on_that_are_one_by_their_facts_are_his_question():
    a, b = flat(ads=[SET], **HIDDEN), flat("p_b", VLAN, [reencoded(SET)], **HIDDEN)
    made = plan([a, b], {"p_a": 1, "p_b": 1}, {})
    assert made.merges == [] and [c.reason for c in made.candidates] == ["photos, and you answered on both"]


def test_what_he_said_stands_over_the_facts():
    made = plan([flat(), flat("p_b", VLAN)], {}, {}, decided={("p_a", "p_b"): "different"})
    assert made.merges == [] and made.candidates == []


# ---------------------------------------------------------------- a new ad

def test_a_new_ad_with_the_facts_of_one_home_waits_for_its_photos():
    # The step after the load reads them, and joins or asks; what the load joins is joined for good.
    placed = place(flat("p_new", VLAN, **HIDDEN), [flat(), flat("p_x", SCOOP, price=397_000)])
    assert placed.home is None and placed.candidates == []
    placed = place(flat("p_new", VLAN, brussels=PEB, **HIDDEN), [flat(brussels=PEB, kwh=frozenset())])
    assert placed.home is None and placed.candidates == []
    placed = place(flat("p_new", VLAN), [flat()])
    assert (placed.home, placed.slot, [c.reason for c in placed.candidates]) == (None, 1, ["same address, no box"]), "of two slots `plan` asks nothing"


def test_a_new_ad_with_the_facts_of_two_homes_one_portal_shows_is_a_question_about_both():
    placed = place(flat("p_new", VLAN), [flat(), flat("p_b", slot=1)])
    assert placed.home is None and sorted(c.a for c in placed.candidates) == ["p_a", "p_b"]


def test_two_ads_of_one_portal_in_one_collect_are_two_homes():
    def of(source, n):
        return dict(source=source, source_id=n, key=f"{source}:{n}", url=f"https://x/{n}", detail="full", status="for_sale", price=322_000, type="apartment",
                    postcode="1070", street=None, number=None, box=None, lat=None, lon=None, bedrooms=2, living_m2=90, epc_kwh=152, photos=[])
    known = load.Known(homes=[flat(**HIDDEN)], into={"p_a": None})
    made = load.plan({"listings": [of("site-b", "1"), of("site-b", "2")]}, known, T0)
    assert made.joined == 0 and made.new_homes == 2
    assert [c for b in made.batches for c in b.get("candidates", [])] == []


@pytest.fixture
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)          # the run keeps its state in out/


@pytest.mark.parametrize("shown, joined", [(range(12), True), (range(200, 214), False)])
def test_the_run_reads_both_ads_whole_and_joins_or_asks(in_tmp, shown, joined):
    # One set is one home. Fourteen photos that are none of the other's twelve make it a question, and only when every one was read.
    web, p1 = ad_photos("site-a", "1", list(range(12)), as_jpeg)
    vlan, p2 = ad_photos("site-b", "V1", list(shown), as_padded)
    facts = dict(postcode="1070", street=None, number=None, lat=None, lon=None, type="apartment", bedrooms=2, living_m2=90, price=322000)
    w = Upkeep([home(home_id=i, listings=[listing(source=s, source_id=i[2:], photos=u, epc_kwh=152, **facts)], **facts)
                for i, s, u in (("p_web", "site-a", web), ("p_vlan", "site-b", vlan))])
    seen = photo_server(w, {**p1, **p2})
    through(w, DEDUPE, budget="60")
    code, said = w.call(["dedupe", "--run"])
    assert code == 0, said
    assert sorted(seen) == sorted([*web, *vlan]), "both whole"
    assert len([m for b in w.site.ingests() for m in b.get("merges", [])]) == (1 if joined else 0)
    assert [c["reason"] for b in w.site.ingests() for c in b.get("candidates", [])] == ([] if joined else ["same facts, other photos"])


def test_a_question_that_waits_for_photos_alone_is_not_his_yet_and_ends_when_the_facts_part():
    a, b = row("p_a", street=None, number=None, box=None), row("p_b", street=None, number=None, box=None)
    facts = dict(street=None, number=None, box=None, lat=None, lon=None, price=322_000, living_m2=90, bedrooms=2, type="apartment")
    world = got([dict(h, **facts) for h in (a, b)], [ad("site-a:1", "p_a", source="site-a", epc_kwh=152, **facts), ad("site-b:1", "p_b", source="site-b", epc_kwh=152, **facts)])
    world["unread"] = {"p_b"}
    made = dedupe.planned(world)[1]
    assert [c.reason for c in made.candidates] == ["same facts, one ad a portal"] and dedupe.new_pairs(made, world) == []
    world["unread"] = set()
    assert [m.rule for m in dedupe.planned(world)[1].merges] == ["same facts, one ad a portal"]
    # Asked once, and an ad of one says another price, size and energy use since: it leaves his stack.
    for reason in ("same facts, one ad a portal", "same facts, other photos"):
        world["candidates"] = [{"a": "p_a", "b": "p_b", "reason": reason, "decided": None}]
        assert dedupe.settled_rows(world) == [], reason
        apart = {**world, "listings": [world["listings"][0], dict(world["listings"][1], price=247_000, epc_kwh=480)], "properties": [world["properties"][0], dict(world["properties"][1], price=247_000, living_m2=65)]}
        assert dedupe.settled_rows(apart) == [{"a": "p_a", "b": "p_b", "rule": "facts no longer the same"}]


def test_by_hand_nothing_is_printed_so_the_facts_alone_only_ask(in_tmp):
    web, p1 = ad_photos("site-a", "1", list(range(12)), as_jpeg)
    vlan, p2 = ad_photos("site-b", "V1", list(range(12)), as_padded)
    facts = dict(postcode="1070", street=None, number=None, lat=None, lon=None, type="apartment", bedrooms=2, living_m2=90, price=322000)
    w = Upkeep([home(home_id=i, listings=[listing(source=s, source_id=i[2:], photos=u, epc_kwh=152, **facts)], **facts)
                for i, s, u in (("p_web", "site-a", web), ("p_vlan", "site-b", vlan))])
    made = by_hand(w)[2]
    assert made.merges == [] and [c.reason for c in made.candidates] == ["same facts, one ad a portal"]
    w.site.prints = {u: {"print": photos.photo_print(b)} for u, b in {**p1, **p2}.items()}
    assert [m.rule for m in by_hand(w)[2].merges] == ["photos"]


# ---------------------------------------------------------------- one thing else, all the rest the same

@pytest.mark.parametrize("over", [dict(price=272_000), dict(bedrooms=1), dict(bedrooms=3), dict(portals=WEB, type="house")])
def test_a_price_cut_a_room_counted_or_not_and_a_type_leave_it_to_the_photos(over):
    a, b = flat(ads=[SET]), flat("p_b", ads=[reencoded(SET)], **{"portals": VLAN, **over})
    assert compare(a, b) == (SAME, "photos")
    assert photo_pairs([a, b]) == [("p_a", "p_b")], "so they are read"
    assert compare(a, replace(b, photos=(tuple(SET2),)))[0] != SAME


@pytest.mark.parametrize("over", [dict(price=237_000), dict(bedrooms=4), dict(price=272_000, living_m2=89), dict(price=272_000, kwh=frozenset()),
                                  dict(bedrooms=1, price=321_000)])
def test_one_thing_only_and_not_far(over):
    assert compare(flat(ads=[SET]), flat("p_b", VLAN, [reencoded(SET)], **over))[0] != SAME


def test_one_portal_that_shows_both_at_two_prices_asks():
    # Two studios of one size at two prices, one set of renders, no ad of theirs calling them new.
    a, b = flat(ads=[SET], kwh=frozenset({70})), flat("p_b", ads=[reencoded(SET)], kwh=frozenset({70}), price=327_000)
    assert compare(a, b) == (UNSURE, "same address, no box")
    assert compare(replace(a, **HIDDEN), replace(b, **HIDDEN)) == (UNSURE, "one set of photos, two prices")
    assert compare(a, replace(b, portals=VLAN)) == (SAME, "photos"), "on two portals one of them is behind"
    assert compare(replace(a, brussels=PEB), replace(b, brussels=PEB)) == (SAME, "photos"), "one certificate: an old post left standing"


def test_rooms_of_a_student_building_are_shown_with_one_set_of_photos():
    a, b = flat(ads=[SET], living_m2=16), flat("p_b", ads=[reencoded(SET)], living_m2=16)
    assert compare(a, b) == (UNSURE, "same address, no box")
    assert compare(a, replace(b, portals=VLAN)) == (UNSURE, "same address, no box"), "nor do the facts say one: two boxes of one building"
    assert compare(replace(a, living_m2=65), replace(b, living_m2=65)) == (SAME, "photos")
    assert compare(replace(a, living_m2=26), replace(b, living_m2=26, portals=VLAN, photos=())) == (SAME, "same facts, one ad a portal")


def test_two_studios_one_portal_shows_at_once_are_a_question_and_a_flat_posted_twice_is_not():
    # A building's studios sold one by one, two of them on one portal: one price, one size, one energy use, one set.
    a, b = flat(ads=[SET], living_m2=31), flat("p_b", ads=[reencoded(SET)], living_m2=31)
    assert compare(a, b) == (UNSURE, "same address, no box")
    assert compare(a, replace(b, portals=VLAN)) == (SAME, "photos"), "one on each of two portals is one studio"
    assert compare(replace(a, living_m2=40), replace(b, living_m2=40)) == (SAME, "photos"), "a flat posted twice on every portal"
    assert compare(replace(a, brussels=PEB), replace(b, brussels=PEB)) == (UNSURE, "same address, no box"), "a building's studios are given one certificate"
    boxed = dict(key="1070|avenue du modele|200|12")
    assert compare(replace(a, **boxed), replace(b, **boxed)) == (SAME, "address")


def test_one_set_of_photos_with_two_energy_uses_is_his_question():
    # Flats can share a price, size and photos. Conflicting energy figures need a person's review.
    a, b = flat(ads=[SET]), flat("p_b", VLAN, [reencoded(SET)], kwh=frozenset({271}))
    assert compare(a, b) == (UNSURE, "one set of photos, another energy use")
    assert photo_pairs([a, b]) == [("p_a", "p_b")]
    assert compare(a, replace(b, photos=(tuple(SET2),))) == (DIFFERENT, "another energy use")
    assert compare(replace(a, **HIDDEN), replace(b, **HIDDEN)) == (DIFFERENT, "")


# ---------------------------------------------------------------- one address under two postcodes

def test_one_flat_posted_under_two_postcodes_is_one_home():
    # A street that two postcodes share; agencies post in both to be found in both.
    a, b = flat(key="2800|modelsesteenweg|37|2", postcode="2800", portals=WEB | SCOOP), flat("p_b", WEB | VLAN, key="2801|modelsesteenweg|37|2", postcode="2801")
    assert compare(a, b) == (SAME, "address")
    assert compare(a, replace(b, kwh=frozenset({300})))[0] != SAME, "unless a fact says two"
    assert compare(a, replace(b, lat=51.06, lon=4.425)) == (DIFFERENT, "different address")
    assert compare(replace(a, key="2800|modelsesteenweg|37|"), replace(b, key="2801|modelsesteenweg|37|")) == (UNSURE, "same street and number, another postcode")
    assert compare(replace(a, key="2800|modelsesteenweg|37|", portals=WEB), replace(b, key="2801|modelsesteenweg|37|", portals=VLAN)) == (SAME, "same facts, one ad a portal")


def test_an_address_hidden_in_two_postcodes_with_no_energy_use_is_left_to_the_photos():
    # One price and one size in three postcodes: one agency, one day, one text.
    a, b = flat(ads=[SET], **HIDDEN, kwh=frozenset()), flat("p_b", ads=[reencoded(SET)], **HIDDEN, kwh=frozenset(), postcode="1081")
    assert compare(a, b) == (SAME, "photos") and photo_pairs([a, b]) == [("p_a", "p_b")]
    assert compare(a, replace(b, price=357_000)) == (DIFFERENT, "")
    assert compare(a, replace(b, kwh=frozenset({152}))) == (DIFFERENT, "")


# ---------------------------------------------------------------- the Brussels certificate

def test_a_brussels_certificate_is_21_digits():
    assert brussels_certificate("20250312-0000123456-01-0") == "202503120000123456010"
    for none in ("20240815-0001234567-RES-1", "In aanvraag", None, "20250312-0000000000-01-0", "2025031200001234560101"):
        assert brussels_certificate(none) is None


def test_one_brussels_certificate_with_one_homes_facts_is_one_home_unless_a_portal_shows_both():
    a, b = flat(brussels=PEB, **HIDDEN), flat("p_b", WEB, brussels=PEB, **HIDDEN)
    a = replace(a, portals=frozenset())          # posted again: the old ad is gone
    assert compare(a, b) == (SAME, "same Brussels certificate")
    # Two flats of one size under one certificate, at two prices 3 % apart.
    assert compare(a, replace(b, price=312_000)) == (UNSURE, "same Brussels certificate")
    assert compare(flat(brussels=PEB), flat("p_b", VLAN, brussels=PEB, price=312_000)) == (UNSURE, "same Brussels certificate")
    assert compare(replace(a, photos=(tuple(SET),)), replace(b, price=296_000, photos=(tuple(reencoded(SET)),))) == (SAME, "photos")
    # Two flats one after the other on one portal, their certificate copied: the photos are asked, and answer under half.
    x, y = replace(a, photos=(tuple(SET),)), replace(b, photos=(tuple(SET2),))
    assert photo_pairs([a, b]) == [("p_a", "p_b")] and compare(x, y) == (UNSURE, "same Brussels certificate")
    assert compare(replace(a, unread=True), b) == (UNSURE, "same Brussels certificate")
    # The ad without its box, back with it and 20 % cheaper: not settled as another flat of the building.
    at = dict(key="1070|avenue du modele|200|", brussels=PEB)
    assert compare(flat(portals=frozenset(), **at), flat("p_b", price=262_000, **{**at, "key": "1070|avenue du modele|200|2"})) == (UNSURE, "same Brussels certificate")
    a = replace(a, portals=WEB)
    # One certificate, one price, one size on three ads of one portal; the owner said two homes.
    assert compare(a, replace(b, portals=WEB)) == (UNSURE, "same Brussels certificate")
    assert compare(a, replace(b, living_m2=75)) == (DIFFERENT, ""), "it is copied from flat to flat"
    assert compare(a, replace(b, brussels=OTHER_PEB)) == (DIFFERENT, ""), "and renewed: another one says nothing"
    assert compare(replace(a, **dict(key="1070|avenue du modele|200|1")), replace(b, key="1070|avenue du modele|200|2"))[0] == DIFFERENT


def test_a_brussels_certificate_makes_other_bedrooms_a_question():
    a, b = flat(brussels=PEB), flat("p_b", VLAN, brussels=PEB, bedrooms=1)
    assert compare(a, b) == (UNSURE, "same Brussels certificate")
    assert compare(a, replace(b, brussels=OTHER_PEB)) == (DIFFERENT, "other bedrooms")


# ---------------------------------------------------------------- what he reads

def test_every_question_the_rules_ask_has_its_sentence_on_the_page_that_asks_it():
    page = (Path(__file__).resolve().parent.parent / "site/worker/pages/same.ts").read_text(encoding="utf-8")
    asked = [*identity.PHOTO_QUESTIONS, identity.OTHER_POSTCODE, identity.ONE_CERTIFICATE, identity.OTHER_FACTS, identity.ONE_EACH_ELSEWHERE,
             identity.BRUSSELS, identity.TWO_PRICES, identity.TWO_ENERGIES, identity.PHOTOS_ELSEWHERE, identity.SAME_FACTS]
    assert [r for r in asked if f"'{r}': '" not in page] == []


# ---------------------------------------------------------------- a new building

def test_a_building_is_new_for_every_flat_in_it():
    assert new_buildings([("1030|boulevard de l exemple|6|", True), ("1030|boulevard de l exemple|8|", False), (None, True)]) == {("boulevard de l exemple", "6")}
    where = dict(street="Boulevard de l'Exemple", number="6", box=None)
    ads = [ad("site-b:1", "p_a", source="site-b", **where), ad("site-a:1", "p_b", source="site-a", build_year=2026, **where),
           ad("site-b:2", "p_c", source="site-b", **dict(where, number="8"))]
    _, homes = dedupe.homes_of(got([row("p_a", **where), row("p_b", **where), row("p_c", **dict(where, number="8"))], ads))
    assert {h.id: h.new_build for h in homes} == {"p_a": True, "p_b": True, "p_c": False}
    assert {h.id: set(h.portals) for h in homes} == {"p_a": {"site-b"}, "p_b": {"site-a"}, "p_c": {"site-b"}}


def test_a_home_one_portal_shows_at_two_prices_pulls_nothing_in():
    # One portal's two flats were one home; two others have each of them by itself.
    where = dict(street="Boulevard de l'Exemple", number="6", box=None)
    def one(home_id, price, m2, *ads):
        facts = dict(price=price, living_m2=m2, bedrooms=1, type="apartment")
        return row(home_id, **where, **facts), [ad(k, home_id, source=k.split(":")[0], epc_kwh=75, **where, **{**facts, "price": p}) for k, p in ads]
    made = [one("p_mixed", 337_000, 75, ("site-b:1", 337_000), ("site-b:2", 333_000)),
            one("p_a", 337_000, 75, ("site-c:1", 337_000)), one("p_b", 337_000, 75, ("site-a:1", 337_000)),
            one("p_c", 333_000, 74, ("site-c:2", 333_000)), one("p_d", 333_000, 74, ("site-a:2", 333_000))]
    world = got([h for h, _ in made], [a for _, ads in made for a in ads])
    assert {(m.source, m.into) for m in dedupe.planned(world)[1].merges} == {("p_b", "p_a"), ("p_d", "p_c")}
    mixed = {h.id: h for h in dedupe.homes_of(world)[1]}["p_mixed"]
    assert mixed.price is None and mixed.two_prices
    like = replace(mixed, id="p_x", price=427_000, two_prices=False, portals=SCOOP, new_build=False, photos=(tuple(reencoded(SET)),))
    assert compare(replace(mixed, new_build=False, photos=(tuple(SET),)), like) == (UNSURE, "same address, no box"), "no price is not any price"


# ---------------------------------------------------------------- an address misread, with the same facts and photos

def test_a_misread_address_does_not_part_two_homes_with_the_same_facts_and_photos():
    # What would have caught, with the reader still wrong, two homes made of one flat.
    facts = dict(price=264_750, living_m2=67, bedrooms=1, kwh=frozenset({167}), postcode="2800", lat=51.02, lon=4.46)
    wrong = flat("p_a", SCOOP, [SET], key="2800|modelstraat 7 bus|204|", **facts)
    right = flat("p_b", WEB, [reencoded(SET)], key="2800|modelstraat|7|204", **facts)
    assert compare(wrong, right) == (SAME, "photos")
    assert compare(replace(wrong, photos=()), replace(right, photos=())) == (UNSURE, "same facts, different address"), "and photos are read of it"
    assert photo_pairs([wrong, right]) == [("p_a", "p_b")]
