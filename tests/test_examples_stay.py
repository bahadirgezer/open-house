"""The material of the finished test of the readers stays as it is, to the byte: Lena and Tom's wishes and places, the homes, their photos, the answer key, what the judges made of them and, where they are kept, what the readers answered."""

import hashlib
from pathlib import Path

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"
WHY = ("these files are the material of a finished test (examples/README.md): the readers read them, and their answers and every count stand on their very words. "
       "Put them back as they were. To show other wishes, add a search in examples/searches/. "
       "A new file is not held by this list, and does not fail this test; what a new home needs besides, the other tests of the examples say.")


def held() -> dict[str, str]:
    """The checksum of each file by its path in examples/."""
    return dict(reversed(line.split("  ", 1)) for line in (EXAMPLES / "checksums.txt").read_text(encoding="utf-8").splitlines() if not line.startswith("#"))


def wrong(root: Path) -> list[str]:
    now = {n: hashlib.sha256((root / n).read_bytes()).hexdigest() if (root / n).is_file() else None for n in held()}
    return [f"{'gone' if now[n] is None else 'changed'}: {n}" for n, was in held().items() if now[n] != was]


def test_the_files_of_the_finished_test_are_as_they_were():
    assert not (said := wrong(EXAMPLES)), f"{'; '.join(said)}. But {WHY}"


def test_the_list_holds_every_kind_of_file_the_test_stands_on():
    names = held()
    for one in ("hunt.toml", "wishes.md", "places.toml", "photos.toml", "answer-key.toml"):
        assert one in names
    for folder in ("homes/", "results/", "photos/"):
        assert any(n.startswith(folder) for n in names), folder
