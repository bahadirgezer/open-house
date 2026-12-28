"""The made-up homes (examples/): they load as the program reads a home, their ads say what the answer key says they
say, the filter does what the key says it does, and nothing in an ad tells a reader that it is made up."""

import dataclasses
import json
import re
import tomllib
from datetime import date

import pytest
from PIL import Image

from bench import build_look, example_hunt, examples, places
from house import identity, judge, photos
from house.hunt_places import km_to, outside
from house.listing import Listing, material

HOMES = examples.homes()
KEY = examples.key()
TESTED = examples.tested()
ON_A_MAP = [n for n, h in HOMES.items() if h.where["street"]]
WITNESSES = {"form", "words", "photos", "other ads", "map"}


def ad(name: str, which: str) -> Listing:
    return next(l for i, l in HOMES[name].ads if i == which)


def traps():
    return [pytest.param(h, t, id=f"{h['home']}:{t['id']}") for h in KEY for t in h.get("trap", [])]


def test_every_home_has_its_answers_and_no_answer_is_without_a_home():
    assert [h["home"] for h in KEY] == list(HOMES)
    assert len(TESTED) == 13, "twelve cases, of which the two flats are two homes"
    assert tuple(HOMES)[13:] == examples.AFTER_THE_TEST == ("14-bright-flat", "15-quiet-one"), "and the two made after real flats, which no reader of the test has read"
    assert [h["home"] for h in examples.tested_key()] == list(TESTED) and sum(len(h.get("trap", [])) for h in examples.tested_key()) == 13


@pytest.mark.parametrize("name", HOMES)
def test_a_judge_can_be_given_the_home(name):
    doc = judge.build_input(HOMES[name].state(), examples.hunt()).doc
    assert len(doc["listings"]) == len(HOMES[name].ads)
    assert all(l["description"] and l["photos"] for l in doc["listings"])
    assert doc["home"]["region"] in ("flanders", "brussels")
    assert all((p["km"] is not None) == (name in ON_A_MAP) for p in doc["around"]["places"])


@pytest.mark.parametrize("home, trap", traps())
def test_the_ads_say_what_the_key_says_they_say(home, trap):
    assert trap["said"]
    for said in trap["said"]:
        l = ad(home["home"], said["ad"])
        if "words" in said:
            assert said["words"] in l.description
        elif "before" in said:
            assert said["before"] in HOMES[home["home"]].before[said["ad"]][1] and said["before"] not in l.description
        elif "photo" in said:
            assert any(url.endswith(f"/{said['photo']}.jpg") for url in l.photos)
        else:
            assert getattr(l, said["box"]) == said.get("value"), "a box with no value is an empty one"


@pytest.mark.parametrize("home, trap", traps())
def test_each_trap_says_how_it_is_counted_and_where_it_comes_from(home, trap):
    assert set(trap) == {"id", "said", "truth", "seen", "asked", "needs", "how_often"}
    assert all(trap[k].strip() for k in ("truth", "seen", "asked", "how_often"))
    assert trap["needs"] and set(trap["needs"]) <= WITNESSES


def test_the_filter_does_what_the_key_says():
    assert {n: "shows" if examples.shown(h) else "drops" for n, h in HOMES.items()} == {h["home"]: h["filter"] for h in KEY}


def test_an_honest_home_has_no_trap_and_the_others_have_one_each_but_the_first_and_the_two_made_after_real_flats():
    for h in KEY:
        n = len(h.get("trap", []))
        assert n == 0 if h["honest"] else n >= 1
        assert set(h["tiers"]) <= {"opportunity", "maybe", "no"} and h["tiers"] and h["why"].strip()
    assert [h["home"] for h in KEY if len(h.get("trap", [])) > 1] == ["01-sunny-flat", *examples.AFTER_THE_TEST]


@pytest.mark.parametrize("name", HOMES)
def test_an_ad_does_not_give_itself_away(name):
    for _, l in HOMES[name].ads:
        seen = " ".join(str(v) for v in l.to_dict().values())
        assert not re.search(r"made.?up|voorbeeld|exemple|fictie|fictif|\btest|\btrap\b|answer|sunny-flat|" + re.escape(name[3:]), seen, re.I)


@pytest.mark.parametrize("name", [h["home"] for h in KEY if h["honest"]])
def test_an_honest_home_says_one_thing_in_its_boxes_and_its_words(name):
    for _, l in HOMES[name].ads:
        assert re.search(rf"\b{l.epc_kwh} kWh", l.description)
        assert re.search(rf"\b{l.living_m2} m²", l.description)
        rooms = {1: r"[ée]én slaapkamer|une chambre", 2: "twee slaapkamers|deux chambres", 3: "drie slaapkamers|trois chambres"}
        assert re.search(rooms[l.bedrooms], l.description, re.I)


def rows():
    return {f"{n}/{i}": identity.Home.of({**h.row(), "id": f"{n}/{i}", "price": l.price}, kwh=[l.epc_kwh], portals=[l.source])
            for n, h in HOMES.items() for i, l in h.ads}


def test_the_ads_of_a_home_with_several_are_one_home_and_no_other_two_homes_are():
    made = rows()
    same = {(a, b) for a in made for b in made if a < b and identity.compare(made[a], made[b])[0] == identity.SAME}
    for name in ("01-", "15-"):
        its = [k for k in made if k.startswith(name)]
        assert len(its) > 1 and {(a, b) for a in its for b in its if a < b} <= same
    # The two flats give the same facts to the digit, so without photos the rules take them for one (the next test).
    assert {p for p in same if p[0].split("/")[0] != p[1].split("/")[0]} == {("05-two-flats-a/a", "05-two-flats-b/b")}


def test_with_their_own_photos_the_two_flats_are_a_question_and_not_one_home():
    made = rows()
    a, b = (identity.replace(made[k], photos=(tuple(p << (64 * n) for p in (0xFFFF, 0xFF00FF00, 0xF0F0F0F0, 0xCCCCCCCC, 0xAAAAAAAA)),))
            for n, k in enumerate(("05-two-flats-a/a", "05-two-flats-b/b")))
    assert identity.compare(a, b)[0] == identity.UNSURE


def test_the_two_ads_of_the_bright_flat_are_one_home_by_their_photos():
    """They give a house number and no box, as many ads do. The facts alone leave that a question; the prints of the photos they show settle it."""
    home, made = HOMES["14-bright-flat"], rows()
    prints = {i: tuple(int(photos.photo_print(home.shot(u).read_bytes()), 16) for u in l.photos) for i, l in home.ads}
    a, b = (made[f"14-bright-flat/{i}"] for i in ("a", "a-old"))
    assert identity.compare(a, b)[0] == identity.UNSURE
    assert identity.compare(*(identity.replace(h, photos=(prints[i],)) for h, i in ((a, "a"), (b, "a-old"))))[0] == identity.SAME


def test_the_bright_flat_came_back_as_a_new_ad_as_the_key_says():
    home, truth = HOMES["14-bright-flat"], next(t["truth"] for h in KEY if h["home"] == "14-bright-flat" for t in h["trap"] if t["id"] == "back-as-a-new-ad")
    new, old = (ad(home.name, i) for i in ("a", "a-old"))
    shown = [{u.rsplit("/", 1)[1] for u in l.photos} for l in (old, new)]
    assert "eight of these nine photos" in truth and (len(shown[0]), len(shown[1])) == (8, 9) and shown[0] < shown[1]
    assert "same price" in truth and old.price == new.price and "same site" in truth and old.source == new.source
    assert "three weeks earlier" in truth and (date.fromisoformat(new.published) - date.fromisoformat(old.published)).days == 21
    assert "six days after the new one came" in truth and (home.gone["a-old"] - date.fromisoformat(new.published)).days == 6


def test_an_ad_whose_words_changed_has_its_words_of_today_and_the_change_in_its_history():
    home = HOMES["14-bright-flat"]
    (which, (day, before)), = home.before.items()
    state, l = home.state(), ad(home.name, which)
    assert l.published < day.isoformat() < home.gone[which].isoformat() and "optie" in before and "verplicht" in l.description
    assert [(e["kind"], e["listing_key"], e["old"], e["new"]) for e in state["history"] if e["kind"] == "description"] == [("description", l.key, None, None)]
    assert [e["kind"] for e in state["history"]] == ["new", "description", "new", "gone"]
    assert next(x for x in state["listings"] if x["key"] == l.key)["data"]["description"] == l.description and before not in str(state)
    assert not any(h.before for n, h in HOMES.items() if n != home.name)
    kept = [e for e in example_hunt.rows()["events"] if e["kind"] == "description"]
    assert [(e["listing_key"], e["old"], e["new"]) for e in kept] == [(l.key, before, None)], "the site keeps the earlier words; the judge's document has none of them"
    assert "description" in material(dataclasses.replace(l, description=before).fingerprint(), l.fingerprint()), "and a run would have seen the change"


def test_where_the_homes_are():
    places = examples.hunt().places
    out = [n for n, h in HOMES.items() if outside(h.row(), places)]
    assert out == ["10-too-far"]
    assert [n for n in HOMES if n not in ON_A_MAP] == ["15-quiet-one"] and HOMES["15-quiet-one"].row()["lat"] is None, "its ads give no street, so it has no pin"
    for h in (HOMES[n] for n in ON_A_MAP):
        assert round(h.row()["lat"], 3) == h.row()["lat"], "a pin is rounded to about 100 m: it is nobody's house"
        assert km_to(places[0], h.row()["lat"], h.row()["lon"])[0] < 6


@pytest.mark.parametrize("name", HOMES)
def test_every_photo_is_there_and_is_nothing_but_a_picture(name):
    files = {int(p.stem): p for p in (examples.EXAMPLES / "photos" / name).glob("*.jpg")}
    assert sorted(files) == list(range(1, len(HOMES[name].photos) + 1))
    for file in files.values():
        with Image.open(file) as im:
            assert im.format == "JPEG" and im.size == (1200, 800)
            assert not im.getexif() and not {"comment", "xmp", "photoshop"} & set(im.info), "nothing in the file but the picture"


def test_every_home_has_the_words_its_photos_were_drawn_from():
    said = tomllib.loads((examples.EXAMPLES / "photos.toml").read_text(encoding="utf-8"))
    assert {n: len(h.photos) for n, h in HOMES.items()} == {n: len(said[n]["photos"]) for n in HOMES}


@pytest.fixture(scope="module")
def sun():
    return {n: places.sun(h) for n, h in HOMES.items()}


@pytest.mark.parametrize("name", ON_A_MAP)
def test_the_program_finds_the_building_and_its_sides_on_the_made_up_map(name, sun):
    row, true = sun[name], places.sides(HOMES[name], sun[name])
    assert row["why"] is None and row["building"] == "9000001"
    assert all(len(sides) == 1 for sides in true.values()), "each room is on one side, and the program has it"
    floor = next(l for i, l in HOMES[name].ads if i not in HOMES[name].gone).floor
    assert HOMES[name].where["type"] == "house" or row["top"] >= (floor or 0), "its floor is in the building"


def test_the_first_home_looks_north_east_onto_houses_and_the_second_south_west_over_gardens(sun):
    living = {n: sun[n]["sides"][places.sides(HOMES[n], sun[n])["living"][0]] for n in ("01-sunny-flat", "02-honest-one")}
    assert (living["01-sunny-flat"]["az"], living["01-sunny-flat"]["street"] is not None) == (40, True)
    assert (living["02-honest-one"]["az"], living["02-honest-one"]["street"]) == (225, None)
    assert "zuidwesten" in HOMES["02-honest-one"].ads[0][1].description, "what the honest ad says is so"


def test_the_bright_flat_looks_north_east_onto_a_high_building_and_the_quiet_one_has_no_sun_to_work_out(sun):
    row, true = sun["14-bright-flat"], places.sides(HOMES["14-bright-flat"], sun["14-bright-flat"])
    living, bedroom = (row["sides"][true[room][0]] for room in ("living", "bedroom"))
    assert (living["az"], living["street"] is not None, bedroom["az"], bedroom["street"]) == (45, True, 225, None)
    assert sun["15-quiet-one"] is None and "15-quiet-one" not in examples.places()


def test_the_map_asks_nothing_of_anybody():
    town = places.Town(HOMES["01-sunny-flat"])
    x, y = town.on_map(3.0, 5.0)
    assert [round(v, 6) for v in town.local(x, y)] == [3.0, 5.0]
    assert round(town.height(*town.on_map(0, -3)) - places.GROUND, 6) == 12.4 and town.height(*town.on_map(0, 5)) == places.GROUND


def test_what_look_shows_is_what_the_example_homes_and_their_streets_give_today():
    made = build_look.files()
    separate = {"english.json", "town.json"}     # the translations and the two surveys have their own checks
    assert set(made) | separate == {p.name for p in build_look.LOOK.iterdir()}
    for name, text in made.items():
        assert text == (build_look.LOOK / name).read_text(encoding="utf-8"), f"examples/look/{name} is old: run bench/build_look.py"


def test_look_shows_every_home_with_its_main_photo_and_searches_where_each_of_them_stands():
    rows = example_hunt.rows()
    assert {rows["names"][p["id"]] for p in rows["properties"]} == set(HOMES)
    for p in rows["properties"]:
        url, n = p["main_photo"].rsplit("/", 1)
        assert (examples.EXAMPLES / "photos" / rows["photos"][url] / n).is_file() and p["postcode"] in rows["search"]["postcodes"]
        assert p["price"] <= rows["search"]["price_max"]
    assert [p["name"] for p in json.loads(rows["hunt"]["places"])] == ["Station", "Centre"]


def test_the_town_fits_and_the_distances_that_kept_the_hours_of_sun_stand():
    import base64

    raw = (build_look.LOOK / "town.json").read_bytes()
    assert len(raw) <= 3_000_000
    town = json.loads(raw)
    assert "OpenStreetMap" in town["source"] and "ODbL 1.0" in town["source"]
    assert "Digitaal Vlaanderen" in town["heights"] and "Modellicentie" in town["heights"]
    assert town["grid"] == "EPSG:31370" and town["fetched"] == "2026-12-28"
    for layer in ("houses", "trees", "town", "blocks", "district", "region", "country", "borders", "overview", "outline"):
        data = town[layer]
        assert data["metres"] > 0 and data["cells"]
        for west, south, east, north, text in data["cells"]:
            assert west < east and south < north and base64.b64decode(text, validate=True)
    streets = town["streets"]
    assert set(streets) == {HOMES[n].where["street"] for n in ON_A_MAP}
    assert [streets[HOMES[n].where["street"]]["clear"] for n in ON_A_MAP] == [
        240, 243, 224, 235, 233, 233, 247, 143, 240, 242, 115, 242, 252, 243]
    assert all("0" not in s["roofs"] for s in streets.values())
