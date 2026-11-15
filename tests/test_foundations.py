"""What the run and the site need from collect: what of an ad changed, how a source answered, the page that could not be read."""

import base64
import dataclasses
import gzip
import json
import threading

from house import fetch
from house.collect import collect
from house.listing import FILL_FIELDS, Listing, material
from house.sources.base import SourceError, Stub
from tests.fx import FakeTransport
from tests.test_collect import CFG, Fake, run

# ---------------------------------------------------------------- what changed enough to judge again

AD = ("Charming house near the ring. Three bedrooms and a garage. The garden faces south. "
      "EPC label B. New roof in 2019. Close to schools and shops. Visits on appointment. Call us today.")


def listing(**over) -> Listing:
    base = dict(source="site-a", source_id="1", url="u", detail="full", price=495000,
                description=AD, photos=[f"https://img/{i}.jpg" for i in range(20)])
    return Listing(**{**base, **over})


def changed(**over) -> list[str]:
    return material(listing().fingerprint(), listing(**over).fingerprint())


def test_a_price_or_status_change_is_always_material():
    assert changed(price=494000) == ["price"]
    assert changed(status="under_option") == ["status"]
    assert changed(price=480000, status="under_option") == ["price", "status"]


def test_a_fixed_typo_or_a_reshuffled_photo_is_not_a_change():
    assert changed() == []
    assert changed(description=AD.replace("Charming", "Charmming")) == []          # one sentence of eight
    assert changed(description=AD.replace(". ", ".\n").upper()) == []               # layout and case only
    assert changed(photos=list(reversed(listing().photos))) == []
    assert changed(photos=[p + "?v=2" for p in listing().photos]) == []             # the CDN renamed them
    assert changed(photos=listing().photos + ["https://img/extra.jpg"]) == []       # one more of twenty
    assert changed(modified="2026-11-16", bedrooms=4) == [], "only what the ad says or shows counts"


def test_a_rewritten_ad_or_a_new_set_of_photos_is_a_change():
    rewritten = "Renovated in 2024. " + ". ".join(AD.split(". ")[:5]) + ". Heat pump installed. Sold with tenant."
    assert changed(description=rewritten) == ["description"]
    assert changed(description=None) == ["description"]
    assert changed(photos=listing().photos[:10]) == ["photos"]                      # half of them gone
    assert material(listing(photos=[]).fingerprint(), listing(photos=["a"]).fingerprint()) == ["photos"], \
        "the first photo of a home that had none"


def test_a_fingerprint_that_cannot_be_read_counts_as_changed():
    assert material("0123456789abcdef", listing().fingerprint()) == ["price", "status", "photos", "description"]
    thin = Listing(source="site-e", source_id="K1", url="u", detail="mail")
    assert material(thin.fingerprint(), thin.fingerprint()) == []


# ---------------------------------------------------------------- how a source answered

class Rich(Fake):
    """Like Fake, but each listing states only the fields `given` names for its id."""

    def __init__(self, ids, given, **kw):
        super().__init__(ids, **kw)
        self.given = given

    def detail(self, stub, get):
        super().detail(stub, get)
        full = dict(price=100, postcode=self.postcode, bedrooms=3, living_m2=120, epc_label="B", lat=50.8,
                    photos=["a"], description="d")
        return Listing("fake", stub.source_id, stub.url, "full",
                       **{k: v for k, v in full.items() if k in self.given.get(stub.source_id, full)})


def test_health_says_how_many_rows_were_seen_and_read_and_how_full_they_were():
    fake = Rich("abcd", {"a": ("price", "postcode"), "b": ("price", "postcode", "epc_label", "photos")})
    known = {"fake:d": fake.search(CFG, None)[3].row_hash()}                        # d is unchanged: not read
    health = run(fake, known)["health"][0]
    assert (health["seen"], health["read"], health["results"]) == (4, 3, 4)
    assert set(health["fill"]) == {*FILL_FIELDS, "as_listed"}
    assert health["fill"]["price"] == 1 and health["fill"]["epc_label"] == 0.67 and health["fill"]["lat"] == 0.33


def test_a_listing_read_and_found_out_of_scope_still_counts_toward_the_fill():
    health = run(Fake(bedrooms=1))["health"][0]                                     # the scope wants two bedrooms
    assert (health["read"], health["fill"]["bedrooms"]) == (3, 1)


def test_a_source_that_reads_nothing_has_no_fill_to_report():
    health = run(Fake(search_error=SourceError(fetch.CHALLENGE, "Cloudflare")))["health"][0]
    assert (health["seen"], health["read"], health["fill"]) == (0, 0, {})


# ---------------------------------------------------------------- the page a parser could not read

class Fetching(Fake):
    """Like Fake, but its detail really fetches the page, then fails on the ids in `fail`."""

    def detail(self, stub, get):
        get(stub.url)
        return super().detail(stub, get)


def test_the_first_page_a_parser_could_not_read_goes_out_with_the_run():
    pages = ["<html>a</html>", "<html>b is broken</html>", "<html>c is broken too</html>"]
    fake = Fetching(fail={"b": SourceError(fetch.PARSE_ERROR, "no record"), "c": ValueError("boom")})
    out = collect(CFG, FakeTransport(pages), {}, sources={"fake": fake}, sleep=lambda s: None)
    assert len(out["pages"]) == 1, "one per source per run: the first"
    page = out["pages"][0]
    assert (page["source"], page["url"], page["outcome"], page["detail"]) == ("fake", "https://fake/b", fetch.PARSE_ERROR, "no record")
    assert gzip.decompress(base64.b64decode(page["body"])).decode() == "<html>b is broken</html>"


def test_a_search_page_that_could_not_be_read_goes_out_too():
    class BadSearch(Fake):
        def search(self, cfg, get):
            get("https://fake/search")
            raise SourceError(fetch.PARSE_ERROR, "the search did not return its JSON")

    out = collect(CFG, FakeTransport(["<html>not json</html>"]), {}, sources={"fake": BadSearch()}, sleep=lambda s: None)
    assert [(p["url"], p["outcome"]) for p in out["pages"]] == [("https://fake/search", fetch.PARSE_ERROR)]


def test_a_refusal_or_a_missing_page_is_not_a_page_to_keep():
    for outcome, status in ((fetch.CHALLENGE, 403), (fetch.HTTP_ERROR, 404)):
        bad = fetch.FetchResult("https://fake/b", "direct", outcome, status, "not a listing", "<html>no</html>")
        out = collect(CFG, FakeTransport(["<html>a</html>", bad, "<html>c</html>"]), {}, sources={"fake": Fetching()},
                      sleep=lambda s: None)
        assert out["listings"][0]["key"] == "fake:a"
        assert out["pages"] == [], f"{outcome}: neither that answer nor the good page before it"


# ---------------------------------------------------------------- every source at its own pace

def test_sources_are_read_at_the_same_time_and_reported_in_order(tmp_path):
    both_in = threading.Barrier(2, timeout=5)

    class Meets(Fake):
        def search(self, cfg, get):
            both_in.wait()          # passes only if the other source is searching at the same moment
            return super().search(cfg, get)

    cfg = dataclasses.replace(CFG, sources=("one", "two"))
    status = tmp_path / "status.json"
    out = collect(cfg, None, {}, sources={"one": Meets("ab"), "two": Meets("c")}, sleep=lambda s: None, status_path=status)
    assert [h["source"] for h in out["health"]] == ["one", "two"]
    assert [l["key"] for l in out["listings"]] == ["fake:a", "fake:b", "fake:c"]
    assert json.loads(status.read_text()) == {
        "started": out["started"], "finished": out["finished"],
        "sources": {"one": {"state": "done", "outcome": "ok", "read": 2}, "two": {"state": "done", "outcome": "ok", "read": 1}}}


def test_the_status_file_shows_a_source_still_running(tmp_path):
    status = tmp_path / "status.json"
    seen_while_running = {}

    class Peeks(Fake):
        def detail(self, stub, get):
            seen_while_running.update(json.loads(status.read_text()))
            return super().detail(stub, get)

    collect(CFG, None, {}, sources={"fake": Peeks("a")}, sleep=lambda s: None, status_path=status)
    assert seen_while_running["finished"] is None
    assert seen_while_running["sources"] == {"fake": {"state": "running"}}


def test_cli_takes_a_status_file(tmp_path, monkeypatch):
    import house.__main__ as cli
    for table in ("house.sources.SOURCES", "house.collect.SOURCES"):      # the names a search may ask for, and the readers it is read with
        monkeypatch.setattr(table, {"site-a": Fake("a")})
    cfg = tmp_path / "search.toml"
    cfg.write_text('sources = ["site-a"]\n[[areas]]\npostcode = "2800"\ntown = "mechelen"\n')
    out, status = tmp_path / "collect.json", tmp_path / "status.json"
    assert cli.main(["collect", "--config", str(cfg), "--out", str(out), "--status", str(status)]) == 0
    assert json.loads(status.read_text())["sources"]["site-a"]["state"] == "done"
    assert json.loads(out.read_text())["pages"] == []


# ---------------------------------------------------------------- a sentence added, and one reworded

def test_a_sentence_added_to_an_ad_is_a_change_and_a_sentence_reworded_is_not():
    assert changed(description=AD + " Verkocht onder opschortende voorwaarde.") == ["description"], \
        "one new sentence of nine can be the one that matters"
    assert changed(description=AD + " Open house on Saturday.") == ["description"]
    assert changed(description=AD.replace(" Visits on appointment.", "")) == [], "one sentence fewer says nothing new"
    assert changed(description=AD.replace("Close to schools and shops", "Near schools and shops")) == []


def test_a_reworded_sentence_that_now_says_sold_or_optioned_is_a_change():
    for words in ("Verkocht onder voorbehoud.", "Vendu sous réserve.", "Onder optie.", "Compromis signé."):
        assert changed(description=AD.replace("Visits on appointment.", words)) == ["description"], words
    already = AD.replace("Visits on appointment.", "Onder optie.")
    assert material(listing(description=already).fingerprint(),
                    listing(description=already.replace("Charming", "Lovely")).fingerprint()) == []
