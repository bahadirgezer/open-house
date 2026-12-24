"""A home's photos read once, room by room: which photos are shown, what of an answer stands, when a stronger agent looks again, and what is sent
(house/reading.py). No network and no agent: the photos are drawn here, and the answers are written by hand."""

import copy
import io
import json
import re
from pathlib import Path

import pytest
from PIL import Image

from house import photos, reading as R, schema
from house.place import NoAnswer
from house.sun import orient
from tests import pictures

ROOT = Path(__file__).resolve().parents[1]
AD = "Twee slaapkamers naast de open keuken. Terras op het zuiden.\nVoorbeeldstraat 12, 2800 Mechelen. Bel Jan op 09 123 45 67 of mail jan@voorbeeld.be."


def listing(key: str, urls, text: str = AD, gone: bool = False, **data) -> dict:
    return {"key": key, "source": key.split(":")[0], "gone": gone, "data": {"photos": list(urls), "description": text, **data}}


def ad(key: str, many: int, first: int = 1, **kw) -> dict:
    """An ad with `many` photos: of the rooms `first` and on, as its site has them."""
    return listing(key, [f"https://{key.split(':')[0]}.example/736x736/{first + i}.jpg" for i in range(many)], **kw)


class Portals:
    """Stands in for house/photos.py: each portal has the photo of room n as it encodes one. `down`: hosts that do not answer; `gone`, `late`, `broken`:
    addresses that are gone, that fail now, and that are no picture."""

    def __init__(self, down=(), gone=(), late=(), broken=()):
        self.down, self.gone, self.late, self.broken, self.asked = set(down), set(gone), set(late), set(broken), []

    def picture(self, url: str) -> bytes:
        im = pictures.room(int(re.search(r"(\d+)\.jpg", url)[1]))
        return pictures.as_padded(im) if "site-b" in url else pictures.small(im) if "site-e" in url else pictures.as_jpeg(im)

    def __call__(self, urls, folder: Path) -> dict:
        folder.mkdir(parents=True, exist_ok=True)
        files, failed = [], []
        for n, url in enumerate(urls, 1):
            self.asked.append(url)
            is_ = lambda some: url in some or url.replace("1500x1500", "736x736") in some
            if any(h in url for h in self.down) or is_(self.late):
                failed.append({"n": n, "url": url, "why": "HTTP 503"})
            elif is_(self.gone):
                failed.append({"n": n, "url": url, "why": "HTTP 404"})
            else:
                f = folder / f"{n:02d}.jpg"
                f.write_bytes(b"no picture" if is_(self.broken) else self.picture(url))
                files.append(str(f))
        return {"files": files, "failed": failed}


def numbers(shots) -> list[int]:
    return [int(re.search(r"(\d+)\.jpg", s.url)[1]) for s in shots]


# ---------------------------------------------------------------- the photos

def test_a_photo_on_two_portals_is_one_and_the_larger_copy_is_kept(tmp_path):
    shots, there = R.gathered([ad("site-e:1", 5), ad("site-a:1", 4), ad("site-b:1", 3, first=2)], tmp_path, Portals())
    assert numbers(shots) == [1, 2, 3, 4, 5] and there == 5
    assert [s.url.split("/")[2].split(".")[0] for s in shots] == ["site-a", "site-b", "site-b", "site-b", "site-e"]
    assert (shots[1].w, shots[1].h) == (1200, 800) and len({s.print for s in shots}) == 5


def test_what_only_another_ad_has_comes_after_the_photos_of_the_ad_with_the_most(tmp_path):
    shots, _ = R.gathered([ad("site-a:1", 3, first=7), ad("site-b:1", 6)], tmp_path, Portals())
    assert numbers(shots) == [1, 2, 3, 4, 5, 6, 7, 8, 9]


def test_the_address_is_the_ad_s_own_and_the_photo_is_read_as_large_as_its_portal_has_it(tmp_path, monkeypatch):
    monkeypatch.setattr(orient, "large", lambda url: url.replace("736x736", "1500x1500"))      # as a reader knows it of its own site
    portals = Portals()
    shots, _ = R.gathered([ad("site-a:1", 1)], tmp_path, portals)
    assert shots[0].url == "https://site-a.example/736x736/1.jpg" and portals.asked == ["https://site-a.example/1500x1500/1.jpg"]


def test_of_seventy_photos_the_first_fifty_and_the_last_ten_are_read_and_it_says_how_many_there_were(tmp_path):
    shots, there = R.gathered([ad("site-a:1", 70)], tmp_path, Portals())
    assert numbers(shots) == [*range(1, 51), *range(61, 71)] and there == 70


def test_an_ad_that_is_gone_is_read_only_when_no_other_is_left(tmp_path):
    assert numbers(R.gathered([ad("site-a:1", 5, gone=True), ad("site-b:1", 2)], tmp_path, Portals())[0]) == [1, 2]
    assert numbers(R.gathered([ad("site-a:1", 5, gone=True)], tmp_path, Portals())[0]) == [1, 2, 3, 4, 5]


@pytest.mark.parametrize("portals", [Portals(down=["site-a"]), Portals(late=[f"https://site-a.example/736x736/{n}.jpg" for n in range(1, 11)])])
def test_a_home_whose_portal_keeps_back_half_of_its_photos_is_not_read_from_the_others(tmp_path, portals):
    with pytest.raises(NoAnswer):
        R.gathered([ad("site-a:1", 20), ad("site-b:1", 12)], tmp_path, portals)


def test_one_photo_that_does_not_come_while_its_portal_gives_the_others_is_a_broken_one(tmp_path):
    assert len(R.gathered([ad("site-a:1", 12)], tmp_path, Portals(late=["https://site-a.example/736x736/3.jpg"]))[0]) == 11
    with pytest.raises(NoAnswer):
        R.gathered([ad("site-a:1", 1)], tmp_path, Portals(late=["https://site-a.example/736x736/1.jpg"]))


def test_photos_that_are_gone_or_no_picture_have_no_number_and_none_at_all_is_said(tmp_path):
    at = "https://site-a.example/736x736/{}.jpg".format
    assert numbers(R.gathered([ad("site-a:1", 5)], tmp_path / "a", Portals(gone=[at(1), at(2)], broken=[at(4)]))[0]) == [3, 5]
    with pytest.raises(R.NoPhotos):
        R.gathered([ad("site-a:1", 2)], tmp_path / "b", Portals(gone=[at(1), at(2)]))
    with pytest.raises(R.NoPhotos):
        R.gathered([ad("site-a:1", 0)], tmp_path / "c", Portals())


def test_two_portals_are_asked_in_turns(tmp_path):
    portals = Portals()
    R.gathered([ad("site-a:1", 3), ad("site-b:1", 3)], tmp_path, portals)
    assert [u.split("/")[2].split(".")[0] for u in portals.asked] == ["site-a", "site-b"] * 3


def test_a_home_whose_photos_were_all_read_before_gets_the_addresses_they_have_now(tmp_path):
    before, _ = R.gathered([ad("site-a:1", 4)], tmp_path / "a", Portals())
    prints = [[n, s.print] for n, s in enumerate(before, 1)]
    again, _ = R.gathered([ad("site-b:9", 3, first=2)], tmp_path / "b", Portals())
    assert [(n, u.split("/")[2], w, h) for n, u, w, h in R.known(again, prints)] == [(2, "site-b.example", 1200, 800), (3, "site-b.example", 1200, 800), (4, "site-b.example", 1200, 800)]
    more, _ = R.gathered([ad("site-b:9", 4, first=2)], tmp_path / "c", Portals())
    assert R.known(more, prints) is None and R.known(again, None) is None


# ---------------------------------------------------------------- the ad's words, and the folders

@pytest.mark.parametrize("text, left", [
    ("Ruime living. Contacteer ons op 09 123 45 67.", "Ruime living."),
    ("Bezoek? Mail jan@voorbeeld.be of kijk op www.voorbeeld.be. Grote tuin.", "Bezoek? Grote tuin."),
    ("Contact Jan Voorbeeld for a visit. Two bedrooms.", "Two bedrooms."),
    ("Gelegen in de Voorbeeldstraat 12, met terras.", "Gelegen in de […], met terras."),
    ("Duplex à louer rue de l'Exemple 12 à Malines.", "Duplex à louer […] à Malines."),
    ("Keuken vernieuwd op 01/02/2019. Living van 40 m².", "Keuken vernieuwd op 01/02/2019. Living van 40 m²."),
    ("De living komt in contact met de tuin.", "De living komt in contact met de tuin."),
    ("Op 300 m van de Voorbeeldlaan 40 m² terras.", "Op 300 m van de Voorbeeldlaan 40 m² terras."),
])
def test_an_ad_s_words_go_without_whom_to_call_and_where(text, left):
    assert R.bare(text) == left


ROW = {"property_id": "p_1", "type": "apartment", "bedrooms": 2, "living_m2": 90, "box": "0201", "prints": None}


def laid_out(tmp_path, many: int, **row) -> tuple[Path, Path]:
    r = {**ROW, "listings": [ad("site-a:1", many, floor=2, build_year=1972)], **row}
    shots, _ = R.gathered(r["listings"], tmp_path / "fetched", Portals())
    R.lay_out(tmp_path / "kept", tmp_path / "shown", r, shots)
    return tmp_path / "kept", tmp_path / "shown"


def names(folder: Path) -> list[str]:
    return sorted(f.name for f in folder.iterdir())


def test_the_reader_gets_the_ad_the_sheets_and_each_photo_and_the_checker_the_sheets_alone(tmp_path):
    _, shown = laid_out(tmp_path, 13)
    assert names(shown / "checker") == ["photos-1.jpg", "photos-2.jpg"]
    assert names(shown / "reader") == sorted(["ad.json", "photos-1.jpg", "photos-2.jpg", *(f"photo-{n:02d}.jpg" for n in range(1, 14))])
    with Image.open(shown / "reader" / "photo-01.jpg") as im:
        assert max(im.size) <= orient.ALONE


def test_an_ad_of_one_photo_is_laid_out_too(tmp_path):
    _, shown = laid_out(tmp_path, 1)
    assert names(shown / "reader") == ["ad.json", "photo-01.jpg", "photos-1.jpg"]


def test_the_reader_is_told_neither_the_number_of_bedrooms_nor_the_address_nor_which_way_a_room_faces(tmp_path):
    _, shown = laid_out(tmp_path, 1)
    doc = json.loads((shown / "reader" / "ad.json").read_text())
    assert doc["home"] == {"type": "apartment", "living_m2": 90, "floor": 2}
    said = json.dumps(doc, ensure_ascii=False)
    assert "open keuken" in said
    for secret in ("Voorbeeldstraat", "Jan", "123 45", "zuiden", "0201", "site-a", "example", "1972"):
        assert secret not in said


@pytest.mark.parametrize("text, word", [
    ("Contacteer ons voor een bezoek aan het kijkappartement.", "kijkappartement"),
    ("Kom langs in de kijkwoning!", "kijkwoning"),
    ("Bezoek ons Modelappartement", "Modelappartement"),
    ("Er is een toonappartement.", "toonappartement"),
    ("Visitez notre appartement-témoin.", "appartement-témoin"),
    ("Visit our show flat today", "show flat"),
    ("Tour the show apartment this Saturday.", "show apartment"),
    ("Aangenaam doorkijkappartement van 55 m².", None),
    ("un escalier en chêne, témoin du passé de ces murs", None),
    ("The photos show home comforts of every kind, and a modelkeuken.", None),
])
def test_an_ad_that_names_a_show_flat_is_known_by_its_word(text, word):
    assert R.show_flat([ad("site-a:1", 1, text="Mooi appartement."), ad("site-b:1", 1, text=text)]) == word


def test_the_agents_are_told_of_a_show_flat_also_where_the_sentence_that_names_it_says_whom_to_call(tmp_path):
    _, shown = laid_out(tmp_path, 1, listings=[ad("site-a:1", 1, text="Contacteer ons voor een bezoek aan het kijkappartement. Ruim terras.")])
    doc = json.loads((shown / "reader" / "ad.json").read_text())
    assert doc["ads"] == ["Ruim terras."] and doc["home"]["show_flat"] == "kijkappartement"


def test_what_an_agent_wrote_over_is_not_what_the_next_one_sees(tmp_path):
    kept, shown = laid_out(tmp_path, 2)
    (shown / "reader" / "ad.json").write_text("{}")
    R.lay_open(kept, shown, answer(8), [{"point": 1, "alarm": "unsure", "photos": [1], "X": "Photo 1 may be another flat.", "ours": "unsure 0"}])
    assert "open keuken" in (shown / "examiner" / "ad.json").read_text()


# ---------------------------------------------------------------- an answer, made by hand: eight photos of a flat

def line(n: int, in_=None, **kw) -> dict:
    return {"n": n, "in": in_, "real": "photo", "of": "this", "window": False, "sees": None, "shows": "a quiet street of row houses" if in_ in R.STREET else None, **kw}


def room(name: str, is_: str, photos_=(), **kw) -> dict:
    return {"is": is_.split(), "name": name, "floor": None, "m2": None, "from": "photos" if photos_ else "words", "photos": list(photos_), "seen": None, "says": None, "light": None, "why": None, **kw}


def answer(many: int = 8, **kw) -> dict:
    """Living room with open kitchen 1 and 2, two bedrooms 4 and 5, bathroom 6, terrace 7; 3 the street front, 8 a plan, and what follows is unclear."""
    return copy.deepcopy({
        "shows": "one home",
        "photos": [line(1, window=True, sees="gardens"), line(2), line(3, "front"), *(line(n) for n in (4, 5, 6)), line(7, window=True), line(8, "plan"), *(line(n, "unclear") for n in range(9, many + 1))],
        "rooms": [room("Bathroom", "bathroom", [6]), room("Bedroom 1", "bedroom", [4]), room("Living room and kitchen", "living kitchen", [1, 2], seen="white units, oak floor"),
                  room("Terrace", "terrace", [7]), room("Bedroom 2", "bedroom", [5])],
        "flags": [], "missing": [], "unsure": [], **kw})


def check(*rooms, none=(3, 8), another=(), computer=(), plan=None) -> dict:
    """The second look: `rooms` as "living 1 2"; without any, it finds what `answer` found."""
    rooms = rooms or ("living 1 2", "bedroom 4", "bedroom 5", "bathroom 6", "outdoors 7")
    return {"rooms": [{"is": r.split()[0], "photos": [int(n) for n in r.split()[1:]]} for r in rooms], "none": list(none), "another": list(another), "computer": list(computer), "plan_bedrooms": plan}


def changed(a: dict, where: str, **kw) -> dict:
    """The answer with one of its photos ("photo 3") or rooms ("Bedroom 1") otherwise."""
    for x in a["photos"] if where.startswith("photo ") else a["rooms"]:
        if where in (f"photo {x.get('n')}", x.get("name")):
            x.update(kw)
    return a


def test_an_answer_that_is_whole_stands():
    assert R.problems(answer(), 8) == []


@pytest.mark.parametrize("bad, says", [
    (lambda a: a["photos"].pop(), "photo 8 has 0 lines"),
    (lambda a: a["photos"].append(line(8, "plan")), "photo 8 has 2 lines"),
    (lambda a: a["photos"].append(line(9, "plan")), "there is no photo 9"),
    (lambda a: changed(a, "Bedroom 1", photos=[4, 9]), "there is no photo 9"),
    (lambda a: changed(a, "Bedroom 2", photos=[5, 4]), 'photo 4 has null in `in`, so it is of a room of this home, but it is in 2 rooms, "Bedroom 1" and "Bedroom 2"'),
    (lambda a: changed(a, "photo 8", **{"in": None}), "photo 8 has null in `in`, so it is of a room of this home, but it is in the photos of none"),
    (lambda a: changed(a, "photo 4", **{"in": "unclear"}), 'photo 4 is in "Bedroom 1" and its `in` is unclear'),
    (lambda a: changed(a, "photo 3", of="another"), "a photo of another home is elsewhere"),
    (lambda a: changed(a, "photo 8", **{"in": "elsewhere"}), "a photo of another home is elsewhere"),
    (lambda a: changed(a, "Bedroom 2", name="bedroom 1"), 'two rooms are called "bedroom 1"'),
    (lambda a: changed(a, "Bedroom 2", **{"is": []}), "has an empty `is`"),
    (lambda a: a["rooms"].append(room("Cellar", "cellar", **{"from": "photos"})), '"Cellar" is from photos and has no photos'),
    (lambda a: changed(a, "Bathroom", **{"from": "plan"}), '"Bathroom" is from plan and has photos'),
    (lambda a: changed(a, "photo 3", shows=None), "photo 3 (front) has nothing in `shows`"),
    (lambda a: a.update(rooms=[], photos=[line(n, "unclear") for n in range(1, 9)]), "rooms is empty"),
    (lambda a: changed(a, "photo 8", of="another", **{"in": "elsewhere"}), "shows says one home, and there are photos of another"),
    (lambda a: a.update(shows="drawings only"), "shows says drawings only"),
    (lambda a: a.pop("missing"), "missing"),
    (lambda a: changed(a, "Bedroom 1", **{"is": ["boudoir"]}), "boudoir"),
])
def test_what_breaks_what_others_read_is_refused_in_a_sentence_its_reader_can_act_on(bad, says):
    a = answer()
    bad(a)
    assert any(says in p for p in R.problems(a, 8)), R.problems(a, 8)


def test_a_balcony_that_is_only_seen_through_its_door_is_a_room_and_says_where_it_is_seen():
    """One behind the kitchen, say, that its ad does not name and nobody stood on with a camera."""
    a = answer()
    a["rooms"].append(room("Balcony", "balcony", why="past the kitchen door in photo 2", **{"from": "photos"}))
    assert R.problems(a, 8) == []
    assert [r for r in R.reading(R.own(a, 2)[0], shots(), [])["rooms"] if r["is"] == ["balcony"]][0]["why"] == "past the kitchen door in photo 2"
    assert R.settled(a, examined((1, True), photos_=[(8, "Bedroom 2")]), [in_doubt(8)])[0]["rooms"][-1]["name"] == "Balcony"
    a["rooms"][-1]["why"] = None
    assert '"Balcony" is from photos and has no photos' in R.problems(a, 8)[0]


def test_a_hall_that_is_only_seen_past_a_door_is_left_out_and_nobody_is_asked_again():
    a = answer()
    a["rooms"].append(room("Hall", "hall", why="past the bedroom door in photo 4", **{"from": "photos"}))
    assert R.problems(a, 8) == []
    after, did = R.mended(a)
    assert after["rooms"] == answer()["rooms"] and did == ["in no photo of its own: Hall"]
    for name, is_ in (("Bedroom 3", "bedroom"), ("Shower room", "bathroom"), ("Study", "office")):
        a["rooms"][-1] = room(name, is_, why="past the hall door in photo 4", **{"from": "photos"})
        assert f'"{name}" is from photos and has no photos' in R.problems(a, 8)[0], "a room that counts is not lost without a word"


def test_an_ad_that_is_only_a_drawing_and_a_logo_has_no_rooms_and_that_is_an_answer():
    a = answer(shows="drawings only", rooms=[], photos=[line(1, "drawing", real="drawn"), line(2, "card")])
    assert R.problems(a, 2) == []


@pytest.mark.parametrize("seen, left", [
    ("white units, oak floor of 1990, painted walls", "white units, painted walls"),
    ("kitchen from 2021", None),
    ("brown tiles; '70s bath", "brown tiles"),
    ("a bathroom of the eighties, dated", "dated"),
    ("new boiler according to the ad, white walls", "white walls"),
    ("white units, 2 windows, oak floor", "white units, 2 windows, oak floor"),
])
def test_a_year_or_the_ad_s_word_is_cut_out_of_what_is_seen_and_no_one_is_asked_again(seen, left):
    a = changed(answer(), "Bathroom", seen=seen, says="renovated in 2021")
    assert R.problems(a, 8) == []
    mended, did = R.mended(a)
    bath = next(r for r in mended["rooms"] if r["name"] == "Bathroom")
    assert bath["seen"] == left and bath["says"] == "renovated in 2021" and did == ([] if seen == left else ["seen: Bathroom"])


def test_a_fault_in_a_picture_a_computer_made_is_none_and_real_photos_come_first():
    a = changed(answer(flags=[{"photo": 1, "what": "crack"}, {"photo": 2, "what": "damp"}]), "photo 1", real="furnished")
    mended, did = R.mended(a)
    assert mended["flags"] == [{"photo": 2, "what": "damp"}] and did == ["flag: photo 1"]
    assert next(r["photos"] for r in mended["rooms"] if "living" in r["is"]) == [2, 1]


def test_what_is_too_long_blank_or_out_of_range_is_put_right_without_asking():
    a = answer(missing=["bathroom", " "] * 9, flags=[{"photo": 6, "what": "stain " * 60}, {"photo": 6, "what": ""}])
    changed(changed(a, "photo 1", sees="\u202egardens\u2069\u200f \x07and\u200e\nhou\u061cses", shows="  "), "Bathroom", why="word " * 100, m2=0, floor=99, seen="")
    a = R.trimmed(a)
    assert R.problems(a, 8) == []
    bath = next(r for r in a["rooms"] if r["name"] == "Bathroom")
    assert len(bath["why"]) <= 300 and bath["why"].endswith("word…") and (bath["m2"], bath["floor"], bath["seen"]) == (None, None, None)
    assert a["photos"][0]["sees"] == "gardens and houses" and a["photos"][0]["shows"] is None
    assert len(a["missing"]) == 9 and len(a["flags"]) == 1 and len(a["flags"][0]["what"]) <= 160


@pytest.mark.parametrize("junk", [None, 3, "text", [], {}, {"photos": None}, {"photos": [None], "rooms": [{}]}, {"rooms": [{"is": "living", "photos": [True, "1"]}]}])
def test_an_answer_of_no_shape_at_all_is_refused_and_breaks_nothing(junk):
    assert R.problems(R.trimmed(junk), 8) and R.check_problems(R.trimmed(junk, R.shape("checker")), 8) and R.examined_problems(R.trimmed(junk, R.shape("examiner")), answer(), [], 8)


# ---------------------------------------------------------------- the second look, and the alarms

def rang(a=None, c=None, said=2, show=None) -> dict[str, dict]:
    points = R.alarms(a or answer(), c or check(), said, show)
    assert [p["point"] for p in points] == list(range(1, len(points) + 1))
    return {p["alarm"]: p for p in points}


def test_two_looks_that_agree_with_each_other_and_with_the_ad_ring_nothing():
    assert rang() == {} and rang(said=None) == {}


def test_the_second_look_puts_every_photo_in_one_place_or_is_refused():
    assert R.check_problems(check(), 8) == []
    assert R.check_problems(check("living 1 2", "bedroom 4", "bedroom 5", none=[3, 8]), 8) == [], "of a few it may say nothing: then the two do not differ on them"
    assert "photos 5, 6, 7 are in none of rooms, none and another" in R.check_problems(check("living 1 2", "bedroom 4"), 8)[0]
    assert "photo 3 is in 2 places" in R.check_problems(check(another=[3]), 8)[0]
    assert "there is no photo 9" in R.check_problems(check(none=[3, 8, 9]), 8)[0]


def test_photos_the_second_look_says_nothing_of_ring_nothing():
    assert rang(c=check("living 1 2", "bedroom 4", "bedroom 5", none=[3, 8])) == {}


def test_photos_of_another_kind_ring_when_two_are_taken_for_the_same_thing():
    assert rang(c=check("living 1 2", "bedroom 4", "bedroom 5", "other 6", "outdoors 7")) == {}
    assert rang(c=check("living 1 2", "bedroom 4", "bedroom 5", "other 6", "outdoors 7 3", none=[8])) == {}, "two that differ in two ways: tried on homes whose rooms were known, that was never a fault"
    a = answer(9)
    a["photos"][8]["in"] = None
    changed(a, "Bathroom", photos=[6, 9])
    point = rang(a, check("living 1 2", "bedroom 4", "bedroom 5", "other 6 9", "outdoors 7 3", none=[8]))["checker"]
    assert point["photos"] == [3, 6, 9, 7]                   # those in doubt first; 7 is of the terrace that 3 was put with
    assert {point["X"], point["Y"]} == {"no room: 3; bathroom: 6, 9; outdoors: 7", "outdoors: 3, 7; other: 6, 9"}


def test_a_room_that_is_two_things_may_be_called_either():
    a = answer()
    a["rooms"] = [room("Living room and kitchen", "living kitchen", [1, 2]), room("Bedroom with a shower", "bedroom bathroom", [4, 6]), room("Bedroom 2", "bedroom", [5]), room("Terrace", "terrace laundry", [7])]
    assert rang(a, check("living 1 2", "bathroom 4 6", "bedroom 5", "other 7")) == {}
    studio = answer()
    studio["rooms"] = [room("Studio", "living bedroom", [1, 2, 4, 5]), room("Bathroom", "bathroom", [6]), room("Terrace", "terrace", [7])]
    assert rang(studio, check("bedroom 1 2 4 5", "bathroom 6", "outdoors 7"), said=1) == {}
    assert "checker" in rang(studio, check("bathroom 1 2", "living 4 5", "bathroom 6", "outdoors 7"), said=1)


def test_a_bedroom_that_one_joins_and_the_other_parts_rings_unless_the_ad_has_as_many_as_the_reader():
    one = check("living 1 2", "bedroom 4 5", "bathroom 6", "outdoors 7")
    point = rang(c=one, said=None)["checker"]
    assert point["photos"] == [4, 5] and {point["X"], point["Y"]} == {"bedroom: 4; another bedroom: 5", "bedroom: 4, 5"}
    assert rang(c=one, said=2) == {}, "the reader and the ad's facts, who know nothing of each other, find two"
    assert list(rang(c=one, said=1)) == ["bedrooms", "checker"]
    joined = answer()
    joined["rooms"] = [r for r in changed(joined, "Bedroom 1", photos=[4, 5])["rooms"] if r["name"] != "Bedroom 2"]
    assert list(rang(joined, said=2)) == ["bedrooms", "checker"] and rang(joined, said=1) == {}


def test_whether_a_kitchen_is_a_room_of_its_own_rings_nothing_and_a_living_room_that_is_a_bedroom_does():
    a = answer(9)
    a["photos"][8]["in"] = None
    a["rooms"].append(room("Kitchen", "kitchen", [9]))
    changed(a, "Living room and kitchen", photos=[1, 2], **{"is": ["living"]})
    assert rang(a, check("living 9", "kitchen 1 2", "bedroom 4", "bedroom 5", "bathroom 6", "outdoors 7")) == {}
    assert rang(a, check("bedroom 1 2", "kitchen 9", "bedroom 4", "bedroom 5", "bathroom 6", "outdoors 7"))["checker"]["photos"] == [1, 2]


def test_a_hall_that_is_the_home_s_own_for_one_and_shared_for_the_other_rings_nothing():
    a = answer(10)
    for n in (9, 10):
        changed(a, f"photo {n}", **{"in": "common"})
    assert rang(a, check("living 1 2", "bedroom 4", "bedroom 5", "bathroom 6", "outdoors 7", "other 9 10")) == {}


def test_an_eat_in_kitchen_may_be_a_kitchen_or_a_dining_room():
    a = answer()
    a["rooms"][2:3] = [room("Kitchen", "kitchen dining", [1, 2])]
    assert rang(a, check("kitchen 1 2", "bedroom 4", "bedroom 5", "bathroom 6", "outdoors 7")) == {} == rang(a)


def test_the_number_of_bedrooms_is_held_against_the_ad_s_and_the_plan_s():
    assert rang(said=2) == {} == rang(c=check(plan=2))
    point = rang(said=3)["bedrooms"]
    assert point["photos"] == [8, 4, 5]
    assert {point["X"], point["Y"]} == {"2 bedrooms; Bedroom 1: photos 4; Bedroom 2: photos 5", "3 bedrooms, by the facts of the ad"}
    assert rang(c=check(plan=3))["plan"]["photos"] == [8, 4, 5]
    more = changed(changed(answer(11), "Bedroom 1", photos=[4, 9, 10]), "Bedroom 2", photos=[5, 11])
    assert rang(more, said=3)["bedrooms"]["photos"] == [8, 4, 5, 9, 11, 10], "one of each room first: not all of them are opened"


def test_a_bedroom_no_photo_shows_counts_and_a_studio_s_room_may_be_one_or_none():
    a = answer()
    a["rooms"].append(room("Bedroom 3", "bedroom"))
    assert rang(a, said=3) == {}
    studio = answer()
    studio["rooms"] = [room("Studio", "living kitchen bedroom", [1, 2, 4, 5]), room("Bathroom", "bathroom", [6]), room("Terrace", "terrace", [7])]
    assert list(R.bedrooms(studio["rooms"])) == [0, 1]


def test_photos_of_another_flat_ring_whoever_saw_them():
    a = changed(answer(shows="several homes"), "photo 5", of="another", **{"in": "elsewhere"})
    a["rooms"].pop()
    points = rang(a, check("living 1 2", "bedroom 4", "bathroom 6", "outdoors 7", another=[5]), said=1)
    assert list(points) == ["several"] and points["several"]["X"] == "Photo 5 is of another home" and "Y" not in points["several"]
    its = points["several"]["photos"]
    assert its[0] == 5 and sorted(its) == [1, 4, 5, 6, 7, 8]                    # itself first, one of each room, and the plan
    only_second = rang(c=check("living 1 2", "bedroom 4", "bathroom 6", "outdoors 7", another=[5]))["several"]
    assert {only_second["X"], only_second["Y"]} == {"Photo 5 is of another home", "All photos are of one home"}


def test_an_ad_that_names_a_show_flat_rings_where_its_reader_saw_one_home():
    """A project may show its show flat, with a bedroom more, in the ad of a flat that is still to be built."""
    point = rang(show="kijkappartement")["several"]
    assert point["photos"] == [6, 4, 1, 7, 5, 2, 8], "one of each room, then every other photo of a room, for all of them may have to go, and the plan"
    assert {point["X"], point["Y"]} == {"All photos are of one home", 'The photos of its rooms are of the show flat that the ad names ("kijkappartement")'}
    assert R.alarms(project("drawings only"), None, 1, "kijkappartement") == [], "where nobody photographed a room, none is given as this home's"


def of_a_show_flat() -> dict:
    """`answer` by a reader who saw whose rooms those are: they are elsewhere, and the home has what its ad says."""
    a = answer(shows="several homes", rooms=[room("Living room and kitchen", "living kitchen", says="open kitchen"), room("Terrace", "terrace", says="a large terrace")])
    for n in (1, 2, 4, 5, 6, 7):
        changed(a, f"photo {n}", of="another", shows="a room of the show flat", **{"in": "elsewhere"})
    return a


def test_a_show_flat_that_the_ad_names_and_its_reader_saw_is_no_doubt():
    assert R.problems(of_a_show_flat(), 8) == []
    assert rang(of_a_show_flat(), show="kijkappartement") == {}, "the second look knows no words, and sees rooms there"
    assert list(rang(of_a_show_flat())) == ["checker", "several"], "without such a word it is what one of them thinks"
    assert [(r["name"], r["from"]) for r in R.own(of_a_show_flat(), 2)[0]["rooms"]] == [("Living room and kitchen", "words"), ("Terrace", "words"), ("Bedroom 1", "words"), ("Bedroom 2", "words")]


def test_a_card_or_a_picture_of_the_neighbourhood_is_of_no_other_flat_whatever_house_is_in_it():
    """An agency's card with a house on it: if its reader says card and the examiner another home, the page would tell of several flats."""
    for kind in ("card", "area", "drawing"):
        for of in ("another", "unknown"):
            a = changed(answer(), "photo 8", of=of, **{"in": kind, "shows": "a family before a new house"})
            assert R.problems(a, 8) == [], "nobody is asked again for that"
            a, did = R.mended(a)
            assert a["photos"][7]["of"] == "this" and did == [] and rang(a) == {}
    a = changed(answer(), "photo 8", **{"in": "card", "shows": "a family before a new house"})
    for to in ("card", "elsewhere"):
        after, _, moved = R.settled(a, examined((1, True), photos_=[(8, to, "another")]), [in_doubt(8, alarm="unsure")])
        assert after["photos"][7]["in"] == to and moved == ([] if to == "card" else [[8, "card", "elsewhere"]])
        assert after["shows"] == ("one home" if to == "card" else "several homes") and after["photos"][7]["of"] == ("this" if to == "card" else "another")


def test_a_doubt_is_asked_only_where_one_looks_again_anyway_and_is_of_a_room_that_counts_or_of_whose_home_it_is():
    doubt = lambda *ns: answer(unsure=[{"photos": list(ns), "what": "One room or two."}])
    assert rang(doubt(4, 5)) == {} == rang(doubt()), "a doubt of its reader alone sends nobody: a closer look settled none that it had wrong"
    assert list(rang(doubt(4, 5), said=3)) == ["bedrooms", "unsure"] and list(rang(doubt(6), said=3)) == ["bedrooms"] == list(rang(doubt(8), said=3)), "where one looks again anyway, it is asked too"


def test_nobody_is_told_whose_answer_is_whose_and_the_order_is_by_lot():
    first = set()
    for said in range(3, 12):
        point = rang(said=said)["bedrooms"]
        first.add(point["ours"])
        assert point[point["ours"]].startswith("2 bedrooms;") and point == rang(said=said)["bedrooms"]
    assert first == {"X", "Y"}


def test_the_examiner_is_shown_the_points_without_whose_they_are_and_the_sheets_they_are_on(tmp_path):
    kept, shown = laid_out(tmp_path, 13)
    a = answer(13)
    R.lay_open(kept, shown, a, R.alarms(a, check("living 1 2", "bedroom 4 5", "bathroom 6", "outdoors 7", none=[3, *range(8, 14)]), None))
    asked = json.loads((shown / "examiner" / "asked.json").read_text())
    assert asked["sheets"] == ["photos-1.jpg"] and set(asked["points"][0]) == {"point", "alarm", "photos", "X", "Y"} and asked["open"] == [4, 5]
    assert asked["rooms"][1] == {"name": "Bedroom 1", "is": ["bedroom"], "floor": None, "from": "photos", "photos": [4]} and asked["no_room"]["plan"] == [8]
    assert "bedrooms" not in asked and (shown / "examiner" / "photo-13.jpg").exists()


def test_of_many_photos_in_doubt_the_examiner_opens_six_the_foremost_of_each_alarm_in_turns_and_then_those_its_reader_was_unsure_of(tmp_path):
    kept, shown = laid_out(tmp_path, 13)
    opened = lambda *points: (R.lay_open(kept, shown, answer(13), [{"point": i, "alarm": alarm, "photos": ns, "X": "a", "ours": "X"} for i, (alarm, ns) in enumerate(points, 1)]),
                              json.loads((shown / "examiner" / "asked.json").read_text()))[1]
    asked = opened(("checker", [13, 2, 1, 4, 5]), ("unsure", [8, 3]), ("several", [9, 7, 6, 11]))
    assert asked["open"] == [1, 2, 6, 7, 9, 13] and asked["points"][0]["photos"] == [1, 2, 4, 5, 13]
    assert opened(("unsure", [8, 3]), ("checker", [13, 2]))["open"] == [2, 3, 8, 13]


# ---------------------------------------------------------------- what the examiner settled

def examined(*points, photos_=(), rooms=()) -> dict:
    """`points`: (number, settled); `photos_`: (photo, where to), or (photo, where to, of)."""
    return {"points": [{"point": n, "settled": s, "sure": 90, "why": f"The radiator of point {n}."} for n, s in points],
            "photos": [{"n": p[0], "to": p[1], "real": "photo", "of": p[2] if len(p) > 2 else "another" if p[1] == "elsewhere" else "this"} for p in photos_],
            "rooms": [{"name": n, "is": is_.split(), "from": from_, "gone": gone} for n, is_, from_, gone in rooms]}


def in_doubt(*photos_, alarm="checker", n=1) -> dict:
    return {"point": n, "alarm": alarm, "photos": list(photos_), "X": "bedroom: 4; another bedroom: 5", "Y": "bedroom: 4, 5", "ours": "X"}


def rooms_of(a: dict) -> dict[str, list[int]]:
    return {r["name"]: r["photos"] for r in a["rooms"]}


def test_two_bedrooms_that_are_one_become_one():
    e, points = examined((1, True), photos_=[(4, "Bedroom 1"), (5, "Bedroom 1")], rooms=[("Bedroom 2", "bedroom", "photos", True)]), [in_doubt(4, 5)]
    assert R.examined_problems(e, answer(), points, 8) == []
    a, looked, moved = R.settled(answer(), e, points)
    assert rooms_of(a)["Bedroom 1"] == [4, 5] and "Bedroom 2" not in rooms_of(a) and looked == ["checker"] and moved == [[5, "Bedroom 2", "Bedroom 1"]]
    assert R.problems(a, 8) == [] and a["unsure"] == []
    assert next(r["why"] for r in a["rooms"] if r["name"] == "Bedroom 1") == "The radiator of point 1."


def test_a_bedroom_that_is_two_gets_another_and_one_without_photos_may_stay_by_the_ad_s_words():
    a = changed(answer(), "Bedroom 1", photos=[4, 5])
    a["rooms"].pop()
    e = examined((1, True), photos_=[(4, "Bedroom 1"), (5, "Bedroom 2")], rooms=[("Bedroom 2", "bedroom", "photos", False), ("Bedroom 3", "bedroom", "words", False)])
    assert R.examined_problems(e, a, [in_doubt(4, 5)], 8) == []
    out, _, moved = R.settled(a, e, [in_doubt(4, 5)])
    assert rooms_of(out)["Bedroom 2"] == [5] and rooms_of(out)["Bedroom 3"] == [] and moved == [[5, "Bedroom 1", "Bedroom 2"]] and R.problems(out, 8) == []


def test_a_photo_of_another_flat_leaves_the_rooms_and_a_room_it_was_alone_in_goes():
    e = examined((1, True), photos_=[(5, "elsewhere")])
    a, _, _ = R.settled(answer(), e, [in_doubt(5, alarm="several")])
    assert a["shows"] == "several homes" and "Bedroom 2" not in rooms_of(a) and R.problems(a, 8) == []
    assert next((p["in"], p["of"]) for p in a["photos"] if p["n"] == 5) == ("elsewhere", "another")


def test_the_rooms_of_a_show_flat_go_and_the_home_has_those_its_ad_gives():
    points = R.alarms(answer(), check(), 2, "kijkappartement")
    e = examined((1, True), photos_=[(n, "elsewhere") for n in (1, 2, 4, 5, 6, 7)], rooms=[("Terrace", "terrace", "words", False)])
    assert R.examined_problems(e, answer(), points, 8) == []
    a = R.own(R.settled(answer(), e, points)[0], 2)[0]
    assert a["shows"] == "several homes" and R.problems(a, 8) == []
    assert [(r["name"], r["from"], r["photos"]) for r in a["rooms"]] == [(name, "words", []) for name in ("Terrace", "Living room", "Kitchen", "Bedroom 1", "Bedroom 2")]


def test_what_could_not_be_settled_stays_as_it_was_and_is_said_to_be_open():
    e = examined((1, False), photos_=[(4, "Bedroom 1"), (5, "Bedroom 1", "unknown")], rooms=[("Bedroom 2", "bedroom", "photos", True)])
    a, looked, moved = R.settled(answer(), e, [in_doubt(4, 5)])
    assert rooms_of(a) == rooms_of(answer()) and moved == [] and looked == ["checker"] and a["unsure"] == [{"photos": [4, 5], "what": "The radiator of point 1."}]
    assert next(p["of"] for p in a["photos"] if p["n"] == 5) == "unknown" and R.problems(a, 8) == []


def test_a_photo_nobody_asked_about_is_not_moved():
    a, _, moved = R.settled(answer(), examined((1, True), photos_=[(4, "Bedroom 1"), (5, "Bedroom 2"), (6, "Bedroom 1")]), [in_doubt(4, 5)])
    assert rooms_of(a) == rooms_of(answer()) and moved == []


def test_a_doubt_that_is_settled_is_none_any_more_and_one_that_never_rang_stays():
    a = answer(unsure=[{"photos": [4, 5], "what": "One room or two."}, {"photos": [6], "what": "A bath or a shower."}])
    points = R.alarms(a, check(), 3)
    out, looked, _ = R.settled(a, examined((1, True), (2, True), photos_=[(4, "Bedroom 1"), (5, "Bedroom 2")]), points)
    assert [u["what"] for u in out["unsure"]] == ["A bath or a shower."] and looked == ["bedrooms", "unsure"]
    assert R.settled(a, None, R.alarms(a, check(), 2))[0]["unsure"] == a["unsure"], "where nobody looks again, all of them are told"


def test_without_an_examiner_s_answer_the_reading_stands_and_every_point_stays_open():
    a, looked, moved = R.settled(answer(unsure=[{"photos": [4, 5], "what": "One room or two."}]), None, R.alarms(answer(unsure=[{"photos": [4, 5], "what": "One room or two."}]), check(), 3))
    assert rooms_of(a) == rooms_of(answer()) and looked == [] == moved
    assert [u["what"] for u in a["unsure"]] == ["The ad's facts give another number of bedrooms.", "One room or two."]


@pytest.mark.parametrize("e, says", [
    (examined((1, True), photos_=[(4, "Bedroom 7")]), 'photo 4 goes to "Bedroom 7"'),
    (examined((1, True), photos_=[(9, "Bedroom 1")]), "there is no photo 9"),
    (examined((2, True), photos_=[(4, "Bedroom 1")]), "point 1 has no answer"),
    (examined((1, True), photos_=[(1, "unclear"), (2, "unclear")], rooms=[("Bedroom 1", "", "photos", False), ("Bedroom 9", "", "words", False)]), '"Bedroom 9" has an empty `is`'),
    ({"points": []}, "photos"),
])
def test_an_examiner_s_answer_that_cannot_be_put_into_the_reading_is_refused(e, says):
    assert any(says in p for p in R.examined_problems(e, answer(), [in_doubt(4, 5)], 8))


# ---------------------------------------------------------------- what is sent

def shots(many: int = 8) -> list:
    return [R.Shot(f"{n:032x}", f"https://site-a.example/{n}.jpg", 1500, 1000) for n in range(1, many + 1)]


# ---------------------------------------------------------------- the drawn pictures of a new building

def project(shows: str = "several homes", of: str = "this", **kw) -> dict:
    """A flat in a building that is still to be built: drawn pictures of a living room 1, 2 and of a bedroom 4; 3 the building; what the ad says of it."""
    a = answer(5, shows=shows, **kw)
    a["photos"] = [line(n, real="drawn", of=of) for n in (1, 2)] + [line(3, "drawing", real="drawn", shows="the building"), line(4, real="drawn", of=of), line(5, "elsewhere", real="drawn", of="another", shows="a duplex")]
    a["rooms"] = [room("Living room and kitchen", "living dining kitchen", [1, 2], seen="only computer pictures", says="living area and an open kitchen"), room("Bedroom 1", "bedroom", [4]), room("Terrace", "terrace", says="14 m2")]
    if shows == "drawings only":
        a["photos"][4] = line(5, "area")
    return a


def test_a_picture_that_is_drawn_whole_rings_nothing():
    a, second = project(of="unknown"), check("bedroom 1 2 5", "living 4", none=[3], another=[], plan=1)
    assert rang(a, second, said=1) == {} == rang(a, second, said=2) == rang(a, None, said=None)
    assert list(rang(a, second, said=0)) == ["bedrooms"], "more than the ad gives: its words may be of another flat"
    a["photos"][0]["real"] = "photo"
    assert list(rang(a, second, said=1)) == ["several"]


def test_a_drawn_picture_in_an_ad_of_several_flats_is_in_no_room_whoever_put_it_there():
    a, did = R.own(project(), 2)
    assert {p["n"]: (p["in"], p["of"]) for p in a["photos"]} == {1: ("unclear", "unknown"), 2: ("unclear", "unknown"), 3: ("drawing", "this"), 4: ("unclear", "unknown"), 5: ("unclear", "unknown")}
    assert [(r["name"], r["is"], r["from"], r["photos"]) for r in a["rooms"]] == [
        ("Living room", ["living", "kitchen"], "words", []), ("Terrace", ["terrace"], "words", []), ("Bedroom 1", ["bedroom"], "words", []), ("Bedroom 2", ["bedroom"], "words", [])]
    assert a["rooms"][0]["seen"] is None and a["rooms"][0]["says"] == "living area and an open kitchen" and a["missing"] == ["living room", "bedroom"]
    assert did == ["in no room: photo 1", "in no room: photo 2", "in no room: photo 4", "in no room: photo 5"] and R.reading(a, shots(5), [])["shows"] == "several homes"


def test_two_rooms_that_only_drawn_pictures_show_never_end_with_one_name():
    """The site turns down a reading with two rooms of one name, and the home then has none until its ads change."""
    a = project()
    a["rooms"] = [room("Living room and kitchen", "living dining kitchen", [1], says="a living room on the garden"), room("Living room", "living", [2], says="a second living room"), *a["rooms"][1:]]
    names = [r["name"] for r in R.own(a, 2)[0]["rooms"]]
    assert names[:2] == ["Living room 2", "Living room"] and len(set(names)) == len(names)


def test_the_drawn_pictures_of_one_flat_stay_where_its_reader_put_them_unless_he_does_not_know_whose_they_are():
    a = project("drawings only")
    assert R.own(copy.deepcopy(a), 1) == (a, [])
    a = R.own(project("drawings only", "unknown"), 1)[0]
    assert {p["in"] for p in a["photos"]} == {"unclear", "drawing", "area"} and a["shows"] == "drawings only"
    a = project("drawings only")
    a["photos"][4] = line(5, "elsewhere", real="drawn", of="another", shows="a duplex")
    assert R.own(a, 1)[0]["shows"] == "several homes", "one of another flat makes several"


def test_a_flat_that_nobody_photographed_has_the_rooms_its_words_and_facts_give():
    nothing_said = project()
    nothing_said["rooms"] = [room("Living room and kitchen", "living kitchen", [1, 2])]
    assert [(r["name"], *r["is"]) for r in R.own(nothing_said, 1)[0]["rooms"]] == [("Living room", "living"), ("Kitchen", "kitchen"), ("Bedroom", "bedroom")]
    studio = project()
    studio["rooms"] = [room("Studio", "living kitchen bedroom", [1, 2, 4], says="studio with an open kitchen and a sleeping corner")]
    assert [(r["name"], *r["is"]) for r in R.own(studio, 1)[0]["rooms"]] == [("Studio", "living", "kitchen", "bedroom")], "its one room is its bedroom"
    many = project()
    many["rooms"] = [room("Bedroom 2", "bedroom"), room("Living room", "living"), room("Kitchen", "kitchen")]
    assert [r["name"] for r in R.own(many, 3)[0]["rooms"]] == ["Bedroom 2", "Living room", "Kitchen", "Bedroom 1", "Bedroom 3"]


def test_a_home_with_photos_of_its_own_keeps_what_they_show():
    assert R.own(answer(), 2) == (answer(), []) == R.own(answer(), None) == R.own(answer(), 1)
    students = answer(rooms=[room("Student room", "bedroom", [1, 2, 4, 5]), room("Shower", "bathroom", [6])], shows="several homes")
    changed(students, "photo 7", **{"in": "common"})
    assert [r["name"] for r in R.own(students, 1)[0]["rooms"]] == ["Student room", "Shower"], "nobody invents a kitchen for a student's room"
    mixed = changed(answer(9, shows="several homes"), "photo 9", real="drawn", of="another", **{"in": "elsewhere"})
    a, did = R.own(mixed, 2)
    assert did == ["in no room: photo 9"] and a["rooms"] == mixed["rooms"] and a["photos"][8]["of"] == "unknown"


def without_plan(**kw) -> dict:
    return changed(answer(**kw), "photo 8", **{"in": "front"})


def test_a_bedroom_that_the_ad_counts_and_no_photo_shows_is_a_room_too():
    rooms = R.own(without_plan(), 4)[0]["rooms"]
    assert [(r["name"], r["from"], r["photos"], r["why"]) for r in rooms[5:]] == [("Bedroom 3", "words", [], "The ad counts 4 bedrooms."), ("Bedroom 4", "words", [], "The ad counts 4 bedrooms.")]
    named = without_plan()
    changed(named, "Bedroom 1", name="Attic bedroom")
    changed(named, "Bedroom 2", name="Blue bedroom")
    assert [r["name"] for r in R.own(named, 3)[0]["rooms"]][5:] == ["Bedroom 3"], "the two that are seen are the first two, whatever they are called"
    one = without_plan()
    one["rooms"] = [r for r in one["rooms"] if "bedroom" not in r["is"]]
    assert [(r["name"], r["why"]) for r in R.own(one, 1)[0]["rooms"][3:]] == [("Bedroom", "The ad counts 1 bedroom.")]


def test_the_ad_s_count_adds_no_bedroom_where_a_plan_or_a_study_explains_it():
    assert R.own(answer(), 5) == (answer(), []), "a plan shows them all, whatever the ad counts"
    study = without_plan()
    changed(study, "Bedroom 2", name="Small room with shelves", **{"is": ["office"]})
    assert R.own(study, 2) == (study, [])
    assert [r["name"] for r in R.own(study, 3)[0]["rooms"]][5:] == ["Bedroom 2"]


def test_an_outdoor_place_that_only_a_field_of_the_ad_names_is_a_room_of_the_home():
    """Of some homes a field of the ad names a terrace or a garden, which neither its words nor its photos do."""
    inside = answer()
    inside["rooms"] = [r for r in inside["rooms"] if r["name"] != "Terrace"]
    inside["photos"][6]["in"] = "unclear"
    ad = lambda gone=False, **fields: {"gone": gone, "data": {"photos": [], "terrace": None, "terrace_m2": None, "garden": None, **fields}}
    out = R.outside([ad(), ad(terrace=1, terrace_m2=10)])
    assert out == [("terrace", 10)]
    rooms = R.own(inside, 2, out)[0]["rooms"]
    assert [(r["name"], r["is"], r["m2"], r["from"], r["photos"], r["why"]) for r in rooms[4:]] == [("Terrace", ["terrace"], 10, "words", [], "A field of the ad names a terrace.")]
    assert [(r["name"], r["m2"]) for r in R.own(inside, 2, R.outside([ad(garden=True, balcony=True), ad(terrace_m2=4)]))[0]["rooms"][4:]] == [("Terrace", 4), ("Balcony", None), ("Garden", None)]
    assert R.own(answer(), 2, out) == (answer(), []), "one that was seen is not counted twice"
    assert R.own(inside, 2, R.outside([ad(), ad(terrace=False, garden=0), {"gone": False, "data": None}])) == (inside, [])
    assert R.outside([ad(gone=True, terrace=True), ad()]) == [], "an ad that is gone may have been of another flat"
    assert R.outside([ad(gone=True, terrace=True)]) == [("terrace", None)], "but when all are, they are what there is"
    assert R.reading(R.own(inside, 2, out)[0], shots(), [])["rooms"][1]["name"] == "Terrace", "it stands where a terrace stands"


def test_a_room_that_its_ad_would_also_sleep_in_is_the_bedroom_the_ad_counts():
    closet = without_plan()
    changed(closet, "Bedroom 2", name="Third room", says="a walk-in closet now, could be an extra bedroom", **{"is": ["storage"]})
    rooms = R.own(closet, 2)[0]["rooms"]
    assert [(r["name"], r["is"], r["photos"]) for r in rooms if "bedroom" in r["is"]] == [("Bedroom 1", ["bedroom"], [4]), ("Third room", ["bedroom", "storage"], [5])]
    assert len(rooms) == len(closet["rooms"]), "it is one room, not that room and another"
    assert R.own(closet, 1) == (closet, []), "an ad that counts one bedroom counts it as none"
    assert [r["name"] for r in R.own(closet, 3)[0]["rooms"]][5:] == ["Bedroom 3"], "and what the ad counts beyond it is still a room nobody shows"
    changed(closet, "Third room", says="a walk-in closet")
    assert [r["name"] for r in R.own(closet, 2)[0]["rooms"]][5:] == ["Bedroom 2"]


def with_loft(**kw) -> dict:
    """A flat whose photos show no bedroom, and one an open loft."""
    a = without_plan()
    a["rooms"] = [r for r in a["rooms"] if "bedroom" not in r["is"]] + [room("Open loft under the roof", "other", [4, 5], seen="laminate floor, roof window", **kw)]
    return a


def test_an_open_loft_is_the_bedroom_its_ad_counts():
    rooms = R.own(with_loft(), 1)[0]["rooms"]
    assert [(r["name"], r["is"], r["photos"]) for r in rooms if "bedroom" in r["is"]] == [("Open loft under the roof", ["bedroom"], [4, 5])] and len(rooms) == 4
    seen = changed(with_loft(), "Open loft under the roof", name="Room above", seen="open mezzanine with a railing", **{"is": ["attic"]})
    assert R.own(seen, 1)[0]["rooms"][-1]["is"] == ["bedroom", "attic"] and len(R.own(seen, 1)[0]["rooms"]) == 4
    assert [r["name"] for r in R.own(with_loft(), 2)[0]["rooms"]][3:] == ["Open loft under the roof", "Bedroom 2"], "and what the ad counts beyond it is a room nobody shows"
    beside = with_loft()
    beside["rooms"].append(room("Small room", "storage", [6], says="could be a bedroom"))
    assert [r["name"] for r in R.own(beside, 1)[0]["rooms"] if "bedroom" in r["is"]] == ["Small room"], "one of which the ad says so goes first"


@pytest.mark.parametrize("kw", [dict(says="office space on the mezzanine"), dict(says="ideal for storage"), dict(name="Loft with a desk"), dict(name="Attic", seen="bare rafters, loft ladder"),
                                dict(seen="mezzanine with a sofa and a television"), {"is": ["other", "laundry"]}, {"photos": []}])
def test_a_loft_that_is_something_else_and_an_attic_that_is_no_loft_are_no_bedroom(kw):
    a = changed(with_loft(), "Open loft under the roof", **kw)
    assert [r["name"] for r in R.own(a, 1)[0]["rooms"] if "bedroom" in r["is"]] == ["Bedroom"]


def test_a_spare_room_or_a_loft_that_is_the_bedroom_its_ad_counts_is_no_doubt():
    a = with_loft()
    second = check("living 1 2", "bedroom 4 5", "bathroom 6", "outdoors 7")
    assert list(rang(a, second, said=1)) == ["bedrooms", "checker"] and rang(R.spared(a, 1), second, said=1) == {}
    assert R.spared(a, None) == a == R.spared(a, 0) and R.spared(answer(), 3) == answer()
    planned = changed(with_loft(), "photo 8", **{"in": "plan"})
    assert R.spared(planned, 1) == planned, "a plan shows whether it is one: that is looked at"


def test_a_living_room_and_a_kitchen_that_its_reader_misses_in_the_photos_are_rooms_too():
    a = without_plan(missing=["Living room", "kitchen", "terrace", "front"])
    a["rooms"] = [r for r in a["rooms"] if "living" not in r["is"]]
    for n in (1, 2):
        changed(a, f"photo {n}", **{"in": "unclear"})
    assert [(r["name"], r["from"], r["photos"], r["why"]) for r in R.own(a, 2)[0]["rooms"][4:]] == [("Living room", "words", [], None), ("Kitchen", "words", [], None)]
    a["missing"] = ["terrace"]
    assert R.own(a, 2)[0]["rooms"] == a["rooms"], "a terrace nobody saw is no terrace, and a room its reader does not miss is not there"


def test_the_rooms_get_their_ids_from_code_in_the_order_people_ask_for_them():
    sent = R.reading(answer(), shots(), ["bedrooms"], 24)
    assert [(r["id"], r["name"]) for r in sent["rooms"]] == [("r1", "Living room and kitchen"), ("r2", "Terrace"), ("r3", "Bedroom 1"), ("r4", "Bedroom 2"), ("r5", "Bathroom")]
    assert [p["in"] for p in sent["photos"]] == ["r1", "r1", "front", "r3", "r4", "r5", "r2", "plan"]
    assert sent["rang"] == ["bedrooms"] and sent["all"] == 24
    assert set(sent) == {"shows", "rooms", "photos", "flags", "missing", "unsure", "rang", "all"}
    assert set(sent["rooms"][0]) == {"id", "is", "name", "floor", "m2", "from", "seen", "says", "light", "why"}
    assert set(sent["photos"][0]) == {"n", "print", "url", "w", "h", "in", "window", "sees", "shows", "real", "of"}


def test_a_doubt_is_sent_as_one_sentence_and_no_more_than_twelve_of_them():
    sent = R.reading(answer(unsure=[{"photos": [4], "what": "x" * 200}] * 14), shots(), [])
    assert len(sent["unsure"]) == 12 and all(isinstance(u, str) and len(u) <= 200 for u in sent["unsure"])


def test_what_the_other_two_said_goes_along_as_far_as_there_is_room():
    assert R.trace(checker=check(), examiner=None) == {"checker": check()}
    long = {"why": "x" * 11_990}
    assert R.trace(checker=check(), first=long) == {"checker": check()} and len(json.dumps(R.trace(checker=check(), first=long))) <= R.TRACE


# ---------------------------------------------------------------- the agents and the edition

@pytest.mark.parametrize("who", list(R.AGENTS))
def test_an_agent_s_own_example_is_of_the_shape_it_is_asked_for(who):
    text = (ROOT / ".claude" / "agents" / f"{R.AGENTS[who]}.md").read_text(encoding="utf-8")
    example = json.loads(re.search(r"```json\n(.*?)```", text, re.S)[1])
    assert schema.validate(example, R.shape(who)) == []
    assert R.ANSWERS[who] in text
    if who == "reader":
        assert R.problems(example, len(example["photos"])) == [] and R.mended(example)[1] == []


def test_the_shape_and_the_code_name_the_same_places_and_kinds():
    its = R.shape("reader")["properties"]["photos"]["items"]["properties"]["in"]["enum"]
    assert tuple(its[:-1]) == R.OTHERS and its[-1] is None
    kinds = set(R.shape("reader")["$defs"]["kind"]["enum"])
    site = (ROOT / "site" / "worker" / "lib" / "rooms.ts").read_text(encoding="utf-8")
    assert kinds == set(re.findall(r"'(\w+)'", re.search(r"export const KINDS = \[(.*?)\]", site, re.S)[1]))
    assert {k for _, some in R.COARSE for k in some} <= kinds


FILES = "11691449ef06"      # of the three agents' files and the shape of their answers, at EDITION 000000000001


def test_a_change_of_what_the_agents_are_told_is_weighed_before_every_home_is_read_again():
    assert (R.version(), R.EDITION) == (FILES, "000000000001"), (
        "The agents' files or the shape of their answers changed. Does an answer mean something else now (a field, a kind of room, a rule that puts photos "
        f"elsewhere, another model)? Then raise EDITION in house/reading.py by one: every home is read again, at 20 to 30 cents each. In both cases write {R.version()} here.")
