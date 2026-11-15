from dataclasses import replace

from house.listing import Listing, material, region_of, wordless


def test_region_follows_the_postcode():
    got = [region_of(p) for p in ("1000", "1299", "1300", "1500", "3999", "4000", "7999", "8000", "9999")]
    assert got == ["brussels", "brussels", "wallonia", "flanders", "flanders",
                   "wallonia", "wallonia", "flanders", "flanders"]
    assert region_of(None) is None and region_of("abc") is None


def test_key_and_dict_round_trip():
    a = Listing(source="site-a", source_id="90000001", url="https://x", detail="full",
                price=445000, postcode="2801", photos=["a", "b"])
    d = a.to_dict()
    assert d["key"] == "site-a:90000001" and d["region"] == "flanders" and d["bedrooms"] is None
    assert Listing.from_dict(d) == a


OUTDOORS = dict(terrace=True, terrace_m2=12, terrace_faces="sw", balcony=False, garden=True, garden_m2=63, garden_faces="s", front_faces="n", back_faces="s")


def test_what_an_ad_says_of_its_outdoor_space_is_kept_and_is_no_change_of_the_ad():
    """An ad may have been read before these fields were. Read again it is the ad it was: no event, and nothing to judge."""
    plain = Listing(source="site-a", source_id="1", url="https://x", detail="full", price=300000, description="Een huis.", photos=["a"])
    told = replace(plain, **OUTDOORS)
    assert told.fingerprint() == plain.fingerprint() and material(plain.fingerprint(), told.fingerprint()) == []
    assert {k: told.to_dict()[k] for k in OUTDOORS} == OUTDOORS and all(plain.to_dict()[k] is None for k in OUTDOORS)
    before = {k: v for k, v in plain.to_dict().items() if k not in OUTDOORS}
    assert Listing.from_dict(before) == plain, "an ad stored without the fields"
    assert Listing.from_dict({**plain.to_dict(), "said_later": 1}) == plain, "a run from before a field reads an ad stored with it"


def test_an_ad_without_a_sentence_has_no_words():
    words = lambda text: wordless(Listing(source="site-a", source_id="1", url="https://x", detail="full", price=1, description=text).fingerprint())
    assert all(words(t) for t in (None, "", "-", " . ")) and not any(words(t) for t in ("for sale", "Een huis. Met tuin."))
    assert not wordless("") and not wordless("h"), "a fingerprint that cannot be read says nothing"
