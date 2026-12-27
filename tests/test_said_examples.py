"""Check the examples in comments and prompts against the rules they illustrate."""

import json
import re
from pathlib import Path

import pytest

from house import judge, schema, screen
from house.sun import orient

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def read():
    return lambda name: (ROOT / name).read_text(encoding="utf-8")


def between(text: str, start: str, end: str) -> str:
    """A stretch of a comment or a prompt as one line, without the marks a comment has."""
    assert text.count(start) == 1, start
    return " ".join(re.sub(r"\s*\n\s*#?\s*", " ", text.split(start)[1].split(end)[0]).split())


def test_the_phrases_that_a_standout_may_be_are_taken(read):
    text = read("house/schema.py")
    may = re.findall(r'"([^"]+)"', between(text, "look at the photos:", "all stay."))
    assert len(may) == 5, may
    for phrase in [*may, *re.findall(r'"([^"]+)"', between(text, "An area measures the part its stretch names,", "and never"))]:
        assert schema._standout(phrase) == [], phrase


def test_the_assessor_is_shown_answers_that_stand(read):
    text = read(".claude/agents/assessor.md")
    example = json.loads(text.split("```json\n", 1)[1].split("```", 1)[0])
    assert schema.check_verdict(example, "assess") == []
    standouts = re.findall(r"`([^`]+)`", between(text, "- `standout`:", "Never its"))
    whys = re.findall(r"`([^`]+)`", between(text, "  Good:", "Bad:"))
    labels = re.findall(r"`([^`]+)`", between(text, "sentences, no full stops:", "`unknowns` are"))
    notes = re.findall(r'"([^"]+)"', between(text, "at most 80 characters, not a sentence:", "**What to look"))
    energy = re.findall(r"`(Flanders[^`]+)`", re.sub(r"\n +", " ", text))
    assert [len(x) for x in (standouts, whys, labels, notes, energy)] == [2, 1, 3, 3, 2]
    for key, some in (("standout", standouts), ("why", whys), ("energy", energy)):
        for phrase in some:
            assert schema.check_verdict({**example, key: phrase}, "assess") == [], phrase
    for phrase in labels:
        assert schema.check_verdict({**example, "tradeoffs": [phrase]}, "assess") == [], phrase
    for phrase in notes:
        assert schema.check_verdict({**example, "fit": {**example["fit"], "location": {"score": 3, "basis": "facts", "note": phrase}}}, "assess") == [], phrase


def test_the_ads_that_disagree_stand_in_an_input_as_the_assessor_is_told(read):
    shown = json.loads("{" + re.search(r"`(\"bedrooms\": \{[^`]+\})`", read(".claude/agents/assessor.md"))[1] + "}")
    ads = [({"source": s, "key": f"{s}:1"}, {"bedrooms": n}) for s, n in shown["bedrooms"].items()]
    assert len(ads) == 2 and judge._merge("bedrooms", ads, {}) == shown["bedrooms"]


def test_the_screener_is_shown_places_as_its_rows_have_them(read):
    some = re.findall(r'"([^"]+)"', between(read(".claude/agents/screener.md"), "places, in the order they were added (", ")"))
    assert len(some) == 2
    for said in some:
        name, _, near, km = re.fullmatch(r"(\w+)(: (\w+))? ([\d.]+) km", said).groups()
        assert screen._where({"places": [{"name": name, "km": float(km), **({"nearest": near} if near else {})}]}) == [said]


def test_the_orienter_is_shown_names_and_an_answer_that_fit(read):
    text = read(".claude/agents/orienter.md")
    shape = json.loads(orient.SCHEMA.read_text(encoding="utf-8"))
    example = json.loads(text.split("```json\n", 1)[1].split("```", 1)[0])
    names = re.findall(r'"([^"]+)"', between(text, "- `named`:", "It has to be"))
    assert len(names) == 2
    for name in names:
        example["rooms"][0]["named"] = name
        assert schema.validate(example, shape) == []
