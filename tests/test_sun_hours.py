"""The hours of sun of a building that somebody gives by its corners and height (house/sun/hours.py), anywhere on earth: against geometry worked out
here with another program's sun (tests/neighbourhood.py `sun`), against the site's numbers, and against the program's own sums over the same street."""

import math
import random
from datetime import datetime, timedelta, timezone

import pytest

from house.sun import maps, sums
from house.sun.hours import Building, sun_at, sun_hours
from house.sun.lambert import grid_turn
from house.sun.sky import FIRST, height
from tests.neighbourhood import Street, sun, town
from tests.neighbourhood import box as outline

MECHELEN = {"latitude": 51.03, "longitude": 4.48}


def box(name, west, south, east, north, high, **more):
    return Building(name, [(west, south), (east, south), (east, north), (west, north)], high, **more)


def moments(latitude, longitude=0.0):
    """Where the sun stands at the moments that count, by month: three days, every ten minutes, when it is over half a degree."""
    return [[(az, high) for day in (5, 15, 25) for k in range(144) for az, high in [sun(2027, month, day, (k + 0.5) / 6, latitude, longitude)] if high > 0.5]
            for month in range(1, 13)]


def by_hand(latitude, faces, over=lambda beside: 0.0):
    """Hours a day by month, straight from where the sun stands. `over`: how high the skyline is, in degrees, so far to the right of straight out.
    A window sees 82 degrees to either side, and one more, as skylines go by steps of two."""
    return [sum(abs(beside) < 83 and high > over(beside) for az, high in month for beside in [(az - faces + 180) % 360 - 180]) / 18 for month in moments(latitude)]


def close(got, want, by=0.15):
    assert max(abs(a - b) for a, b in zip(got, want, strict=True)) <= by, f"{got}, not {[round(w, 2) for w in want]}"


def turned(b: Building, degrees: float) -> Building:
    """The same building with the whole street turned clockwise about (0, 0)."""
    s, c = math.sin(math.radians(degrees)), math.cos(math.radians(degrees))
    return Building(b.name, [(x * c + y * s, y * c - x * s) for x, y in b.corners], b.height)


HOME = box("home", -5, -4, 5, 4, 9)


# ------------------------------------------------------------ where the sun stands

@pytest.mark.parametrize("latitude, longitude", [(51.03, 4.48), (0.0, 0.0), (-33.9, 151.2), (64.1, -21.9), (-54.8, -68.3), (35.7, 139.7)])
def test_the_sun_stands_where_another_program_has_it(latitude, longitude):
    for month in range(1, 13):
        for hour in range(0, 24, 3):
            az, high = sun_at(datetime(2027, month, 21, hour, 30, tzinfo=timezone.utc), latitude, longitude)
            his, there = sun(2027, month, 21, hour + 0.5, latitude, longitude)
            assert high == pytest.approx(there, abs=0.02)
            assert abs((az - his + 180) % 360 - 180) * math.cos(math.radians(high)) < 0.02


def test_the_sun_is_asked_for_at_a_moment_of_a_clock():
    utc = datetime(2027, 6, 21, 10, tzinfo=timezone.utc)
    assert sun_at(utc, 51, 4) == pytest.approx(sun_at(utc.astimezone(timezone(timedelta(hours=9))), 51, 4))
    with pytest.raises(ValueError, match="which clock"):
        sun_at(datetime(2027, 6, 21, 10), 51, 4)


# ------------------------------------------------------------ against geometry

@pytest.mark.parametrize("latitude", [70.0, 51.0, 35.0, 0.0, -34.0, -55.0])
def test_with_nothing_round_it_a_side_has_the_sun_whenever_that_is_before_it(latitude):
    """In the far north, on the equator, and where the sun stands in the north at noon."""
    found = sun_hours([HOME], "home", 1, latitude=latitude, longitude=0.0)
    assert [(s.faces, s.length) for s in found] == [(0, 10.0), (90, 8.0), (180, 10.0), (270, 8.0)]
    for side in found:
        close(side.window, by_hand(latitude, side.faces), 0.25)


@pytest.mark.parametrize("latitude, faces", [(51.0, 180), (35.0, 180), (-34.0, 0)])
@pytest.mark.parametrize("floor", [0, 1, 2])
def test_a_long_row_across_the_street_shades_by_its_top_edge(latitude, faces, floor):
    """The top edge makes a plane with the eye, 1.4 m over the floor and 1 m before the wall: the sun is over it when it stands higher than
    the row does straight on, times the cosine of how far beside straight out."""
    row = box("row", -120, 19, 120, 29, 12) if faces == 0 else box("row", -120, -29, 120, -19, 12)
    side = next(s for s in sun_hours([HOME, row], "home", floor, latitude=latitude, longitude=0.0) if s.faces == faces)
    close(side.window, by_hand(latitude, faces, lambda beside: math.degrees(math.atan((10.6 - 3 * floor) / 14 * math.cos(math.radians(beside))))), 0.25)


def exact(street, wall, faces, turn, latitude, out, z, sees):
    """Hours by month before a wall, `out` metres from it and `z` high, by where each ray to the sun crosses each outline: from every quarter of a
    metre, and lit when a third of them are."""
    (ax, ay), (bx, by) = wall
    n, way = round(math.dist(*wall) * 4), math.radians(faces - turn)
    eyes = [(ax + (bx - ax) * (k + 0.5) / n + out * math.sin(way), ay + (by - ay) * (k + 0.5) / n + out * math.cos(way)) for k in range(n)]
    edges = [(p, q, b.height - z) for b in street if b.height > z for p, q in zip(b.corners, b.corners[1:] + b.corners[:1])]

    def shut(x, y, dx, dy, rises):
        for (px, py), (qx, qy), up in edges:
            across = dx * (qy - py) - dy * (qx - px)
            if across and 0 < ((px - x) * (qy - py) - (py - y) * (qx - px)) / across * rises < up and 0 <= ((px - x) * dy - (py - y) * dx) / across <= 1:
                return True
        return False
    return [sum(abs((az - faces + 180) % 360 - 180) < sees and 3 * sum(not shut(x, y, math.sin(math.radians(az - turn)), math.cos(math.radians(az - turn)),
                                                                                math.tan(math.radians(high))) for x, y in eyes) >= n
                for az, high in month) / 18 for month in moments(latitude)]


def test_random_streets_have_the_hours_of_exact_geometry():
    """Boxes that stand at any angle, at any latitude. Of 250 such streets 95 months in 100 were within a quarter of an hour a day at a window, and
    the worst was 1.2 hours off: where the sun goes along the edge of a roof, a little changes much."""
    r, off = random.Random(3), {"window": [], "outside": []}
    for _ in range(5):
        latitude, turn, w, d, high = r.choice([60, 51, 35, -34]), r.uniform(0, 360), r.uniform(5, 14), r.uniform(7, 14), r.uniform(9, 15)
        street, floor = [box("home", -w / 2, -d / 2, w / 2, d / 2, high)], r.randint(1, int((high - 3) // 3))
        for n in range(r.randint(2, 6)):
            wide, deep, x, y = r.uniform(5, 40), r.uniform(6, 14), r.uniform(-60, 60), r.uniform(-60, 60)
            if abs(x) < (w + wide) / 2 + 4 and abs(y) < (d + deep) / 2 + 4:
                y = math.copysign((d + deep) / 2 + r.uniform(5, 25), y)
            street.append(box(f"b{n}", x - wide / 2, y - deep / 2, x + wide / 2, y + deep / 2, r.uniform(3, 25)))
        street = [turned(b, -turn) for b in street]
        found = {s.faces: s for s in sun_hours(street, "home", floor, latitude=latitude, longitude=0.0, turn=turn)}
        home = street[0].corners
        assert set(found) == {0, 90, 180, 270}
        for k, faces in enumerate((180, 90, 0, 270)):
            for what, out, up, sees in (("window", 1.0, 1.4, 82), ("outside", 1.5, 1.2, 181)):
                want = exact(street, (home[k], home[(k + 1) % 4]), faces, turn, latitude, out, 3 * floor + up, sees)
                off[what] += [abs(a - b) for a, b in zip(getattr(found[faces], what), want, strict=True)]
    for what, nearly_all, most in (("window", 0.25, 1.2), ("outside", 0.5, 3.0)):
        far = sorted(off[what])
        assert sum(far) / len(far) < 0.12 and far[len(far) * 95 // 100] < nearly_all and far[-1] < most, (what, len(far), sum(far) / len(far), far[-20:])


def test_a_tower_far_away_takes_the_time_the_sun_needs_to_pass_it():
    def december(*tower):
        return next(s for s in sun_hours([HOME, *tower], "home", 1, **MECHELEN) if s.faces == 180).window[11]
    for away in (200, 400):
        # 80 metres wide, and the sun of December goes through 14 or 15 degrees in an hour.
        wide = 2 * math.degrees(math.atan(40 / away))
        assert december() - december(box("tower", -40, -away - 40, 40, -away, 300)) == pytest.approx(wide / 14.2, abs=0.3)


def test_who_sits_outside_sees_more_of_the_sky_than_a_window_but_not_through_the_house():
    for floor in (0, 1):
        north = sun_hours([HOME], "home", floor, **MECHELEN)[0]
        assert north.outside[5] > north.window[5] + 2
    assert north.outside[11] == 0
    # On the ground it is the garden, 2 to 10 metres from the wall: the sun of June comes over the house itself.
    assert sun_hours([HOME], "home", 0, **MECHELEN)[0].outside[5] > sun_hours([HOME], "home", 1, **MECHELEN)[0].outside[5] + 2


# ------------------------------------------------------------ against the site and the program

def voorbeeldstraat(floor, **more):
    """Number 12 of the tests' own street, as somebody would give it: its houses side by side in metres from the middle of its front, y into the
    street, which lies to the north-west. The row behind has a sloping roof: strips of a metre."""
    street, given = Street(), []
    for b in street.blocks:
        strips = [(b.v0 + k, b.v0 + k + 1) for k in range(int(b.v1 - b.v0))] if b.ridge > b.high else [(b.v0, b.v1)]
        given += [box(b.id if len(strips) == 1 else f"{b.id}-{k}", -b.u1, v0, -b.u0, v1, b.at((b.u0 + b.u1) / 2, (v0 + v1) / 2))
                  for k, (v0, v1) in enumerate(strips) if abs(b.u0) < 120]
    return sun_hours(given, street.HOME, floor, latitude=51.04, longitude=4.47, turn=street.FRONT, trees=[(-u, v, r, h) for v, u, r, h in street.trees], **more)


@pytest.mark.parametrize("floor, hours", [(0, [4.2, 4.1, 8.9, 4.9, 4.1]), (1, [4.3, 6.1, 9.2, 7.0, 4.5]), (3, [6.4, 7.7, 9.3, 8.0, 6.3])])
def test_the_garden_side_has_the_hours_that_the_site_shows(floor, hours):
    """The numbers of site/worker/lib/sun-kit.test.ts, where the same street comes through the maps, the skylines' letters and a scan, whose cells of a
    metre move the edges of its trees."""
    found = voorbeeldstraat(floor)
    assert [s.faces for s in found] == [40, 130, 310]
    close([found[1].window[m] for m in (0, 2, 5, 8, 11)], hours, 0.65)


def test_a_window_has_the_hours_that_the_program_finds_in_the_same_street(monkeypatch):
    """A corner house, a lower one against it, a tower and a row across: first through the scan and the letters, then as given."""
    blocks = [("home", -5, -6, 5, 6, 9.3), ("next", 5, -6, 15, 6, 6.0), ("tower", -60, -50, -35, -25, 40.0), ("row", -30, -36, 60, -26, 11.0)]
    land, outlines = town(*((outline(name, *at), high) for name, *at, high in blocks))
    monkeypatch.setattr(maps, "around", lambda *a: (outlines, []))
    monkeypatch.setattr(sums.Land, "round", lambda *a: land)
    row = sums.work_out(0, 0)
    assert row["top"] == 2 and "storey" not in row["plan"]
    over = moments(row["lat"], row["lon"])
    for floor in range(3):
        found = sun_hours([box(*b) for b in blocks], "home", floor, latitude=row["lat"], longitude=row["lon"], turn=grid_turn(row["lon"]))
        own = sorted((s for s in row["sides"] if any(w[4] <= floor for w in s["walls"])), key=lambda s: s["az"])
        assert [s.faces for s in found] == [s["az"] for s in own]
        for mine, side in zip(found, own):
            sky = {FIRST + 2 * (side["first"] + k): height(c) for k, c in enumerate(side["sky"][floor])}
            close(mine.window, [sum(high > sky.get(round(az / 2) * 2, 90) for az, high in month) / 18 for month in over], 0.45)


# ------------------------------------------------------------ what may be given

def test_a_side_is_there_from_the_floor_that_sees_over_the_neighbour():
    street = [HOME, box("next", 5, -4, 13, 4, 6)]
    assert [[s.faces for s in sun_hours(street, "home", n, **MECHELEN)] for n in range(3)] == [[0, 180, 270], [0, 180, 270], [0, 90, 180, 270]]


def test_the_parts_of_a_day_make_the_day_and_are_on_the_clocks_that_were_named():
    def west(**more):
        return next(s for s in sun_hours([HOME], "home", 1, **MECHELEN, **more) if s.faces == 270).window
    parts = [west(between=b, zone="Europe/Brussels") for b in ((0, 11), (11, 17), (17, 24))]
    close([sum(month) for month in zip(*parts)], west(), 0.15)
    assert parts[0] == [0] * 12 and parts[2][5] > 4 and parts[2][11] == 0
    # In June the clocks of Brussels are two hours ahead of UTC.
    assert west(between=(17, 24), zone="Europe/Brussels")[5] == pytest.approx(west(between=(15, 22), zone="UTC")[5], abs=0.01)


def test_a_tree_takes_sun_and_a_building_is_no_garden():
    tree = [(0, -12, 4, 15)]
    bare, shaded = (next(s for s in sun_hours([HOME], "home", 0, trees=t, **MECHELEN) if s.faces == 180) for t in ((), tree))
    assert shaded.window[11] < bare.window[11] - 1 and shaded.outside[5] < bare.outside[5]


def test_a_courtyard_has_sides_of_its_own_with_less_sun():
    block = box("block", -20, -20, 20, 20, 12, courtyards=[[(-6, -6), (6, -6), (6, 6), (-6, 6)]])
    south = [s for s in sun_hours([block], "block", 1, **MECHELEN) if s.faces == 180]
    assert sorted(s.length for s in south) == [12.0, 40.0]
    yard, street = sorted(south, key=lambda s: s.length)
    assert yard.window[11] == 0 < street.window[11] and yard.window[5] < street.window[5]


@pytest.mark.parametrize("gap, window, outside", [(0.9, False, False), (1.0, False, False), (1.2, True, False), (1.5, True, False), (1.7, True, True)])
def test_across_a_narrow_alley_there_is_no_number_and_never_one_from_inside_the_neighbour(gap, window, outside):
    """The eye stands a metre before the wall. In the house across an alley of 90 centimetres it looked out over the far end of that, and had 6 hours in December."""
    home, across = box("home", 0, 0, 8, 10, 9), box("across", -20, -gap - 40, 28, -gap, 11)
    north, east, south, west = sun_hours([home, across], "home", 1, **MECHELEN)
    assert (south.faces, south.length) == (180, 8) and (south.window is not None, south.outside is not None) == (window, outside)
    assert not window or south.window[11] == 0
    assert not outside or south.outside[11] == 0
    assert all(s.window and s.outside for s in (north, east, west)) and east.window[11] < sun_hours([home], "home", 1, **MECHELEN)[1].window[11]
    # From the third floor on the window is over that roof, and the neighbour takes nothing.
    high = box("home", 0, 0, 8, 10, 15)
    assert sun_hours([high, across], "home", 4, **MECHELEN)[2] == sun_hours([high], "home", 4, **MECHELEN)[2]


def test_a_thin_wall_a_narrow_shaft_and_a_tree_against_the_house_hide_the_sun_too():
    home = box("home", 0, 0, 8, 10, 9)
    fence = box("fence", -5, -0.7, 13, -0.5, 3)         # it stands between the wall and the eye, and neither in it
    assert sun_hours([home, fence], "home", 0, **MECHELEN)[2].window is None
    assert sun_hours([home, fence], "home", 1, **MECHELEN)[2] == sun_hours([home], "home", 1, **MECHELEN)[2]
    shaft = box("home", -10, -10, 10, 10, 12, courtyards=[[(-3, 0), (3, 0), (3, 0.9), (-3, 0.9)]])
    inner = [s for s in sun_hours([shaft], "home", 1, **MECHELEN) if s.court]
    assert [s.faces for s in inner] == [0, 180] and all(s.window is None and s.outside is None for s in inner)
    assert sun_hours([home], "home", 1, trees=[(4, -1, 6, 14)], **MECHELEN)[2].window is None


def test_a_corner_of_a_neighbour_in_an_alley_takes_its_own_metres_and_no_more():
    """Less than a third of the wall has the neighbour's corner before it. That part has no sun, and the rest decides."""
    home, corner = box("home", 0, 0, 8, 10, 9), box("corner", 6, -10.9, 16, -0.9, 11)
    alone, beside = sun_hours([home], "home", 1, **MECHELEN)[2], sun_hours([home, corner], "home", 1, **MECHELEN)[2]
    assert beside.window and beside.outside and beside.length == 8
    assert all(a >= b for a, b in zip(alone.window, beside.window)) and 2 < beside.window[11] < alone.window[11]


def test_in_a_very_large_building_nothing_is_lost_and_what_stands_before_it_still_takes_the_sun():
    """No wall is within 20 metres of the middle of a block of 82 by 82. Then all of them count, along their whole length."""
    block, row = box("block", -41, -41, 41, 41, 12), box("row", -300, -61, 300, -46, 30)
    middle, whole = (sun_hours([block, row], "block", 1, **MECHELEN, **more) for more in ({"at": (0, 0)}, {}))
    assert middle == whole and [(s.faces, s.length) for s in middle] == [(0, 82), (90, 82), (180, 82), (270, 82)]
    assert middle[2].window[11] == 0 and sun_hours([block], "block", 1, **MECHELEN, at=(0, 0))[2].window[11] > 7


def test_in_a_long_block_only_the_walls_round_the_home_count_when_it_says_where():
    block, tower = box("block", -60, -5, 60, 5, 9), box("tower", -70, -40, -30, -20, 60)
    whole = sun_hours([block, tower], "block", 1, **MECHELEN)
    west, east = (sun_hours([block, tower], "block", 1, at=(x, 0), **MECHELEN) for x in (-50, 50))
    south = {name: next(s for s in found if s.faces == 180) for name, found in (("whole", whole), ("west", west), ("east", east))}
    assert south["whole"].length == 120 and south["west"].length < 40
    assert south["west"].window[11] < south["east"].window[11] - 2


def test_the_corners_may_go_either_way_round_and_come_back_to_the_first():
    there = HOME.corners
    for corners in (there[::-1], [*there, there[0]], [list(p) for p in there]):
        assert sun_hours([Building("home", corners, 9)], "home", 1, **MECHELEN) == sun_hours([HOME], "home", 1, **MECHELEN)


def test_where_the_street_was_measured_from_does_not_matter():
    street = [HOME, box("row", -60, -30, 30, -20, 14)]
    far = [Building(b.name, [(x + 500_000, y + 5_600_000) for x, y in b.corners], b.height) for b in street]
    assert sun_hours(far, "home", 1, **MECHELEN) == sun_hours(street, "home", 1, **MECHELEN)


def test_storeys_as_high_as_was_said():
    assert len(sun_hours([box("old", -5, -4, 5, 4, 12)], "old", 2, storey=4.0, **MECHELEN)) == 4
    with pytest.raises(ValueError, match="it has 0 to 2"):
        sun_hours([box("old", -5, -4, 5, 4, 12)], "old", 3, storey=4.0, **MECHELEN)


@pytest.mark.parametrize("buildings, asked, says", [
    ([HOME], {"of": "hme"}, "no building is named 'hme'"),
    ([HOME, HOME], {}, "two buildings have the same name"),
    ([Building("home", [(0, 0), (5, 0), (0, 0)], 9)], {}, "fewer than three corners"),
    ([HOME], {"floor": 3}, "has no floor 3: at 9 metres high, with 3 from floor to floor, it has 0 to 2"),
    ([HOME], {"floor": -1}, "has no floor -1"),
    ([box("home", 0, 0, 5, 5, 2)], {}, "it has none"),
    ([HOME], {"latitude": 139.7, "longitude": 35.7}, "nowhere on earth"),
    ([HOME], {"between": (17, 24)}, "on whose clocks"),
    ([HOME], {"between": (22, 6), "zone": "UTC"}, "the earlier one first"),
    ([HOME], {"at": (30, 0)}, "is not in 'home'"),
])
def test_what_makes_no_sense_is_said(buildings, asked, says):
    with pytest.raises(ValueError, match=says.replace("(", r"\(").replace(")", r"\)")):
        sun_hours(buildings, **{"of": "home", "floor": 0, **MECHELEN, **asked})


def test_geojson_uses_a_common_origin_in_metres_and_keeps_courtyards():
    def ring(x):
        return [[x, 0], [x+.0001, 0], [x+.0001, .0001], [x, .0001], [x, 0]]
    polygon = {"type": "Polygon", "coordinates": [ring(0)]}
    home = Building.from_geojson("a", {"type": "Feature", "geometry": polygon, "properties": {"height": "9"}}, origin=(0, 0))
    assert home.corners[2] == pytest.approx((11.132, 11.12)) and home.height == 9
    other = Building.from_geojson("b", {"type": "Polygon", "coordinates": [ring(.0001), [[.00012,.00002],[.00013,.00003],[.00012,.00004],[.00012,.00002]]]}, origin=(0, 0), height=6)
    assert other.corners[0] == home.corners[1] and len(other.courtyards) == 1
    assert sun_hours([home], "a", 0, latitude=0, longitude=0) == sun_hours([Building("a", home.corners, 9)], "a", 0, latitude=0, longitude=0)
    with pytest.raises(ValueError, match="metres"):
        sun_hours([Building("a", ring(0)[:-1], 9)], "a", 0, latitude=0, longitude=0)
    with pytest.raises(ValueError, match="height"):
        Building.from_geojson("a", polygon, origin=(0, 0))
    with pytest.raises(ValueError, match="shared origin"):
        Building.from_geojson("a", polygon, origin=(1, 1), height=9)
    with pytest.raises(ValueError, match="Polygon"):
        Building.from_geojson("a", {"type": "MultiPolygon"}, origin=(0, 0), height=9)
    with pytest.raises(ValueError, match="close"):
        Building.from_geojson("a", {"type": "Polygon", "coordinates": [ring(0)[:-1]]}, origin=(0, 0), height=9)
