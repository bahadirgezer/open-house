"""A hunt from before places (house/hunt_places.py from_before): its two places carry the ids they got when they were made of its stations and its
cities' centres. Its judges and its screener read the older input, and its homes keep the verdicts they have only while each byte of that stays: so
the bytes are pinned here, on a made-up hunt. A hunt of any other shape, as a new one is: tests/test_judge.py, test_hunt_judge.py,
test_input_bytes.py and test_screen.py."""

import hashlib
import json
from dataclasses import replace
from pathlib import Path

import pytest

from house import hunt_places, hunts, judge, screen
from tests.homes import AD, DAY, OWNERS as TODAY, T0, home, listing
from tests.hunt_places_fixture import from_wire, places_of
from tests.test_hunts import NUMBERS, row

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "places-before.json").read_text(encoding="utf-8"))
STATION, CENTRE = (from_wire(FIXTURE["places"][k]) for k in ("STATION", "CENTRE"))
HUNT = replace(TODAY, places=(STATION, CENTRE))
BRUGES = next(c for c in hunt_places.CENTRES if c[0].startswith("Bruges"))


def at(home_id: str, lat: float | None, lon: float | None, postcode: str = "2800", ad: tuple | None = None) -> dict:
    """A home with its pin, or with its ad's alone, and no notes."""
    where = dict(zip(("lat", "lon"), ad or (lat, lon)), postcode=postcode)
    return {**home(home_id=home_id, listings=[listing(source_id=home_id[2:], n_photos=2, **where)], lat=lat, lon=lon, postcode=postcode), "notes": []}


def homes() -> dict[str, dict]:
    """One answered twice, one nearest each station, one with no pin, one pinned by its ad alone, and one nearer to a station and to a centre that
    the hunt has not. How far each is: `AROUND`."""
    answered = home(home_id="p_answered", listings=[listing(source_id="11", n_photos=2), listing(source="site-b", source_id="Z9", n_photos=1, price=439000)],
                    answers=[{"at": T0 - DAY, "thumb": 1, "reason": "garden", "because": None, "by": TODAY.members[0].id},
                             {"at": T0, "thumb": -1, "reason": None, "because": "Too far from the station", "by": TODAY.members[0].id}])
    return {"p_answered": {**answered, "notes": []}, "p_home": at("p_home", 51.0400, 4.4700), "p_central": at("p_central", 51.2180, 4.4230, "2018"),
            "p_berchem": at("p_berchem", 51.1985, 4.4340, "2600"), "p_nopin": at("p_nopin", None, None), "p_adpin": at("p_adpin", None, None, ad=(51.0270, 4.4790)),
            "p_vilvoorde": at("p_vilvoorde", 50.9250, 4.4340, "1800"), "p_bruges": at("p_bruges", 51.2020, 3.2330, "8000")}


# Worked out by hand: the city, km to its centre, the station, km to it.
AROUND = {
    "p_answered": ("mechelen", 1.5, "Mechelen", 2.7), "p_home": ("mechelen", 1.5, "Mechelen", 2.7), "p_central": ("antwerp", 1.7, "Antwerp-Central", 0.2),
    "p_berchem": ("antwerp", 3.5, "Antwerp-Berchem", 0.1), "p_nopin": (None, None, None, None), "p_adpin": ("mechelen", 0.2, "Mechelen", 1.1),
    "p_vilvoorde": ("mechelen", 11.9, "Mechelen", 10.9), "p_bruges": ("antwerp", 81.3, "Antwerp-Central", 82.8)}

# The SHA-256 of build_input's text, as the program wrote it before a hunt from before places was known by its places' ids.
BYTES = {
    "p_answered": "eda1b47cddab716181e96e909020ebe953d647919dcbc6bd2ffd10cbec31e67e",
    "p_home": "0d24ada9ec6fc8394e8cf192911d2749a6dce15f40a3bd3b91062299492487dc",
    "p_central": "ad418743ec399f269fcf4e52c9727222d0aa5a493914c7b4a729b8a49f4f905d",
    "p_berchem": "77016394644079e068158097b9771dc61edfdbd34752e0a2ae71541318a42260",
    "p_nopin": "895ff1251e8316407d2b43816316308aa5d76c00d9e4c3b846bd1f85431e3854",
    "p_adpin": "c65f029ca489b93b505d843cdfb847c028e41b477cf67ca1c4916ce1d057fa9a",
    "p_vilvoorde": "e449d928d84702e6f1bb34a2ce202a07b0b3988d54eca543498f6a24e2f16269",
    "p_bruges": "f421f7c1a5acf181096f67f438f06cda78981d68dba3ad9183f170a1a4cc2dec",
}


def around(h: dict, hunt=HUNT) -> tuple:
    a = judge.build_input(h, hunt).doc["around"]
    return a["city"], a["centre_km"], a["station"], a["station_km"]


def test_every_shape_of_the_fixture():
    assert {c["before"] for c in FIXTURE["shapes"]} == {True, False}
    for case in FIXTURE["shapes"]:
        assert hunt_places.from_before(places_of(case)) is case["before"], case["name"]
    assert hunt_places.from_before(HUNT.places) and not hunt_places.from_before(TODAY.places) and not hunt_places.from_before(())


def test_the_judge_reads_the_nearest_city_and_the_nearest_station():
    assert {i: around(h) for i, h in homes().items()} == AROUND
    a = judge.build_input(homes()["p_home"], HUNT).doc["around"]
    assert set(a) == {"city", "centre_km", "station", "station_km", "price_per_m2"} and a["price_per_m2"] == 3179


@pytest.mark.parametrize("name", ["Work", "Mum"])
def test_a_place_in_the_stead_of_one_of_the_two_is_named_to_the_judge(name):
    case, = [c for c in FIXTURE["shapes"] if c["name"].startswith(name)]
    around = judge.build_input(homes()["p_home"], replace(HUNT, places=places_of(case))).doc["around"]
    assert name in [p["name"] for p in around["places"]]


def test_the_input_keeps_its_bytes():
    assert {i: hashlib.sha256(judge.build_input(h, HUNT, plain=True).text.encode("utf-8")).hexdigest() for i, h in homes().items()} == BYTES
    assert judge.build_input(homes()["p_answered"], HUNT).doc["home"]["price"] == 439000


# Which homes' inputs a shape moves, by hand: those whose nearest station or city is another than before.
BY_MECHELEN, BY_ANTWERP = {"p_answered", "p_home", "p_adpin", "p_vilvoorde"}, {"p_central", "p_berchem"}
MOVED = {"a fourth public station": {"p_vilvoorde"}, "Bruges' centre added to Centre": {"p_bruges"},
         "Bruges' centre in Mechelen's place": BY_MECHELEN | {"p_bruges"}, "one centre taken out": BY_ANTWERP | {"p_bruges"}}


def test_the_inputs_of_every_shape_move_as_the_fixture_says():
    was = {i: judge.build_input(h, HUNT).hash for i, h in homes().items()}
    assert set(MOVED) == {c["name"] for c in FIXTURE["shapes"] if c["inputs"] == "nearest"}
    for case in FIXTURE["shapes"]:
        now = {i: judge.build_input(h, replace(HUNT, places=places_of(case), places_version=1)) for i, h in homes().items()}
        want = {"same": set(), "all": set(was), "nearest": MOVED.get(case["name"])}[case["inputs"]]
        assert {i for i, inp in now.items() if inp.hash != was[i]} == want, case["name"]
        assert {inp.doc["v"] for inp in now.values()} == {judge.INPUT_VERSION if case["before"] else judge.PLACES_INPUT}, case["name"]


def test_the_input_says_what_it_read_of_station_and_centre():
    for i, h in homes().items():
        inp, (_, centre, _, station) = judge.build_input(h, HUNT), AROUND[i]
        assert inp.doc["v"] == judge.INPUT_VERSION == 2
        assert inp.places == [{"id": "pl_station", "km": station}, {"id": "pl_centre", "km": centre}], i
    swapped = judge.build_input(homes()["p_home"], replace(HUNT, places=(CENTRE, STATION)))
    assert [p["id"] for p in swapped.places] == ["pl_centre", "pl_station"] and swapped.doc["v"] == 2, "in the order of importance"


def test_a_city_counts_once_the_hunt_has_its_centre():
    with_bruges = replace(HUNT, places=(STATION, replace(CENTRE, points=(*CENTRE.points, BRUGES))))
    assert around(homes()["p_bruges"], with_bruges) == ("bruges", 0.9, "Antwerp-Central", 82.8)
    assert around(homes()["p_bruges"])[0] == "antwerp", "only a hunt's own cities"


def test_a_verdict_stands_while_a_pin_moves_by_a_street():
    # The rounding of judge.judged_on, in the older form: 0,1 km apart is one distance, more is another.
    h = homes()["p_home"]
    was = judge.build_input(h, HUNT)
    h["verdict"] = {"stage": "assess", "tier": "maybe", "score": 60, "input_hash": was.hash, "places": was.places}
    near, far = ({**h, "property": {**h["property"], "lat": lat}} for lat in (51.0407, 51.0420))       # 78 m and 222 m north
    assert judge.build_input(near, HUNT).hash != was.hash and judge.judged_on(near, HUNT)
    assert not judge.judged_on(far, HUNT)


FACTS = f" | house | €445000 | {{bed}} bed | 140 m² | €3179/m² | EPC B 118 kWh/m² | garage ?, indoor ?, outdoor ? | built ? | condition ? | pc 2800 | {AD}"


def test_the_screeners_rows_name_the_city_and_the_station():
    two = home(home_id="p_two", listings=[listing(), listing(source="site-b", source_id="K7Q2X", bedrooms=4)])
    rows = {i: screen.row(judge.build_input(h, HUNT).doc) for i, h in {**homes(), "p_two": two}.items()}
    assert rows["p_home"] == "p_home | Mechelen, centre 1.5 km | Mechelen 2.7 km" + FACTS.format(bed="3")
    assert rows["p_nopin"] == "p_nopin | ?, centre ? km | station ? ? km" + FACTS.format(bed="3")
    assert screen.row(judge.build_input(two, HUNT, plain=True).doc) == "p_two | Mechelen, centre 1.5 km | Mechelen 2.7 km" + FACTS.format(bed="3/4")
    assert rows["p_two"] == "p_two | Mechelen, centre 1.5 km | Mechelen 2.7 km" + FACTS.format(bed="3")


def test_the_sites_answer_for_such_a_hunt_is_read():
    h = hunts.from_row(row(numbers={**NUMBERS, "places": [FIXTURE["places"][k] for k in ("CENTRE", "STATION")], "places_version": 4}))
    assert h.places == (CENTRE, STATION) and hunt_places.from_before(h.places)
    assert hunt_places.from_before(hunts.from_state(json.loads(json.dumps(hunts.to_state(h)))).places), "and as the run keeps it"
