"""The notaries' reader, on a made-up page of the same shape: a page of their search holds every record whole, so no other is read."""

import dataclasses
import json

import pytest

from house import fetch
from house.sources import notaris
from house.sources.base import SourceError, script_json
from tests.fx import getter_for
from tests.pages import ONE, page, said

SEARCH = page("notaris-search.html")
RECORD = script_json(SEARCH, "estates_json")[0]
CFG = dataclasses.replace(ONE, types=("house", "apartment"))
URL = "https://immo.notaris.be/fr/appartement-avec-jardin/a-vendre/7-modelstraat-2800-mechelen/900001"


def read(**says):
    """The first record with these of its fields in place of its own."""
    get = getter_for([f'<script id="estates_json" type="application/json">{json.dumps([{**RECORD, **says}])}</script>'])
    [stub] = notaris.search(CFG, get)
    return notaris.detail(stub, get)


def test_the_search_page_is_the_whole_record():
    get = getter_for([SEARCH])
    ad = notaris.detail(notaris.search(CFG, get)[0], get)
    assert (ad.key, ad.url, ad.detail, get.health.requests) == ("notaris:900001", URL, "search", 1)
    assert said(ad) == {
        "price": 335000, "type": "apartment", "postcode": "2800", "street": "Modelstraat", "number": "7", "box": "204", "floor": 2, "lat": 51.033, "lon": 4.486,
        "bedrooms": 2, "living_m2": 96, "plot_m2": 210, "epc_label": "B", "epc_kwh": 142, "epc_ref": "20260101-0000000001-RES-1",
        "parking_indoor": 1, "parking_outdoor": 2, "flood_g": "A", "flood_p": "B", "flood_zone": "NOT_APPLICABLE", "build_year": 1974, "condition": "GOOD",
        "description": RECORD["desc"]["freeText_Nl"], "agency": "notary study 900",
        "photos": ["https://immo.notaris.be/images/900001/1", "https://immo.notaris.be/images/900001/2"], "published": "2026-01-05T08:00:00Z"}


def test_only_private_sales_of_homes_are_kept():
    stubs = notaris.search(CFG, getter_for([SEARCH]))
    assert [s.source_id for s in stubs] == ["900001", "900002"], "no public sale, no garage and nothing to let"
    assert stubs[1].url == notaris.search_urls(CFG)[0], "a record the page has no link to is found by its search"
    assert [s.source_id for s in notaris.search(ONE, getter_for([SEARCH]))] == ["900002"], "a search for houses alone"


def test_the_label_is_the_regions_own():
    assert [read(energyLabelRF=rf, energyLabelRBC=bxl, epc=epc).epc_label for rf, bxl, epc in
            (("CLASS_C", None, None), (None, "CLASS_D", None), (None, None, "E"), (None, None, None))] == ["C", "D", "E", None]


def test_the_longest_text_is_the_ads_and_the_dutch_one_on_a_tie():
    texts = lambda nl, fr: {"freeText_Fr": fr, "freeText_Nl": nl}
    assert read(desc=texts("Te koop", "Appartement avec jardin")).description == "Appartement avec jardin"
    assert read(desc=texts("Een tuin", "Un jardi")).description == "Een tuin"
    assert [read(desc=d).description for d in ("Een tuin", "", None, texts(" ", None))] == ["Een tuin", None, None, None]


def test_a_page_without_its_records_is_a_page_that_changed():
    with pytest.raises(SourceError) as e:
        notaris.search(CFG, getter_for(["<html>Un instant</html>"]))
    assert e.value.outcome == fetch.PARSE_ERROR
