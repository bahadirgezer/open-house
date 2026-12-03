"""Collect once, over every hunt's search: the union of their
searches is read, a row is kept when any one hunt wants it, a row skipped before is read again when
the searches now want it, and each hunt queues only the homes inside its own search."""

import dataclasses
import json
from pathlib import Path

import pytest

import house.collect
from house import judge, scope
from house.__main__ import main
from house.listing import Listing
from house.sources.base import Stub
from tests.fake_site import OWNER_HUNT
from tests.homes import WORDS, hunt, listing
from tests.test_load import World as Loading, collected
from tests.test_run import RUN_ID
from tests.test_run_hunts import ANTWERP, HERS, MOMS, hunt_row

H1 = {"types": ["house", "apartment"], "postcodes": ["2800"], "price_min": 300000, "price_max": 500000, "bedrooms_min": None}
H2 = {"types": ["house", "apartment"], "postcodes": ["2800", "2811"], "price_min": 200000, "price_max": 350000, "bedrooms_min": None}
FACTS = {"postcode": "2800", "type": "house", "price": 250000, "bedrooms": 3}


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def held(*scopes):
    """The search a run holds (out/run/<run>/search.json) for hunts with these searches, as the collect reads it."""
    path = Path("search.json")
    path.write_text(json.dumps({"hunts": [{"id": f"h_{i}", "name": f"H{i}", "version": i + 1, "scope": s}
                                          for i, s in enumerate(scopes)]}), encoding="utf-8")
    return scope.from_file(path)


class Source:
    """A portal whose search rows say the postcode and not the price; the ad's page says both."""

    def __init__(self, *rows):
        self.rows, self.detailed = rows, []

    def search(self, cfg, get):
        return [Stub("fake", i, f"https://fake/{i}", {"postcode": pc}) for i, pc, _ in self.rows]

    def detail(self, stub, get):
        self.detailed.append(stub.source_id)
        price = next(p for i, _, p in self.rows if i == stub.source_id)
        return Listing("fake", stub.source_id, stub.url, "full", price=price, postcode=stub.row["postcode"],
                       type="house", bedrooms=3)


def read(cfg, src, known=None, skipped=None, **kw):
    return house.collect.collect(dataclasses.replace(cfg, sources=("fake",)), None, known or {}, skipped=skipped or {},
                                 sources={"fake": src}, sleep=lambda s: None, **kw)


def row_hash(src, source_id):
    return next(s for s in src.search(None, None) if s.source_id == source_id).row_hash()


def test_the_union_reads_what_any_hunt_wants():
    versions, cfg = held(H1, H2)

    assert versions == {"h_0": 1, "h_1": 2}
    assert [a.postcode for a in cfg.areas] == ["2800", "2811"], "the union asks 2800 and 2811"
    assert (cfg.price_min, cfg.price_max) == (200000, 500000)
    assert cfg.wants({"postcode": "2800", "price": 250000}), "through h2"
    assert not cfg.wants({"postcode": "2811", "price": 450000}), "h1 does not search 2811, h2 not at that price"
    assert scope.wants_any({"postcode": "2800", "price": 250000}, [H1, H2])
    assert not scope.wants_any({"postcode": "2811", "price": 450000}, [H1, H2])
    assert scope.union([H1, {**H2, "price_max": None}])["price_max"] is None, "a hunt with no bound leaves the union without it"
    assert scope.union([{**H1, "bedrooms_min": 3}, {**H2, "bedrooms_min": 2}])["bedrooms_min"] == 2, "the fewest that any hunt asks"
    assert scope.union([{**H1, "bedrooms_min": 3}, {**H2, "bedrooms_min": None}])["bedrooms_min"] is None


def test_a_skipped_row_the_searches_now_want_is_read_again():
    src = Source(("s1", "2800", 250000))
    known, skipped = {"fake:s1": row_hash(src, "s1")}, {"fake:s1": FACTS}

    read(held(H1)[1], src, known, skipped)
    assert src.detailed == [], "under one search alone it stays skipped"

    out = read(held(H1, H2)[1], src, known, skipped)
    assert src.detailed == ["s1"], "Mom & Dad's cheaper home in those postcodes is found"
    assert [l["key"] for l in out["listings"]] == ["fake:s1"]


def test_a_skipped_row_without_facts_is_read_once():
    src = Source(("s1", "2800", 250000))
    known = {"fake:s1": row_hash(src, "s1")}
    _, one = held(H1)

    out = read(one, src, known, {"fake:s1": None})

    assert src.detailed == ["s1"], "skipped before its facts were kept: read again"
    assert out["out_of_scope"] == known and out["out_of_scope_facts"] == {"fake:s1": FACTS}
    again = Source(("s1", "2800", 250000))
    read(one, again, known, out["out_of_scope_facts"])
    assert again.detailed == [], "once: it is skipped now with the facts it was left out for"


def test_new_ads_come_before_ads_read_again():
    src = Source(("old", "2800", 400000), ("changed", "2800", 400000), ("new", "2800", 400000))
    known = {"fake:old": row_hash(src, "old"), "fake:changed": "0000000000000000"}
    _, one = held(H1)

    read(one, src, known, {"fake:old": None}, max_details=2)
    assert src.detailed == ["new", "changed"], "new first, then changed; the row read again waits for the next run"

    every = Source(*src.rows)
    read(one, every, known, {"fake:old": None})
    assert every.detailed == ["new", "changed", "old"]


def test_the_queue_leaves_out_homes_outside_the_hunts_search():
    h = hunt(scope=H1)
    homes = [{"id": "p_in", "postcode": "2800", "price": 400000, "type": "house", "bedrooms": 3},
             {"id": "p_away", "postcode": "2811", "price": 400000, "type": "house", "bedrooms": 3},
             {"id": "p_cheap", "postcode": "2800", "price": 250000, "type": "house", "bedrooms": 3},
             {"id": "p_unpriced", "postcode": "2800", "price": None, "type": None, "bedrooms": None},
             {"id": "p_nowhere", "postcode": None, "price": 400000, "type": "house", "bedrooms": 3}]

    q = judge.queue([{**p, "lat": 51.03, "lon": 4.47} for p in homes], h, "j" * 12, budget=10)

    assert sorted(i for i, _ in q.now) == ["p_in", "p_nowhere", "p_unpriced"], "a field not known leaves no home out"
    assert q.waiting == 0 and q.check == []


def test_each_hunt_says_its_search_version(monkeypatch):
    from tests.test_run_collect import Cloud, collecting
    w = Cloud()
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, share=60),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], HERS, search={**H2, "postcodes": ["2800", "2000"]}, numbers=ANTWERP, share=40)]
    w.site.hunts[1]["search"]["version"] = 9
    collecting(w)
    held_ = Path(f"out/run/{RUN_ID}/search.json")
    assert [(h["id"], h["version"]) for h in json.loads(held_.read_text())["hunts"]] == [(OWNER_HUNT, 4), (MOMS, 9)]

    asked = {}

    def collect(cfg, transport, known, **kw):
        asked["postcodes"] = [a.postcode for a in cfg.areas]
        return collected(listing(source="site-b", source_id="X1", postcode="2800", street="Voorbeeldlaan", number="5",
                                 lat=51.0420, lon=4.4740))

    monkeypatch.setattr(house.collect, "collect", collect)
    file = Path("out/collected.json")
    assert main(["collect", "--site", "--search", str(held_), "--out", str(file)], w.ctx([])) == 0
    assert asked["postcodes"] == ["2000", "2800", "2801"], "one collect, over both searches"
    w.out = json.loads(file.read_text())
    assert w.out["scope_versions"] == {OWNER_HUNT: 4, MOMS: 9}

    assert w.call(["gather"])[0] == 0

    loads = [b for b in w.site.ingests() if b.get("listings")]
    assert loads and all({h["hunt"]: h.get("scope_version") for h in b["run"]["hunts"]} == {OWNER_HUNT: 4, MOMS: 9}
                         for b in loads)


def test_a_skipped_row_is_sent_with_its_facts_and_a_mac_pass_sends_none(tmp_path):
    out = {**collected(out_of_scope={"site-a:77": "r77"}, scope_version=5), "out_of_scope_facts": {"site-a:77": FACTS}}

    w = Loading([], tmp_path)
    assert w.load(out)[0] == 0
    assert (w.site.skipped, w.site.skipped_facts) == ({"site-a:77": "r77"}, {"site-a:77": FACTS})

    mac = Loading([], tmp_path)
    assert mac.load(out, "--kind", "mac")[0] == 0
    assert mac.site.skipped == {}, "its search is not the hunts': what it left out, they may want"
