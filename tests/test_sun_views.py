"""What is drawn and said of the view from each side (house/sun/views.py), on made-up towns whose views can be told by hand."""

import json

import httpx
import pytest
from PIL import Image

from house.place import NoAnswer
from house.sun import views
from tests.neighbourhood import box, town

HOME = (box("home", -10, -5, 10, 5), 15.0)                              # twenty metres wide, five floors; its long sides look north and south
STREET = [box("street", -120, -13, 120, -5)]                              # along the south


def row(**more) -> dict:
    return {"x": 0.0, "y": 0.0, "lat": 50.862, "lon": 4.39, "building": "home", "sides": [side(180), side(0, street=None)], **more}


def side(az: int, street: int | None = 0, floor: int = 0, **more) -> dict:
    y = -50 if az == 180 else 50
    return {"az": az, "length": 200, "street": street, "court": 0, "walls": [[-100, y, 100, y, floor]], **more}


def scene(*others, trees=(), lines=(), **more) -> views.Scene:
    land, outlines = town(HOME, *others, trees=trees)
    return views.Scene(row(), land, outlines, STREET, lines=lines, **more)


def look(sc: views.Scene, az: int = 180, floor: int = 2):
    s = side(az, street=0 if az == 180 else None)
    im, seen = views.view(sc, s, "A", floor)
    return im, views.said(seen, s), seen


def test_the_houses_opposite_are_told_by_how_far_and_how_high():
    text = look(scene((box("row", -60, -35, 60, -25), 9.0)))[1]
    assert "Straight ahead: houses 19 m away, 3 floors" in text or "Straight ahead: houses 20 m away, 3 floors" in text, text


def test_left_and_right_are_those_of_someone_who_looks_out():
    """Out of a south window the east is on the left. A drawing the wrong way round would send every room to the other side."""
    tower = (box("tower", 40, -60, 60, -40), 60.0)
    text = look(scene(tower))[1]
    assert "To the left: a tower" in text and "a tower" not in text.split("To the right:")[1], text
    west = look(scene((box("tower", -60, -60, -40, -40), 60.0)))[1]
    assert "a tower" in west.split("To the right:")[1] and "a tower" not in west.split("To the right:")[0], west


def test_the_other_side_sees_none_of_it():
    sc = scene((box("row", -60, -35, 60, -25), 9.0))
    assert "open, nothing built within 100 m" in look(sc, 0)[1]


def test_a_house_lower_than_the_window_is_said_to_be():
    sc = scene((box("shed", -60, -35, 60, -25), 4.0))
    assert "lower than this window" in look(sc, floor=4)[1] and "lower than this window" not in look(sc, floor=0)[1]


def test_trees_are_told_and_do_not_hide_what_is_behind_them():
    sc = scene((box("row", -60, -55, 60, -45), 12.0), trees=[(x, -30, 5, 9) for x in range(-30, 31, 6)])
    text = look(sc)[1]
    assert "houses" in text and "trees" in text, text


def test_a_street_is_named_only_for_a_side_that_stands_on_it():
    lines = [("Kerkstraat", [(-120, -9), (120, -9)])]
    sc = scene(lines=lines)
    assert look(sc)[1].startswith("on Kerkstraat") and look(sc, 0)[1].startswith("not on a street")


def test_the_picture_shows_sky_over_ground_and_a_wall_where_one_stands():
    sc = scene((box("wall", -80, -30, 80, -20), 30.0), aerial=[(100.0, Image.new("RGB", (400, 400), (90, 130, 70)))])
    im = look(sc)[0]
    assert im.size == (views.WIDE * views.SCALE, views.TALL * views.SCALE)
    middle = im.width // 2 + 40
    assert im.getpixel((middle, 60)) not in (views.SKY, (90, 130, 70)), "the wall reaches over the eye"
    other = look(sc, 0)[0]
    assert other.getpixel((middle, 60)) == views.SKY and other.getpixel((middle, other.height - 60)) != views.SKY


def test_views_go_two_on_a_page_and_a_long_heading_loses_only_its_accents():
    one = Image.new("RGB", (900, 400), "white")
    made = views.pages([("#d1495b", "A: Chaussée d'Été", one)] * 3)
    assert len(made) == 2 and made[0].height > made[1].height
    assert views.bare("Chaussée d'Été") == "Chaussee d'Ete"


# ---------------------------------------------------------------- the streets by name

def answered(features):
    return lambda url, params: httpx.Response(200, json={"features": features})


def test_streets_are_read_with_both_their_names_and_a_line_without_one_is_left_out():
    line = {"type": "LineString", "coordinates": [[0, 0], [50, 0]]}
    both = {"properties": {"STRNAMEFRE": "Rue Haute", "STRNAMEDUT": "Hoogstraat", "LSTRNM": "Hoogstraat", "RSTRNM": "Hoogstraat"}, "geometry": line}
    none = {"properties": {"LSTRNM": None, "RSTRNM": None}, "geometry": line}
    x, y = 149000.0, 170000.0                                           # Brussels
    names = {n for n, _ in views.named(x, y, 100, answered([both, none]))}
    assert names and all("Hoogstraat" in n for n in names)


def test_an_answer_that_is_no_list_of_streets_is_no_answer():
    with pytest.raises(NoAnswer):
        views.named(149000.0, 170000.0, 100, lambda url, params: httpx.Response(200, content=json.dumps({"error": 1}).encode()))


def test_the_street_at_a_point_is_the_nearest_one_and_none_far_off():
    lines = [("Kerkstraat", [(0, 0), (100, 0)]), ("Molenstraat", [(0, 40), (100, 40)])]
    assert views.street_at(lines, 50, 5) == "Kerkstraat" and views.street_at(lines, 50, 30) == "Molenstraat" and views.street_at(lines, 50, 90) is None
