"""The plot under a home (house/place.py): which region's maps cover a point, the plot's outline, its size and its garden, and what is stored when
the cadastre says nothing or something odd. Every home is made up and no test reaches the network: tests/neighbourhood.py answers.

The plot, in metres from the home, x to the east and y to the north: (-3, 4), (3, 4), (5, -26), (-3, -20). The street is north of it."""

import copy
import math

import pytest

from house import place
from tests.made import NOTHING, small
from tests.neighbourhood import PARCEL, POINTS, Services, nobody

HOME, SQUARE = POINTS["house"], POINTS["square"]
EAST, NORTH = 111320 * math.cos(math.radians(51.04)), 110574         # metres in a degree at the home
CORNERS = [(-3, 4), (3, 4), (5, -26), (-3, -20)]
RING = [[round(51.04 + y / NORTH, 7), round(4.47 + x / EAST, 7)] for x, y in [*CORNERS, CORNERS[0]]]
SOURCE = "Digitaal Vlaanderen, Adpf (administratieve percelen)"
PLOT = ("parcel_capakey", "parcel_ring", "parcel_m2", "parcel_source", "garden_lat", "garden_lon")
CURVE = [[50.0 + math.sin(i / 64) / 1000, 4.0 + math.cos(i / 64) / 1000] for i in range(401)]
BLOCK = [[50.0, 4.0], [50.0, 4.0004], [50.0003, 4.0004], [50.0003, 4.0], [50.0, 4.0]]            # about 29 m by 33 m


def cadastre(ring=None, key="12345A0003/00C000") -> dict:
    """The plot as the cadastre sends it, lon before lat."""
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"CAPAKEY": key}, "geometry": {
        "type": "MultiPolygon", "coordinates": [[[[lon, lat] for lat, lon in ring or RING]]]}}]}


def looked(parcel=None, down=(), **how) -> tuple[dict, Services]:
    services = Services(down, {"parcel": cadastre() if parcel is None else parcel})
    return place.look_up(*HOME, get=services, **how), services


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    monkeypatch.setattr(place, "ask", nobody)


# ------------------------------------------------------------ where a point is

@pytest.mark.parametrize("where, lat, lon, expected", [
    ("the middle of the Jubelpark", 50.8405, 4.3935, "be-bru"),
    ("the Atomium", 50.8949, 4.3415, "be-bru"),
    ("Wemmel, inside the box round Brussels and not in it", 50.9085, 4.3060, "be-vl"),
    ("Brussels Airport, in Zaventem", 50.8983, 4.4830, "be-vl"),
    ("Antwerp, Grote Markt", 51.2213, 4.3997, "be-vl"),
    ("Mechelen, Grote Markt", 51.0281, 4.4803, "be-vl"),
    ("Wavre", 50.7170, 4.6080, None),
    ("Liège", 50.6451, 5.5734, None),
    ("Maastricht", 50.8514, 5.6910, None),
    ("Lille", 50.6292, 3.0573, None),
    ("Paris", 48.8566, 2.3522, None),
    ("nowhere", 0.0, 0.0, None),
    ("Mechelen with its numbers swapped", 4.4803, 51.0281, None),
])
def test_a_point_is_in_flanders_in_brussels_or_in_neither(where, lat, lon, expected):
    assert place.region(lat, lon) == expected, where


def test_a_point_that_is_no_number_is_nowhere():
    assert place.region(float("nan"), 4.47) is None and place.region(None, None) is None


@pytest.mark.parametrize("lat, lon", [(48.8566, 2.3522), (50.8514, 5.6910), (50.7170, 4.6080), (0.0, 0.0)])
def test_a_point_outside_flanders_and_brussels_is_not_looked_up_at_all(lat, lon):
    row = place.look_up(lat, lon, get=nobody)
    assert all(row[k] is None for k in place.FACTS) and row["error"] is None
    assert (row["region"], row["read_lat"], row["read_lon"]) == (None, lat, lon), "in neither region: said, with the point that was judged"


@pytest.mark.parametrize("name, region", [("house", "be-vl"), ("square", "be-bru")])
def test_a_home_with_no_house_number_is_placed_to_its_street_and_nothing_is_read_at_the_point(name, region):
    # A portal that hides the address blurs the pin: the plot, the noise and the flood at that point are a neighbour's or the road's.
    row = place.look_up(*POINTS[name], get=nobody, numbered=False)
    assert row["precision"] == "street" and all(row[k] is None for k in place.FACTS) and row["error"] is None
    assert (row["region"], row["read_lat"], row["read_lon"]) == (region, *POINTS[name]), "which maps would cover it is still known"
    row = place.look_up(*POINTS[name], get=Services(), numbered=True)
    assert (row["precision"], row["region"]) == ("exact", region) and set(row) == set(place.ROW)


# ------------------------------------------------------------ its outline, its size and its garden

def test_the_plots_area_comes_from_its_ring():
    # x times the next y less y times the next x, corner by corner: 178 + 98 + 24 + 72 = 372, and half of it is 186.
    assert place.area_m2(RING) == pytest.approx(186, abs=0.5)
    assert place.area_m2(RING) == pytest.approx(place.area_m2(RING[::-1])), "whichever way round it runs"


def test_the_garden_is_two_thirds_of_the_way_to_the_far_corner():
    # The far corner is (5, -26), 26.5 m off: 66 % of the way is 3.30 m east and 17.16 m south.
    lat, lon = place.garden_point(*HOME, RING, 186)
    assert ((lon - 4.47) * EAST, (lat - 51.04) * NORTH) == (pytest.approx(3.30, abs=0.02), pytest.approx(-17.16, abs=0.02))
    assert place.garden_point(50.0, 4.0, BLOCK, 950) == (round(50.0 + 0.0003 * 0.66, 7), round(4.0 + 0.0004 * 0.66, 7))


def test_a_plot_that_does_not_run_back_or_is_a_whole_block_has_no_garden():
    assert place.garden_point(50.0, 4.0, BLOCK, 1999) and place.garden_point(50.0, 4.0, BLOCK, 2000) is None, "2,000 m² and more is a block, not a garden"
    tight = [[50.0, 4.0], [50.0, 4.0001], [50.00005, 4.0001], [50.00005, 4.0], [50.0, 4.0]]   # 7 m by 5.5 m
    assert place.garden_point(50.0, 4.0, tight, 39) is None, "no corner further than 12 m"


def test_the_plot_is_shrunk_by_a_metre_and_a_half_toward_its_middle():
    shrunk = place.shrink(RING)
    assert len(shrunk) == len(RING) and shrunk[0] == shrunk[-1]
    middle = (sum(p[0] for p in RING[:-1]) / 4, sum(p[1] for p in RING[:-1]) / 4)

    def metres(a, b):
        return math.hypot((a[0] - b[0]) * NORTH, (a[1] - b[1]) * EAST)
    for before, after in zip(RING, shrunk):
        assert metres(before, after) == pytest.approx(1.5, abs=0.01)
        assert metres(after, middle) == pytest.approx(metres(before, middle) - 1.5, abs=0.01)
    tiny = [[50.0, 4.0], [50.0, 4.00002], [50.00001, 4.00002], [50.00001, 4.0], [50.0, 4.0]]    # 1.4 m by 1.1 m
    assert place.area_m2(place.shrink(tiny)) == pytest.approx(0, abs=1e-6), "a corner nearer the middle than that stops at the middle"


@pytest.mark.parametrize("why, ring", [
    ("not closed", RING[:-1]),
    ("two points and back", [[50.0, 4.0], [50.0001, 4.0001], [50.0, 4.0]]),
    ("more points than the site stores", CURVE + CURVE[:1]),
    ("no area", [[50.0, 4.0], [50.0001, 4.0001], [50.0002, 4.0002], [50.0, 4.0]]),
    ("a square kilometre and more", [[50.0, 4.0], [50.0, 4.02], [50.01, 4.02], [50.01, 4.0], [50.0, 4.0]]),
    ("a point that is no number", [[50.0, 4.0], [50.0, "4.0004"], *BLOCK[2:]]),
    ("a point with three numbers", [[*p, 1] for p in BLOCK]),
    ("not a list", "POLYGON((4 50, 4.0004 50, 4.0004 50.0003, 4 50))"),
])
def test_what_is_not_a_closed_ring_of_sane_size(why, ring):
    assert place.sane_ring(ring) is False, why
    assert place.sane_ring(RING) and place.sane_ring(BLOCK)


def ring(*corners) -> list:
    return [[round(51.04 + y / NORTH, 7), round(4.47 + x / EAST, 7)] for x, y in [*corners, corners[0]]]


# Plots of the kinds that the rules treat differently, in metres from the home: the corners, the area, and how far off the garden is, if it has one.
# The area by the corners: half of the sum of x times the next y less y times the next x.
@pytest.mark.parametrize("kind, corners, m2, garden", [
    # 24 + 42 - 90 + 168 + 360 + 84 = 588; far corner (12, -24), and 66 % of the way to it.
    ("an L, its garden round the corner", [(-3, 4), (3, 4), (3, -10), (12, -10), (12, -24), (-3, -24)], 294, (7.92, -15.84)),
    # A house behind another, its lane to the street 3 m wide: 136 - 182 + 102 + 400 + 120 + 140 = 716; the far corner is the lane's end, (10, 34),
    # so the rule puts its garden 0.4 m beside the lane, on the neighbour's ground.
    ("behind another, with a lane", [(-10, 8), (7, 8), (7, 34), (10, 34), (10, -6), (-10, -6)], 358, (6.6, 22.44)),
    # 60 by 50 less a yard of 20 by 30: a block of flats, over 2,000, whatever its far corner.
    ("a block round a yard", [(-30, 10), (30, 10), (30, -40), (10, -40), (10, -10), (-10, -10), (-10, -40), (-30, -40)], 2400, None),
    # 6 by 7 less a notch of 2 by 1: all house, its far corner 5 m off.
    ("a house and nothing round it, with a notch", [(-3, 4), (3, 4), (3, -2), (1, -2), (1, -3), (-3, -3)], 40, None),
    # 18 + 21 + 28 + 28 + 21 = 116; far corner (0, -7).
    ("five corners on a street corner", [(-3, 3), (3, 3), (4, -3), (0, -7), (-4, -3)], 58, None),
])
def test_plots_of_other_kinds(kind, corners, m2, garden):
    row, services = looked(cadastre(ring(*corners)))
    assert abs(row["parcel_m2"] - m2) <= m2 / 1000, f"{kind}: a corner is kept to a centimetre, half a square metre on a side of 50 m"
    assert (row["parcel_ring"], row["error"]) == (ring(*corners), None), kind
    if garden is None:
        assert (row["garden_lat"], row["garden_lon"]) == (None, None) and "noise-garden" not in services.whats(), kind
    else:
        assert ((row["garden_lon"] - 4.47) * EAST, (row["garden_lat"] - 51.04) * NORTH) == (pytest.approx(garden[0], abs=0.02), pytest.approx(garden[1], abs=0.02)), kind


def test_of_a_plot_in_two_parts_the_one_round_the_home_is_it_and_a_hole_changes_nothing():
    parts = cadastre()
    lon_lat = lambda r: [[lon, lat] for lat, lon in r]
    across = ring((20, 4), (30, 4), (30, -6), (20, -6))
    parts["features"][0]["geometry"]["coordinates"] = [[lon_lat(across)], [lon_lat(RING), lon_lat(ring((0, -10), (2, -10), (2, -12), (0, -12)))]]
    row, _ = looked(parts)
    assert (row["parcel_ring"], row["parcel_m2"], row["error"]) == (RING, 186, None)


@pytest.mark.parametrize("north, taken", [(4.0, True), (4.9, True), (5.1, False)])
def test_a_pin_on_the_plot_s_edge_or_within_a_metre_of_it_is_on_the_plot(north, taken):
    """The front wall stands on the edge of the plot, 4 m north of the home, and a register's point may lie on the wall."""
    lat = RING[0][0] if north == 4.0 else 51.04 + north / NORTH
    assert not place._inside(lat, 4.47, RING), "inside it is none of these"
    if taken:
        assert place.read_parcel(cadastre(), lat, 4.47)["ring"] == RING
    else:
        with pytest.raises(place.Unexpected, match="not round the point"):
            place.read_parcel(cadastre(), lat, 4.47)


# ------------------------------------------------------------ the question, and the answer

def test_the_plot_is_asked_for_by_a_point_given_as_lat_lon():
    url, params, post = place.parcel_request(*HOME)
    assert (url, post) == (PARCEL, False)
    assert params == {
        "SERVICE": "WFS", "VERSION": "2.0.0", "REQUEST": "GetFeature", "TYPENAMES": "Adpf:Adpf",
        "outputFormat": "application/json", "SRSNAME": "EPSG:4326",
        "FILTER": '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2">'
                  '<fes:Intersects><fes:ValueReference>SHAPE</fes:ValueReference>'
                  '<gml:Point srsName="urn:ogc:def:crs:EPSG::4326"><gml:pos>51.04 4.47</gml:pos></gml:Point>'
                  '</fes:Intersects></fes:Filter>'}


def test_a_plot_is_its_key_and_its_ring_as_lat_lon_and_no_plot_is_an_answer():
    assert place.read_parcel(cadastre(), *HOME) == {"capakey": "12345A0003/00C000", "ring": RING}
    assert place.read_parcel(NOTHING, *HOME) is None


def test_a_home_s_plot_whole():
    row, services = looked()
    assert {k: row[k] for k in PLOT} == {"parcel_capakey": "12345A0003/00C000", "parcel_ring": RING, "parcel_m2": 186, "parcel_source": SOURCE,
                                         "garden_lat": 51.0398448, "garden_lon": 4.4700471}
    assert row["error"] is None and services.whats() == ["parcel", "noise-front", "noise-garden", "flood-plot", "flood-near"]


def test_a_plot_with_no_corner_far_off_has_no_garden_and_none_is_asked_about():
    row, services = looked(small(*HOME))
    assert (row["parcel_m2"], row["garden_lat"], row["garden_lon"], row["noise_garden"], row["error"]) == (36, None, None, None, None)
    assert services.whats() == ["parcel", "noise-front", "flood-plot", "flood-near"]


def test_an_apartment_has_no_garden_point_and_its_garden_is_not_asked_about():
    # The garden rule sees only the plot's shape: a flat on a deep plot would be given the building's back yard.
    row, services = looked(apartment=True)
    assert (row["garden_lat"], row["garden_lon"], row["noise_garden"]) == (None, None, None)
    assert services.whats() == ["parcel", "noise-front", "flood-plot", "flood-near"]
    assert (row["parcel_m2"], row["noise_front"], row["flood_plot"], row["flood_near"], row["error"]) == (186, "Lden6569", 0, 1, None), "the rest as for a house"


# ------------------------------------------------------------ no plot, no answer, and an answer that is none

def test_no_plot_means_no_outline_no_garden_and_the_cadastre_was_read():
    row, services = looked(NOTHING)
    assert all(row[k] is None for k in PLOT if k != "parcel_source") and (row["parcel_source"], row["error"]) == (SOURCE, None)
    assert services.whats() == ["parcel", "noise-front", "flood-near"]


def test_a_cadastre_that_does_not_answer_leaves_the_plot_unknown_and_says_so():
    row, services = looked(down={"parcel"})
    assert all(row[k] is None for k in (*PLOT, "noise_garden", "flood_plot"))
    assert (row["noise_front"], row["flood_near"]) == ("Lden6569", 1), "what did answer is kept"
    assert row["error"] == "the plot: no answer (no answer in 30 s)" and services.whats() == ["parcel", "noise-front", "flood-near"]


def test_in_brussels_the_flemish_cadastre_is_not_asked():
    services = Services()
    row = place.look_up(*SQUARE, get=services)
    assert all(row[k] is None for k in PLOT) and row["error"] is None and "parcel" not in services.whats()


def test_a_ring_that_is_not_closed_or_too_long_is_dropped_not_stored():
    (a, b), rest = RING[:2], RING[1:]
    many = [a, *([a[0] + (b[0] - a[0]) * i / 500, a[1] + (b[1] - a[1]) * i / 500] for i in range(1, 500)), *rest]
    for ring in (RING[:-1], many):
        row, services = looked(cadastre(ring))
        assert all(row[k] is None for k in ("parcel_ring", "parcel_m2", "garden_lat", "garden_lon", "noise_garden", "flood_plot"))
        assert (row["parcel_capakey"], row["error"]) == ("12345A0003/00C000", None)
        assert services.whats() == ["parcel", "noise-front", "flood-near"], "nothing is asked about a plot with no outline"


def test_a_plot_that_is_not_round_the_point_asked_about_is_not_taken():
    away = [[lat + 100 / NORTH, lon] for lat, lon in RING]           # what a box in the other axis order once returned: a plot 100 m off
    row, _ = looked(cadastre(away))
    assert all(row[k] is None for k in (*PLOT, "flood_plot"))
    assert row["error"] == "the plot: an answer that cannot be read (the parcel in it is not round the point asked about)"


@pytest.mark.parametrize("why, change", [
    ("no key", lambda f: f["properties"].pop("CAPAKEY")),
    ("a key that is no text", lambda f: f["properties"].update(CAPAKEY=12345)),
    ("a key that is no plot's", lambda f: f["properties"].update(CAPAKEY="Adpf.444090")),
    ("a geometry of another kind", lambda f: f["geometry"].update(type="Polygon")),
    ("no geometry", lambda f: f.update(geometry=None)),
    ("coordinates that are no numbers", lambda f: f["geometry"]["coordinates"][0][0].__setitem__(1, ["4.47", "51.04"])),
])
def test_a_plot_in_another_shape_is_an_error_not_a_guess(why, change):
    answer = copy.deepcopy(cadastre())
    change(answer["features"][0])
    row, _ = looked(answer)
    assert (row["parcel_capakey"], row["parcel_ring"], row["parcel_m2"]) == (None, None, None), why
    assert row["error"].startswith("the plot: an answer that cannot be read ("), why
