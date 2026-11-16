"""The verdict schema and the checker: schema/verdict.schema.json, house/schema.py."""

import json
from pathlib import Path

import pytest

from house import schema
from tests.verdicts import FIT_UNKNOWN, facts, fit, screen, verdict


def problems(v, stage="assess", assessor=None):
    return schema.check_verdict(v, stage, assessor_tier=assessor)


def test_the_schema_file_is_json_schema_2020_12_and_names_the_seven_dimensions():
    s = schema.verdict_schema()
    assert s["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert s["properties"]["fit"]["required"] == ["location", "space", "light", "energy", "condition", "outdoor", "price"]
    assert s["additionalProperties"] is False


def test_a_good_verdict_has_no_problems():
    assert problems(verdict()) == []
    assert problems(verdict(fit=fit(location=FIT_UNKNOWN, light=FIT_UNKNOWN)), "final", "opportunity") == []
    assert problems(screen(), "screen") == []


def test_every_problem_is_a_sentence_with_its_path():
    v = verdict(score=120, tier="great", why="", colour="red",
                tradeoffs=["a", "b", "c", "d", "e"], red_flags=["x" * 61],
                fit=fit(light={"score": 5, "basis": "photos", "note": "bright"}))
    got = problems(v)
    assert "score: 120 is more than 100" in got
    assert 'tier: "great" is not one of "opportunity", "maybe", "no"' in got
    assert "why: is empty; it needs at least 1 character" in got
    assert 'colour: is not a field allowed here' in got
    assert "tradeoffs: has 5 items; at most 4" in got
    assert "red_flags[0]: is 61 characters; at most 60" in got
    assert "fit.light.score: 5 is more than 4" in got
    assert len(got) == 7, got


def test_types_including_nullable_and_whole_numbers():
    assert problems(verdict(score="high")) == ['score: "high" is a string; it must be an integer']
    assert problems(verdict(score=61.5)) == ["score: 61.5 is a number; it must be an integer"]
    assert problems(verdict(score=True)) == ["score: true is a boolean; it must be an integer"]
    assert problems(verdict(energy=None)) == []
    assert problems(verdict(energy=7)) == ["energy: 7 is an integer; it must be a string or null"]
    assert problems(verdict(unknowns="garage?")) == ['unknowns: "garage?" is a string; it must be an array']
    assert problems(verdict(fit=fit(space={"score": None, "basis": "maybe", "note": None}))) == [
        'fit.space.basis: "maybe" is not one of "facts", "text", "photos", null']


def test_required_fields_are_named():
    v = verdict()
    del v["why"]
    v["fit"] = fit()
    del v["fit"]["outdoor"]
    del v["fit"]["light"]["note"]
    assert problems(v) == ["why: is missing", "fit.outdoor: is missing", "fit.light.note: is missing"]


def test_basis_is_null_exactly_when_score_is():
    got = problems(verdict(fit=fit(light={"score": 3, "basis": None, "note": None},
                                   outdoor={"score": None, "basis": "photos", "note": "a garden?"})))
    assert got == ["fit.light.basis: is null, but score is 3; say what the score rests on (facts, text or photos)",
                   "fit.outdoor.basis: is photos, but score is null; an unknown rests on nothing, so basis must be null"]


def test_assess_and_final_must_carry_fit_and_a_screen_must_not():
    v = verdict()
    del v["fit"]
    assert problems(v, "assess") == ["fit: is missing; an assess verdict scores all seven dimensions"]
    assert problems(v, "final", "opportunity") == ["fit: is missing; a final verdict scores all seven dimensions"]
    assert problems(screen(fit=fit()), "screen") == ["fit: a screen verdict carries no fit"]


def test_a_screen_only_drops_and_names_its_rule_and_evidence():
    assert problems(screen(tier="maybe"), "screen") == ['tier: a screen verdict can only be "no"; leave every other home to the assessor']
    s = screen()
    del s["rule"]
    s["evidence"] = "x"
    assert problems(s, "screen") == ["rule: is missing; a screen drop must quote the written rule the home breaks"]
    assert problems(verdict(rule="r", evidence="e"), "assess") == [
        "rule: only a screen verdict names a rule", "evidence: only a screen verdict names evidence"]


def test_why_is_one_line():
    assert problems(verdict(why="Good light.\nNo garage.")) == ["why: is more than one line; write one line"]


def test_a_final_may_not_rank_above_the_assessor():
    assert problems(verdict(tier="opportunity"), "final", "maybe") == [
        'tier: "opportunity" is above the assessor\'s "maybe"; a final call may confirm or lower, never raise']
    assert problems(verdict(tier="no"), "final", "opportunity") == []
    assert problems(verdict(tier="maybe"), "final", None) == ["a final verdict needs the assessor's tier to be checked against"]


def test_a_verdict_that_is_not_an_object():
    assert problems([1, 2]) == ["the verdict: [1, 2] is an array; it must be an object"]


def test_the_validator_handles_const_and_min_items_generally():
    s = {"type": "object", "properties": {"v": {"const": 1}, "a": {"type": "array", "items": {"type": "string"}}}}
    assert schema.validate({"v": 2, "a": ["x", 3]}, s) == ["v: 2 is not 1", "a[1]: 3 is an integer; it must be a string"]


# ---------------------------------------------------------------- standout and facts

def without(v, *names):
    return {k: x for k, x in v.items() if k not in names}


def test_an_old_verdict_and_a_screen_still_fit_the_schema():
    """Verdicts stored before standout and facts stay valid; only a new assess or final must carry them."""
    s = schema.verdict_schema()
    assert schema.validate(without(verdict(), "standout", "facts"), s) == []
    assert schema.validate(screen(), s) == []
    assert s["properties"]["facts"]["required"] == ["parking", "parking_price", "tenancy", "let_until"]


def test_assess_and_final_must_carry_standout_and_facts_and_a_screen_must_not():
    old = without(verdict(), "standout", "facts")
    assert problems(old, "assess") == ["standout: is missing; an assess verdict says in one phrase what sets the home apart",
                                       "facts: is missing; an assess verdict says what the ad says of parking and of a tenant"]
    assert problems(old, "final", "opportunity") == [
        "standout: is missing; a final verdict says in one phrase what sets the home apart",
        "facts: is missing; a final verdict says what the ad says of parking and of a tenant"]
    assert problems(screen(standout="Deep garden", facts=facts()), "screen") == [
        "standout: a screen verdict carries no standout", "facts: a screen verdict carries no facts"]


def test_the_standout_is_one_line_of_at_most_40_characters():
    assert problems(verdict(standout="Deep garden,\n300 m² plot")) == ["standout: is more than one line; write one line"]
    assert problems(verdict(standout="x" * 41)) == ["standout: is 41 characters; at most 40"]
    assert problems(verdict(standout="")) == ["standout: is empty; it needs at least 1 character"]
    assert problems(verdict(standout="   ")) == ["standout: is blank; say in one phrase what sets the home apart"]
    assert problems(verdict(standout=None)) == ["standout: null is null; it must be a string"]


STANDS_APART = [
    "Deep garden, 300 m² plot", "Top floor, terrace over the park",
    "Corner house, three façades", "Art deco façade, original mosaics", "Glass across the whole back",
    "Own 20 m² garage", "Duplex with 30 m² roof terrace", "Detached on a 300 m² plot", "Plot of 1.000 m²",
    "Two balconies, 6 m² and 3 m²", "Cellar of 30 m²", "40 m² living room", "Garden: 300 m²",
    "South garden, 40 m deep", "Garden 40 m deep to the south", "Bright, 4 m high ceilings", "Lift, 5th floor, open view",
    "Roof garden off one bedroom", "Bedroom with its own terrace", "Garage and cellar in the price", "Renovated 2022, new roof",
]


@pytest.mark.parametrize("phrase", STANDS_APART)
def test_a_standout_that_sets_the_home_apart_stays(phrase):
    assert len(phrase) <= 40
    assert problems(verdict(standout=phrase)) == []


NAMES_THE_ROW = [
    ("3-bed, south garden", "the bedrooms"), ("Three large bedrooms", "the bedrooms"), ("House with 2 bedrooms", "the bedrooms"),
    ("149 m², south garden", "the m²"), ("Spacious 149 m² loft", "the m²"), ("149 m² with a 40 m² terrace", "the m²"),
    ("Detached, on 300 m²", "the m²"), ("Total 200 m² incl. 50 m² cellar", "the m²"),
    ("EPC A, heat pump", "the energy label"), ("PEB F, needs a renovation", "the energy label"), ("A-label after works", "the energy label"),
    ("Only 95 kWh/m²", "the kWh"), ("168 kWh per m², heat pump", "the kWh"),
    ("600 m from the station", "a distance"), ("1.7 km to the centre", "a distance"), ("5 min walk to the park", "a distance"),
    ("€295k, south garden", "the price"), ("Under 300k", "the price"), ("Lowest €/m² in 2800", "the price"),
    ("3,366/m² for a garden", "the price"), ("Only 295.000 EUR", "the price"),
]


@pytest.mark.parametrize("phrase, what", NAMES_THE_ROW)
def test_a_standout_never_names_what_the_row_already_shows(phrase, what):
    assert len(phrase) <= 40
    got = problems(verdict(standout=phrase))
    assert got and all(p.startswith("standout: names ") for p in got), got
    assert f"standout: names {what}, which the row already shows" in " | ".join(got)


def test_each_thing_the_row_shows_is_named_once_and_the_m2_says_how_to_keep_an_area():
    assert problems(verdict(standout="2-bed, 85 m², EPC B, €250k")) == [
        "standout: names the bedrooms, which the row already shows; say what sets the home apart instead",
        'standout: names the m², which the row already shows; say what sets the home apart instead, '
        'or say what the area measures ("300 m² plot")',
        "standout: names the energy label, which the row already shows; say what sets the home apart instead",
        "standout: names the price, which the row already shows; say what sets the home apart instead"]
    assert problems(verdict(standout="2 km out, 120 kWh")) == [
        "standout: names the kWh, which the row already shows; say what sets the home apart instead",
        "standout: names a distance, which the row already shows; say what sets the home apart instead"]


SHARED_STANDOUT = json.loads((Path(__file__).resolve().parent.parent / "schema" / "standout-cases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", SHARED_STANDOUT["cases"], ids=lambda c: c["text"])
def test_the_site_leaves_out_of_a_row_what_a_standout_may_not_name(case):
    """schema/standout-cases.json: a fit note that names the bedrooms or the living m² is left out
    of the line under a row (site/worker/lib/standout.ts, tested on the same cases). A note may
    be longer than a standout, so the rule is read on its own, without the 40 characters."""
    named = [p.removeprefix("standout: names ").split(",")[0] for p in schema._standout(case["text"])
             if p.startswith("standout: names ")]
    assert [w for w in named if w in ("the bedrooms", "the m²")] == case["names"]


def test_facts_say_what_the_ad_says_and_nothing_else():
    for good in (facts(), facts(parking="included"), facts(parking="none", tenancy="free"),
                 facts(parking="extra"), facts(parking="extra", parking_price=25000),
                 facts(tenancy="let"), facts(tenancy="let", let_until="2027-06")):
        assert problems(verdict(facts=good)) == [], good
    assert problems(verdict(facts=facts(parking="garage"))) == [
        'facts.parking: "garage" is not one of "included", "extra", "none", "unknown"']
    assert problems(verdict(facts=facts(tenancy="rented"))) == [
        'facts.tenancy: "rented" is not one of "free", "let", "unknown"']
    assert problems(verdict(facts=facts(parking="extra", parking_price="€25,000"))) == [
        'facts.parking_price: "€25,000" is a string; it must be an integer or null']
    assert problems(verdict(facts=facts(parking="extra", parking_price=0))) == ["facts.parking_price: 0 is less than 1"]
    assert problems(verdict(facts={**facts(), "floor": 3})) == ["facts.floor: is not a field allowed here"]
    assert problems(verdict(facts=without(facts(), "let_until"))) == ["facts.let_until: is missing"]


def test_a_parking_price_goes_only_with_extra_and_a_lease_end_only_with_let_as_a_month():
    assert problems(verdict(facts=facts(parking="included", parking_price=25000))) == [
        'facts.parking_price: is 25000, but parking is "included"; a price goes only with "extra", else null']
    assert problems(verdict(facts=facts(tenancy="free", let_until="2027-06"))) == [
        'facts.let_until: is "2027-06", but tenancy is "free"; an end goes only with "let", else null']
    for wrong in ("June 2027", "2027-6", "2027-13", "2027-06-30", "27-06"):
        assert problems(verdict(facts=facts(tenancy="let", let_until=wrong))) == [
            f'facts.let_until: "{wrong}" is not a month as YYYY-MM; write it as "2027-06", or null when the ad names no end']


def test_the_assessors_own_example_passes_the_check():
    """The example in its prompt is what a judge copies the shape from: it must pass, as a final too."""
    text = (schema.ROOT / ".claude" / "agents" / "assessor.md").read_text(encoding="utf-8")
    example = json.loads(text.split("```json\n", 1)[1].split("```", 1)[0])
    assert {"standout", "facts"} <= set(example)
    assert problems(example, "assess") == []
    assert problems(example, "final", "maybe") == []
