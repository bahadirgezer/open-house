"""Immovlan's reader, on made-up pages of the same shape."""

import dataclasses
import json
import math

import pytest

from house import fetch
from house.config import Area
from house.fetch import FetchResult
from house.sources import immovlan
from house.sources.base import SourceError, Stub, find_nodes, json_ld
from tests.fx import getter_for
from tests.pages import ONE, page, said, swap

AD, SEARCH = page("immovlan-ad.html"), page("immovlan-search.html")
WORDS = find_nodes(json_ld(AD), "RealEstateListing")[0]["description"]
AT = "https://immovlan.be/nl/detail/{}/te-koop/2800/mechelen/{}"
FLAT, GROUND = AT.format("appartement", "made0001"), AT.format("gelijkvloers", "made0001")
TOWN = "https://immovlan.be/nl/vastgoed/huis/te-koop/2800-mechelen"
TWO = dataclasses.replace(ONE, areas=(Area("2800", "mechelen"), Area("2801", "heffen")))


def read(body=AD, url=FLAT, kind="apartment"):
    return immovlan.detail(Stub("immovlan", "MADE0001", url, {"type": kind}), getter_for([body]))


# ---------------------------------------------------------------- the ad

def test_an_ad_is_read_whole():
    assert said(read()) == {
        "price": 335000, "type": "apartment", "postcode": "2800", "street": "Modelstraat", "number": "7", "floor": 2, "lat": 51.033, "lon": 4.486,
        "bedrooms": 2, "living_m2": 96, "plot_m2": 210, "terrace": True, "terrace_m2": 12, "terrace_faces": "sw", "balcony": False,
        "garden": True, "garden_m2": 45, "garden_faces": "s", "front_faces": "n", "back_faces": "s",
        "epc_label": "B", "epc_kwh": 142, "epc_ref": "20260101-0000000001-RES-1", "flood_g": "A", "flood_p": "B", "build_year": 1974, "condition": "Instapklaar",
        "description": WORDS, "agency": "Kantoor Voorbeeld", "photos": ["https://photos.example.org/made0001/1.jpg", "https://photos.example.org/made0001/2.jpg"],
        "published": "2026-01-05T08:00:00.0000000", "status": "under_option"}


@pytest.mark.parametrize("badge, status", [("In optie", "under_option"), ("Verkocht", "sold"), ("Nieuw", "for_sale")])
def test_the_badge_beside_the_title_says_whether_it_is_still_for_sale(badge, status):
    assert read(swap(AD, " In optie ", f" {badge} ")).status == status


def test_an_ad_without_a_badge_is_for_sale():
    assert read(swap(AD, '<span class="v3-detail-status-badge Option"> In optie </span>', "")).status == "for_sale"


def test_a_removed_ad_opens_a_search_page_and_is_gone():
    another = AD[AD.index("<script type"):AD.index("</head>")]
    with pytest.raises(SourceError) as e:
        read(SEARCH + another)           # a search page describes other homes too, each as an ad's page does its own
    assert e.value.outcome == fetch.GONE


def test_a_page_without_the_ads_data_is_a_page_that_changed():
    with pytest.raises(SourceError) as e:
        read("<html>Even geduld</html>")
    assert e.value.outcome == fetch.PARSE_ERROR


def test_a_page_that_hides_the_address_keeps_the_postcode_its_link_names():
    hidden = swap(swap(swap(AD, '"streetAddress": "Modelstraat 7",', ""), '"postalCode": "2800",', ""), '"@type": "GeoCoordinates",\n     "latitude": 51.033,\n     "longitude": 4.486', "")
    ad = read(hidden)
    assert (ad.postcode, ad.street, ad.number, ad.lat, ad.lon, ad.region) == ("2800", None, None, None, None, "flanders")
    elsewhere = FLAT.replace("2800/mechelen", "1040/etterbeek")
    assert immovlan.link_postcode(elsewhere) == "1040" and read(url=elsewhere).postcode == "2800", "the page's own comes first"


# ---------------------------------------------------------------- its table of facts

ROW = '<div class="v3-detail-grid-row"><span class="v3-detail-grid-label">\n  %s\n </span>\n <span class="v3-detail-grid-value">\n  %s\n </span></div>'
BARE = AD[:AD.index('<div class="v3-detail-grid-row">')]      # the page with no table


def with_rows(rows: dict, url=FLAT, kind="apartment", text="Appartement met twee slaapkamers."):
    """The ad as its page would say it with these rows alone, and these words."""
    return read(swap(BARE, json.dumps(WORDS, ensure_ascii=False), json.dumps(text)) + "".join(ROW % r for r in rows.items()), url, kind)


def test_a_row_whose_label_only_begins_or_ends_like_it_is_another_fact():
    ad = with_rows({"Aantal verdiepingen": "4", "Verdieping van het appartement: opmerking": "9", "Bouwjaar van de ketel": "2019", "Staat van het zoekertje: uitleg": "Goed",
                    "Tuinhuis": "Ja", "Terras: opmerking": "Ja"})
    assert (ad.floor, ad.build_year, ad.condition, ad.garden, ad.terrace) == (None,) * 5


def test_a_terrace_or_a_garden_is_there_when_its_row_says_so_or_gives_its_size():
    for rows, there in (({"Terras": "Nee", "Tuin": "Nee"}, (False, False)), ({"Terras": "Ja", "Oppervlakte tuin": "40 m²"}, (True, True)), ({}, (None, None))):
        ad = with_rows(rows)
        assert (ad.terrace, ad.garden) == there


@pytest.mark.parametrize("printed, floor", [
    ("7", 7), ("12", 12), ("Gelijkvloers", 0), ("gelijkvloerse verdieping", 0), ("3de verdieping", 3), ("1e", 1),
    ("-1", None), ("Kelder", None), ("Souterrain", None), ("1 en 2", None), ("Dakverdieping", None), ("Niet opgegeven", None), ("", None)])
def test_a_floor_is_a_whole_number_from_the_ground_up_or_none(printed, floor):
    assert with_rows({"Verdieping van het appartement": printed}).floor == floor


ON_THE_GROUND = [
    "Flat op de gelijkvloerse verdieping. Met tuin.", "Gelijkvloerse appartement met een garage en een kelder.",
    "Deze flat ligt op de begane grond van een oud gebouw.", "Studio au rez-de-chaussée d'une vieille maison, avec garage."]
ELSEWHERE = [
    "Duplex op de derde en vierde verdieping.", "Appartement op de 4de verdieping, met een berging op het gelijkvloers.", "Appartement met een gelijkvloerse berging.",
    "Appartement met een autostaanplaats op het gelijkvloers.", "Appartement boven een handelsgelijkvloers.", "Appartement met twee slaapkamers.", ""]


@pytest.mark.parametrize("text, floor", [*((t, 0) for t in ON_THE_GROUND), *((t, None) for t in ELSEWHERE)])
def test_a_zero_is_the_ground_floor_only_where_the_ads_own_words_say_so(text, floor):
    """A zero is also what stands there when nobody filled the field in."""
    assert with_rows({"Verdieping van het appartement": "0"}, text=text).floor == floor
    another = text in ELSEWHERE[:2]
    assert with_rows({}, GROUND, text=text).floor == (None if another else 0), "the site's own category, which only words that name another floor gainsay"
    assert with_rows({"Verdieping van het appartement": "2"}, text=text).floor == 2, "any other floor is as its row says"
    assert with_rows({}, text=text).floor is None, "no row, and no word of the site's: nobody asked the words"


def test_a_house_has_no_floor():
    assert with_rows({"Verdieping van het appartement": "1"}, kind="house").floor is None and with_rows({}, GROUND, "house", ON_THE_GROUND[0]).floor is None


@pytest.mark.parametrize("printed, year", [("1899", 1899), ("2028", 2028), ("0", None), ("Onbekend", None), ("1950 - 1960", None), ("", None)])
def test_a_year_is_a_year_or_none(printed, year):
    assert with_rows({"Bouwjaar": printed}).build_year == year


# ---------------------------------------------------------------- the search

def test_a_search_keeps_its_ads_with_the_type_that_was_asked_for_and_what_their_cards_say():
    get = getter_for([SEARCH])
    stubs = immovlan.search(ONE, get)
    assert [(s.source_id, s.url) for s in stubs] == [(i.upper(), AT.format(kind, i)) for kind, i in (("huis", "made0011"), ("villa", "made0012"), ("herenhuis", "made0013"))]
    row = {"type": "house", "postcode": "2800"}
    assert [s.row for s in stubs] == [{**row, "price": 335000}, {**row, "price": 298000, "status": "under_option"}, {**row, "price": 305000, "status": "sold"}], \
        "the word in a link is a kind of house, and a row for sale says nothing of it: its page is not read again for nothing"
    assert get.transport.urls == [TOWN] and get.covered == {"2800:house"}, "the new-build project, which has no page of its own to read, was listed too"


def results(n, total, start=1):
    """A search page of `n` houses in 2800, its list saying the search holds `total`."""
    items = [{"@type": "ListItem", "url": AT.format("huis", f"made{i}"), "item": {"offers": {"price": 300000}}} for i in range(start, start + n)]
    graph = [{"@type": "SearchResultsPage", "mainEntity": {"@type": "ItemList", "numberOfItems": total, "itemListElement": items}}]
    return f'<script type="application/ld+json">{json.dumps({"@context": "https://schema.org", "@graph": graph})}</script>'


EMPTY = '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"SearchResultsPage"}]}</script>'


def test_a_full_page_is_followed_by_the_next_until_a_short_one():
    get = getter_for([results(20, 30), results(10, 30, 100)])
    assert len(immovlan.search(ONE, get)) == 30 and get.covered == {"2800:house"}
    assert get.transport.urls == [TOWN, TOWN + "?page=2"]


def test_no_results_is_not_an_error_but_a_page_without_search_data_is():
    get = getter_for([EMPTY])
    assert immovlan.search(ONE, get) == [] and get.covered == set(), "it does not say how many it holds"
    get = getter_for([results(0, 0)])
    assert immovlan.search(ONE, get) == [] and get.covered == {"2800:house"}, "a town with nothing for sale says 0"
    with pytest.raises(SourceError) as e:
        immovlan.search(ONE, getter_for(["<html>Even geduld</html>"]))
    assert e.value.outcome == fetch.PARSE_ERROR


def test_a_search_that_ends_short_of_its_own_count_is_not_covered():
    get = getter_for([results(20, 30), EMPTY])
    assert len(immovlan.search(ONE, get)) == 20 and get.covered == set()


def test_a_row_the_reader_cannot_use_leaves_its_part_unread():
    get = getter_for([swap(results(2, 2), '"url": "' + AT.format("huis", "made2") + '"', '"link": "renamed"')])
    assert [s.source_id for s in immovlan.search(ONE, get)] == ["MADE1"] and get.covered == set(), "new ads alone in another shape: every new home would be missed"


def test_every_search_stopped_at_the_cap_is_named_and_covers_nothing(monkeypatch):
    monkeypatch.setattr(immovlan, "MAX_PAGES", 1)
    get = getter_for([results(20, 30), results(20, 30, 100)])
    immovlan.search(TWO, get)
    assert get.health.detail == "; ".join(f"stopped at page 1 of {u}" for u in immovlan.search_urls(TWO)) and get.covered == set()


def test_each_search_covers_only_its_own_postcode_and_type(monkeypatch):
    monkeypatch.setattr(immovlan, "MAX_PAGES", 1)
    get = getter_for([results(20, 30), results(3, 3, 500)])
    immovlan.search(TWO, get)
    assert get.covered == {"2801:house"}, "2800 stopped at the cap"


def test_a_town_it_does_not_know_is_said_and_the_rest_are_read():
    get = getter_for([FetchResult("u", "direct", fetch.HTTP_ERROR, 404, "HTTP 404", None), results(1, 1)])
    assert len(immovlan.search(TWO, get)) == 1
    assert get.health.detail == "no search at 2800-mechelen" and get.covered == {"2801:house"}
    with pytest.raises(SourceError):
        immovlan.search(TWO, getter_for([FetchResult("u", "direct", fetch.FORBIDDEN, 403, "HTTP 403", None)]))


# A search without a price filter can span many pages. Allow for growth in this sample town.
SAMPLE_RESULTS = 450


def test_a_large_search_is_read_to_the_end():
    pages = math.ceil(SAMPLE_RESULTS * 1.5 / immovlan.PAGE_SIZE)      # with half as much again to grow
    assert immovlan.MAX_PAGES >= pages, f"it stops at page {immovlan.MAX_PAGES}, {immovlan.MAX_PAGES * immovlan.PAGE_SIZE} results, of a search of {SAMPLE_RESULTS}"
