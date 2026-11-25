"""Gone: absent from its source's results, then its own page says so, in the
same run. The count is made in one place (house/gone.py), during the collect, which reads the
pages; a run says nothing about a listing it could not have seen."""

import dataclasses
import json
import re
from pathlib import Path

import pytest

from house import fetch, gone
from house import collect as collect_module
from house.collect import collect
from house.config import load
from house.listing import Listing
from house.sources.base import SourceError, Stub
from tests.fx import Mailed

CFG = dataclasses.replace(load("config/search.example.toml"), sources=("fake",))   # 2000, 2800 and 2801, up to 510k, 2+ bedrooms
ALL = {"2800:house", "2800:apartment", "2801:house", "2801:apartment"}


class Portal:
    """A source whose search returns `ids` (houses in 2800) and reads `covered` to the end; its listing
    pages say what `pages` maps an id to: a status, or the error reading it raises."""

    def __init__(self, ids="ab", covered=ALL, pages=None, search_error=None, free=False):
        self.ids, self.covered, self.pages, self.search_error = ids, set(covered), pages or {}, search_error
        self.read = []
        if free:
            self.FREE_DETAIL = True

    def search(self, cfg, get):
        if self.search_error:
            raise self.search_error
        get.covered |= self.covered
        return [Stub("fake", i, f"https://fake/{i}", {"postcode": "2800", "price": 280000, "type": "house"}) for i in self.ids]

    def detail(self, stub, get):
        self.read.append(stub.source_id)
        said = self.pages.get(stub.source_id, "for_sale")
        if isinstance(said, Exception):
            raise said
        return Listing("fake", stub.source_id, stub.url, "full", price=280000, postcode="2800", type="house",
                       bedrooms=3, status=said)


def held(source_id, missed=0, is_gone=False, **facts):
    row = {"key": f"fake:{source_id}", "source": "fake", "url": f"https://fake/{source_id}", "missed_runs": missed,
           "gone": is_gone, "postcode": "2800", "type": "house", "price": 280000, "bedrooms": 3}
    row.update(facts)
    return row


def run(portal, rows, known=None, cfg=CFG, **kw):
    return collect(cfg, None, known or {}, sources={"fake": portal}, held=rows, sleep=lambda s: None, **kw)


def row_hash(source_id):
    return Stub("fake", source_id, f"https://fake/{source_id}", {"postcode": "2800", "price": 280000, "type": "house"}).row_hash()


KNOWN = {f"fake:{i}": row_hash(i) for i in "abc"}     # their search rows are unchanged: their pages are not read


# ---------------------------------------------------------------- the count

CANNOT_SAY = {i: SourceError(fetch.PARSE_ERROR, "no record") for i in "xyz"}      # their pages say neither that they went nor that they are there


def test_a_listing_absent_from_a_search_read_to_the_end_counts_one_more_missed_run():
    out = run(Portal("a", pages=CANNOT_SAY), [held("a"), held("x"), held("y", missed=1)])
    assert out["missed"] == {"fake:x": 1, "fake:y": 2}
    assert out["health"][0]["missed"] == 2


def test_a_listing_its_search_returned_is_back_to_zero():
    portal = Portal("ab")
    out = run(portal, [held("a", missed=2), held("b")], known=KNOWN)
    assert portal.read == [] and out["missed"] == {"fake:a": 0}      # b was at 0: nothing to send


def test_a_listing_read_in_full_this_run_is_sent_whole_not_as_a_count():
    out = run(Portal("a"), [held("a", missed=2)])
    assert out["missed"] == {} and [l["key"] for l in out["listings"]] == ["fake:a"]


def test_a_listing_left_unread_by_max_details_was_still_returned_by_its_search():
    portal = Portal("abc")
    out = run(portal, [held("c", missed=1)], max_details=1)
    assert portal.read == ["a"] and out["missed"] == {"fake:c": 0}


def test_a_search_cut_short_counts_no_listing_missed():
    """A reader stops at so many pages: a listing in a part of the search that was not read to the end may
    simply be on the next page."""
    out = run(Portal("a", covered=set()), [held("x"), held("y", missed=2)])
    assert out["missed"] == {} and out["gone"] == {}
    assert out["health"][0]["missed"] == 0 and out["health"][0]["covered"] == 0


def test_only_the_parts_read_to_the_end_count():
    portal = Portal("a", covered={"2800:house", "2800:apartment"}, pages=CANNOT_SAY)      # 2801 stopped at the cap
    out = run(portal, [held("x"), held("y", postcode="2801"), held("z", type="apartment")])
    assert out["missed"] == {"fake:x": 1, "fake:z": 1}


def test_a_listing_of_no_known_type_counts_only_when_every_type_of_its_postcode_was_read():
    rows = [held("x", type=None)]
    assert run(Portal("a", covered={"2800:house"}, pages=CANNOT_SAY), rows)["missed"] == {}
    assert run(Portal("a", covered={"2800:house", "2800:apartment"}, pages=CANNOT_SAY), rows)["missed"] == {"fake:x": 1}


def test_a_listing_with_no_postcode_is_never_counted():
    assert run(Portal("a"), [held("x", postcode=None)])["missed"] == {}


def test_a_listing_outside_the_search_by_its_own_facts_is_not_expected_in_it():
    rows = [held("x", price=650000), held("y", postcode="1000"), held("z", bedrooms=1)]
    assert run(Portal("a"), rows)["missed"] == {}


@pytest.mark.parametrize("error", [SourceError(fetch.PARSE_ERROR, "no search data"),
                                   SourceError(fetch.CHALLENGE, "DataDome"), RuntimeError("a crash")])
def test_a_source_whose_search_failed_says_nothing_of_its_listings(error):
    out = run(Portal("a", search_error=error), [held("x"), held("y", missed=2)])
    assert out["missed"] == {} and out["gone"] == {}


def test_a_source_that_ended_other_than_ok_counts_no_miss_but_what_it_saw_stays_seen():
    broken = {i: SourceError(fetch.PARSE_ERROR, "no record") for i in "abc"}
    out = run(Portal("abc", pages=broken), [held("a", missed=1), held("x"), held("y", missed=2)])
    assert out["health"][0]["outcome"] == fetch.PARSE_ERROR
    assert out["missed"] == {"fake:a": 0}


def test_a_challenge_on_a_listing_page_counts_no_miss():
    out = run(Portal("ab", pages={"b": SourceError(fetch.CHALLENGE, "Cloudflare")}), [held("x"), held("y", missed=2)])
    assert out["health"][0]["outcome"] == fetch.CHALLENGE and out["missed"] == {} and out["gone"] == {}


def test_a_gone_listing_is_neither_counted_nor_read():
    portal = Portal("a")
    out = run(portal, [held("x", missed=5, is_gone=True)])
    assert out["missed"] == {} and portal.read == ["a"]


def test_listings_of_other_sources_are_left_to_their_own():
    rows = [held("x"), {**held("x"), "key": "other:x", "source": "other"}]
    assert run(Portal("a", pages=CANNOT_SAY), rows)["missed"] == {"fake:x": 1}


# ---------------------------------------------------------------- the page

def test_an_ad_its_search_still_returns_is_not_checked():
    portal = Portal("ax")
    out = run(portal, [held("x", missed=1)], known={**KNOWN, "fake:x": row_hash("x")})
    assert out["missed"] == {"fake:x": 0} and portal.read == [] and out["gone"] == {}


@pytest.mark.parametrize("page, because", [
    (SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404), "missing"),
    (SourceError(fetch.HTTP_ERROR, "HTTP 410", status=410), "missing"),
    (SourceError(fetch.GONE, "the ad's address opens a search"), "missing"),
    ("sold", "sold"),
])
def test_the_first_run_that_misses_it_reads_its_page_which_says_it_is_gone(page, because):
    """The ad's own page can confirm a sale or removal as soon as the search misses it."""
    portal = Portal("a", pages={"x": page})
    out = run(portal, [held("x")])
    assert portal.read == ["a", "x"]
    assert out["missed"] == {"fake:x": 1} and out["gone"] == {"fake:x": because}
    h = out["health"][0]
    assert (h["outcome"], h["checked"], h["gone"]) == ("ok", 1, 1)


def test_a_page_that_still_offers_the_ad_brings_it_back_and_is_read_as_a_listing():
    portal = Portal("a", pages={"x": "for_sale"})
    out = run(portal, [held("x", missed=4)])
    assert out["gone"] == {} and "fake:x" not in out["missed"]
    assert [l["key"] for l in out["listings"]] == ["fake:a", "fake:x"]       # sent whole: missed_runs 0


@pytest.mark.parametrize("label,kwh", [(None, None), ("E", None), ("A", 0), ("A+", 0)])
def test_a_plot_or_an_energy_use_of_0_is_one_nobody_filled_in_on_a_new_ad_and_on_one_read_again(label, kwh):
    class Zeros(Portal):
        def detail(self, stub, get):
            return dataclasses.replace(super().detail(stub, get), plot_m2=0, epc_kwh=0, epc_label=label)

    out = run(Zeros("a", pages={"x": "for_sale"}), [held("x", missed=4)])
    assert [(l["key"], l["plot_m2"], l["epc_kwh"]) for l in out["listings"]] == [("fake:a", None, kwh), ("fake:x", None, kwh)]


@pytest.mark.parametrize("page", [SourceError(fetch.PARSE_ERROR, "no listing data"), KeyError("zip"),
                                  SourceError(fetch.HTTP_ERROR, "HTTP 400", status=400)])
def test_a_page_that_cannot_say_leaves_it_for_the_next_run(page):
    out = run(Portal("a", pages={"x": page}), [held("x", missed=3)])
    assert out["missed"] == {"fake:x": 4} and out["gone"] == {} and out["health"][0]["outcome"] == "ok"


@pytest.mark.parametrize("page", [SourceError(fetch.CHALLENGE, "DataDome"), SourceError(fetch.HTTP_ERROR, "HTTP 429", status=429)])
def test_a_refusal_while_reading_pages_stops_the_source_and_what_the_pages_before_it_said_stands(page):
    """Discarding partial results would make every run check the same pages before the portal cuts it off."""
    portal = Portal("a", pages={"x": SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404), "y": page})
    out = run(portal, [held("x", missed=5), held("y", missed=4), held("z", missed=3), held("a", missed=1)], known=KNOWN)
    assert portal.read == ["x", "a", "y"], "a, which its search still shows, is opened before x is believed gone (test_quiet_faults.py)"
    assert out["health"][0]["outcome"] != "ok"
    assert out["gone"] == {"fake:x": "missing"} and out["missed"] == {"fake:a": 0, "fake:x": 6}, "y and z are not counted: the source ended in trouble"


@pytest.mark.parametrize("shown", ["a", "an"])
@pytest.mark.parametrize("refusal", [SourceError(fetch.CHALLENGE, "challenge"), SourceError(fetch.HTTP_ERROR, "slow down", 429)])
def test_a_refusal_on_a_known_ad_decides_nothing(shown, refusal):
    # Either the new ad n or the absent ad x is the first whose page says gone.
    pages = {"n": GONE_PAGE, "x": GONE_PAGE, "y": GONE_PAGE}
    rows = [held("x", missed=2), held("y")]
    portal = Portal(shown, pages={**pages, "a": refusal})
    out = run(portal, rows, known=KNOWN)
    assert portal.read == ["n" if "n" in shown else "x", "a"]
    assert out["health"][0]["outcome"] == refusal.outcome
    assert out["missed"] == out["gone"] == {}
    live = run(Portal(shown, pages=pages), rows, known=KNOWN)
    assert live["gone"] == {"fake:x": "missing", "fake:y": "missing"}


def test_a_known_ad_whose_page_always_breaks_does_not_stop_its_source():
    """It would come first in every quiet run, and no ad of that source would ever be found gone."""
    down = SourceError(fetch.HTTP_ERROR, "HTTP 500", 500)
    portal = Portal("ab", pages={"a": down, "x": GONE_PAGE})
    out = run(portal, [held("x", missed=2)], known=KNOWN)
    assert portal.read == ["x", "a", "b"]
    assert out["health"][0]["outcome"] == "ok" and out["gone"] == {"fake:x": "missing"}
    alone = run(Portal("a", pages={"a": down, "x": GONE_PAGE}), [held("x", missed=2)], known=KNOWN)
    assert alone["health"][0]["outcome"] == fetch.HTTP_ERROR and alone["gone"] == {}, "nobody could say, so nothing is decided"


def test_one_page_that_always_fails_never_keeps_the_others_from_going_and_three_in_a_row_stop_the_source():
    down, went = SourceError(fetch.HTTP_ERROR, "HTTP 500", status=500), SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404)
    out = run(Portal("a", pages={"x": down, "y": went, "z": went}), [held("x", missed=9), held("y"), held("z")])
    assert out["health"][0]["outcome"] == "ok" and out["gone"] == {"fake:y": "missing", "fake:z": "missing"}
    portal = Portal("a", pages={**dict.fromkeys("wxy", down), "z": went})
    out = run(portal, [held("w", missed=9), held("x", missed=8), held("y", missed=7), held("z")])
    assert portal.read == ["a", "w", "x", "y"] and out["health"][0]["outcome"] == fetch.HTTP_ERROR and out["gone"] == {}


# ---------------------------------------------------------------- one bad morning

def morning(absent, of=1200, missed=0, said=None, shown="a"):
    """A run in which `absent` of the `of` ads the site holds are in no search and their pages say they are not there."""
    rows = [held(f"n{i:04}", missed=missed) for i in range(absent)] + [held(f"s{i:04}", postcode="9999") for i in range(of - absent)]
    pages = {r["key"][5:]: said or SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404) for r in rows[:absent]}
    return run(Portal(shown, pages=pages), rows, known=KNOWN)


def test_a_portal_that_loses_many_ads_at_once_takes_none_of_them_off_the_lists_until_the_third_run():
    """A temporary fault can hide live ads from both a portal's search and its detail pages."""
    out = morning(61)
    assert out["gone"] == {} and set(out["missed"].values()) == {1} and len(out["missed"]) == 61
    assert out["health"][0]["outcome"] == "ok" and "61 ads gone at once" in out["health"][0]["detail"]
    assert out["health"][0]["gone"] == 61, "what their pages said: the search did not lose ads that are still for sale (site/worker/faults.ts)"
    assert len(morning(60)["gone"]) == 60, "5 % of the source's ads"
    assert len(morning(61, missed=2)["gone"]) == 61, "at the third run in a row it is no bad morning"
    assert len(morning(40, of=40)["gone"]) == 40 and morning(41, of=41)["gone"] == {}, "of a small source, 40"


def test_an_ad_whose_page_says_sold_goes_however_many_go():
    assert len(morning(61, said="sold")["gone"]) == 61, "a page that says so is no portal in trouble"


def test_pages_read_are_capped_and_the_longest_absent_go_first(monkeypatch):
    monkeypatch.setattr(gone, "MAX_CHECKS", 2)
    portal = Portal("", pages={i: SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404) for i in "pqrs"})
    out = run(portal, [held("p", missed=2), held("q", missed=6), held("r", missed=3), held("s", missed=9)])
    assert portal.read == ["s", "q"]
    assert out["gone"] == {"fake:s": "missing", "fake:q": "missing"}
    assert out["missed"] == {"fake:p": 3, "fake:q": 7, "fake:r": 4, "fake:s": 10}


def test_checks_end_in_time_for_the_run_and_the_rest_wait_for_the_next(monkeypatch):
    """A long search and many ads to read leave less time for the absent ones: the collect still ends before the run gives it up."""
    now = [0.0]
    portal = Portal("", pages={i: SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404) for i in "pqrs"})
    read = portal.detail

    def slow(stub, get):
        now[0] += collect_module.CHECKED_BY / 2 + 1
        return read(stub, get)
    portal.detail = slow
    out = run(portal, [held("p", missed=1), held("q", missed=5), held("r", missed=2), held("s", missed=4)], clock=lambda: now[0])
    assert portal.read == ["q", "s"] and set(out["gone"]) == {"fake:q", "fake:s"}
    assert out["missed"] == {"fake:p": 2, "fake:q": 6, "fake:r": 3, "fake:s": 5} and out["health"][0]["outcome"] == "ok"


# ---------------------------------------------------------------- under option, as the search row says it

class Says(Portal):
    """A portal whose search rows say which of its ads (`option`) are under option."""

    def __init__(self, ids, option="", **kw):
        super().__init__(ids, **kw)
        self.option = option

    def search(self, cfg, get):
        stubs = super().search(cfg, get)
        for s in stubs:
            if s.source_id in self.option:
                s.row["status"] = "under_option"
        return stubs


def test_an_ad_its_search_shows_under_option_is_said_so_though_its_page_waits():
    """Waiting for the detail page would leave a home under option listed for sale."""
    portal = Says("nx", option="x")
    out = run(portal, [held("x", status="for_sale")], known={"fake:x": row_hash("x")}, max_details=1)
    assert portal.read == ["n"], "the new ad is read, and x, whose row changed, waits"
    assert out["options"] == ["fake:x"] and "fake:x" not in out["row_hashes"], "its page is still owed"


def test_an_ad_read_this_run_speaks_for_itself_and_one_known_to_be_under_option_is_not_said_again():
    assert run(Says("x", option="x"), [held("x", status="for_sale")], known={"fake:x": row_hash("x")})["options"] == []
    assert run(Says("x", option="x"), [held("x", status="under_option")], known={"fake:x": row_hash("x")}, max_details=0)["options"] == []
    assert run(Says("x", option="x"), [held("x", status="for_sale", is_gone=True)], max_details=0)["options"] == []


def test_a_row_without_the_word_says_nothing_and_its_page_is_read_before_the_new_ads():
    """A mark that is not there may be a page that changed, so only the ad's own page puts it back for sale. A home that is for sale
    again is hidden until then: it goes first."""
    portal = Says("nx")
    under = Stub("fake", "x", "https://fake/x", {"postcode": "2800", "price": 280000, "type": "house", "status": "under_option"}).row_hash()
    out = run(portal, [held("x", status="under_option")], known={"fake:x": under}, max_details=1)
    assert portal.read == ["x"] and out["options"] == []
    assert [(l["key"], l["status"]) for l in out["listings"]] == [("fake:x", "for_sale")]


UNDER = Stub("fake", "x", "https://fake/x", {"postcode": "2800", "price": 280000, "type": "house", "status": "under_option"}).row_hash()


def test_an_option_that_fell_through_before_its_page_was_read_is_noticed_though_its_row_is_the_one_it_was():
    """The mark is stored and the page waits; the mark goes, and the row is again the one the page was last read at."""
    portal = Says("x")
    out = run(portal, [held("x", status="under_option")], known={"fake:x": row_hash("x")})
    assert portal.read == ["x"] and [(l["key"], l["status"]) for l in out["listings"]] == [("fake:x", "for_sale")]


def test_only_so_many_go_before_the_new_ads_the_longest_unread_first_and_the_rest_after_them(monkeypatch):
    """A portal that moves its mark takes it off every row at once: the new ads are still read, and each run reads others."""
    monkeypatch.setattr(collect_module, "BACK_FIRST", 1)
    portal = Says("nxyz")
    run(portal, [held(i, status="under_option", last_seen=at) for i, at in (("x", 30), ("y", 10), ("z", 20))], known={f"fake:{i}": row_hash(i) for i in "xyz"})
    assert portal.read == ["y", "n", "z", "x"]


class Sold(Portal):
    """Its rows say sold of `sold`, which it leaves in its search, and so do their pages."""

    def __init__(self, ids, sold):
        super().__init__(ids, pages=dict.fromkeys(sold, "sold"))
        self.sold = sold

    def search(self, cfg, get):
        return [dataclasses.replace(s, row={**s.row, **({"status": "sold"} if s.source_id in self.sold else {})}) for s in super().search(cfg, get)]


def test_an_ad_its_search_says_is_sold_has_its_page_read_before_the_new_ads():
    portal = Sold("nxa", sold="x")
    out = run(portal, [held("x", status="for_sale"), held("a", status="for_sale")], known={i: h for i, h in {**KNOWN, "fake:x": row_hash("x")}.items() if i != "fake:n"})
    assert portal.read == ["x", "n"] and [(l["key"], l["status"]) for l in out["listings"]] == [("fake:x", "sold"), ("fake:n", "for_sale")]


def test_a_home_already_sold_when_its_ad_is_first_seen_is_no_new_home():
    portal = Sold("nx", sold="x")
    out = run(portal, [])
    assert portal.read == ["n"] and [l["key"] for l in out["listings"]] == ["fake:n"] and out["health"][0]["outcome"] == "ok"
    portal = Sold("x", sold="x")
    run(portal, [], known={"fake:x": "old"}, skipped={"fake:x": None})
    assert portal.read == [], "nor one left out before"


def test_a_sold_home_the_site_holds_is_opened_though_its_row_was_never_kept():
    """An ad its search missed once is stored without a row: it was taken for a new one, passed over as sold, and stood for sale."""
    portal = Sold("x", sold="x")
    assert [l["status"] for l in run(portal, [held("x", status="for_sale")])["listings"]] == ["sold"]


def test_a_sale_that_falls_through_is_noticed_before_the_new_ads():
    portal = Sold("nx", sold="")
    run(portal, [held("x", status="sold")], known={"fake:x": "the row that said sold"})
    assert portal.read == ["x", "n"]


def test_a_sold_ad_whose_page_says_otherwise_is_not_read_in_every_run():
    portal = Sold("x", sold="x")
    marked = Stub("fake", "x", "https://fake/x", {"postcode": "2800", "price": 280000, "type": "house", "status": "sold"}).row_hash()
    run(portal, [held("x", status="under_option")], known={"fake:x": marked})
    assert portal.read == []


def test_a_sold_ad_whose_page_is_off_is_gone_and_many_are_no_portal_in_trouble():
    ids = "".join(chr(97 + n) for n in range(12))
    portal = Sold(ids + "z", sold=ids)
    portal.pages = dict.fromkeys(ids, SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404))
    out = run(portal, [held(i, status="for_sale") for i in ids + "z"], known={f"fake:{i}": row_hash(i) for i in ids + "z"})
    assert out["health"][0]["outcome"] == "ok" and out["gone"] == {f"fake:{i}": "missing" for i in ids} and {out["missed"][f"fake:{i}"] for i in ids} == {1}


def test_a_failed_check_withholds_a_sold_ads_absence_too():
    portal = Sold("ab", sold="b")
    portal.pages = {"a": SourceError(fetch.FORBIDDEN, "refused"), "b": GONE_PAGE, "x": GONE_PAGE}
    out = run(portal, [held("b", status="for_sale"), held("x", missed=2)], known=KNOWN)
    assert portal.read == ["b", "x", "a"]
    assert out["missed"] == out["gone"] == {}


def test_sold_ads_whose_pages_break_never_stop_the_source():
    """Opened first, one page that answers 500 ended a source at its first request, in every run."""
    down = SourceError(fetch.HTTP_ERROR, "HTTP 500", status=500)
    portal = Sold("nvwxy", sold="vwxy")
    portal.pages = dict.fromkeys("vwxy", down)
    out = run(portal, [held(i, status="for_sale") for i in "vwxy"], known={f"fake:{i}": row_hash(i) for i in "vwxy"})
    assert portal.read == ["v", "w", "x", "n"], "after three in a row the others wait, and the new ads say whether the portal is down"
    assert out["health"][0]["outcome"] == "ok" and [l["key"] for l in out["listings"]] == ["fake:n"] and "1 deferred" in out["health"][0]["detail"]
    portal = Sold("nmx", sold="x")
    portal.pages = dict.fromkeys("nmx", down)
    out = run(portal, [held("x", status="for_sale")], known={"fake:x": row_hash("x")})
    assert portal.read == ["x", "n"] and out["health"][0]["outcome"] == fetch.HTTP_ERROR


def test_a_refusal_while_reading_absent_ads_leaves_said_how_many_ads_wait():
    out = run(Portal("ab", pages={"x": SourceError(fetch.CHALLENGE, "DataDome")}), [held("x")], max_details=1)
    assert "1 deferred" in out["health"][0]["detail"] and "DataDome" in out["health"][0]["detail"]


def test_a_page_read_with_the_very_row_that_is_marked_has_spoken():
    """Its row keeps the mark of an option that ended, and its page says it is for sale."""
    out = run(Says("x", option="x"), [held("x", status="for_sale")], known={"fake:x": UNDER})
    assert out["options"] == []


def test_ads_first_in_line_whose_pages_cannot_be_read_never_stop_the_source():
    portal = Says("nxyz", pages=CANNOT_SAY)
    out = run(portal, [held(i, status="under_option") for i in "xyz"], known={f"fake:{i}": row_hash(i) for i in "xyz"})
    assert portal.read == ["x", "y", "z", "n"] and out["health"][0]["outcome"] == "ok"
    assert [l["key"] for l in out["listings"]] == ["fake:n"]


def test_an_option_is_said_only_of_an_ad_inside_the_search():
    """No run opens the page of one outside it, so nothing would ever take the mark off again."""
    portal = Says("x", option="x")
    cheap = dataclasses.replace(CFG, price_max=200000)
    assert run(portal, [held("x", status="for_sale", price=190000)], cfg=cheap)["options"] == []


def test_an_option_is_said_though_a_page_refused_after_its_search_was_read():
    out = run(Says("abx", option="x", pages={"a": SourceError(fetch.CHALLENGE, "DataDome")}), [held("x", status="for_sale")], known={"fake:x": row_hash("x")})
    assert out["health"][0]["outcome"] != "ok" and out["options"] == ["fake:x"]


def test_a_portal_that_marks_nearly_every_ad_changed_its_page_and_is_not_believed():
    """A redesign that marks every ad under option could empty the lists in one run."""
    many = [chr(97 + n) for n in range(25)]
    out = run(Says("".join(many), option="".join(many)), [held(i, status="for_sale") for i in many], known={f"fake:{i}": row_hash(i) for i in many}, max_details=0)
    assert out["options"] == [] and out["health"][0]["outcome"] == fetch.PARSE_ERROR and "25 of the 25 rows" in out["health"][0]["detail"]
    some = run(Says("".join(many), option="abcdefghijkl"),   # 12 of 25
               [held(i, status="for_sale") for i in many], known={f"fake:{i}": row_hash(i) for i in many}, max_details=0)
    assert len(some["options"]) == 12 and some["health"][0]["outcome"] == "ok"


def test_an_ad_under_option_that_its_search_missed_is_under_option_and_gone_only_at_the_third_run():
    """It is off the lists either way. A search is taken as whole at 95 % of its count, so one ad may be missed once: said gone,
    it would be back on the market in the next run."""
    page = {"x": "under_option"}
    out = run(Portal("a", pages=page), [held("x", status="for_sale")])
    assert out["health"][0]["gone"] == 1 and out["gone"] == {} and out["options"] == ["fake:x"] and out["missed"] == {"fake:x": 1} and [l["key"] for l in out["listings"]] == ["fake:a"]
    out = run(Portal("a", pages=page), [held("x", status="under_option", missed=1)])
    assert out["gone"] == {} and out["options"] == [] and out["missed"] == {"fake:x": 2}
    out = run(Portal("a", pages=page), [held("x", status="under_option", missed=2)])
    assert out["gone"] == {"fake:x": "under_option"} and out["missed"] == {"fake:x": 3}


def test_a_source_whose_pages_are_not_read_one_by_one_is_never_checked():
    portal = Portal("a", free=True)        # detail() builds the listing from its search row
    out = run(portal, [held("x", missed=2)])
    assert portal.read == ["a"] and out["gone"] == {} and out["missed"] == {"fake:x": 3}


def test_health_says_how_much_of_the_search_was_read_to_the_end():
    out = run(Portal("a", covered={"2800:house", "2800:apartment", "9999:house"}), [])
    h = out["health"][0]
    assert (h["cells"], h["covered"]) == (6, 2)          # three postcodes, two types; 9999 is not in the search


def test_a_source_read_by_mail_is_never_counted():
    cfg = dataclasses.replace(CFG, sources=("mailed",))
    rows = [{**held("x", missed=2), "key": "mailed:x", "source": "mailed"}]
    out = collect(cfg, None, {}, sources={"mailed": Mailed}, held=rows, mail_dir=None, sleep=lambda s: None)
    assert out["missed"] == {} and out["gone"] == {}


# ---------------------------------------------------------------- the ads no run can check
# A home drops out once all its other ads are gone, even if a mail or a search that says no number once listed it.

MARKED = 1_700_000_000_000      # when a run marked the home's other ad gone, ms


@pytest.fixture
def uncounted(monkeypatch):
    monkeypatch.setattr(gone, "UNCOUNTED", ("mailed", "silent"))


class Silent(Portal):
    """A site whose search says no number: it returns `ids`, and nothing says whether it read anything to the end."""

    def search(self, cfg, get):
        return [Stub("silent", i, f"https://silent/{i}", {"postcode": "2800", "price": 280000, "type": "house"}) for i in self.ids]


def at(home, row, source="fake", **more):
    row = {**row, "property_id": home, "seen_in_search": MARKED - 10, "last_seen": MARKED - 10, **more}
    return {**row, "source": source, "key": f"{source}:{row['key'].split(':', 1)[1]}"}


def went(rows, portal=None, mails=None, silent=None, cfg=CFG):
    """One collect of the fake portal, the mails and the silent site: what it says is gone, and the counts of those."""
    sources = ("fake", "mailed") + (("silent",) if silent is not None else ())
    out = collect(dataclasses.replace(cfg, sources=sources), None, {}, held=rows, mail_dir=mails, sleep=lambda s: None,
                  sources={"fake": portal or Portal("b"), "mailed": Mailed, "silent": silent})
    return {k: (why, out["missed"][k]) for k, why in out["gone"].items()}


@pytest.fixture
def mails(tmp_path, uncounted):
    """A mail folder read this run, whose one mail shows mailed:m."""
    (tmp_path / "m1.txt").write_text("m\n", encoding="utf-8")
    return tmp_path


def test_the_last_ad_a_run_can_check_takes_the_ones_it_cannot_with_it(mails):
    rows = [at("p1", held("x")), at("p1", held("z"), "mailed")]
    assert went(rows, Portal("b", pages={"x": SourceError(fetch.GONE, "")}), mails) == {"fake:x": ("missing", 1), "mailed:z": ("others", 1)}


def test_so_do_ads_that_went_in_a_run_before_this_one(mails):
    rows = [at("p1", held("x", missed=5, is_gone=True), last_seen=MARKED), at("p1", held("y", missed=4, is_gone=True), last_seen=MARKED - 5),
            at("p1", held("z"), "mailed")]
    assert went(rows, mails=mails) == {"mailed:z": ("others", 4)}      # the home has been absent for at least as many runs as the last of them


def test_an_ad_mailed_after_the_others_had_gone_keeps_its_home(mails):
    rows = [at("p1", held("x", missed=3, is_gone=True), last_seen=MARKED), at("p1", held("z"), "mailed", seen_in_search=MARKED + 1)]
    assert went(rows, mails=mails) == {}


def test_an_ad_a_mail_of_this_run_shows_keeps_its_home(mails):
    rows = [at("p1", held("x", missed=3, is_gone=True), last_seen=MARKED), at("p1", held("m"), "mailed")]
    assert went(rows, mails=mails) == {}


@pytest.mark.parametrize("other", [held("x"), held("x", missed=1), held("x", missed=7)])
def test_a_home_with_an_ad_still_on_its_portal_or_not_yet_said_gone_stays(mails, other):
    portal = Portal("b", pages={"x": SourceError(fetch.PARSE_ERROR, "")})      # its page cannot say
    assert went([at("p1", other), at("p1", held("z"), "mailed")], portal, mails) == {}


def test_an_ad_back_in_its_search_keeps_its_home(mails):
    rows = [at("p1", held("x", missed=3, is_gone=True), last_seen=MARKED), at("p1", held("z"), "mailed")]
    assert went(rows, Portal("x"), mails) == {}


def test_a_home_known_only_from_a_mail_stays(mails):
    assert went([at("p1", held("z"), "mailed"), at("p2", held("x", missed=3, is_gone=True), last_seen=MARKED)], mails=mails) == {}


def test_a_run_that_read_no_mail_takes_no_mailed_ad(uncounted):
    rows = [at("p1", held("x", missed=3, is_gone=True), last_seen=MARKED), at("p1", held("z"), "mailed")]
    assert went(rows, mails=None) == {}


def test_a_site_that_does_not_say_when_the_others_went_loses_nothing(mails):
    rows = [at("p1", held("x", missed=3, is_gone=True)), at("p1", held("z"), "mailed")]
    del rows[0]["last_seen"]
    assert went(rows, mails=mails) == {}


def test_an_ad_of_the_silent_site_goes_too_unless_its_search_shows_it_or_did_not_ask_there(mails):
    rows = [at("p1", held("x", missed=3, is_gone=True), last_seen=MARKED), at("p1", held("n"), "silent")]
    assert went(rows, mails=mails, silent=Silent("")) == {"silent:n": ("others", 3)}
    assert went(rows, mails=mails, silent=Silent("n")) == {}
    elsewhere = dataclasses.replace(CFG, areas=[a for a in CFG.areas if a.postcode != "2800"])
    assert went(rows, mails=mails, silent=Silent(""), cfg=elsewhere) == {}


def test_without_what_the_site_holds_nothing_is_counted():
    out = collect(CFG, None, {}, sources={"fake": Portal("a")}, sleep=lambda s: None)
    assert out["missed"] == {} and out["gone"] == {}


# ---------------------------------------------------------------- an ad stored without its postcode

class Linked(Portal):
    """A portal whose ads' own links carry the postcode (`https://fake/2800/x`) and whose pages hide it: its
    reader takes the link's, and the type from the search row."""

    @staticmethod
    def link_postcode(url):
        m = re.search(r"/(\d{4})/", url or "")
        return m.group(1) if m else None

    def detail(self, stub, get):
        return dataclasses.replace(super().detail(stub, get), postcode=self.link_postcode(stub.url) or "2800",
                                   type=stub.row.get("type"))


def lost(source_id, **facts):
    """An ad stored from a page that hid its address, before the reader took the postcode of its link: no postcode, though its link has one."""
    return held(source_id, postcode=None, url=f"https://fake/2800/{source_id}", **facts)


GONE_PAGE = SourceError(fetch.HTTP_ERROR, "HTTP 404", status=404)


def test_an_ad_stored_without_its_postcode_counts_by_the_one_in_its_link_and_its_page_decides_as_any_ads_does():
    out = run(Linked("a", pages={"x": GONE_PAGE}), [lost("x")], known=KNOWN)
    assert out["missed"] == {"fake:x": 1} and out["gone"] == {"fake:x": "missing"}


def test_one_whose_part_of_the_search_was_not_read_to_the_end_is_not_gone_by_its_page():
    out = run(Linked("a", covered=set(), pages={"x": GONE_PAGE}), [lost("x")], known=KNOWN)
    assert out["missed"] == {} and out["gone"] == {}, "the site takes no gone of an ad no run missed"


def test_an_ad_stored_without_its_postcode_is_read_again_and_keeps_the_one_in_its_link():
    portal = Linked("a", covered={"2800:apartment"})
    out = run(portal, [lost("x")], known=KNOWN)
    assert portal.read == ["x"], "its part of the search was not read to the end, so only this reads it"
    assert [(l["key"], l["postcode"]) for l in out["listings"]] == [("fake:x", "2800")]
    assert out["missed"] == {} and out["gone"] == {}
    assert out["health"][0]["checked"] == 0, "not a page read to see whether it is gone"


def test_an_ad_whose_link_names_no_postcode_either_is_neither_counted_nor_read():
    portal = Linked("a")
    out = run(portal, [held("x", postcode=None)], known=KNOWN)       # https://fake/x
    assert out["missed"] == {} and portal.read == []


def test_an_ad_read_this_run_is_not_read_again():
    portal = Linked("x")
    run(portal, [lost("x")])
    assert portal.read == ["x"]


def test_a_source_that_refused_a_page_this_run_is_asked_for_no_more():
    portal = Linked("ab", pages={"b": SourceError(fetch.CHALLENGE, "DataDome")})
    out = run(portal, [lost("x")])
    assert portal.read == ["a", "b"] and out["health"][0]["outcome"] == fetch.CHALLENGE


def test_pages_read_again_wait_behind_the_gone_rules_own_and_share_its_cap(monkeypatch):
    monkeypatch.setattr(gone, "MAX_CHECKS", 2)
    portal = Linked("", pages={"p": GONE_PAGE})
    out = run(portal, [lost("r"), held("p", missed=2), lost("q")])
    assert portal.read == ["p", "q"], "the gone rule's page first, then the oldest key; r waits for the next run"
    assert out["gone"] == {"fake:p": "missing"} and [l["key"] for l in out["listings"]] == ["fake:q"]


def test_a_page_read_again_keeps_the_type_the_site_holds():
    out = run(Linked("a"), [lost("x", type="apartment")], known=KNOWN)
    assert [(l["key"], l["type"]) for l in out["listings"]] == [("fake:x", "apartment")], \
        "the reader takes the type from the search row, and a page read again has none: the site's stands in"


def test_a_page_the_count_had_read_that_still_offers_the_ad_keeps_the_type_the_site_holds():
    out = run(Linked("a", pages={"x": "for_sale"}), [held("x", missed=4, type="apartment")], known=KNOWN)
    assert [(l["key"], l["type"]) for l in out["listings"]] == [("fake:x", "apartment")]


# ---------------------------------------------------------------- one rule, one number

RULE = json.loads((Path(__file__).parent.parent / "schema" / "gone-rule.json").read_text())


def test_the_run_and_the_site_count_to_the_same_number():
    assert gone.GONE_AFTER == RULE["after"] == 1 and gone.OPTION_GONE_AFTER == RULE["after_option"] == 3
    assert gone.BECAUSE == tuple(RULE["because"]) == ("missing", "sold", "under_option", "others")
    for case in RULE["cases"]:   # what the site stores, and so what the run may send
        theirs = case["gone"] != gone.OTHERS or case["uncounted"]
        sendable = case["gone"] is None or (case["gone"] in gone.BECAUSE and case["missed_runs"] >= gone.after(case["gone"]) and theirs)
        assert sendable == case["stored"], case


# If the result count disappears, even a truncated search can look complete.
def test_a_source_that_counts_and_read_no_search_to_the_end_is_in_trouble():
    blind = Portal(covered=())
    blind.COUNTS = True
    health = run(blind, [])["health"][0]
    assert (health["outcome"], health["covered"]) == (fetch.PARSE_ERROR, 0)
    assert "searches was read to the end" in health["detail"]
    assert len(run(blind, [])["listings"]) == 2, "what it did read is still kept"


def test_a_source_that_never_counts_or_read_one_search_to_the_end_is_not():
    silent, one = Portal(covered=()), Portal(covered={"2800:house"})
    one.COUNTS = True
    assert [run(p, [])["health"][0]["outcome"] for p in (silent, one)] == ["ok", "ok"]
