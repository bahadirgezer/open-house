"""A hunt's places, as the run reads them: contract 2's numbers.places held to the site's rules, none when the
site sends none, and the km to a place by the fixture both suites read (tests/fixtures/places.json)."""

import json

import pytest

from house import hunt_places, hunts, judge
from tests.fake_site import OWNER_HUNT
from tests.homes import OWNERS
from tests.hunt_places_fixture import FIXTURE, PLACE, ROW, SCHOOL, WORK, places_of
from tests.test_hunts import NUMBERS, row

SCHOOL_ROW, STATION4_ROW = ROW["SCHOOL"], ROW["STATION4"]
HID = "h_mom0000000"


def test_every_shape_of_the_fixture():
    for case in FIXTURE["shapes"]:
        assert hunt_places.from_before(places_of(case)) is case["before"], case["name"]


def test_every_home_of_the_fixture():
    for h in (h for h in FIXTURE["homes"] if h["lat"] is not None):
        km, _ = hunt_places.km_to(PLACE[h["place"]], h["lat"], h["lon"])
        assert (round(km, 1), hunt_places.past_limit(km, PLACE[h["place"]].limit_km)) == (h["km"], h["past"]), h["name"]


def test_the_centres_are_the_judges_own():
    assert list(judge.CITY_CENTRES.values()) == [(lat, lon) for _, lat, lon, _ in hunt_places.CENTRES]
    assert list(judge.CITY_CENTRES) == ["antwerp", "bruges", "brussels", "ghent", "hasselt", "kortrijk", "leuven", "mechelen"], "by name, none before another"


def test_every_place_of_the_fixture_is_read():
    for name, raw in FIXTURE["places"].items():
        assert hunts.from_numbers([raw], OWNER_HUNT)[0].name == raw["name"], name
        assert hunts.from_numbers([raw], OWNER_HUNT)[0] == PLACE[name], name


def test_a_site_with_places_is_read_in_their_order():
    h = hunts.from_row(row(numbers={**NUMBERS, "places": [SCHOOL_ROW, STATION4_ROW], "places_version": 2}))
    assert [p.name for p in h.places] == ["School", "Station"] and h.places_version == 2


def test_a_site_that_says_nothing_of_places_gives_none():
    h = hunts.from_row(row(numbers=NUMBERS))          # test_hunts.py's NUMBERS: one station
    assert h.places == () and h.places_version is None and h.stations, "no place is made up from its stations"


def test_a_hunt_with_no_places_is_read_as_none():
    # Mom & Dad's before they have places: the site sends [] (legacyNumbers), never Station and Centre.
    h = hunts.from_row(row(numbers={**NUMBERS, "stations": [], "ride_km": 1000, "places": [], "places_version": 0}))
    assert h.places == () and h.places_version == 0


def test_a_bad_place_is_named_by_its_position_and_quotes_nothing():
    with pytest.raises(hunts.HuntError, match=r"the 2nd place: its location is not in Belgium") as e:
        hunts.from_row(row(numbers={**NUMBERS, "places": [SCHOOL_ROW, {**STATION4_ROW, "points": [{"lat": 48.0, "lon": 4.0, "from": "station", "name": "X"}]}], "places_version": 1}))
    assert "Station" not in str(e.value) and "48" not in str(e.value)


def test_a_limit_must_be_whole_tenths():
    with pytest.raises(hunts.HuntError, match=r"hunt h_mom0000000: the 1st place: its limit must be none, or 0,5 to 50 km in whole tenths"):
        hunts.from_numbers([{**SCHOOL_ROW, "limit_km": 6.25}], HID)
    assert hunts.from_numbers([{**SCHOOL_ROW, "limit_km": 6.3}], HID)[0].limit_km == 6.3
    assert hunts.from_numbers([{**SCHOOL_ROW, "limit_km": 6}], HID)[0].limit_km == 6.0
    assert isinstance(hunts.from_numbers([{**SCHOOL_ROW, "limit_km": 6}], HID)[0].limit_km, float), "6 and 6.0 are the same limit"


def test_a_key_the_run_doesnt_know_is_ignored():
    raw = {**STATION4_ROW, "colour": "blue", "movedIn": 3, "points": [{**STATION4_ROW["points"][0], "kind": "rail"}] + STATION4_ROW["points"][1:]}
    assert hunts.from_numbers([raw], HID)[0] == PLACE["STATION4"]
    assert hunts.from_numbers([{**STATION4_ROW, "points": [{k: v for k, v in q.items() if k != "key"} for q in STATION4_ROW["points"]]}], HID)[0] == PLACE["STATION4"], "a key is ignored"


NINE = [{**SCHOOL_ROW, "id": f"pl_school{c}", "name": f"School {c}", "added": i + 1} for i, c in enumerate("abcdefghi")]
REFUSED = [
    ("not a list", {"a": 1}, "numbers.places must be a list of at most 8 places"),
    ("a ninth place", NINE, "numbers.places must be a list of at most 8 places"),
    ("a place that isn't an object", [SCHOOL_ROW, "x"], "the 2nd place must be an object"),
    ("an id of capitals", [{**SCHOOL_ROW, "id": "pl_SCHOOL"}], "the 1st place: its id must be pl_ and 6 to 8 lowercase letters"),
    ("an id of five letters", [{**SCHOOL_ROW, "id": "pl_schoo"}], "the 1st place: its id must be pl_ and 6 to 8 lowercase letters"),
    ("one id twice", [SCHOOL_ROW, {**STATION4_ROW, "id": SCHOOL_ROW["id"]}], "the 2nd place: its id is another place's too"),
    ("a name the site wouldn't write", [{**SCHOOL_ROW, "name": " School"}], "the 1st place: its name must be a name as the site writes it"),
    ("a name of 21", [{**SCHOOL_ROW, "name": "S" * 21}], "the 1st place: its name must be a name as the site writes it"),
    ("one name twice, in two cases", [SCHOOL_ROW, {**STATION4_ROW, "name": "SCHOOL"}], "the 2nd place: its name is another place's too, ignoring case"),
    ("a limit of 0,4", [{**SCHOOL_ROW, "limit_km": 0.4}], "the 1st place: its limit must be none, or 0,5 to 50 km"),
    ("a limit of 50,1", [{**SCHOOL_ROW, "limit_km": 50.1}], "the 1st place: its limit must be none, or 0,5 to 50 km"),
    ("a limit of true", [{**SCHOOL_ROW, "limit_km": True}], "the 1st place: its limit must be none, or 0,5 to 50 km"),
    ("a limit as text", [{**SCHOOL_ROW, "limit_km": "3"}], "the 1st place: its limit must be none, or 0,5 to 50 km"),
    ("added 0", [{**SCHOOL_ROW, "added": 0}], "the 1st place: its added must be a whole number from 1"),
    ("added 1.0", [{**SCHOOL_ROW, "added": 1.0}], "the 1st place: its added must be a whole number from 1"),
    ("one added twice", [SCHOOL_ROW, {**STATION4_ROW, "added": SCHOOL_ROW["added"]}], "the 2nd place: its added is another place's too"),
    ("no location", [{**SCHOOL_ROW, "points": []}], "the 1st place: it must have 1 to 8 locations"),
    ("nine locations", [{**SCHOOL_ROW, "points": SCHOOL_ROW["points"] * 9}], "the 1st place: it must have 1 to 8 locations"),
    ("a location that isn't an object", [{**SCHOOL_ROW, "points": ["x"]}], "the 1st place: its location must be an object"),
    ("a location's name of 41", [{**SCHOOL_ROW, "points": [{**SCHOOL_ROW["points"][0], "name": "x" * 41}]}], "the 1st place: its location must have a name of 1 to 40 characters"),
    ("a location's name with a line break", [{**SCHOOL_ROW, "points": [{**SCHOOL_ROW["points"][0], "name": "a\nb"}]}], "the 1st place: its location must have a name of 1 to 40 characters"),
    ("a latitude as text", [{**SCHOOL_ROW, "points": [{**SCHOOL_ROW["points"][0], "lat": "51.0146"}]}], "the 1st place: its location must have a latitude and a longitude"),
    ("a longitude of nothing", [{**SCHOOL_ROW, "points": [{**SCHOOL_ROW["points"][0], "lon": float("nan")}]}], "the 1st place: its location must have a latitude and a longitude"),
    ("a location east of Belgium", [{**SCHOOL_ROW, "points": [{**SCHOOL_ROW["points"][0], "lon": 6.6}]}], "the 1st place: its location is not in Belgium"),
    ("a location from a town", [{**SCHOOL_ROW, "points": [{**SCHOOL_ROW["points"][0], "from": "town"}]}], "the 1st place: its location's from must be station or centre"),
]


@pytest.mark.parametrize("name,raw,why", REFUSED, ids=[r[0] for r in REFUSED])
def test_a_place_the_site_would_not_keep_makes_the_hunt_unreadable(name, raw, why):
    with pytest.raises(hunts.HuntError) as e:
        hunts.from_numbers(raw, HID)
    said = str(e.value)
    assert said.startswith(f"hunt {HID}: ") and why in said, said
    for value in ("School", "SCHOOL", "Station", "51.0146", "4.4745", "6.6", "town"):
        assert value not in said, f"{name}: the error quotes {value}"


def test_a_place_version_comes_with_places():
    with pytest.raises(hunts.HuntError, match=r"hunt h_mom0000000: numbers.places_version must be a whole number from 0"):
        hunts.from_row(row(numbers={**NUMBERS, "places": [SCHOOL_ROW]}))


def test_outside_names_the_first_place_whose_limit_the_homes_own_pin_is_past():
    far = next(h for h in FIXTURE["homes"] if h["place"] == "SCHOOL" and h["past"])
    near = next(h for h in FIXTURE["homes"] if h["place"] == "SCHOOL" and h["lat"] is not None and not h["past"])
    assert hunt_places.outside({"lat": far["lat"], "lon": far["lon"]}, (WORK, SCHOOL)) == "School", "Work has no limit"
    assert hunt_places.outside({"lat": near["lat"], "lon": near["lon"]}, (WORK, SCHOOL)) is None
    assert hunt_places.outside({"lat": None, "lon": None}, (SCHOOL,)) is None, "no pin of its own, none"
    tight = hunt_places.Place("pl_tighter", "Tight", 0.5, 3, SCHOOL.points)
    assert hunt_places.outside({"lat": far["lat"], "lon": far["lon"]}, (tight, SCHOOL)) == "Tight", "the first in the order of importance"


def test_km_to_is_the_nearest_location_and_the_first_of_two_as_near():
    two = hunt_places.Place("pl_twotwos", "Two", None, 1, (("A", 51.0146, 4.4745, None), ("B", 51.0146, 4.4745, None)))
    assert hunt_places.km_to(two, 51.0172, 4.4834)[1][0] == "A"
    assert hunt_places.km_to(PLACE["STATION4"], 51.0172, 4.4834)[1][0] == "Mechelen"


def test_a_run_keeps_its_places_in_run_json():
    h = hunts.from_row(row(numbers={**NUMBERS, "places": [SCHOOL_ROW, STATION4_ROW], "places_version": 2}))
    d = json.loads(json.dumps(hunts.to_state(h)))
    assert d["places_version"] == 2 and [p["name"] for p in d["places"]] == ["School", "Station"]
    assert hunts.from_state(d) == h


def test_an_old_run_json_is_refused_in_a_sentence():
    d = hunts.to_state(OWNERS); d.pop("places"); d.pop("places_version")
    with pytest.raises(hunts.HuntError, match=f"hunt {OWNERS.id} was kept before hunts had places: read it from the site again"):
        hunts.from_state(d)
    assert hunts.from_state({**hunts.to_state(OWNERS), "places": []}).places == (), "no places is an answer, nothing said of them is none"
