"""What each reader asks its site for one search: a town in that site's own spelling, or a point and a distance."""

import json
import re
from pathlib import Path

import httpx

from house import config, fetch, photos, scope, settings, sources
from house.sources import SOURCES, UNCOUNTED, immoscoop, immovlan, immoweb, notaris
from tests.test_sources import really_on

FLATS = {"types": ["apartment"], "postcodes": ["1070", "2500", "2800"], "price_min": 175000, "price_max": 410000, "bedrooms_min": 2}
MECHELEN = ["1020", "1070", "2500", "2800", "2801", "2811"]


def rounds(*postcodes):
    return notaris.rounds({a.postcode: a.middle for a in scope.search({**FLATS, "postcodes": list(postcodes)}).areas})


def test_each_reader_asks_for_exactly_the_postcodes_of_the_search():
    cfg = scope.search(FLATS)
    assert immoweb.search_url(cfg, 1) == ("https://www.immoweb.be/en/search-results/apartment/for-sale?countries=BE"
                                          "&postalCodes=1070,2500,2800&page=1&orderBy=newest&minPrice=175000&maxPrice=410000&minBedroomCount=2")
    assert immovlan.search_urls(cfg) == [f"https://immovlan.be/nl/vastgoed/appartement/te-koop/{town}" for town in ("1070-anderlecht", "2500-lier", "2800-mechelen")]
    assert immoscoop.search_urls(cfg) == [
        f"https://www.immoscoop.be/zoeken/te-koop/{village}/appartement?price.max=410000&bedrooms.min=2"
        for village in ("1070-anderlecht", "2500-koningshooikt", "2500-lier", "2800-mechelen", "2800-walem")]
    assert notaris.search_urls(cfg) == [
        "https://immo.notaris.be/fr/biens-a-vendre?area=Mechelen&latitude=51.0282&longitude=4.4803&radius=16"
        "&sale_type_accurate=S&order_by=publicationStartDate:DESC",
        "https://immo.notaris.be/fr/biens-a-vendre-dans-la-province/bruxelles-capitale?province=BXL&sale_type_accurate=S"]


def test_every_postcode_has_its_spelling_and_one_that_is_not_in_the_table_is_asked_by_its_name():
    assert set(immovlan.TOWN) == set(immoscoop.PLACES) == set(config.TOWNS)
    spelled = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")
    assert all(spelled.fullmatch(name) for name in [*immovlan.TOWN.values(), *(v for places in immoscoop.PLACES.values() for v in places)])
    assert immoscoop.PLACES["2811"] == ["hombeek", "leest"]
    cfg = config.Search(areas=(config.Area("9999", "Sint-Één"),), types=("house",))
    assert immovlan.search_urls(cfg) == ["https://immovlan.be/nl/vastgoed/huis/te-koop/9999-sint-een"]
    assert immoscoop.search_urls(cfg) == ["https://www.immoscoop.be/zoeken/te-koop/9999-sint-een/woonhuis"]
    assert notaris.search_urls(cfg) == [], "it has no middle to search round"


def test_immoscoop_searches_the_other_villages_in_a_postcode():
    data = json.loads(Path(immoscoop.__file__).with_name("villages.json").read_text(encoding="utf-8"))
    assert "© OpenStreetMap contributors" in data["source"] and "ODbL 1.0" in data["source"]
    villages = data["villages"]
    assert len(villages) == 72 and sum(map(len, villages.values())) == 218
    assert villages.keys() <= config.TOWNS.keys()
    for names in villages.values():
        assert isinstance(names, list) and names
        assert all(isinstance(n, str) and n.strip() == n and n for n in names)
        assert names == sorted(set(names))

    assert "Oombergen (Sint-Lievens-Houtem)" in villages["9520"]
    cfg = config.Search(areas=(config.Area("9520", "Sint-Lievens-Houtem"),), types=("house",))
    assert immoscoop.search_urls(cfg) == [
        f"https://www.immoscoop.be/zoeken/te-koop/9520-{village}/woonhuis"
        for village in ("bavegem", "oombergen", "sint-lievens-houtem", "vlierzele", "zonnegem")]


def test_the_notaries_are_asked_for_brussels_by_province_and_around_a_town_far_enough_for_every_postcode():
    near, brussels = rounds(*MECHELEN)
    assert brussels == notaris.Round(province="BXL")
    assert (near.area, near.radius_km) == ("Mechelen", 16), "to the middle of Lier, 12.8 km, and 3 km more"
    assert rounds("1020", "1070") == (brussels,), "Brussels alone, by province alone"


def test_the_notaries_are_asked_round_each_part_of_flanders_the_search_is_in():
    found = rounds("1070", "3500", "8000", "8400")
    assert [(n.area or n.province) for n in found] == ["Brugge", "Hasselt", "BXL"]
    assert ((found[0].lat, found[0].lon), found[0].radius_km) == (notaris.CENTRES["Brugge"], 25), "to the middle of Ostend, 21.1 km, and 3 km more"


def test_the_sources_no_run_can_count_are_the_ones_whose_searches_say_no_number():
    for name, module in SOURCES.items():
        assert (name in UNCOUNTED) == (not getattr(module, "COUNTS", False)), name


def test_the_switch_example_names_the_notaries():
    assert 'on = ["notaris"]' in sources.none_on()


def test_saved_photos_and_redirects_respect_the_switch(tmp_path, monkeypatch):
    monkeypatch.setattr(sources, "on", really_on)
    monkeypatch.setattr(settings, "FILE", tmp_path / "my.toml")
    urls = ["https://immo.notaris.be/images/1", "https://images.immoscoop.be/1",
            "https://api-image.immovlan.be/1", "https://media.immowebstatic.be/1", next(f"https://{h}/1" for h in fetch._HOSTS if "cloudfront" in h)]
    asked = []

    def redirect(request):
        asked.append((str(request.url), request.headers["user-agent"]))
        return httpx.Response(302, headers={"location": urls[1]})

    with fetch.property_client(transport=httpx.MockTransport(redirect)) as client:
        assert photos.fetch_photos(urls, tmp_path, client=client)["read"] == 0
        settings.FILE.write_text('on = ["notaris"]\n')
        assert photos.fetch_photos(urls[:1], tmp_path, client=client)["read"] == 0
        assert not asked
        settings.FILE.write_text('on = ["notaris"]\ncontact = "you@example.com"\n')
        assert photos.fetch_photos(urls[:1], tmp_path, client=client)["read"] == 0
        assert asked == [(urls[0], settings.agent())]
