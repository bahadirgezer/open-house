"""What each verdict read of its hunt's places, and what the run keeps of them. Every
verdict the run sends, screen, assess or final, carries `places`, [{id, km}] from the input it judged; run.json, the run
under way, keeps the hunt's places whole; runs/<id>.json, once the run ended, keeps them by id and name, never where."""

import json
from pathlib import Path

import pytest

from house import judge
from house.__main__ import main
from tests.fake_site import OWNER_HUNT, OWNERS_NUMBERS
from tests.homes import OWNERS, home, listing
from tests.hunt_places_fixture import ROW
from tests.test_run import B_FINAL, B_OPP, RUN_ID, World, drive, homes, own_repo
from tests.test_screen import WORDS


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


DROP = {"id": "p_a", "keep": False, "why": "No home to live in: an annuity sale",
        "rule": "We want to live there ourselves for ten years or so", "evidence": "the ad: verkoop op lijfrente"}


def read(h, hunt=OWNERS):
    return judge.build_input(h, hunt).places


def test_a_verdict_sends_what_it_read_of_the_places():
    w = World()
    drive(w, {("p_b", "assess"): [B_OPP], ("p_b", "final"): [B_FINAL]}, screen_answer=[DROP, {"id": "p_b", "keep": True}])
    a, b = homes()
    sent = {(v["property_id"], v["stage"]): v["places"] for v in w.site.verdicts.values()}
    assert sent == {("p_a", "screen"): read(a), ("p_b", "assess"): read(b), ("p_b", "final"): read(b)}
    around = judge.build_input(b, OWNERS).doc["around"]["places"]
    assert read(b) == [{"id": "pl_ourtrain", "km": 2.7}, {"id": "pl_ourtowns", "km": 1.5}]
    assert [(p["name"], p["km"]) for p in around] == [("Station", 2.7), ("Centre", 1.5)], "what its judge read"


def test_the_rules_drop_says_what_it_read_too():
    annuity = home(home_id="p_annuity", listings=[listing(source_id="19", description="Verkoop op lijfrente, bewoond door de verkoper.")])
    w = World(site_homes=[*homes(), annuity])
    w.site.preferences = {"version": 3, "at": 9, "author": "him", "text": WORDS}
    lines = []
    ctx = w.ctx(lines)
    ctx.root = own_repo()
    assert main(["start"], ctx) == 0, lines
    left = w.site.current("p_annuity")
    assert left["models"] == "rules" and left["places"] == read(annuity)


def places_hunt(w):
    """His hunt with School and Station4 (School first, added first). Its stations stay in the row so
    this run judges it; the judges read the places either way."""
    rows = w.site.hunt_rows()
    rows[0]["numbers"] = {**OWNERS_NUMBERS, "places": [ROW["SCHOOL"], ROW["STATION4"]], "places_version": 4}
    w.site.hunts = rows
    return rows


def test_another_hunts_verdicts_send_its_places_and_its_archive_keeps_their_names_alone():
    w = World()
    places_hunt(w)
    drive(w, {("p_a", "assess"): [B_OPP], ("p_b", "assess"): [B_OPP], ("p_a", "final"): [B_FINAL], ("p_b", "final"): [B_FINAL]})
    kept = json.loads(Path("out/run/run.json").read_text(encoding="utf-8"))
    whole = next(e for e in kept["hunts"] if e["id"] == OWNER_HUNT)["places"]
    assert [p["points"][0][1] for p in whole] == [51.0146, 51.0175], "run.json, the run under way, keeps them whole"
    for v in w.site.verdicts.values():
        assert [p["id"] for p in v["places"]] == ["pl_aschool", "pl_ourtrain"] and all(isinstance(p["km"], float) for p in v["places"])
        assert json.loads(w.site.inputs[v["input_hash"]])["v"] == 3

    # Ended, the run is kept in runs/ when the next one starts: each hunt's places by id and name.
    w.clock += 12 * 3_600_000
    drive(w, {})
    archived = json.loads(Path(f"out/run/runs/{RUN_ID}.json").read_text(encoding="utf-8"))
    entry = next(e for e in archived["hunts"] if e["id"] == OWNER_HUNT)
    assert entry["places"] == [{"id": "pl_aschool", "name": "School"}, {"id": "pl_ourtrain", "name": "Station"}]
    text = Path(f"out/run/runs/{RUN_ID}.json").read_text(encoding="utf-8")
    assert "51.0146" not in text and "4.4745" not in text and '"lat"' not in text, "never where they are"
    assert [p["id"] for p in json.loads(Path("out/run/run.json").read_text(encoding="utf-8"))["hunts"][0]["places"]] == ["pl_aschool", "pl_ourtrain"]


def test_the_fake_site_holds_a_verdicts_places_as_the_site_does():
    # site/worker/store.ts placesRead: [{id, km}], at most 8, an id by its shape, km 0 or more or null; nothing else.
    w = World()
    site = w.site
    for bad in ([{"id": "pl_ourtrain", "km": 1.2, "name": "Station"}], [{"id": "PL_X", "km": 1.0}], [{"id": "pl_ourtrain", "km": -1}],
                [{"id": "pl_ourtrain", "km": "1"}], [{"id": "pl_ourtrain", "km": 1.0}] * 9, {"id": "pl_ourtrain"}):
        assert site.verdict_places_problem(bad) is not None, bad
    for good in (None, [], [{"id": "pl_ourtrain", "km": None}, {"id": "pl_aschool", "km": 0}]):
        assert site.verdict_places_problem(good) is None, good
