"""Each run's report per hunt. It goes in the finish's batch, as `reports`, whether the
run ended done or failed: for each hunt the run judged, the homes it judged that took a slot of the budget, the new ones
among them, those still waiting, those not yet checked (apart), the version of the hunt's places it read at its start, and
whether the run was that hunt's catch-up. A catch-up names its hunt in the run's head (`only`) from its lease on, so the
hunts page shows it running. A site from before places sends no places_version, refuses a report and leaves `only`
unread, so the run sends neither (the fake refuses both, to see it); a refused report never keeps the run from ending."""

import json
import re
import shlex
from pathlib import Path

import pytest

from house import hunts, judge
from tests.fake_site import OWNER_HUNT, OWNERS_NUMBERS
from tests.homes import DAY, home, listing
from tests.hunt_places_fixture import ROW
from tests.test_run import A_MAYBE, B_FINAL, NOW, RUN_ID, World, full_answers, homes, screen
from tests.test_run import drive as drive_one
from tests.test_run_hunts import ANTWERP, FRIENDS, HERS, HOUSE, MOMS, hunt_row, many, settled
from tests.test_screen import HOME, WORDS


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)   # a run writes out/ where it stands


# The first hunt's numbers as a site of places sends them: Station and Centre, version 3.
NUMBERS = {**OWNERS_NUMBERS, "places": [ROW["STATION"], ROW["CENTRE"]], "places_version": 3}
LEFT_OUT = {"keep": False, "why": "No home to live in: an annuity sale", "rule": HOME,
            "evidence": "the ad: verkoop op lijfrente"}


def three(share=(60, 40), **kw):
    """Lena's hunt, Mom & Dad's and Friends', as a site of places lists them, each with its places and their version.
    Friends' share of 0 keeps it out of every scheduled run: only its own catch-up judges it."""
    w = World(**kw)
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, numbers=NUMBERS, share=share[0]),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], HERS, numbers=ANTWERP, share=share[1]),
                    hunt_row(FRIENDS, "Friends", ["Lena"], HERS, numbers=ANTWERP, share=0)]
    return w


def annuity(hid="p_00"):
    """A home the hunt's own lines leave out before any judge: an annuity sale (rules.py, the home rule)."""
    return home(home_id=hid, listings=[listing(source_id="99", n_photos=3, description="Verkoop op lijfrente, bewoond door de verkoper.")])


def judged_before(w, pid, hunt_id, tier="opportunity"):
    """A verdict an older judge gave the home in this hunt: a new judge owes it a look, so the run judges it again."""
    vid = f"{pid}:r_old:assess:{hunt_id}"
    w.site.verdicts[vid] = {"id": vid, "property_id": pid, "hunt": hunt_id, "stage": "assess", "tier": tier, "score": 86,
                            "input_hash": "0" * 32, "judge_version": "old000000000", "run_started": NOW - DAY}


def drive(w, answer, drop=None, limit=200):
    """The scheduled session over every hunt (test_run_hunts.drive), each screener reading its own rows: it leaves out
    what `drop` names ({hunt: {home id}}) and keeps the rest; `answer(hunt, home, stage)` is what a judge writes."""
    drop = drop or {}
    for _ in range(limit):
        _, out = w.call(["next"])
        first = out.splitlines()[0]
        if first.startswith("done"):
            return out
        if first.startswith(HOUSE):
            w.call(shlex.split(first[len(HOUSE):]))
        elif first.startswith("judge "):
            for block in out.split("\n\n"):
                head = block.splitlines()[0].split()
                if head[0] != "judge":
                    continue
                path = re.search(r"Write your (?:verdict|answer) to (\S+)\. Then", block).group(1)
                if head[1] == "screen":
                    rows = re.search(r"Screen the homes in (\S+), one", block).group(1)
                    ids = [line.split(" | ")[0] for line in Path(rows).read_text(encoding="utf-8").splitlines() if line.strip()]
                    v = [{"id": i, **LEFT_OUT} if i in drop.get(head[2], ()) else {"id": i, "keep": True} for i in ids]
                else:
                    v = answer(head[3], head[1], head[2])
                if v is not None:
                    Path(path).write_text(json.dumps(v), encoding="utf-8")
        else:
            raise AssertionError(f"next printed what the session cannot do: {out}")
    raise AssertionError("the run never said done")


def maybes(hunt, home_id, stage):
    return B_FINAL if stage == "final" else A_MAYBE


def finish_of(w) -> dict:
    """The batch that ended the run: the last that landed."""
    end = w.site.ingests()[-1]
    assert end["run"].get("finished") is not None, end
    return end


def arrived(homes, *ids):
    """The homes the run's own collect stored: the site stamps a new home with the start of the run that stored it."""
    for h in homes:
        if h["property"]["id"] in ids:
            h["property"]["first_seen"] = NOW
    return homes


def test_a_finished_run_reports_each_hunt_it_judged():
    w = three(site_homes=arrived([annuity(), *many(12)], "p_00", "p_02", "p_03", "p_07", "p_08"))
    first = hunts.from_row(w.site.hunts[0])
    judged_before(w, "p_09", OWNER_HUNT)                       # an older judge's opportunity: judged again, not new
    settled(w, "p_10", first, tier="opportunity", score=86)      # its judge's opportunity, the final call owed: no slot
    settled(w, "p_11", first)                                    # judged by its judge, as they are: the last group
    settled(w, "p_12", first)
    assert w.call(["start", "--budget", "10"])[0] == 0         # Lena's 6 of the 10, Mom & Dad's 4, Friends' none
    w.site.hunts[0]["numbers"]["places_version"] = 4           # the places are saved again while the run goes

    drive(w, maybes, drop={OWNER_HUNT: {"p_01"}})

    # Lena's 6 slots: p_09 again, then the homes never judged by the rings (all alike here, so by id): p_00 the lines leave
    # out with no slot, p_01 the screener leaves out in its slot, p_02 to p_05 judged; p_06 to p_08 wait; p_11 and p_12
    # aren't checked; p_10's final call took none. The new homes are those this run stored, judged or not, but the one
    # the lines leave out: p_02, p_03, p_07 and p_08. Mom & Dad's: p_00 to p_03 of 13 never judged, 9 waiting; 5 of them new.
    assert finish_of(w)["reports"] == [
        {"hunt": OWNER_HUNT, "judged": 6, "new": 4, "waiting": 3, "unchecked": 2, "places": 3, "only": False},
        {"hunt": MOMS, "judged": 4, "new": 5, "waiting": 9, "unchecked": 0, "places": 1, "only": False},
    ], "the places it read at its start, not those saved since"
    assert finish_of(w)["run"]["status"] == "done"
    assert w.site.reports == {(RUN_ID, OWNER_HUNT): finish_of(w)["reports"][0], (RUN_ID, MOMS): finish_of(w)["reports"][1]}
    assert all("reports" not in b for b in w.site.ingests()[:-1]), "the finish's batch alone"


def test_a_backlog_of_homes_never_judged_is_not_new():
    # The site reads `new` as the homes a day brings, which take a hunt's share before any waiting home: a
    # backlog that waits for a first sweep, or that a Save brought into the search, is waiting, not new. Counted as new,
    # it took the whole share, and the page gave no date.
    w = World(site_homes=arrived(many(8), "p_07", "p_08"))    # six from before this run, two it stored
    assert w.call(["start", "--budget", "3"])[0] == 0
    drive(w, maybes)
    assert finish_of(w)["reports"] == [{"hunt": OWNER_HUNT, "judged": 3, "new": 2, "waiting": 5, "unchecked": 0, "places": 1, "only": False}], \
        "p_01 to p_03 judged, the two it stored new though neither is reached"


def test_a_failed_run_reports_what_it_judged():
    w = World()                                                # one hunt, as a site of places lists it: version 1
    assert w.call(["start"])[0] == 0
    screen(w)
    for _ in range(10):                                        # p_b's assessor answers; p_a's never does
        _, out = w.call(["next"])
        if out.startswith(HOUSE):
            w.call(shlex.split(out.splitlines()[0][len(HOUSE):]))
        elif w.site.current("p_b") is None:
            path = re.search(r"judge p_b assess \S+\n.*?Write your verdict to (\S+)\. Then", out, re.S).group(1)
            Path(path).write_text(json.dumps(A_MAYBE), encoding="utf-8")
        else:
            break
    assert w.site.current("p_b")["stage"] == "assess" and w.site.current("p_a") is None

    code, said = w.call(["fail", "the session ran out of time"])

    assert code == 0, said
    end = finish_of(w)
    assert end["run"]["status"] == "failed"
    assert end["reports"] == [{"hunt": OWNER_HUNT, "judged": 1, "new": 0, "waiting": 1, "unchecked": 0, "places": 1, "only": False}], \
        "p_a and p_b were stored before this run"


def test_a_run_that_ends_before_deciding_judged_no_hunt():
    # Failed while collecting, before its queue: it judged nothing, and a report of nothing would say no home waits.
    w = World()
    assert w.call(["start", "--collect"])[0] == 0
    assert w.call(["fail", "the collect never began"])[0] == 0
    assert finish_of(w)["run"]["status"] == "failed" and "reports" not in finish_of(w)


def test_a_site_that_says_nothing_of_places_gets_no_report_and_no_only():
    # Its hunts have no places, so none is judged, by a run or by a catch-up.
    w = World(places=False)
    code, said = w.call(["start"])
    assert code == 0 and "no places yet" in said, said
    assert w.call(["finish"])[0] == 0 and finish_of(w)["run"]["status"] == "done"
    assert all("reports" not in b and "only" not in b.get("run", {}) and "verdicts" not in b for b in w.site.ingests())

    w = World(places=False)                                    # a catch-up, the next morning
    w.clock += 24 * 3_600_000
    code, said = w.call(["start", "--hunt", OWNER_HUNT])
    assert code == 1 and "has no places yet: add one on its search page first" in said, said
    assert w.site.ingests() == []


@pytest.mark.parametrize("how", ["finish", "fail"])
def test_a_refused_report_still_ends_the_run(how):
    w = World()
    w.site.refuse_reports = 1                                  # the site answers 400 naming reports, once
    if how == "finish":
        assert drive_one(w, full_answers())[-1].endswith("done: Lena&Tom: judged 2 (1 opportunity, 1 maybe), 0 waiting, 0 failed")
    else:
        assert w.call(["start"])[0] == 0
        code, said = w.call(["fail", "a test"])
        assert code == 0 and said.startswith("failed: a test"), said
    refused = [body for path, body, _ in w.site.refused]
    assert len(refused) == 1 and refused[0]["reports"] and refused[0]["run"]["status"] == ("done" if how == "finish" else "failed")
    end = finish_of(w)
    assert "reports" not in end and end["run"] == {k: v for k, v in refused[0]["run"].items()}, "the same end, without them"
    assert w.site.runs[RUN_ID]["status"] == end["run"]["status"] and w.site.reports == {}


def test_a_refusal_that_names_no_report_is_a_refusal():
    # Only a refusal of the reports is answered by finishing without them: any other is the site's, as before.
    w = World()
    w.site.refuse_reports, w.site.refuse_saying = 1, "the site says no"
    transcript = drive_one(w, full_answers())
    assert any("not finished: refused" in t and "the site says no" in t for t in transcript), transcript[-6:]
    assert [b["reports"] for _, b, _ in w.site.refused] == [finish_of(w)["reports"]], "sent again as it was, reports and all"
    assert w.site.reports == {(RUN_ID, OWNER_HUNT): finish_of(w)["reports"][0]}


def test_a_catch_up_reports_only_and_its_head_names_the_hunt():
    w = three(site_homes=many(3))
    assert w.call(["start", "--hunt", OWNER_HUNT, "--budget", "10"])[0] == 0

    drive(w, maybes)

    lease = [body for path, body in w.site.writes if path == "/api/run/start"]
    assert lease and all(body["only"] == OWNER_HUNT for body in lease), "from its lease on, so the page shows it running"
    assert all(body["run"]["only"] == OWNER_HUNT for body in w.site.ingests())
    assert finish_of(w)["reports"] == [{"hunt": OWNER_HUNT, "judged": 3, "new": 0, "waiting": 0, "unchecked": 0, "places": 3, "only": True}], \
        "its hunt alone: the others weren't judged; a catch-up that collects nothing stores no new home"
    assert w.site.runs[RUN_ID]["only"] == OWNER_HUNT
