import gzip

import pytest

from house import fetch
from house.fetch import FetchResult
from house.sources.base import (Getter, Health, SourceError, Stub, find_nodes, json_ld, outdoors,
                                script_json, split_street, to_int, window_json)
from tests.fx import FakeTransport


def test_to_int_reads_the_portals_number_styles():
    styles = ("350 000 €", "1.234 €", "247 kWh/m²/jaar", "77 m²", "60m²", 475000.0, "6")
    assert [to_int(x) for x in styles] == [350000, 1234, 247, 77, 60, 475000, 6]
    assert [to_int(x) for x in (None, "", "Prijs op aanvraag", "A")] == [None, None, None, None]


def test_split_street():
    assert split_street("Modelstraat  2") == ("Modelstraat", "2")
    assert split_street("Rue de l'Exemple 26A") == ("Rue de l'Exemple", "26A")
    assert split_street("Voorbeeldlaan") == ("Voorbeeldlaan", None)
    assert split_street(None) == (None, None)


def test_stub_key_and_row_hash():
    a = Stub("site-a", "1", "u", {"price": 100})
    assert a.key == "site-a:1" and len(a.row_hash()) == 16
    assert Stub("site-a", "1", "u", {"price": 99}).row_hash() != a.row_hash()


def test_getter_paces_between_requests_but_not_before_the_first():
    sleeps = []
    get = Getter(FakeTransport(["a", "b"]), Health("x"), sleep=sleeps.append, rng=lambda: 0.5)
    assert get("u1") == "a" and sleeps == []
    assert get("u2") == "b" and sleeps == [4.5]
    assert get.health.requests == 2


def test_getter_raises_and_counts_a_block():
    h = Health("x")
    get = Getter(FakeTransport([FetchResult("u", "direct", fetch.CHALLENGE, 403, "Cloudflare")]), h)
    with pytest.raises(SourceError) as e:
        get("u")
    assert e.value.outcome == fetch.CHALLENGE and h.blocks == 1


def test_getter_keeps_the_raw_page_gzipped(tmp_path):
    Getter(FakeTransport(["<html>hi</html>"]), Health("x"), raw_dir=tmp_path)("https://a.be/p?q=1")
    (saved,) = tmp_path.iterdir()
    assert saved.suffix == ".gz" and gzip.open(saved, "rt").read() == "<html>hi</html>"


def test_page_helpers_say_parse_error_when_the_data_is_missing():
    for call in (lambda: window_json("<html>no data</html>", "window.classified"),
                 lambda: script_json("<html></html>", "estates_json")):
        with pytest.raises(SourceError) as e:
            call()
        assert e.value.outcome == fetch.PARSE_ERROR
    assert json_ld("<html></html>") == []


def test_json_ld_finds_nested_nodes():
    page = ('<script type="application/ld&#x2B;json">{"@context":"https://schema.org","@graph":'
            '[{"@type":"SearchResultsPage","mainEntity":{"@type":"ItemList","itemListElement":[1,2]}}]}</script>')
    assert find_nodes(json_ld(page), "ItemList")[0]["itemListElement"] == [1, 2]


# ---------------------------------------------------------------- the outdoor space in a Dutch table of facts

def _outdoors(**rows):
    """What such rows say, without the fields they say nothing of."""
    return {k: v for k, v in outdoors({label.replace("_", " "): value for label, value in rows.items()}).items() if v is not None}


def test_a_terrace_and_a_garden_as_their_rows_say_them():
    assert _outdoors(Terras="Ja", Oppervlakte_terras="11,88 m²", Oriëntatie_terras="Zuidwest", Tuin="Ja", Oppervlakte_tuin="1.082 m²",
                     Oriëntatie_tuin="Noord", Balkon="Nee") == {
        "terrace": True, "terrace_m2": 11, "terrace_faces": "sw", "garden": True, "garden_m2": 1082, "garden_faces": "n", "balcony": False}
    assert _outdoors(Terras="Nee", Tuin="Niet opgegeven", Tuinhuis="Ja", Aantal_terrassen="2") == {"terrace": False}


def test_a_size_or_a_side_says_that_it_is_there_and_no_other_silence_does():
    assert _outdoors(Oppervlakte_terras="8 m²", Oriëntatie_tuin="Oost") == {"terrace": True, "terrace_m2": 8, "garden": True, "garden_faces": "e"}
    assert _outdoors(Oppervlakte_terras="0 m²", Oriëntatie_tuin="Onbekend") == {}, "what nobody filled in"
    assert _outdoors(Terras="Nee", Oppervlakte_terras="0 m²") == {"terrace": False}


def test_of_several_terraces_the_largest_is_kept():
    assert _outdoors(Oppervlakte_terras="6 m²; 8 m²") == {"terrace": True, "terrace_m2": 8}


def test_both_fronts_by_either_portals_label():
    assert _outdoors(Oriëntatie_voorgevel="Noordoost", Oriëntatie_achtergevel="Zuidwest") == {"front_faces": "ne", "back_faces": "sw"}
    assert _outdoors(Oriëntatie_van_de_voorgevel="West", Oriëntatie_van_de_achtergevel="Oost") == {"front_faces": "w", "back_faces": "e"}


def test_every_side_of_the_compass_however_it_is_spelt():
    words = {"n": "Noord", "ne": "Noordoost", "e": "Oost", "se": "Zuidoost", "s": "Zuid", "sw": "Zuidwest", "w": "West", "nw": "Noordwest"}
    assert [_outdoors(Oriëntatie_terras=w)["terrace_faces"] for w in words.values()] == list(words)
    assert {_outdoors(Oriëntatie_terras=w)["terrace_faces"] for w in ("zuid-west", "Zuid West", "ZUIDWEST")} == {"sw"}
