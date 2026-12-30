"""This copy's own settings: house/settings.py, config/my.toml."""

import pytest

from house import settings
from house.settings import ConfigError


@pytest.fixture
def written(tmp_path):
    def write(text):
        file = tmp_path / "my.toml"
        file.write_text(text, encoding="utf-8")
        return file
    return write


def test_without_a_file_nothing_is_on(tmp_path):
    assert settings.read(tmp_path / "my.toml") == settings.Settings(site=None, on=(), contact=None)
    assert settings.agent(tmp_path / "my.toml") == settings.AGENT


def test_the_file_says_the_site_the_readers_and_who_asks(written):
    file = written('site = "https://house.example"\non = ["site-a", "site-b"]\ncontact = "you@example.com"\n')
    assert settings.read(file) == settings.Settings("https://house.example", ("site-a", "site-b"), "you@example.com")
    assert settings.agent(file) == f"{settings.AGENT} (you@example.com)"


@pytest.mark.parametrize("text, own", [("", False), ("only_home = false\n", False), ("only_home = true\n", True)])
def test_a_buyer_says_that_this_will_be_their_only_home(written, text, own):
    assert settings.read(written(text)).only_home is own


@pytest.mark.parametrize("text, word", [
    ('only_home = "yes"', "true or false"), ("only_home = 1", "true or false"),
    ('on = ["site-a"]', "contact"), ('on = ["site-a"]\ncontact = " "', "contact"),      # who asks is said to every site that is asked
    ('on = "site-a"', "on must be a list"), ("on = [1]", "on must be a list"), ('on = ["site-a", "site-a"]\ncontact = "x"', "each once"),
    ('contact = "a\\nb"', "contact"), ("contact = 3", "contact"), ('contact = "é"', "contact"),       # it goes into a header
    ('site = "house.example"', "https://"), ('sources = ["site-a"]', "unknown sources"), ("on = [", "cannot be read")])
def test_a_file_that_is_wrong_says_what(written, text, word):
    file = written(text)
    with pytest.raises(ConfigError, match=word):
        settings.read(file)
    assert settings.agent(file) == settings.AGENT, "a question to a map does not wait for it"
