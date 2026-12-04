"""A new hunt waits for its catch-up: every hunt /hunts
makes has a share of 0, and a hunt with a share of 0 is in no scheduled run. Nothing of it is judged, and its
search is not collected, until its own catch-up (`start --hunt <id>`) takes it, alone. A hunt with a share
above 0 and no guidance yet is still collected."""

import json
from pathlib import Path

import pytest

from tests.fake_site import OWNER_HUNT
from tests.homes import WORDS
from tests.test_run import RUN_ID, World
from tests.test_run_hunts import ANTWERP, HERS, MOMS, SEARCH, hunt_row, many, state


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def with_theirs(share=0, guidance=HERS, **kw):
    """His hunt, and Mom & Dad's with guidance and a search of its own, at `share`."""
    w = World(**kw)
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, share=100),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], guidance, search={**SEARCH, "postcodes": ["1000"]}, numbers=ANTWERP,
                             share=share, version=1 if guidance else 0)]
    return w


def searched():
    """The hunts whose search the run's collect reads, by id."""
    return [h["id"] for h in json.loads(Path(f"out/run/{RUN_ID}/search.json").read_text(encoding="utf-8"))["hunts"]]


def entry(st, hid):
    return next(e for e in st["hunts"] if e["id"] == hid)


def test_a_hunt_with_share_0_is_in_no_scheduled_run():
    w = with_theirs(site_homes=many(6))
    code, said = w.call(["start", "--collect"])
    assert code == 0, said
    st = state()
    assert entry(st, MOMS)["skipped"] == "no share yet"
    assert entry(st, OWNER_HUNT)["skipped"] is None
    assert searched() == [OWNER_HUNT], "his search alone is collected"
    assert entry(st, MOMS)["budget"] == 0 and entry(st, MOMS)["finals"] == 0, "nothing of theirs is judged"


def test_its_catch_up_takes_it():
    w = with_theirs(site_homes=many(6))
    code, said = w.call(["start", "--hunt", MOMS, "--collect"])
    assert code == 0, said
    st = state()
    assert entry(st, MOMS)["skipped"] is None, "its own catch-up judges it, share or none"
    assert entry(st, OWNER_HUNT)["skipped"] == "this run is Mom & Dad's catch-up"
    assert searched() == [MOMS], "its search alone is collected"


def test_a_share_above_0_with_no_guidance_is_still_collected():
    w = with_theirs(share=20, guidance="", site_homes=many(6))
    code, said = w.call(["start", "--collect"])
    assert code == 0, said
    st = state()
    assert entry(st, MOMS)["skipped"] == "no guidance yet"
    assert searched() == [OWNER_HUNT, MOMS], "its search is read all the same: its homes are there when its guidance is"
