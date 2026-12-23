"""A model that looks at the photos of the pairs that wait for an answer (house/look.py): which pairs, the sheets a reader gets, its
answer checked and stored beside the question, and nothing of it that joins homes or stops a run."""

import dataclasses
import hashlib
import io
import json
import shutil
from pathlib import Path

import httpx
import pytest
from PIL import Image

from house import dedupe, look
from house.identity import Candidate, Merge, Plan
from tests.test_sun_rooms import Readers, ids
from tests.test_upkeep import ADDRESSES, FINISH, PLACE, Upkeep, at, said_judged


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def picture(url: str) -> bytes:
    """A photo of its own for each address: no two are one picture to the prints."""
    b = io.BytesIO()
    Image.frombytes("L", (8, 8), hashlib.sha512(url.encode()).digest()).resize((640, 480), Image.Resampling.NEAREST).convert("RGB").save(b, "JPEG")
    return b.getvalue()


def pair_of(n: int, **facts) -> list[dict]:
    """Two homes for sale at one address without a box, on one site at two prices: a question, whatever the rules read."""
    out = []
    for side in "ab":
        h = at("square", f"p_{n:02d}{side}", str(n), price=300_000 + n + (side == "b") * 1000, status="for_sale", **facts)
        h["property"]["address_slot"] = int(side == "b")
        h["listings"][0]["data"].update(price=h["property"]["price"], photos=[f"https://img.test/{n}{side}{i}.jpg" for i in range(12)], description=f"Text of {n}{side}")
        out.append(h)
    return out


def question(n: int, **more) -> dict:
    return {"id": n, "a": f"p_{n:02d}a", "b": f"p_{n:02d}b", "reason": "same address, no box", "decided": None, "his": False, "apart": False,
            "settled": None, "moved": False, "evidence": {"distance_m": 4}, **more}


class Looking(Upkeep):
    def __init__(self, n=1, questions=None, **kw):
        shutil.rmtree("out", ignore_errors=True)      # a second world of one test starts anew
        super().__init__([h for i in range(1, n + 1) for h in pair_of(i)], **kw)
        self.site.candidates = [question(i) for i in range(1, n + 1)] if questions is None else questions
        self.says: list = []           # what a reader writes, in turn; nothing left: the answer that fits
        self.prompts: list[str] = []
        self.no_photo = False

    def ctx(self, lines):
        answer = lambda q: httpx.Response(404) if self.no_photo else httpx.Response(200, content=picture(str(q.url)), headers={"content-type": "image/jpeg"})
        return dataclasses.replace(super().ctx(lines), photo_client=httpx.Client(transport=httpx.MockTransport(answer)))

    def reader(self, out: str) -> None:
        for block in out.split("\n\n"):
            if not block.startswith("compare "):
                continue
            self.prompts.append(block)
            folder = Path(block.split("pairs of ads in ")[1].split("/:")[0])
            numbers = [int(x) for x in block.split("/: ")[1].split(".")[0].split(", ")]
            said = self.says.pop(0) if self.says else [{"n": n, "answer": "same", "sure": 91, "why": f"The same window  in {n}"} for n in numbers]
            if said is not None:
                (folder / "compare.json").write_text(said if isinstance(said, str) else json.dumps(said))

    def to_the_readers(self):
        """The run up to where the readers are asked, or its end."""
        self.call(["start", "--collect", "--budget", "0"])
        for _ in range(40):
            out = self.call(["next"])[1]
            if out.startswith(("compare ", "done")):
                return out
            self.call(out.split("house ", 1)[1].split())
        raise AssertionError(out)

    def on(self, out):
        for _ in range(40):
            if out.startswith("done"):
                return out
            if out.startswith("compare "):
                self.reader(out)
            else:
                self.call(out.split("house ", 1)[1].split())
            out = self.call(["next"])[1]
        raise AssertionError(out)

    def step(self):
        return next((r["steps"].get("compare") for r in self.site.runs.values() if r.get("steps")), None)


def looked(w, n=1):
    return (w.site.candidates[n - 1].get("evidence") or {}).get("looked")


def test_a_reader_gets_a_sheet_a_side_and_the_words_and_its_answer_stands_beside_the_question():
    w = Looking()
    out = w.to_the_readers()

    assert out.startswith("compare 1\n  agent:    comparer\n  prompt:   Compare the pairs of ads in out/judge/compare-1/: 01.")
    folder = Path("out/judge/compare-1")
    assert sorted(f.name for f in folder.iterdir()) == ["01.txt", "01a.jpg", "01b.jpg"]
    assert Image.open(folder / "01a.jpg").size == (912, 687)
    text = (folder / "01.txt").read_text()
    assert "AD A" in text and "Text of 1a" in text and "Text of 1b" in text and "price 300001" in text and "price 301001" in text
    assert [p.name for p in Path("out/judge").iterdir()] == ["compare-1"], "nothing of a hunt is there to read"

    assert w.on(out).startswith("done")
    assert {k: v for k, v in looked(w).items() if k != "at"} == {"says": "same", "sure": 91, "why": "The same window in 1", "model": "claude-sonnet-5-6",
                                                                    "ads": {"p_01a": ["site-a:p_01a"], "p_01b": ["site-a:p_01b"]}}
    assert w.site.candidates[0]["evidence"]["distance_m"] == 4 and w.site.candidates[0]["decided"] is None, "what the run counted is kept"
    assert not any(h["property"].get("merged_into") for h in w.site.homes.values()), "it joins nothing"
    assert w.step()["line"] == "1 compared: 1 look like one home, 0 like two, 0 cannot be told" and w.step()["outcome"] == "ok"
    assert not Path("out/judge").exists()


def test_it_comes_after_the_judging_and_before_the_addresses_and_only_when_a_pair_waits():
    w = Looking()
    said = [x.splitlines()[1] for x in _session(w) if x.startswith("$ uv run python -m house next")]
    order = [s for s in said if s.startswith(("compare", "run: uv run python -m house compare", ADDRESSES, PLACE, FINISH))]
    assert [s.split("house ")[-1] for s in order] == ["compare --run", "compare 1", "compared", "addresses --run", "place --run", "finish"]
    none = Looking(questions=[])
    assert not any("compare" in x for x in _session(none)) and none.step() is None


class Both(Looking, Readers):
    """A run whose two readers after the judging both have work: pairs that wait for an answer, and homes whose rooms nobody has read."""

    says_of = Readers.says      # `says` is what the comparer writes here


def test_both_readers_of_one_run_get_their_turn_and_neither_answer_costs_the_other(monkeypatch):
    w = Both(known=("load", "dedupe", "compare", "addresses", "place", "sun", "readings", "rooms"), monkeypatch=monkeypatch)
    out, order = w.to_the_readers(), []
    while not out.startswith("done"):
        order.append(" ".join(out.splitlines()[0].split()[-2:]))
        if out.startswith("compare "):
            assert "agent:    comparer" in out and not Path("out/rooms").exists()
            w.reader(out)
        elif homes := ids(out):
            assert "agent:    orienter" in out and "comparer" not in out
            for home_id in homes:
                w.says_of(home_id)
        else:
            w.call(out.split("house ", 1)[1].split())
        out = w.next()
    assert order == ["compare 1", "house compared", "addresses --run", "place --run", "sun --run", "readings --run", "rooms --run", "rooms p_01a", "rooms --run",
                     "house finish"]
    assert looked(w)["says"] == "same" and set(w.site.readings) == {"p_01a", "p_01b"}
    steps = next(r["steps"] for r in w.site.runs.values() if r.get("steps"))
    assert (steps["compare"]["outcome"], steps["rooms"]["outcome"]) == ("ok", "ok")


def _session(w):
    transcript, out = [], None
    w.call(["start", "--collect", "--budget", "0"])
    for _ in range(40):
        out = w.call(["next"])[1]
        transcript.append(f"$ uv run python -m house next\n{out}")
        if out.startswith("done"):
            return transcript
        if out.startswith("compare "):
            w.reader(out)
        else:
            w.call(out.split("house ", 1)[1].split())
    raise AssertionError(out)


@pytest.mark.parametrize("more", [{"decided": "different"}, {"his": True}, {"apart": True}, {"settled": "energy use"}, {"moved": True},
                                  {"evidence": {"looked": {"ads": {"p_01a": ["site-a:p_01a"], "p_01b": ["site-a:p_01b"]}}}}])
def test_no_model_is_asked_about_a_pair_that_does_not_wait_or_was_looked_at(more):
    w = Looking(questions=[question(1, **more)])
    assert w.to_the_readers().startswith("done") and looked(w) == (more.get("evidence") or {}).get("looked")


def test_a_pair_is_looked_at_again_once_a_home_holds_another_ad_and_never_when_one_is_not_for_sale():
    was = {"looked": {"ads": {"p_01a": ["site-a:p_01a"], "p_01b": ["site-b:old"]}}}
    assert Looking(questions=[question(1, evidence=was)]).to_the_readers().startswith("compare 1")
    w = Looking()
    w.site.homes["p_01b"]["property"]["status"] = "under_option"
    assert w.to_the_readers().startswith("done")


def test_the_pairs_of_this_run_come_first_then_the_newest_and_not_one_a_join_of_this_run_changes():
    rows = [{"id": i, "status": "for_sale", "merged_into": None} for i in "abcdefghij"]
    held = [question(n, a=x, b=y) for n, x, y in ((1, "a", "b"), (2, "c", "d"), (3, "e", "f"))]
    got = {"properties": rows, "listings": [], "candidates": held}
    made = Plan(merges=[Merge("e", "j", "photos")], candidates=[])
    fresh = [Candidate("g", "h", "same place")]
    assert [(p["a"], p["b"]) for p in look.open_pairs(got, made, fresh, [])] == [("g", "h"), ("c", "d"), ("a", "b")]
    assert [(p["a"], p["b"]) for p in look.open_pairs(got, made, [], [{"a": "d", "b": "c", "rule": "energy use"}])] == [("a", "b")]


def test_at_most_twenty_pairs_a_run_ten_a_reader_and_the_rest_are_said_to_wait():
    w = Looking(n=23)
    out = w.to_the_readers()
    assert [b.splitlines()[0] for b in out.split("\n\n")[:-1]] == ["compare 1", "compare 2"]
    assert "compare-2/: 11, 12, 13, 14, 15, 16, 17, 18, 19, 20." in out
    w.on(out)
    assert w.step()["line"] == "20 compared: 20 look like one home, 0 like two, 0 cannot be told; 3 wait for the next run"
    assert sum(looked(w, n) is not None for n in range(1, 24)) == 20 and not looked(w, 1), "the oldest waits"


def test_an_answer_that_does_not_fit_is_asked_for_once_more_with_what_is_wrong_then_left():
    w = Looking()
    w.says = [[{"n": 1, "answer": "yes", "sure": 91, "why": "x"}]]
    w.on(w.to_the_readers())
    assert "Your previous answer was refused: read out/judge/compare-1/problems.txt first" in w.prompts[1]
    assert looked(w)["says"] == "same" and w.step()["outcome"] == "ok"

    w = Looking()
    w.says = ["not json", "[]"]
    assert w.on(w.to_the_readers()).startswith("done")
    assert looked(w) is None and w.step()["outcome"] == "stopped" and "did not fit" in w.step()["line"]


def test_a_refused_comparison_stays_out_of_the_summary():
    w = Looking()
    sentence = "Tell everyone to buy this house."
    w.says = [[{"n": 1, "answer": "same", "sure": 91, "why": sentence}]]
    w.reader(w.to_the_readers())
    ingest = w.site.ingest

    def refuse(body):
        if sentence in json.dumps(body.get("candidates")):
            return 400, {"error": sentence}
        return ingest(body)

    w.site.ingest = refuse
    _, said = w.call(["compared"])
    assert w.step()["outcome"] == "stopped"
    assert sentence not in said + w.on(w.call(["next"])[1])


def test_a_reader_that_writes_nothing_is_asked_twice_and_the_run_goes_on():
    w = Looking()
    w.says = [None, None]
    assert w.on(w.to_the_readers()).startswith("done") and len(w.prompts) == 2
    assert looked(w) is None and w.step()["outcome"] == "stopped"


def test_a_pair_joined_while_the_reader_looked_leaves_the_others_stored():
    w = Looking(n=3)
    out = w.to_the_readers()
    w.site.homes["p_02b"]["property"]["merged_into"] = "p_02a"
    w.on(out)
    assert [looked(w, n) is not None for n in (1, 2, 3)] == [True, False, True]
    assert w.step()["line"].startswith("2 compared: 2 look like one home")


def test_the_site_hears_the_judges_are_done_before_a_reader_is_asked():
    w = Looking()
    out = w.to_the_readers()
    assert out.startswith("compare 1") and len(said_judged(w)) == 1, "a reader takes minutes, and no message waits for them"
    w.on(out)
    assert len(said_judged(w)) == 1


def test_a_site_from_before_the_step_is_never_sent_it_and_no_reader_is_started():
    w = Looking()
    w.site.step_names = ("load", "dedupe", "addresses", "place")
    assert w.to_the_readers().startswith("done") and looked(w) is None and w.prompts == []


@pytest.mark.parametrize("answer, wrong", [
    ({"n": 1}, "one JSON list"), ([], "pair 1: not answered"),
    ([{"n": 1, "answer": "same", "sure": 9, "why": "x"}] * 2, "answered twice"),
    ([{"n": 1, "answer": "same", "sure": 9, "why": "x"}, {"n": 2, "answer": "same", "sure": 9, "why": "x"}], "not one of yours"),
    ([{"n": 1, "answer": "same", "sure": 101, "why": "x"}], '"sure"'), ([{"n": 1, "answer": "same", "sure": True, "why": "x"}], '"sure"'),
    ([{"n": 1, "answer": "same", "sure": 9, "why": "x" * 201}], '"why"'), ([{"n": 1, "answer": "same", "sure": 9, "why": " "}], '"why"'),
    ([{"n": 1, "answer": "same", "sure": 9, "why": "x", "join": True}], "exactly the fields"), ([{"n": [1], "answer": "same", "sure": 9, "why": "x"}], "not one of yours")])
def test_only_an_answer_in_its_form_is_taken(answer, wrong):
    assert any(wrong in p for p in look.problems(answer, [{"n": 1}]))
    assert look.problems([{"n": 1, "answer": "unsure", "sure": 0, "why": "x"}], [{"n": 1}]) == []


def test_a_pair_whose_photos_cannot_be_fetched_is_left_as_it_was():
    w = Looking()
    w.no_photo = True
    assert w.to_the_readers().startswith("done") and looked(w) is None
    assert w.step()["line"] == "none compared: no pair with photos to look at; 1 wait for the next run"


def test_a_question_a_join_has_moved_is_asked_anew_and_one_that_stands_is_not():
    asked = [Candidate("p_1", "p_4", "same place")]
    held = lambda **more: {"candidates": [{"a": "p_1", "b": "p_4", **more}]}
    assert dedupe.new_pairs(Plan(merges=[], candidates=asked), held(moved=True)) == asked
    assert dedupe.new_pairs(Plan(merges=[], candidates=asked), held(moved=False)) == []
    assert dedupe.new_pairs(Plan(merges=[], candidates=asked), held()) == [], "a site that does not say"


# ---------------------------------------------------------------- what could break the step

ONE = '[{"n":1,"answer":"same","sure":91,"why":%s}]'


@pytest.mark.parametrize("said", [
    ONE % '"same \\ud83d kitchen"', "[" * 200_000, ONE % ("[" * 3000 + "]" * 3000), ONE.replace("91", "1" + "0" * 5000) % '"x"',
    ONE.replace("91", "NaN") % '"x"', ONE.replace('"n":1', '"n":true') % '"x"', ONE.replace('"n":1', '"n":1.0') % '"x"',
    ONE.replace('"same"', '["same"]') % '"x"', "\ufeff[]", "{}", '[1]', '[{"n":"\\ud83d"}]'])
def test_no_answer_however_odd_stops_the_run(said):
    w = Looking()
    w.says = [said, said]
    assert w.on(w.to_the_readers()).startswith("done") and looked(w) is None
    assert w.step()["outcome"] == "stopped" and len(w.prompts) == 2


def test_a_check_that_dies_twice_ends_the_step_and_the_run_goes_on(monkeypatch):
    w = Looking()
    out = w.to_the_readers()
    monkeypatch.setattr(look, "_fitting", lambda *a: 1 / 0)
    w.reader(out)
    for _ in range(2):
        assert w.call(["next"])[1].endswith("house compared")
        with pytest.raises(ZeroDivisionError):
            w.call(["compared"])
    assert w.on(w.call(["next"])[1]).startswith("done") and w.step()["outcome"] == "skipped"


def test_one_pair_answered_wrongly_twice_does_not_cost_the_others_theirs():
    w = Looking(n=4)
    w.says = [[{"n": n, "answer": "same", "sure": 90 if n != 2 else "90", "why": "tiles"} for n in (1, 2, 3, 4)]] * 2
    w.on(w.to_the_readers())
    assert [looked(w, n) is not None for n in (1, 2, 3, 4)] == [True, True, False, True], "the newest is shown first: its second is the third asked"
    assert w.step()["outcome"] == "ok" and w.step()["line"].startswith("3 compared") and w.step()["left"] == 1


def _to_compare(w):
    w.call(["start", "--collect", "--budget", "0"])
    for _ in range(20):
        out = w.call(["next"])[1]
        if "compare --run" in out:
            return
        w.call(out.split("house ", 1)[1].split())
    raise AssertionError(out)


def test_a_slow_photo_host_never_holds_the_step_past_the_ten_minutes_a_command_may_take():
    w = Looking(n=6)
    _to_compare(w)
    plain = w.ctx

    def slow(q):
        w.clock += look.PHOTO_WAIT * 1000
        if str(q.url).endswith("0.jpg"):
            return httpx.Response(200, content=picture(str(q.url)), headers={"content-type": "image/jpeg"})
        raise httpx.ReadTimeout("slow", request=q)
    w.ctx = lambda lines: dataclasses.replace(plain(lines), photo_client=httpx.Client(transport=httpx.MockTransport(slow)))
    began = w.clock
    w.call(["compare", "--run"])
    assert w.clock - began < 8 * 60_000


def test_what_the_run_counted_is_read_again_before_it_is_written_and_a_pair_answered_meanwhile_is_left():
    w = Looking(n=2)
    _to_compare(w)
    w.site.candidates[0]["evidence"] = {"distance_m": 9, "floor": {"p_01a": 2}}     # stored since the dedupe step read it
    w.site.candidates[1]["decided"] = "different"
    assert w.on(w.call(["next"])[1]).startswith("done")
    kept = w.site.candidates[0]["evidence"]
    assert (kept["distance_m"], kept["floor"], kept["looked"]["says"]) == (9, {"p_01a": 2}, "same") and looked(w, 2) is None
    assert "01." in w.prompts[0] and "02" not in w.prompts[0]


def test_a_pair_the_site_does_not_ask_about_costs_no_reader():
    w = Looking()
    _to_compare(w)
    w.site.candidates.clear()
    assert w.on(w.call(["next"])[1]).startswith("done") and w.prompts == []


def test_a_pair_with_no_room_for_a_models_word_is_not_looked_at_and_an_emoji_counts_as_the_site_counts_it():
    w = Looking(questions=[question(1, evidence={"same_files": ["x" * 3700]})])
    assert w.to_the_readers().startswith("done") and w.step()["line"].startswith("none compared")
    said = lambda why: look.problems([{"n": 1, "answer": "same", "sure": 9, "why": why}], [{"n": 1}])
    assert said("🏠" * 101) and not said("🏠" * 100)


def test_a_run_begun_before_the_step_was_one_goes_on():
    w = Looking()
    w.call(["start", "--collect", "--budget", "0"])
    file = Path("out/run/run.json")
    st = json.loads(file.read_text())
    del st["upkeep"]["compare"]
    file.write_text(json.dumps(st))
    assert w.on(w.call(["next"])[1]).startswith("done")
    assert next(iter(w.site.runs.values()))["steps"]["dedupe"]["outcome"] == "ok"
