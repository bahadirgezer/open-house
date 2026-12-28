"""tools/leakcheck.py: what may stand in no public file. Whatever it looks for is put together here, so that this file passes it."""

import base64
import gzip

import pytest

from tools import leakcheck

HEX = "0123456789abcdef"


@pytest.mark.parametrize("text, kind", [
    ("write to z.q" + chr(64) + "mail.be", "e-mail"),
    (f"call 04{70} 12 34 56", "phone"),
    ("".join(("/Us", "ers/zq/x")), "home folder"),
    ("account " + HEX + HEX, "id"),
    ("".join(("h_", "ab1cd2ef3g")), "id"),
    ("".join(("npm", "_a1B2c3D4e5F6g7H8i9J0")), "secret"),
    ("".join(("51.12", "345, 4.12", "345")), "coordinates"),
    ("".join(("51,12", "345; 4,12", "345")), "coordinates"),
    ("".join(("?at=51.12", "345%2C4.12", "345")), "coordinates"),
    ("".join(("4,12", "345,51,12", "345")), "coordinates"),
    ("".join(("1,2345 51,12", "345 4,12", "345")), "coordinates"),
    ("".join(("lat 51,12", "345 lon 4,12", "345")), "coordinates"),
    ("a" + chr(0x200B) + "b", "hidden"),
])
def test_a_shape_is_found_in_a_text_in_a_gzip_and_in_a_name(text, kind):
    assert kind in {k for _, k, _ in leakcheck.findings("a.md", text.encode())}
    assert kind in {k for _, k, _ in leakcheck.findings("a.gz", gzip.compress(text.encode(), mtime=0))}
    assert kind in {k for _, k, _ in leakcheck.findings(text, b"")}


@pytest.mark.parametrize("text", ["me@example.com", "h_t000000000", "51.028, 4.473", "a word like any other", "51,234, 4,567", "from 51,2345 to 74,1234"])
def test_what_is_plainly_made_up_passes(text):
    assert leakcheck.findings("a.md", text.encode()) == []


PIN = "".join(("51.0", "1234, 4.4", "4321"))            # inside the box below; and three more, each past one of its sides
BOX = "coordinates\ttests/*\tbox 50.99 to 51.03, 4.40 to 4.50\tmade-up pins round a town"


@pytest.mark.parametrize("name, pin, fine", [
    ("tests/a.py", PIN, True), ("tests/a.py", "".join(("4.4", "4321, 51.0", "1234")), True), ("house/a.py", PIN, False),
    ("tests/a.py", "".join(("51.0", "3123, 4.4", "4321")), False), ("tests/a.py", "".join(("50.9", "8999, 4.4", "4321")), False), ("tests/a.py", "".join(("51.0", "1234, 4.5", "0123")), False),
])
def test_a_box_allows_the_pins_inside_it_and_no_other(name, pin, fine):
    (_, _, kind, words, why), = leakcheck.judged({name: f"at {pin}".encode()}, leakcheck.allowed(BOX))
    assert (kind, words, why is not None) == ("coordinates", pin, fine)


@pytest.mark.parametrize("words", ["box 50.99 to 51.03", "box 49.5 to 51.5, 2.5 to 6.4", "box 51.03 to 50.99, 4.40 to 4.50", "box round a town", "box 50.99 to 51.03, 4.40 to 4.80"])
def test_a_box_is_four_numbers_and_no_larger_than_a_town(words):
    with pytest.raises(SystemExit, match="a box is"):
        leakcheck.allowed(BOX.replace("box 50.99 to 51.03, 4.40 to 4.50", words))


def test_a_box_is_for_pins_alone():
    with pytest.raises(SystemExit, match="a box is"):
        leakcheck.allowed(BOX.replace("coordinates", "id"))


def test_a_file_that_nothing_can_read_and_a_dead_link():
    assert [k for _, k, _ in leakcheck.findings("a.bin", b"a\x01b")] == ["unread"]
    files = {"docs/a.md": b"[b](b.md) [c](c.md) [d](../x.py)", "docs/b.md": b"", "x.py": b""}
    assert [(name, words) for name, _, _, words, _ in leakcheck.judged(files, [])] == [("docs/a.md", "c.md")]


def test_a_line_for_every_word_of_a_file_is_for_one_kind_in_that_file():
    """How a table of a whole region passes this check: its points, and nothing else that it holds."""
    line = leakcheck.allowed("coordinates\thouse/region.json\t*\ta table of the whole region\n")[0]
    assert leakcheck.covers(line, "house/region.json", "coordinates", PIN)
    assert not leakcheck.covers(line, "house/other.json", "coordinates", PIN)
    assert not any(leakcheck.covers(line, "house/region.json", kind, "x") for kind in ("phone", "email", "link", "id", "money"))


def test_what_looks_like_an_encoded_field_and_is_none():
    for text in ("const icon = (b64: string) => 1", "import { b64u, encrypt } from './webpush.ts'", 'hash = "sha256:09b640a8c38fd654a0", size = 1'):
        assert not [f for f in leakcheck.findings("a", text.encode()) if f[1] == "hidden"], text


def test_encoded_fields():
    assert any(k == "hidden" for _, k, _ in leakcheck.findings("a", b"base64:" + base64.b64encode(b"opaque")))
    for value in ("".join(("q%255Cu0040", "mail.be")), "".join(("q%2526%252364%253B", "mail.be")), base64.b64encode(b"q" + bytes([64]) + b"mail.be").decode()):
        assert any(k == "e-mail" for _, k, _ in leakcheck.findings("a", f'field="{value}"'.encode()))
    assert any(k == "coordinates" for _, k, _ in leakcheck.findings("a", PIN.replace(", ", "%252C").encode()))


def test_every_exception_has_a_finding():
    """An exception can disclose words long after their last use disappears."""

    text = (leakcheck.ROOT / leakcheck.ALLOW).read_text(encoding="utf-8")
    files = leakcheck.read_files(leakcheck.names_in_tree())
    assert leakcheck.unused(text, leakcheck.judged(files, [])) == []


def test_only_a_full_check_reports_unused_rows_without_repeating_the_words(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(leakcheck, "ROOT", tmp_path)
    (tmp_path / "tools").mkdir()
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests/a.py").write_text(PIN)
    (tmp_path / leakcheck.ALLOW).write_text(f"# pins\n{BOX}\n\ncoordinates\ttests/gone.py\t{PIN}\tgone\ncoordinates\t{leakcheck.ALLOW}\t*\tthis list\n")
    assert leakcheck.main(["tests/a.py"]) == 0
    assert capsys.readouterr().out == ""
    assert leakcheck.main([]) == 1
    assert capsys.readouterr().out == f"{leakcheck.ALLOW}:4: unused coordinates exception for tests/gone.py\n"
