"""What `house try` leaves in out/try/ for Look (house/try_look.py): the same rows as the example's own, whatever became of the try. No model is asked here, and no service."""

import json
import shutil
import subprocess
from subprocess import run as run_node

import pytest

from bench import example_hunt, examples
from house import my_home, try_look
from house.__main__ import main
from tests.test_my_home import HOMES, JUDGES, WISHES, claude, failing, mine  # noqa: F401
from tests.tried import Services, left, out  # noqa: F401


@pytest.mark.parametrize("name", ["02-honest-one", "15-quiet-one"])
def test_an_example_home_leaves_the_rows_that_the_example_has_of_it(monkeypatch, out, name):  # noqa: F811
    claude(monkeypatch, name)
    assert main(["try", f"examples/{name}"]) == 0
    look, rows, own = json.loads(left(out, name))["look"], example_hunt.rows(), HOMES[name].id
    of = {t: [r for r in rows[t] if r.get("property_id", r.get("id")) == own] for t in ("properties", "listings", "events", "sun")}
    assert {t: [{**r, "looked_up_at": 0} if t == "sun" else r for r in look[t]] for t in of} == {t: [{**r, "looked_up_at": 0} if t == "sun" else r for r in of[t]] for t in of}
    assert look["made_up"] and look["guidance"] == rows["guidance"] and look["hunt"]["places"] == rows["hunt"]["places"] and look["lacks"] == []


def test_things_to_check_from_the_judges_files_to_the_page(monkeypatch, out):
    name = "02-honest-one"
    answers = claude(monkeypatch, name).answers
    first = answers["assessor-reading.1"]
    words = {"where": [{"ad": 1, "words": "met lift"}], "remark": "The lift is shared.", "check": "Ask about the service charge."}
    first["wrote"] = json.dumps({**json.loads(first["wrote"]), "checks": [words, {**words, "where": [{"photo": 99}]}]})
    photo = {"where": [{"photo": 1}], "remark": "The window is low.", "check": "Measure the sill."}
    answers["final-call.1"]["wrote"] = json.dumps({"tier": "opportunity", "score": 83, "why": "Confirmed.", "checks": [photo]})
    assert main(["try", f"examples/{name}"]) == 0
    file, = out.glob(f"{name}-*.json")
    # Use Look's database and the site's page without opening a socket.
    page = run_node(["node", "--import", "./site/worker/lib/text-modules.mjs", "--input-type=module", "-e", """
        import { fill, rows } from './bench/example-load.mjs';
        import { browse, session } from './site/worker/lib/testdb.ts';
        const env = await fill(rows(), [process.argv[1]]);
        const res = await browse(env, '/p/' + process.argv[2], { headers: { cookie: await session(env) } });
        console.log(await res.text());
    """, str(file), HOMES[name].id], cwd=examples.EXAMPLES.parent, check=True, text=True, stdout=subprocess.PIPE).stdout
    block = page.split("<h3>Things to check</h3>", 1)[1].split("</ul>", 1)[0]
    assert block.count("<li>") == 2 and "“met lift”" in block and 'href="#ph-1"' in block
    assert words["check"] in block and photo["check"] in block


def test_a_home_of_one_s_own_leaves_its_wishes_places_and_photos(monkeypatch, mine, out):  # noqa: F811
    folder = mine("02-honest-one")
    Services(monkeypatch, HOMES["02-honest-one"])
    claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0
    r = json.loads(left(out, "first"))
    look = r["look"]
    assert look["guidance"].strip() == WISHES.strip() and not look["made_up"] and look["whose"] == str(folder.parent.resolve())
    assert json.loads(look["hunt"]["places"])[0]["points"] == [{"name": "The office", "lat": 51.03, "lon": 4.48}], "with no key of a place that the site knows"
    shown = json.loads(look["listings"][0]["data"])["photos"]
    assert [(out / look["photos"][u]).read_bytes() for u in shown] == [f.read_bytes() for f in sorted((folder / "photos").iterdir())]
    assert look["sun"][0]["property_id"] == look["properties"][0]["id"] == r["home"] and look["sun"][0]["sides"]
    # An ad without a day is of the day of the try, and nothing is told to have happened.
    assert look["events"] == [] and look["listings"][0]["first_seen"] == look["at"]


def test_two_homes_of_one_name_stay_two(monkeypatch, mine, out, tmp_path):  # noqa: F811
    folder, other = mine("15-quiet-one"), tmp_path / "others" / "first"
    shutil.copytree(folder.parent, other.parent)
    for one in (folder, other):
        claude(monkeypatch, "15-quiet-one")
        assert main(["try", str(one)]) == 0
    both = [json.loads(f.read_text(encoding="utf-8")) for f in out.glob("first-*.json")]
    assert len({r["home"] for r in both}) == 2 and len({r["look"]["listings"][0]["key"] for r in both}) == 2 and len({min(r["look"]["photos"]) for r in both}) == 2
    assert len(list((out / "photos").iterdir())) == 2
    assert my_home.home(folder).id == my_home.home(folder / ".." / "first").id


def test_a_judge_that_fails_leaves_what_was_read_and_keeps_the_verdict_of_before(monkeypatch, mine, out, capsys):  # noqa: F811
    folder = mine("02-honest-one")
    Services(monkeypatch, HOMES["02-honest-one"])
    failing(monkeypatch, "02-honest-one", *JUDGES)
    assert main(["try", str(folder)]) == 1 and "To see what was read: node look.mjs" in capsys.readouterr().out
    r = json.loads(left(out, "first"))
    assert r["verdicts"] == [] and r["look"]["failed"] == "no verdict: Your limit is reached" and r["reading"]["reading"]["rooms"] and r["sides"]["rooms"] and "later" not in r

    claude(monkeypatch, "02-honest-one")
    assert main(["try", str(folder)]) == 0
    whole = json.loads(left(out, "first"))
    assert len(whole["verdicts"]) == 2 and "failed" not in whole["look"]

    failing(monkeypatch, "02-honest-one", *JUDGES)
    capsys.readouterr()
    assert main(["try", str(folder)]) == 1 and "To see the verdict of the try before: node look.mjs" in capsys.readouterr().out
    after = json.loads(left(out, "first"))
    assert after.pop("later")["failed"] == "no verdict: Your limit is reached" and after == whole


def test_what_there_was_not_is_left_as_sentences(monkeypatch, mine, out):  # noqa: F811
    folder = mine("15-quiet-one", places=None)
    shutil.rmtree(folder / "photos")
    claude(monkeypatch, "15-quiet-one")
    assert main(["try", str(folder)]) == 0
    lacks = json.loads(left(out, "first"))["look"]["lacks"]
    assert [next(w for w in ("no place", "no photos", "no street") if w in t) for t in lacks] == ["no place", "no photos", "no street"]


def test_a_try_of_which_nothing_was_read_leaves_nothing(monkeypatch, mine, out):  # noqa: F811
    monkeypatch.setattr(subprocess, "run", lambda argv, **k: subprocess.CompletedProcess(argv, 1, json.dumps({"is_error": True, "result": "Not logged in"}), ""))
    assert main(["try", str(mine("15-quiet-one"))]) == 1 and not list(out.rglob("*"))


def test_the_name_in_out_try_is_the_folder_s_and_of_its_whole_path(tmp_path):
    a, b = (tmp_path / x / "first" for x in "ab")
    assert try_look.called(a).startswith("first-") and try_look.called(a) != try_look.called(b) and try_look.called(tmp_path / "a" / "x" / ".." / "first") == try_look.called(a)
    assert try_look.called(examples.EXAMPLES / "02-honest-one").startswith("02-honest-one-")
