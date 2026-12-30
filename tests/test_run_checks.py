"""The two judges of one run: the first judge's words stay, the second confirms them or lowers the home (house/judge.py after_final), and every place that a
thing to check names is looked up on the way (house/checks.py)."""

import json
import shutil
from pathlib import Path

import pytest

from house import judge
from tests.homes import DAY, OWNERS, WORDS, home, listing
from tests.test_photos import JPEG
from tests.test_run import A_MAYBE, B_FINAL, B_OPP, NOW, OWNER_HUNT, RUN_ID, World, drive, homes, in_tmp, judges  # noqa: F401
from tests.verdicts import facts, final, verdict

STAIN = {"where": [{"photo": 2}], "remark": "A brown stain below the window.", "check": "Ask what caused it."}
GARDEN = {"where": [{"ad": 1, "words": "een zonnig tuintje"}, {"photo": 1}], "remark": "The garden lies behind a tall wall.", "check": "Look when the sun reaches it."}
GUESSED = {"where": [{"ad": 1, "words": "de tuin ligt op het noorden"}], "remark": "The garden faces north.", "check": "Ask."}
NO_SUCH_PHOTO = {"where": [{"photo": 9}], "remark": "A crack in the hall.", "check": "Ask."}
PHOTO = "https://img.site-a.example/2/{:02d}.jpg".format
KEPT = [{**STAIN, "where": [{"photo": 2, "url": PHOTO(2)}]},
        {**GARDEN, "where": [{"ad": 1, "listing": "site-a:2", "words": "een zonnig tuintje"}, {"photo": 1, "url": PHOTO(1)}]}]


def verdicts(w: World) -> dict:
    return {(v["property_id"], v["stage"]): v for body in w.site.ingests() for v in body.get("verdicts", [])}


def test_an_entry_that_points_to_nothing_is_left_out_and_said_and_the_answer_is_not_asked_again():
    w = World(site_homes=homes()[1:], photo=JPEG)
    said = "\n".join(drive(w, {("p_b", "assess"): [{**B_OPP, "tier": "maybe", "score": 70, "checks": [STAIN, GUESSED, GARDEN, NO_SUCH_PHOTO]}]}))
    sent = verdicts(w)["p_b", "assess"]
    assert sent["raw"]["checks"] == KEPT and "checks" not in {k for k in sent if k != "raw"}, "in the answer as it is stored; the site's row is as it was"
    lines = [l for l in said.splitlines() if l.startswith("left out of ")]
    assert lines == [f"left out of {OWNER_HUNT}:p_b assess: checks[1]: the words are not in ad 1", f"left out of {OWNER_HUNT}:p_b assess: checks[3]: there is no photo 9"]
    assert "refused:" not in said and "noorden" not in "".join(lines), "no word of an ad, nor of an answer about it, is said to the session"
    kept = json.loads(Path(f"out/run/{RUN_ID}/{OWNER_HUNT}/p_b/assess.left-out.json").read_text(encoding="utf-8"))
    assert kept == {"why": [l.split(" assess: ")[1] for l in lines], "checks": [STAIN, GUESSED, GARDEN, NO_SUCH_PHOTO]}, "what the judge wrote can be read back"


NEW_BUILD = "Nieuwbouwwoning met tuin. Grond: € 100.000. Constructiewaarde: € 400.000, excl. 21% btw. Oplevering in 2027."
VAT = {"ad": 1, "vat": "on_top", "rate": 21, "lower": None, "part": "building", "land": 100_000, "building": 400_000, "share": None, "total": None, "quote": "Constructiewaarde: € 400.000, excl. 21% btw"}
ON_TOP = {"listing": "site-a:2", "vat": "on_top", "rate": 21, "lower": None, "part": "building", "per_cent": 16.8, "most": False, "quote": VAT["quote"], "chars": len(NEW_BUILD), "edition": 1, "box": 500_000}


def new_build() -> World:
    return World(site_homes=[home(home_id="p_b", listings=[listing(source_id="2", n_photos=2, price=500_000, description=NEW_BUILD)], price=500_000)])


def test_what_the_first_judge_says_of_the_vat_goes_to_the_site_held_against_its_ad_and_the_second_leaves_it():
    w = new_build()
    said = "\n".join(drive(w, {("p_b", "assess"): [{**B_OPP, "facts": facts(vat=VAT)}], ("p_b", "final"): [B_FINAL]}))
    first, second = verdicts(w)["p_b", "assess"], verdicts(w)["p_b", "final"]
    assert first["raw"]["facts"] == second["raw"]["facts"] == facts(vat=ON_TOP)
    assert "left out of" not in said and "vat" not in first


@pytest.mark.parametrize("answer, why", [
    ({**VAT, "building": 390_000}, "it does not hold against the ad"),
    ({**VAT, "quote": "excl. 21 procent btw"}, "it does not hold against the ad"),
    ({**VAT, "ad": 2}, "there is no such ad"),
    ({**VAT, "rate": "21%"}, "it is not of the shape asked for"),
    (VAT["quote"], "it is not of the shape asked for"),
    ({k: v for k, v in VAT.items() if k != "share"}, "it is not of the shape asked for"),
    ({**VAT, "rate": 9}, "it is not of the shape asked for"),
    ({**VAT, "euros": 84_000}, "it is not of the shape asked for"),
    ({}, "there is no such ad"),
    (None, "an ad names VAT, and nothing is said of it")])
def test_what_does_not_hold_of_the_vat_is_left_out_and_said_and_never_costs_the_verdict(answer, why):
    w = new_build()
    said = "\n".join(drive(w, {("p_b", "assess"): [{**B_OPP, "tier": "maybe", "score": 70, "facts": facts(vat=answer)}]}))
    assert verdicts(w)["p_b", "assess"]["raw"]["facts"] == facts(vat=None)
    assert [l for l in said.splitlines() if l.startswith("left out of ")] == [f"left out of {OWNER_HUNT}:p_b assess: facts.vat: {why}"] and "refused:" not in said
    kept = json.loads(Path(f"out/run/{RUN_ID}/{OWNER_HUNT}/p_b/assess.left-out.json").read_text(encoding="utf-8"))
    assert kept == {"why": [f"facts.vat: {why}"], "checks": [], **({"vat": answer} if answer else {})}


def test_bad_vat_never_hides_a_bad_parking_answer_or_prints_the_ad():
    w = new_build()
    bad = {**A_MAYBE, "facts": facts(vat=VAT["quote"], parking="maybe")}
    said = "\n".join(drive(w, {("p_b", "assess"): [bad, {**A_MAYBE, "facts": facts(vat=VAT)}]}))
    notes = Path(f"out/run/{RUN_ID}/{OWNER_HUNT}/p_b/assess.problems.txt").read_text(encoding="utf-8")
    assert "refused:" in said and "facts.parking:" in notes and VAT["quote"] not in said + notes
    assert verdicts(w)["p_b", "assess"]["raw"]["facts"] == facts(vat=ON_TOP)


FIRST = {**B_OPP, "standout": "Terrace over the park", "facts": facts(parking="extra", parking_price=25000), "red_flags": ["Stain below a window"], "checks": [GARDEN]}


def told(w: World) -> list[dict]:
    """Drives the run, and what the final call was given of the first judge."""
    call, seen = w.call, []

    def watch(argv):
        code, out = call(argv)
        for home_id, stage, _, path in judges(out) if argv == ["next"] and "judge p_b final" in out else ():
            seen.append(json.loads(Path(path).with_name("assessor.json").read_text(encoding="utf-8")))
        return code, out
    w.call = watch
    return seen


def test_a_home_that_is_confirmed_keeps_every_word_of_the_first_judge_and_gets_what_the_second_added():
    w = World(site_homes=homes()[1:], photo=JPEG)
    seen = told(w)
    own = final(score=80, checks=[STAIN, GUESSED])
    said = "\n".join(drive(w, {("p_b", "assess"): [FIRST], ("p_b", "final"): [own]}))
    first, second = verdicts(w)["p_b", "assess"], verdicts(w)["p_b", "final"]
    assert seen == [first["raw"]] and first["raw"] == {**FIRST, "checks": KEPT[1:]}, "it reads the whole first verdict"
    assert second["raw"] == {**FIRST, "score": 80, "checks": [KEPT[1], KEPT[0]], "second": {**own, "checks": [KEPT[0]]}}
    assert (second["tier"], second["score"], second["why"]) == ("opportunity", 80, FIRST["why"])
    assert {k: second[k] for k in ("tradeoffs", "unknowns", "red_flags", "energy", "fit")} == {k: FIRST[k] for k in ("tradeoffs", "unknowns", "red_flags", "energy", "fit")}
    assert f"left out of {OWNER_HUNT}:p_b final: checks[1]: the words are not in ad 1" in said
    assert w.site.current("p_b")["stage"] == "final" and set(second) == set(first), "stored as before: the page, the ring and the history need no change"


@pytest.mark.parametrize("tier,score", [("maybe", 66), ("no", 30)])
def test_a_home_that_is_lowered_says_why_in_the_second_judge_s_line_and_the_rest_stays(tier, score):
    w = World(site_homes=homes()[1:], photo=JPEG)
    drive(w, {("p_b", "assess"): [FIRST], ("p_b", "final"): [final(tier=tier, score=score, why="Lowered: the garden is the neighbours'")]})
    second = verdicts(w)["p_b", "final"]
    assert (second["tier"], second["score"], second["why"]) == (tier, score, "Lowered: the garden is the neighbours'")
    assert {k: v for k, v in second["raw"].items() if k not in ("tier", "score", "why", "second")} == {**{k: v for k, v in FIRST.items() if k not in ("tier", "score", "why")}, "checks": KEPT[1:]}


def test_a_whole_verdict_for_a_final_call_is_refused_and_asked_again():
    w = World(site_homes=homes()[1:], photo=JPEG)
    said = "\n".join(drive(w, {("p_b", "assess"): [B_OPP], ("p_b", "final"): [verdict(tier="opportunity", score=84), B_FINAL]}))
    problems = Path(f"out/run/{RUN_ID}/{OWNER_HUNT}/p_b/final.problems.txt").read_text()
    assert "- tradeoffs: is not a field allowed here" in problems and "tradeoffs" not in said
    assert verdicts(w)["p_b", "final"]["raw"]["second"] == B_FINAL


def test_killed_after_any_request_the_same_words_are_stored():
    answers = lambda: {("p_a", "assess"): [A_MAYBE], ("p_b", "assess"): [FIRST], ("p_b", "final"): [final(checks=[STAIN, GUESSED])]}
    clean = World()
    drive(clean, answers())
    for k in range(1, len(clean.site.requests) + 1):
        shutil.rmtree("out", ignore_errors=True)
        w = World()
        w.site.kill_after = k
        transcript = drive(w, answers())
        assert w.site.writes == clean.site.writes, f"killed after request {k}:\n" + "\n".join(transcript)


def waiting(**raw) -> World:
    """p_b called an opportunity in an earlier run, with its final call still to come."""
    w = World(site_homes=homes()[1:], photo=JPEG)
    inp = judge.build_input(homes()[1], OWNERS)
    w.site.inputs[inp.hash] = inp.text
    w.site.verdicts["v_old"] = {"id": "v_old", "property_id": "p_b", "stage": "assess", "tier": "opportunity", "score": 81, "input_hash": inp.hash,
                                "judge_version": judge.judge_version(WORDS), "run_started": NOW - DAY, "raw": {**FIRST, "checks": KEPT[1:], **raw}}
    return w


def test_the_first_judge_s_words_come_from_the_site_when_an_earlier_run_gave_them():
    w = waiting()
    seen = told(w)
    drive(w, {("p_b", "final"): [final(score=79)]})
    assert seen == [{**FIRST, "score": 81, "checks": KEPT[1:]}]
    assert verdicts(w)["p_b", "final"]["raw"] == {**FIRST, "score": 79, "checks": KEPT[1:], "second": final(score=79)}


def test_an_opportunity_from_the_first_release_needs_only_a_final_call():
    w = waiting()
    old = w.site.verdicts["v_old"]
    old["judge_version"] = judge.standing(WORDS)["judges"][0]
    first = {**B_OPP, "facts": {k: v for k, v in B_OPP["facts"].items() if k != "parking_kind"}}
    old["raw"] = first
    before = judge.build_input(homes()[1], OWNERS, plain=True)
    old["input_hash"] = before.hash
    w.site.inputs[before.hash] = before.text
    seen = told(w)
    drive(w, {("p_b", "final"): [B_FINAL]})
    assert seen == [{**first, "score": 81}]
    sent, = verdicts(w).values()
    assert sent["stage"] == "final" and sent["input_hash"] == before.hash
    assert sent["raw"] == {**first, "score": B_FINAL["score"], "second": B_FINAL}


def test_where_the_site_gives_no_whole_verdict_the_home_is_judged_from_the_start():
    """An older site gives the tier and the score alone: a final call would have no words to leave as they are."""
    w = waiting()
    w.site.gives_raw = False
    said = drive(w, {("p_b", "assess"): [FIRST], ("p_b", "final"): [B_FINAL]})
    assert [(v["stage"], v["tier"]) for v in verdicts(w).values()] == [("assess", "opportunity"), ("final", "opportunity")]
    assert said[-1].endswith("judged 1 (1 opportunity), 0 waiting, 0 failed")


def test_a_photo_that_an_ad_took_off_between_the_two_judges_keeps_its_address():
    w = waiting(checks=[{**STAIN, "where": [{"photo": 2, "url": "https://img.site-a.example/2/old.jpg"}]}])
    seen = told(w)
    drive(w, {("p_b", "final"): [B_FINAL]})
    assert seen[0]["checks"] == [{**STAIN, "where": [{"url": "https://img.site-a.example/2/old.jpg"}]}], "not among the final call's files"
    assert verdicts(w)["p_b", "final"]["raw"]["checks"][0]["where"] == [{"photo": 2, "url": "https://img.site-a.example/2/old.jpg"}]
