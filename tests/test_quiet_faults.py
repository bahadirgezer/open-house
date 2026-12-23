"""A source that answered and lost homes with nothing said: what a run can tell by itself, in one run. What only
several runs show is the site's (site/worker/faults.ts), which alarms on what this puts in a source's health."""

import dataclasses

import pytest

from house import fetch, gone
from house.collect import collect
from house.config import Area, load
from house.listing import Listing
from house.sources.base import SourceError, Stub

CFG = dataclasses.replace(load("config/search.example.toml"), sources=("fake",))


class Portal:
    """A source of `n` rows; `row` is what each says, `gone` how many of its ads' pages say the ad is gone."""

    COUNTS = True

    def __init__(self, n=60, row=None, gone=0, covered=None):
        self.n, self.row, self.gone, self.covered = n, {"postcode": "2800", "price": 100, "type": "house"} if row is None else row, gone, covered

    def search(self, cfg, get):
        get.covered |= gone.cells(cfg) if self.covered is None else self.covered
        return [Stub("fake", str(i), f"https://fake/{i}", dict(self.row)) for i in range(self.n)]

    def detail(self, stub, get):
        if int(stub.source_id) < self.gone:
            raise SourceError(fetch.GONE, "the page says the ad is not available any more")
        return Listing("fake", stub.source_id, stub.url, "full", price=100, postcode="2800", type="house")


def run(portal, cfg=CFG, **kw):
    out = collect(cfg, None, {}, sources={"fake": portal}, sleep=lambda s: None, **kw)
    return out, out["health"][0]


# ---------------------------------------------------------------- a fact no row states

@pytest.mark.parametrize("field", ["price", "postcode"])
def test_a_fact_that_no_row_states_is_a_page_that_changed(field):
    # Without prices on the rows, a price drop can pass unnoticed even when the source reports success.
    row = {k: v for k, v in Portal().row.items() if k != field}
    out, health = run(Portal(row=row))
    assert health["outcome"] == fetch.PARSE_ERROR
    assert health["detail"] == f"none of the 60 rows of its searches states its {field}"
    assert len(out["listings"]) == 60, "what it did read is still kept"


def test_the_page_that_was_misread_is_kept_for_whoever_mends_the_reader():
    portal = Portal(row={"postcode": "2800"})
    search = portal.search

    def asked(cfg, get):
        get.last = ("https://fake/search?page=2", "<html>another shape</html>")
        return search(cfg, get)
    portal.search = asked

    [page] = run(portal)[0]["pages"]

    assert (page["url"], page["outcome"]) == ("https://fake/search?page=2", fetch.PARSE_ERROR)
    assert page["detail"] == "none of the 60 rows of its searches states its price"


def test_a_few_rows_without_a_price_say_nothing():
    assert run(Portal(n=8, row={"postcode": "2800"}))[1]["outcome"] == "ok"


def test_twenty_five_rows_without_a_price_are_enough_to_say():
    assert run(Portal(n=25, row={"postcode": "2800", "type": "house"}))[1]["outcome"] == fetch.PARSE_ERROR


def test_a_price_on_fewer_than_half_the_rows_is_a_page_half_changed():
    portal = Portal()
    portal.search = lambda cfg, get: [Stub("fake", str(i), f"https://fake/{i}", {"postcode": "2800", **({"price": 100} if i % 5 < 2 else {})})
                                      for i in range(60)] if get.covered.update(gone.cells(cfg)) is None else []
    portal.detail = lambda stub, get: Listing("fake", stub.source_id, stub.url, "full", price=100, postcode="2800")
    _, health = run(portal)
    assert health["outcome"] == fetch.PARSE_ERROR
    assert health["detail"] == "24 of the 60 rows of its searches state a price, fewer than half"


# ---------------------------------------------------------------- rows our own filter drops

@pytest.mark.parametrize("field, value", [("postcode", 2800), ("type", "single_family")])   # a number, where the search asks for "2800"
def test_rows_of_no_postcode_or_type_the_search_asks_for_are_misread(field, value):
    out, health = run(Portal(row={**Portal().row, field: value}))
    assert health["outcome"] == fetch.PARSE_ERROR and out["listings"] == []
    assert health["detail"] == f"none of the 60 rows of its searches has a {field} they asked for"


def test_a_few_odd_postcodes_among_rows_that_state_none_prove_nothing():
    portal = Portal()
    portal.search = lambda cfg, get: [Stub("fake", str(i), f"https://fake/{i}", {"price": 100, **({"postcode": "9999"} if i < 5 else {})})
                                      for i in range(60)] if get.covered.update(gone.cells(cfg)) is None else []
    assert run(portal)[1]["outcome"] == "ok"


def test_rows_all_above_the_searchs_price_are_only_dear():
    assert run(Portal(row={**Portal().row, "price": 9_000_000}))[1]["outcome"] == "ok"


def test_a_source_that_searches_round_a_point_may_return_no_home_inside_the_search():
    portal = Portal(row={**Portal().row, "postcode": "9999"})   # a circle on the map, not the search's postcodes
    portal.COUNTS = False
    assert run(portal)[1]["outcome"] == "ok"


# ---------------------------------------------------------------- ads our own filter drops

def outside(portal, **wrong):
    """The portal's ads, each outside the search by its own page for `wrong`."""
    portal.detail = lambda stub, get: Listing("fake", stub.source_id, stub.url, "full", **{**stub.row, **wrong})
    return portal


ROW = {"postcode": "2800", "price": 100, "type": "house", "bedrooms": 3}


@pytest.mark.parametrize("wrong", [{"postcode": "B-2800"}, {"price": 9_000_000}, {"type": "single_family"}, {"bedrooms": 0}])
def test_new_ads_outside_the_search_by_their_own_pages_and_inside_it_by_their_rows_are_misread(wrong):
    out, health = run(outside(Portal(n=10, row=ROW), **wrong))
    assert health["outcome"] == fetch.PARSE_ERROR and out["listings"] == []
    assert health["detail"] == "10 of the 10 new ads it read are outside the search by their own pages, though their rows were inside it"
    assert out["out_of_scope"] == {}, "or they are never read again, once the reader is mended"


def test_a_few_such_ads_are_left_out_as_ever_and_counted_for_the_site_which_sees_more_runs():
    out, health = run(outside(Portal(n=8, row=ROW), price=9_000_000))   # one new building, dearer than its rows said
    assert health["outcome"] == "ok" and len(out["out_of_scope"]) == 8, "remembered, or they are read again for ever"
    assert health["fill"]["as_listed"] == 0
    assert run(Portal(n=8))[1]["fill"]["as_listed"] == 1


def test_ads_the_site_holds_that_rose_above_the_searchs_price_are_no_sign_of_a_page():
    portal = outside(Portal(n=12, row=ROW), price=9_000_000)   # the site keeps no mark on an ad it holds: they come back every run
    out = collect(CFG, None, {f"fake:{i}": "0" * 16 for i in range(12)}, sources={"fake": portal}, sleep=lambda s: None)
    assert (out["health"][0]["outcome"], out["health"][0]["fill"]["as_listed"]) == ("ok", 1)


def test_no_bedroom_is_not_a_number_of_bedrooms_stated():
    out, health = run(outside(Portal(n=8), bedrooms=0))   # one site's rows state none, so only its ads' pages can show it
    assert health["fill"]["bedrooms"] == 0


def fill(**facts):
    return run(outside(Portal(n=8), **facts))[1]["fill"]


def test_a_dash_is_no_text_and_the_year_and_the_condition_are_counted_too():
    # A placeholder can make a missing description look like a field the reader found.
    said = "Ruime woning met tuin, vlak bij het station."
    assert [fill(description=t)["description"] for t in (None, "-", "Bel ons voor meer inlichtingen.", said)] == [0, 0, 0, 1]
    assert [fill(build_year=y, condition=c)[f] for y, c in ((1974, "GOOD"), (None, None)) for f in ("build_year", "condition")] == [1, 1, 0, 0]


@pytest.mark.parametrize("kind, floor, share", [("apartment", 3, 1), ("apartment", 0, 1), ("apartment", None, 0), ("house", None, 1)])
def test_the_floor_that_is_missing_is_a_flats_and_the_ground_is_one(kind, floor, share):
    assert fill(type=kind, floor=floor)["floor"] == share


def test_an_ad_left_out_for_what_its_row_did_not_say_is_left_out_as_ever():
    portal = Portal(n=12)   # Only the detail page gives the bedroom count, so the search row alone cannot rule the ad out.
    portal.detail = lambda stub, get: Listing("fake", stub.source_id, stub.url, "full", price=100, postcode="2800", type="house", bedrooms=1)
    out, health = run(portal)
    assert health["outcome"] == "ok" and len(out["out_of_scope"]) == 12


@pytest.mark.parametrize("n, dear, misread", [(9, 9, False), (12, 8, False), (12, 9, True)])
def test_a_few_ads_that_differ_from_their_rows_are_ads_that_changed(n, dear, misread):
    portal = Portal(n=n)
    portal.detail = lambda stub, get: Listing("fake", stub.source_id, stub.url, "full", postcode="2800", type="house", price=9_000_000 if int(stub.source_id) < dear else 100)
    out, health = run(portal)
    assert (health["outcome"] == fetch.PARSE_ERROR) is misread
    assert len(out["out_of_scope"]) == (0 if misread else dear)


def test_a_price_of_nothing_is_no_price():
    portal = Portal(n=1)
    portal.detail = lambda stub, get: Listing("fake", stub.source_id, stub.url, "full", postcode="2800", type="house", price=0)
    out, health = run(portal)
    assert out["listings"][0]["price"] is None and health["fill"]["price"] == 0


# ---------------------------------------------------------------- ads that all look gone

def test_new_ads_whose_pages_nearly_all_say_they_are_gone_are_misread():
    out, health = run(Portal(n=12, gone=9))
    assert health["outcome"] == fetch.PARSE_ERROR and len(out["listings"]) == 3
    assert health["detail"] == "9 of the 12 ads it opened are gone by their own pages, though its searches had just returned them"


def test_ads_taken_off_that_the_search_still_shows_are_no_fault():
    assert run(Portal(n=12, gone=8))[1]["outcome"] == "ok"
    assert run(Portal(n=6, gone=5))[1]["outcome"] == "ok", "five it shows run after run, and a new one"


class Known(Portal):
    """`n` ads read before and unchanged, `new` ones besides; the pages of `offline` say the ad is gone."""

    def __init__(self, n=20, new=0, offline=()):
        super().__init__(n=n + new)
        self.known = {f"fake:{i}": Stub("fake", str(i), "", dict(self.row)).row_hash() for i in range(n)}
        self.offline, self.opened = set(offline), []

    def detail(self, stub, get):
        self.opened.append(stub.source_id)
        if stub.source_id in self.offline or "every" in self.offline:
            raise SourceError(fetch.GONE, "offline")
        return Listing("fake", stub.source_id, stub.url, "full", price=100, postcode="2800", type="house")


HELD = [{"key": "fake:old", "source": "fake", "url": "https://fake/old", "postcode": "2800", "type": "house", "price": 100, "missed_runs": 5, "gone": 0}]


def looked(portal, held=HELD):
    out = collect(CFG, None, portal.known, sources={"fake": portal}, sleep=lambda s: None, held=held)
    return out, out["health"][0]


@pytest.mark.parametrize("new", [0, 1, 12])
def test_when_an_ad_known_to_be_for_sale_looks_gone_too_the_pages_changed_and_no_home_goes(new):
    portal = Known(new=new, offline=("every",))   # the text of an ad taken off, on every page: 30 live homes a run would go
    out, health = looked(portal)
    assert out["gone"] == {} and health["gone"] == 0
    assert "fake:old" not in out["missed"], "nor counted: it is looked at once the pages are read again"
    assert health["outcome"] == fetch.PARSE_ERROR
    assert "every ad it opened is gone by its own page, 3 it knew among them" in health["detail"]
    assert portal.opened[-3:] == ["0", "1", "2"]


def test_a_sold_ad_it_knows_that_the_search_still_shows_is_not_taken_for_the_pages():
    portal = Known(offline=("0", "1", "old"))
    out, health = looked(portal)
    assert health["outcome"] == "ok" and out["gone"] == {"fake:old": gone.MISSING} and portal.opened == ["old", "0", "1", "2"]


def test_an_ad_taken_off_that_the_search_still_shows_stops_no_look_at_the_others():
    portal = Known(new=1, offline=("20", "old"))   # the one new ad is gone; the ones it knows are there
    out, health = looked(portal)
    assert health["outcome"] == "ok" and out["gone"] == {"fake:old": gone.MISSING}
    assert portal.opened == ["20", "0", "old"], "one it knows is opened, once, before a page that says gone is believed"


def test_a_page_read_this_run_is_proof_enough_and_no_other_is_opened():
    portal = Known(new=2, offline=("old",))
    assert looked(portal)[0]["gone"] == {"fake:old": gone.MISSING} and portal.opened == ["20", "21", "old"]
    quiet = Known()
    assert looked(quiet, held=[])[1]["outcome"] == "ok" and quiet.opened == [], "and none at all when there is nothing to decide"


def test_a_source_that_then_refuses_a_page_is_refused_not_misread():
    portal = Portal(n=12, gone=9)
    read = portal.detail

    def detail(stub, get):
        if stub.source_id == "11":
            raise SourceError(fetch.FORBIDDEN, "HTTP 403", 403)
        return read(stub, get)
    portal.detail = detail
    _, health = run(portal)
    assert (health["outcome"], health["detail"]) == (fetch.FORBIDDEN, "HTTP 403")


def test_an_ad_the_site_holds_that_is_gone_is_marked_so_when_the_new_ones_are_there():
    portal = Portal(n=12)
    read = portal.detail

    def detail(stub, get):
        if stub.source_id == "old":
            raise SourceError(fetch.GONE, "offline")
        return read(stub, get)
    portal.detail = detail
    assert run(portal, held=HELD)[0]["gone"] == {"fake:old": gone.MISSING}


def test_what_an_ad_page_says_is_added_to_what_the_searches_said():
    portal = Portal(n=3)
    search = portal.search

    def said(cfg, get):
        get.health.detail = "left out 3 new-build projects"
        return search(cfg, get)
    portal.search = said
    read, bad = portal.detail, lambda stub, get: (_ for _ in ()).throw(SourceError(fetch.PARSE_ERROR, "no record"))
    portal.detail = bad
    assert run(portal)[1]["detail"] == "left out 3 new-build projects; 3 listing pages in a row failed: no record"
    portal.detail = lambda stub, get: (bad if stub.source_id == "1" else read)(stub, get)
    assert run(portal)[1]["detail"] == "left out 3 new-build projects; no record", "one page alone"


# ---------------------------------------------------------------- the parts not read to the end, by name

def test_health_names_the_parts_of_the_search_not_read_to_the_end():
    _, health = run(Portal(covered={"2800:house"}))
    areas = {a.postcode for a in CFG.areas}
    named = health["detail"].removeprefix("not read to the end: ")
    assert health["outcome"] == "ok"
    assert named.split(", ")[0] == f"{min(areas)} apartment" and "2800 house" not in named
    assert run(Portal(covered={f"{pc}:{kind}" for pc in areas for kind in CFG.types}))[1]["detail"] == ""


def test_many_parts_are_named_up_to_thirty_and_counted():
    cfg = dataclasses.replace(CFG, areas=tuple(Area(str(8900 + i), "elsewhere") for i in range(40)) + (Area("2800", "mechelen"),))
    _, health = run(Portal(covered={"2800:house", "2800:apartment"}), cfg)
    assert health["detail"].startswith("not read to the end: 8900 apartment, 8900 house, 8901 apartment")
    assert health["detail"].endswith("8914 house and 50 more") and health["detail"].count(",") == 29


def test_a_source_that_counts_nothing_names_no_part():
    portal = Portal(covered=set())
    portal.COUNTS = False
    assert run(portal)[1]["detail"] == ""
