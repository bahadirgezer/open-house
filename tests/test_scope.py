"""A hunt's search, read from the site and made the collect's scope: house/scope.py, `collect --site`."""

import json
import re
from pathlib import Path

import pytest

import house.collect
from house import config, run, scope
from house.__main__ import main
from house.fetch import ConfigError
from house.site import Site
from tests.fake_site import OWNER_HUNT, FakeSite
from tests.homes import HOME_ID, home, listing

ROOT = Path(__file__).resolve().parent.parent

# A search of a made-up couple's: Mechelen and round it, and two postcodes of Brussels.
SEARCH = {"types": ["house", "apartment"], "postcodes": ["1020", "1070", "2500", "2800", "2801", "2811"], "price_min": 175000, "price_max": 410000, "bedrooms_min": 2}


def test_a_hunts_search_becomes_the_collects_scope():
    s = scope.search({"types": ["apartment"], "postcodes": ["2800", "1070"], "price_min": 175000, "price_max": 410000,
                      "bedrooms_min": 2})

    assert [(a.postcode, a.town) for a in s.areas] == [("1070", "Anderlecht"), ("2800", "Mechelen")]
    assert (s.price_min, s.price_max, s.bedrooms_min, s.types) == (175000, 410000, 2, ("apartment",))
    assert s.sources == ("site-a", "site-b"), "those that are on"
    assert s.wants({"postcode": "2800", "price": 300000, "bedrooms": 2, "type": "apartment"})
    assert not s.wants({"postcode": "2801", "price": 300000})


def test_a_postcode_with_no_town_is_refused_by_name():
    with pytest.raises(ConfigError, match="4000"):
        scope.search({**SEARCH, "postcodes": ["2800", "4000"]})


def test_every_postcode_the_site_lets_a_search_hold_has_a_town():
    """One table in two languages: the site's (site/worker/lib/places.ts) says what a search may hold; this one has
    the middle of each. A postcode in the first and not here would stop
    the collect."""
    ts = (ROOT / "site" / "worker" / "lib" / "town-names.ts").read_text(encoding="utf-8")
    searchable = re.findall(r"'(\d{4})':", ts.split("const TOWN_NAMES")[1].split("};")[0])

    assert len(searchable) > 500
    assert sorted(searchable) == sorted(config.TOWNS)


def test_all_of_flanders_can_be_searched():
    assert {"1000", "2000", "2800", "3000", "3500", "8000", "8500", "9000"} <= set(config.TOWNS)
    assert not [pc for pc in config.TOWNS if 1300 <= int(pc) <= 1499 or 4000 <= int(pc) <= 7999], "no postcode of Wallonia"
    area = scope.search({**SEARCH, "postcodes": ["8310"]}).areas[0]
    assert (area.town, area.middle) == ("Assebroek", (51.209, 3.264))


def test_what_the_site_knows_is_every_listing_and_skipped_row_by_its_row_hash():
    fake = FakeSite([home(listings=[listing(source="site-a", source_id="1")])])
    fake.homes[HOME_ID]["listings"][0]["row_hash"] = "r1"
    fake.skipped = {"site-b:9": "r9"}

    known = scope.known(Site("https://house.test", "tok", transport=fake.transport()))

    assert known == {"site-a:1": "r1", "site-b:9": "r9"}


def test_collect_with_site_reads_the_hunts_search_and_says_which_version_it_used(tmp_path, monkeypatch):
    fake = FakeSite([home(listings=[listing(source="site-a", source_id="1")])])
    fake.scope = {"version": 5, "at": 1, "author": "Lena", "scope": SEARCH}
    fake.homes[HOME_ID]["listings"][0]["row_hash"] = "r1"
    asked = {}

    def collect(cfg, transport, known, **kw):
        asked.update(cfg=cfg, known=known, held=kw.get("held"))
        return {"started": "s", "finished": "f", "listings": [], "seen": [], "row_hashes": {}, "out_of_scope": {},
                "pages": [], "health": []}

    monkeypatch.setattr(house.collect, "collect", collect)
    ctx = run.Ctx(out=tmp_path, site=Site("https://house.test", "tok", transport=fake.transport()), say=lambda s: None)
    out = tmp_path / "collect.json"

    code = main(["collect", "--site", "--out", str(out)], ctx)

    assert code == 0
    assert json.loads(out.read_text())["scope_versions"] == {OWNER_HUNT: 5}, "the hunt's search, by its id"
    assert not out.with_name("collect.json.tmp").exists(), "written whole, then put in place"
    assert [a.postcode for a in asked["cfg"].areas] == SEARCH["postcodes"]
    assert asked["known"] == {"site-a:1": "r1"}
    # Every ad the site holds, with what the gone rule reads of it (house/gone.py).
    assert [{k: r[k] for k in ("key", "source", "url", "missed_runs", "gone", "postcode", "type", "price", "bedrooms")}
            for r in asked["held"]] == [{"key": "site-a:1", "source": "site-a", "url": listing(source="site-a", source_id="1")["url"],
                                         "missed_runs": 0, "gone": False, "postcode": "2800", "type": "house",
                                         "price": 445000, "bedrooms": 3}]


def test_collect_with_site_stops_when_the_searches_cannot_be_read(tmp_path, monkeypatch, capsys):
    fake = FakeSite([])
    fake.status_for["/api/state"] = 503
    monkeypatch.setattr(house.collect, "collect", lambda *a, **k: pytest.fail("collected without a search"))
    ctx = run.Ctx(out=tmp_path, site=Site("https://house.test", "tok", transport=fake.transport()), say=lambda s: None)

    code = main(["collect", "--site", "--out", str(tmp_path / "c.json")], ctx)

    assert code == 2
    assert "the hunts' searches could not be read" in capsys.readouterr().err


def test_collect_needs_a_search_or_a_scope_file(tmp_path):
    with pytest.raises(SystemExit):
        main(["collect", "--out", str(tmp_path / "c.json")])
    with pytest.raises(SystemExit):
        main(["collect", "--site", "--config", "config/search.example.toml", "--out", str(tmp_path / "c.json")])


def test_a_gone_listing_is_not_known_so_its_page_is_read_when_its_search_returns_it_again():
    fake = FakeSite([home(listings=[listing(source="site-a", source_id="1"), listing(source="site-a", source_id="2")])])
    ads = fake.homes[HOME_ID]["listings"]
    ads[0]["row_hash"], ads[1]["row_hash"], ads[1]["gone"] = "r1", "r2", True

    known = scope.known(Site("https://house.test", "tok", transport=fake.transport()))

    assert known == {"site-a:1": "r1"}
