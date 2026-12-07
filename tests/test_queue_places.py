"""The queue of a hunt with places: a home past a place's limit is outside the search, so never queued; the rings measure to the
first place in the order of importance; the last group goes by worth, then by the rings; a hunt with no place isn't
judged; and the rules hold the home rule alone. School and Work are made up, in Mechelen."""

import hashlib
from dataclasses import replace

import pytest

from house import judge, rules, upkeep
from tests.homes import OWNERS, home, hunt, listing, row
from tests.hunt_places_fixture import CENTRE, FIXTURE, ROW, SCHOOL, STATION, STATION4
from tests.test_judge import JV, Homes, v
from tests.test_run_hunts import MOMS, many, planned, state, two
from tests.test_screen import WORDS

@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)   # a run writes out/ where it stands


KM = 111.19492664455873      # km in a degree of latitude, at the judges' R of 6371.0
NO_LIMIT_SCHOOL, NO_LIMIT_STATION = replace(SCHOOL, limit_km=None), replace(STATION4, limit_km=None)
# The rules' version from when they held a ride rule too, at 6 km: what a drop stored then still carries.
RULES_1 = hashlib.sha256(f"rules 1 | ride: more than 6.0 km to the nearest major station | home: {rules.NOT_A_SALE.pattern}\n{WORDS}"
                         .encode("utf-8")).hexdigest()[:12]


def moms():
    """Mom & Dad's hunt with School alone, 3 km."""
    return hunt(id=MOMS, name="Mom & Dad", places=(SCHOOL,))


def north(place, km: float) -> tuple[float, float]:
    """`km` north of a place's first location, on its meridian."""
    _, lat, lon, _ = place.points[0]
    return lat + km / KM, lon


def home_row(hid: str, lat, lon, verdict=None, postcode="2800", price=320_000, living_m2=100) -> dict:
    """A home's row in kind=properties, with the hunt's verdict."""
    r = row(home(home_id=hid, lat=lat, lon=lon, postcode=postcode, price=price, living_m2=living_m2))
    r["verdict"] = verdict
    return r


def ids(q: judge.Queue) -> set[str]:
    return {i for i, _ in q.now} | {i for i, _ in q.rest} | set(q.check)


def fixture_home(name: str) -> dict:
    return next(h for h in FIXTURE["homes"] if h["name"] == name)


def test_a_home_past_a_limit_is_never_queued():
    # The fixture's two homes either side of School's 3 km: 3,06 km is past it (3,1), 3,04 km is not (3,0).
    past, inside = fixture_home("3,06 km north of School"), fixture_home("3,04 km north of School")
    rows = [home_row("p_3_06", past["lat"], past["lon"]), home_row("p_3_04", inside["lat"], inside["lon"]),
            home_row("p_judged", past["lat"], past["lon"], v(tier="no", jv=JV)),            # a current verdict: the last group
            home_row("p_old", past["lat"] + 0.001, past["lon"], v(tier="opportunity", jv="old000000000")),   # a re-judge
            home_row("p_unsettled", past["lat"] + 0.002, past["lon"], v(tier="opportunity", jv=JV))]
    q = judge.queue(rows, moms(), JV, budget=1)
    assert ids(q) == {"p_3_04"}, "in now, rest and check alike"


def test_a_home_with_no_pin_is_never_left_out_and_rings_at_its_postcodes_middle():
    near_, mid_, far_ = (home_row(f"p_{n}", *north(SCHOOL, km)) for n, km in (("near", 0.5), ("mid", 1.5), ("far", 2.5)))
    blind = home_row("p_blind", None, None)
    q = judge.queue([near_, mid_, far_, blind], moms(), JV)
    assert "p_blind" in ids(q)
    rank = judge.priority([near_, mid_, far_, blind], moms())
    assert rank(mid_)[2] == pytest.approx(1.5), "1,5 km north of School, at the price centre: ring distance 1,5"
    assert rank(blind)[2] == rank(mid_)[2], "the middle km of its postcode's homes, to the first place"


def test_a_home_pinned_only_by_an_ad_is_never_left_out():
    lat, lon = north(SCHOOL, 5)
    far_ad = {**home(home_id="p_adfar", lat=None, lon=None, listings=[listing(source_id="77", n_photos=1, lat=lat, lon=lon)]), "notes": []}
    r = row(far_ad)
    r["verdict"] = None
    assert ids(judge.queue([r], moms(), JV)) == {"p_adfar"}, "the queue reads the property's own pin, as the lists do"
    assert judge.build_input(far_ad, moms()).doc["around"]["places"][0]["km"] == 5.0, "its input still measures from the ad's"


def test_the_rings_measure_to_the_first_place():
    by_school = home_row("p_school", *north(SCHOOL, 0.3))
    by_berchem = home_row("p_berchem", 51.2000, 4.4330)                        # by Antwerp-Berchem, 20 km from School
    school_first = judge.queue([by_berchem, by_school], hunt(places=(NO_LIMIT_SCHOOL, NO_LIMIT_STATION)), JV)
    station_first = judge.queue([by_berchem, by_school], hunt(places=(NO_LIMIT_STATION, NO_LIMIT_SCHOOL)), JV)
    assert [i for i, _ in school_first.now] == ["p_school", "p_berchem"]
    assert [i for i, _ in station_first.now] == ["p_berchem", "p_school"], "both by a station: the nearer first"


def test_a_reorder_reorders_the_queue_and_judges_nobody_again():
    before, after = hunt(places=(NO_LIMIT_SCHOOL, NO_LIMIT_STATION)), hunt(places=(NO_LIMIT_STATION, NO_LIMIT_SCHOOL))
    homes_ = [{**home(home_id="p_school", lat=north(SCHOOL, 0.3)[0], lon=north(SCHOOL, 0.3)[1]), "notes": []},
              {**home(home_id="p_berchem", lat=51.2000, lon=4.4330, postcode="2600"), "notes": []}]
    assert [judge.build_input(h, before).hash for h in homes_] == [judge.build_input(h, after).hash for h in homes_], \
        "the judges read the places in the order they were added: a reorder moves no input"
    for h in homes_:
        h["verdict"] = {**v(jv=JV, score=50), "input_hash": judge.build_input(h, before).hash}
    rows = []
    for h in homes_:
        r = row(h)
        r["verdict"] = h["verdict"]
        rows.append(r)
    q = judge.queue(rows, after, JV)
    plan = judge.settle(q, Homes(homes_), after, budget=30)
    assert q.now == [] and q.check == ["p_berchem", "p_school"] and plan.items == [], "read, and judged by nobody again"


def test_the_last_group_goes_by_worth_then_rings():
    h = hunt(places=(NO_LIMIT_SCHOOL,))

    def at(i, km, verdict):
        return home_row(f"p_{i}", *north(SCHOOL, km), verdict)
    rows = [at("a", 0.2, v(tier="no", jv=JV)),                                  # the rest: a no
            at("b", 0.4, v(tier="maybe", jv=JV, score=50)),                     # any other maybe
            at("c", 0.6, v(tier="maybe", jv=JV, score=70)),                     # a maybe of 65 or more
            at("d", 0.8, v(tier="maybe", jv=JV)),                               # a maybe with no score
            at("e", 1.0, v(stage="final", tier="maybe", jv=JV, score=60)),      # an opportunity a final call lowered
            at("f", 1.2, v(stage="final", tier="opportunity", jv=JV, score=85)),
            at("g", 2.5, v(stage="screen", tier="no", jv="rules0000001")),      # left out at the screen: the rest
            at("h", 1.5, v(stage="final", tier="opportunity", jv=JV, score=80))]
    q = judge.queue(rows, h, JV, screens=("rules0000001",))
    assert q.check == ["p_f", "p_h", "p_e", "p_c", "p_d", "p_b", "p_a", "p_g"]


def places_alone(w, places):
    """Mom & Dad's row as the site sends a hunt that is not from before places: no stations, ride 1000, and its places."""
    w.site.hunts[1]["numbers"] = {**w.site.hunts[1]["numbers"], "stations": [], "ride_km": 1000, "places": places,
                                  "places_version": len(places)}


def test_a_hunt_with_no_place_is_skipped():
    w = two(site_homes=many(3))
    places_alone(w, [])
    code, said = w.call(["start"])
    assert code == 0, said
    assert next(e for e in state()["hunts"] if e["id"] == MOMS)["skipped"] == "no places yet"
    assert said.endswith("; Mom & Dad: not judged, no places yet"), said


def test_start_refuses_a_catch_up_of_a_hunt_with_no_place():
    w = two(site_homes=many(1))
    places_alone(w, [])
    assert w.call(["start", "--hunt", MOMS]) == (1, "not started: start: Mom & Dad has no places yet: add one on its search page first")


def test_a_hunt_of_places_alone_is_judged():
    w = two(site_homes=many(3))
    places_alone(w, [ROW["WORK"]])
    code, said = w.call(["start"])
    assert code == 0, said
    assert not next(e for e in state()["hunts"] if e["id"] == MOMS).get("skipped") and planned(state()).get(MOMS)


def test_upkeep_puts_a_home_past_a_limit_with_those_outside_the_search():
    past, inside = home_row("p_past", *north(SCHOOL, 3.5)), home_row("p_in", *north(SCHOOL, 1.0))
    for r in (past, inside):
        r["verdicts"] = {}
    key = upkeep.order([past, inside], [moms()])
    assert (key(inside)[0], key(past)[0]) == (3, 5)


def test_the_rules_version_moves_once_and_reads_the_home_rules_drops_again_with_no_judge():
    assert rules.spec() == f"rules 2 | home: {rules.NOT_A_SALE.pattern}"
    assert [r.name for r in rules.RULES] == ["home"]
    assert rules.version(WORDS) != RULES_1
    annuity = {**home(home_id="p_annuity", listings=[listing(source_id="88", n_photos=1, description="Verkoop op lijfrente.")]), "notes": []}
    r = row(annuity)
    r["verdict"] = v(stage="screen", tier="no", jv=RULES_1)
    q = judge.queue([r], OWNERS, JV, screens=(rules.version(WORDS), "screen000001"))
    assert q.now == [("p_annuity", "judge")]
    plan = judge.settle(q, Homes([annuity]), OWNERS, prefilter=lambda h: rules.check(judge.build_input(h, OWNERS).doc, WORDS))
    assert plan.items == [] and [(d[0], d[2].rule) for d in plan.drops] == [("p_annuity", "home")], "read again by the rules alone"


def test_a_ride_no_past_the_limit_stays_unqueued_and_one_let_in_goes_to_the_judges():
    lat, lon = 51.0175 + 7 / KM, 4.4836                               # 7 km north of Mechelen's station
    far = {**home(home_id="p_ride", lat=lat, lon=lon), "notes": []}
    r = row(far)
    r["verdict"] = v(stage="screen", tier="no", jv=RULES_1)           # the ride rule's No, at 6 km
    screens = (rules.version(WORDS), "screen000001")
    assert ids(judge.queue([r], OWNERS, JV, screens=screens)) == set(), "past Station's 5 km: never queued"
    looser = replace(OWNERS, places=(replace(STATION, limit_km=8.0), CENTRE))
    q = judge.queue([r], looser, JV, screens=screens)
    assert q.now == [("p_ride", "judge")]
    plan = judge.settle(q, Homes([far]), looser, prefilter=lambda h: rules.check(judge.build_input(h, looser).doc, WORDS))
    assert [(i.id, i.mode) for i in plan.items] == [("p_ride", "assess")] and plan.drops == [], "to the judges"
