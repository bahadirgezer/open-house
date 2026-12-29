"""Learning per hunt: a hunt's judge reads that hunt's answers
and notes, with who gave each once the hunt has two or more people, and nothing of another hunt's;
and the eval measures one hunt's guidance, as its cases were read with it, or a draft of it."""

import json
from pathlib import Path

import pytest

from house import evals, judge
from house.hunts import Member
from tests.fake_site import OWNER, OWNER_HUNT
from tests.homes import DAY, OWNERS, T0, home, hunt
from tests.test_eval import HOUSE, NEW, OLD, REPORT, WORDS, built, drive
from tests.test_hunt_judge import BEFORE, fixtures
from tests.test_judge_sandbox import HER_NOTE, screened, two, window
from tests.test_run import A_MAYBE, RUN_ID
from tests.test_run_hunts import MOMS, blocks

FAMILY = hunt(id=MOMS, name="Mom & Dad", members=(Member("u_mom", "Mom", True, False), Member("u_dad", "Dad", True, False),
                                                 Member(OWNER, "Lena", False, False)))   # he helps


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def answered(*answers, notes=()):
    h = home(home_id="p_x", answers=list(answers))
    h["notes"] = list(notes)
    return h


def test_the_input_holds_the_hunts_answers_and_notes_with_names():
    h = answered({"at": T0, "thumb": 1, "reason": "garden", "because": None, "by": "u_mom"},
                 {"at": T0 + DAY, "thumb": -1, "reason": None, "because": "Too dark", "by": "u_stranger"},
                 notes=[{"id": "n_1", "at": T0 + DAY, "by": "u_dad", "text": "The kitchen is small"}])

    doc = judge.build_input(h, FAMILY).doc

    assert [(a["thumb"], a["by"]) for a in doc["answers"]] == [(1, "Mom"), (-1, "someone")], "a by in no member list reads someone"
    assert doc["notes"] == [{"at": judge._day(T0 + DAY), "by": "Dad", "text": "The kitchen is small"}]
    assert doc["v"] == judge.PLACES_INPUT == 3


def test_a_former_member_counts_and_keeps_their_name():
    pair = hunt(members=(Member(OWNER, "Lena", True, False), Member("u_ex", "Ex", True, True)))
    doc = judge.build_input(answered({"at": T0, "thumb": -1, "reason": None, "because": "No", "by": "u_ex"}), pair).doc
    assert doc["answers"][0]["by"] == "Ex", "two members, one of them gone: who said it still matters"


def test_one_person_and_no_notes_keeps_the_input():
    """The inputs of a hunt of one keep their bytes, or every home is judged again."""
    for h in fixtures():
        inp = judge.build_input(h, OWNERS, plain=True)
        assert inp.hash[:16] == BEFORE[h["property"]["id"]], h["property"]["id"]
        assert "notes" not in inp.doc and all("by" not in a for a in inp.doc["answers"])
    noted = fixtures()[0]
    noted["notes"] = [{"id": "n_1", "at": T0, "by": OWNER, "text": "Ask about the roof"}]
    assert judge.build_input(noted, OWNERS).doc["notes"] == [{"at": judge._day(T0), "by": "Lena", "text": "Ask about the roof"}], \
        "his own note reaches his judge, and only then does his input change"


def test_another_hunts_note_never_reaches_this_hunts_input():
    w = two()   # Mom & Dad hold a note on p_01; his hunt holds none
    assert w.call(["start"])[0] == 0
    screened(w)
    out = window(w)
    his = json.loads(Path(f"out/judge/{RUN_ID}/{OWNER_HUNT}/p_01/input.json").read_text(encoding="utf-8"))
    assert "notes" not in his and HER_NOTE not in json.dumps(his, ensure_ascii=False)
    for _, _, _, path in blocks(out):
        Path(path).write_text(json.dumps(A_MAYBE), encoding="utf-8")
    assert w.call(["next"])[0] == 0 and w.call(["verdicts"])[0] == 0
    screened(w)
    window(w)
    hers = json.loads(Path(f"out/judge/{RUN_ID}/{MOMS}/p_01/input.json").read_text(encoding="utf-8"))
    assert [n["text"] for n in hers["notes"]] == [HER_NOTE], "her judge learns from her hunt's note"


def test_eval_cases_keep_the_hunts_guidance_and_numbers():
    w, _ = built()
    index = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    assert (index["hunt"]["id"], index["hunt"]["guidance"]) == (OWNER_HUNT, WORDS.format(OLD)), "the first hunt's, by default"
    assert (index["hunt"]["price_centre"], index["hunt"]["ride_km"]) == (OWNERS.price_centre, OWNERS.ride_km)
    assert w.call(["eval", "cases", "--hunt", "h_nobody0000"]) == (1, "not built: the site holds no hunt h_nobody0000")


def test_eval_start_stages_the_hunts_guidance_and_prints_the_runs_task():
    w, _ = built()

    code, said = w.call(["eval", "start", "--hunt", OWNER_HUNT])

    st = evals.latest(w.ctx([]))
    staged = f"out/eval/{st['id']}/guidance.md"
    assert code == 0 and Path(staged).read_text(encoding="utf-8") == WORDS.format(OLD), "its guidance as the cases were read with it"
    assert st["judge_version"] == judge.judge_version(WORDS.format(OLD), w.root)
    _, out = w.call(["eval", "next"])
    d = f"out/eval/{st['id']}/p_c01"
    assert out.splitlines()[2] == (
        f'  prompt:   Judge home p_c01, stage assess, for the house hunt "Lena&Tom" ("Lena"). Its guidance: {staged}. '
        f"Input: {d}/input.json. Photos: {d}/photos/ (2 of 2 photos could be read). Write your verdict to {d}/assess.json. "
        'Then answer "ok" and nothing else.'), "the run's own task"


def test_an_eval_of_another_hunt_than_its_cases_is_refused():
    w, _ = built()
    code, said = w.call(["eval", "start", "--hunt", MOMS])
    assert code == 1 and said == f"not started: the cases are those of Lena&Tom ({OWNER_HUNT}): run `{HOUSE} eval cases --hunt {MOMS}` first"
    assert w.call(["eval", "next"])[1].startswith("done (not started)"), "and no eval of his starts in its place"


def test_eval_measures_a_draft():
    w, _ = built()
    Path("draft.md").write_text(WORDS.format(NEW), encoding="utf-8")

    code, said = w.call(["eval", "start", "--guidance", "draft.md"])

    st = evals.latest(w.ctx([]))
    assert st["judge_version"] == judge.judge_version(WORDS.format(NEW), w.root) != judge.judge_version(WORDS.format(OLD), w.root)
    assert code == 0 and said.startswith(f"started eval {st['id']}: 20 cases, by judge {st['judge_version']}")
    assert Path(f"out/eval/{st['id']}/guidance.md").read_text(encoding="utf-8") == WORDS.format(NEW)
    assert drive(w)[-1] == f"$ {HOUSE} eval next\n{REPORT}", "the flips the draft would cause"
    assert w.call(["eval", "next"]) == (0, REPORT), "a draft's report stands: no eval of the hunt's own words starts by itself"


def test_an_eval_kept_before_hunts_had_a_floor_reads_77():
    # Older cases hold a hunt with no floor: it reads as 77, never as no hunt at all (whose KeyError kept_hunt
    # would swallow, and no eval would be due again), and the eval done before still stands.
    w, _ = built()
    drive(w)
    index = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    assert index["hunt"]["alert_floor"] == 77, "kept with the cases"
    del index["hunt"]["alert_floor"]
    Path("eval/cases.json").write_text(json.dumps(index), encoding="utf-8")
    h = evals.kept_hunt(w.ctx([]))
    assert h is not None and h.alert_floor == 77
    code, said = w.call(["eval", "next"])
    assert code == 0 and said.startswith("done: "), said
