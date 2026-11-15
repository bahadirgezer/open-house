import pytest

from house.config import load
from house.fetch import ConfigError

EXAMPLE = "config/search.example.toml"


def test_the_example_file_loads():
    s = load(EXAMPLE)
    assert [(a.postcode, a.town) for a in s.areas] == [("2000", "antwerpen"), ("2800", "mechelen"), ("2801", "heffen")]
    assert (s.price_min, s.price_max, s.bedrooms_min) == (None, 510000, 2)
    assert s.types == ("house", "apartment") and s.sources == ("site-a", "site-b"), "those that are on"


def test_wants_never_rejects_on_a_missing_field():
    s = load(EXAMPLE)
    assert s.wants({"postcode": "2800", "price": 450000, "bedrooms": 3, "type": "house"})
    assert s.wants({"postcode": "2800", "price": None, "bedrooms": None, "type": None})
    assert s.wants({})
    assert not s.wants({"postcode": "2018"})
    assert not s.wants({"postcode": "2800", "price": 510001})
    assert not s.wants({"postcode": "2800", "bedrooms": 1})
    assert not s.wants({"postcode": "2800", "type": "garage"})


AREA = '\n[[areas]]\npostcode = "2800"\ntown = "mechelen"\n'


@pytest.mark.parametrize("body, word", [
    ('types = ["house"]', "areas"),
    ('types = ["castle"]' + AREA, "castle"),
    ('sources = ["funda"]' + AREA, "funda"),
    ('[[areas]]\npostcode = 2800\ntown = "mechelen"\n', "postcode"),
])
def test_a_bad_file_names_what_is_wrong(tmp_path, body, word):
    f = tmp_path / "search.toml"
    f.write_text(body)
    with pytest.raises(ConfigError, match=word):
        load(f)
