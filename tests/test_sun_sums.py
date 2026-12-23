"""The sums of the sun (house/sun): the point on the ground, the building and its sides, and how high the sun must stand."""

import json
import math

import httpx
import pytest

from house.place import NoAnswer
from house.registers import FOUND, NOT_FOUND, UNREACHABLE, Official
from house.sun import maps, sky, sums
from house.sun.building import Heights, area, find, sides, walls
from house.sun.lambert import grid_turn, to_lambert, to_wgs
from house.sun.maps import Outline
from tests.neighbourhood import Street, box, sun, tiff, town

HOME = box("home", -5, -6, 5, 6)


def metres(a, b):
    return math.hypot((a[0] - b[0]) * 111200, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))


# ------------------------------------------------------------ the point

# PROJ 9, EPSG:31370 to EPSG:4326.
PROJ = [((104704, 193792), (51.05251591, 3.72274558)), ((149248, 170240), (50.84256835, 4.35807521)),
        ((25000, 200000), (51.09659361, 2.58418113)), ((250000, 150000), (50.65204711, 5.78291309)),
        ((152000, 212000), (51.21794543, 4.39738248)), ((200000, 250000), (51.55729769, 5.08963924)),
        ((120000, 160000), (50.74974540, 3.94364521)), ((240000, 200000), (51.10307807, 5.65376857))]


def test_lambert_and_degrees_agree_with_proj_all_over_the_country():
    for xy, there in PROJ:
        assert metres(to_wgs(*xy), there) < 0.3
        assert math.dist(to_lambert(*there), xy) < 0.3


def test_there_and_back_is_the_same_place():
    for xy, _ in PROJ:
        assert math.dist(to_lambert(*to_wgs(*xy)), xy) < 0.01


def test_the_grid_s_north_is_true_north_on_its_own_meridian_and_leans_east_of_it():
    assert grid_turn(4.367487) == pytest.approx(0, abs=0.001)
    # Two points straight north of each other on the globe: the grid sees the way between them lean the other way.
    (x0, y0), (x1, y1) = to_lambert(51.03, 4.48), to_lambert(51.05, 4.48)
    assert math.degrees(math.atan2(x1 - x0, y1 - y0)) == pytest.approx(-grid_turn(4.48), abs=0.01)


def test_the_point_is_the_register_s_and_never_the_portal_s_pin():
    asked = []

    def get(url, params, client=None, timeout=0):
        asked.append(url)
        gml = '<gml:Point srsName="…31370"><gml:pos>157104.13 192209.29</gml:pos></gml:Point>'
        return httpx.Response(200, json={"adresPositie": {"geometrie": {"gml": gml}}})
    # The pin of the ad lies 11 m off.
    assert maps.point({"address_id": "be-vl:1234", "lat": 51.0400900, "lon": 4.4700700}, get=get) == maps.Place(157104.13, 192209.29)
    assert asked == ["https://api.basisregisters.vlaanderen.be/v2/adressen/1234"]


def test_an_address_the_register_does_not_have_is_no_point_and_a_silent_register_is_no_answer():
    home = {"postcode": "1000", "street": "Rue", "number": "1", "lat": 50.8, "lon": 4.3}
    assert maps.point(home, find=lambda *a: Official(NOT_FOUND)) is None
    with pytest.raises(NoAnswer):
        maps.point(home, find=lambda *a: Official(UNREACHABLE))


def test_a_number_without_its_letter_is_looked_for_at_the_ad_s_pin():
    home = {"postcode": "1180", "street": "Avenue du Modèle", "number": "165B", "lat": 50.8, "lon": 4.3}
    at = maps.point(home, find=lambda *a: Official(FOUND, lat=50.8001, lon=4.3, ask_pin=True))
    assert (at.x, at.y, at.known) == (*maps.to_lambert(50.8, 4.3), False) and at.also == maps.to_lambert(50.8001, 4.3)


# ------------------------------------------------------------ the building

def test_the_building_is_the_outline_the_point_is_in():
    others = [box("next", 5, -6, 15, 6), box("shed", -1, 8, 2, 10, outbuilding=True)]
    assert find(0, 0, [HOME, *others]) == (HOME, None)
    assert find(-5.6, 0, [HOME, *others]) == (HOME, None)          # within a metre of one, and of no other
    assert find(40, 40, [HOME, *others]) == (None, "none")
    assert find(0, 9, [HOME, *others]) == (None, "none")           # a shed is no home


def test_a_point_in_an_outline_is_in_no_other_however_near():
    """A house on 18 m² was given its neighbour's walls 2 m off."""
    tiny, next_door = box("tiny", -2, -2.25, 2, 2.25), box("next", 2.3, -6, 14, 6)
    assert area(tiny.ring) == 18
    assert find(1.6, 0, [tiny, next_door], flat=False) == (tiny, None)
    for flat in (True, None):                                                        # 18 m² holds no flat: its own is not on the map yet
        assert find(1.6, 0, [tiny, next_door], flat=flat) == (None, "none")
    assert find(1.6, 0, [box("shed", -1, -1, 2, 2), next_door], flat=False) == (None, "none"), "9 m² is no house either"
    assert find(1.6, 0, [next_door]) == (next_door, None), "in no outline, and within a metre of one"


def test_the_building_a_flat_s_address_is_tied_to_is_it_whatever_the_map_calls_it():
    """A tower may be one that the map has as an outbuilding, as no address was tied to it when
    it was drawn. And there is a house whose address the register ties to the workshop beside it."""
    block = box("block", -10, -12, 10, 12, outbuilding=True)
    assert find(0, 0, [block], unit=True, flat=True) == (block, None)
    assert find(0, 0, [block], flat=True) == (None, "none"), "a parcel's point, in what stands at the back"
    for flat in (False, None):
        assert find(0, 0, [block], unit=True, flat=flat) == (None, "none")
    assert find(0, 0, [box("garage", -2, -2.25, 2, 2.25)], unit=True, flat=True) == (None, "none"), "18 m² holds no flat"


@pytest.mark.parametrize("mapped_as_outbuilding", [False, True])
def test_a_block_the_scan_does_not_have_is_as_high_as_those_round_it_whatever_the_map_calls_it(monkeypatch, mapped_as_outbuilding):
    """A flat's block newer than the scan, and an outbuilding on the map: its floors are not known, and not "the ground floor alone"."""
    land, outlines = town((box("home", -10, -12, 10, 12, outbuilding=mapped_as_outbuilding, since=2019), 0.0),
                          *((box(n, *at), 15.0) for n, at in (("a", (-40, -12, -20, 12)), ("b", (20, -12, 40, 12)), ("c", (-10, 30, 10, 50)))))
    monkeypatch.setattr(maps, "around", lambda *a: (outlines, []))
    monkeypatch.setattr(sums.Land, "round", lambda *a: land)
    row = sums.work_out(0, 0, unit=True, flat=True)
    assert (row["building"], row["top"], row["guessed"]) == ("home", None, 1)
    assert all(len(s["sky"]) > 1 for s in row["sides"]), "with the hours of its higher floors"


ROUND_IT = [(box("a", -40, -12, -20, 12), 15.0), (box("b", 20, -12, 40, 12), 15.0), (box("c", -10, 30, 10, 50), 15.0)]


def one_among_them(monkeypatch, high, round_it=ROUND_IT, since=None, **kw) -> dict:
    """The sums of a home of `high` metres by the scan, among three of fifteen, on ground twenty metres over the sea."""
    land, outlines = town((box("home", -10, -12, 10, 12, since=since), high), *round_it, ground=lambda x, y: 20.0)
    monkeypatch.setattr(maps, "around", lambda *a: (outlines, []))
    monkeypatch.setattr(sums.Land, "round", lambda *a: land)
    return sums.work_out(0, 0, **kw)


@pytest.mark.parametrize("high, built, top, guessed", [
    (6.4, 2018, None, 1),        # ads for higher floors than the scan has
    (6.4, 2013, None, 1),        # the first winter of the flights
    (6.4, 2012, 1, 0),
    (6.4, None, 1, 0),
    (6.4, 1971, 1, 0),           # a low building among high ones, which the scan has
    (13.0, 2019, 4, 0),          # made new, or built just before the flights: the scan has one as high as those round it
    (22.0, 2027, 7, 0),
])
def test_a_building_newer_than_the_scan_by_its_ad_is_as_high_as_those_round_it(monkeypatch, high, built, top, guessed):
    for flat in (True, False):
        row = one_among_them(monkeypatch, high, flat=flat, built=built)
        assert (row["building"], row["top"], row["guessed"]) == ("home", top, guessed)
        assert {len(s["sky"]) for s in row["sides"]} == {16 if top is None else top + 1}


@pytest.mark.parametrize("since, built, top", [(2011, 2016, 1), (2012, 2023, 1), (2013, 2016, None), (2021, 2016, None), (2021, None, 1)])
def test_a_building_drawn_before_the_flights_was_only_done_up_since(monkeypatch, since, built, top):
    """New by its ad, and on Flanders' map as it was drawn before the flights."""
    assert one_among_them(monkeypatch, 6.4, since=since, flat=True, built=built)["top"] == top
    assert one_among_them(monkeypatch, 3.3, since=since, flat=True, built=built)["why"] == (None if top is None else "none")


def test_what_is_usual_round_a_building_is_its_neighbours_height_and_not_its_own_nor_a_shed_s_nor_a_far_tower_s():
    houses = [(box("a", 15, -6, 25, 6), 9.0), (box("b", -25, -6, -15, 6), 12.0), (box("c", 30, -6, 40, 6), 14.0), (box("d", -40, -6, -30, 6), 18.0)]
    sheds = [(box(f"shed {x}", x, 8, x + 8, 14), 2.0) for x in (-30, -20, -10, 0, 10)]
    towers = [(box(f"tower {x}", x, -110, x + 10, -90), 40.0) for x in (-40, -20, 0, 20, 40)]
    land, (home, *others) = town((HOME, 4.0), *houses, *sheds, *towers, ground=lambda x, y: 20.0)
    relief = sky.Relief(land, [home, *others])
    relief.guess(home)
    for heights in (relief.shade, relief.plain):         # with the trees round it and without them
        assert {round(heights[k] - relief.bare[k], 3) for k in relief._cells(home)} == {14.0}
    assert relief.guessed == ["home"]


def test_a_newer_building_is_not_made_lower_than_what_stood_there():
    land, (home, low) = town((box("home", -10, -12, 10, 12), 9.0), (box("low", 20, -12, 40, 12), 5.0), ground=lambda x, y: 20.0)
    relief = sky.Relief(land, [home, low])
    relief.guess(home)
    assert relief.over(home) == pytest.approx(9.0) and relief.guessed == ["home"]


@pytest.mark.parametrize("roof, part, low", [
    (6.4, (0, 0, 3, 3), True),            # a lift's shaft on it makes no building high
    (6.4, (1, -6, 5, 6), False),          # but a part of it that has more floors does
    (11.0, None, True),                   # a floor and a bit under the rest
    (12.8, None, False),
])
def test_a_building_is_low_when_nearly_all_its_roof_is_a_floor_under_those_round_it(roof, part, low):
    blocks = [(HOME, roof), (box("a", 15, -6, 25, 6), 15.0), (box("b", -25, -6, -15, 6), 15.0)]
    land, outlines = town(*([(box("part", *part), 15.0)] if part else []), *blocks, ground=lambda x, y: 20.0)
    outlines = [o for o in outlines if o.id != "part"]
    assert sky.Relief(land, outlines).low(HOME) is low


def test_no_flat_is_in_a_building_of_one_floor(monkeypatch):
    """The register's point for an address may stand in the garage between its two towers, and its flats had the
    garage's walls. Another is a new block, of which the scan has the start."""
    row = one_among_them(monkeypatch, 3.3, flat=True, built=1972)
    assert (row["why"], row["building"], row["sides"], row["top"], row["guessed"]) == ("none", None, [], None, 0)
    assert "home" not in row["plan"] and "home" in [name for name, _ in row["plan"]["houses"]], "a person is asked which one it is"
    assert one_among_them(monkeypatch, 3.3, flat=True)["why"] == "none", "its ad gives no year"
    for known in ({"built": 2023}, {"wanted": "home"}):              # its ad says it is newer, or a person that this is the one
        row = one_among_them(monkeypatch, 3.3, flat=True, **known)
        assert (row["why"], row["building"], row["top"], row["guessed"]) == (None, "home", None, 1), known
    low = [(o, 4.5) for o, _ in ROUND_IT]
    assert one_among_them(monkeypatch, 3.3, low, flat=True, built=2023)["top"] is None, "also among low ones"
    for flat in (False, None):
        assert one_among_them(monkeypatch, 3.3, flat=flat)["top"] == 0, "a house may well be one floor high"


@pytest.mark.parametrize("says, unit", [("gebouweenheid", True), ("Gebouweenheid", True), ("perceel", False), ("ingang", False), (None, False)])
def test_the_register_says_what_its_point_stands_for(says, unit):
    answer = {"adresPositie": {"geometrie": {"gml": "<gml:pos>157104.13 192209.29</gml:pos>"}, "positieSpecificatie": says}}
    got = maps.point({"address_id": "be-vl:1234"}, get=lambda url, params: httpx.Response(200, json=answer))
    assert got == maps.Place(157104.13, 192209.29, unit=unit)


def test_a_point_on_the_line_between_two_is_neither_and_one_in_two_says_so():
    assert find(5.7, 0, [HOME, box("next", 6.4, -6, 15, 6)]) == (None, "none")
    assert find(0, 0, [HOME, box("over", -8, -8, 8, 8)]) == (None, "two")


def test_in_a_very_large_building_the_point_does_not_say_where_the_home_is():
    block = box("block", -40, -30, 40, 30)
    assert area(block.ring) == 4800
    assert find(0, 0, [block]) == (None, "large")


def test_the_building_a_person_pointed_out_wins_over_the_point():
    shown = box("shown", 20, -6, 30, 6)
    assert find(0, 0, [HOME, shown], wanted="shown") == (shown, None)
    assert find(0, 0, [HOME], wanted="shown") == (HOME, None)        # the map has it no more


def test_a_terraced_house_has_two_sides_and_the_one_on_the_street_is_told():
    street = [box("street", -100, -20, 100, -10)]
    row = [box("left", -15, -6, -5, 6), box("right", 5, -6, 15, 6)]
    found = sides(walls(HOME, [HOME, *row], street), 0, 0)
    assert [(round(s.az), round(s.length), s.on_street) for s in found] == [(0, 10, False), (180, 10, True)]
    assert found[1].street == 5 and sums.back(found) == 0


def test_the_way_an_outline_is_drawn_does_not_turn_the_house_inside_out():
    back_to_front = Outline("home", HOME.ring[::-1])
    assert [round(s.az) for s in sides(walls(back_to_front, [], []), 0, 0)] == [0, 90, 180, 270]


def test_a_neighbour_against_half_a_wall_leaves_the_other_half_free():
    found = {round(s.az): s for s in sides(walls(HOME, [HOME, box("low", 5, -6, 15, 0)], []), 0, 0)}
    assert found[90].length == pytest.approx(6, abs=0.8)
    assert found[90].walls[0].middle[1] == pytest.approx(3, abs=0.5)


def test_a_corner_of_a_neighbour_takes_no_more_of_a_wall_than_it_covers():
    east = lambda *others: {round(s.az): s for s in sides(walls(HOME, [HOME, *others], []), 0, 0)}[90]
    assert east(box("end", 5, -6, 15, -5.4)).length == pytest.approx(11.4, abs=0.4)
    assert east(box("ends", 5, -6, 15, -5.4), box("other", 5, 5.4, 15, 6)).length == pytest.approx(10.8, abs=0.6)
    middle = east(box("pier", 5, 0, 7, 0.6))
    assert (len(middle.walls), middle.length) == (1, pytest.approx(12))


def test_a_shed_against_a_wall_does_not_shut_it():
    assert 90 in [round(s.az) for s in sides(walls(HOME, [HOME, box("shed", 5, -3, 8, 3, outbuilding=True)], []), 0, 0)]


def test_a_courtyard_has_sides_of_its_own_that_look_into_it():
    yard = Outline("yard", [(-10, -10), (10, -10), (10, 10), (-10, 10)], [[(-4, -4), (4, -4), (4, 4), (-4, 4)]])
    found = sides(walls(yard, [yard], []), 0, 0)
    inner = [s for s in found if s.walls[0].court]
    assert len(found) == 8 and sorted(round(s.az) for s in inner) == [0, 90, 180, 270]
    south = next(s for s in inner if round(s.az) == 180)           # looks south, so it is the yard's north wall
    assert south.walls[0].middle == pytest.approx((0, 4))


def test_of_a_long_block_only_what_is_near_the_home_s_own_door_counts():
    slab = box("slab", -60, -6, 60, 6)
    south = next(s for s in sides(walls(slab, [slab], []), -30, 0) if round(s.az) == 180)
    assert south.length < 40 and south.walls[0].middle[0] == pytest.approx(-30)


def test_a_house_behind_a_house_is_not_on_the_street():
    street, before = [box("street", -100, -40, 100, -30)], box("before", -20, -20, 20, -12)
    assert not next(s for s in sides(walls(HOME, [HOME, before], street), 0, 0) if round(s.az) == 180).on_street


# ------------------------------------------------------------ the skyline

def look(land, outlines, way=180, floors=3):
    """How high the sun must stand by true azimuth, from each floor of the home's side that looks `way`."""
    relief = sky.Relief(land, outlines)
    side = next(s for s in sides(walls(HOME, outlines, []), 0, 0) if round(s.az) == way)
    return relief, reader(sums._trimmed(sky.side_skies(relief, side, floors, relief.ground_at(0, 0), 0.0)[0]))


def reader(kept: dict):
    """How high the sun must stand on a floor at a true azimuth, from skylines as a row keeps them."""
    first, rows = kept["first"], kept["sky"]
    return lambda floor, az: sky.height(rows[floor][n]) if 0 <= (n := round((az - sky.FIRST) / sky.STEP) - first) < len(rows[floor]) else 90.0


OPPOSITE = (box("opposite", -60, -40, 60, -21), 13.0)      # a row of 13 m, 15 m from the home's south wall
WHOLE = (HOME, 9.0)


def test_a_row_across_the_street_shades_as_worked_out_by_hand():
    _, at = look(*town(WHOLE, OPPOSITE))
    # From 1 m before the wall and 1.4 m above the floor: 14 m to the row, straight on.
    assert at(0, 180) == pytest.approx(math.degrees(math.atan((13 - 1.4) / 14)), abs=1.6)
    assert at(1, 180) == pytest.approx(math.degrees(math.atan((13 - 4.4) / 14)), abs=1.6)
    assert at(2, 180) == pytest.approx(math.degrees(math.atan((13 - 7.4) / 14)), abs=1.6)
    slant = 14 / math.cos(math.radians(46))
    assert at(0, 226) == pytest.approx(math.degrees(math.atan((13 - 1.4) / slant)), abs=1.6)


def test_a_side_with_nothing_before_it_sees_the_horizon_and_a_side_never_sees_behind_itself():
    _, at = look(*town(WHOLE, OPPOSITE), way=90)
    assert at(0, 90) == 0 and at(0, 60) == 0
    assert at(0, 180) == 90 and at(0, 270) == 90


def test_a_tree_shades_and_a_hedge_does_not():
    row = lambda high, *xs: [(x, -17, 2, high) for x in xs]
    _, trees = look(*town(WHOLE, trees=row(10, -4, 0, 4)))
    _, hedge = look(*town(WHOLE, trees=row(2, -4, 0, 4)))
    _, one = look(*town(WHOLE, trees=row(10, -4)))
    assert hedge(0, 180) == 0 and one(0, 180) == 0, "one tree leaves two thirds of the wall its sun"
    assert trees(0, 180) == pytest.approx(math.degrees(math.atan((10 - 1.4) / 8)), abs=5) and trees(0, 120) == 0


def test_a_home_s_own_balcony_is_not_a_wall_before_it_but_the_house_across_an_alley_is():
    _, balcony = look(*town(WHOLE, trees=[(0, -7, 1.4, 9)]))
    assert balcony(0, 180) == 0
    # One on every metre of the wall, 2.4 m deep: no eye is beside them, so only their being the home's own keeps the sun.
    _, all_along = look(*town(WHOLE, trees=[(x, -7.4, 1, 9) for x in range(-6, 7)]))
    assert [all_along(floor, 180) for floor in (0, 1)] == [0, 0]
    _, deeper = look(*town(WHOLE, trees=[(x, -9.4, 1, 9) for x in range(-6, 7)]))
    assert deeper(0, 180) > 60, "the same row two metres further out is not the home's"
    _, alley = look(*town(WHOLE, (box("near", -5, -20, 5, -8), 13.0)))
    assert alley(0, 180) == 90


def test_a_hill_shades_like_a_house():
    _, at = look(*town(WHOLE, ground=lambda x, y: max(0.0, -0.2 * y)))
    assert at(0, 180) == pytest.approx(10.9, abs=0.6)


def test_a_house_newer_than_the_scan_stands_as_high_as_those_round_it_and_is_counted():
    row = [(box("a", -30, 15, -20, 25), 11.0), (box("b", -10, 15, 0, 25), 11.0)]
    new = (box("new", -60, -40, 60, -21, since=2019), 0.0)
    relief, at = look(*town(WHOLE, new, *row))
    assert relief.guessed == ["new"]
    assert at(0, 180) == pytest.approx(math.degrees(math.atan((11 - 1.4) / 14)), abs=1.6)


def test_a_cellar_s_roof_that_was_low_before_the_scan_stays_low():
    relief, at = look(*town(WHOLE, (box("ramp", -60, -40, 60, -21, since=2002), 0.0)))
    assert relief.guessed == [] and at(0, 180) == 0


def test_a_hole_in_the_scan_is_the_ground_and_not_a_pit():
    _, at = look(*town(WHOLE, OPPOSITE, hole=lambda x, y: 20 < x < 60 and -60 < y < 60))
    assert at(0, 180) == pytest.approx(39.6, abs=1.6)
    assert all(0 <= at(n, az) <= 90 for n in range(3) for az in range(100, 262, 2))


# ------------------------------------------------------------ floors, terraces, gardens, trees

STREET = [box("street", -100, -20, 100, -10)]


def worked(blocks, streets=STREET, x=0.0, y=0.0, monkeypatch=None, **more) -> dict:
    """A made-up town all the way to the row the site gets."""
    land, outlines = town(*blocks, **more)
    with pytest.MonkeyPatch.context() as m:
        m.setattr(maps, "around", lambda *a: (outlines, streets))
        m.setattr(sums.Land, "round", lambda *a: land)
        return sums.work_out(x, y)


def side_of(row: dict, way: int) -> dict:
    turned = lambda s: abs((s["az"] - way + 180) % 360 - 180)
    s = min(row["sides"], key=turned)
    assert turned(s) < 20
    return s


def test_a_flat_above_a_lower_neighbour_has_the_side_that_looks_over_it():
    row = worked([(box("home", -5, -6, 5, 6), 16.0), (box("low", 5, -6, 15, 6), 5.0), (box("high", -15, -6, -5, 6), 16.0)])
    assert row["top"] == 5 and sorted(s["az"] // 45 for s in row["sides"]) != [], row
    east = side_of(row, 90)
    assert {w[4] for w in east["walls"]} == {2}, "its windows begin at 7 m, the roof next door is at 5"
    assert east["sky"][:2] == ["", ""] and reader(east)(2, 90) < 5 and reader(east)(5, 90) == 0
    assert not [s for s in row["sides"] if 225 < s["az"] < 315], "a neighbour as high as the home shuts it on every floor"
    assert {w[4] for w in side_of(row, 180)["walls"]} == {0}


def test_a_tower_has_its_sides_that_begin_above_the_floors_worked_out_by_themselves():
    row = worked([(box("tower", -10, -10, 10, 10), 62.0), (box("next", 10, -10, 30, 10), 50.0)])
    east = side_of(row, 90)
    assert (row["top"], {w[4] for w in east["walls"]}) == (20, {17})
    assert not any(east["sky"][:17]) and reader(east)(17, 90) < 5, "nothing below, and the open sky above the roof next door"
    assert len(east["sky"]) == 18 and len(worked([(box("alone", -10, -10, 10, 10), 62.0)])["sides"][0]["sky"]) <= 16


def test_over_a_neighbour_there_is_a_wall_only_as_high_as_the_home_s_own_roof_is_there():
    # The home is 16 m high in its western half and 6 m in its eastern one, where a house of 5 m stands against it.
    home = box("home", -10, -6, 10, 6)
    land, outlines = town((home, 6.0), (box("low", 10, -6, 20, 6), 5.0))
    for grid in (land.near, land.far):
        for k in range(len(grid.values)):
            x, y = grid.west + (k % grid.n + 0.5) * grid.cell, grid.north - (k // grid.n + 0.5) * grid.cell
            if -10 < x < 0 and -6 < y < 6:
                grid.values[k] = 16.0
    with pytest.MonkeyPatch.context() as m:
        m.setattr(maps, "around", lambda *a: (outlines, STREET))
        m.setattr(sums.Land, "round", lambda *a: land)
        row = sums.work_out(-5.0, 0.0)
    assert row["top"] == 5 and not [s for s in row["sides"] if 45 < s["az"] < 135]


def test_a_garden_has_the_sun_that_comes_over_the_house():
    row = worked([(HOME, 6.0)])
    north = side_of(row, 0)
    window, garden = reader(north), reader(north["air"])
    assert window(0, 180) == 90, "no window on the north looks south"
    # A third of the ground from 2 to 10 m out lies further off than 7 m: from there the roof is under 40 degrees.
    assert 25 < garden(0, 180) < 40 and garden(0, 300) < 5
    assert {w[4] for w in north["walls"]} == {0} and row["back"] == row["sides"].index(north)


def test_a_terrace_has_the_sun_from_beside_the_house_too_and_a_window_does_not():
    row = worked([(box("home", -10, -6, 10, 6), 9.0)])
    south = side_of(row, 180)
    window, terrace = reader(south), reader(south["air"])
    assert window(1, 92) == 90 and terrace(1, 92) < 5
    assert terrace(1, 180) == 0 and terrace(2, 48) > 20, "but not through it"


@pytest.mark.parametrize("high", (13.0, 13.6, 14.5, 15.9))
def test_no_terrace_looks_over_its_own_roof(high):
    # Five floors under roofs from 13 to 16 m: whoever sits on the top one, on the north, has the sun of the south only where it stands high.
    row = worked([(box("home", -10, -6, 10, 6), high)])
    north = reader(side_of(row, 0)["air"])
    assert row["top"] == 4 and north(4, 180) > 35, "the roof is a floor above the top floor, however low the floors are"
    assert north(4, 270) < 5, "and from beside the building it comes in as before"


def stood_back(half: float) -> dict:
    """A home of five floors, `half` metres to either side, the top one 4 m back from the north wall: its terrace lies on the fourth floor's
    roof, 11 m up, before the home's own wall."""
    land, outlines = town((box("home", -half, -6, half, 6), 13.6))
    for grid in (land.near, land.far):
        for k in range(len(grid.values)):
            x, y = grid.west + (k % grid.n + 0.5) * grid.cell, grid.north - (k // grid.n + 0.5) * grid.cell
            if -half < x < half and 2 < y < 6:
                grid.values[k] = 11.0
    with pytest.MonkeyPatch.context() as m:
        m.setattr(maps, "around", lambda *a: (outlines, STREET))
        m.setattr(sums.Land, "round", lambda *a: land)
        return sums.work_out(0.0, 0.0)


def test_a_home_that_stands_back_is_still_behind_its_terrace():
    row = stood_back(10)
    north = reader(side_of(row, 0)["air"])
    assert row["top"] == 4 and north(4, 180) > 35, "the scan has the roof 5 m behind the outer wall, and the home is right behind whoever sits there"
    assert north(4, 226) > 25 and north(4, 270) < 5 and north(4, 300) < 5, "beside it the sun comes in as before"


def with_roofs(high: float, *lower: tuple[float, float, float]) -> dict:
    """A home from 12 m south to 6 m north, `high`, with parts of its roof, from one y to another, at a height of their own: one outline, as the map has it."""
    land, outlines = town((box("home", -10, -12, 10, 6), high))
    for grid in (land.near, land.far):
        for k in range(len(grid.values)):
            x, y = grid.west + (k % grid.n + 0.5) * grid.cell, grid.north - (k // grid.n + 0.5) * grid.cell
            for south, north, at in lower:
                if -10 < x < 10 and south < y < north:
                    grid.values[k] = at
    with pytest.MonkeyPatch.context() as m:
        m.setattr(maps, "around", lambda *a: (outlines, STREET))
        m.setattr(sums.Land, "round", lambda *a: land)
        return sums.work_out(0.0, 0.0)


def test_behind_a_balcony_over_an_extension_the_whole_house_goes_up():
    # Four floors to the street, and behind them one floor more, 6 m deep. The first floor's balcony hangs on the house, not on the end of the extension.
    row = with_roofs(12.2, (0, 6, 3.2))
    north = reader(side_of(row, 0)["air"])
    assert row["top"] == 3
    assert [north(n, 180) for n in (1, 2)] == [90, 90], "no sun of June, 62 degrees high, comes over the floors above"
    assert 35 < north(3, 180) < 62, "on the top floor there is only its own"
    assert max(north(n, az) for n in (1, 2) for az in (270, 300)) < 5, "and the evening sun comes in from beside the house as before"


def test_a_floor_that_the_scan_has_at_its_wall_keeps_what_the_scan_has_above_it():
    # The top floor of four stands 5 m back: over it the third floor's balcony has the sun of June at noon.
    row = with_roofs(12.2, (1, 6, 9.2))
    north = reader(side_of(row, 0)["air"])
    assert row["top"] == 3 and north(2, 180) < 62 and north(1, 180) == 90


def test_of_a_building_whose_height_is_guessed_nobody_knows_what_is_above():
    row = worked([(box("home", -5, -6, 5, 6, since=2024), 0.0), (box("near", 20, -6, 40, 6), 9.0)])
    assert row["top"] is None and all(height < 62 for height in (reader(side_of(row, 0)["air"])(n, 180) for n in (5, 9)))


def test_no_home_is_behind_a_terrace_past_the_end_of_its_wall():
    row = stood_back(2)
    north = reader(side_of(row, 0)["air"])
    assert row["top"] == 4 and north(4, 180) > 35 and north(4, 236) < 5 and north(4, 124) < 5, "of a home 4 m wide half the terrace sees past its corner"
    # At its left end, for who looks out to the north: 1 m of the home on that hand, the west, and 4 m on the other.
    relief = sky.Relief(*town((box("far", 60, 60, 70, 70), 5.0)))
    [seen], _ = sky.look(relief, 0.0, 7.5, [12.0], 0.0, (0.0, 1.0), sky.TERRACE, home=([1.5], 1.0, 4.0))
    at = lambda az: seen[(az - sky.FIRST) // sky.STEP]
    assert at(236) == 0 and at(180) == pytest.approx(45) and at(124) == pytest.approx(math.degrees(math.atan(math.cos(math.radians(56)))), abs=0.1)


def test_floors_are_as_high_as_fit_under_the_roof_and_three_metres_at_most():
    for high, floors in ((13.0, 2.54), (15.0, 2.94), (15.9, 3.0), (6.5, 3.0), (4.5, 2.5)):
        land, outlines = town((HOME, high))
        relief = sky.Relief(land, outlines)
        assert relief.storey(HOME, 0.0, relief.floors(HOME, 0.0)) == pytest.approx(floors, abs=0.01), high


def test_the_map_is_told_how_high_a_floor_is_where_that_is_not_three_metres():
    assert worked([(HOME, 13.0)])["plan"]["storey"] == 254, "in centimetres"
    assert "storey" not in worked([(HOME, 15.9)])["plan"], "three metres goes without saying"
    assert "storey" not in worked([(HOME, 0.0)])["plan"], "nor where the scan has no roof to count them under"


def test_a_window_is_not_over_a_neighbour_s_roof_that_only_floors_of_three_metres_would_bring_it_over():
    # Five floors in 14.3 m, and against it a house of 12.5 m: the top floor's window begins at 12.2 m, not at 13.
    row = worked([(box("home", -5, -6, 5, 6), 14.3), (box("next", 5, -6, 15, 6), 12.5)])
    assert row["top"] == 4 and not [s for s in row["sides"] if 45 < s["az"] < 135]


def test_a_garden_ends_at_the_next_house_and_where_there_is_none_it_is_the_terrace():
    land, outlines = town((HOME, 6.0), (box("behind", -20, 7.5, 20, 20), 9.0))
    relief = sky.Relief(land, outlines)
    north = next(s for s in sides(walls(HOME, outlines, STREET), 0, 0) if round(s.az) == 0)
    assert sky.garden_sky(relief, north, outlines, STREET, 0.0) is None
    row = worked([(HOME, 6.0), (box("behind", -20, 7.5, 20, 20), 9.0)])
    assert len(side_of(row, 0)["air"]["sky"]) == row["top"] + 1


def test_the_same_without_trees_is_kept_where_they_take_an_hour_and_only_there():
    avenue = [(x, -16, 3, 12) for x in range(-40, 41, 5)]
    row = worked([(HOME, 9.0)], trees=avenue)
    south, north = side_of(row, 180), side_of(row, 0)
    assert reader(south)(0, 180) > 30 and reader(south["bare"])(0, 180) == 0 and "bare" not in north
    assert "bare" not in side_of(worked([(HOME, 9.0)], trees=[(0, -16, 1, 12)]), 180), "one tree takes less"


def test_a_deck_is_no_house_that_was_built_since():
    row = [(box("a", -30, 15, -20, 25), 11.0), (box("b", -10, 15, 0, 25), 11.0)]
    relief, at = look(*town(WHOLE, (box("deck", -60, -40, 60, -21), 1.0), *row))
    assert relief.guessed == [] and at(0, 180) == 0


def test_a_building_the_scan_left_out_has_a_guessed_height_whatever_its_age():
    relief, _ = look(*town(WHOLE, (box("old", 20, -5, 30, 5, since=1950), 9.0), (box("by", 20, 12, 30, 22), 8.0), hole=lambda x, y: 18 < x < 32 and -8 < y < 8))
    assert relief.guessed == ["old"]


def test_a_wall_only_just_within_reach_counts_for_the_width_of_a_home():
    deep = box("deep", -20, -2, 20, 19.5)
    north = next(s for s in sides(walls(deep, [deep], []), 3, 0) if round(s.az) == 0)
    assert north.length == pytest.approx(14, abs=0.2) and north.walls[0].middle[0] == pytest.approx(3, abs=0.1)
    assert next(s for s in sides(walls(deep, [deep], []), 18, 0) if round(s.az) == 0).length == pytest.approx(9, abs=0.2)


def test_a_deep_building_s_far_wall_is_its_too_and_one_much_further_is_not():
    deep = box("deep", -6, -4, 6, 24)
    assert [round(s.az) for s in sides(walls(deep, [deep], []), 0, 0)] == [0, 90, 180, 270]
    long = box("long", -6, -4, 6, 40)
    assert [round(s.az) for s in sides(walls(long, [long], []), 0, 0)] == [90, 180, 270]


def test_two_long_walls_at_an_angle_are_two_sides_and_a_cut_corner_is_none():
    bent = Outline("bent", [(-10, 0), (0, 0), (8, 8), (8, 20), (-10, 20)])
    ways = [round(s.az) for s in sides(walls(bent, [bent], []), 0, 8)]
    assert 135 in ways and 180 in ways
    cut = Outline("cut", [(-10, 0), (6, 0), (8, 2), (8, 20), (-10, 20)])
    assert len(sides(walls(cut, [cut], []), 0, 8)) == 4


def test_a_side_is_one_where_only_the_lower_floors_look_on_a_shop_before_it():
    home, shop = box("home", -10, -6, 10, 6), box("shop", 0, -9, 10, -6)

    class Low(Heights):
        over = staticmethod(lambda *a: 1)
    [south] = [s for s in sides(walls(home, [home, shop], STREET, Low()), 0, 0) if round(s.az) == 180]
    assert south.on_street and south.floor == 0 and sorted(w.floor for w in south.walls) == [0, 1]
    assert (south.free(0), south.free(1)) == (pytest.approx(10, abs=0.6), pytest.approx(20, abs=0.1))


def test_floors_stop_at_the_roof():
    for high, top in ((4.5, 1), (6.5, 1), (9.0, 2), (12.5, 3), (15.5, 4)):
        land, outlines = town((HOME, high))
        assert sky.Relief(land, outlines).floors(HOME, 0.0) == top


def test_a_side_counts_as_lit_when_a_third_of_it_is():
    # A 30 m wall, cut in four pieces: a tower right before one end of it takes the sun from two of them, not from the side.
    wide = box("home", -15, -6, 15, 6)
    land, outlines = town((wide, 9.0), (box("tower", 0, -30, 40, -9), 40.0))
    relief = sky.Relief(land, outlines)
    side = next(s for s in sides(walls(wide, outlines, []), 0, 0) if round(s.az) == 180)
    row = sky.side_skies(relief, side, 1, 0.0, 0.0)[0][0]
    assert sky.height(row[(180 - sky.FIRST) // sky.STEP]) < 5


def test_a_letter_keeps_an_angle_and_never_has_to_be_escaped():
    assert len(sky.LETTERS) == 87 == sky.NEVER + 1
    assert not set(sky.LETTERS) & set("\"\\<>&'` ")
    for tenth in range(0, 626):
        assert sky.height(sky.letter(tenth / 10)) == pytest.approx(tenth / 10, abs=0.26 if tenth <= 300 else 0.7)
    assert sky.height(sky.letter(63)) == 90
    assert json.loads(json.dumps(sky.LETTERS)) == sky.LETTERS and len(json.dumps(sky.LETTERS)) == 89


# ------------------------------------------------------------ the services

def test_outlines_are_read_as_corners_and_what_is_no_house_is_left_out():
    square = [[0, 0], [10, 0], [10, 0.001], [10, 10], [0, 10], [0, 0]]
    got = maps.read_outlines({"features": [
        {"id": "GBG.77", "geometry": {"type": "Polygon", "coordinates": [square, [[2, 2], [4, 2], [4, 4], [2, 2]]]}, "properties": {"LBLTYPE": "bijgebouw", "OPNDATUM": "2019-04-02"}},
        {"id": "Buildings.5", "geometry": {"type": "MultiPolygon", "coordinates": [[square], [[[p[0] + 50, p[1]] for p in square]]]}, "properties": {"AREA": 100}},
        {"id": "x.1", "geometry": None, "properties": {}}, {"id": "x.2", "geometry": {"type": "Point", "coordinates": [1, 2]}},
        {"id": "x.3", "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [0, 0]]]}, "properties": None}]})
    assert [(o.id, len(o.ring), len(o.holes), o.outbuilding, o.since) for o in got] == [("77", 4, 1, True, 2019), ("5", 4, 0, False, None), ("5-1", 4, 0, False, None)]
    with pytest.raises(NoAnswer):
        maps.read_outlines({"error": "no"})


def test_at_brussels_border_both_maps_are_asked_and_elsewhere_one():
    assert maps.regions(*to_lambert(51.0400, 4.4700), 130) == ["be-vl"]
    assert maps.regions(*to_lambert(50.8700, 4.3800), 130) == ["be-bru"]
    lat, lon = 50.8783, 4.3                                    # walk north out of Brussels until the border is near
    while maps.regions(*to_lambert(lat, lon), 1) == ["be-bru"]:
        lat += 0.0005
    assert maps.regions(*to_lambert(lat, lon), 130) == ["be-vl", "be-bru"]


def test_heights_that_do_not_come_are_asked_for_again_and_then_are_no_answer():
    waits = []
    flaky = Street(down={"ground-4": 2})
    land = maps.Land.round(*flaky.point, get=flaky, wait=waits.append)
    assert flaky.asked == ["surface-1", "surface-2", "ground-4", "ground-4", "ground-4"] and waits == [1.5, 3.0]
    assert land.ground.at(*flaky.point) == 8.0
    with pytest.raises(NoAnswer):
        maps.Land.round(*flaky.point, get=Street(down={"ground-4": 3}), wait=waits.append)


def test_an_answer_that_is_no_grid_is_no_answer():
    for body in (b"<ows:ExceptionReport/>", tiff(maps.array("f", [0.0] * 16), 4), b"II*\x00broken"):
        with pytest.raises(NoAnswer):
            maps.read_heights(body, 256)


# ------------------------------------------------------------ a made-up street, all the way from the maps

@pytest.fixture(scope="module")
def twelve():
    street = Street()
    return sums.work_out(*street.point, get=street, wait=lambda s: None)


def test_number_12_is_its_own_building_and_not_the_one_next_door(twelve):
    assert twelve["why"] is None and twelve["building"] == Street.HOME
    assert {s["az"]: (s["length"], min(w[4] for w in s["walls"])) for s in twelve["sides"]} == {40: (120, 0), 130: (80, 0), 310: (80, 0)}
    assert [s["street"] is not None and s["street"] <= 14 for s in twelve["sides"]] == [False, False, True]
    assert twelve["back"] == 1 and twelve["top"] == 4 and twelve["guessed"] == 0


def test_a_corner_the_register_gives_as_two_points_is_still_drawn():
    """Buildings were drawn with a corner cut off, up to ten metres of it. Each of two points a hand's breadth apart lies
    on the line between its neighbours, and both were left out."""
    square = [(0.0, 0.0), (10.0, 0.0), (10.0, 9.95), (9.95, 10.0), (0.0, 10.0)]
    assert sums._flat(square, 0.0, 0.0) in ([0, 0, 100, 0, 100, 100, 0, 100], [0, 0, 100, 0, 100, 99, 0, 100], [0, 0, 100, 0, 100, 99, 99, 100, 0, 100])
    assert sums._flat([(0.0, 0.0), (5.0, 0.03), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)], 0.0, 0.0) == [0, 0, 100, 0, 100, 100, 0, 100], "one on a line goes"
    assert len(sums._flat([(0.0, 0.0), (0.05, 0.0), (0.05, 0.05)], 0.0, 0.0)) == 6, "and three are always left"


def test_a_wall_and_a_roof_shade_the_street_as_worked_out_by_hand(twelve):
    """The eye is 1 m before the wall and 1.4 m above its floor, and a floor is 3 m. The row across the street: 9 m high, 22 - 1 = 21 m away, so
    atan(7.6 / 21) = 19.9 degrees from the ground floor, atan(1.6 / 21) = 4.4 from the second. The ridge behind the garden: 11 m high, in the middle
    of a row 10 m deep that begins 34 m from the wall, so atan(9.6 / 38) = 14.2, and atan(3.6 / 38) = 5.4; the scan may have it 0.7 m lower."""
    _, garden, front = twelve["sides"]
    wall, roof, trees = reader(front), reader(garden["bare"]), reader(garden)
    assert [wall(floor, 310) for floor in (0, 2, 4)] == [pytest.approx(19.9, abs=0.9), pytest.approx(4.4, abs=0.6), 0]
    assert [roof(floor, 130) for floor in (0, 2, 4)] == [pytest.approx(14.2, abs=1.3), pytest.approx(5.4, abs=1.3), 0]
    assert trees(0, 130) == pytest.approx(34.3, abs=2.5)


def hours(sky_at, day: tuple[int, int, int], floor: int, lat: float, lon: float) -> float:
    """Hours of sun on one day: every minute at which the sun stands over a skyline."""
    stands = (sun(*day, minute / 60, lat, lon) for minute in range(3 * 60, 22 * 60))
    return sum(alt > max(0, sky_at(floor, az)) for az, alt in stands) / 60


# A long row shades by its top edge, which makes a plane with the eye: the sun is over it when up / outward > 7.6 / 21. At 51.04 degrees north, H
# after its highest and d over the equator, the sun is east -cos d sin H, north .6288 sin d - .7776 cos d cos H, up .7776 sin d + .6288 cos d cos H.
# On 20 March (d = 0) that gives tan H = 2.921: 71.1 degrees, 4.74 hours. The window sees to 82 degrees beside straight out, so from the azimuth
# 228 on, which the sun has 2.72 hours after its highest: 2.02 hours. The rest in the same way, on the second floor with 1.6 m in place of 7.6.
#
# What the hand sum does not know, and no more, is let through. The scan's cells may bring the wall 0.7 m nearer (20.3 m) and the ridge 0.7 m lower: each
# has its two hours, by the same sum. And a tenth of an hour for the sky's steps: the window's end lies somewhere in a step of 2 degrees, so within one
# degree, which the sun passes in 0.07 hours, and a height is kept to a quarter of a degree, 0.03 to 0.07 hours: together, by their squares, 0.1.
# From the fourth floor nothing stands over the eye: it tells the window's end, the horizon, and shade that is where none should be, and never too little shade.
STEPS = 0.1


@pytest.mark.parametrize("day, by_floor", [((2027, 3, 20), {0: (1.99, 2.02), 2: (2.94, 2.95), 4: (3.28, 3.28)}), ((2027, 6, 21), {0: (4.09, 4.14), 2: (5.74, 5.75), 4: (6.32, 6.32)})])
def test_the_hours_over_the_wall_across_the_street_are_those_worked_out_by_hand(twelve, day, by_floor):
    front = reader(twelve["sides"][2])
    for floor, (nearer, by_hand) in by_floor.items():
        assert nearer - STEPS <= hours(front, day, floor, twelve["lat"], twelve["lon"]) <= by_hand + STEPS, floor


# The ridge behind the garden in the same way: up / outward > 9.6 / 38, and nothing after the azimuth 130 + 82 = 212. On 21 December (d = -23.44)
# .4941 cos(H - 21.05) = .3499: the sun comes over the ridge 1.59 hours before its highest, and is past 212 degrees 2.31 hours after it: 3.90.
@pytest.mark.parametrize("day, by_floor", [((2027, 3, 20), {0: (6.33, 6.44), 2: (7.26, 7.35), 4: (7.73, 7.73)}), ((2027, 12, 21), {0: (3.90, 4.07), 2: (5.36, 5.52), 4: (6.15, 6.15)})])
def test_the_hours_over_the_roof_behind_the_garden_are_those_worked_out_by_hand(twelve, day, by_floor):
    without_trees = reader(twelve["sides"][1]["bare"])
    for floor, (by_hand, lower) in by_floor.items():
        assert by_hand - STEPS <= hours(without_trees, day, floor, twelve["lat"], twelve["lon"]) <= lower + STEPS, floor


@pytest.mark.parametrize("day, high, over_the_roof", [((2027, 3, 20), 27.5, True), ((2027, 1, 21), 4.5, False)])
def test_the_sun_comes_over_the_roof_behind_the_garden_in_march_and_not_in_january(twelve, day, high, over_the_roof):
    garden = twelve["sides"][1]
    at = min((sun(*day, minute / 60, twelve["lat"], twelve["lon"]) for minute in range(6 * 60, 14 * 60)), key=lambda s: abs(s[0] - 130))
    assert at == (pytest.approx(130, abs=0.2), pytest.approx(high, abs=0.3))
    assert (at[1] > reader(garden["bare"])(0, 130)) is over_the_roof and at[1] < reader(garden)(0, 130), "the garden's trees take what the roof leaves"


def test_a_row_is_small_and_the_drawing_is_in_it(twelve):
    whole = json.dumps(twelve, separators=(",", ":"))
    assert len(whole) < 7000
    drawn = twelve["plan"]
    assert len(drawn["home"][0]) == 8 and len(drawn["houses"]) >= 3 and drawn["streets"]
    reach = drawn["reach"]
    assert all(abs(v) <= reach + 1 for _, ring in drawn["houses"] for v in ring)


def test_a_point_in_no_building_gives_the_drawing_and_the_reason_and_asks_for_no_heights():
    town_ = Street()
    row = sums.work_out(*town_.on_map(0, 6), get=town_)            # out on the street
    assert (row["why"], row["building"], row["sides"]) == ("none", None, []) and row["plan"]["houses"]
    reach, nearest = row["plan"]["reach"], sorted(row["plan"]["houses"], key=lambda h: min(math.hypot(*c) for c in zip(h[1][::2], h[1][1::2])))[:4]
    assert reach > 320 and all(max(map(abs, ring)) < reach for _, ring in nearest), "a person is asked which one it is: the nearest are whole"
    assert town_.asked == ["GRB:GBG", "GRB:WBN"]


def test_an_address_the_register_does_not_know_gets_the_drawing_only_until_a_person_points_at_the_building():
    town_ = Street()
    row = sums.work_out(*town_.point, get=town_, known=False)
    assert (row["why"], row["building"], row["sides"]) == ("address", None, [])
    row = sums.work_out(*town_.on_map(0, 6), get=town_, known=False, wanted=Street.HOME, wait=lambda s: None)
    assert row["why"] is None and [s["az"] for s in row["sides"]] == [40, 130, 310]


def test_a_pin_s_building_is_the_home_s_where_the_register_s_nearest_address_stands_in_it_too():
    town_ = Street()
    x, y = town_.point
    row = sums.work_out(x, y, get=town_, known=False, also=(x + 1, y), wait=lambda s: None)
    assert (row["why"], row["building"]) == (None, Street.HOME)
    row = sums.work_out(x, y, get=town_, known=False, also=town_.on_map(0, 6))
    assert (row["why"], row["building"], row["sides"]) == ("address", None, []) and row["plan"]["houses"]


def test_what_the_point_stands_for_and_the_kind_of_home_reach_the_search_for_its_building(monkeypatch):
    town_, asked = Street(), []
    monkeypatch.setattr(sums, "find", lambda x, y, outlines, *more: asked.append(more) or (None, "none"))
    sums.work_out(*town_.point, get=town_, unit=True, flat=False)
    assert asked == [(None, True, False)]


def test_half_an_answer_is_none():
    town_ = Street(down={"surface-2": 9})
    with pytest.raises(NoAnswer):
        sums.work_out(*town_.point, get=town_, wait=lambda s: None)
