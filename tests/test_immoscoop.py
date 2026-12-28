"""Immoscoop's reader, on made-up pages of the same shape."""

import json
import math

import pytest

from house import collect, fetch, gone, run
from house.sources import immoscoop
from house.sources.base import SourceError, Stub, find_nodes, json_ld
from tests.fx import getter_for
from tests.pages import ONE, page, said, swap

AD, SEARCH = page("immoscoop-ad.html"), page("immoscoop-search.html")
LINK = "https://www.immoscoop.be/te-koop/2800-mechelen/"
URL = "https://www.immoscoop.be/zoeken/te-koop/2800-mechelen/woonhuis?price.max=510000&bedrooms.min=2"
CATCH_UP = 1.5      # leave room for the search to grow by half


@pytest.fixture(autouse=True)
def one_village(monkeypatch):
    """2800 has two villages, and a search of each; most tests here need one search."""
    monkeypatch.setitem(immoscoop.PLACES, "2800", ["mechelen"])


def read(body=AD, url=LINK + "9000001"):
    return immoscoop.detail(Stub("immoscoop", "9000001", url, {"type": "apartment"}), getter_for([body]))


def row(label, value):
    return f'<dt class="font-700">{label}</dt><dd class="flex items-center gap-2">{value}</dd>'


# ---------------------------------------------------------------- the ad

def test_an_ad_is_read_whole():
    assert said(read()) == {
        "price": 335000, "type": "apartment", "postcode": "2800", "street": "Modelstraat", "number": "7", "floor": 2, "lat": 51.033, "lon": 4.486,
        "bedrooms": 2, "living_m2": 96, "plot_m2": 210, "terrace": True, "terrace_m2": 12, "terrace_faces": "sw", "balcony": False,
        "garden": True, "garden_m2": 45, "garden_faces": "s", "front_faces": "n", "back_faces": "s",
        "epc_label": "B", "epc_kwh": 142, "epc_ref": "20260101-0000000001-RES-1", "asbestos_cert": True, "garage_box": 1, "flood_g": "A", "flood_p": "B",
        "build_year": 1974, "condition": "Instapklaar", "description": find_nodes(json_ld(AD), "Product")[0]["description"],
        "photos": ["https://photos.example.org/9000001/1.jpg", "https://photos.example.org/9000001/2.jpg"]}


@pytest.mark.parametrize("printed, floor", [("3", 3), ("0", None), ("-1", None), (" -2 ", None), ("", None)])
def test_a_floor_below_the_ground_is_none(printed, floor):
    assert read(swap(AD, row("Verdieping", 2), row("Verdieping", printed))).floor == floor


@pytest.mark.parametrize("label, value, name", [("Aantal garages", "1", "garage_box"), ("EPC-score (kWh/(m² jaar))", "142", "epc_kwh"), ("Bouwjaar", "1974", "build_year")])
def test_a_zero_is_a_placeholder_and_no_number(label, value, name):
    assert getattr(read(swap(AD, row(label, value), row(label, 0))), name) is None


def test_an_ad_that_hides_its_address_keeps_the_postcode_of_its_link_and_its_bedrooms():
    at = AD.index(' "address"'), AD.index(' "numberOfBedrooms"')
    elsewhere = "https://www.immoscoop.be/te-koop/1180-ukkel/9000001"
    ad = read(AD[:at[0]] + AD[at[1]:], elsewhere)
    assert (ad.postcode, ad.street, ad.number, ad.lat, ad.lon, ad.region) == ("1180", None, None, None, None, "brussels")
    assert (ad.price, ad.bedrooms, ad.living_m2, ad.epc_label) == (335000, 2, 96, "B")
    assert read(url=elsewhere).postcode == "2800", "the page's own comes first"


def test_a_removed_ad_shows_the_offline_page_and_is_gone():
    with pytest.raises(SourceError) as e:
        read('<p>Dit pand is er niet meer.</p><a data-selector="property-detail:button:offline-search">Zoek verder</a>')
    assert e.value.outcome == fetch.GONE


def test_a_page_without_the_ads_data_is_a_page_that_changed():
    with pytest.raises(SourceError) as e:
        read("<html>Even geduld</html>")
    assert e.value.outcome == fetch.PARSE_ERROR


# ---------------------------------------------------------------- the search

def test_a_search_keeps_its_ads_and_says_which_projects_it_left_out():
    get = getter_for([SEARCH])
    stubs = immoscoop.search(ONE, get)
    assert [(s.source_id, s.url) for s in stubs] == [(i, LINK + i) for i in ("9000011", "9000012")]
    assert [s.row for s in stubs] == [
        {"type": "house", "postcode": "2800", "street": "Modelstraat", "number": "9", "bedrooms": 3, "epc_label": "B", "plot_m2": 210, "price": 335000},
        {"type": "house", "postcode": "2800", "bedrooms": 2, "price": 298000}], "the second hides its address: its link has the postcode"
    assert get.transport.urls == [URL] and get.covered == {"2800:house"}
    assert get.health.detail == "left out 1 new-build project, which has no listing page of its own"


def results(*ids, total=None, pages=None, renamed=()):
    """A search page of houses in 2800. With `total`, the page's own record says how many the search holds: in the shape with a count of pages when
    `pages` is given, and in the other one when not."""
    items = [{"@type": "ListItem", "item": {"identifier": i, ("link" if i in renamed else "url"): LINK + i, "mainEntity": {"@type": "House"}}} for i in ids]
    rows = [{"id": i, "price": {"label": "€ 300.000", "slug": "300000"}} for i in ids]
    record = {"searchResponse": {"page": 0, "pageCount": pages, "total": total, "data": rows}} if pages else {"total": total, "page": 1, "summaries": rows}
    push = "" if total is None else f"<script>self.__next_f.push({json.dumps([1, json.dumps(record, separators=(',', ':'))])})</script>"
    return f'<script type="application/ld+json">{json.dumps({"@context": "https://schema.org", "@type": "ItemList", "itemListElement": items})}</script>{push}'


def many(of, n=23):
    return [f"9{of}{i:02}" for i in range(n)]


@pytest.mark.parametrize("pages", [None, 1])
def test_both_shapes_of_the_pages_own_record_are_read(pages):
    get = getter_for([results("1", "2", total=2, pages=pages)])
    assert [s.row["price"] for s in immoscoop.search(ONE, get)] == [300000, 300000] and get.covered == {"2800:house"}


def test_a_search_is_followed_to_its_last_page():
    get = getter_for([results(*many(1), total=48), results(*many(2)), results(*many(3, 2))])
    assert len(immoscoop.search(ONE, get)) == 48 and get.covered == {"2800:house"} and get.health.detail == ""
    assert get.transport.urls == [URL, URL + "&page=2", URL + "&page=3"]


def test_a_search_stops_at_the_cap_says_so_and_is_not_covered():
    cap = immoscoop.MAX_PAGES
    get = getter_for([results(*many(1), total=23 * (cap + 4)), *(results(*many(n)) for n in range(2, cap + 1))])
    immoscoop.search(ONE, get)
    assert len(get.transport.urls) == cap and get.covered == set()
    assert get.health.detail == f"read {cap} of {cap + 4} pages: {23 * cap} of {23 * (cap + 4)} results"


def test_a_page_served_again_and_again_covers_nothing():
    get = getter_for([results(*many(1), total=46), results(*many(1))])
    assert len(immoscoop.search(ONE, get)) == 23 and get.covered == set()


@pytest.mark.parametrize("body, kept", [
    (results("1", "2", total=3), ["1", "2"]), (results("1", "2"), ["1", "2"]), (results("1", "2", total=2, renamed=("2",)), ["1"])])
def test_a_search_short_of_its_own_count_without_one_or_with_a_row_nobody_can_use_is_not_covered_and_keeps_the_others(body, kept):
    get = getter_for([body])
    assert [s.source_id for s in immoscoop.search(ONE, get)] == kept and get.covered == set()


def test_a_village_with_nothing_for_sale_says_0_and_a_page_without_a_list_is_a_page_that_changed():
    get = getter_for([results(total=0)])
    assert immoscoop.search(ONE, get) == [] and get.covered == {"2800:house"}
    with pytest.raises(SourceError) as e:
        immoscoop.search(ONE, getter_for(["<html>Even geduld</html>"]))
    assert e.value.outcome == fetch.PARSE_ERROR


@pytest.mark.parametrize("second, covered", [(1, {"2800:house"}), (2, set())])
def test_a_postcode_of_several_villages_is_asked_village_by_village_and_covered_when_each_was_read_to_its_end(monkeypatch, second, covered):
    monkeypatch.setitem(immoscoop.PLACES, "2800", ["mechelen", "walem"])
    get = getter_for([results("1", total=1), results("2", total=second)])
    immoscoop.search(ONE, get)
    assert get.transport.urls == [URL, URL.replace("mechelen", "walem")] and get.covered == covered


# ---------------------------------------------------------------- what a run has time for

# Sample workloads for the page cap and the time budget.
SAMPLE_PAGES = 10
SECONDS_A_REQUEST = 5
MAX_POSTCODES = 60          # a hunt's search at most (site/worker/store.ts)


def test_a_large_search_is_read_to_the_end():
    assert immoscoop.MAX_PAGES >= math.ceil(SAMPLE_PAGES * CATCH_UP), f"it stops at page {immoscoop.MAX_PAGES} of a search of {SAMPLE_PAGES}"


def test_a_collect_ends_before_the_run_gives_it_up():
    """Search both types in every village of the busiest postcodes, leaving time to read ads and check missing ones."""
    searches = 2 * sum(sorted((len(v) for v in immoscoop.PLACES.values()), reverse=True)[:MAX_POSTCODES])
    search = searches * SECONDS_A_REQUEST
    ends = max(collect.READ_FOR, search + collect.READ_LEAST)
    assert ends < collect.CHECKED_BY - 50 * SECONDS_A_REQUEST, "leave time to check 50 absent ads"
    ends = min(collect.CHECKED_BY, ends + gone.MAX_CHECKS * SECONDS_A_REQUEST) + 2 * 60   # a page or two may be under way, slowly
    assert ends * 1000 < run.COLLECT_MAX, f"{searches} searches end after {ends / 60:.0f} minutes"
