"""Immoweb's reader, on made-up pages of the same shape."""

import dataclasses
import json

import pytest

from house import fetch
from house.config import Area
from house.fetch import FetchResult
from house.sources import immoweb
from house.sources.base import Getter, Health, SourceError, Stub, window_json
from tests.fx import getter_for
from tests.pages import CFG, ONE, page, said

AD, SEARCH = page("immoweb-ad.html"), page("immoweb-search.json")
RECORD = window_json(AD, "window.classified")
EN, FR, NL = RECORD["property"]["description"], *(RECORD["property"]["alternativeDescriptions"][k] for k in ("fr", "nl"))
STUB = Stub("immoweb", "90000101", "https://www.immoweb.be/en/classified/90000101")
TWO = dataclasses.replace(CFG, areas=(Area("2800", "mechelen"), Area("2801", "heffen")))
BOTH = {"2800:house", "2800:apartment", "2801:house", "2801:apartment"}


def read(record=RECORD, **says):
    """The ad with these of its property's fields in place of its own."""
    record = {**record, "property": {**record["property"], **says}}
    return immoweb.detail(STUB, getter_for([f"<script>window.classified = {json.dumps(record)};</script>"]))


# ---------------------------------------------------------------- the ad

def test_an_ad_is_read_whole():
    assert said(immoweb.detail(STUB, getter_for([AD]))) == {
        "price": 335000, "type": "apartment", "postcode": "2800", "street": "Modelstraat", "number": "7", "box": "204", "floor": 2, "lat": 51.033, "lon": 4.486,
        "bedrooms": 2, "living_m2": 96, "plot_m2": 210, "terrace": True, "terrace_m2": 12, "terrace_faces": "sw", "balcony": False,
        "garden": True, "garden_m2": 45, "garden_faces": "s", "epc_label": "B", "epc_kwh": 142, "epc_ref": "20260101-0000000001-RES-1",
        "renovation_obligation": False, "asbestos_cert": True, "parking_indoor": 1, "parking_outdoor": 2, "garage_box": 3,
        "flood_g": "A", "flood_p": "B", "flood_zone": "NON_FLOOD_ZONE", "build_year": 1974, "condition": "GOOD", "description": EN, "agency": "Kantoor Voorbeeld",
        "photos": ["https://photos.example.org/90000101/1/736x736/0", "https://photos.example.org/90000101/2/736x736/0"],
        "published": "2026-01-05T08:00:00.000Z", "modified": "2026-01-12T09:30:00.000Z", "status": "under_option"}


def test_an_ad_is_for_sale_under_option_or_sold():
    flags = RECORD["flags"]
    assert [read({**RECORD, "flags": {**flags, **f}}).status for f in ({}, {"isUnderOption": False}, {"isSoldOrRented": True})] == ["under_option", "for_sale", "sold"]


def test_a_page_without_the_record_is_a_page_that_changed():
    with pytest.raises(SourceError) as e:
        immoweb.detail(STUB, getter_for(["<html>Just a moment</html>"]))
    assert e.value.outcome == fetch.PARSE_ERROR


def test_a_removed_ad_answers_404():
    gone = FetchResult(STUB.url, "direct", fetch.HTTP_ERROR, 404, "HTTP 404", "<html>404</html>")
    with pytest.raises(SourceError) as e:
        immoweb.detail(STUB, getter_for([gone]))
    assert e.value.status == 404


def test_a_photo_is_as_large_as_the_site_has_it():
    assert immoweb.large("https://x.be/736x736/0") == "https://x.be/1500x1500/0" and immoweb.large("https://y.be/1.jpg") == "https://y.be/1.jpg"


# ---------------------------------------------------------------- its words, in the language it has them in

def test_the_english_words_are_read_where_the_agent_wrote_them():
    assert read().description == EN


def test_an_ad_without_english_words_is_read_in_the_language_it_has():
    assert read(description=None).description == NL
    assert read(description=None, alternativeDescriptions={"nl": NL}).description == NL
    assert read(description=None, alternativeDescriptions={"fr": FR}).description == FR
    assert read(description=" \n", alternativeDescriptions={"nl": None, "fr": FR}).description == FR


def test_a_stub_gives_way_to_the_full_text_and_stays_when_there_is_none():
    for stub in ("-", "for sale", "No description available", EN[:120]):
        assert read(description=stub, alternativeDescriptions={"nl": NL}).description == NL, stub
        assert read(description=stub, alternativeDescriptions={"nl": stub, "fr": FR}).description == FR, stub
        assert read(description=stub, alternativeDescriptions={"nl": ""}).description == stub
        assert read(description=stub, alternativeDescriptions=None).description == stub


def test_a_small_edit_does_not_change_the_language():
    more = " Bezoek op afspraak."
    for en, nl, fr in ((None, NL, FR), (None, NL + more, FR), (None, NL, FR + more), (None, NL[:-40], FR + more)):
        assert read(description=en, alternativeDescriptions={"fr": fr, "nl": nl}).description == nl
    for en in (EN, EN[:-60], EN + more):
        assert read(description=en).description == en


def test_an_ad_without_words_has_none_and_never_the_pages_excuse():
    assert "Unfortunately we did not receive" in AD, "what the page itself prints where a text is missing"
    for others in ({}, None, {"nl": None, "fr": ""}):
        assert read(description=None, alternativeDescriptions=others).description is None


# ---------------------------------------------------------------- what nobody filled in

def test_what_is_not_said_of_the_outdoor_space_is_unknown_and_0_is_a_surface_nobody_filled_in():
    ad = read(hasTerrace=None, terraceSurface=12.4, terraceOrientation=None, hasBalcony=None, hasGarden=None, gardenSurface=0, gardenOrientation=None)
    assert (ad.terrace, ad.terrace_m2, ad.terrace_faces, ad.balcony) == (None, 12, None, None)
    assert (ad.garden, ad.garden_m2, ad.garden_faces) == (None, None, None)


def test_a_side_is_one_of_the_eight_or_none():
    sides = dict(NORTH="n", NORTH_EAST="ne", EAST="e", SOUTH_EAST="se", SOUTH="s", SOUTH_WEST="sw", WEST="w", NORTH_WEST="nw", UP=None, SOUTH_NORTH=None)
    sides |= {"": None, 3: None}
    assert {k: read(gardenOrientation=k).garden_faces for k in sides} == sides


def test_the_year_0_is_a_year_nobody_filled_in():
    building = RECORD["property"]["building"]
    assert [read(building={**building, "constructionYear": y}).build_year for y in (0, None, 1974)] == [None, None, 1974]


def test_a_floor_0_that_the_ads_own_words_deny_is_one_nobody_filled_in():
    def floor(number, text):
        return read(location={**RECORD["property"]["location"], "floor": number}, description=text, alternativeDescriptions=None).floor

    up = "Dit appartement ligt op de derde verdieping, met lift."
    assert [floor(0, t) for t in (up, "Ground floor flat with a garden.", "Licht appartement met terras.", None)] == [None, 0, 0, 0]
    assert [floor(n, up) for n in (2, None)] == [2, None], "another floor than 0 was filled in by somebody"


# ---------------------------------------------------------------- the search

def test_a_search_keeps_the_ads_and_leaves_out_projects_auctions_and_life_annuities():
    get = getter_for([SEARCH])
    stubs = immoweb.search(TWO, get)
    assert [(s.source_id, s.url) for s in stubs] == [(i, f"https://www.immoweb.be/en/classified/{i}") for i in ("90000101", "90000102")]
    assert [s.row for s in stubs] == [
        {"price": 335000, "type": "apartment", "postcode": "2800", "bedrooms": 2, "modified": "2026-01-12T09:30:00.000Z", "status": "for_sale"},
        {"price": 420000, "type": "house", "postcode": "2801", "bedrooms": 3, "modified": "2026-01-12T09:30:00.000Z", "status": "under_option"}]
    assert get.covered == BOTH and get.health.requests == 1, "all six it says it holds were listed, the ones left out too"


def test_a_search_that_does_not_answer_with_its_rows_is_a_page_that_changed():
    for body in ("<html></html>", '{"totalItems": 3}', '{"totalItems": 3, "results": {}}'):
        with pytest.raises(SourceError) as e:
            immoweb.search(TWO, getter_for([body]))
        assert e.value.outcome == fetch.PARSE_ERROR


# ---------------------------------------------------------------- read to the end

def found(total, n, start=1):
    """A search page of `n` houses in 2800, saying the search holds `total`."""
    rows = [{"id": start + i, "property": {"type": "HOUSE", "location": {"postalCode": "2800"}, "bedroomCount": 3},
             "price": {"mainValue": 300000}, "flags": {}, "transaction": {"sale": {}}, "publication": {}} for i in range(n)]
    return json.dumps({"totalItems": total, "results": rows})


def test_a_search_read_to_its_last_page_covers_every_part_of_it():
    get = getter_for([found(61, 60), found(61, 1, 61)])
    assert len(immoweb.search(TWO, get)) == 61 and get.covered == BOTH


def test_a_search_over_the_page_cap_is_split_by_postcode_until_each_part_is_read_to_the_end(monkeypatch):
    monkeypatch.setattr(immoweb, "MAX_PAGES", 2)                      # 120 rows
    get = getter_for([found(200, 60), found(100, 60, 101), found(100, 40, 161), found(50, 50, 201)])
    stubs = immoweb.search(TWO, get)
    assert [u.split("postalCodes=")[1].split("&orderBy")[0] for u in get.transport.urls] == [
        "2800,2801&page=1", "2800&page=1", "2800&page=2", "2801&page=1"]
    assert len(stubs) == 210 and get.covered == BOTH and get.health.detail == ""


def test_one_postcode_still_over_the_cap_is_not_read_to_the_end_and_says_so(monkeypatch):
    monkeypatch.setattr(immoweb, "MAX_PAGES", 2)
    get = getter_for([found(300, 60), found(250, 60, 101), found(250, 60, 161), found(10, 10, 301)])
    immoweb.search(TWO, get)
    assert get.covered == {"2801:house", "2801:apartment"}
    assert get.health.detail == "stopped at page 2 of 250 results for 2800"


def test_a_search_that_ends_before_its_own_count_is_not_read_to_the_end():
    get = getter_for([found(100, 60), found(100, 0)])
    assert len(immoweb.search(TWO, get)) == 60 and get.covered == set()


def test_a_search_that_does_not_say_its_count_is_not_read_to_the_end():
    get = getter_for([json.dumps({"results": json.loads(found(1, 1))["results"]})])
    assert len(immoweb.search(TWO, get)) == 1 and get.covered == set() and get.health.requests == 1


class Pages:
    """A search of `total` homes that shows `size` a page."""

    def __init__(self, total, size):
        self.total, self.size = total, size

    def fetch(self, url):
        first = (int(url.split("&page=")[1].split("&")[0]) - 1) * self.size
        return FetchResult(url, "direct", fetch.OK, 200, "", found(self.total, max(0, min(self.size, self.total - first)), first))


def covered(pages):
    get = Getter(pages, Health("immoweb"), sleep=lambda s: None)
    immoweb.search(ONE, get)
    return get.covered


def test_read_to_the_end_is_by_the_homes_listed_not_by_the_pages_asked():
    assert covered(Pages(150, 60)) == {"2800:house"}
    assert covered(Pages(150, 30)) == set(), "three pages of thirty are 90 homes of 150"
    assert covered(Pages(150, 40)) == set(), "nor 120 of them"


def test_a_page_served_twice_lists_no_home_more():
    pages = Pages(120, 60)
    answer = pages.fetch
    pages.fetch = lambda url: answer(url.replace("&page=2", "&page=1"))
    assert covered(pages) == set()


def test_an_ad_that_comes_or_goes_while_its_pages_are_read_takes_nothing_from_it():
    pages = Pages(150, 60)
    answer = pages.fetch
    pages.fetch = lambda url: dataclasses.replace(answer(url), html=answer(url).html.replace('"totalItems": 150', '"totalItems": 152'))
    assert covered(pages) == {"2800:house"}
