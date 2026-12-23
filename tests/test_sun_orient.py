"""What the reader of rooms is shown, and which of its answers stand (house/sun/orient.py). No network: the maps are Voorbeeldstraat 12's,
made up (tests/neighbourhood.py), the photos and the pictures from the air are drawn here."""

import copy
import hashlib
import io
import json
from pathlib import Path

import httpx
import pytest
from PIL import Image

from house import photos, schema
from house.place import NoAnswer
from house.sun import orient, sums
from tests.neighbourhood import Street


@pytest.fixture(autouse=True)
def a_site_with_larger_photos(monkeypatch):
    """A site whose page names its photos small and that has them larger, as a reader knows it of its own."""
    monkeypatch.setattr(orient, "large", lambda url: url.replace("/small/", "/large/"))


@pytest.fixture(scope="module")
def row() -> dict:
    """Voorbeeldstraat 12 as the site stores it."""
    town = Street()
    out = sums.work_out(*town.point, None, get=town, wait=lambda s: None)
    assert out["why"] is None and len(out["sides"]) > 1
    return out


def jpeg(colour: str, size=(640, 480)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, colour).save(out, "JPEG")
    return out.getvalue()


class Maps(Street):
    """The street's maps, and what the reader's pictures need besides: photos from the air, the land far off, the streets by name."""

    def __init__(self, air: bytes = jpeg("#556b2f", (900, 900)), **down):
        super().__init__(down=down)
        self.air = air

    def __call__(self, url, params, client=None, timeout=0):
        asks = dict(params)
        if url == orient.AERIAL:
            if self.down.get("air"):
                raise NoAnswer("HTTP 503")
            self.asked.append("air")
            return httpx.Response(200, content=self.air)
        if asks.get("typeNames") == "GRB:Wegsegment":
            x, y = self.point
            line = {"type": "LineString", "coordinates": [[x - 90, y - 12], [x + 90, y - 12]]}
            return httpx.Response(200, json={"features": [{"properties": {"LSTRNM": "Voorbeeldstraat", "RSTRNM": "Voorbeeldstraat"}, "geometry": line}]})
        return super().__call__(url, params, client, timeout)


def fetcher(broken=()):
    """Stands in for house/photos.py: every photo on disk, those named `broken` not a picture."""
    def fetch(urls, folder: Path) -> dict:
        folder.mkdir(parents=True, exist_ok=True)
        files = []
        for i, u in enumerate(urls):
            f = folder / f"{i + 1}.jpg"
            f.write_bytes(b"no picture" if u in broken else jpeg("#446688", (1500, 1000)))
            files.append(str(f))
        return {"files": files}
    return fetch


AD = "Appartement op de tweede verdieping.\nTerras op het zuiden, leefruimte aan de straatkant."
HOME = {"type": "apartment", "bedrooms": 2, "living_m2": 90, "build_year": 1970, "box": "0201", "price": 500000, "street": "Voorbeeldstraat"}


def listing(key="site-a:1", photos=3, text=AD, gone=False) -> dict:
    return {"key": key, "source": key.split(":")[0], "gone": gone, "data": {"photos": [f"https://x.be/{key}/small/{i}.jpg" for i in range(photos)], "description": text}}


LIVING, KITCHEN, TERRACE, GARDEN, BEDROOM = "r1", "r2", "r3", "r4", "r5"


def its(room: str, *kinds, floor=None, name=None, **kw) -> dict:
    """A room of a reading."""
    return {"id": room, "is": list(kinds), "name": name or f"{kinds[0].capitalize()} {room[1:]}", "floor": floor, "m2": None, "from": "photos", "seen": None, "says": None, "light": None, "why": None} | kw


def shot(n: int, where=LIVING, sees="a street", **kw) -> dict:
    """A photo of a reading."""
    return {"n": n, "print": f"{n:032x}", "url": f"https://x.be/small/{n}.jpg", "w": 1500, "h": 1000, "in": where, "window": sees is not None, "sees": sees, "shows": None, "real": "photo", "of": "this"} | kw


def reading(rooms=None, photos=None) -> dict:
    """What was read of a home: one room of each kind and three photos of the living room, unless a test says otherwise."""
    rooms = rooms or [its(LIVING, "living"), its(KITCHEN, "kitchen"), its(TERRACE, "terrace"), its(GARDEN, "garden"), its(BEDROOM, "bedroom")]
    photos = [shot(n) for n in (1, 2, 3)] if photos is None else photos
    return {"shows": "one home", "rooms": rooms, "photos": photos, "flags": [], "missing": [], "unsure": [], "rang": [], "all": len(photos)}


def laid_out(tmp_path, row, listings=None, get=None, broken=(), home=HOME, of=None) -> tuple[dict, dict[str, str]]:
    return orient.prepare(tmp_path, home, listings or [listing()], row, of or reading(), get or Maps(), fetcher(broken))


def made(*args, **kw) -> dict:
    return laid_out(*args, **kw)[0]


# ---------------------------------------------------------------- what it is shown

def test_the_folder_holds_what_its_two_files_name_and_nothing_personal(tmp_path, row):
    doc = made(tmp_path, row)
    record = json.loads((tmp_path / "record.json").read_text())
    assert doc == json.loads((tmp_path / "home.json").read_text())
    pictures = doc["pictures"]
    assert record["open"] == [1, 2, 3] and pictures["views"]
    names = {pictures["map"], pictures["aerial"], pictures["wide"], *pictures["views"], *(f"photo-{n:02d}.jpg" for n in record["open"])}
    assert {f.name for f in tmp_path.iterdir() if f.is_file()} == names | {"home.json", "record.json"}, "and no sheets: the photos were read before"
    assert [s["side"] for s in doc["sides"]] == list(orient.LETTERS[:len(row["sides"])]) and all(s["looks_on"] for s in doc["sides"])
    assert "price" not in doc["home"] and "street" not in doc["home"]
    assert not any("x.be" in (tmp_path / f).read_text() for f in ("home.json", "record.json")), "nor where a photo came from"


def test_the_reader_is_never_shown_the_direction_the_ad_states(tmp_path, row):
    doc = made(tmp_path, row)
    assert doc["ads"] == [{"source": "site-a", "text": "Appartement op de tweede verdieping.\nTerras op het […], leefruimte aan de straatkant."}]


def test_a_side_over_a_lower_neighbour_says_from_which_floor_it_is_free(row):
    sides = copy.deepcopy(row["sides"])
    sides[0]["walls"] = [[*w[:4], 3] for w in sides[0]["walls"]]
    doc = orient.document(HOME, [], {**row, "sides": sides}, {letter: "" for letter in orient.LETTERS}, 1)
    assert doc["sides"][0]["floors"] == "only from floor 3 up: below that another building stands against it"
    assert all("floors" not in s for s in doc["sides"][1:])


def test_a_home_whose_maps_do_not_answer_is_left_for_another_time(tmp_path, row):
    with pytest.raises(NoAnswer):
        made(tmp_path, row, get=Maps(air=b"<ServiceException/>"))       # an error page is no photo
    with pytest.raises(NoAnswer):
        made(tmp_path / "b", row, get=Maps(**{"surface-1": 9}))


def test_a_photo_keeps_the_number_of_its_reading_and_one_that_is_gone_makes_room_for_the_next(tmp_path, row):
    of = reading(photos=[shot(n, where, sees) for n, where, sees in ((3, LIVING, "a street"), (7, TERRACE, "gardens"), (12, "plan", None), (20, LIVING, None), (31, LIVING, None))])
    made(tmp_path, row, of=of, broken=("https://x.be/large/3.jpg",))
    record = json.loads((tmp_path / "record.json").read_text())
    assert record["open"] == [12, 7] and sorted(f.name for f in tmp_path.glob("photo-*.jpg")) == ["photo-07.jpg", "photo-12.jpg"]
    assert Image.open(tmp_path / "photo-07.jpg").width == orient.ALONE, "large enough for a plan and no larger"


def test_a_home_whose_photos_do_not_come_now_is_left_for_another_time_and_not_read_from_half_of_them(tmp_path):
    many = reading(photos=[shot(n) for n in range(1, 4)] + [shot(n, KITCHEN) for n in range(4, 30)] + [shot(n, "view") for n in range(30, 50)])

    def asked(silent, of=many, broken=()):
        calls = []

        def fetch(urls, folder):
            calls.append(len(urls))
            return {"files": [f for f, u in zip(fetcher(broken)(urls, folder)["files"], urls) if u not in silent], "silent": sum(u in silent for u in urls)}
        first, more = orient.had(of, tmp_path / "photos", fetch)
        return list(first), list(more), calls
    urls = [orient.large(p["url"]) for some in orient.to_open(many) for p in some]
    first, more, calls = asked(())
    assert calls == [len(first) + len(more)] and len(more) == orient.MORE, "as many as may lie there, and no more are asked for"
    with pytest.raises(NoAnswer, match="5 of its photos did not come"):
        asked(urls[:5])
    assert asked(urls[:2])[2][0] < asked(urls[:2])[2][1] and not {1} & set(asked(urls[:2])[0]), "one or two that stumble are no reason: the next ones come in their place"
    with pytest.raises(NoAnswer):
        asked([orient.large("https://x.be/small/1.jpg")], reading(photos=[shot(1)]))
    assert asked((), reading(photos=[shot(1)]), broken=(orient.large("https://x.be/small/1.jpg"),))[:2] == ([], []), "no picture at all is for good"


def test_a_home_with_no_photo_left_is_said(tmp_path, row):
    with pytest.raises(orient.NoPhotos):
        made(tmp_path, row, broken=[f"https://x.be/large/{n}.jpg" for n in (1, 2, 3)])
    with pytest.raises(orient.NoPhotos):
        made(tmp_path / "b", row, of=reading(photos=[shot(1, "r9", None)]))


def test_the_words_of_every_ad_are_given_once(tmp_path, row):
    few, many = listing("a:1", 3), listing("b:2", 8, "Other words.")
    doc = made(tmp_path, row, [few, many])
    assert [a["source"] for a in doc["ads"]] == ["a", "b"], "the words of both are given"
    assert len(made(tmp_path / "b", row, [few, listing("b:2", 8)])["ads"]) == 1, "the same words twice are given once"


def test_the_index_has_twelve_photos_on_a_sheet():
    some = [Image.new("RGB", (800, 600), "red")] * 14
    assert len(orient.index(some)) == 2 and orient.index([]) == []


def test_the_map_carries_each_side_s_colour(row):
    im = orient.drawing(row)
    assert im.size == (orient.DRAWN, orient.DRAWN)
    seen = {c for _, c in im.getcolors(1 << 24)}
    for colour in orient.COLOURS[:len(row["sides"])]:
        assert tuple(int(colour[i:i + 2], 16) for i in (1, 3, 5)) in seen, f"{colour} is not on the map"


def test_the_photo_from_the_air_is_of_the_square_that_is_drawn_on_it(row):
    asked = {}

    def get(url, params):
        asked.update(params)
        return httpx.Response(200, content=jpeg("#556b2f", (90, 90)))
    orient.from_the_air(row, orient.air(row) / 10, 90, get)
    west, south, east, north = map(float, asked["BBOX"].split(","))
    assert east - west == pytest.approx(north - south) == pytest.approx(orient.air(row) / 5) and (west + east) / 2 == pytest.approx(row["x"], abs=.1)


def test_a_street_s_name_is_written_once_and_only_where_the_street_is_in_the_picture(row):
    blank = Image.new("RGB", (900, 900), "white")
    x, y = row["x"], row["y"]
    there = orient.name_streets(blank.copy(), [("Kerkstraat", [(x - 40, y), (x + 40, y)]), ("Kerkstraat", [(x, y - 40), (x, y - 20)])], row, 45, 20)
    away = orient.name_streets(blank.copy(), [("Kerkstraat", [(x - 40, y + 99), (x + 40, y + 99)])], row, 45, 20)
    assert there.getcolors(1 << 24) != blank.getcolors(1 << 24) and away.getcolors(1 << 24) == blank.getcolors(1 << 24)


@pytest.mark.parametrize("home, floor", [
    ({"type": "apartment", "floor": 5}, 5),                              # the site knows it
    ({"type": "house"}, 0),
    ({"type": "apartment"}, 2),                                          # the ad's words
])
def test_the_views_are_drawn_from_the_home_s_floor(home, floor):
    assert orient.the_floor(home, [("a", AD)], 9) == floor


def test_the_reader_is_the_one_whose_number_stands_beside_its_instructions():
    """Every home is read again by another edition, so a comma is none. When this fails: did the shape or the meaning of an answer change, or what the
    reader is shown? Then raise orient.EDITION by one. In any case put the new hash here."""
    files = b"".join((orient.ROOT / f).read_bytes() for f in (".claude/agents/orienter.md", "schema/sides.schema.json"))
    assert (orient.EDITION, hashlib.sha256(files).hexdigest()[:12]) == (5, "a9e94ac51f72")
    assert orient.version() == "000000000005"


# ---------------------------------------------------------------- what of an answer stands

@pytest.fixture(scope="module")
def doc(tmp_path_factory, row) -> dict:
    return made(tmp_path_factory.mktemp("home"), row)


def room(name=LIVING, side=0, **kw) -> dict:
    return {"room": name, "sides": [orient.LETTERS[side]], "sure": 95, "how": "view", "named": None, "photos": [1], "quote": None, "why": "The street is seen in photo 1."} | kw


def answer(*rooms, **more) -> dict:
    return {"seen": [], "rooms": list(rooms), "open": [], "floor": None} | more


def kept(answer, row, listings=None, of=None, **kw) -> dict:
    return orient.kept(answer, row, listings or [listing()], of or reading(), **kw)


def by(row, az: int) -> int:
    """The side that faces most nearly that way."""
    return min(range(len(row["sides"])), key=lambda i: orient.turn(row["sides"][i]["az"], az))


def test_a_whole_answer_stands_and_is_kept_by_the_rooms_ids_and_the_sides_own_names(doc, row):
    south = by(row, 180)
    a = answer(room(), room(TERRACE, south, how="words", photos=[], quote="Terras op het"), floor={"value": 2, "from": "ad", "quote": "op de tweede verdieping"},
               seen=[{"photo": 1, "room": LIVING, "outside": "a street", "sides": ["A"]}], open=[{"room": i, "missing": "Not in a photo."} for i in (KITCHEN, GARDEN, BEDROOM)])
    assert orient.problems(a, doc, reading()) == orient.wording(a, reading()) == []
    got = kept(a, row)
    assert got["rooms"] == {LIVING: [orient.key(row["sides"][0])], TERRACE: [orient.key(row["sides"][south])]}
    assert (got["floor"], got["floor_from"]) == (2, "ad")
    assert got["left"] == {i: "missing" for i in (KITCHEN, GARDEN, BEDROOM)} and got["notes"][TERRACE]["ad"] == "agrees" and got["notes"][LIVING]["ad"] is None


def test_a_room_that_was_forgotten_is_asked_for_once_and_then_left_open(doc, row):
    a = answer(room())
    assert orient.problems(a, doc, reading()) == [], "that is no reason to lose the others"
    assert [f.split(" (")[0] for f in orient.wording(a, reading())] == [f"rooms: {i}" for i in (KITCHEN, TERRACE, GARDEN, BEDROOM)]
    got = kept(a, row)
    assert list(got["rooms"]) == [LIVING] and got["left"] == {i: "missing" for i in (KITCHEN, TERRACE, GARDEN, BEDROOM)}
    assert got["notes"][BEDROOM] == {"says": [], "why": "No photo shows which side it is on.", "photos": []}


def test_the_names_are_the_site_s():
    """site/worker/lib/sun.ts, keyOf: the degrees, an s for a side on the street, a c and its number for one in a courtyard."""
    assert orient.key({"az": 252, "street": 0, "court": 0}) == "252s" and orient.key({"az": 72, "street": None}) == "72"
    assert orient.key({"az": 72, "street": None, "court": 2}) == "72c2"


@pytest.mark.parametrize("change, says", [
    (dict(sides=["Z"]), "is not a side of this building"),
    (dict(sides=[]), 'goes in "open"'),
    (dict(sides=["A", "A"]), "names a side twice"),
    (dict(photos=[]), "name the photos"),
    (dict(photos=[9]), "there is no photo 9"),
    (dict(photos=[1, 4]), "there is no photo 4"),
    (dict(how="words"), "copy the ad's own words"),
    (dict(quote="zicht op zee"), "not in the ad"),
    (dict(room="r6"), "r6 is no room that is asked for; they are r1, r2, r3, r4, r5"),
    (dict(sides="A"), "sides"),
    (dict(sure=101), "sure"),
])
def test_what_cannot_be_so_is_refused_in_words_it_can_act_on(doc, change, says):
    of = reading(rooms=[*reading()["rooms"], its("r6", "bathroom")], photos=[shot(1), shot(2), shot(3), shot(4, "elsewhere", of="another")])
    found = orient.problems(answer(room() | change), doc, of)
    assert found and any(says in f for f in found), found


def test_a_floor_it_could_not_tell_stands_however_it_says_so(doc, row):
    a = answer(room(), floor={"value": None, "from": None, "quote": None})
    assert orient.problems(a, doc, reading()) == [] and kept(a, row)["floor"] is None
    nowhere = kept(answer(room(), floor={"value": 2, "from": None, "quote": None}), row)
    assert (nowhere["floor"], nowhere["floor_from"]) == (None, None), "one from nowhere is none: the site takes no floor without its source"


@pytest.mark.parametrize("change, says", [
    (dict(why="  \u00a0"), "rooms[0].why: is blank"), (dict(named="   "), "rooms[0].named: is blank"),
    (dict(why="\U0001f3e0" * 201), "rooms[0].why: is longer than 400 characters"),
])
def test_a_text_the_site_would_not_take_is_refused_here(doc, change, says):
    """The site counts a sign outside the first 65,536 as two, and takes no blanks: its refusal would cost the home its reading."""
    assert orient.problems(answer(room(**change)), doc, reading()) == [says]
    assert orient.problems(answer(open=[{"room": GARDEN, "missing": " "}]), doc, reading()) == ["open[0].missing: is blank"]


@pytest.mark.parametrize("sentence, says", [
    ("The south end wall is not among the lettered walls.", "by its letter"), ("Photo 1 looks out of side B.", "by its letter"),
    ("Both sides have to be set by hand.", "what somebody is to do"),
    ("The home seems to be in another building; a person should check which one.", "what somebody is to do"),
    ("No side of the marked building shows this.", "the map you were given"), ("The building marked on the map stands behind the row.", "the map you were given"),
    ("It faces south-west, where no free outside wall is listed.", "the walls you were given"), ("The ad says it is at the rear, with the direction removed.", "taken out of the ad"),
    ("The ad says \"terras op het […]\".", "taken out of the ad"), ("The ad names no direction for it.", "taken out for you alone"),
    ("The ad cuts off which way both terraces face.", "taken out for you alone"), ("The ad does not state its orientation.", "taken out for you alone"), ("The view in views-2.jpg matches.", "names a file"),
    ("It opens onto the same terrace as r3.", "by its id"), ("The record notes gardens in photo 2.", "the record you were given"),
])
def test_a_sentence_that_means_nothing_on_the_home_s_page_goes_back_and_is_left_out_if_it_comes_again(row, sentence, says):
    two = reading([its(LIVING, "living"), its(GARDEN, "garden")])
    a = answer(room(why=sentence), open=[{"room": GARDEN, "missing": sentence}])
    found = orient.wording(a, two)
    assert {f.split(":")[0] for f in found} == {"rooms[0].why", "open[0].missing"} and says in found[0], found
    notes = kept(a, row, of=two)["notes"]
    assert notes[LIVING]["why"] == "Its photos show it." and notes[GARDEN]["why"] == "No photo shows which side it is on."


def test_of_a_text_that_goes_wrong_halfway_the_sentences_before_it_stay(row):
    seen = "Photos 2 and 5 show a long room with a round window to the north and a door to the west."
    of = reading(photos=[shot(2), shot(5)])
    notes = kept(answer(open=[{"room": LIVING, "missing": f"{seen} The south end is not listed, so both have to be set by hand. It is so."}]), row, of=of)["notes"]
    assert notes[LIVING]["why"] == seen


@pytest.mark.parametrize("sentence", [
    "The marked flat in photo 1 is the corner by the street: the south-west side.", "Its window in photo 8 shows street lettering through the blind.",
    "The roof terrace looks down on a blue water tower (photo 12), which rises on the north side.", "A person on the balcony in photo 3 looks over the street.",
    "On one side a church, on the other a park (photo 2).", "The words \"zijde straat\" are missing a photo to go with them.",
])
def test_a_sentence_that_speaks_of_what_is_seen_is_left_as_it_is(row, sentence):
    a, of = answer(room(why=sentence)), reading([its(LIVING, "living")], [shot(n) for n in range(1, 13)])
    assert orient.wording(a, of) == [] and kept(a, row, of=of)["notes"][LIVING]["why"] == sentence


def test_a_way_in_three_words_is_made_one_of_the_eight_and_no_reason_to_look_again(row):
    a = answer(room(why="It opens to the garden, to the south-south-west (photo 3), and not to the East-North-East."))
    of = reading([its(LIVING, "living")])
    assert orient.wording(a, of) == []
    assert kept(a, row, of=of)["notes"][LIVING]["why"] == "It opens to the garden, to the south-west (photo 3), and not to the North-East."


def test_a_note_says_which_ways_the_ad_states_for_the_room_also_when_its_photos_show_nothing(row):
    south = by(row, 180)
    got = kept(answer(room(), room(TERRACE, south)), row, [listing(text="Terras op het zuidwesten. Terrasse orientée sud.")])["notes"]
    assert got[TERRACE]["says"] == [180, 225] and got[LIVING]["says"] == []
    left = kept(answer(open=[{"room": TERRACE, "missing": "Not in a photo."}, {"room": GARDEN, "missing": "Nor this."}]), row)["notes"]
    assert (left[TERRACE], left[GARDEN]) == ({"says": [180], "why": "Not in a photo.", "photos": []}, {"says": [], "why": "Nor this.", "photos": []})


def fielded(text="Mooi appartement.", **data) -> dict:
    """An ad with a direction in a field of its own: a portal's "terraceOrientation": "SOUTH_WEST"."""
    ad = listing(text=text)
    return {**ad, "data": {**ad["data"], **data}}


def test_a_direction_in_a_field_of_the_ad_counts_as_its_words_do(row):
    south, north = by(row, 180), by(row, 0)
    got = kept(answer(room(), room(TERRACE, south)), row, [fielded(terrace_faces="s", garden_faces=None, front_faces="n")])
    assert (got["notes"][TERRACE]["ad"], got["notes"][TERRACE]["says"]) == ("agrees", [180]) and got["notes"][LIVING]["says"] == [] == got["notes"][GARDEN]["says"]
    one = reading([its(TERRACE, "terrace")])
    assert kept(answer(room(TERRACE, north)), row, [fielded(terrace_faces="s")], of=one)["left"] == {TERRACE: "differs"}
    assert kept(answer(open=[{"room": GARDEN, "missing": "Not in a photo."}]), row, [fielded(garden_faces="w")])["notes"][GARDEN]["says"] == [270]
    assert kept(answer(room(TERRACE, south)), row, [fielded(terrace_faces="?")], of=one)["notes"][TERRACE]["says"] == []


def test_a_portal_has_one_field_for_a_terrace_and_a_balcony(row):
    """The ad's words call it a balcony, the portal's field a terrace: they are one place, and with two such places nobody knows which is meant."""
    south, ad = by(row, 180), [fielded("Living met balkon.", terrace_faces="s")]
    balcony = reading([its(TERRACE, "balcony")])
    assert kept(answer(room(TERRACE, south)), row, ad, of=balcony)["notes"][TERRACE]["says"] == [180]
    both = reading([its(TERRACE, "balcony"), its(GARDEN, "terrace")])
    assert kept(answer(open=[{"room": r, "missing": "Not in a photo."} for r in (TERRACE, GARDEN)]), row, ad, of=both)["notes"][GARDEN]["says"] == []


def test_the_field_of_a_terrace_gives_the_side_that_no_photo_shows(row):
    """When the terrace is out of view, use its stated direction if one side is clearly nearest."""
    one, side = reading([its(TERRACE, "terrace")]), {way: orient.key(row["sides"][by(row, az)]) for way, az in (("se", 135), ("w", 270))}
    silent = answer(open=[{"room": TERRACE, "missing": "No photo of it."}])
    got = kept(silent, row, [fielded(terrace_faces="se"), listing("site-b:1")], of=one)
    assert (got["rooms"], got["left"]) == ({TERRACE: [side["se"]]}, {})
    assert got["notes"][TERRACE] == {"sides": [side["se"]], "ad": "agrees", "says": [135], "sure": None, "how": "words", "named": None, "why": "The ad lists it as facing south-east.", "photos": []}
    assert kept(silent, row, [fielded(terrace_faces="w")], of=reading([its(TERRACE, "balcony")]))["rooms"] == {TERRACE: [side["w"]]}, "the portals' one word for both"
    unsure = room(TERRACE, by(row, 135), sure=55)
    assert kept(answer(unsure), row, [fielded(terrace_faces="se")], of=one)["rooms"] == {TERRACE: [side["se"]]}, "what its photos suggest, said by the ad"


def test_the_field_of_a_terrace_settles_nothing_it_does_not_say_clearly(row):
    one, silent = reading([its(TERRACE, "terrace")]), answer(open=[{"room": TERRACE, "missing": "No photo of it."}])
    left = lambda ads, a=silent, of=one, **kw: kept(a, row, ads, of=of, **kw)["left"]
    assert left([fielded(terrace_faces="n")]) == left([fielded(terrace_faces="s")]) == {TERRACE: "missing"}, "between two of its sides, or far from each"
    assert left([fielded(terrace_faces="se"), {**fielded(terrace_faces="w"), "key": "site-b:1"}]) == {TERRACE: "missing"}, "two ads, two ways"
    assert left([fielded(terrace_faces="se")], answer(room(TERRACE, by(row, 310), sure=55))) == {TERRACE: "unsure"}, "its photos suggest another"
    assert left([fielded(terrace_faces="se")], answer(room(TERRACE, by(row, 310)))) == {TERRACE: "differs"}
    assert left([fielded("Terras op het zuidoosten.")]) == {TERRACE: "missing"}, "words are read by the agent, which left it open"
    garden = answer(open=[{"room": GARDEN, "missing": "No photo of it."}])
    assert left([fielded(garden_faces="se")], garden, reading([its(GARDEN, "garden")])) == {GARDEN: "missing"}, "too few seen to know how often it is right"
    two = reading([its(TERRACE, "terrace"), its(GARDEN, "terrace")])
    assert left([fielded(terrace_faces="se")], answer(open=[{"room": r, "missing": "No photo."} for r in (TERRACE, GARDEN)]), two) == {TERRACE: "missing", GARDEN: "missing"}


@pytest.mark.parametrize("sentence, numbers", [
    ("The street is seen in photo 5: the north side.", [5]), ("The terrace (photos 12 and 3) looks south.", [12, 3]), ("Photos 2, 4 and 13 show it.", [2, 4, 13]),
    ("Seen in photos 7 to 9, and in photo 1.", [7, 8, 9, 1]), ("Photos 2 to 4 and 9.", [2, 3, 4, 9]), ("Photo 6, 20 m from the block.", [6]), ("The photos and the plan show it.", []),
])
def test_the_photos_a_sentence_names_are_read_from_it(sentence, numbers):
    assert orient.spoken_of(sentence) == numbers


def test_the_photos_beside_a_sentence_are_the_ones_it_names_first_by_their_numbers(row):
    of = reading([its(LIVING, "living")], [shot(n) for n in range(1, 9)] + [shot(10, "elsewhere", of="another")])

    def beside(why, photos):
        note = kept(answer(room(why=why, photos=photos)), row, of=of)["notes"][LIVING]
        return note["why"], note["photos"]
    assert beside("Photo 7 shows the street.", [2, 7]) == ("Photo 7 shows the street.", [7, 2])
    assert beside("Photos 8 and 3 show it.", [1, 2, 3, 4, 5])[1] == [8, 3, 1, 2], "four at most"
    left = answer(open=[{"room": LIVING, "missing": "Photo 5 shows a yard that fits no side."}])
    assert kept(left, row, of=of)["notes"][LIVING]["photos"] == [5], "of a room it could not place too"


@pytest.mark.parametrize("why, says, stays", [
    ("Photo 1 shows the street. Photos 2 to 6 show it too.", "names 6 photos; name the 4", "Photo 1 shows the street."),
    ("The street is before it. Photo 30 shows that.", "names photo 30, and this home has no such photo", "The street is before it."),
    ("Photo 10 shows the street.", "names photo 10, and this home has no such photo", "Its photos show it."),
])
def test_every_photo_a_sentence_names_stands_beside_it_or_the_sentence_goes(row, why, says, stays):
    """The page prints the sentence with the numbers as links, and the site takes at most four."""
    of = reading([its(LIVING, "living")], [shot(n) for n in range(1, 9)] + [shot(10, "elsewhere", of="another")])
    a = answer(room(why=why, photos=[1]))
    assert any(says in f for f in orient.wording(a, of)), orient.wording(a, of)
    note = kept(a, row, of=of)["notes"][LIVING]
    assert note["why"] == stays and set(orient.spoken_of(note["why"])) <= set(note["photos"])


def test_a_room_twice_is_refused(doc):
    assert any("twice" in f for f in orient.problems(answer(room(), room(side=1)), doc, reading()))


def test_a_room_it_is_not_sure_of_is_left_to_a_person(row):
    got = kept(answer(room(sure=orient.SURE - 1), room(KITCHEN, sure=orient.SURE)), row, of=reading([its(LIVING, "living"), its(KITCHEN, "kitchen")]))
    assert got["left"] == {LIVING: "unsure"} and list(got["rooms"]) == [KITCHEN] and got["notes"][LIVING]["sides"], "with what its photos suggest"


@pytest.mark.parametrize("why, sure", [("The terrace of photo 1 most likely opens from it.", False), ("It seems to be the side of the street (photo 1).", False),
                                       ("Photo 1 shows the street: the north side.", True)])
def test_a_sentence_that_guesses_is_not_sure_whatever_its_number(row, why, sure):
    assert kept(answer(room(why=why, sure=97)), row, of=reading([its(LIVING, "living")]))["left"] == ({} if sure else {LIVING: "unsure"})


def test_a_room_the_ad_says_faces_another_way_is_left_to_a_person_unless_a_name_settles_it(row):
    """Two witnesses who know nothing of each other: the ad says south, the reader north."""
    north = by(row, 0)
    assert orient.turn(row["sides"][north]["az"], 180) > 60
    one = reading([its(TERRACE, "terrace")])
    got = kept(answer(room(TERRACE, north)), row, of=one)
    assert got["rooms"] == {} and got["left"] == {TERRACE: "differs"} and got["notes"][TERRACE]["ad"] == "differs"
    named = kept(answer(room(TERRACE, north, named="Voorbeeldstraat, written on the plan")), row, of=one)
    assert named["rooms"] == {TERRACE: [orient.key(row["sides"][north])]} and named["notes"][TERRACE]["ad"] == "differs"


def facing(row, *ways, free_from=0) -> dict:
    """The home's sun with one side for each of these ways, none of them on a street."""
    return {**row, "sides": [{**row["sides"][0], "az": a, "street": None, "court": 0, "walls": [[0, 0, 100, 0, free_from]]} for a in ways]}


@pytest.mark.parametrize("az, written", [(235, True), (247, True), (250, False), (270, False), (0, False)])
def test_photos_a_step_of_the_compass_from_the_ad_s_direction_are_believed(row, az, written):
    """A rounded compass direction can put a terrace one step from the side shown in the photos.
    Leave a wider disagreement unresolved."""
    got = kept(answer(room(TERRACE, 0)), facing(row, az, 175), of=reading([its(TERRACE, "terrace")]))
    assert got["notes"][TERRACE]["ad"] == "differs" and got["notes"][TERRACE]["says"] == [180]
    assert (got["rooms"], got["left"]) == (({TERRACE: [str(az)]}, {}) if written else ({}, {TERRACE: "differs"}))


@pytest.mark.parametrize("chosen, ways, differs", [
    ([180], {180}, False), ([225], {180}, False), ([0], {180}, True), ([180, 0], {180}, False), ([180, 0, 90], {180}, True),
    ([180, 0], {180, 0}, False), ([90], set(), None),
])
def test_two_witnesses_agree_within_an_eighth_of_a_turn(chosen, ways, differs):
    sides = {az: {"az": az, "walls": [[0, 0, 1, 1, 0]]} for az in (0, 90, 180, 225)}
    assert orient.against([sides[c] for c in chosen], ways, list(sides.values())) is differs


def test_a_direction_that_no_free_side_faces_says_nothing():
    """The ad says south, and the building has no wall within 60 degrees of it: the ad speaks of something else."""
    north, east = ({"az": az, "walls": [[0, 0, 1, 1, 0]]} for az in (0, 90))
    assert orient.against([north], {180}, [north, east]) is None


def test_the_agent_s_own_example_is_of_the_shape_it_is_asked_for():
    text = orient.AGENT.read_text(encoding="utf-8")
    example = json.loads(text.split("```json")[1].split("```")[0])
    assert schema.validate(example, json.loads(orient.SCHEMA.read_text())) == []
    assert "claude-sonnet-5-6" in text and f"from {orient.SURE} it is shown as known, under {orient.SURE} as a guess" in " ".join(text.split())


# ---------------------------------------------------------------- the rooms a home really has

def numbers(some: list[dict]) -> list[int]:
    return [p["n"] for p in some]


def test_every_room_has_a_photo_among_those_to_open_and_the_plan_comes_first():
    rooms = [its("r1", "living", "kitchen"), its("r2", "terrace"), *(its(f"r{n}", "bedroom") for n in range(3, 8)), its("r8", "bathroom")]
    photos = [shot(n, "r1") for n in range(1, 7)] + [shot(n, "r2", "gardens") for n in (7, 8)] + [shot(9 + n, f"r{3 + n}", "gardens" if n < 3 else None) for n in range(5)] \
        + [shot(14, "r8", "a wall"), shot(15, "front"), shot(16, "plan", None), shot(17, "card", None)]
    first, more = orient.to_open(reading(rooms, photos))
    ten = numbers(first)[:orient.OPEN]
    assert ten[:3] == [16, 1, 2] and {7, 9, 10, 11, 12, 13, 15} == set(ten[3:]), "two of the living room, one of every other, and the building"
    assert 14 in numbers(more) and not {17} & {*numbers(first), *numbers(more)} and not set(numbers(first)) & set(numbers(more))


def test_a_real_photo_goes_before_one_a_computer_furnished_and_a_drawn_one_is_there_only_where_nothing_else_is():
    rooms = [its("r1", "living"), its("r2", "bedroom"), its("r3", "bedroom")]
    photos = [shot(1, real="furnished"), shot(2), shot(3, real="drawn"), shot(4, "r2", real="drawn"), shot(5, "r2", real="furnished"), shot(6, "r3", real="drawn"),
              shot(7, "elsewhere", of="another"), shot(8, "r1", of="another"), shot(9, "plan", None, real="drawn")]
    first, more = orient.to_open(reading(rooms, photos))
    assert numbers(first) == [9, 2, 5, 6] and numbers(more) == [1]
    record = orient.record(reading(rooms, photos), [9, 2, 5, 6], [1])
    assert {p["photo"]: p.get("real") for p in record["photos"]} == {1: "furnished", 2: None, 3: "drawn", 4: "drawn", 5: "furnished", 6: "drawn", 9: None}, "it is told, but for a plan, which always is"


@pytest.mark.parametrize("sees, where, is_beyond", [
    ("through the bedroom door: gardens", "r1", True), ("through the doors to the living room: a building across the street", "r2", True),
    ("far window through the hall: roofs and trees", "r1", True), ("a brick building, seen through the bedroom", "r1", True), ("through the attic door: sky", "r2", True),
    ("through the front room: the street", "r1", True), ("through the nursery door: a street", "r1", True),
    ("through the glazed door: a terrace and gardens", "r1", False), ("through the kitchen door: the garden", "r1", False), ("trees, faint through a net curtain", "r2", False),
    ("open sky through the roof window", "r2", False), ("gardens and the backs of houses", "r1", False), (None, "r1", False), ("through the door: a balcony", "r2", False),
    ("through the living room window: a street", "r1", False), ("through the bedroom door: gardens", "r2", True), ("through the bedroom window: gardens", "r2", False),
])
def test_what_is_seen_through_the_door_of_another_room_is_outside_that_one(sees, where, is_beyond):
    of = reading([its("r1", "living", "kitchen"), its("r2", "bedroom"), its("r3", "bedroom"), its("r4", "office", name="Front room"), its("r5", "other", name="Nursery")], [shot(1, where, sees)])
    assert orient.beyond(of["photos"][0], of) is is_beyond


def test_the_window_of_another_room_gives_no_side_to_the_one_the_photo_was_taken_in(doc, row):
    """A living room got a second side from the window of its front room, seen past the kitchen."""
    of = reading([its(LIVING, "living"), its(BEDROOM, "bedroom")], [shot(1), shot(2, LIVING, "through the bedroom door: gardens"), shot(3, BEDROOM, "gardens")])
    assert numbers(orient.to_open(of)[0]) == [1, 3] and numbers(orient.to_open(of)[1]) == [2]
    seen = [{"photo": 1, "room": LIVING, "outside": "a street", "sides": ["A"]}, {"photo": 2, "room": BEDROOM, "outside": "gardens", "sides": ["B"]}, {"photo": 3, "room": BEDROOM, "outside": "gardens", "sides": ["B"]}]
    both = answer(room(LIVING, sides=["A", "B"], photos=[1, 2]), room(BEDROOM, 1, photos=[3, 2]), seen=seen)
    (found,) = orient.wording(both, of)
    assert orient.problems(both, doc, of) == [] and found.startswith("rooms[0].sides: B rests on photo 2 alone") and "Leave B out of r1" in found
    assert kept(both, row, of=of)["rooms"] == {LIVING: [orient.key(row["sides"][0])], BEDROOM: [orient.key(row["sides"][1])]}
    alone = kept(answer(room(LIVING, 1, photos=[2]), room(BEDROOM, 1, photos=[3]), seen=seen), row, of=of)
    assert alone["left"] == {LIVING: "missing"} and alone["notes"][LIVING] == {"says": [], "why": "No photo shows which side it is on.", "photos": []}
    of["photos"].append(shot(4, "plan", None))
    assert orient.wording(answer(room(LIVING, sides=["A", "B"], photos=[1, 2, 4]), room(BEDROOM, 1, photos=[3]), seen=seen), of) == [], "a plan speaks for itself"


def test_record_json_has_the_rooms_that_are_asked_and_no_direction():
    """The ad's directions are held against the answer: whoever read the photos may have written one down."""
    of = reading([its("r1", "living", floor=2), its("r2", "terrace", name="South terrace"), its("r3", "bathroom", name="Bathroom, north")],
                 [shot(1), shot(2, "r2", "evening sun over the south garden, then houses"), shot(3, "r3", "a wall"), shot(4, "front", None, shows="row house on the zuidkant"), shot(5, "r1", None),
                  shot(6, "r1", "a street", of="unknown"), shot(7, "elsewhere", "a street", of="another")])
    got = orient.record(of, [1, 2], [3])
    assert got["rooms"] == [{"id": "r1", "is": ["living"], "name": "Living 1", "floor": 2, "m2": None, "photos": [1, 5, 6]},
                            {"id": "r2", "is": ["terrace"], "name": "[…] terrace", "floor": None, "m2": None, "photos": [2]}]
    assert (got["open"], got["more"]) == ([1, 2], [3])
    assert {p["photo"]: p["in"] for p in got["photos"]} == {1: "r1", 2: "r2", 3: "Bathroom, […]", 4: "front", 6: "r1"}, "a room that is not asked by its name; and none of what tells nothing"
    assert [p for p in got["photos"] if p.get("of")] == [{"photo": 6, "in": "r1", "sees": "a street", "of": "perhaps another flat of the ad"}]
    assert not any(way in json.dumps(got).lower() for way in ("south", "north", "zuid", "evening"))


def test_a_balcony_nobody_stood_on_is_asked_with_the_door_it_is_seen_through():
    of = reading([its(KITCHEN, "kitchen"), {**its(TERRACE, "balcony"), "why": "past the kitchen's south door in photo 1"}, its(BEDROOM, "bedroom")], [shot(1, KITCHEN), shot(2, BEDROOM)])
    got = {r["id"]: r for r in orient.record(of, [1, 2], [])["rooms"]}
    assert got[TERRACE]["photos"] == [] and got[TERRACE]["seen"] == "past the kitchen's […] door in photo 1" and "seen" not in got[KITCHEN]


def test_a_drawn_picture_of_a_flat_that_nobody_can_name_tells_no_side():
    """An ad of a whole new building: its pictures are of any of its flats, so no window in one of them is this home's (reading.own)."""
    drawn = [{**shot(n, "unclear", "a park", of="unknown"), "real": "drawn"} for n in (1, 2)]
    of = reading([its(LIVING, "living"), its(TERRACE, "terrace")], [*drawn, {**shot(3, "drawing", None, shows="the building"), "real": "drawn"}, shot(4, "plan", None)])
    first, _ = orient.to_open(of)
    assert [p["n"] for p in first] == [4] or {p["n"] for p in first} == {3, 4}, "the plan and the building, never a flat of nobody"
    got = orient.record(of, [p["n"] for p in first], [])
    assert not {p["photo"] for p in got["photos"]} & {1, 2}
    its_own = [{**p, "of": "this"} for p in drawn]
    assert {1, 2} <= {p["n"] for p in orient.to_open(reading([its(LIVING, "living")], [{**p, "in": LIVING} for p in its_own]))[0]}, "of one new flat that is drawn, they do tell"


def test_two_bedrooms_on_two_sides_each_keep_their_own(doc, row):
    of = reading([its("r1", "living"), its("r2", "bedroom"), its("r3", "bedroom")], [shot(1), shot(2, "r2", "gardens"), shot(3, "r3", "a street")])
    a = answer(room("r1"), room("r2", 1, photos=[2], why="Gardens in photo 2."), room("r3", 0, photos=[3], why="The street in photo 3."))
    assert orient.problems(a, doc, of) == orient.wording(a, of) == []
    got = kept(a, row, [listing(text="Slaapkamer op het zuiden.")], of=of)
    street, back = orient.key(row["sides"][0]), orient.key(row["sides"][1])
    assert got["rooms"] == {"r1": [street], "r2": [back], "r3": [street]} and got["left"] == {}
    assert {i: (n["ad"], n["says"]) for i, n in got["notes"].items()} == {i: (None, []) for i in ("r1", "r2", "r3")}, "the ad speaks of one of them, and nobody knows which"


@pytest.mark.parametrize("text, first, second, stands", [
    ("Terras op het oosten en terras op het westen.", 90, 270, {"r1": ("agrees", [90]), "r2": ("agrees", [270])}),        # each its own way
    ("Twee terrassen. Terras op het zuiden.", 180, 180, {"r1": ("agrees", [180]), "r2": ("agrees", [180])}),
    ("Terras op het zuiden.", 180, 0, {"r1": (None, []), "r2": (None, [])}),                                                # of one of the two
    ("Terras op het zuiden.", 0, 0, {"r1": ("differs", [180]), "r2": ("differs", [180])}),                                  # of neither: as with one, a person says
])
def test_with_two_terraces_the_ad_s_word_counts_where_both_agree_or_neither_does(row, text, first, second, stands):
    of, there = reading([its("r1", "terrace"), its("r2", "terrace")], [shot(1), shot(2, "r2")]), facing(row, 0, 90, 180, 270)
    got = kept(answer(room("r1", first // 90), room("r2", second // 90, photos=[2], why="Seen in photo 2.")), there, [listing(text=text)], of=of)
    assert {i: (n["ad"], n["says"]) for i, n in got["notes"].items()} == stands
    assert got["left"] == ({"r1": "differs", "r2": "differs"} if stands["r1"][0] == "differs" else {})


def test_with_two_terraces_of_which_one_is_open_the_ad_s_word_is_of_neither(row):
    of = reading([its("r1", "terrace"), its("r2", "terrace")], [shot(1), shot(2, "r2")])
    got = kept(answer(room("r1", 0), open=[{"room": "r2", "missing": "Not in a photo."}]), facing(row, 0, 90, 180, 270), [listing(text="Terras op het zuiden.")], of=of)
    assert got["rooms"] == {"r1": ["0"]} and [n["says"] for n in got["notes"].values()] == [[], []]


def test_a_balcony_and_a_terrace_are_told_apart_where_the_ad_has_both_words(row):
    of, there = reading([its("r1", "terrace"), its("r2", "balcony")], [shot(1), shot(2, "r2")]), facing(row, 0, 90, 180, 270)
    a = answer(room("r1", 2), room("r2", 2, photos=[2], why="Seen in photo 2."))
    got = kept(a, there, [listing(text="Terras op het zuiden, en vooraan een balkon op het noorden.")], of=of)
    assert {i: (n["ad"], n["says"]) for i, n in got["notes"].items()} == {"r1": ("agrees", [180]), "r2": ("differs", [0])} and got["left"] == {"r2": "differs"}
    one_word = kept(a, there, [listing(text="Terras op het noorden.")], of=of)
    assert set(one_word["left"].values()) == {"differs"}, "one reader's balcony is another's terrace"


@pytest.mark.parametrize("text, side, ad, says, left", [
    ("Keuken op het noorden.", 180, None, [], {}),                       # of its kitchen: no reason to hold back a living room
    ("Keuken op het zuiden.", 180, "agrees", [180], {}),
    ("Leefruimte op het noorden.", 180, "differs", [0], {"r1": "differs"}),
    ("Leefruimte op het zuiden. Keuken op het noorden.", 180, "agrees", [180], {}),
])
def test_an_open_kitchen_is_one_room_and_the_living_room_s_word_counts(row, text, side, ad, says, left):
    of = reading([its("r1", "living", "kitchen")], [shot(1)])
    got = kept(answer(room("r1", side // 90)), facing(row, 0, 90, 180, 270), [listing(text=text)], of=of)
    assert (got["notes"]["r1"]["ad"], got["notes"]["r1"]["says"], got["left"]) == (ad, says, left)


def test_an_upper_room_of_a_duplex_is_held_against_the_sides_that_are_free_up_there(row):
    """The ad says south, and there a lower neighbour stands against the building up to the third floor: nothing to say of the room below, but of the one above."""
    there = facing(row, 90, 180)
    there["sides"][1]["walls"] = [[0, 0, 100, 0, 4]]
    rooms = [its("r1", "living", floor=2), its("r2", "terrace", floor=2), its("r3", "bedroom", floor=3)]
    for terrace, ad in ((2, None), (3, "differs")):
        rooms[1]["floor"] = terrace
        got = kept(answer(room("r2", 0, photos=[1])), there, of=reading(rooms), floor=2)
        assert got["notes"]["r2"]["ad"] == ad and got["left"].get("r2") == ("differs" if ad else None)


@pytest.mark.parametrize("room_, home, house, floor", [
    (its("r1", "living", floor=2), 2, False, 2), (its("r2", "bedroom", floor=3), 2, False, 3), (its("r2", "bedroom", floor=3), 5, False, 6), (its("r2", "bedroom"), 5, False, 5),
    (its("r3", "terrace", floor=1), 2, False, 2), (its("r2", "bedroom", floor=3), None, False, None),
    (its("r1", "living"), 0, True, 0), (its("r2", "bedroom"), 0, True, 1), (its("r2", "bedroom", floor=2), 0, True, 2), (its("r4", "garden", floor=-1), 0, True, 0),
])
def test_a_room_s_floor_is_the_home_s_and_what_the_reading_puts_it_above(room_, home, house, floor):
    of = reading([its("r1", "living", floor=2), its("r9", "cellar", floor=-1), room_])
    assert orient.level(room_, of, home, house) == floor


def test_a_terrace_no_photo_shows_stays_open_with_what_the_ad_says_or_stands_by_a_plan(doc, row):
    of = reading([its(LIVING, "living"), its(TERRACE, "terrace", **{"from": "words"})], [shot(1), shot(2, "plan", None)])
    south = by(row, 180)
    got = kept(answer(room(), open=[{"room": TERRACE, "missing": "No photo shows it."}]), row, of=of)
    assert got["left"] == {TERRACE: "missing"} and got["notes"][TERRACE] == {"says": [180], "why": "No photo shows it.", "photos": []}
    plan = answer(room(), room(TERRACE, south, how="plan", photos=[2], why="The plan in photo 2 has it behind the living room."))
    assert orient.problems(plan, doc, of) == [] and kept(plan, row, of=of)["rooms"][TERRACE] == [orient.key(row["sides"][south])]


def test_an_ad_that_says_the_back_does_not_undo_a_photo_that_shows_the_street(doc, row):
    """Its reader sees those words, and is told that the pictures win; code holds only a way of the compass against it."""
    street = next(i for i, s in enumerate(row["sides"]) if orient.key(s).endswith("s"))
    got = kept(answer(room(side=street)), row, [listing(text="Woonkamer achteraan, slaapkamer aan de straatkant.")], of=reading([its(LIVING, "living")]))
    assert got["rooms"] == {LIVING: [orient.key(row["sides"][street])]} and got["notes"][LIVING]["ad"] is None


def test_forty_rooms_are_answered_for_and_none_at_all_is_an_answer_too(doc, row):
    of = reading([its(f"r{n}", "bedroom") for n in range(1, 41)], [shot(n, f"r{n}") for n in range(1, 41)])
    a = answer(*(room(f"r{n}", n % 2, photos=[n], why=f"The street is seen in photo {n}.") for n in range(1, 41)))
    assert orient.problems(a, doc, of) == orient.wording(a, of) == [] and len(kept(a, row, of=of)["rooms"]) == 40
    assert len(orient.to_open(of)[0]) == 40
    none = reading([its("r1", "bathroom")], [shot(1)])
    assert orient.asked(none) == [] and kept(answer(), row, of=none) == {"rooms": {}, "left": {}, "notes": {}, "floor": None, "floor_from": None}


# ---------------------------------------------------------------- what a side looks on

def seen_from(first=None, tree=None, street=None):
    """A view with the same thing in every column: `first` (metres off, metres high, its own building's, degrees over the eye)."""
    there = orient.views.Seen("A", 2, street)
    there.columns = [(off, first and (first[0], first[1], first[3] if len(first) > 3 else 10.0, 255 * first[2]), tree, 5.0) for off in range(-74, 75)]
    return there


@pytest.mark.parametrize("there, side, green, says", [
    (seen_from((14, 9, False), street="Kerkstraat / Rue de l'Eglise"), dict(street=8), False, ("The street", "Kerkstraat", "The street, houses 14 m")),
    (seen_from((14, 9, False), street="de Voorbeeldstraat"), dict(street=8), False, ("The street", "De Voorbeeldstraat", "The street, houses 14 m")),
    (seen_from((14, 9, False)), dict(street=8), False, ("The street", "The street, houses 14 m")),
    (seen_from(), dict(street=8), True, ("The street", "The street, an open view")),
    (seen_from((14, 9, False), street="Rue " + "x" * 50), dict(street=8), False, ("The street", "The street, houses 14 m")),
    (seen_from((9, 12, True)), dict(court=1), False, ("The courtyard", "The courtyard, 9 m across")),
    (seen_from((12, 12, True)), {}, True, ("Its own other wing", "Its own other wing, 12 m")),
    (seen_from((35, 8, False)), {}, True, ("Gardens, then houses", "Gardens, then houses, 35 m")),
    (seen_from((19, 20, False)), {}, False, ("A block, 19 m",)),
    (seen_from((60, 40, False)), {}, False, ("A tower, 60 m",)),
    (seen_from((8, 3, False)), {}, False, ("Low roofs, 8 m",)),
    (seen_from((0, 9, False)), {}, False, ("The building next door",)),
    (seen_from((2, 9, False, -8.0)), {}, False, ("Over the roof next door",)),
    (seen_from((30, 20, False), tree=(10, 12)), {}, False, ("Trees, then a block", "Trees, then a block, 30 m")),
    (seen_from((30, 20, False), tree=(10, 90)), {}, False, ("A block, 30 m",)),
    (seen_from(), {}, False, ("An open view",)),
    (seen_from((90, 12, False, 4.0)), {}, True, ("Gardens and an open view", "Gardens and an open view")),
    (seen_from((45, 9, False)), dict(street=22), False, ("A street, 22 m",)),
    (seen_from((45, 9, False)), dict(street=22), True, ("Gardens, then a street", "Gardens, then a street, 22 m")),
    (seen_from((15, 9, False)), dict(street=22), False, ("Houses, 15 m",)),
])
def test_what_one_sees_out_of_a_side_in_the_few_words_of_a_button(there, side, green, says):
    assert orient.out_there(there, {"street": None, "court": 0} | side, green) == says
    assert all(0 < len(w) <= orient.LOOKS and w[0].isupper() for w in says)


def test_two_sides_that_look_on_the_same_say_a_little_more():
    street, garden = "The street", ("Gardens, then houses", "Gardens, then houses, 35 m")
    words = {"10s": (street, "Kerkstraat", "The street, houses 9 m"), "100s": (street, "Dorpstraat", "The street, houses 9 m"), "190": garden}
    assert orient.looks(words) == {"10s": "Kerkstraat", "100s": "Dorpstraat", "190": "Gardens, then houses"}
    words = {"10s": (street, "Kerkstraat", "The street, houses 9 m"), "100s": (street, "Kerkstraat", "The street, an open view"), "190": garden, "191": garden}
    assert list(orient.looks(words).values()) == ["The street, houses 9 m", "The street, an open view", garden[1], garden[1]], "alike to the end is alike"


def test_every_side_of_a_home_says_what_it_looks_on(tmp_path, row):
    looks = laid_out(tmp_path, row)[1]
    assert list(looks) == [orient.key(s) for s in row["sides"]] and all(0 < len(w) <= orient.LOOKS and w[0].isupper() for w in looks.values())
    assert {looks[orient.key(s)] for s in row["sides"] if orient.key(s).endswith("s")} == {"The street"}


# ---------------------------------------------------------------- the photos

def test_more_photos_may_be_asked_for_than_the_judge_gets():
    assert photos.note(20, 30) == "20 of 12 photos could be read (the ad has 30; only the first 12 are fetched)"
    assert photos.note(20, 30, 24) == "20 of 24 photos could be read (the ad has 30; only the first 24 are fetched)"
