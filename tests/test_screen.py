"""Before a judge with photos: the lines of a hunt's guidance that code can apply (house/rules.py), and the text
screener's answer, checked (house/screen.py)."""

import json
import re

from house import judge, rules, schema, screen
from tests.homes import HOME_ID, OWNERS, WHERE, home, listing

# The line of a guidance that switches a rule on.
HOME = "A home to live in ourselves"





# Made-up words: that line, a long paragraph with curly marks, a line of trade-offs.
WORDS = HOME + """, in or around Mechelen or Antwerp.

I’m the one who takes the train each morning, and the bike to the station is part of it. That’s forty minutes a day, so a shorter way there counts for a lot with us. It needn’t be next door.

A quiet street, please: we’ve had a bus stop under the window for six years.

A cellar is welcome, but no reason to say no.

Sun and garden trade against each other: garden + evening sun = great; a terrace with sun = fine; no garden and no sun either = not ok.

Works count. A new bathroom goes on top of what we pay; it is no reason to turn a home down."""

FAR = dict(lat=51.0900, lon=4.4300, postcode="2801")          # between the two towns: past the limit from every station
NEAR = {k: WHERE[k] for k in ("lat", "lon", "postcode")}


def doc(**at):
    return judge.build_input(home(listings=[listing(**at)], **{k: v for k, v in at.items() if k in ("lat", "lon", "postcode")}), OWNERS).doc


# ---------------------------------------------------------------- the hunt's lines, applied by code

# There is no rule on the ride: a home past a place's limit is outside the hunt's search, and the queue never reads it
# (tests/test_queue_places.py).
ANNUITY = "Verkoop op lijfrente, bewoond door de verkoper."


def test_a_rule_is_on_only_while_the_words_hold_its_line():
    without = WORDS.replace(HOME, "A place for us")

    assert rules.check(doc(**NEAR, description=ANNUITY), without) is None
    assert rules.version(without) != rules.version(WORDS)


def test_an_annuity_or_bare_ownership_is_no_home_to_live_in():
    drop = rules.check(doc(**NEAR, description=ANNUITY), WORDS)

    assert drop is not None and drop.rule == "home" and "lijfrente" in drop.evidence
    assert drop.line == HOME
    v = drop.verdict()
    assert schema.check_verdict(v, "screen") == []
    assert (v["tier"], v["rule"]) == ("no", drop.line)
    assert rules.check(doc(**NEAR), WORDS) is None, "an ad that sells a home"
    assert rules.check(doc(**FAR), WORDS) is None, "far is no rule's: Station's limit leaves it out of the search"


# ---------------------------------------------------------------- the text screen

def test_a_screen_row_is_one_line_of_facts_and_the_start_of_the_ad():
    line = screen.row(doc(**NEAR))

    assert "\n" not in line and line.startswith(HOME_ID + " | ")
    assert "Station: Mechelen 2.7 km" in line and "garage" in line and "rijwoning met drie slaapkamers" in line
    assert "Voorbeeldstraat" not in line          # the screener needs no address
    assert len(line.split(" | ")) == 14


def test_an_ad_that_writes_a_bar_does_not_add_a_field_to_its_row():
    line = screen.row(doc(**NEAR, description="Ruime woning | tuin | garage"))

    assert len(line.split(" | ")) == 14 and line.endswith("Ruime woning / tuin / garage")


def test_an_unknown_is_a_question_mark_in_the_row():
    blind = judge.build_input(home(listings=[listing(lat=None, lon=None)], lat=None, lon=None), OWNERS).doc

    line = screen.row(blind)

    assert "Station ? km" in line and "Centre ? km" in line


def test_a_row_is_these_bytes():
    """The screener's lines are read by a model: a change of one byte is a change of what it reads."""
    facts = (" | house | €445000 | {bed} bed | 140 m² | €3179/m² | EPC B 118 kWh/m² | garage ?, indoor ?, outdoor ?"
             " | built ? | condition ? | pc 2800 | Te koop: rijwoning met drie slaapkamers en een zonnig tuintje. "
             "De keuken is van 2022. Energielabel B. Het station ligt op tien minuten fietsen.")
    pair = home(listings=[listing(), listing(source="site-e", source_id="K7Q2X", bedrooms=4)])
    two_ads = judge.build_input(pair, OWNERS, plain=True).doc

    assert screen.row(doc(**NEAR)) == HOME_ID + " | Station: Mechelen 2.7 km | Centre: Mechelen, Grote Markt 1.5 km" + facts.format(bed="3")
    assert screen.row(doc(lat=None, lon=None)) == HOME_ID + " | Station ? km | Centre ? km" + facts.format(bed="3")
    assert screen.row(two_ads) == HOME_ID + " | Station: Mechelen 2.7 km | Centre: Mechelen, Grote Markt 1.5 km" + facts.format(bed="3/4")
    assert screen.row(judge.build_input(pair, OWNERS).doc) == screen.row(doc(**NEAR)), "the text says three"


def places_doc(*places):
    d = doc(**NEAR)
    d["around"] = {"places": list(places), "price_per_m2": d["around"]["price_per_m2"]}
    return d


SCHOOL_AND_STATION = ({"name": "School", "km": 1.8}, {"name": "Station", "km": 2.4, "nearest": "Mechelen"})


def test_a_hunt_with_places_gets_one_part_per_place_in_the_order_added():
    parts = screen.row(places_doc(*SCHOOL_AND_STATION)).split(" | ")

    assert parts[1:3] == ["School 1.8 km", "Station: Mechelen 2.4 km"]
    assert parts[3:] == screen.row(doc(**NEAR)).split(" | ")[3:]


def test_one_place_or_three_moves_no_other_fact():
    one = screen.row(places_doc({"name": "School", "km": 0.6})).split(" | ")
    three = screen.row(places_doc({"name": "School", "km": 0.6}, {"name": "Work", "km": None},
                                  {"name": "Family", "km": 12.0})).split(" | ")

    assert (len(one), len(three)) == (13, 15)
    assert three[1:4] == ["School 0.6 km", "Work ? km", "Family 12.0 km"]
    assert one[2:] == three[4:]


def test_a_bar_in_a_place_or_location_name_never_adds_a_part():
    line = screen.row(places_doc({"name": "A|B", "km": 1.0, "nearest": "C|D"}))

    assert "A/B: C/D 1.0 km" in line and len(line.split(" | ")) == 13


def test_the_screeners_own_examples_are_what_a_row_writes():
    prompt = (judge.ROOT / ".claude" / "agents" / "screener.md").read_text(encoding="utf-8")

    school, station = SCHOOL_AND_STATION
    named = re.search(r'"Station: (\w+) 2\.4 km"', prompt)       # whichever station it names
    assert named
    for part in screen.row(places_doc(school, {**station, "nearest": named[1]})).split(" | ")[1:3]:
        assert f'"{part}"' in prompt, part


def keep(*ids):
    return [{"id": i, "keep": True} for i in ids]


def test_an_answer_names_every_home_once():
    assert screen.problems(keep("p_a", "p_b"), ["p_a", "p_b"], WORDS) == []
    assert screen.problems(keep("p_a"), ["p_a", "p_b"], WORDS) == ["p_b: is missing; answer for every home exactly once"]
    assert screen.problems(keep("p_a", "p_a", "p_b"), ["p_a", "p_b"], WORDS) == ["p_a: is answered 2 times; answer for it once"]
    assert screen.problems(keep("p_a", "p_x"), ["p_a"], WORDS) == ["p_x: is no home of this screen"]
    assert screen.problems({"p_a": True}, ["p_a"], WORDS) == ["the answer: must be a JSON array, one object per home"]


def test_a_drop_quotes_the_hunts_words_and_names_the_known_value():
    good = {"id": "p_a", "keep": False, "why": "Student room: no home to live in",
            "rule": HOME, "evidence": "the ad: kot voor student"}
    assert screen.problems([good], ["p_a"], WORDS) == []

    made_up = {**good, "rule": "No student rooms"}
    assert screen.problems([made_up], ["p_a"], WORDS) == [
        'p_a.rule: "No student rooms" is not in the hunt\'s guidance; quote the line it breaks exactly as written']
    assert screen.problems([{**good, "evidence": ""}], ["p_a"], WORDS) == [
        "p_a.evidence: is empty; name the known value that breaks the line"]
    assert screen.problems([{**good, "why": "x\ny"}], ["p_a"], WORDS) == ["p_a.why: is more than one line; write one line"]
    assert screen.problems([{"id": "p_a", "keep": "no"}], ["p_a"], WORDS) == ["p_a.keep: must be true or false"]


def test_a_quote_may_differ_from_the_hunts_words_in_case_spaces_and_quote_marks():
    drop = {"id": "p_a", "keep": False, "why": "No garden, and the living room faces north",
            "rule": "no garden and no sun  either = NOT ok", "evidence": "garden: none, front to the north"}
    assert screen.problems([drop], ["p_a"], WORDS) == []
    drop2 = {**drop, "rule": "I'm the one who takes the train each morning"}      # a straight quote for the curly one
    assert screen.problems([drop2], ["p_a"], WORDS) == []


def test_the_screener_is_its_own_judge(tmp_path):
    """Changing the screener re-screens its own drops; it does not send every assessed home back."""
    import shutil
    for rel in ("config", ".claude/agents", "schema"):
        shutil.copytree(judge.ROOT / rel, tmp_path / rel)
    photo, text = judge.judge_version(WORDS, tmp_path), judge.screen_version(WORDS, tmp_path)
    (tmp_path / ".claude/agents/screener.md").write_text("---\nname: screener\n---\nchanged\n")
    assert judge.judge_version(WORDS, tmp_path) == photo
    assert judge.screen_version(WORDS, tmp_path) != text
    assert json.dumps(text) != json.dumps(photo)
