"""A home outside Flanders and Brussels with `house try` (house/elsewhere.py): what its ad.toml may say, what its readers and judges are told of where it is, and that a home in Flanders or Brussels
is told what tests/fixtures/elsewhere/belgian-homes.json holds, to the byte. No model is asked here, and no service. The homes, streets and people are made up; the telephone numbers are those that are kept for stories, or nobody's."""

import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from bench import examples
from house import elsewhere, hunts, judge, my_home, reading, schema, try_home
from house.__main__ import main
from house.sun import orient
from tests.test_my_home import HOMES, PLACE, WISHES, claude, mine, said  # noqa: F401
from tests.tried import Services, kept, left, out  # noqa: F401

BEFORE = json.loads((Path(__file__).parent / "fixtures" / "elsewhere" / "belgian-homes.json").read_text(encoding="utf-8"))["homes"]
PORTO = examples.EXAMPLES / "elsewhere" / "porto"
BELGIAN = re.compile(r"Belg|Fland|Flem|Brussel|Vlaam|\bPEB\b|\bEPC\b|energy_scale|\beuros?\b", re.I)
OUTSIDE = {"country": "PT", "postcode": "4350-000", "street": "Rua da Nora Quebrada", "number": "57", "box": "3.º Dto"}


def digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]


@pytest.fixture
def written(tmp_path):
    """`written(home, ad, places, notes)`: a home of one's own without photos, by the lines of its [home] and of its one ad."""
    def write(home: str = 'type = "house"\n', ad: str = "", places: str = "", notes: str | None = None, words: str = "A house.") -> Path:
        folder = tmp_path / "my-homes" / "first"
        (folder / "photos").mkdir(parents=True, exist_ok=True)
        for name, text in (("wishes.md", WISHES), ("hunt.toml", places), *([("notes.md", notes)] if notes is not None else [])):
            (folder.parent / name).write_text(text, encoding="utf-8")
        price = "" if "price" in ad else "price = 285000\n"
        (folder / "ad.toml").write_text(f"[home]\n{home}[[ad]]\n{price}{ad}words = '''\n{words}\n'''\n", encoding="utf-8")
        return folder
    return write


def judging(folder: Path, tmp_path: Path) -> try_home.Judging:
    """The judges' own folder of a home, as they would be started in it."""
    base = tmp_path / "judging"
    shutil.rmtree(base, ignore_errors=True)
    base.mkdir()
    hunt = my_home.hunt(folder.parent, my_home.country(folder) != "BE")
    j = try_home.Judging(my_home.home(folder), hunt, hunts.called(hunt), base, {})
    j.look()
    return j


def told(j: try_home.Judging) -> dict[str, str]:
    """Every file that a judge is told to read, by its name."""
    files = [".claude/agents/assessor.md", ".claude/agents/assessor-reading.md", ".claude/agents/final-call.md", "config/context.md", "schema/verdict.schema.json", "schema/final.schema.json", str(j.guidance),
             str(j.here / "input.json")]
    return {Path(f).name: (j.base / f).read_text(encoding="utf-8") for f in files}


# ---------------------------------------------------------------- in Flanders and Brussels nothing is another

@pytest.mark.parametrize("name", BEFORE)
def test_a_belgian_home_gives_its_judges_and_readers_what_it_gave_before(name):
    """To the byte what tests/fixtures/elsewhere/belgian-homes.json holds. It fails on an input that is changed on purpose too: take this test out then, with its fixture.
    The test after it holds what lasts: a Belgian home goes by the program's own files and functions."""
    state = HOMES[name].state()
    given = judge.build_input(state, examples.hunt(), plain=True)      # without what house/settle.py makes of it, which has tests of its own
    now = {"input": digest(given.text), "opened": digest(json.dumps(judge.for_judge(given, None), ensure_ascii=False)),
           "readers": digest(json.dumps([reading.facts({**HOMES[name].row(), "listings": state["listings"]}), [reading.bare(t) for _, t in orient.texts(state["listings"])]], ensure_ascii=False, sort_keys=True))}
    assert now == BEFORE[name]


@pytest.mark.parametrize("more", [{}, {"country": "BE"}, {"country": "be", "currency": "EUR"}])
def test_a_belgian_home_of_one_s_own_goes_by_the_files_as_they_are_and_its_notes_are_not_asked(mine, tmp_path, more):  # noqa: F811
    folder = mine("02-honest-one", where=more)
    (folder.parent / "notes.md").write_text("Something of Portugal.")
    home, j = my_home.home(folder), judging(folder, tmp_path)
    assert home.there is None
    for part in (".claude", "config", "schema"):
        for file in (f for f in (judge.ROOT / part).rglob("*") if f.is_file() and "__pycache__" not in f.parts and f.name != "settings.local.json" and "worktrees" not in f.parts):
            assert (j.base / file.relative_to(judge.ROOT)).read_bytes() == file.read_bytes(), file
    state = {**home.state(), "id": home.id, "reading": None}
    assert j.input(read=True).text == judge.inputs(state, j.hunt)[0].text and j.input(read=False).text == judge.build_input(state, j.hunt).text
    assert j.doc["energy_scale"] == judge.energy_scale("flanders") and j.doc["home"]["region"] == "flanders" and "country" not in j.doc["home"]
    assert try_home._its(home)["listings"] == home.state()["listings"]


def test_a_belgian_home_s_agents_and_stamps_are_the_run_s_own(monkeypatch, mine, out):  # noqa: F811
    folder, services = mine("02-honest-one"), Services(monkeypatch, HOMES["02-honest-one"])
    its, prompts = claude(monkeypatch, "02-honest-one"), {}

    def watched(argv, **k):
        if "--system-prompt" in argv:
            prompts[Path(k["cwd"]).name] = argv[argv.index("--system-prompt") + 1]
        return its(argv, **k)
    monkeypatch.setattr(subprocess, "run", watched)
    assert main(["try", str(folder)]) == 0 and services.asked
    r = json.loads(left(out, "first"))
    assert r["judge"] == judge.reading_version(WISHES) and "there" not in r["look"]
    for who in ("reader", "checker"):
        assert prompts[who] == (judge.ROOT / ".claude" / "agents" / f"{reading.AGENTS[who]}.md").read_text(encoding="utf-8").split("---\n", 2)[2]


# ---------------------------------------------------------------- what is said in place of the Belgian sentences

@pytest.mark.parametrize("path, was", [(p, w) for p, w, _ in elsewhere.SWAPS])
def test_each_belgian_sentence_still_stands_where_it_is_swapped(path, was):
    assert (judge.ROOT / path).read_text(encoding="utf-8").count(was) == 1, "the file was edited: write the sentence as it is now into house/elsewhere.py SWAPS, and what stands there for a home elsewhere"


@pytest.mark.parametrize("home, name, money", [
    ('country = "PT"\npostcode = "4350-000"\n', "Portugal", "€30,000"), ('country = "GB"\n', "the United Kingdom", "£30,000"), ('country = "US"\npostcode = 78704\n', "the United States", "$30,000"),
    ('country = "CH"\npostcode = "8001"\n', "Switzerland", "CHF 30,000"), ('country = "DK"\npostcode = "2100"\n', "Denmark", "DKK 30,000"),
    ('country = "VN"\ncurrency = "VND"\n', "the country with the letters VN (ISO 3166)", "VND 30,000"), ('postcode = "5000"\n', "Wallonia, in Belgium", "€30,000")])
@pytest.mark.parametrize("notes", [None, "- **Ask for the survey.** It costs little.\n"])
def test_nothing_that_a_judge_reads_of_a_home_elsewhere_is_belgian(written, tmp_path, home, name, money, notes):
    j = judging(written('type = "house"\n' + home, notes=notes), tmp_path)
    files = told(j)
    for file, text in files.items():
        text = text.replace("Wallonia, in Belgium", "").replace("European", "") if "Wallonia" in name else text
        assert not (found := BELGIAN.findall(text.replace(WISHES, ""))), (file, found)
    assert f"a home to buy in {name}," in files["assessor.md"] and f"+ {money}" in files["assessor.md"] and f"what you know of buying in {name};" in files["assessor.md"]
    assert f"## Buying in {name}" in files["context.md"] and ("Ask for the survey" in files["context.md"]) == bool(notes) and ("There are no notes on buying there" in files["context.md"]) == (not notes)
    assert "An unknown is a question for the agent" in files["context.md"], "what holds anywhere stays"
    was, now = json.loads((judge.ROOT / elsewhere.SCHEMA).read_text(encoding="utf-8")), json.loads(files["verdict.schema.json"])
    now["properties"]["energy"]["description"] = was["properties"]["energy"]["description"]
    now["properties"]["facts"]["properties"]["parking_price"]["description"] = was["properties"]["facts"]["properties"]["parking_price"]["description"]
    assert was == now, "and an answer has the same shape"
    its = json.loads(files["input.json"])["home"]
    assert its["country"] == name and "region" not in its and "energy_scale" not in j.doc and not set(its) & set(elsewhere.BELGIAN)


def test_other_notes_are_another_judge_and_the_files_of_the_repo_stay_as_they_are(written, tmp_path):
    before = {p: (judge.ROOT / p).read_bytes() for p, _, _ in elsewhere.SWAPS}
    stamps = set()
    for notes in (None, "One.", "Two."):
        j = judging(written('type = "house"\ncountry = "PT"\n', notes=notes), tmp_path)
        stamps.add(judge.judge_version(j.hunt.guidance, j.base))
    assert len(stamps) == 3 and judge.judge_version(WISHES) not in stamps and before == {p: (judge.ROOT / p).read_bytes() for p in before}


def test_a_file_whose_sentence_is_gone_stops_and_says_which(written, tmp_path):
    j = judging(written('type = "house"\n' 'postcode = "2800"\n'), tmp_path)
    (j.base / elsewhere.ASSESSOR).write_text("Another prompt.")
    with pytest.raises(ValueError, match="assessor.md does not have these words once"):
        elsewhere.put(j.base, elsewhere.There("PT", "Portugal", "EUR"))


# ---------------------------------------------------------------- ad.toml, notes.md and hunt.toml

def test_a_home_elsewhere_has_its_country_its_money_and_its_point(written):
    home = my_home.home(written('type = "house"\ncountry = "uk"\npostcode = "LS5 0ZZ"\nlat = 53.813\nlon = -1.603\n', notes="<!-- of whom -->\nLeasehold or freehold: ask.\n"))
    assert (home.there.country, home.there.currency, home.there.name, home.there.notes) == ("GB", "GBP", "the United Kingdom", "Leasehold or freehold: ask.")
    assert (home.where["postcode"], home.where["lat"], home.where["lon"]) == ("LS5 0ZZ", 53.813, -1.603)
    assert my_home.home(written('type = "house"\ncountry = "TR"\ncurrency = "eur"\n')).there.currency == "EUR", "what somebody gives goes before the table"
    assert my_home.home(written('type = "house"\ncountry = "NL"\n')).where["postcode"] is None


def test_wallonia_may_give_its_point_and_flanders_has_the_register_s(written, out, capsys):  # noqa: F811
    home = my_home.home(written('type = "house"\npostcode = "5000"\nlat = 50.46\nlon = 4.86\n'))
    assert (home.where["lat"], home.there.country, home.there.currency) == (50.46, "BE", "EUR")
    assert main(["try", str(written('type = "house"\npostcode = "2800"\nlat = 51.0\nlon = 4.4\n'))]) == 2 and "Here the official register gives them" in said(capsys)


@pytest.mark.parametrize("home, ad, words", [
    ('country = "Portugal"\n', "", "country is two letters"), ('country = "XK"\n', "", "currency is missing: three letters"), ('country = "PT"\ncurrency = "€"\n', "", "currency is three letters"),
    ('postcode = "2800"\ncurrency = "USD"\n', "", "currency is EUR for a home in Belgium"), ('country = "PT"\nlat = 41.1\n', "", "lat and lon are two numbers"), ('country = "PT"\nlat = "41.1"\nlon = -8.6\n', "", "lat and lon are two numbers"),
    ('country = "PT"\nlat = 141.1\nlon = -8.6\n', "", "lat and lon are two numbers"), ('country = "PT"\npostcode = "at the corner, 2nd door"\n', "", "postcode is letters and figures"), ('country = "NL"\npostcod = "1012 AB"\n', "", "not known under [home]: postcod"),
    ('country = "GB"\n', "price = 0\n", "price is missing: a whole number of GBP"), ('country = "GB"\n', "flood_p = \"A\"\n", "not known: flood_p"), ('country = "US"\n', "living_ft2 = \"1,200\"\n", "living_ft2 is a whole number"),
    ('postcode = "2800"\n', "living_ft2 = 900\n", "not known: living_ft2"), ('country = "PT"\n', "country = \"PT\"\n", "country goes under [home]"), ("", "", "postcode is four digits")])
def test_a_slip_is_named_before_anything_is_asked(written, out, capsys, home, ad, words):  # noqa: F811
    assert main(["try", str(written('type = "house"\n' + home, ad))]) == 2 and words in said(capsys)


def test_square_feet_are_counted_over_and_the_judge_hears_both(written, tmp_path):
    j = judging(written('type = "house"\ncountry = "US"\n', "living_ft2 = 1850\nplot_ft2 = 7200\nplot_m2 = 670\n"), tmp_path)
    doc = j.doc
    assert (doc["home"]["living_m2"], doc["home"]["plot_m2"]) == (172, 670) and doc["listings"][0]["form"] == {"living_ft2": 1850, "plot_ft2": 7200}
    assert doc["around"]["price_per_m2"] == round(285000 / 172)


def test_places_may_lie_anywhere_for_a_home_elsewhere_and_in_belgium_as_before(written, out, capsys):  # noqa: F811
    lisbon = PLACE.replace("51.03, 4.48", "38.72, -9.14")
    folder = written('type = "house"\ncountry = "PT"\nlat = 38.75\nlon = -9.14\n', places=lisbon)
    home, hunt = my_home.home(folder), my_home.hunt(folder.parent, anywhere=True)
    assert judge.build_input(home.state(), hunt).doc["around"]["places"] == [{"name": "Work", "km": 3.3}]
    assert main(["try", str(written('type = "house"\npostcode = "2800"\n', places=lisbon))]) == 2 and "its location is not in Belgium" in said(capsys)
    with pytest.raises(my_home.Wrong, match="latitude of -90 to 90"):
        my_home.hunt(written('type = "house"\ncountry = "PT"\n', places=PLACE.replace("51.03", "151.03")).parent, anywhere=True)
    with pytest.raises(hunts.HuntError, match="not in Belgium"):
        hunts.from_numbers([{"id": "pl_aaaaaa", "name": "Work", "limit_km": None, "added": 1, "points": [{"name": None, "lat": 38.72, "lon": -9.14}]}], "h")


def test_the_words_of_its_ads_settle_nothing_by_code(written, tmp_path):
    """An English ad speaks as a Belgian one may. What code reads there is no fact of a country it does not know: a price in pounds is not one in euros."""
    words = "Three bedrooms. The garage is not included and must be bought for £15,000."
    folder = written('type = "house"\ncountry = "GB"\n', "bedrooms = 2\n", words=words)
    assert "settled" not in judging(folder, tmp_path).doc
    data = my_home.home(folder).state()["listings"][0]["data"]
    assert [data[k] for k in ("region", "parking_said", "garage_said", "on_top")] == [None] * 4


# ---------------------------------------------------------------- what the readers of photos see of an ad

@pytest.mark.parametrize("where, text, left_of_it", [
    (OUTSIDE, "Morada: Rua da Nora Quebrada, 57, 3.º Dto, 4350-000 Porto.", "Morada: […], […] Porto."), (OUTSIDE, "RUA DA NORA QUEBRADA nº 57, 3º dto; 4350 000", "[…]; […]"),
    (OUTSIDE, "Na Rua da Nora Quebrada, 57 m² com terraço de 10 m²", "Na […], 57 m² com terraço de 10 m²"), (OUTSIDE, "Ligue 220 000 000 ou +351 910 000 000.", "Ligue […] ou […]."),
    ({"street": "Tenterbeck Rise", "number": "28B", "postcode": "LS50ZZ"}, "28 B Tenterbeck Rise, LS5 0ZZ. Call 0113 496 0123 or (0113) 496 0123", "[…], […]. […] or […]"),
    ({"street": "Sample Creek Dr", "number": "1200", "postcode": "78704"}, "1200 Sample Creek Dr, TX 78704. Call (512) 555-0123, 512.555.0123 or +1 512-555-0123", "[…], TX […]. […], […] or […]"),
    ({"street": "Østre Prøvegade", "number": "7", "postcode": "2100"}, "Østre Prøvegade 7, 2100. Tlf. 55 00 00 00 eller 55 00 00 01.", "[…], […]. […] eller […]."),
    ({}, "lounge 13'2 x 11'8 (4.01m x 3.56m), 915 sq ft, £275,000, built 1934, 2.150 m², 1 250 000 kr", "lounge 13'2 x 11'8 (4.01m x 3.56m), 915 sq ft, £275,000, built 1934, 2.150 m², 1 250 000 kr")])
def test_the_address_and_the_numbers_to_call_are_taken_out(where, text, left_of_it):
    assert elsewhere.bare(text, where) == left_of_it


# ---------------------------------------------------------------- the whole way

def test_a_home_elsewhere_goes_through_and_no_service_is_asked(monkeypatch, mine, out, capsys):  # noqa: F811
    folder, its = mine("15-quiet-one", where={**OUTSIDE}, places=PLACE.replace("51.03, 4.48", "41.15, -8.61")), claude(monkeypatch, "15-quiet-one")
    file = folder / "ad.toml"
    where = "Fica na Rua da Nora Quebrada, 57, 3.º Dto, 4350-000 Porto, perto do jardim."
    file.write_text(file.read_text(encoding="utf-8").replace("[[ad]]", "lat = 41.155\nlon = -8.59\n[[ad]]").replace("words = '''\n", f"words = '''\n{where}\n"), encoding="utf-8")
    seen, asked = {}, []

    def watched(argv, **k):
        asked.append(" ".join(map(str, argv)))
        if "--system-prompt" in argv and Path(k["cwd"]).name in ("reader", "checker"):
            seen[Path(k["cwd"]).name] = argv[argv.index("--system-prompt") + 1] + "".join(f.read_text(encoding="utf-8") for f in Path(k["cwd"]).glob("*.json"))
        return its(argv, **k)
    monkeypatch.setattr(subprocess, "run", watched)
    assert main(["try", str(folder)]) == 0      # the services of conftest.py refuse every question
    r, told_ = json.loads(left(out, "first")), said(capsys)
    assert "orienter" not in [w for w, _ in its.started] and r["sides"] is None and r["verdicts"]
    assert told_.count(elsewhere.NO_SUN) == 1 and "docs/your-region.md" in elsewhere.NO_SUN and not re.search("--maps|still open|3 to 7|Fland|Belg", told_) and "Now 3 to 6 calls" in told_
    doc = json.loads(r["input"])
    assert (doc["home"]["country"], doc["home"]["currency"], doc["around"]["places"]) == ("Portugal", "EUR", [{"name": "Work", "km": 1.8}])
    assert r["look"]["there"] == {"country": "PT", "name": "Portugal", "currency": "EUR"} and r["look"]["lacks"] == [elsewhere.NO_SUN]
    assert r["judge"] not in (judge.judge_version(WISHES), judge.reading_version(WISHES)) and not list((out / "read").glob("*"))
    assert all(not BELGIAN.search(t) for t in [*seen.values(), *asked]) and set(seen) == {"reader", "checker"} and len(asked) == len(r["calls"])
    assert "[…] Porto, perto do jardim" in seen["reader"] and not any(part in t for t in seen.values() for part in ("Nora Quebrada", "4350-000")) and where in r["input"], "the judge is told where it is, the readers are not"
    assert all("energy_scale" not in i for i in its.inputs)


@pytest.mark.parametrize("phrase, refused", [("7,200 sq ft lot", None), ("Fenced 1,200 SF yard", None), ("Walled garden, 900 square feet", None), ("300 m² plot", None), ("1,850 sq ft", "the m²"), ("$439,000", "the price")])
def test_the_size_of_a_plot_in_square_feet_is_no_price(phrase, refused):
    """`standout` may name a part's size and not the home's own (house/schema.py)."""
    v = {**json.loads(kept("15-quiet-one")["answers"]["assessor-reading.1"]["wrote"]), "standout": phrase}
    wrong = schema.check_answer(elsewhere.metric(v), "assess")
    assert not wrong if refused is None else [w for w in wrong if f"names {refused}," in w]


def test_a_judge_who_writes_square_feet_is_asked_once(monkeypatch, mine, out):  # noqa: F811
    folder, its = mine("15-quiet-one", where={"country": "US", "postcode": "78000"}), claude(monkeypatch, "15-quiet-one")
    first = its.answers["assessor-reading.1"]
    its.answers["assessor-reading.1"] = {**first, "wrote": json.dumps({**json.loads(first["wrote"]), "standout": "7,200 sq ft lot"})}
    assert main(["try", str(folder)]) == 0 and [w for w, _ in its.started].count("assessor-reading") == 1
    assert json.loads(left(out, "first"))["near"]["standout"] == "7,200 sq ft lot", "and its words stay as they are"


def test_without_a_point_the_distances_are_said_to_be_missing(monkeypatch, mine, out, capsys):  # noqa: F811
    claude(monkeypatch, "15-quiet-one")
    assert main(["try", str(mine("15-quiet-one", where={"country": "PT", "postcode": "4350-000"}))]) == 0
    assert elsewhere.NO_PIN in said(capsys)
    assert json.loads(json.loads(left(out, "first"))["input"])["around"]["places"] == [{"name": "Work", "km": None}]


# ---------------------------------------------------------------- the example

def test_the_flat_in_porto_is_judged_by_what_stands_in_its_files(tmp_path):
    """Its result, examples/elsewhere/porto/result.json, is of one real run. It stays true of the files beside it: whoever changes them lets it go through again."""
    home, hunt, its = my_home.home(PORTO), my_home.hunt(PORTO.parent, anywhere=True), (PORTO / "result.json").read_text(encoding="utf-8")
    # A home's id and its ads' numbers are of the path of its folder, which is another on every computer: those of the run give way to those of here.
    for was, now in ((json.loads(its)["home"], home.id), (re.search(r"site-1:(\d+)01", its)[1], home.ads[0][1].source_id[:-2])):
        its = its.replace(was, now)
    r = json.loads(its)
    given = try_home.Judging(home, hunt, hunts.called(hunt), tmp_path, r["reading"]).input(read=True)
    assert given.text == r["input"] and given.from_reading and r["look"]["guidance"] == hunt.guidance
    assert set(r["look"]["photos"].values()) == {f"photos/{f.name}" for f in (PORTO / "photos").iterdir()} and r["look"]["whose"] == "examples/elsewhere"
    drawn = {f.read_bytes() for f in (examples.EXAMPLES / "photos" / "02-honest-one").iterdir()}
    assert all(f.read_bytes() in drawn for f in (PORTO / "photos").iterdir()), "it has no photo of its own"
