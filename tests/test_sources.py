"""The registry of property sites and their readers: house/sources/__init__.py, schema/sources.json."""

import shutil
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from house import config, settings, sources
from house.settings import ConfigError

ROOT = Path(__file__).resolve().parent.parent
really_on = sources.on      # what conftest.py puts two names in place of


@pytest.fixture
def three(monkeypatch, tmp_path):
    """A registry of three sites, the third without a reader; and the settings file, to write."""
    readers = {"site-a": SimpleNamespace(large=lambda url: url.replace("/small/", "/large/")), "site-b": SimpleNamespace()}
    monkeypatch.setattr(sources, "SOURCES", readers)
    monkeypatch.setattr(sources, "NAMES", ("site-a", "site-b", "site-c"))
    monkeypatch.setattr(settings, "FILE", tmp_path / "my.toml")
    return settings.FILE


def test_a_site_has_a_name_a_label_and_what_is_known_of_it():
    assert len(set(sources.NAMES)) == len(sources.NAMES)
    for s in sources.REGISTRY:
        assert s.keys() <= {"name", "label", "by_mail", "uncounted", "gives"} and s["name"] and s["label"]
        assert all(0 < n < 100 for n in s.get("gives", {}).values())
    assert set(sources.BY_MAIL) <= set(sources.UNCOUNTED), "a mail says nothing of the ads it does not show"


def test_a_reader_is_what_its_name_says_and_one_that_is_not_there_is_none():
    assert set(sources.SOURCES) <= set(sources.NAMES) and len(sources.SOURCES) == len(list(sources.SOURCES))
    for name, module in sources.SOURCES.items():
        assert module.NAME == name and (hasattr(module, "from_mail_dir") if name in sources.BY_MAIL else module.search and module.detail)
    for name in ("base", "site-a", "", "../config"):
        assert name not in sources.SOURCES and sources.SOURCES.get(name) is None


def test_the_readers_that_are_on_are_the_ones_the_settings_name(three):
    assert really_on() == (), "none until one is named"
    three.write_text('on = ["site-b", "site-a"]\ncontact = "you@example.com"\n', encoding="utf-8")
    assert really_on() == ("site-a", "site-b"), "in the registry's order"
    three.write_text('on = ["site-b", "site-c"]\ncontact = "you@example.com"\n', encoding="utf-8")
    with pytest.raises(ConfigError, match="no reader called site-c; there are site-a, site-b"):
        really_on()


def test_with_none_on_it_is_said_which_there_are(three, monkeypatch):
    assert "site-a, site-b" in sources.none_on() and "contact" in sources.none_on() and "config/my.toml" in sources.none_on()
    monkeypatch.setattr(sources, "SOURCES", {})
    assert sources.none_on() == "no property site is read: this copy has no reader (house/sources/)"


def test_a_photo_is_asked_for_as_large_as_its_reader_knows_it(three):
    assert sources.large("https://x.example/small/1.jpg") == "https://x.example/large/1.jpg"
    assert sources.large("https://y.example/1.jpg") == "https://y.example/1.jpg"


def test_a_file_may_name_readers_that_there_are(three, tmp_path):
    file = tmp_path / "search.toml"
    area = '[[areas]]\npostcode = "2800"\ntown = "Mechelen"\n'
    file.write_text('sources = ["site-b"]\n' + area, encoding="utf-8")
    assert config.load(file).sources == ("site-b",)
    file.write_text('sources = ["site-c"]\n' + area, encoding="utf-8")
    with pytest.raises(ConfigError, match="site-c"):
        config.load(file)


def ask(tree, *argv):
    env = {"PATH": "/usr/bin:/bin", "HOUSE_OUT": str(tree / "out"), "PYTHONDONTWRITEBYTECODE": "1"}
    done = subprocess.run([sys.executable, *argv], cwd=tree, env=env, capture_output=True, text=True, timeout=60)
    return done.returncode, done.stdout.strip(), done.stderr.strip()


def test_the_program_starts_with_no_reader_and_none_is_imported_before_it_is_asked_for(tmp_path):
    code, said, wrong = ask(ROOT, "-c", "import sys, house.__main__; print(*[m for m in sys.modules if m.startswith('house.sources.')])")
    assert (code, said) == (0, "house.sources.base"), wrong

    for part in ("house", "schema", "config"):
        shutil.copytree(ROOT / part, tmp_path / part, ignore=shutil.ignore_patterns("__pycache__", "my.toml"))
    for file in (tmp_path / "house" / "sources").iterdir():
        if file.name not in ("__init__.py", "base.py"):
            file.unlink()
    assert ask(tmp_path, "-m", "house", "next") == (0, "run: uv run python -m house start", "")
    assert ask(tmp_path, "-m", "house", "start", "--collect")[:2] == (2, "not started: no property site is read: this copy has no reader (house/sources/)")
    code, said, _ = ask(tmp_path, "-m", "house", "start")
    assert code == 1 and "name your site in config/my.toml" in said, "what it needs first is said"
    code, _, wrong = ask(tmp_path, "-m", "house", "collect", "--config", "config/search.example.toml", "--out", "x.json")
    assert code == 2 and wrong.endswith("this copy has no reader (house/sources/)")


def test_collect_checks_the_whole_scope_before_asking_any_site(three, tmp_path, monkeypatch, capsys):
    from house import __main__ as cli

    monkeypatch.setattr(sources, "on", really_on)
    scope = tmp_path / "search.toml"
    scope.write_text('sources = ["site-b", "site-a", "site-b"]\n[[areas]]\npostcode = "2800"\ntown = "Mechelen"\n')
    args = ["collect", "--config", str(scope), "--out", str(tmp_path / "out.json")]
    opened = []
    monkeypatch.setattr(cli.fetch, "transport_from_env", lambda: opened.append("transport"))
    asked = []

    def collect(cfg, *args, **kwargs):
        asked.append(cfg.sources)
        return {"listings": [], "seen": [], "health": []}

    monkeypatch.setattr(cli.house.collect, "collect", collect)
    three.write_text('on = ["site-b"]\ncontact = "you@example.com"\n')
    assert cli.main(args) == 2
    assert capsys.readouterr().err == "house: Switch on site-a in config/my.toml to read it.\n"
    assert not opened and not asked

    three.write_text('on = ["site-a", "site-b"]\n')
    assert cli.main(args) == 2
    assert "contact" in capsys.readouterr().err
    assert not opened and not asked

    three.write_text('on = ["site-a", "site-b"]\ncontact = "you@example.com"\n')
    assert cli.main(args) == 0
    assert asked == [("site-b", "site-a")]
