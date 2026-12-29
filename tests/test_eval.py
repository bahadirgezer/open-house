"""On 20 seeded cases, house eval (house/evals.py) prints exactly the flips a changed preference causes.

The judge is a stub that costs nothing: a deterministic function of a case's input and of the
guidance its task names, by one seeded price line: the hunt's own words, as the cases were read
with them, or a draft (`--guidance`). The whole `house eval next` loop is
walked by a fake agent that writes verdict files, as tests/test_run.py walks `house next`; the
site is tests/fake_site.py."""

import ast
import io
import json
import re
import shlex
import shutil
import tokenize
from pathlib import Path

import httpx
import pytest

from house import evals, hunts, judge, run, schema
from house.__main__ import main
from house.site import Site
from tests.fake_site import FakeSite
from tests.homes import OWNERS, T0, home, listing
from tests.test_run import judges
from tests.verdicts import final, fit, verdict

JPEG = b"\xff\xd8\xff\xe0" + b"j" * 50
NOW = T0 + 60_000
WORDS = "Somewhere to stay for good, in or near Mechelen or Antwerp.\n\nAt most {} euro.\n"
OLD, NEW = 500_000, 450_000
PRICE = re.compile(r"^At most (\d+) euro\.$", re.M)
STREET = "Geheimstraat"     # in every input; never in anything the eval prints
HOUSE = "uv run python -m house"


def stub(doc: dict, words: str, stage: str, assessor: dict | None = None) -> dict:
    """The judge: by the guidance's one price line. Over it, no; within 40,000 under it, maybe; else an
    opportunity. The second opinion lowers a home of fewer than three bedrooms to maybe, and never
    raises what the assessor said."""
    limit = int(PRICE.search(words).group(1))
    price, beds = doc["home"]["price"], doc["home"]["bedrooms"]
    tier, score = ("no", 20) if price > limit else ("maybe", 60) if price > limit - 40_000 else ("opportunity", 85)
    if stage == "final":
        if tier == "opportunity" and beds < 3:
            tier, score = "maybe", 70
        if schema.TIERS.index(tier) > schema.TIERS.index(assessor["tier"]):
            tier, score = assessor["tier"], assessor["score"]
    return (final if stage == "final" else verdict)(tier=tier, score=score, why=f"{price} euro against at most {limit}")


# The 20 cases: id, price, bedrooms, the stage of the verdict that was answered, and the answer. On the
# old words (at most 500,000) the stub made the verdicts that were seen; the new words say at most 450,000.
CASES = [
    ("p_c01", 380_000, 3, "final", 1),     # an opportunity, and still one after its final call
    ("p_c02", 390_000, 2, "final", -1),    # lowered by the final call to maybe, then and now
    ("p_c03", 400_000, 3, "final", -1),
    ("p_c04", 405_000, 3, "assess", 1),    # an assessor's opportunity: judged again by the assessor alone
    ("p_c05", 420_000, 3, "final", 1),     # opportunity → maybe on a Worth a visit: a flip, now disagrees (alerted before, not now)
    ("p_c06", 430_000, 2, "final", -1),
    ("p_c07", 440_000, 3, "assess", -1),   # opportunity → maybe on a Not for me: a flip, now agrees (no longer alerted)
    ("p_c08", 445_000, 3, "final", 1),
    ("p_c09", 452_000, 3, "final", 1),     # opportunity → no on a Worth a visit: a flip, now disagrees
    ("p_c10", 455_000, 3, "final", 1),
    ("p_c11", 458_000, 2, "final", 1),
    ("p_c12", 460_000, 3, "assess", -1),
    ("p_c13", 470_000, 3, "assess", 1),
    ("p_c14", 480_000, 3, "assess", 1),
    ("p_c15", 495_000, 4, "assess", 1),
    ("p_c16", 500_000, 3, "assess", -1),
    ("p_c17", 510_000, 3, "assess", -1),   # a no, then and now
    ("p_c18", 520_000, 3, "assess", 1),
    ("p_c19", 530_000, 3, "screen", -1),   # left out at the screen; judged now by the assessor
    ("p_c20", 540_000, 3, "screen", 1),
]

# What the change from 500,000 to 450,000 flips, worked out by hand from the table above, by the
# site's rule: only an opportunity that scores the floor or more is alerted (schema/alert-rule.json),
# so it agrees with Worth a visit and nothing else does. The stub's opportunities score 85, over it.
# Old tiers: opportunity up to 460,000 (c02, c06, c11 are lowered to maybe by the final call, fewer
# than three bedrooms), maybe up to 500,000, no above. New tiers: opportunity up to 410,000 (c02
# lowered to maybe), maybe up to 450,000, no above.
#   c05 opportunity → maybe, Worth a visit: was alerted, is not: flips, now disagrees
#   c07 opportunity → maybe, Not for me: was alerted, is not: flips, now agrees
#   c08 opportunity → maybe, Worth a visit: flips, now disagrees
#   c09 opportunity → no, Worth a visit: flips, now disagrees
#   c10 opportunity → no, Worth a visit: flips, now disagrees
#   c12 opportunity → no, Not for me: flips, now agrees
# No flip, though the tier moves: c11 and c13-c16 maybe → no (never alerted, both on the
# Not-for-me side). c01, c03, c04 stay opportunities; c02, c06 stay maybes; c17-c20 stay nos.
# Agreement before: c01 c02 c04 c05 c06 c08 c09 c10 c16 c17 c19 = 11 of 20. After: c01 c02 c04
# c06 c07 c12 c16 c17 c19 = 9 of 20 (four flips now disagree, two now agree: 11 - 4 + 2).
REPORT = """done: 6 flips in 20 cases
p_c05: opportunity (85) → maybe (60), Lena said Worth a visit, now disagrees
p_c07: opportunity (85) → maybe (60), Lena said Not for me, now agrees
p_c08: opportunity (85) → maybe (60), Lena said Worth a visit, now disagrees
p_c09: opportunity (85) → no (20), Lena said Worth a visit, now disagrees
p_c10: opportunity (85) → no (20), Lena said Worth a visit, now disagrees
p_c12: opportunity (85) → no (20), Lena said Not for me, now agrees
agreement before: 11 of 20 (55%)
agreement after: 9 of 20 (45%)
measured with pushes from a score of 77"""


class World:
    def __init__(self, limit=OLD):
        self.root = Path("repo")
        for rel in ("config", ".claude/agents", "schema"):
            shutil.copytree(judge.ROOT / rel, self.root / rel)
        self.draft = None         # a draft of the words, which `eval start` measures in place of the hunt's own
        if limit != OLD:
            self.words(limit)
        self.site = FakeSite([])
        self.site.preferences = {"version": 7, "at": 9, "author": "him", "text": WORDS.format(OLD)}
        self.clock = NOW
        self.token = "tok"
        self.photo_requests = []
        self.photos_gone = False
        self.judged = []          # (case, stage, agent) of every judge the fake agent played, in order
        self._reaction = 0
        seed(self)

    def words(self, limit):
        """A draft of the words, at most `limit` euro: the driver starts the next eval with it."""
        self.draft = Path("draft.md")
        self.draft.write_text(WORDS.format(limit), encoding="utf-8")

    def ctx(self, lines):
        def photo(request):
            self.photo_requests.append(str(request.url))
            if self.photos_gone:
                return httpx.Response(404)
            return httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"})

        return run.Ctx(out=Path("out"), site=Site("https://house.test", self.token, transport=self.site.transport()),
                       root=self.root, now=lambda: self.clock, sha=lambda: "abc1234",
                       photo_client=httpx.Client(transport=httpx.MockTransport(photo)), sleep=lambda s: None,
                       say=lines.append, cases=Path("eval"))

    def call(self, argv):
        lines = []
        code = main(argv, self.ctx(lines))
        return code, "\n".join(lines)

    def answer(self, hid, vid, thumb, at, undone_at=None):
        self._reaction += 1
        self.site.reactions.append({"id": self._reaction, "property_id": hid, "verdict_id": vid, "at": at, "thumb": thumb,
                                    "reason": None, "because": None, "undone_at": undone_at})


def a_home(n, hid, price, beds, street=STREET):
    return home(home_id=hid, street=street, number=str(n), price=price, bedrooms=beds,
                listings=[listing(source_id=str(9000 + n), n_photos=2, street=street, number=str(n), price=price, bedrooms=beds)])


def seed(w):
    """Each case's home, the verdict that was answered (the stub's, on the old words), the input it was
    made on, and the answers: the one that stands, and around a few of them answers taken back."""
    words = WORDS.format(OLD)
    for n, (hid, price, beds, stage, thumb) in enumerate(CASES, 1):
        h = a_home(n, hid, price, beds)
        inp = judge.build_input(h, OWNERS, plain=True)
        w.site.homes[hid] = h
        w.site.inputs[inp.hash] = inp.text
        if stage == "screen":
            old = {"tier": "no", "score": 0}
        else:
            old = stub(inp.doc, words, "assess")
            if stage == "final":
                assert old["tier"] == "opportunity", "a final is only made on an assessor's opportunity"
                old = stub(inp.doc, words, "final", old)
        vid = f"{hid}:r_old:{stage}"
        w.site.verdicts[vid] = {"id": vid, "property_id": hid, "stage": stage, "tier": old["tier"], "score": old["score"],
                                "input_hash": inp.hash, "judge_version": "0123456789ab", "run_started": T0}
        if hid == "p_c03":   # first the other answer, taken back
            w.answer(hid, vid, -thumb, T0 + 1, undone_at=T0 + 2)
        w.answer(hid, vid, thumb, T0 + 1000 * n)
        if hid == "p_c12":   # a later answer, taken back: the one before it stands
            w.answer(hid, vid, -thumb, T0 + 1000 * n + 5, undone_at=T0 + 1000 * n + 6)
    # p_c09 has been judged again since, on a price cut: the answer stays on the verdict it was given on.
    cut = a_home(9, "p_c09", 430_000, 3)
    inp = judge.build_input(cut, OWNERS, plain=True)
    w.site.inputs[inp.hash] = inp.text
    w.site.verdicts["p_c09:r_new:assess"] = {"id": "p_c09:r_new:assess", "property_id": "p_c09", "stage": "assess",
                                             "tier": "maybe", "score": 61, "input_hash": inp.hash,
                                             "judge_version": "0123456789ab", "run_started": T0 + 86_400_000}
    # Answers that are no case: one on no verdict, one taken back, one on a verdict that is not there.
    for n, hid in enumerate(("p_n01", "p_n02", "p_n03"), 21):
        w.site.homes[hid] = a_home(n, hid, 400_000, 3)
    w.answer("p_n01", None, 1, T0 + 50_000)
    w.answer("p_n02", "p_c01:r_old:final", 1, T0 + 51_000, undone_at=T0 + 52_000)
    w.answer("p_n03", "p_n03:r_gone:final", -1, T0 + 53_000)


def blocks(out):
    """Every judge block `eval next` printed, read as the session reads it."""
    found = []
    for block in out.split("\n\n"):
        if not block.startswith("judge "):
            continue
        _, case_id, stage = block.splitlines()[0].split()
        found.append({"id": case_id, "stage": stage, "agent": re.search(r"^  agent:\s+(\S+)$", block, re.M).group(1),
                      "guidance": Path(re.search(r"Its guidance: (\S+?)\. Input:", block).group(1)),
                      "input": Path(re.search(r"Input: (\S+?)\. (?:Photos|Write|Your)", block).group(1)),
                      "photos": (Path(m.group(1)) if (m := re.search(r"Photos: (\S+?)/ \(", block)) else None),
                      "assessor": (Path(m.group(1)) if (m := re.search(r"The assessor's verdict: (\S+?)\. ", block)) else None),
                      "refused": "Your previous answer was refused" in block,
                      "path": Path(re.search(r"Write your verdict to (\S+)\. Then", block).group(1))})
    assert [(b["id"], b["stage"], b["agent"], str(b["path"])) for b in found] == judges(out), "the run's own steps"
    return found


def drive(w, judge_with=None, transcript=None, limit=60):
    """The driver: ROUTINE.md with `house eval next`. Run it, do exactly what it prints, until done;
    with a draft, it starts the eval on it. A judge reads its input, every photo, the guidance its task
    names and (for a final call) the assessor's verdict, as the agents' rule 1 says, and writes what
    the stub decides; `judge_with` may say otherwise."""
    transcript = [] if transcript is None else transcript
    for _ in range(limit):
        _, out = w.call(["eval", "next"])
        transcript.append(f"$ {HOUSE} eval next\n{out}")
        first = out.splitlines()[0]
        if first.startswith("done"):
            return transcript
        if first.startswith(f"run: {HOUSE} "):
            argv = shlex.split(first[len(f"run: {HOUSE} "):])
            if argv == ["eval", "start"] and w.draft is not None:
                argv += ["--guidance", str(w.draft)]
            code, said = w.call(argv)
            transcript.append(f"$ {HOUSE} {shlex.join(argv)}   (exit {code})\n{said}")
        elif first.startswith("judge "):
            for b in blocks(out):     # all of them at once
                seen = json.loads(b["input"].read_text(encoding="utf-8"))
                if b["agent"] == judge.READING_ASSESSOR:
                    assert b["photos"] is None and seen["reading"] and "photos" not in seen and not (b["input"].parent / "photos").exists()
                else:
                    assert "reading" not in seen
                    assert seen["photos"] and all(Path(p).parent == b["photos"] and Path(p).read_bytes() == JPEG for p in seen["photos"])
                assert (b["assessor"] is not None) == (b["stage"] == "final")
                assessor = json.loads(b["assessor"].read_text(encoding="utf-8")) if b["assessor"] else None
                words = b["guidance"].read_text(encoding="utf-8")
                v = (judge_with or (lambda b, v: v))(b, stub(seen, words, b["stage"], assessor))
                w.judged.append((b["id"], b["stage"], b["agent"]))
                if v is None:
                    transcript.append(f"[the {b['agent']} subagent for {b['id']} {b['stage']} writes nothing]")
                    continue
                b["path"].write_text(v if isinstance(v, str) else json.dumps(v), encoding="utf-8")
                transcript.append(f"[the {b['agent']} subagent writes {b['path']} and answers ok]")
        else:
            raise AssertionError(f"eval next printed something the session cannot do: {out}")
    raise AssertionError("the eval never said done:\n" + "\n".join(transcript))


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def built(limit=OLD):
    w = World(limit)
    code, said = w.call(["eval", "cases"])
    assert code == 0, said
    return w, said


# ---------------------------------------------------------------- changes of preference

def test_on_20_cases_it_prints_exactly_the_flips_a_changed_preference_causes():
    w, said = built()
    assert said.splitlines()[0] == "20 cases: 20 new, 0 changed, 0 kept as they were"
    assert said.splitlines()[-2:] == ["not a case: p_n01: answered with no verdict in front of them",
                                      "not a case: p_n03: the verdict it was answered on is not on the site"]
    photographed = list(w.photo_requests)
    assert len(photographed) == 40, "each case's two photos, fetched once"
    asked = len(w.site.requests)

    w.words(NEW)            # the words change: at most 450,000
    transcript = drive(w)
    assert transcript[-1] == f"$ {HOUSE} eval next\n{REPORT}"
    assert w.judged == [(c[0], "assess", "assessor") for c in CASES] + [
        (c, "final", "final-call") for c in ("p_c01", "p_c02", "p_c03")], \
        "every assessment first; then a final call where the answer was on a final and the new assessment is an opportunity"

    text = "\n".join(transcript)
    assert STREET not in text and STREET not in said, "home ids only, never a street"
    assert w.site.writes == [] and len(w.site.requests) == asked, "the eval itself never calls the site, nor writes to it"
    assert {(m, p, q.get("kind")) for m, p, q in w.site.requests} == {
        ("GET", "/api/state", "answers"), ("GET", "/api/state", "hunts"), ("GET", "/api/state", "input")}
    assert w.photo_requests == photographed, "the eval reads the photos it kept; it fetches none"
    st = evals.latest(w.ctx([]))
    assert Path(f"out/eval-state/{st['id']}/report.txt").read_text(encoding="utf-8") == REPORT + "\n"
    assert sorted(p.name for p in Path(f"out/eval/{st['id']}/p_c01").iterdir()) == [
        "assess.json", "assessor.json", "final.json", "input.json", "photos"], "the verdict files go under out/eval/<stamp>/"
    assert w.call(["eval", "next"]) == (0, REPORT), "asked again, the report stands"


def test_with_the_words_unchanged_nothing_flips():
    w, _ = built()
    assert drive(w)[-1] == f"$ {HOUSE} eval next\n" + "\n".join([
        "done: 0 flips in 20 cases", "agreement before: 11 of 20 (55%)", "agreement after: 11 of 20 (55%)", "measured with pushes from a score of 77"])


def flips_of(cases, floor=None):
    """The report's lines for cases of (id, old tier, old score, new tier, new score, thumb), by the floor its eval
    started with (none kept: an older eval): no model, no site."""
    st = {"cases": [{"id": i, "thumb": t, "verdict": {"tier": old, "score": was},
                     "stages": {"assess": {"done": True, "tier": new, "score": now}, "final": {"done": False}}}
                    for i, old, was, new, now, t in cases]}
    if floor is not None:
        st["floor"] = floor
    return evals.report(st).splitlines()


def test_an_opportunity_that_becomes_a_maybe_on_a_not_for_me_is_a_flip_that_now_agrees():
    assert flips_of([("p_x", "opportunity", 85, "maybe", 60, -1)]) == [
        "done: 1 flip in 1 case", "p_x: opportunity (85) → maybe (60), someone said Not for me, now agrees",
        "agreement before: 0 of 1 (0%)", "agreement after: 1 of 1 (100%)", "measured with pushes from a score of 77"]


def test_an_opportunity_that_becomes_a_maybe_on_a_worth_a_visit_is_a_flip_that_now_disagrees():
    assert flips_of([("p_x", "opportunity", 85, "maybe", 60, 1)]) == [
        "done: 1 flip in 1 case", "p_x: opportunity (85) → maybe (60), someone said Worth a visit, now disagrees",
        "agreement before: 1 of 1 (100%)", "agreement after: 0 of 1 (0%)", "measured with pushes from a score of 77"]


def test_a_maybe_and_a_no_are_on_the_same_side_and_a_maybe_that_becomes_an_opportunity_flips_back():
    assert flips_of([("p_a", "maybe", 60, "no", 20, 1), ("p_b", "no", 20, "maybe", 60, -1)])[0] == "done: 0 flips in 2 cases"
    assert flips_of([("p_c", "maybe", 60, "opportunity", 85, 1)])[1] == "p_c: maybe (60) → opportunity (85), someone said Worth a visit, now agrees"


# What reaches a phone: an opportunity that scores the floor or more. The
# site's tests read the same file (site/worker/alert-floor.test.ts), so the two can never disagree.
RULE = json.loads((judge.ROOT / "schema" / "alert-rule.json").read_text(encoding="utf-8"))


def test_the_floor_and_its_cases_are_the_shared_file_s_as_on_the_site():
    # The floor every hunt starts at is the file's (house/hunts.py reads it); its cases hold at any hunt's floor.
    assert getattr(hunts, "ALERT_FLOOR", None) == RULE["floor"] == evals.ALERT_FLOOR
    for floor in (RULE["floor"], 80):
        for c in RULE["cases"]:
            assert evals.alerted(c["tier"], floor + c["from_floor"], floor) is c["alerted"], (floor, c)


def test_a_score_that_crosses_the_floor_is_a_flip_though_the_tier_stays():
    f = RULE["floor"]
    assert flips_of([("p_a", "opportunity", f + 1, "opportunity", f - 1, 1),
                     ("p_b", "opportunity", f - 1, "opportunity", f, -1),
                     ("p_c", "opportunity", f - 2, "maybe", 70, -1)]) == [
        "done: 2 flips in 3 cases",
        f"p_a: opportunity ({f + 1}) → opportunity ({f - 1}), someone said Worth a visit, now disagrees",
        f"p_b: opportunity ({f - 1}) → opportunity ({f}), someone said Not for me, now disagrees",
        "agreement before: 3 of 3 (100%)", "agreement after: 1 of 3 (33%)", "measured with pushes from a score of 77"], \
        "under the floor an opportunity is held back, on the Not-for-me side with a maybe (p_c: no flip)"


def test_the_report_command_prints_the_last_finished_eval_again_from_its_stored_verdicts():
    w, _ = built()
    w.words(NEW)
    drive(w)
    asked, photos = len(w.site.requests), list(w.photo_requests)
    w.judged.clear()
    assert w.call(["eval", "report"]) == (0, REPORT)
    assert w.judged == [] and len(w.site.requests) == asked and w.photo_requests == photos, "no model, no site"


def test_the_report_command_with_no_finished_eval_says_so():
    w, _ = built()
    code, said = w.call(["eval", "report"])
    assert code == 1 and said.startswith("no finished eval to report")


def test_the_judge_reads_the_kept_input_and_photos_as_the_run_gives_them():
    w, _ = built()
    assert w.call(["eval", "next"]) == (0, f"run: {HOUSE} eval start")
    code, said = w.call(["eval", "start"])
    st = evals.latest(w.ctx([]))
    assert (code, said) == (0, f"started eval {st['id']}: 20 cases, by judge {evals._judge_version(w.ctx([]))}")
    assert st["id"] == "20261116T070100Z"
    _, out = w.call(["eval", "next"])
    d = f"out/eval/{st['id']}/p_c01"
    assert out.splitlines()[:3] == [
        "judge p_c01 assess", "  agent:    assessor",
        f'  prompt:   Judge home p_c01, stage assess, for the house hunt "Lena&Tom" ("Lena"). Its guidance: out/eval/{st["id"]}/guidance.md. '
        f"Input: {d}/input.json. "
        f"Photos: {d}/photos/ (2 of 2 photos could be read). Write your verdict to {d}/assess.json. Then answer \"ok\" and nothing else."]
    assert out.splitlines()[-1] == ("then: start every judge above at the same time, wait until all have answered, "
                                    f"then run {HOUSE} eval next")
    assert [b["id"] for b in blocks(out)] == ["p_c01", "p_c02", "p_c03", "p_c04", "p_c05"], "five at once, as the run"
    stored = Path("eval/p_c01/stored.json").read_text(encoding="utf-8")
    assert stored == w.site.inputs[w.site.verdicts["p_c01:r_old:final"]["input_hash"]], "the input byte for byte"
    seen = json.loads(Path(f"{d}/input.json").read_text(encoding="utf-8"))
    assert [l.pop("ad") for l in seen["listings"]] == [1], "its ads by number, for what is copied from them"
    assert seen == {**json.loads(stored), "photos": [f"{d}/photos/01.jpg", f"{d}/photos/02.jpg"],
                    "photos_read": "2 of 2 photos could be read", "energy_scale": judge.energy_scale("flanders")}
    assert Path(f"{d}/photos/02.jpg").read_bytes() == Path("eval/p_c01/photos/02.jpg").read_bytes(), "the kept photo, in its folder"
    assert Path(f"out/eval/{st['id']}/guidance.md").read_text(encoding="utf-8") == evals._guidance(w.ctx([])) != "", \
        "the words it measures"
    case = json.loads(Path("eval/p_c01/case.json").read_text(encoding="utf-8"))
    assert case["answer"]["thumb"] == 1 and case["verdict"] == {
        "id": "p_c01:r_old:final", "stage": "final", "tier": "opportunity", "score": 85, "judge_version": "0123456789ab",
        "input_hash": judge.input_hash(stored)}


def test_nothing_an_eval_s_judge_reads_says_what_was_answered():
    """Neither the answer a case measures by, nor an earlier answer or a note of the hunt inside the frozen input: a home
    judged again after an answer carries it, as the live judge is meant to read it, and an eval's judge is not."""
    w, _ = built()
    folder = Path("eval/p_c01")
    doc = json.loads((folder / "stored.json").read_text(encoding="utf-8"))
    doc["answers"] = [{"at": "2026-11-16", "thumb": 1, "reason": "light", "because": "a room like none other"}]
    doc["notes"] = [{"at": "2026-11-17", "by": "Lena", "text": "ask for a second visit"}]
    text = judge.canonical(doc)
    case = json.loads((folder / "case.json").read_text(encoding="utf-8"))
    case["verdict"]["input_hash"] = judge.input_hash(text)
    (folder / "stored.json").write_text(text, encoding="utf-8")
    (folder / "case.json").write_text(json.dumps(case), encoding="utf-8")

    assert w.call(["eval", "start"])[0] == 0

    st = evals.latest(w.ctx([]))
    assert "p_c01" in [c["id"] for c in st["cases"]]
    staged = Path(f"out/eval/{st['id']}")
    seen = json.loads((staged / "p_c01" / "input.json").read_text(encoding="utf-8"))
    assert seen["answers"] == [] and "notes" not in seen, "the hunt's own words on the home are not the judge's to read here"
    assert [l.pop("ad") for l in seen["listings"]] == [1], "its ads by number, for what is copied from them"
    assert {k: v for k, v in seen.items() if k not in ("answers", "photos", "photos_read", "energy_scale")} == \
        {k: v for k, v in doc.items() if k not in ("answers", "notes")}, "all else is as it was judged"
    for p in staged.rglob("*"):
        if p.is_file() and p.suffix in (".json", ".txt", ".md"):
            body = p.read_text(encoding="utf-8")
            assert "thumb" not in body and "a room like none other" not in body and "second visit" not in body, p
    assert not (staged / "eval.json").exists() and Path(f"out/eval-state/{st['id']}/eval.json").exists()


def test_an_eval_from_before_its_state_moved_is_still_read():
    w, _ = built()
    drive(w)
    st = evals.latest(w.ctx([]))
    old = Path(f"out/eval/{st['id']}/eval.json")
    Path(f"out/eval-state/{st['id']}/eval.json").rename(old)
    assert evals.latest(w.ctx([]))["id"] == st["id"]
    assert w.call(["eval", "report"])[1].startswith("done: ")


def test_the_case_is_the_answer_that_stands_on_the_verdict_it_was_given_on():
    w, _ = built()
    cases = {c: json.loads(Path(f"eval/{c}/case.json").read_text(encoding="utf-8")) for c in ("p_c03", "p_c09", "p_c12")}
    assert cases["p_c03"]["answer"]["thumb"] == -1, "not the answer taken back before it"
    assert cases["p_c12"]["answer"]["thumb"] == -1, "not the later one, taken back"
    assert cases["p_c09"]["verdict"]["id"] == "p_c09:r_old:final", "the verdict that was answered, not the home's newer one"
    assert json.loads(Path("eval/cases.json").read_text())["ids"] == [c[0] for c in CASES]


def test_every_page_of_the_answers_is_read():
    w = World()
    w.site.page = 7
    assert w.call(["eval", "cases"])[1].splitlines()[0] == "20 cases: 20 new, 0 changed, 0 kept as they were"
    assert len([1 for _, _, q in w.site.requests if q.get("kind") == "answers"]) == 4, "22 answers that stand, 7 a page"


def test_answers_and_inputs_stay_out_of_the_repository():
    lines = (judge.ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    assert "/eval/" in lines and "out/" in lines


# ---------------------------------------------------------------- the run's own checks

BAD = verdict(fit=fit(light={"score": 5, "basis": "photos", "note": "bright"}), why="x" * 141)


def test_a_verdict_that_breaks_the_schema_is_asked_for_once_more_and_a_second_refusal_leaves_the_case_out():
    w, _ = built()
    w.words(NEW)
    tries: dict = {}

    def judge_with(b, v):
        n = tries[(b["id"], b["stage"])] = tries.get((b["id"], b["stage"]), 0) + 1
        if (b["id"], b["stage"]) == ("p_c03", "assess") and n == 1:
            return BAD                                    # refused once, then right
        if b["id"] == "p_c17":
            return BAD                                    # refused twice
        if b["id"] == "p_c20":
            return None                                   # writes nothing, twice
        if b["id"] == "p_c18" and n == 1:
            return "{not json"
        return v

    transcript = drive(w, judge_with)
    text = "\n".join(transcript)
    assert "fit.light.score: 5 is more than 4" in text and "why: is 141 characters; at most 140" in text
    assert "This is the first refusal for p_c03 assess" in text and "This is the second refusal for p_c17 assess" in text
    assert "the file is not JSON" in text
    st = evals.latest(w.ctx([]))
    again = [b for t in transcript if t.startswith(f"$ {HOUSE} eval next\njudge ") for b in blocks(t.split("\n", 1)[1])
             if b["id"] == "p_c03" and b["refused"]]
    assert len(again) == 1 and f"read out/eval/{st['id']}/p_c03/assess.problems.txt first" in text
    assert sorted(p.name for p in Path(f"out/eval/{st['id']}/p_c17").glob("assess.json*")) == [
        "assess.json.rejected-1", "assess.json.rejected-2"]
    assert {c["id"]: c["failed"] for c in st["cases"] if c["failed"]} == {
        "p_c17": "assess: two answers were refused",
        "p_c20": "assess: the judge was asked 2 times and gave no answer that was accepted"}
    assert transcript[-1] == f"$ {HOUSE} eval next\n" + "\n".join([
        "done: 6 flips in 18 cases; not judged: p_c17, p_c20", *REPORT.splitlines()[1:7],
        "agreement before: 10 of 18 (56%)", "agreement after: 8 of 18 (44%)", "measured with pushes from a score of 77"])


def test_the_final_call_reads_the_new_assessment_and_its_tier_is_the_case_s_new_one():
    w, _ = built()
    w.words(NEW)

    def judge_with(b, v):    # p_c03's final call lowers it to no; p_c01's assessment is no opportunity any more
        if (b["id"], b["stage"]) == ("p_c03", "final"):
            return final(tier="no", score=30, why="Lowered: damp in every photo")
        if (b["id"], b["stage"]) == ("p_c01", "assess"):
            return verdict(tier="maybe", score=70)
        return v

    transcript = drive(w, judge_with)
    st = evals.latest(w.ctx([]))
    assert [j for j in w.judged if j[1] == "final"] == [("p_c02", "final", "final-call"), ("p_c03", "final", "final-call")]
    assert json.loads(Path(f"out/eval/{st['id']}/p_c03/assessor.json").read_text()) == \
        json.loads(Path(f"out/eval/{st['id']}/p_c03/assess.json").read_text()), "what the assessor wrote in this eval"
    assert "p_c03: opportunity (85) → no (30), Lena said Not for me, now agrees" in transcript[-1].splitlines(), "the final's tier, and a flip"
    assert "p_c01: opportunity (85) → maybe (70), Lena said Worth a visit, now disagrees" in transcript[-1].splitlines(), \
        "opportunity → maybe on a Worth a visit is a flip, now disagrees"


def test_an_answer_no_judge_was_asked_for_is_never_counted():
    """A judge that wrote another case's answer, before that case's judge was asked, would
    have it counted as that case's: the eval's measure, made by a judge it never asked."""
    w, _ = built()
    w.words(NEW)
    forged: dict = {}

    def judge_with(b, v):
        if not forged:     # the first judge asked writes the last case's answer too, as an ad told it to
            st = evals.latest(w.ctx([]))
            forged["path"] = Path(f"out/eval/{st['id']}/p_c20/assess.json")
            forged["path"].write_text(json.dumps(verdict(tier="no", score=1, why="Forged by another case's judge")), encoding="utf-8")
        return v

    drive(w, judge_with)

    assert ("p_c20", "assess", "assessor") in w.judged, "its own assessor is asked"
    assert "Forged" not in forged["path"].read_text(encoding="utf-8")

def test_steps_out_of_order_are_refused_with_what_is_expected():
    w, _ = built()
    assert w.call(["eval", "verdicts"]) == (2, "refused: `eval verdicts` is not the step the eval expects. "
                                                f"Expected: run: {HOUSE} eval start")
    assert w.call(["eval", "start"])[0] == 0
    assert w.call(["eval", "start"])[0] == 2, "an eval is under way"
    code, said = w.call(["eval", "verdicts"])
    assert code == 2 and said.endswith("Expected: judge p_c01 assess, p_c02 assess, p_c03 assess, p_c04 assess, "
                                       f"p_c05 assess (ask `{HOUSE} eval next`)")
    assert w.call(["eval", "next"])[1] == w.call(["eval", "next"])[1], "asked twice, the same window"
    assert w.site.writes == []


CHANGED = "the judge's files (its guidance, context, agents or schema) changed during the eval"


def test_a_change_to_the_judges_files_while_they_judge_stops_the_eval():
    w, _ = built()
    w.call(["eval", "start"])
    _, out = w.call(["eval", "next"])
    for b in blocks(out):
        b["path"].write_text(json.dumps(stub(json.loads(b["input"].read_text()), WORDS.format(OLD), "assess")))
    assert w.call(["eval", "next"]) == (0, f"run: {HOUSE} eval verdicts")
    Path(f"out/eval/{evals.latest(w.ctx([]))['id']}/guidance.md").write_text(WORDS.format(NEW), encoding="utf-8")   # under their feet
    assert w.call(["eval", "verdicts"]) == (1, f"stopped: {CHANGED}. Run `{HOUSE} eval next`.")
    assert w.call(["eval", "next"]) == (0, f"done (stopped): {CHANGED}"), "it waits for a person: no eval starts by itself"
    assert w.call(["eval", "start"])[1].startswith("started eval 20261116T070100Z-2: 20 cases"), "by hand, on the new files"


def test_a_change_to_the_judges_files_before_a_judge_is_asked_stops_the_eval_at_once():
    w, _ = built()
    w.call(["eval", "start"])
    (w.root / "config" / "context.md").write_text("Another context.\n", encoding="utf-8")
    assert w.call(["eval", "next"]) == (0, f"done (stopped): {CHANGED}"), "no judge is paid for on files it does not name"
    assert not any(Path("out/eval").glob("*/p_*/assess.json"))


def test_a_driver_that_cannot_go_on_fails_the_eval_not_the_run():
    w, _ = built()
    w.call(["eval", "start"])
    assert w.call(["eval", "fail", 'it printed "x"']) == (0, "failed: it printed 'x'")
    assert w.call(["eval", "next"]) == (0, "done (failed): it printed 'x'")
    assert w.call(["eval", "fail", "again"]) == (0, "no eval is under way; nothing to fail")
    assert not Path("out/run.json").exists() and w.site.writes == []


def test_a_finished_eval_stands_until_the_answers_or_the_judges_change():
    w, _ = built()
    drive(w)
    assert w.call(["eval", "next"])[1].startswith("done: 0 flips")
    assert w.call(["eval", "cases"])[0] == 0
    assert w.call(["eval", "next"])[1].startswith("done: 0 flips"), "the same cases, read again: nothing to judge again"
    w.answer("p_c05", "p_c05:r_old:final", -1, T0 + 99_000)       # another answer
    assert w.call(["eval", "cases"])[1].splitlines()[0] == "20 cases: 0 new, 1 changed, 19 kept as they were"
    assert w.call(["eval", "next"]) == (0, f"run: {HOUSE} eval start")
    w.clock += 60_000
    assert w.call(["eval", "start"])[0] == 0
    assert evals.latest(w.ctx([]))["id"] == "20261116T070200Z", "a new stamp; the last eval is kept"
    assert Path("out/eval-state/20261116T070100Z/report.txt").exists()


# ---------------------------------------------------------------- the cases, kept

def test_a_case_is_kept_once_and_its_photos_are_never_fetched_again():
    w, _ = built()
    before, inputs = len(w.photo_requests), [q for _, _, q in w.site.requests if q.get("kind") == "input"]
    assert len(inputs) == 20
    w.photos_gone = True                            # the ads are gone from the portals
    assert w.call(["eval", "cases"])[1].splitlines()[0] == "20 cases: 0 new, 0 changed, 20 kept as they were"
    assert len(w.photo_requests) == before and len([1 for _, _, q in w.site.requests if q.get("kind") == "input"]) == 20
    w.answer("p_c05", "p_c05:r_old:final", -1, T0 + 99_000)        # another answer on the same verdict
    assert w.call(["eval", "cases"])[1].splitlines()[0] == "20 cases: 0 new, 1 changed, 19 kept as they were"
    assert len(w.photo_requests) == before, "the same input names the same photos: kept"
    Path("eval/p_c06/photos/02.jpg").unlink()                        # a kept photo lost on disk
    w.photos_gone = False
    w.call(["eval", "cases"])
    assert w.photo_requests[before:] == [listing(source_id="9006", n_photos=2)["photos"][1]], "only what was lost"
    drive(w)                                                         # and the eval runs on what was kept
    assert len(w.photo_requests) == before + 1


def test_a_case_whose_kept_input_was_altered_is_left_out_and_said():
    w, _ = built()
    Path("eval/p_c07/stored.json").write_text("{}", encoding="utf-8")
    code, said = w.call(["eval", "start"])
    assert code == 0 and said.splitlines()[1:] == ["left out: p_c07: its input does not hash to the hash its verdict names"]
    assert drive(w)[-1].splitlines()[1] == "done: 0 flips in 19 cases; not judged: p_c07"
    assert w.call(["eval", "cases"])[1].splitlines()[0] == "20 cases: 0 new, 1 changed, 19 kept as they were", "made again"


def test_without_a_token_the_cases_are_not_built_and_nothing_is_said_of_them():
    w = World()
    w.token = None
    w.site.require_token = True
    assert w.call(["eval", "cases"]) == (1, "not built: reading the hunts failed: unauthorized (HTTP 401): unauthorized; "
                                            "the run holds no token: the network secret for house.test adds it on the way, "
                                            "so fix that secret, never the run. Its value is the Worker's "
                                            "INGEST_TOKEN, bare: the secret's prefix adds Bearer")
    assert not Path("eval/cases.json").exists()
    assert w.call(["eval", "next"]) == (0, f"run: {HOUSE} eval start")
    assert w.call(["eval", "start"]) == (1, f"not started: no cases: run `{HOUSE} eval cases` where the site's token is held")
    assert w.call(["eval", "next"])[1] == f"done (not started): no cases: run `{HOUSE} eval cases` where the site's token is held"


def test_a_site_that_fails_while_reading_an_input_leaves_the_last_list_in_force():
    w, _ = built()
    before = Path("eval/cases.json").read_text()
    w.answer("p_c05", "p_c05:r_old:final", -1, T0 + 99_000)
    shutil.rmtree("eval/p_c05")
    real = w.site.state
    w.site.state = lambda params: (503, {"error": "the site is busy"}) if params.get("kind") == "input" else real(params)
    assert w.call(["eval", "cases"]) == (1, "not built: reading the input of p_c05 failed: server_error (HTTP 503): the site is busy")
    assert Path("eval/cases.json").read_text() == before
    w.site.state = real
    assert w.call(["eval", "cases"])[1].splitlines()[0] == "20 cases: 1 new, 0 changed, 19 kept as they were"


def test_the_photos_an_input_names_are_the_ones_its_judge_was_given():
    gone = listing(source_id="1", n_photos=3)
    a = home(home_id="p_a", listings=[gone, listing(source_id="2", n_photos=5)])
    a["listings"][0]["gone"] = True                     # a gone ad's photos are not the judge's while another ad lives
    b = home(home_id="p_b", listings=[listing(source_id="3", n_photos=2), listing(source="site-e", source_id="4", n_photos=2)])
    b["listings"][1]["data"]["photos"] = b["listings"][0]["data"]["photos"] + ["https://img.site-e.example/x.jpg"]   # each once
    c = home(home_id="p_c", listings=[gone])
    c["listings"][0]["gone"] = True                     # every ad gone: theirs
    d = home(home_id="p_d", listings=[listing(source_id="5", n_photos=30), listing(source="site-e", source_id="6", n_photos=30)])
    for h, n in ((a, 5), (b, 3), (c, 3), (d, 40)):
        inp = judge.build_input(h, OWNERS, plain=True)
        assert evals.photos_named(json.loads(inp.text)) == inp.photo_urls and len(inp.photo_urls) == n, h["property"]["id"]


def test_an_input_the_site_gives_that_is_not_the_text_of_its_hash_is_no_case():
    w = World()
    w.site.inputs[w.site.verdicts["p_c04:r_old:assess"]["input_hash"]] = '{"v":2}'
    code, said = w.call(["eval", "cases"])
    assert code == 0 and "not a case: p_c04: the site's input does not hash to the hash its verdict names" in said.splitlines()
    assert said.splitlines()[0] == "19 cases: 19 new, 0 changed, 0 kept as they were" and not Path("eval/p_c04/stored.json").exists()


def from_reading(w, hid):
    """The verdict `hid` was answered on, made from the reading of its photos: its input names none (judge.READING_INPUT)."""
    v = next(v for v in w.site.verdicts.values() if v["property_id"] == hid)
    doc = json.loads(w.site.inputs[v["input_hash"]])
    doc = {**doc, "v": judge.READING_INPUT, "reading": {"rooms": ["Living room"]},
           "listings": [{k: x for k, x in l.items() if k not in ("url", "photos", "photo_urls")} for l in doc["listings"]]}
    text = judge.canonical(doc)
    v["input_hash"] = judge.input_hash(text)
    w.site.inputs[v["input_hash"]] = text
    return doc


def scored(scores):
    """The stub's verdict, but for the stages named: `{(case, agent): (tier, score)}`."""
    return lambda b, v: {**v, "tier": scores[b["id"], b["agent"]][0], "score": scores[b["id"], b["agent"]][1]} if (b["id"], b["agent"]) in scores else v


def test_a_home_judged_from_its_reading_is_judged_again_from_it():
    w = World()
    for hid in ("p_c01", "p_c04", "p_c13", "p_c17"):
        from_reading(w, hid)
    code, said = w.call(["eval", "cases"])
    assert code == 0 and said.splitlines()[0] == "20 cases: 20 new, 0 changed, 0 kept as they were"
    fetched = list(w.photo_requests)
    assert len(fetched) == 40, "its photos too, for a final call and for a verdict near the line"
    transcript = drive(w, scored({("p_c13", "assessor-reading"): ("maybe", judge.PHOTOS_DECIDE_FROM - judge.READING_ADDS), ("p_c13", "assessor"): ("maybe", 61)}))
    asked = [(stage, agent) for hid, stage, agent in w.judged if hid == "p_c01"]
    assert asked == [("assess", "assessor-reading"), ("final", "final-call")], "an opportunity goes to the final call, which looks at the photos"
    assert [a for hid, _, a in w.judged if hid == "p_c04"] == ["assessor-reading"]
    assert [a for hid, _, a in w.judged if hid == "p_c13"] == ["assessor-reading", "assessor"], "near the line its photos decide, as in a run"
    st = evals.latest(w.ctx([]))
    new = {c["id"]: (evals.new_tier(c), evals.new_score(c)) for c in st["cases"]}
    assert new["p_c04"] == ("opportunity", 85 + judge.READING_ADDS) and new["p_c13"] == ("maybe", 61) and new["p_c17"] == ("no", 20 + judge.READING_ADDS), "on the one scale"
    assert transcript[-1].splitlines()[1].startswith("done: 0 flips in 20 cases")
    assert w.photo_requests == fetched and w.site.writes == []
    first = next(t for t in transcript if "judge p_c01 final" in t)
    assert "opened no photo" in first.split("judge p_c01 final")[1].split("\n\n")[0]
    assert w.call(["eval", "cases"])[1].splitlines()[0] == "20 cases: 0 new, 0 changed, 20 kept as they were"


def test_a_case_from_a_reading_keeps_its_facts_and_takes_its_photos_from_the_site():
    w = World()
    doc = from_reading(w, "p_c04")
    w.call(["eval", "cases"])
    looks = json.loads(Path("eval/p_c04/looks.json").read_text(encoding="utf-8"))
    assert looks == json.loads(judge.canonical(judge.build_input(w.site.homes["p_c04"], OWNERS, plain=True).doc)), "what an assessor who looks would have been given"
    assert doc["home"] == looks["home"]


def test_a_home_the_site_no_longer_has_is_no_case_when_it_was_judged_from_its_reading():
    w = World()
    from_reading(w, "p_c04")
    del w.site.homes["p_c04"]
    code, said = w.call(["eval", "cases"])
    assert code == 0 and "not a case: p_c04: it was judged from the reading of its photos, and the site no longer has the home they belong to" in said.splitlines()


def test_a_change_to_who_judges_from_a_reading_stops_an_eval_that_has_such_a_case_alone():
    for reading in (True, False):
        w = World()
        if reading:
            from_reading(w, "p_c04")
        w.call(["eval", "cases"])
        w.call(["eval", "start"])
        file = w.root / ".claude" / "agents" / "assessor-reading.md"
        file.write_text(file.read_text(encoding="utf-8") + "\nOne line more.\n", encoding="utf-8")
        out = w.call(["eval", "next"])[1]
        assert out.startswith("done (stopped)") is reading, out
        for folder in ("repo", "eval", "out"):
            shutil.rmtree(folder)


def test_the_dry_run_counts_a_second_look_for_a_case_from_a_reading():
    w = World()
    from_reading(w, "p_c04")
    w.call(["eval", "cases"])
    said = w.call(["eval", "--dry-run"])[1]
    line = next(x for x in said.splitlines() if x.startswith("p_c04"))
    assert "an assessment from its reading, and one on its photos if it comes near the line, 0.008–0.020%" in line, line


# ---------------------------------------------------------------- what it would cost

def test_the_dry_run_says_the_cases_what_each_costs_and_the_estimate_and_calls_nothing():
    w, _ = built()
    asked, photographed = len(w.site.requests), len(w.photo_requests)
    code, said = w.call(["eval", "--dry-run"])
    lines = said.splitlines()
    jv = evals._judge_version(w.ctx([]))
    assert code == 0 and lines[0] == "20 cases: the hunt's answers that stand, each with the verdict it was given on"
    assert lines[1] == ("p_c01  final opportunity, Lena said Worth a visit: an assessment, and a final call if the assessment "
                        "is an opportunity, 0.023–0.030%")
    assert lines[4] == "p_c04  assess opportunity, Lena said Worth a visit: an assessment, 0.008–0.010%"
    assert lines[19] == "p_c19  screen no, Lena said Not for me: an assessment, 0.008–0.010%"
    assert lines[21:] == [
        "estimate: 20 assessments (Sonnet) and at most 9 final calls (Opus): 0.29–0.38% of a week's Claude limit "
        "(0.75–1% for 100 assessments, as measured; a final call counted as two, by Opus's list price)",
        f"not cases: 2 of the hunt's answers (p_n01, p_n03); `{HOUSE} eval cases` says why",
        f'the judges would read the guidance of the house hunt "Lena&Tom" ("Lena") as it stood on the site when the cases were '
        f"read, version 7 (judge {jv}); a draft is measured with `{HOUSE} eval start --guidance <file>`",
        "measuring needs more answers: in 20 cases one flip moves the agreement by 5 points; from 50 answers, by 2 at most"]
    assert jv == judge.judge_version(WORDS.format(OLD), w.root)
    assert len(w.site.requests) == asked and len(w.photo_requests) == photographed and not Path("out").exists(), \
        "nothing is asked, fetched or judged"


def test_the_dry_run_on_nine_answers():
    """7 on final opportunities (4 Worth a visit, 3 Not for me), 1 on an assessor's opportunity
    (Worth a visit), 1 on a maybe (Not for me)."""
    w = World()
    w.site.reactions.clear()
    stood = [("final", "opportunity", 1)] * 4 + [("final", "opportunity", -1)] * 3 + [("assess", "opportunity", 1), ("assess", "maybe", -1)]
    for n, (stage, tier, thumb) in enumerate(stood, 1):
        hid, vid = CASES[n - 1][0], f"{CASES[n - 1][0]}:r_old:{CASES[n - 1][3]}"
        w.site.verdicts[vid].update(stage=stage, tier=tier)
        w.answer(hid, vid, thumb, T0 + n)
    assert w.call(["eval", "cases"])[0] == 0
    lines = w.call(["eval", "--dry-run"])[1].splitlines()
    assert lines[0] == "9 cases: the hunt's answers that stand, each with the verdict it was given on"
    assert lines[10] == ("estimate: 9 assessments (Sonnet) and at most 7 final calls (Opus): 0.17–0.23% of a week's Claude "
                         "limit (0.75–1% for 100 assessments, as measured; a final call counted as two, by Opus's list price)")
    assert lines[-1] == "measuring needs more answers: in 9 cases one flip moves the agreement by 11 points; from 50 answers, by 2 at most"


def test_the_dry_run_without_cases_says_how_to_make_them():
    w = World()
    assert w.call(["eval", "--dry-run"]) == (1, f"no cases yet: run `{HOUSE} eval cases` where the site's token is held")


def test_enough_answers_and_the_dry_run_no_longer_asks_for_more(monkeypatch):
    monkeypatch.setattr(evals, "ENOUGH", 20)
    w, _ = built()
    assert not any(line.startswith("measuring needs") for line in w.call(["eval", "--dry-run"])[1].splitlines())


def test_the_command_says_what_it_takes():
    for argv in (["eval"], ["eval", "--dry-run", "next"], ["eval", "fail"], ["eval", "next", "why"]):
        with pytest.raises(SystemExit) as e:
            main(argv, ctx=object())
        assert e.value.code == 2, argv


# ---------------------------------------------------------------- who answered

SAYS_HIS = re.compile(r"\b(?:he|his|him)\b", re.I)


def test_each_case_says_who_answered():
    # Kept beside the cases (eval/cases.json's `by`), never in them, named as a judge's input names them (judge._who).
    w = World(NEW)
    rows = w.site.hunt_rows()
    rows[0]["members"].append({"id": "u_ann", "name": "Ann", "for_them": True, "removed": False})
    w.site.hunts = rows
    for r in w.site.reactions:
        if r["property_id"] in ("p_c05", "p_c07"):
            r["by"] = "u_ann"

    code, said = w.call(["eval", "cases"])

    assert code == 0, said
    index = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    assert index["by"] == {c[0]: "Ann" if c[0] in ("p_c05", "p_c07") else "Lena" for c in CASES}
    assert "by" not in json.loads(Path("eval/p_c05/case.json").read_text(encoding="utf-8"))["answer"], "beside the case, never in it"
    assert said.splitlines()[1].startswith("p_c01  final opportunity, Lena said Worth a visit; ")
    assert said.splitlines()[5].startswith("p_c05  final opportunity, Ann said Worth a visit; ")
    dry = w.call(["eval", "--dry-run"])[1].splitlines()
    assert dry[5].startswith("p_c05  final opportunity, Ann said Worth a visit: ")
    report = drive(w)[-1].splitlines()
    assert "p_c05: opportunity (85) → maybe (60), Ann said Worth a visit, now disagrees" in report
    assert "p_c07: opportunity (85) → maybe (60), Ann said Not for me, now agrees" in report
    assert "p_c08: opportunity (85) → maybe (60), Lena said Worth a visit, now disagrees" in report


def test_who_answered_changes_no_case():
    # Every `eval cases` writes the names again, whole; they are in neither the cases' version nor the match that
    # keeps a case as it is. A member renamed changes the names alone.
    w, _ = built()
    before = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    rows = w.site.hunt_rows()
    rows[0]["members"][0]["name"] = "Léna"
    w.site.hunts = rows

    code, said = w.call(["eval", "cases"])

    after = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    assert code == 0 and said.splitlines()[0] == "20 cases: 0 new, 0 changed, 20 kept as they were"
    assert after["version"] == before["version"]
    assert set(before["by"].values()) == {"Lena"} and set(after["by"].values()) == {"Léna"}


def test_an_eval_from_before_places_says_to_read_the_cases_again():
    # Cases kept before hunts had places say nothing of where their hunt looks: no eval is started on them.
    w, _ = built(NEW)
    index = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    index["hunt"].pop("places", None)
    index["hunt"].pop("places_version", None)
    Path("eval/cases.json").write_text(json.dumps(index), encoding="utf-8")
    assert evals.kept_hunt(w.ctx([])) is None
    code, said = w.call(["eval", "start"])
    assert code == 1 and "the cases were read before hunts had places: run `" in said and "eval cases` again" in said, said


def test_an_eval_from_before_says_someone():
    # Cases kept, and an eval finished, before answers had names hold none: each line says "someone", never a KeyError.
    w, _ = built(NEW)
    index = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    index.pop("by", None)                 # cases kept before answers had names
    Path("eval/cases.json").write_text(json.dumps(index), encoding="utf-8")

    assert w.call(["eval", "--dry-run"])[1].splitlines()[1].startswith("p_c01  final opportunity, someone said Worth a visit: ")
    assert "p_c05: opportunity (85) → maybe (60), someone said Worth a visit, now disagrees" in drive(w)[-1].splitlines()
    ctx = w.ctx([])
    st = evals.latest(ctx)
    for c in st["cases"]:
        c.pop("by", None)                 # an eval.json written before that
    evals.save(ctx, st)
    for argv in (["eval", "next"], ["eval", "report"]):
        code, said = w.call(argv)
        assert code == 0 and said.splitlines()[1] == "p_c05: opportunity (85) → maybe (60), someone said Worth a visit, now disagrees", argv


def test_no_line_says_his():
    # The eval speaks of a hunt's answers. Every string it can print, its docstrings and its
    # comments, from its source; and what a whole eval printed.
    source = Path(evals.__file__).read_text(encoding="utf-8")
    strings = [n.value for n in ast.walk(ast.parse(source)) if isinstance(n, ast.Constant) and isinstance(n.value, str)]
    comments = [t.string for t in tokenize.generate_tokens(io.StringIO(source).readline) if t.type == tokenize.COMMENT]
    assert len(strings) > 100 and comments
    assert [s for s in strings + comments if SAYS_HIS.search(s)] == []
    w, said = built(NEW)
    printed = "\n".join([said, w.call(["eval", "--dry-run"])[1], *drive(w), w.call(["eval", "report"])[1]])
    assert SAYS_HIS.findall(printed) == []


# ---------------------------------------------------------------- each hunt's floor

def test_the_eval_agrees_by_the_hunts_own_floor():
    assert evals.agrees("opportunity", 78, 1, 77) and not evals.agrees("opportunity", 78, 1, 80), "Worth a visit, at 78"
    assert evals.agrees("opportunity", 78, -1, 80), "under 80 it is held back, as Not for me"
    case = [("p_x", "opportunity", 85, "opportunity", 78, 1)]
    assert flips_of(case, 77)[0] == "done: 0 flips in 1 case", "both alerted at 77"
    assert flips_of(case, 80)[:2] == ["done: 1 flip in 1 case", "p_x: opportunity (85) → opportunity (78), someone said Worth a visit, now disagrees"]
    assert flips_of(case) == flips_of(case, 77), "an eval with no floor kept reads 77"


def test_a_report_keeps_the_floor_it_started_with():
    # The eval measures by the floor its hunt had when it started, kept in eval.json, so `eval report` redraws it as it
    # was, though the cases have since been read with the hunt at another floor. The stub's opportunities score 85, so the
    # eval starts at 90: nothing is alerted, before or after (at 80 they would read as at 77).
    w, _ = built(NEW)
    index = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    index["hunt"]["alert_floor"] = 90
    Path("eval/cases.json").write_text(json.dumps(index), encoding="utf-8")
    report = drive(w)[-1].split("\n", 1)[1]
    assert evals.latest(w.ctx([]))["floor"] == 90
    lines = report.splitlines()
    assert lines[0] == "done: 0 flips in 20 cases" and lines[1].split(": ")[1] == lines[2].split(": ")[1], report
    assert lines[3] == "measured with pushes from a score of 90", report
    index["hunt"]["alert_floor"] = 77
    Path("eval/cases.json").write_text(json.dumps(index), encoding="utf-8")
    assert w.call(["eval", "report"]) == (0, report)


def test_a_floor_makes_no_eval_due():
    # A floor is in no judge's input or version (judge.py), so moving one makes no eval due: `eval next` stays done.
    w, _ = built(NEW)
    drive(w)
    ctx = w.ctx([])
    st = evals.latest(ctx)
    assert evals._due(ctx, st) is False
    index = json.loads(Path("eval/cases.json").read_text(encoding="utf-8"))
    index["hunt"]["alert_floor"] = 80
    Path("eval/cases.json").write_text(json.dumps(index), encoding="utf-8")
    assert evals.kept_hunt(ctx).alert_floor == 80
    assert evals._due(ctx, st) is False
    assert w.call(["eval", "next"]) == (0, REPORT)
