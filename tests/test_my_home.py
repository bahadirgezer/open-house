"""A home of one's own with `house try` (house/my_home.py, house/try_home.py): its files, whose wishes it is judged by, what is asked of whom, and what is said where something is
missing. The services are the made-up street of an example home in the shape of the official answers, and the agents' answers are kept ones (tests/tried.py)."""

import json
import re
import shutil
import subprocess
from urllib.parse import urlsplit

import httpx
import pytest

from bench import examples
from house import my_home, run, try_home
from house.__main__ import main
from tests.tried import Claude, Services, kept, left, out  # noqa: F401

HOMES = examples.homes()
WISHES = "1. Two bedrooms.\n2. Near the water, and no more than 410,000 euros.\n"
PLACE = '[[place]]\nname = "Work"\nlimit_km = 6.0\npoints = [["The office", 51.03, 4.48]]\n'


@pytest.fixture
def mine(tmp_path):
    """`mine(name)`: the home of an example, written down as somebody's own."""
    def written(name: str, where: dict | None = None, more: str = "", wishes: str | None = WISHES, places: str | None = PLACE):
        home, folder = HOMES[name], tmp_path / "my-homes" / "first"
        (folder / "photos").mkdir(parents=True)
        for n in range(1, len(home.photos) + 1):
            shutil.copyfile(examples.EXAMPLES / "photos" / name / f"{n}.jpg", folder / "photos" / f"{n:02d}.jpg")
        for file, text in (("wishes.md", wishes), ("hunt.toml", places)):
            if text is not None:
                (folder.parent / file).write_text(text, encoding="utf-8")
        its = {k: v for k, v in {**{k: home.where[k] for k in ("type", "street", "number", "box", "postcode")}, **(where or {})}.items() if v}
        ad = home.ads[0][1]
        (folder / "ad.toml").write_text("[home]\n" + "".join(f'{k} = "{v}"\n' for k, v in its.items()) + f"[[ad]]\nprice = {ad.price}\nbedrooms = {ad.bedrooms}\n"
                                        f"build_year = {ad.build_year}\n{more}words = '''\n{ad.description}\n'''\n", encoding="utf-8")
        return folder
    return written


def claude(monkeypatch, name: str) -> Claude:
    its = Claude(kept(name)["answers"])
    monkeypatch.setattr(subprocess, "run", its)
    return its


def said(capsys) -> str:
    return capsys.readouterr().out


# ---------------------------------------------------------------- the files

def test_new_makes_the_files_and_writes_over_nothing(tmp_path, out, capsys):
    folder = tmp_path / "my-homes" / "first"
    assert main(["try", "--new", str(folder)]) == 0
    assert sorted(str(f.relative_to(tmp_path)) for f in tmp_path.rglob("*") if "my-homes/" in str(f)) == [f"my-homes/{f}" for f in ("first", "first/ad.toml", "first/photos", "hunt.toml", "wishes.md")]
    (folder.parent / "wishes.md").write_text(WISHES)
    assert main(["try", "--new", str(folder)]) == 2 and "is there already" in said(capsys)
    assert main(["try", "--new", str(folder.parent / "second")]) == 0 and (folder.parent / "wishes.md").read_text() == WISHES


@pytest.mark.parametrize("where", ["first", "examples/mine", "examples/homes/mine"])
def test_new_stays_out_of_the_repo_s_own_folders(out, where, capsys):
    assert main(["try", "--new", where]) == 2 and "my-homes/first" in said(capsys)
    assert not (my_home.examples.EXAMPLES.parent / where).exists()


def test_files_that_nobody_filled_in_start_nothing_and_say_what_is_missing(tmp_path, out, capsys):
    folder = tmp_path / "my-homes" / "first"
    main(["try", "--new", str(folder)])
    said(capsys)
    assert main(["try", str(folder)]) == 2 and "has no wishes in it yet" in said(capsys)
    (folder.parent / "wishes.md").write_text(my_home.WISHES + WISHES)
    assert main(["try", str(folder)]) == 2
    told = said(capsys)
    assert all(x in told for x in ("postcode is four digits", "price is missing", "words is empty"))


def test_the_template_s_own_examples_are_read_once_the_marks_are_away(tmp_path):
    (tmp_path / "hunt.toml").write_text(re.sub(r"^# (?=\[\[|name|limit|points)", "", my_home.HUNT, flags=re.M))
    (tmp_path / "wishes.md").write_text(my_home.WISHES + WISHES)
    hunt = my_home.hunt(tmp_path)
    assert [(p.name, p.limit_km) for p in hunt.places] == [("Work", 6.0)] and hunt.guidance == WISHES
    folder = tmp_path / "first"
    (folder / "photos").mkdir(parents=True)
    text = re.sub(r"^# (?=\[\[ad|[a-z_]+ = |''')", "", my_home.AD, flags=re.M).replace("price = 0", "price = 250000").replace("shows = [1, 2, 3]", "shows = []")
    (folder / "ad.toml").write_text(text.replace('postcode = ""', 'postcode = "2800"').replace("words = '''\n'''", "words = '''\nA flat.\n'''"))
    home = my_home.home(folder)
    assert len(home.ads) == 2 and list(home.gone) == ["ad-2"] and (home.where["box"], home.ads[0][1].epc_kwh) == ("3", 210)


@pytest.mark.parametrize("more, words", [
    ('street = "Kade"\n', "street goes under [home]"), ("bedroms = 2\n", "not known: bedroms"), ('living_m2 = "91"\n', "living_m2 is a whole number"), ("terrace = 1\n", "terrace is true or false"),
    ('published = "2026-12-01"\n', "published is a day"), ("shows = [11]\n", "photos/ has 10"), ("gone_on = 2026-12-01\n", "every ad is gone"), ('site = "Site.be"\n', "site is a short name"),
    ("lat = 51.0\n", "lat goes under [home]"), ('terrace_faces = "zw"\n', "terrace_faces is one of")])
def test_a_slip_in_the_file_is_named_before_anything_is_asked(mine, out, capsys, more, words):
    assert main(["try", str(mine("02-honest-one", more=more))]) == 2 and words in said(capsys)


def test_a_file_that_is_no_toml_and_a_photo_that_is_none_are_named(mine, out, capsys):
    folder = mine("02-honest-one")
    (folder / "photos" / "11.jpg").write_bytes(b"not a picture")
    (folder / "photos" / "12.heic").write_bytes(b"a phone's own kind")
    assert main(["try", str(folder)]) == 2
    told = said(capsys)
    assert "11.jpg: no picture that can be read" in told and "12.heic: not a kind of photo that can be read. Make a .jpg of it" in told
    assert f"sips -s format jpeg {folder}/photos/12.heic --out {folder}/photos/12.jpg" in told and f"heif-convert {folder}/photos/12.heic {folder}/photos/12.jpg" in told
    (folder / "ad.toml").write_text("[home\n")
    assert main(["try", str(folder)]) == 2 and "ad.toml cannot be read" in said(capsys)


def test_an_ad_without_a_day_has_no_day(mine):
    home = my_home.home(mine("02-honest-one"))
    assert home.state()["history"] == [] and home.ads[0][1].published is None


def test_a_photo_is_given_as_what_it_is(mine):
    folder = mine("02-honest-one")
    from PIL import Image
    Image.new("RGB", (40, 30)).save(folder / "photos" / "11.png")
    home = my_home.home(folder)
    answer = try_home.camera(home).get(home.ads[0][1].photos[10])
    assert answer.headers["content-type"] == "image/png" and answer.content == (folder / "photos" / "11.png").read_bytes()


# ---------------------------------------------------------------- the whole way

def test_a_home_of_one_s_own_goes_through_on_its_own_wishes_and_places(monkeypatch, mine, out, capsys):
    folder, services, its = mine("02-honest-one"), Services(monkeypatch, HOMES["02-honest-one"]), claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0
    r, told = json.loads(left(out, "first")), said(capsys)
    assert [w for w, _ in its.started][-3:] == ["orienter", "assessor-reading", "final-call"]
    assert r["sides"]["rooms"] == kept("02-honest-one")["result"]["sides"]["rooms"], "the sides that its made-up street gives an example"
    assert json.loads(r["input"])["around"]["places"] == [{"name": "Work", "km": 0.5}]
    assert set(its.wishes) == {WISHES} and not re.search("Lena|Tom|Mechelen, Grote Markt", json.dumps([its.tasks, its.inputs]))
    assert "Living room and open kitchen: faces south-west" in told and "opportunity" in told


def test_what_is_asked_of_whom(monkeypatch, mine, out):
    services = Services(monkeypatch, HOMES["02-honest-one"])
    claude(monkeypatch, "02-honest-one")
    assert main(["try", str(mine("02-honest-one"))]) == 0
    assert len(services.asked) == len(set(services.asked)) <= 13, "nothing is asked twice; eleven, and two more where the point lies on the edge of a decimetre"
    assert {urlsplit(url).hostname for url, _ in services.asked} == {"api.basisregisters.vlaanderen.be", "geo.api.vlaanderen.be"}
    address, rest = services.asked[0], services.asked[1:]
    assert dict(address[1]) == {"postcode": "2800", "straatnaam": "Wilgenveerstraat", "huisnummer": "9", "busnummer": "304"}
    assert "Wilgenveerstraat" not in str(rest) and "2800" not in str(rest), "the maps get squares round a point, and no address"


def test_what_it_costs_is_said_before_an_agent_starts(monkeypatch, mine, out, capsys):
    Services(monkeypatch, HOMES["02-honest-one"])
    before, its = [], Claude(kept("02-honest-one")["answers"])
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: (before.append(said(capsys)), its(*a, **k))[1])
    assert main(["try", str(mine("02-honest-one"))]) == 0
    assert "on 10 photos: usually $0.20 to $0.75 at list price" in before[0] and "counts towards the plan's limits; signed in with a Console (API) account, that account is billed" in before[0]


# ---------------------------------------------------------------- where something is missing

@pytest.mark.parametrize("wishes", [None, "", "\n<!-- a note -->\n"])
def test_without_wishes_nothing_starts_and_nobody_else_s_are_taken(mine, out, capsys, wishes):
    assert main(["try", str(mine("02-honest-one", wishes=wishes))]) == 2
    assert re.search(r"wishes\.md (is not there|has no wishes in it yet)", said(capsys))


@pytest.mark.parametrize("where, words", [
    ({}, "ad.toml gives no street, so no sun and no walls are known, nor how far it is from your places. The judging goes on without."),
    ({"street": "Kaai"}, "ad.toml gives no house number, so no sun and no walls"),
    ({"street": "Rue", "number": "1", "postcode": "5000"}, "The program has no maps of where this home is, so it counts no hours of sun and tells no room's direction. docs/your-region.md says how a region is added.")])
def test_without_an_address_on_the_maps_the_judging_goes_on_and_no_service_is_asked(monkeypatch, mine, out, capsys, where, words):
    its = claude(monkeypatch, "15-quiet-one")
    assert main(["try", str(mine("15-quiet-one", where=where))]) == 0      # the services of conftest.py refuse every question
    r = json.loads(left(out, "first"))
    assert words in said(capsys) and r["sides"] is None and r["verdicts"] and "orienter" not in [w for w, _ in its.started]


def test_without_photos_the_judge_has_the_words(monkeypatch, mine, out, capsys):
    its, folder = claude(monkeypatch, "15-quiet-one"), mine("15-quiet-one")
    shutil.rmtree(folder / "photos")
    assert main(["try", str(folder)]) == 0 and "has no photos: the judge has the ads' words alone" in said(capsys)
    assert [w for w, _ in its.started] == ["assessor"] and its.inputs[0]["photos"] == []


def test_nobody_signed_in_is_said_in_claude_code_s_own_words(monkeypatch, mine, out, capsys):
    monkeypatch.setattr(subprocess, "run", lambda argv, **k: subprocess.CompletedProcess(argv, 1, json.dumps({"is_error": True, "result": "Not logged in \u00b7 Please run /login"}), ""))
    assert main(["try", str(mine("15-quiet-one"))]) == 1 and "first: no verdict: Not logged in \u00b7 Please run /login\nNothing of this try could be kept." in said(capsys)
    assert not list(out.rglob("*.json"))


def test_a_judge_that_does_not_come_to_an_end_is_said_in_a_sentence(monkeypatch, mine, out, capsys):
    its = claude(monkeypatch, "15-quiet-one")

    def slow(argv, **k):
        if "--agent" in argv:
            raise subprocess.TimeoutExpired(argv, k["timeout"])
        return its(argv, **k)
    monkeypatch.setattr(subprocess, "run", slow)
    assert main(["try", str(mine("15-quiet-one"))]) == 1 and "no verdict: a judge took longer than 15 minutes and was stopped. Try again later" in said(capsys)


def test_a_judge_that_fails_does_not_cost_what_was_read(monkeypatch, mine, out, capsys):
    Services(monkeypatch, HOMES["02-honest-one"])
    folder, its = mine("02-honest-one"), claude(monkeypatch, "02-honest-one")
    broken = lambda argv, **k: subprocess.CompletedProcess(argv, 1, json.dumps({"is_error": True, "result": "Your limit is reached"}), "") if "--agent" in argv else its(argv, **k)  # noqa: E731
    monkeypatch.setattr(subprocess, "run", broken)
    assert main(["try", str(folder)]) == 1
    told = said(capsys)
    assert "no verdict: Your limit is reached" in told and "What was read of its photos is kept, and what a judge answered is not" in told and "every judge is asked again" in told and len(its.started) == 3

    (folder.parent / "wishes.md").write_text("1. Three bedrooms.\n")      # no reader was shown them
    again = claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0 and "Only the judges are asked now" in said(capsys)
    r = json.loads(left(out, "first"))
    assert [w for w, _ in again.started] == ["assessor-reading", "final-call"] and set(again.wishes) == {"1. Three bedrooms.\n"}
    assert len(r["calls"]) == 5 and r["sides"]["rooms"] and not list((out / "read").iterdir()), "and it is kept no longer than it is needed"


def failing(monkeypatch, name: str, *who: str) -> Claude:
    """The agents of a home, of which some reach a limit. The judges are the ones with `--agent`."""
    its = Claude(kept(name)["answers"])

    def program(argv, **k):
        agent = argv[argv.index("--agent") + 1] if "--agent" in argv else k["cwd"].name if k["cwd"].name in ("reader", "checker") else "orienter"
        return subprocess.CompletedProcess(argv, 1, json.dumps({"is_error": True, "result": "Your limit is reached"}), "") if agent in who else its(argv, **k)
    monkeypatch.setattr(subprocess, "run", program)
    return its


JUDGES = ("assessor-reading", "final-call")


def test_maps_that_stumble_on_the_second_try_cost_nothing_of_what_was_read(monkeypatch, mine, out, capsys):
    monkeypatch.setattr(try_home, "_pause", lambda s: None)
    home, folder = HOMES["02-honest-one"], mine("02-honest-one")
    Services(monkeypatch, home)
    failing(monkeypatch, "02-honest-one", *JUDGES)
    assert main(["try", str(folder)]) == 1
    file, = (out / "read").iterdir()
    was = file.read_text()

    Services(monkeypatch, home, "DHMV")
    its = failing(monkeypatch, "02-honest-one", "reader", "checker", *JUDGES)
    said(capsys)
    assert main(["try", str(folder)]) == 1 and "What was read of its sides waits for a try in which the maps answer" in said(capsys)
    assert its.started == [] and file.read_text() == was

    its = claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0 and "Which way its rooms face is still open. What was read is kept" in said(capsys)
    assert [w for w, _ in its.started] == list(JUDGES) and file.read_text() == was, "a verdict without its sides leaves them for later"

    Services(monkeypatch, home)
    its = claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0 and "So is what was read of its sides. Only the judges are asked now" in said(capsys)
    assert [w for w, _ in its.started] == list(JUDGES) and not file.exists()
    assert json.loads(left(out, "first"))["sides"]["rooms"]


def test_where_only_the_maps_changed_the_photos_are_not_read_again(monkeypatch, mine, out, capsys):
    folder = mine("02-honest-one")
    services = Services(monkeypatch, HOMES["02-honest-one"])
    failing(monkeypatch, "02-honest-one", *JUDGES)
    assert main(["try", str(folder)]) == 1
    services.town.own.high += 3      # another building, a floor higher
    its = claude(monkeypatch, "02-honest-one")
    said(capsys)
    assert main(["try", str(folder)]) == 0
    told = said(capsys)
    assert "that reading is used. Read anew: which way its rooms face" in told and "2 to 5 calls" in told
    assert [w for w, _ in its.started] == ["orienter", *JUDGES] and len(json.loads(left(out, "first"))["calls"]) == 5


def test_a_reader_of_sides_that_fails_does_not_cost_the_photos(monkeypatch, mine, out, capsys):
    folder = mine("02-honest-one")
    Services(monkeypatch, HOMES["02-honest-one"])
    failing(monkeypatch, "02-honest-one", "orienter")
    assert main(["try", str(folder)]) == 0
    told = said(capsys)
    assert "Which way its rooms face was not read" in told and "is still open. What was read is kept" in told
    its = claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0 and [w for w, _ in its.started] == ["orienter", *JUDGES] and not list((out / "read").iterdir())


def test_a_home_of_the_same_name_elsewhere_has_a_file_of_its_own(monkeypatch, mine, out, tmp_path):
    folder = mine("15-quiet-one")
    other = tmp_path / "others" / "first"
    shutil.copytree(folder.parent, other.parent)
    (other / "ad.toml").write_text((other / "ad.toml").read_text(encoding="utf-8").replace("price = 279000", "price = 278000"), encoding="utf-8")
    for one in (folder, other):
        failing(monkeypatch, "15-quiet-one", "assessor-reading")
        assert main(["try", str(one)]) == 1
    assert len(list((out / "read").iterdir())) == 2
    claude(monkeypatch, "15-quiet-one")
    assert main(["try", str(other)]) == 0 and len(list((out / "read").iterdir())) == 1
    its = claude(monkeypatch, "15-quiet-one")
    assert main(["try", str(folder)]) == 0 and "reader" not in [w for w, _ in its.started]


def test_a_reading_is_used_for_what_it_was_read_of_alone(monkeypatch, mine, tmp_path):
    folder, file, row = mine("15-quiet-one"), tmp_path / "read" / "first.json", {"sides": [1], "looked_up_at": 1}
    home = my_home.home(folder)
    first = try_home.Kept(home, row, file)
    first.put(photos_of=first.photos_of, reading={"reading": {}, "read_at": 1}, calls=[], sides_of=first.sides_of, sides={}, sides_calls=[])

    def now(home=home, row=row) -> tuple:
        k = try_home.Kept(home, row, file)
        return k.photos, k.sides, k.waiting
    assert now(row={**row, "looked_up_at": 2}) == (True, True, False) and now(row={"sides": [2]}) == (True, False, False) and now(row=None) == (True, False, True)
    agent = tmp_path / "orienter.md"
    agent.write_text("Another reader of sides.")
    with monkeypatch.context() as m:
        m.setattr(try_home.orient, "AGENT", agent)
        assert now() == (True, False, False), "a run goes by the edition that is raised by hand; here nobody is handed an older reader's sides unawares"
    shutil.copyfile(folder / "photos" / "02.jpg", folder / "photos" / "01.jpg")
    assert now(home=my_home.home(folder)) == (False, False, False)
    file.write_text("[]")
    assert now() == (False, False, False)


@pytest.mark.parametrize("down, words", [("adresmatch", "gave no answer that can be read"), (None, "does not know Wilgenstraat 9, 2800")])
def test_an_address_the_register_does_not_give_stops_before_a_model_is_asked(monkeypatch, mine, out, capsys, down, words):
    Services(monkeypatch, HOMES["02-honest-one"], down)
    assert main(["try", str(mine("02-honest-one", where={"street": "Wilgenstraat"}))]) == 2
    told = said(capsys)
    assert words in told and "Nothing was started" in told and "take the number out of ad.toml" in told


def test_maps_that_do_not_answer_cost_the_sun_and_not_the_verdict(monkeypatch, mine, out, capsys):
    monkeypatch.setattr(try_home, "_pause", lambda s: None)
    Services(monkeypatch, HOMES["02-honest-one"], "DHMV")
    claude(monkeypatch, "02-honest-one")
    assert main(["try", str(mine("02-honest-one"))]) == 0
    r = json.loads(left(out, "first"))
    assert "did not all answer (the height map: HTTP 503)" in said(capsys) and r["sides"] is None and json.loads(r["input"])["around"]["places"][0]["km"] == 0.5


@pytest.mark.parametrize("gone, says", [
    (lambda town: town.blocks.clear(), "there is no building on them near this address"),
    (lambda town: town.blocks.remove(town.own), "there is no building on them at this address")])
def test_a_building_that_the_maps_do_not_have_is_said_once_and_nothing_waits_for_it(monkeypatch, mine, out, capsys, gone, says):
    folder = mine("02-honest-one")
    gone(Services(monkeypatch, HOMES["02-honest-one"]).town)
    for _ in range(2):
        its = claude(monkeypatch, "02-honest-one")
        assert main(["try", str(folder)]) == 0
        told = said(capsys)
        assert told.count(f"The official maps answered: {says}. So no room gets a side, and no hours of sun are counted.") == 1
        assert "still open" not in told and "waits" not in told and "did not all answer" not in told
        assert "orienter" not in [w for w, _ in its.started] and not list((out / "read").glob("*"))
    look = json.loads(left(out, "first"))["look"]
    assert look["sun"][0]["why"] == "none" and any("Another try would most likely hear the same" in t for t in look["lacks"])


def test_sides_that_were_read_do_not_wait_for_a_building_that_is_gone_from_the_maps(monkeypatch, mine, out, capsys):
    folder = mine("02-honest-one")
    services = Services(monkeypatch, HOMES["02-honest-one"])
    failing(monkeypatch, "02-honest-one", *JUDGES)
    assert main(["try", str(folder)]) == 1
    services.town.blocks.clear()
    claude(monkeypatch, "02-honest-one")
    said(capsys)
    assert main(["try", str(folder)]) == 0
    assert "waits for a try" not in said(capsys) and not list((out / "read").iterdir())


def test_without_places_and_past_a_limit_that_is_said(monkeypatch, mine, out, capsys, tmp_path):
    Services(monkeypatch, HOMES["02-honest-one"])
    claude(monkeypatch, "02-honest-one")
    folder = mine("02-honest-one", places=None)
    assert main(["try", str(folder)]) == 0 and "has no place, so no distance is told" in said(capsys)
    (folder.parent / "hunt.toml").write_text(PLACE.replace("51.03, 4.48", "51.22, 4.40"))
    claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0 and "further from Work than your limit" in said(capsys)


@pytest.mark.parametrize("places", ["[[place]]\nname = 1\n", '[[place]]\nname = "Work"\npoints = [["Far", 48.8, 2.3]]\n', "[places]\n", '[[place]]\nname = "Work"\npoints = 5\n', '[[place]]\nname = "Work"\npoints = [5]\n', '[[place]]\nname = "Work"\npoints = []\n'])
def test_places_that_cannot_be_are_named(mine, out, capsys, places):
    assert main(["try", str(mine("02-honest-one", places=places))]) == 2 and "hunt.toml" in said(capsys)


def test_wishes_that_cannot_be_read_are_said_in_a_sentence(mine, out, capsys):
    folder = mine("02-honest-one")
    wishes = folder.parent / "wishes.md"
    wishes.write_bytes("Près de la gare".encode("latin-1"))
    assert main(["try", str(folder)]) == 2 and "wishes.md is not saved as plain text in UTF-8" in said(capsys)
    wishes.unlink()
    assert main(["try", str(folder)]) == 2 and f"{wishes.resolve()} is not there" in said(capsys)
    wishes.mkdir()
    assert main(["try", str(folder)]) == 2 and "wishes.md cannot be read: Is a directory" in said(capsys)


def test_new_where_nothing_can_be_made_is_said_in_a_sentence(tmp_path, out, capsys):
    (tmp_path / "file").write_text("")
    assert main(["try", "--new", str(tmp_path / "file" / "first")]) == 2 and "cannot be made there" in said(capsys)
    (tmp_path / "shut").mkdir(mode=0o500)
    assert main(["try", "--new", str(tmp_path / "shut" / "first")]) == 2 and "Give a folder that you may write in" in said(capsys)


def test_a_register_that_answers_in_another_shape_stops_with_a_sentence(monkeypatch, mine, out, capsys):
    monkeypatch.setattr(run, "_services", httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=[]))))
    assert main(["try", str(mine("02-honest-one"))]) == 2 and "gave no answer that can be read. Nothing was started" in said(capsys)


def test_a_claude_that_cannot_be_started_is_said_in_a_sentence(monkeypatch, mine, out, capsys):
    def shut(argv, **k):
        raise PermissionError(13, "Permission denied", "claude")
    monkeypatch.setattr(subprocess, "run", shut)
    assert main(["try", str(mine("15-quiet-one"))]) == 1 and "no verdict" not in (told := said(capsys)) and "Claude Code cannot be started: Permission denied" in told


def test_from_inside_the_home_s_folder_the_wishes_are_those_of_the_folder_above(monkeypatch, mine, out):
    folder, its = mine("15-quiet-one"), claude(monkeypatch, "15-quiet-one")
    (folder / "wishes.md").write_text("Not these.")
    monkeypatch.chdir(folder)
    assert main(["try", "."]) == 0 and set(its.wishes) == {WISHES} and left(out, "first")
    its = claude(monkeypatch, "15-quiet-one")
    assert main(["try", "photos/.."]) == 0 and set(its.wishes) == {WISHES}


@pytest.mark.parametrize("many, words, never", [
    (0, "Now 1 or 2 calls of a model, on the ads' words alone", "4 to 7"), (1, "on 1 photo: usually $0.20 to $0.75", "not known"), (10, "on 10 photos: usually $0.20 to $0.75", "not known"),
    (28, "on 28 photos: what that costs is not known. With 5 to 10 photos it is usually", "are read"), (78, "on 78 photos, of which 60 are read: what that costs is not known", "minutes")])
def test_the_cost_says_no_more_than_is_known(tmp_path, many, words, never):
    ad = examples._ad({"id": "a", "site": "site-1", "number": "1", "words": "A flat.", "price": 1}, dict.fromkeys(examples.OF_THE_HOME), many)
    home = my_home.MyHome("first", {}, [], [("a", ad)], files=tuple(tmp_path / f"{n}.jpg" for n in range(many)))
    told = try_home.cost(home, False)
    assert words in told and never not in told


def test_one_home_a_call(mine, out, capsys):
    folder = mine("02-honest-one")
    assert main(["try", str(folder.parent)]) == 2 and f"one home a call: {folder}" in said(capsys)
    with pytest.raises(SystemExit):
        main(["try", str(folder), str(folder)])


def test_without_claude_code_it_says_what_to_get(monkeypatch, mine, out, capsys):
    monkeypatch.setattr(try_home.shutil, "which", lambda name: None)
    assert main(["try", str(mine("02-honest-one"))]) == 2 and "Claude Code is not on this computer" in said(capsys)


def test_no_code_of_a_try_reaches_a_property_site(monkeypatch, mine, out):
    """Its photos come from files whatever their address, and it has no site to send to."""
    home = my_home.home(mine("02-honest-one"))
    ctx = try_home.context(home, try_home.OFFICIAL, out, print)
    assert ctx.site is None and isinstance(ctx.photo_client._transport, httpx.MockTransport) and ctx.photo_client.get("https://www.example.com/1.jpg").status_code == 404
    assert (ctx.sun_get, ctx.building) == (run._ask_sun, run._building)
