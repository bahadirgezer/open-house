"""A catch-up run for one hunt: `house start --hunt <id>` judges
that hunt alone, with the budget it is given and no share, and upkeep looks after its homes first.
A new hunt's first sweep is two runs: collect and look up, judging nothing; then judge."""

import json
from pathlib import Path

import pytest

from house import hunts, run, upkeep
from tests.fake_site import OWNER_HUNT
from tests.homes import WORDS, home, listing
from tests.test_run import RUN_ID
from tests.test_run_hunts import ANTWERP, HERS, MOMS, hunt_row, leases, many, planned, state, two

THEIRS = {"types": ["house", "apartment"], "postcodes": ["1000"], "price_min": None, "price_max": 410000, "bedrooms_min": None}


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def test_a_catch_up_judges_its_hunt_alone():
    w = two(site_homes=many(3))

    code, said = w.call(["start", "--hunt", MOMS])

    assert code == 0, said
    assert said == (f"started {RUN_ID}: Lena&Tom: not judged, this run is Mom & Dad's catch-up; "
                    "Mom & Dad: 3 homes to judge (3 new), 0 waiting, 0 not checked")
    st = state()
    assert {h["hunt"] for h in st["homes"]} == {MOMS}
    assert [h["hunt"] for h in leases(w)[0]["hunts"]] == [MOMS], "the site hears of her judge alone"
    assert w.call(["next"])[1].startswith(f"judge screen {MOMS}")


def test_a_catch_up_takes_the_budget_it_is_given():
    w = two(share=(100, 0), site_homes=many(20))      # her share is nothing

    assert w.call(["start", "--hunt", MOMS, "--budget", "300"])[0] == 0

    st = state()
    assert planned(st) == {MOMS: 20} and st["hunts"][1]["budget"] == 300, "the budget given, not her share of it"


def test_an_unknown_hunt_starts_nothing():
    w = two()

    code, said = w.call(["start", "--hunt", "h_nobody0000"])

    assert (code, said) == (1, "not started: start: no hunt h_nobody0000")
    assert leases(w) == [] and w.site.ingests() == [], "no lease taken, nothing sent"


def test_a_budget_of_nothing_collects_and_looks_up():
    from tests.test_run_collect import Cloud, collecting
    w = Cloud(follow_search=True)
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, share=100),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], HERS, search=THEIRS, numbers=ANTWERP, share=0)]

    code, said = w.call(["start", "--collect", "--hunt", MOMS, "--budget", "0", "--finals", "0", "--max-details", "1000"])

    assert code == 0, said
    assert [h["id"] for h in json.loads(Path(f"out/run/{RUN_ID}/search.json").read_text())["hunts"]] == [MOMS], \
        "her search alone: her new area"
    assert w.call(["gather"])[0] == 0
    loads = [b for b in w.site.ingests() if b.get("run")]
    assert loads and all([(h["hunt"], h.get("scope_version")) for h in b["run"]["hunts"]] == [(MOMS, 4)] for b in loads), \
        "its search's version alone: every other hunt's search line stands (store.ts scopeUsed)"
    argv = w.spawned[0]
    assert argv[argv.index("--max-details") + 1] == "1000"
    assert w.call(["dedupe", "--run"])[1].splitlines()[-1].startswith(
        f"judging {RUN_ID}: Lena&Tom: not judged, this run is Mom & Dad's catch-up; Mom & Dad: 0 homes to judge")
    assert w.call(["next"])[1] == "run: uv run python -m house addresses --run", "no judge: the lookups follow at once"


def test_upkeep_puts_the_catch_ups_hunt_first():
    w = two(site_homes=[])
    w.site.hunts[1]["search"]["scope"] = THEIRS
    assert w.call(["start", "--hunt", MOMS])[0] == 0
    near = {"lat": 51.2150, "lon": 4.4210}                                        # by Antwerp-Central, her one station
    props = [{"id": "p_outside", "postcode": "2018", "price": 300000, "type": "house", "bedrooms": 3, **near},   # not in her search
             {"id": "p_hers", "postcode": "1000", "price": 300000, "type": "house", "bedrooms": 3, "lat": 50.8600, "lon": 4.3500},
             {"id": "p_his", "postcode": "2801", "price": 300000, "type": "house", "bedrooms": 3, "lat": 51.0390, "lon": 4.4710}]

    key = upkeep.order(props, run.judged_hunts(state()))

    assert [p["id"] for p in sorted(props, key=key)] == ["p_hers", "p_outside", "p_his"], \
        "her homes first; then the rest by her priority"


def test_a_first_sweep_looks_up_its_own_homes_first():
    # A new hunt's catch-up judges nothing while it has no guidance, and upkeep still looks
    # after its homes first, by its stations and its price centre; before, every home was alike, by its id.
    w = two(site_homes=[])
    w.site.hunts[1]["guidance"] = {"version": 0, "at": 1, "author": "start", "text": ""}
    w.site.hunts[1]["search"]["scope"] = THEIRS
    assert w.call(["start", "--hunt", MOMS])[0] == 0
    st = state()
    assert run.judged_hunts(st) == [], "no guidance yet: it judges nothing"
    props = [{"id": "p_hers", "postcode": "1000", "price": 300000, "type": "house", "bedrooms": 3, "lat": 50.8600, "lon": 4.3500},
             {"id": "p_his", "postcode": "2801", "price": 300000, "type": "house", "bedrooms": 3, "lat": 51.0390, "lon": 4.4710},
             {"id": "p_outside", "postcode": "2018", "price": 300000, "type": "house", "bedrooms": 3, "lat": 51.2150, "lon": 4.4210}]

    key = upkeep.order(props, upkeep.upkeep_hunts(st))

    assert [p["id"] for p in sorted(props, key=key)] == ["p_hers", "p_outside", "p_his"], \
        "its homes first; then the rest by its stations and price centre, not by id"


def test_upkeep_hunts():
    # The hunts upkeep orders by: those the run judges; else, in a catch-up that judges nothing, its hunt; else none.
    his, hers = (hunts.to_state(hunts.from_row(r)) for r in two().site.hunts)

    def st(only, *judged):
        return {"only": only, "hunts": [{**e, "skipped": None if e["id"] in judged else "no guidance yet"} for e in (his, hers)]}

    def ids(s):
        return [h.id for h in upkeep.upkeep_hunts(s)]

    assert ids(st(None, OWNER_HUNT, MOMS)) == [OWNER_HUNT, MOMS], "a scheduled run: the hunts it judges"
    assert ids(st(MOMS, MOMS)) == [MOMS], "a catch-up that judges its hunt: as before"
    assert ids(st(MOMS)) == [MOMS], "a catch-up that judges nothing: its hunt all the same"
    assert ids(st(None)) == [], "a scheduled run that judges nothing: none"
