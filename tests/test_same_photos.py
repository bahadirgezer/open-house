"""One set of photos: where no address settles a pair, the ads' photos may (house/identity.py). An
agency uploads one set of pictures to every portal and each re-encodes them; a print
(house/photos.py) stays the same through that, and the run prints the photos of the pairs only
photos can settle (house/dedupe.py, house/upkeep.py). The cases are the kinds there are among real
ads: a home on two portals, the same home posted again, two studios sharing the building's
photos, a new build's renders, two flats sold with one photo set."""

import random
import re
from pathlib import Path

import httpx
import pytest

from house import dedupe, photos, upkeep
from house.identity import (DIFFERENT, NEW_FROM, NEW_SAID, PHOTO_BITS, SAME, Home, compare, newly_built, no_set_possible, one_set_of_photos, photo_pairs,
                            plan, shared_pictures)
from house.site import Site
from tests.fake_site import FakeSite
from tests.homes import DAY, T0, home, listing
from tests.pictures import as_jpeg, as_padded, plan as floor_plan, room, small
from tests.test_photos import Clock
from tests.test_run import RUN_ID
from tests.test_upkeep import DEDUPE, Upkeep, steps_of, through


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)          # the run keeps its state in out/


def distance(a: str, b: str) -> int:
    return (int(a, 16) ^ int(b, 16)).bit_count()


# ---------------------------------------------------------------- the print

def test_one_picture_as_each_portal_serves_it_has_nearly_one_print():
    for n in range(10):
        made = [photos.photo_print(serve(room(n))) for serve in (as_jpeg, as_padded, small)]
        assert max(distance(a, b) for a in made for b in made) <= PHOTO_BITS, n


def test_another_picture_is_far_from_it():
    made = [photos.photo_print(as_jpeg(room(n))) for n in range(10)]
    assert min(distance(a, b) for i, a in enumerate(made) for b in made[i + 1:]) > 2 * PHOTO_BITS


def test_a_floor_plan_on_a_dark_ground_padded_white_is_cut_twice(monkeypatch):
    jpeg, padded = as_jpeg(floor_plan(0)), as_padded(floor_plan(0))
    assert distance(photos.photo_print(jpeg), photos.photo_print(padded)) <= PHOTO_BITS
    once, cut = photos._trimmed, []
    monkeypatch.setattr(photos, "_trimmed", lambda g: (cut.append(1), once(g) if len(cut) == 1 else g)[1])
    assert distance(photos.photo_print(jpeg), photos.photo_print(padded)) > PHOTO_BITS, "the white pad alone is not enough"


def test_bytes_that_are_not_a_picture_are_said_so():
    with pytest.raises(ValueError, match="not a picture that can be read"):
        photos.photo_print(b"\xff\xd8\xff\xe0" + b"j" * 100)


def served(pictures: dict, seen: list | None = None, status: dict | None = None):
    """A photo server: each URL its picture's bytes, or the status it is given."""
    def handler(request):
        url = str(request.url)
        if seen is not None:
            seen.append(url)
        if url in (status or {}):
            return httpx.Response(status[url], text="no")
        if url not in pictures:
            return httpx.Response(404, text="not here")
        return httpx.Response(200, content=pictures[url], headers={"content-type": "image/webp" if url.endswith(".webp") else "image/jpeg"})
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_each_photo_is_printed_or_said_not_to_be_one_and_a_photo_not_served_now_waits():
    urls = {f"https://img.test/{n}.jpg": as_jpeg(room(n)) for n in range(3)}
    urls["https://img.test/junk.jpg"] = b"\xff\xd8junk"
    rows, left = photos.print_photos([*urls, "https://img.test/gone.jpg", "https://img.test/busy.jpg", "http://img.test/plain.jpg"],
                                     client=served(urls, status={"https://img.test/busy.jpg": 503}), sleep=lambda s: None)
    by = {r["url"]: r for r in rows}
    assert all(by[f"https://img.test/{n}.jpg"]["print"] == photos.photo_print(urls[f"https://img.test/{n}.jpg"]) for n in range(3))
    assert by["https://img.test/junk.jpg"]["error"].startswith("not a picture that can be read")
    assert by["https://img.test/gone.jpg"] == {"url": "https://img.test/gone.jpg", "error": "HTTP 404"}
    assert by["http://img.test/plain.jpg"] == {"url": "http://img.test/plain.jpg", "error": "not https"}
    assert "https://img.test/busy.jpg" not in by and left == 1, "a server's error now is asked again another time"


def test_hosts_take_turns_one_request_a_second_each_and_no_more_is_asked_once_the_time_is_spent():
    pictures = {f"https://{h}.test/{n}.jpg": as_jpeg(room(n)) for h in ("a", "b") for n in range(4)}
    clock, seen = Clock(), []
    rows, left = photos.print_photos(list(pictures), client=served(pictures, seen), sleep=clock.sleep, clock=clock, budget=2.5)
    assert seen == ["https://a.test/0.jpg", "https://b.test/0.jpg", "https://a.test/1.jpg", "https://b.test/1.jpg",
                    "https://a.test/2.jpg", "https://b.test/2.jpg"], "a pause for one host is a request to the other"
    assert clock.slept == [1.0, 1.0] and len(rows) == 6 and left == 2


def test_a_host_that_cannot_serve_five_photos_in_a_row_is_not_asked_again_in_that_pass():
    urls = [f"https://down.test/{n}.jpg" for n in range(8)]
    seen = []
    rows, left = photos.print_photos(urls, client=served({}, seen, status={u: 503 for u in urls}), sleep=lambda s: None)
    assert rows == [] and len(seen) == photos.UNANSWERED and left == 8


# ---------------------------------------------------------------- the rule

def prints(n: int, seed: int) -> list[int]:
    rnd = random.Random(seed)
    return [rnd.getrandbits(128) for _ in range(n)]


def reencoded(ps: list[int], seed: int = 0, bits: int = 4) -> list[int]:
    """The same pictures as another portal serves them: a few bits of each print turned."""
    rnd = random.Random(seed)
    return [p ^ sum(1 << b for b in rnd.sample(range(128), bits)) for p in ps]


def hidden(home_id: str, ads=(), **over) -> Home:
    """A flat in Anderlecht whose ad hides its address: no street, no number, no pin."""
    facts = dict(id=home_id, postcode="1070", type="apartment", bedrooms=2, living_m2=90, price=322_000, photos=tuple(tuple(a) for a in ads))
    return Home(**{**facts, **over})


SET = prints(18, seed=1)


def test_two_ads_without_an_address_that_show_one_set_of_photos_are_one_home():
    assert compare(hidden("p_a", [SET]), hidden("p_b", [reencoded(SET)])) == (SAME, "photos")


def test_the_same_home_posted_again_in_another_order_with_a_photo_more_is_one_home():
    again = reencoded(SET)[::-1] + prints(1, seed=2)
    assert compare(hidden("p_a", [SET]), hidden("p_b", [again])) == (SAME, "photos")


def test_two_studios_that_share_the_buildings_photos_are_two_homes():
    common = prints(5, seed=3)
    a, b = common + prints(13, seed=4), reencoded(common) + prints(13, seed=5)
    assert shared_pictures(a, b) == 5
    assert compare(hidden("p_a", [a]), hidden("p_b", [b])) == (DIFFERENT, "")


def test_fewer_than_four_pictures_shared_are_no_set_however_few_the_ad_has():
    assert not one_set_of_photos(SET[:3], reencoded(SET[:3]))
    assert one_set_of_photos(SET[:4], reencoded(SET[:4]))


def test_at_least_nine_in_ten_of_the_smaller_ads_photos_must_be_in_the_other():
    assert one_set_of_photos(SET[:10], reencoded(SET[:9]) + prints(1, seed=6))
    assert not one_set_of_photos(SET[:10], reencoded(SET[:8]) + prints(2, seed=6))


def test_a_picture_is_paired_once():
    assert shared_pictures([SET[0]] * 5, [SET[0]]) == 1


@pytest.mark.parametrize("year, condition", [(2026, None), (2025, None), (None, "FIRST_TIME_USED"), (None, "Nieuwbouw"), (None, "Nieuw pand"), (2028, "Normaal"), ("2027", None)])
def test_a_new_build_is_left_alone_its_flats_share_the_projects_renders(year, condition):
    assert newly_built(year, condition)
    assert compare(hidden("p_a", [SET], new_build=True), hidden("p_b", [reencoded(SET)])) == (DIFFERENT, "")


def test_an_older_home_or_one_in_another_state_is_no_new_build():
    assert not any(newly_built(y, c) for y, c in [(2024, "AS_NEW"), (1930, "GOOD"), (2012, "Uitstekend"), (1972, "Volledig gerenoveerd"), (None, None), ("", ""), (True, None)])


def test_the_sites_health_page_knows_a_new_build_by_the_same_words():
    """Its report of homes alike in every fact leaves the flats of one project out, by a list of its own in SQL."""
    sql = (Path(__file__).parents[1] / "site/worker/store.ts").read_text(encoding="utf-8")
    (year, said), = re.findall(r"build_year'\) AS INTEGER\) >= (\d+) OR json_extract\(n\.data, '\$\.condition'\) IN \(([^)]*)\)", sql)
    assert int(year) == NEW_FROM and set(re.findall(r"'([^']+)'", said)) == NEW_SAID


def test_another_energy_use_says_two_flats_sold_with_one_photo_set():
    a, b = hidden("p_a", [SET], kwh=frozenset({1000})), hidden("p_b", [reencoded(SET)], kwh=frozenset({420}))
    assert compare(a, b) == (DIFFERENT, "")
    assert compare(a, hidden("p_c", [reencoded(SET)], kwh=frozenset({1000, 950}))) == (SAME, "photos"), "one energy use in common"
    assert compare(a, hidden("p_d", [reencoded(SET)])) == (SAME, "photos"), "one side states none"


def test_another_certificate_says_two_homes():
    one, two = "202103120001234567RES1", "202103120001234577RES1"
    a = hidden("p_a", [SET], certificates=frozenset({one}))
    assert compare(a, hidden("p_b", [reencoded(SET)], certificates=frozenset({two}))) == (DIFFERENT, "")


@pytest.mark.parametrize("over", [dict(postcode="1030", price=323_000), dict(postcode=None), dict(price=357_000), dict(bedrooms=3),
                                  dict(type="house"), dict(living_m2=None)])
def test_photos_are_not_asked_of_another_postcode_or_facts_that_do_not_agree(over):
    assert compare(hidden("p_a", [SET], postcode=None if over.get("postcode", 0) is None else "1070"),
                   hidden("p_b", [reencoded(SET)], **over)) == (DIFFERENT, "")


def test_pins_farther_apart_than_a_blurred_one_are_two_homes():
    near, far = dict(lat=50.8950, lon=4.3500), dict(lat=50.8990, lon=4.3500)        # 445 m
    assert compare(hidden("p_a", [SET], **near), hidden("p_b", [reencoded(SET)], **far)) == (DIFFERENT, "")


def test_two_known_addresses_are_never_one_home_by_their_photos():
    a = hidden("p_a", [SET], key="1070|rue du modele|12|")
    assert compare(a, hidden("p_b", [reencoded(SET)], key="1070|rue du modele|14|")) == (DIFFERENT, "different address")


def test_a_hidden_ad_with_the_photos_of_a_home_whose_address_is_known_is_that_home():
    assert compare(hidden("p_a", [SET], key="1070|rue du modele|12|"), hidden("p_b", [reencoded(SET)])) == (SAME, "photos")


def test_an_ad_whose_photos_are_not_all_printed_is_not_compared():
    assert compare(hidden("p_a", [SET]), hidden("p_b")) == (DIFFERENT, "")


def test_any_ad_of_a_home_may_show_its_set():
    other = prints(12, seed=7)
    assert compare(hidden("p_a", [other, SET]), hidden("p_b", [reencoded(SET)])) == (SAME, "photos")


def test_the_pairs_whose_photos_are_printed_are_those_only_photos_can_settle():
    homes = [hidden("p_a"), hidden("p_b"), hidden("p_c", postcode="1030", living_m2=91), hidden("p_d", price=497_000),
             hidden("p_e", new_build=True), hidden("p_f", key="1070|rue du modele|12|"), hidden("p_g", key="1070|rue du modele|14|")]
    assert photo_pairs(homes) == [("p_a", "p_b"), ("p_a", "p_f"), ("p_a", "p_g"), ("p_b", "p_f"), ("p_b", "p_g")]


# ---------------------------------------------------------------- the plan: whole groups, photos never make a question

def planned(homes, clicks=None, decided=None):
    return plan(homes, clicks or {}, {h.id: T0 + n for n, h in enumerate(homes)}, decided)


def test_a_home_posted_three_times_is_one_home_and_the_first_seen_stays():
    made = planned([hidden("p_a", [SET]), hidden("p_b", [reencoded(SET, 1)]), hidden("p_c", [reencoded(SET, 2)])])
    assert [(m.source, m.into, m.rule) for m in made.merges] == [("p_b", "p_a", "photos"), ("p_c", "p_a", "photos")]
    assert made.candidates == []


def test_a_group_photos_would_join_with_a_pair_in_doubt_is_left_as_it_was_and_asks_nothing():
    # b shares a's set and c's, but a and c share too little: no group, no question.
    a, c = SET[:10] + prints(8, seed=8), SET[:10] + prints(8, seed=9)
    made = planned([hidden("p_a", [a]), hidden("p_b", [reencoded(SET[:10])]), hidden("p_c", [c])])
    assert made.merges == [] and made.candidates == []


def test_photos_never_join_two_homes_he_answered_on_and_never_ask_him():
    made = planned([hidden("p_a", [SET]), hidden("p_b", [reencoded(SET)])], clicks={"p_a": 1, "p_b": 2})
    assert made.merges == [] and made.candidates == []


def test_photos_settle_a_question_of_one_place_and_add_none():
    # a, b and c are questions the rules ask (one place, flats); c has a's photos, b has none read.
    near = dict(lat=50.8950, lon=4.3500)
    without = planned([hidden("p_a", **near), hidden("p_b", **near), hidden("p_c", **near)])
    made = planned([hidden("p_a", [SET], **near), hidden("p_b", **near), hidden("p_c", [reencoded(SET)], **near)])
    assert [(q.a, q.b) for q in without.candidates] == [("p_a", "p_b"), ("p_a", "p_c"), ("p_b", "p_c")]
    assert [(m.source, m.into, m.rule) for m in made.merges] == [("p_c", "p_a", "photos")]
    assert [(q.a, q.b) for q in made.candidates] == [("p_a", "p_b")]


def test_what_he_said_stands_over_the_photos():
    made = planned([hidden("p_a", [SET]), hidden("p_b", [reencoded(SET)])], decided={("p_a", "p_b"): "different"})
    assert made.merges == []


# ---------------------------------------------------------------- the run prints, by hand only reads

def ad_photos(source: str, source_id: str, pictures: list[int], serve) -> tuple[list[str], dict]:
    ext = "webp" if serve is as_padded else "jpg"
    urls = [f"https://img.{source}.test/{source_id}/{n:02d}.{ext}" for n in range(len(pictures))]
    return urls, {u: serve(room(p)) for u, p in zip(urls, pictures)}


def hidden_home(home_id: str, source: str, urls: list[str], **over) -> dict:
    facts = dict(postcode="1070", street=None, number=None, lat=None, lon=None, type="apartment", bedrooms=2, living_m2=90, price=322000)
    return home(home_id=home_id, listings=[listing(source=source, source_id=home_id[2:], photos=urls, epc_kwh=None, **facts)], **{**facts, **over})


def one_home_on_two_portals():
    web_urls, web = ad_photos("site-a", "1", list(range(12)), as_jpeg)
    vlan_urls, vlan = ad_photos("site-b", "V1", list(range(12))[::-1], as_padded)
    return [hidden_home("p_web", "site-a", web_urls), hidden_home("p_vlan", "site-b", vlan_urls, first_seen=T0 - 5 * DAY)], {**web, **vlan}


def photo_server(w, pictures: dict) -> list:
    """The world's photo servers serve these pictures; returns the list of URLs asked for."""
    seen: list = []
    made = w.ctx

    def ctx(lines):
        c = made(lines)
        c.photo_client = served(pictures, seen)
        return c
    w.ctx = ctx
    return seen


def test_the_scheduled_run_prints_the_photos_stores_their_prints_and_joins_the_home_by_its_photos():
    homes, pictures = one_home_on_two_portals()
    w = Upkeep(homes)
    seen = photo_server(w, pictures)
    through(w, DEDUPE, budget="30")

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert w.site.homes["p_web"]["property"]["merged_into"] == "p_vlan", "the one seen first stays"
    assert sorted(seen) == sorted(pictures), "each photo fetched once"
    assert len(w.site.prints) == 24 and all("print" in p for p in w.site.prints.values())
    batches = [b for b in w.site.ingests() if b.get("prints")]
    assert batches and all(b["run"]["id"] == RUN_ID and len(b["prints"]) <= 50 for b in batches)
    assert [m["rule"] for b in w.site.ingests() for m in b.get("merges", [])] == ["photos"]
    line = steps_of(w)["dedupe"]["line"]
    assert "1 joined (1 by photos)" in line and "photos: 24 printed" in line, line


def test_a_photo_the_site_holds_a_print_of_is_not_fetched_again():
    homes, pictures = one_home_on_two_portals()
    w = Upkeep(homes)
    seen = photo_server(w, pictures)
    last = sorted(pictures)[-1]
    w.site.prints = {u: {"print": photos.photo_print(b)} for u, b in pictures.items() if u != last}
    through(w, DEDUPE, budget="30")

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert seen == [last]
    assert w.site.homes["p_web"]["property"]["merged_into"] == "p_vlan"


def by_hand(w):
    got, _ = dedupe.read(w.ctx([]))
    report, _ = dedupe.photos(w.ctx([]), got)
    rows, made, _ = dedupe.planned(got)
    return report, rows, made


def test_by_hand_nothing_is_printed_and_the_plan_is_made_on_the_prints_the_site_holds():
    homes, pictures = one_home_on_two_portals()
    w = Upkeep(homes)
    seen = photo_server(w, pictures)

    report, _, made = by_hand(w)
    assert seen == [] and made.merges == [] and (report["ads"], report["compared"], report["left"]) == (2, 0, 24)
    code, said = w.call(["dedupe"])
    assert code == 0 and "24 photos wait for the scheduled run to print them" in said, said

    w.site.prints = {u: {"print": photos.photo_print(b)} for u, b in pictures.items()}
    report, _, made = by_hand(w)
    assert seen == [] and report["compared"] == 2
    assert [(m.source, m.into, m.rule) for m in made.merges] == [("p_web", "p_vlan", "photos")]


def test_a_photo_the_site_holds_as_no_picture_counts_as_read_and_the_ad_is_compared_on_the_rest():
    homes, pictures = one_home_on_two_portals()
    w = Upkeep(homes)
    w.site.prints = {u: {"print": photos.photo_print(b)} for u, b in pictures.items()}
    w.site.prints["https://img.site-a.test/web/11.jpg"] = {"error": "HTTP 404"}
    _, _, made = by_hand(w)
    assert [m.rule for m in made.merges] == ["photos"], "11 of 12 photos are 92% of the smaller ad"


def test_when_the_sites_photos_cannot_be_read_the_run_plans_without_them_and_says_so():
    homes, pictures = one_home_on_two_portals()
    w = Upkeep(homes)
    through(w, DEDUPE, budget="30")
    real = w.site.photos
    w.site.photos = lambda keys: (503, {"error": "busy"})

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert w.site.homes["p_web"]["property"]["merged_into"] is None
    assert "photos: the site's photos could not be read" in steps_of(w)["dedupe"]["line"]
    w.site.photos = real


def test_the_photos_of_many_ads_are_asked_25_ads_a_request():
    site = FakeSite([hidden_home(f"p_{n:02d}", "site-a", [f"https://img.test/{n}.jpg"]) for n in range(30)])
    asked, answer = [], site.photos
    site.photos = lambda keys: (asked.append(len(keys)), answer(keys))[1]
    a = Site("https://house.test", "tok", transport=site.transport()).photos([f"site-a:{n:02d}" for n in range(30)])
    assert a.ok and len(a.data) == 30 and asked == [25, 5]


# ---------------------------------------------------------------- a question the photos and the facts settle

MODELE = "1070|rue du modele|12|"      # a number without a box: flats there are a question by their address


def flat(home_id: str, ads=(), **over) -> Home:
    """A flat at Rue du Modele 12 whose ad names no box, as some sites never do."""
    return hidden(home_id, ads, **{"key": MODELE, "lat": 50.8950, "lon": 4.3500, **over})


def test_without_photos_flats_at_one_number_are_a_question():
    assert compare(flat("p_a"), flat("p_b")) == ("unsure", "same address, no box")


def test_flats_at_one_number_that_show_one_set_of_photos_and_agree_are_one_home():
    # Another portal may reorder and re-encode the photos of the same flat.
    assert compare(flat("p_a", [SET]), flat("p_b", [reencoded(SET)[::-1]])) == (SAME, "photos")


@pytest.mark.parametrize("over, rule", [(dict(kwh=frozenset({420}), living_m2=84), "another energy use"),
                                        (dict(bedrooms=1, price=297_000), "other bedrooms"),
                                        (dict(bedrooms=4), "other bedrooms"),
                                        (dict(living_m2=75), "living area apart"),
                                        (dict(certificates=frozenset({"202103120001234577RES1"})), "another certificate")])
def test_a_hard_fact_that_differs_makes_them_two_homes_whatever_the_photos(over, rule):
    # A developer can advertise different flats with the same renders.
    a = flat("p_a", [SET], kwh=frozenset({152}), certificates=frozenset({"202103120001234567RES1"}))
    b = flat("p_b", [reencoded(SET)], **{"kwh": frozenset({152}), **over})
    assert compare(a, b) == (DIFFERENT, rule)


def test_a_new_build_with_one_set_of_photos_stays_a_question():
    assert compare(flat("p_a", [SET], new_build=True), flat("p_b", [reencoded(SET)])) == ("unsure", "same address, no box")


@pytest.mark.parametrize("over", [dict(price=352_000), dict(living_m2=85), dict(type="house")])
def test_one_set_of_photos_with_facts_that_do_not_agree_stays_a_question(over):
    # Two flats of one project, 5 m2 apart, show its renders.
    assert compare(flat("p_a", [SET]), flat("p_b", [reencoded(SET)], **over))[0] == "unsure"


def test_identical_facts_without_one_set_of_photos_stay_a_question():
    # Two flats of one building with the same bedrooms, size and energy use: the only picture they
    # share is the energy certificate's form.
    a, b = flat("p_a", [SET[:12]], kwh=frozenset({150})), flat("p_b", [reencoded(SET[:1]) + prints(11, seed=10)], kwh=frozenset({150}))
    assert compare(a, b) == ("unsure", "same address, no box")


def test_one_street_and_number_under_two_postcodes_is_one_home_by_one_set_of_photos():
    # Agencies post one home under two postcodes, its pin at one point. Without the photos it stays a question.
    a = flat("p_a", [SET])
    b = flat("p_b", [reencoded(SET)], key="1080|rue du modele|12|", postcode="1080")
    assert compare(a, b) == (SAME, "photos")
    assert compare(a, flat("p_b", [prints(18, seed=3)], key="1080|rue du modele|12|", postcode="1080")) == ("unsure", "same street and number, another postcode")


def test_the_photos_of_the_questions_they_can_settle_are_printed():
    homes = [flat("p_a"), flat("p_b"), flat("p_c", new_build=True), flat("p_d", bedrooms=3), flat("p_e", price=397_000)]
    assert photo_pairs(homes) == [("p_a", "p_b")]


def test_photos_settle_a_question_and_the_rest_is_asked_about_the_home_it_became():
    made = planned([flat("p_a", [SET]), flat("p_b"), flat("p_c", [reencoded(SET)])])
    assert [(m.source, m.into, m.rule) for m in made.merges] == [("p_c", "p_a", "photos")]
    assert [(q.a, q.b, q.reason) for q in made.candidates] == [("p_a", "p_b", "same address, no box")]


def test_a_question_photos_cannot_join_stays_the_question_it_was():
    # The user answered on both homes, so the pair stays open even after the photos are read.
    made = planned([flat("p_a", [SET]), flat("p_b", [reencoded(SET)])], clicks={"p_a": 1, "p_b": 2})
    assert made.merges == [] and [(q.a, q.b) for q in made.candidates] == [("p_a", "p_b")]


# The load puts a home it cannot place at a held address in the next slot and asks about the pair:
# every question "same address, no box" is such a pair.

def test_flats_the_load_put_in_two_slots_at_one_number_are_one_home_by_their_photos():
    made = planned([flat("p_a", [SET]), flat("p_b", [reencoded(SET)], slot=1)])
    assert [(m.source, m.into, m.rule) for m in made.merges] == [("p_b", "p_a", "photos")]


def test_two_slots_at_one_number_are_two_homes_by_every_other_rule_and_ask_nothing_new():
    houses = [flat("p_a", type="house"), flat("p_b", type="house", slot=1)]
    assert compare(*houses) == (SAME, "address")
    assert planned(houses).merges == [] and planned(houses).candidates == []
    assert planned([flat("p_a"), flat("p_b", slot=1)]).candidates == [], "the load asked it already"


def test_two_slots_photos_cannot_join_stay_as_they_were():
    made = planned([flat("p_a", [SET]), flat("p_b", [reencoded(SET)], slot=1)], clicks={"p_a": 1, "p_b": 1})
    assert made.merges == [] and made.candidates == []


# ---------------------------------------------------------------- stop once the answer is clear
# One ad of a pair is printed whole, the other photo by photo after it: a photo of the second that is
# no picture of the first is one the two cannot share, and once those leave too few, no more of it is read.

WHOLE = prints(30, seed=20)


def test_a_photo_by_photo_ad_with_more_photos_missing_than_one_set_allows_is_read_no_further():
    # 20 photos, 3 read and none in the other's 30: at most 17 of 20 can be shared, under 90 %.
    assert no_set_possible(prints(3, seed=21), 17, WHOLE)


def test_two_missing_of_twenty_may_still_be_one_set():
    assert not no_set_possible(prints(2, seed=21), 18, WHOLE)


def test_photos_that_are_in_the_other_keep_it_read():
    assert not no_set_possible(reencoded(WHOLE[:6]), 14, WHOLE)


def test_an_ad_of_five_photos_with_two_missing_can_share_too_few():
    assert no_set_possible(prints(2, seed=21), 3, WHOLE)


def test_an_ad_with_more_photos_than_the_other_may_miss_its_extra_ones():
    # 20 photos against 10: the share is of the ad with fewer, and 10 of its 20 may still be the other's 10.
    assert not no_set_possible(prints(5, seed=21), 15, WHOLE[:10])


def test_nothing_can_be_shared_with_an_ad_without_pictures():
    assert no_set_possible([], 12, [])


def test_a_photo_no_longer_wanted_is_not_asked_and_one_that_waits_goes_after_the_rest_of_its_host():
    pictures = {f"https://a.test/{n}.jpg": as_jpeg(room(n)) for n in range(4)}
    later, gone = "https://a.test/0.jpg", "https://a.test/1.jpg"
    seen, rows_seen = [], []
    rows, left = photos.print_photos(list(pictures), client=served(pictures, seen), sleep=lambda s: None,
                                     wanted=lambda u: None if u == later and len(seen) < 3 else u != gone, on_row=rows_seen.append)
    assert seen == ["https://a.test/2.jpg", "https://a.test/3.jpg", later]
    assert len(rows) == 3 and rows_seen == rows and left == 0, "a photo not wanted is neither printed nor left"


def test_a_host_with_only_photos_that_wait_asks_them_rather_than_idle():
    pictures = {f"https://a.test/{n}.jpg": as_jpeg(room(n)) for n in range(2)}
    seen = []
    rows, _ = photos.print_photos(list(pictures), client=served(pictures, seen), sleep=lambda s: None, wanted=lambda u: None)
    assert seen == list(pictures) and len(rows) == 2


def two_pairs_of_strangers():
    """Two pairs of hidden flats whose ads show other pictures, each pair on both portals: the ad with
    more photos is on one portal in the first pair and on the other in the second."""
    a1, p1 = ad_photos("site-a", "A1", list(range(14)), as_jpeg)
    b1, p2 = ad_photos("site-b", "B1", list(range(100, 112)), as_padded)
    a2, p3 = ad_photos("site-b", "A2", list(range(200, 214)), as_padded)
    b2, p4 = ad_photos("site-a", "B2", list(range(300, 312)), as_jpeg)
    homes = [hidden_home("p_A1", "site-a", a1), hidden_home("p_B1", "site-b", b1),
             hidden_home("p_A2", "site-b", a2, postcode="1080", living_m2=95), hidden_home("p_B2", "site-a", b2, postcode="1080", living_m2=95)]
    return homes, {**p1, **p2, **p3, **p4}, set(b1[2:]) | set(b2[2:])


def test_the_run_reads_the_smaller_ad_of_a_pair_only_until_it_cannot_be_one_set():
    homes, pictures, spared = two_pairs_of_strangers()
    w = Upkeep(homes)
    seen = photo_server(w, pictures)
    made = w.ctx

    def ctx(lines):                        # time passes as the printer waits, so the two hosts take turns
        c = made(lines)
        c.sleep = lambda s: setattr(w, "clock", w.clock + round(s * 1000))
        return c
    w.ctx = ctx
    through(w, DEDUPE, budget="30")

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert sorted(seen) == sorted(set(pictures) - spared), "each ad of 12 read until two of its photos were missing from the other"
    assert [m for b in w.site.ingests() for m in b.get("merges", [])] == []
    assert "photos: 32 printed, 20 not needed" in steps_of(w)["dedupe"]["line"]


def test_photos_not_needed_are_not_said_to_wait_by_hand():
    homes, pictures, spared = two_pairs_of_strangers()
    w = Upkeep(homes)
    w.site.prints = {u: {"print": photos.photo_print(b)} for u, b in pictures.items() if u not in spared}
    report, _, _ = by_hand(w)
    assert report["left"] == 0


def test_a_new_ad_is_read_photo_by_photo_against_one_already_printed_however_many_photos_it_has():
    # The usual pass: the site holds every print of the older ad, and the new one has more photos.
    old, p1 = ad_photos("site-a", "old", list(range(12)), as_jpeg)
    new, p2 = ad_photos("site-b", "new", list(range(400, 414)), as_padded)
    w = Upkeep([hidden_home("p_old", "site-a", old), hidden_home("p_new", "site-b", new)])
    w.site.prints = {u: {"print": photos.photo_print(b)} for u, b in p1.items()}
    seen = photo_server(w, {**p1, **p2})
    through(w, DEDUPE, budget="30")

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert seen == new[:4], "14 photos against 12: once 4 are missing from the other, at most 10 of 12 can be shared"
