"""The things to check that a judge names (house/checks.py): every place they point to is looked up in what the judge read; an entry whose place does not
hold is left out, whole, and said without a word of the ad; and it never costs the rest of the answer."""

import json

import pytest

from house import checks, judge, schema
from tests.homes import OWNERS, home, listing
from tests.verdicts import final, verdict

TEXT = "Ruim appartement met “zonnig” terras.\nHet appartement is verhuurd tot 31 mei 2029.  De garagebox (€ 28.000) is verplicht bij te kopen. Bel 0470 12 34 56."
OLDER = "Lichte flat – vochtplek in de slaapkamer wordt hersteld. Zie www.voorbeeld.be"
DOC = {"listings": [{"ad": 1, "key": "site-a:1", "description": TEXT}, {"ad": 2, "key": "site-b:2", "description": OLDER, "gone": True}, {"ad": 3, "key": "mail:3"}]}
PHOTOS = {1: "https://img.example/a.jpg", 4: "https://img.example/d.jpg"}


def entry(*where, remark="The flat is let until May 2029.", check="Ask for the lease."):
    return {"where": list(where), "remark": remark, "check": check}


def looked(*entries, doc=DOC):
    kept, left = checks.look_up(verdict(checks=list(entries)), doc, PHOTOS)
    return kept["checks"], left


HOLDS = ["Het appartement is verhuurd tot 31 mei 2029.", "verhuurd tot 31 mei 2029", 'met "zonnig" terras', "HET APPARTEMENT IS VERHUURD", "terras. Het appartement",
         "2029. De garagebox (€ 28.000) is verplicht bij te kopen", '"verhuurd tot 31 mei 2029…"']


@pytest.mark.parametrize("words", HOLDS)
def test_words_copied_from_an_ad_are_found_whatever_their_quotes_spaces_and_capitals(words):
    (kept,), left = looked(entry({"ad": 1, "words": words}))
    assert left == [] and kept["remark"] == "The flat is let until May 2029." and kept["check"] == "Ask for the lease."
    (place,) = kept["where"]
    assert (place["ad"], place["listing"]) == (1, "site-a:1") and place["words"].strip('"') in words, "and which ad it is, by what does not move"


FAILS = {
    "the words are not in ad 1": [{"ad": 1, "words": "verhuurd tot 31 mei 2028"}, {"ad": 1, "words": "The flat is let until 31 May 2029"}, {"ad": 1, "words": "verhuurd … mei 2029"},
                                  {"ad": 1, "words": ""}, {"ad": 1, "words": "€ ("}, {"ad": 1}, {"ad": 1, "words": 7}, {"ad": 1, "words": "vochtplek in de slaapkamer"},
                                  {"ad": 1, "words": TEXT * 2}],
    "the words are not in ad 3": [{"ad": 3, "words": "appartement"}],
    "there is no ad 4": [{"ad": 4, "words": "appartement"}],
    "there is no ad 0": [{"ad": 0, "words": "appartement"}],
    "there is no photo 2": [{"photo": 2}],
    "a place has no number": [{"photo": "04"}, {"ad": "1", "words": "appartement"}, {"photo": True}, {"photo": None}],
    "a place is neither words of an ad nor a photo": [{}, {"words": "appartement"}, {"photo": 4, "ad": 1, "words": "appartement"}, "photo 4", None],
}


@pytest.mark.parametrize("why,place", [(why, p) for why, places in FAILS.items() for p in places])
def test_an_entry_whose_place_does_not_hold_is_left_out_whole_and_said_and_the_rest_stays(why, place):
    good = entry({"photo": 4}, remark="A crack runs from the window to the ceiling.")
    kept, left = looked(good, entry({"ad": 1, "words": "verhuurd tot 31 mei 2029"}, place), good)
    assert kept == [{**good, "where": [{"photo": 4, "url": PHOTOS[4]}]}] * 2, "one good place of two is not enough"
    assert left == [f"checks[1]: {why}"], "which entry, and why, without a word of the ad: a session hears it"


def test_no_place_and_a_third_place_say_nothing():
    p = {"photo": 4}
    assert looked(entry(), entry(p, p, p)) == ([], ["checks[0]: one place or two say where it is", "checks[1]: one place or two say where it is"])


@pytest.mark.parametrize("over,why", [
    ({"check": "Call 0470 12 34 56 about it."}, "it holds a phone number"), ({"remark": "Ring +32 470 12 34 56."}, "it holds a phone number"),
    ({"check": "See https://example.com/x"}, "it holds a link"), ({"remark": "More on www.voorbeeld.be"}, "it holds a link"), ({"check": "Look at voorbeeld.be first"}, "it holds a link")])
def test_an_entry_that_would_lead_its_reader_somewhere_is_left_out(over, why):
    assert looked(entry({"photo": 4}, **over)) == ([], [f"checks[0]: {why}"])
    ad = entry({"ad": 1, "words": "Bel 0470 12 34 56"}) if "phone" in why else entry({"ad": 2, "words": "Zie www.voorbeeld.be"})
    assert looked(ad) == ([], [f"checks[0]: {why}"]), "nor does it stand in the words it copies"


@pytest.mark.parametrize("said", ["€361,000 with the place, €19,000 on top.", "387 kWh/m² near 400; 2017, 2029-05.", "Ask for 3 quotes of 12.500 to 28.000 euros."])
def test_sums_and_years_are_no_phone_number(said):
    assert looked(entry({"photo": 4}, remark=said))[1] == []


def test_an_answer_without_the_field_stays_as_it_is():
    v = verdict()
    assert checks.look_up(v, DOC, PHOTOS) == (v, [])
    assert looked() == ([], []), "and an empty list is an answer"


def test_photos_are_told_apart_by_the_number_in_their_file_s_name():
    urls = [f"https://img.example/{i}.jpg" for i in range(1, 6)]
    assert checks.numbered(["out/photos/p/01.jpg", "out/photos/p/04.jpg", "out/photos/p/09.jpg", "out/photos/p/plan.jpg"], urls) == {1: urls[0], 4: urls[3]}, "02 and 03 could not be read"
    assert checks.numbered(None, urls) == {}


def test_the_final_call_is_shown_them_by_the_numbers_of_its_own_files():
    """An assessor who opened no photo counted those of the reading, and the final call's files have the numbers of the ads' own order."""
    first = [entry({"photo": 7, "url": PHOTOS[4]}, {"photo": 2, "url": "https://img.example/gone.jpg"}), entry({"ad": 1, "listing": "site-a:1", "words": "verhuurd"})]
    given = checks.given(first, PHOTOS)
    assert given[0]["where"] == [{"photo": 4, "url": PHOTOS[4]}, {"url": "https://img.example/gone.jpg"}] and given[1] == first[1]
    assert first[0]["where"][0]["photo"] == 7 and checks.given(None, PHOTOS) == []


def test_the_code_and_the_schemas_hold_the_same_number_of_entries():
    at_most = lambda s: s["properties"]["checks"]["maxItems"]
    assert (at_most(schema.verdict_schema()), at_most(schema.final_schema())) == (checks.ENTRIES, 2)


def test_what_the_final_call_adds_stands_last_and_the_assessors_weightiest_stay():
    first, second = [{"remark": f"a{i}"} for i in range(1, 6)], [{"remark": "b1"}, {"remark": "b2"}]
    assert [r["remark"] for r in checks.joined(first, second)] == ["a1", "a2", "a3", "b1", "b2"]
    assert checks.joined(first[:2], second[:1]) == [*first[:2], second[0]] and checks.joined(first, None) == first and checks.joined(None, second) == second


def test_what_is_kept_fits_the_schema_and_the_judge_s_own_document():
    """The numbers are given to the judge alone: the stored input, and its hash, are as before."""
    h = home(listings=[listing(source_id="1", description=TEXT), listing(source="site-b", source_id="2", description=OLDER)])
    inp = judge.build_input(h, OWNERS)
    doc = judge.for_judge(inp, {"files": ["out/photos/p/01.jpg", "out/photos/p/04.jpg"], "of": 20, "read": 2})
    assert [l["ad"] for l in doc["listings"]] == [1, 2] and "ad" not in inp.doc["listings"][0] and json.loads(inp.text) == json.loads(judge.canonical(inp.doc))
    v, left = checks.look_up(verdict(checks=[entry({"ad": 2, "words": "vochtplek in de slaapkamer"}, {"photo": 4})]), doc, checks.numbered(doc["photos"], inp.photo_urls))
    assert left == [] and v["checks"][0]["where"] == [{"ad": 2, "listing": doc["listings"][1]["key"], "words": "vochtplek in de slaapkamer"}, {"photo": 4, "url": inp.photo_urls[3]}]
    assert schema.check_verdict(v, "assess") == []
    own, left = checks.look_up(final(checks=[entry({"photo": 1})]), doc, checks.numbered(doc["photos"], inp.photo_urls))
    assert left == [] and schema.check_answer(own, "final", "opportunity") == []
