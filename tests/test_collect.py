import dataclasses
import json

from house import fetch, parking
from house.collect import collect
from house.config import load
from house.listing import Listing
from house.sources.base import SourceError, Stub

CFG = dataclasses.replace(load("config/search.example.toml"), sources=("fake",))


class Fake:
    """A source with rows a, b, c… in postcode 2800; `fail` maps an id to the error its detail raises."""

    def __init__(self, ids="abc", fail=None, search_error=None, postcode="2800", bedrooms=None):
        self.ids, self.fail, self.search_error, self.postcode = ids, fail or {}, search_error, postcode
        self.bedrooms = bedrooms
        self.detailed = []

    def search(self, cfg, get):
        if self.search_error:
            raise self.search_error
        return [Stub("fake", i, f"https://fake/{i}", {"postcode": self.postcode, "price": 100}) for i in self.ids]

    def detail(self, stub, get):
        self.detailed.append(stub.source_id)
        if stub.source_id in self.fail:
            raise self.fail[stub.source_id]
        return Listing("fake", stub.source_id, stub.url, "full", price=100, postcode=self.postcode,
                       bedrooms=self.bedrooms)


def run(fake, known=None, cfg=CFG, **kw):
    return collect(cfg, None, known or {}, sources={"fake": fake}, sleep=lambda s: None, **kw)


def test_details_are_read_only_for_new_or_changed_rows():
    fake = Fake()
    same = fake.search(CFG, None)[0].row_hash()
    out = run(fake, known={"fake:a": same, "fake:b": "0000000000000000"})
    assert fake.detailed == ["c", "b"], "the new ad first, then the changed one (tests/test_scope_union.py)"
    assert [l["key"] for l in out["listings"]] == ["fake:c", "fake:b"]
    assert sorted(out["seen"]) == ["fake:a", "fake:b", "fake:c"] and set(out["row_hashes"]) == set(out["seen"])


def test_one_broken_source_does_not_stop_the_others():
    cfg = dataclasses.replace(CFG, sources=("broken", "fake"))
    broken = Fake(search_error=SourceError(fetch.PARSE_ERROR, "no search data"))
    out = collect(cfg, None, {}, sources={"broken": broken, "fake": Fake("a")}, sleep=lambda s: None)
    health = {h["source"]: h for h in out["health"]}
    assert (health["broken"]["outcome"], health["broken"]["detail"]) == (fetch.PARSE_ERROR, "no search data")
    assert health["fake"]["outcome"] == "ok" and len(out["listings"]) == 1


def test_a_challenge_stops_that_source_without_another_request():
    fake = Fake(fail={"a": SourceError(fetch.CHALLENGE, "Cloudflare")})
    out = run(fake)
    assert fake.detailed == ["a"] and out["listings"] == []
    assert out["health"][0]["outcome"] == fetch.CHALLENGE and "fake:a" not in out["row_hashes"]


def test_one_unparsable_listing_is_counted_and_the_rest_are_read():
    fake = Fake(fail={"b": SourceError(fetch.PARSE_ERROR, "no record")})
    out = run(fake)
    assert fake.detailed == ["a", "b", "c"] and len(out["listings"]) == 2
    assert out["health"][0]["parse_failures"] == 1 and "fake:b" not in out["row_hashes"]


def test_max_details_leaves_the_rest_for_the_next_run():
    fake = Fake("abcde")
    out = run(fake, max_details=2)
    assert fake.detailed == ["a", "b"] and len(out["seen"]) == 5
    assert sorted(out["row_hashes"]) == ["fake:a", "fake:b"] and "3 deferred" in out["health"][0]["detail"]


def test_rows_outside_the_scope_are_not_read():
    fake = Fake(postcode="2018")
    assert run(fake)["listings"] == [] and fake.detailed == []


def test_cli_writes_the_file(tmp_path, monkeypatch):
    import house.__main__ as cli
    monkeypatch.setattr("house.collect.SOURCES", {"site-a": Fake("a")})
    cfg = tmp_path / "search.toml"
    cfg.write_text('[[areas]]\npostcode = "2800"\ntown = "mechelen"\n')
    out = tmp_path / "collect.json"
    assert cli.main(["collect", "--config", str(cfg), "--out", str(out)]) == 0
    assert [l["key"] for l in json.loads(out.read_text())["listings"]] == ["fake:a"]
    assert cli.main(["collect", "--config", str(tmp_path / "missing.toml"), "--out", str(out)]) == 2


# ---------------------------------------------------------------- one source's trouble is its own

def test_a_crash_in_one_source_is_recorded_and_the_others_still_run():      # 2
    cfg = dataclasses.replace(CFG, sources=("broken", "fake"))
    broken = Fake(search_error=AttributeError("'int' object has no attribute 'get'"))
    out = collect(cfg, None, {}, sources={"broken": broken, "fake": Fake("a")}, sleep=lambda s: None)
    health = {h["source"]: h for h in out["health"]}
    assert health["broken"]["outcome"] == fetch.PARSE_ERROR and "AttributeError" in health["broken"]["detail"]
    assert health["fake"]["outcome"] == "ok" and len(out["listings"]) == 1


def test_one_bad_description_and_one_failed_pattern_leave_the_other_ads_intact(monkeypatch, capsys):
    class Offers(Fake):
        def detail(self, stub, get):
            words = {"b": ["Flat"], "c": "Unreadable"}.get(stub.source_id, "A mandatory garage for €21,000.")
            return dataclasses.replace(super().detail(stub, get), description=words)

    read = parking.mentions

    def mentions(text):
        if text == "Unreadable":
            raise ValueError("bad amount\non a second line")
        return read(text)

    monkeypatch.setattr(parking, "mentions", mentions)
    out = run(Offers("abcd"))
    a, c, d = out["listings"]
    assert [a["key"], c["key"], d["key"]] == ["fake:a", "fake:c", "fake:d"]
    assert out["health"][0]["parse_failures"] == 1 and "fake:b" not in out["row_hashes"]
    assert c["on_top"] is c["parking_said"] is None
    assert a["on_top"] == d["on_top"] and d["on_top"][0]["price"] == 21000
    assert sorted(line.split(": ")[0] for line in capsys.readouterr().err.splitlines()) == ["fake:b", "fake:c"]


def test_a_crash_on_one_listing_page_is_counted_and_the_rest_are_read():      # 2
    fake = Fake(fail={"b": KeyError("zip")})
    out = run(fake)
    assert fake.detailed == ["a", "b", "c"] and len(out["listings"]) == 2
    assert out["health"][0]["parse_failures"] == 1 and "KeyError" in out["health"][0]["detail"]


def test_a_source_without_a_reader_does_not_lose_what_was_fetched():      # 2
    cfg = dataclasses.replace(CFG, sources=("fake", "site-c"))
    out = collect(cfg, None, {}, sources={"fake": Fake("a")}, sleep=lambda s: None)
    health = {h["source"]: h for h in out["health"]}
    assert len(out["listings"]) == 1 and health["site-c"]["outcome"] == fetch.NOT_CONFIGURED


def test_a_429_on_a_listing_page_stops_the_source():      # 3
    fake = Fake(fail={"a": SourceError(fetch.HTTP_ERROR, "HTTP 429", status=429)})
    out = run(fake)
    assert fake.detailed == ["a"]
    assert out["health"][0]["outcome"] == fetch.HTTP_ERROR and "429" in out["health"][0]["detail"]


def test_three_failed_listing_pages_in_a_row_stop_the_source_and_it_is_not_ok():      # 3
    fake = Fake("abcdef", fail={i: SourceError(fetch.PARSE_ERROR, "no record") for i in "abcdef"})
    out = run(fake)
    h = out["health"][0]
    assert fake.detailed == ["a", "b", "c"]
    assert (h["outcome"], h["parse_failures"]) == (fetch.PARSE_ERROR, 3) and "no record" in h["detail"]


def test_a_listing_read_and_found_out_of_scope_is_named_so_it_is_not_read_again():      # 4
    fake = Fake("a", bedrooms=1)                     # the scope wants 2 or more; the row does not say
    out = run(fake)
    assert out["listings"] == [] and list(out["out_of_scope"]) == ["fake:a"]
    again = Fake("a", bedrooms=1)
    run(again, known=out["out_of_scope"])
    assert again.detailed == []


def test_a_known_file_that_is_not_an_object_is_a_config_problem(tmp_path, monkeypatch):
    import house.__main__ as cli
    known = tmp_path / "known.json"
    known.write_text("[1, 2]")
    code = cli.main(["collect", "--config", "config/search.example.toml", "--out", str(tmp_path / "o.json"),
                     "--known", str(known)])
    assert code == 2


def test_a_listing_page_that_says_the_ad_is_not_there_is_not_a_failure_of_the_source():
    # A search can still list an ad its portal has taken off: its page says so (an offline page, a
    # redirect to a search, 404). That is the ad, not the source: three in a row must not stop it.
    fake = Fake("abcd", fail={"a": SourceError(fetch.GONE, "offline page"), "b": SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404),
                              "c": SourceError(fetch.HTTP_ERROR, "HTTP 410", status=410)})
    out = run(fake)
    h = out["health"][0]
    assert fake.detailed == ["a", "b", "c", "d"] and (h["outcome"], h["parse_failures"]) == ("ok", 0)
    assert [l["key"] for l in out["listings"]] == ["fake:d"]


def test_a_source_opens_no_further_ad_once_its_time_is_up():
    fake, now = Fake("abcd"), [0.0]
    read = fake.detail

    def slow(stub, get):
        now[0] += 25 * 60
        return read(stub, get)
    fake.detail = slow
    out = run(fake, clock=lambda: now[0])
    assert fake.detailed == ["a", "b"], "the third would start 50 minutes in"
    assert out["health"][0]["detail"] == "2 deferred" and out["health"][0]["outcome"] == "ok"
    assert set(out["row_hashes"]) == {"fake:a", "fake:b"}, "the others are read by the next run"


def test_a_search_that_took_all_the_time_still_opens_some_ads():
    fake, now = Fake("abcd"), [0.0]
    search, read = fake.search, fake.detail

    def wide(cfg, get):
        now[0] += 60 * 60
        return search(cfg, get)

    def slow(stub, get):
        now[0] += 6 * 60
        return read(stub, get)
    fake.search, fake.detail = wide, slow
    run(fake, clock=lambda: now[0])
    assert fake.detailed == ["a", "b"], "ten minutes of them, and not none in every run"
