"""Flooding from rain (house/place.py), on the made-up street and on a public square: on the plot, shrunk so that a cell at its edge does not count, and
in the street in front. The map has three classes; 0 is "asked, and none was touched", and a map that does not answer is never 0. No test reaches the
network: tests/neighbourhood.py answers."""

import json

import pytest

from house import place
from tests.made import DRY, NOTHING, flood, small
from tests.neighbourhood import FLOOD, POINTS, Services, mercator, nobody

HOME, CORNER, SQUARE = POINTS["house"], POINTS["corner"], POINTS["square"]
MAP = "VMM, overstromingsgevoelige gebieden pluviaal 2023"


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    monkeypatch.setattr(place, "ask", nobody)


def test_the_street_in_front_is_a_square_of_40_m_round_the_point():
    ring = place.square(*HOME)
    assert len(ring) == 5 and ring[0] == ring[-1] and place.area_m2(ring) == pytest.approx(1600, rel=0.01)
    assert [sum(p[k] for p in ring[:-1]) / 4 for k in (0, 1)] == [pytest.approx(HOME[0]), pytest.approx(HOME[1])]


def test_flood_is_asked_with_a_ring_in_web_mercator_and_50_m_of_map_round_it():
    ring = place.square(*HOME)
    url, params, post = place.flood_request(ring)
    assert (url, post) == (FLOOD, True)
    geometry = json.loads(params.pop("geometry"))
    assert geometry["spatialReference"] == {"wkid": 3857} and len(geometry["rings"]) == 1
    for (lat, lon), point in zip(ring, geometry["rings"][0], strict=True):
        assert point == pytest.approx(mercator(lat, lon))
    xs, ys = ([p[k] for p in geometry["rings"][0]] for k in (0, 1))
    assert [float(n) for n in params.pop("mapExtent").split(",")] == pytest.approx([min(xs) - 50, min(ys) - 50, max(xs) + 50, max(ys) + 50])
    assert params == {"geometryType": "esriGeometryPolygon", "sr": 3857, "layers": "all", "tolerance": 0,
                      "imageDisplay": "400,400,96", "returnGeometry": "false", "f": "json"}


def test_the_plot_is_asked_about_shrunk_and_the_street_as_it_is():
    services = Services()
    row = place.look_up(*HOME, get=services)
    assert services.whats()[3:] == ["flood-plot", "flood-near"]
    plot, street = (json.loads(r[1]["geometry"])["rings"][0] for r in services.requests[3:])
    assert plot == [pytest.approx(mercator(*p)) for p in place.shrink(row["parcel_ring"])]
    assert street == [pytest.approx(mercator(*p)) for p in place.square(*HOME)]


def test_the_worst_class_is_the_flood_class_and_no_result_is_none():
    assert [place.read_flood(flood(n)) for n in (1, 2, 3)] == [1, 2, 3] and place.read_flood(DRY) == 0
    assert place.read_flood({"results": [*flood(1)["results"], *flood(3)["results"], *flood(2)["results"]]}) == 3


def test_the_plot_and_the_street_are_two_answers():
    row = place.look_up(*HOME, get=Services(instead={"flood-plot": flood(2), "flood-near": flood(3)}))
    assert (row["flood_plot"], row["flood_near"], row["flood_source"], row["error"]) == (2, 3, MAP, None)


def test_a_dry_street_is_class_0_and_a_silent_service_is_null():
    dry = place.look_up(*CORNER, get=Services(instead={"parcel": small(*CORNER), "flood-near": DRY}))
    assert (dry["flood_plot"], dry["flood_near"], dry["flood_source"], dry["error"]) == (0, 0, MAP, None)
    silent = place.look_up(*HOME, get=Services({"flood-plot", "flood-near"}))
    assert (silent["flood_plot"], silent["flood_near"], silent["flood_source"]) == (None, None, None)
    assert silent["error"] == "flood on the plot: no answer (no answer in 30 s); flood in the street: no answer (no answer in 30 s)"


@pytest.mark.parametrize("down, plot, street, said", [("flood-plot", None, 3, "flood on the plot"), ("flood-near", 2, None, "flood in the street")])
def test_one_of_the_two_not_answering_leaves_the_other_as_it_was_read(down, plot, street, said):
    row = place.look_up(*HOME, get=Services({down}, {"flood-plot": flood(2), "flood-near": flood(3)}))
    assert (row["flood_plot"], row["flood_near"], row["error"]) == (plot, street, f"{said}: no answer (no answer in 30 s)")


def test_on_a_square_with_no_plot_the_street_alone_is_asked_about():
    # A public square in Flanders lies in no plot; in Brussels there is no flood map to ask.
    services = Services(instead={"parcel": NOTHING, "flood-near": flood(2)})
    row = place.look_up(*CORNER, get=services)
    assert services.whats() == ["parcel", "noise-front", "flood-near"]
    assert (row["flood_plot"], row["flood_near"], row["flood_source"], row["error"]) == (None, 2, MAP, None)
    services = Services()
    row = place.look_up(*SQUARE, get=services)
    assert (row["flood_plot"], row["flood_near"], row["flood_source"], row["error"]) == (None, None, None, None)
    assert not [w for w in services.whats() if w.startswith("flood")]


def test_a_plot_too_small_to_shrink_is_not_asked_about():
    corners = [[4.47 + x * 0.000014, 51.04 + y * 0.000009] for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]     # 2 m by 2 m
    tiny = {"features": [{"geometry": {"type": "MultiPolygon", "coordinates": [[corners]]}, "properties": {"CAPAKEY": "12345A0004/00D000"}}]}
    services = Services(instead={"parcel": tiny})
    row = place.look_up(*HOME, get=services)
    assert row["parcel_m2"] == 4 and (row["flood_plot"], row["flood_near"], row["error"]) == (None, 1, None)
    assert "flood-plot" not in services.whats()


@pytest.mark.parametrize("why, answer", [
    ("results that are no list", {"results": None}),
    ("a class the map does not have", flood(4)),
    ("class 0, which the map never returns", flood(0)),
    ("no class", {"results": [{"layerId": 0, "attributes": {"Id": "1"}}]}),
    ("no class, and other fields that look like one", {"results": [{"layerId": 0, "value": "3", "attributes": {"Id": "3", "OBJECTID": "2"}}]}),
    ("a class that is no whole number", {"results": [{"layerId": 0, "attributes": {"gridcode": 2.0}}]}),
    ("a class that is true", {"results": [{"layerId": 0, "attributes": {"gridcode": True}}]}),
    ("a result from another layer", {"results": [{"layerId": 1, "attributes": {"gridcode": "2"}}]}),
])
def test_an_answer_in_another_shape_is_an_error_not_a_guess(why, answer):
    with pytest.raises(place.Unexpected):
        place.read_flood(answer)
    row = place.look_up(*HOME, get=Services(instead={"flood-plot": flood(2), "flood-near": answer}))
    assert (row["flood_near"], row["flood_plot"]) == (None, 2), why
    assert row["error"].startswith("flood in the street: an answer that cannot be read ("), why


def test_the_class_is_read_from_gridcode_and_from_nothing_else():
    answer = flood(2)
    answer["results"][0]["value"], answer["results"][0]["attributes"]["Id"] = "3", "3"        # other fields that look like a class
    assert place.read_flood(answer) == 2


def test_the_flood_map_s_own_error_comes_as_json_and_is_an_error_in_words():
    down = {"error": {"code": 500, "message": "Service watertoets_pluviaal not started"}}
    with pytest.raises(place.Declined, match="not started"):
        place.read_flood(down)
    row = place.look_up(*HOME, get=Services(instead={"flood-near": down}))
    assert (row["flood_near"], row["flood_plot"]) == (None, 0)
    assert row["error"] == "flood in the street: the service said: Service watertoets_pluviaal not started"
