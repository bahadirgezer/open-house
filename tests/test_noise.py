"""Road noise at the front of a home and in its garden (house/place.py), on the made-up street, by a motorway and on a public square: what is asked,
what an answer means, and that no answer is never taken for a quiet street. No test reaches the network: tests/neighbourhood.py answers.

Flanders has two maps: one of every road inside the large towns, and one of the large roads everywhere, which is asked where the first has nothing."""

import pytest

from house import place
from tests.made import DRY, NOTHING, band
from tests.neighbourhood import NOISE, NOISE_BRUSSELS, POINTS, Services, mercator, nobody

HOME, SQUARE = POINTS["house"], POINTS["square"]
TOWNS = "Departement Omgeving, strategische geluidsbelastingskaart 2021, wegverkeer agglomeraties, Lden"
AND_ROADS = "Departement Omgeving, strategische geluidsbelastingskaart 2021, wegverkeer agglomeraties en belangrijke wegen, Lden"
BRUSSELS = "Bruxelles Environnement, bruit routier Lden 2016"


def bands(*names, field="category") -> dict:
    """Flanders' answer for a point: a contour each."""
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": None, "properties": {field: name}} for name in names]}


# A point beside a motorway in the open country: the map of the towns has nothing there, and the map of the large roads its two loudest bands, under
# its own names. No plot is there, and it is dry.
MOTORWAY = (51.0800, 4.4300)
BESIDE_IT = {"parcel": NOTHING, "noise-front": NOTHING, "roads-front": bands("Lden7074", "LdenVanaf75", field="categorie"), "flood-near": DRY}


def by_the_motorway(down=(), **more) -> tuple[dict, Services]:
    services = Services(down, {**BESIDE_IT, **more}, {"motorway": MOTORWAY})
    return place.look_up(*MOTORWAY, get=services), services


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    monkeypatch.setattr(place, "ask", nobody)


# ------------------------------------------------------------ the question

def test_noise_is_asked_on_a_4_m_box_round_the_point():
    url, params, post = place.noise_request(*HOME, "hh:hh_agglo_weg_lden_2021_c")
    assert (url, post) == (NOISE, False)
    # 4.47 degrees are 497,598.12 m east on the map; 51.04 degrees 6,628,372.31 m north: 6378137 x ln(tan(45 + 51.04 / 2)).
    assert [float(n) for n in params.pop("BBOX").split(",")] == pytest.approx([497596.124, 6628370.312, 497600.124, 6628374.312], abs=0.002)
    assert params == {"SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetFeatureInfo", "LAYERS": "hh:hh_agglo_weg_lden_2021_c",
                      "QUERY_LAYERS": "hh:hh_agglo_weg_lden_2021_c", "STYLES": "", "CRS": "EPSG:3857",
                      "WIDTH": 5, "HEIGHT": 5, "I": 2, "J": 2, "INFO_FORMAT": "application/json", "FEATURE_COUNT": 10}


def test_brussels_noise_is_asked_of_brussels_own_map():
    url, params, post = place.noise_request(*SQUARE, "noise_road_lden_16")
    assert (url, post) == (NOISE_BRUSSELS, False)
    assert params["LAYERS"] == params["QUERY_LAYERS"] == "noise_road_lden_16" and "FEATURE_COUNT" not in params


def test_the_garden_is_asked_about_at_the_garden_point_that_is_stored():
    services = Services()
    row = place.look_up(*HOME, get=services)
    x0, y0, x1, y1 = map(float, services.requests[2][1]["BBOX"].split(","))
    assert services.whats()[2] == "noise-garden"
    assert ((x0 + x1) / 2, (y0 + y1) / 2) == pytest.approx(mercator(row["garden_lat"], row["garden_lon"]))


# ------------------------------------------------------------ what an answer means

def test_the_loudest_of_several_contours_is_the_band():
    assert place.read_noise(bands("Lden7074", "Lden6569")) == "Lden7074"
    assert place.read_noise(bands("Lden6064", "Lden5559", "Lden6569")) == "Lden6569"
    assert place.read_noise(NOTHING) is None, "no contour at a point is no band"


def test_the_open_top_band_is_louder_than_every_other_and_is_written_the_sites_way():
    # The site reads a band as Lden and two numbers, or one for the open top: Lden75. The two maps name that band each in its own way.
    assert place.read_noise(bands("Lden7074", "LdenGreaterThan75", "Lden5559")) == "Lden75"
    assert place.read_noise(bands("Lden7074", "LdenVanaf75", field="categorie"), "categorie") == "Lden75"
    assert place.read_noise(bands("Lden75")) == "Lden75"


def test_a_brussels_band_is_written_from_its_two_ends():
    assert [place.read_noise_brussels(band(*ends)) for ends in ((0, 40), (45, 50), (70, 75))] == ["Lden0040", "Lden4550", "Lden7075"]
    assert place.read_noise_brussels(NOTHING) is None, "the map has points with no value, it seems inside buildings"


def several(*ends) -> dict:
    return {"type": "FeatureCollection", "features": [f for pair in ends for f in band(*pair)["features"]]}


def test_brussels_loudest_band_has_no_upper_end_and_is_stored_as_the_open_top_band():
    # ASSUMED, not read: the map's legend ends in "> 75", and how the service sends that band was never seen in an answer.
    left_out = band(75, None)
    del left_out["features"][0]["properties"]["db_high"]
    assert place.read_noise_brussels(band(75, None)) == place.read_noise_brussels(left_out) == "Lden75"
    assert place.read_noise_brussels(several((70, 75), (75, None), (45, 50))) == "Lden75", "louder than every band with two ends"
    row = place.look_up(*SQUARE, get=Services(instead={"noise-front": band(75, None)}))
    assert (row["noise_front"], row["noise_source"], row["error"]) == ("Lden75", BRUSSELS, None), "read, not failed: it is not asked about again on every run"


# ------------------------------------------------------------ the street, the motorway, the square

def test_on_the_street_the_front_is_louder_than_the_garden():
    services = Services()
    row = place.look_up(*HOME, get=services)
    assert (row["noise_front"], row["noise_garden"], row["noise_source"], row["error"]) == ("Lden6569", "Lden5559", TOWNS, None)
    assert "roads-front" not in services.whats(), "a band on the map of the towns is an answer: the other is not asked"


def test_by_a_motorway_outside_the_towns_the_map_of_the_large_roads_is_read_too():
    row, services = by_the_motorway()
    assert services.whats() == ["parcel", "noise-front", "roads-front", "flood-near"]
    assert (row["noise_front"], row["noise_source"], row["error"]) == ("Lden75", AND_ROADS, None)


def test_the_garden_by_a_motorway_is_asked_of_both_maps_as_its_front_was():
    services = Services(instead={"noise-front": NOTHING, "roads-front": bands("Lden7074", field="categorie"),
                                 "noise-garden": NOTHING, "roads-garden": bands("Lden6064", field="categorie")})
    row = place.look_up(*HOME, get=services)
    assert services.whats() == ["parcel", "noise-front", "roads-front", "noise-garden", "roads-garden", "flood-plot", "flood-near"]
    assert (row["noise_front"], row["noise_garden"], row["noise_source"]) == ("Lden7074", "Lden6064", AND_ROADS)


def test_on_a_square_in_brussels_only_its_own_map_is_asked_and_that_there_is_no_flood_map_is_no_error():
    services = Services(instead={"noise-front": band(0, 40)})
    row = place.look_up(*SQUARE, get=services)
    assert services.asked == [("square", "noise-front")] and services.requests[0][0] == NOISE_BRUSSELS
    read = {"read_lat": SQUARE[0], "read_lon": SQUARE[1], "region": "be-bru", "precision": "exact", "noise_front": "Lden0040", "noise_source": BRUSSELS}
    assert row == {**dict.fromkeys(place.ROW), **read}


# ------------------------------------------------------------ no answer is not a quiet street, and a quiet street is an answer

def test_a_quiet_street_is_no_band_with_no_error_and_names_the_maps_that_were_read():
    row = place.look_up(*HOME, get=Services(instead=dict.fromkeys(("noise-front", "roads-front", "noise-garden", "roads-garden"), NOTHING)))
    assert (row["noise_front"], row["noise_garden"], row["noise_source"], row["error"]) == (None, None, AND_ROADS, None)


def test_a_front_that_does_not_answer_leaves_noise_unknown_and_says_so():
    row = place.look_up(*HOME, get=Services({"noise-front"}))
    assert (row["noise_front"], row["error"]) == (None, "noise at the front: no answer (no answer in 30 s)")
    assert (row["noise_garden"], row["flood_plot"], row["flood_near"], row["parcel_m2"]) == ("Lden5559", 0, 1, 143), "what did answer is kept"
    assert row["noise_source"] is None, "the front was asked and did not answer: noise was not read, whatever the garden said"


def test_a_garden_that_does_not_answer_is_told_apart_from_one_that_is_quiet():
    silent = place.look_up(*HOME, get=Services({"noise-garden"}))
    assert (silent["noise_front"], silent["noise_garden"], silent["noise_source"]) == ("Lden6569", None, None) and silent["garden_lat"]
    assert silent["error"] == "noise in the garden: no answer (no answer in 30 s)"
    quiet = place.look_up(*HOME, get=Services(instead={"noise-garden": NOTHING}))
    assert (quiet["noise_front"], quiet["noise_garden"], quiet["noise_source"], quiet["error"]) == ("Lden6569", None, TOWNS, None), "the same null, and it was read"


def test_the_map_of_the_large_roads_not_answering_leaves_the_front_unknown():
    row, _ = by_the_motorway({"roads-front"})
    assert row["noise_front"] is None and "no answer" in row["error"], "half an answer is not \"under 55 dB\""
    assert row["noise_source"] is None, "and the map that did answer was not enough to call noise read"


def test_brussels_not_answering_is_an_error_and_a_point_with_no_value_is_not():
    row = place.look_up(*SQUARE, get=Services({"noise-front"}))
    assert all(row[k] is None for k in place.FACTS) and row["error"] == "noise at the front: no answer (no answer in 30 s)"
    row = place.look_up(*SQUARE, get=Services(instead={"noise-front": NOTHING}))
    assert (row["noise_front"], row["noise_source"], row["error"]) == (None, BRUSSELS, None)


# ------------------------------------------------------------ an answer in another shape is an error, not a guess

@pytest.mark.parametrize("why, answer", [
    ("no features", {"type": "FeatureCollection"}),
    ("not an object", ["Lden7074"]),
    ("a band this map does not have", bands("Lden4549")),
    ("the band under another name", {"features": [{"properties": {"categorie": "Lden7074", "source": "Lden7074"}}]}),
    ("a band that is a number", bands(7074)),
    ("a feature with no properties", {"features": [{"id": "hh_agglo_weg_lden_2021_c.1"}]}),
])
def test_flanders_in_another_shape(why, answer):
    with pytest.raises(place.Unexpected):
        place.read_noise(answer)
    row = place.look_up(*HOME, get=Services(instead={"noise-front": answer}))
    assert row["noise_front"] is None and row["error"].startswith("noise at the front: an answer that cannot be read ("), why


@pytest.mark.parametrize("why, low, high", [
    ("no upper end on a band that is not the loudest", 70, None), ("no upper end from 0", 0, None), ("no upper end above the loudest", 80, None),
    ("no lower end", None, 75), ("no end at all", None, None), ("ends that are text", "70", "75"), ("ends the wrong way round", 75, 70),
    ("a decibel that is none", 70, 750), ("true and false", False, True),
])
def test_brussels_in_another_shape(why, low, high):
    with pytest.raises(place.Unexpected):
        place.read_noise_brussels(band(low, high))
    row = place.look_up(*SQUARE, get=Services(instead={"noise-front": band(low, high)}))
    assert (row["noise_front"], row["noise_source"]) == (None, None) and "cannot be read" in row["error"], why
