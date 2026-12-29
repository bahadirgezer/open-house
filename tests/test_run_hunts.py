"""Every hunt in turn: the run judges each hunt the site lists,
in the site's order, one hunt at a time, each by its own judge and on its own input, within its
share of the run's cap; a hunt with no guidance or no search, or a row the run cannot read, is left
out and said so, and the others are judged all the same."""

import json
import re
import shlex
from pathlib import Path

import pytest

import house.collect
from house import hunts, judge, run
from house.__main__ import main
from tests import hunt_seed
from tests.fake_site import OWNER, OWNER_HUNT, OWNERS_NUMBERS
from tests.homes import DAY, WORDS, home, listing
from tests.hunt_places_fixture import ROW
from tests.test_photos import JPEG
from tests.test_run import A_MAYBE, B_FINAL, B_OPP, BAD, NOW, RUN_ID, World

HOUSE = "run: uv run python -m house "
MOMS = "h_mom0000000"
FRIENDS = "h_frnd000000"
HERS = "A ground floor, or a lift.\n"
SEARCH = hunt_seed.SEARCH
# Mom & Dad's numbers as the site sends a hunt whose Station has no limit: Antwerp-Central alone and Centre, the
# stations beside them, and a ride of 1000 km, which is none. A limit is the edge of a hunt's search, and these tests
# share his homes in Mechelen with theirs.
ANTWERP = {**OWNERS_NUMBERS, "stations": [{"name": "Antwerp-Central", "lat": 51.2172, "lon": 4.4211}], "ride_km": 1000,
            "places": [{**ROW["STATION"], "limit_km": None, "points": [ROW["STATION"]["points"][1]]}, ROW["CENTRE"]], "places_version": 1}
# The owner's, as the site sends them: with their places.
OWNERS = {**OWNERS_NUMBERS, "places": hunt_seed.PLACES, "places_version": 1}
# A hunt with no places, as the site sends it (store.ts legacyNumbers): no stations, no ride limit, no places.
NO_PLACES = {**ANTWERP, "stations": [], "places": [], "places_version": 0}


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def hunt_row(hid, name, people, guidance, search=SEARCH, numbers=OWNERS, share=100, version=3):
    """A hunt as kind=hunts lists it, every one of `people` in it for themselves."""
    return {"id": hid, "name": name, "made_at": 1,
            "members": [{"id": OWNER if n == "Lena" else f"u_{n.lower()}", "name": n, "for_them": True, "removed": False}
                        for n in people],
            "guidance": {"version": version, "at": 1, "author": "him", "text": guidance},
            "search": None if search is None else {"version": 4, "at": 1, "author": "him", "scope": search},
            "numbers": {**numbers, "share": share}}


def two(share=(60, 40), **kw):
    """His hunt and Mom & Dad's, each with guidance and a search; theirs rides to Antwerp-Central alone."""
    w = World(**kw)
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, share=share[0]),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], HERS, numbers=ANTWERP, share=share[1])]
    return w


def many(n):
    return [home(home_id=f"p_{i:02d}", listings=[listing(source_id=str(1000 + i), n_photos=3)]) for i in range(1, n + 1)]


def settled(w, pid, h, tier="maybe", score=50):
    """A verdict of the hunt's own judge, on the home as it is: the hunt judges it again only if it changes."""
    inp = judge.build_input(w.site.homes[pid], h)
    w.site.inputs[inp.hash] = inp.text
    vid = f"{pid}:r_old:assess:{h.id}"
    w.site.verdicts[vid] = {"id": vid, "property_id": pid, "hunt": h.id, "stage": "assess", "tier": tier, "score": score,
                            "input_hash": inp.hash, "judge_version": judge.judge_version(h.guidance), "run_started": NOW - DAY,
                            "raw": {**B_OPP, "tier": tier, "score": score}}


def blocks(out):
    """Every judge block `next` printed: (hunt, home, stage, answer path); the screen's home and stage are "screen"."""
    found = []
    for block in out.split("\n\n"):
        head = block.splitlines()[0].split()
        if head[0] != "judge":
            continue
        hunt, home_id, stage = (head[2], "screen", "screen") if head[1] == "screen" else (head[3], head[1], head[2])
        found.append((hunt, home_id, stage, re.search(r"Write your (?:verdict|answer) to (\S+)\. Then", block).group(1)))
    return found


def rows_of(out):
    rows = re.search(r"Screen the homes in (\S+), one", out).group(1)
    return [line.split(" | ")[0] for line in Path(rows).read_text(encoding="utf-8").splitlines() if line.strip()]


def drive(w, answer, limit=200):
    """The scheduled session over every hunt: `answer(hunt, home, stage)` is what that judge writes (None:
    nothing); every screener keeps every home. Answers what `next` printed, step by step."""
    steps = []
    for _ in range(limit):
        _, out = w.call(["next"])
        steps.append(out)
        first = out.splitlines()[0]
        if first.startswith("done"):
            return steps
        if first.startswith(HOUSE):
            w.call(shlex.split(first[len(HOUSE):]))
        elif first.startswith("judge "):
            for hunt, home_id, stage, path in blocks(out):
                v = [{"id": i, "keep": True} for i in rows_of(out)] if home_id == "screen" else answer(hunt, home_id, stage)
                if v is not None:
                    Path(path).write_text(json.dumps(v), encoding="utf-8")
        else:
            raise AssertionError(f"next printed what the session cannot do: {out}")
    raise AssertionError("the run never said done:\n" + "\n".join(steps))


def state():
    return json.loads(Path("out/run/run.json").read_text(encoding="utf-8"))


def sent(w):
    return [v for body in w.site.ingests() for v in body.get("verdicts", []) if v["stage"] != "screen"]


def planned(st):
    """The assessments the run planned, by hunt."""
    out = {}
    for h in st["homes"]:
        if h["mode"] == "assess":
            out[h["hunt"]] = out.get(h["hunt"], 0) + 1
    return out


def leases(w):
    return [body for path, body in w.site.writes if path == "/api/run/start"]


# ---------------------------------------------------------------- one home, two hunts

def test_one_home_two_hunts_two_verdicts():
    w = two(site_homes=many(1), photo=JPEG)
    tries = {}

    def answer(hunt, home_id, stage):
        tries[hunt] = tries.get(hunt, 0) + 1
        return BAD if hunt == MOMS and tries[hunt] == 1 else A_MAYBE   # hers is refused once, then answered

    steps = drive(w, answer)

    got = sent(w)
    assert sorted((v["property_id"], v["hunt"]) for v in got) == sorted([("p_01", OWNER_HUNT), ("p_01", MOMS)])
    assert len({v["input_hash"] for v in got}) == 2, "each judged on its hunt's own input: her stations are not his"
    assert {v["input_hash"] for v in got} <= {i["hash"] for body in w.site.ingests() for i in body.get("inputs", [])}
    homes = {(h["hunt"], h["id"]): h["stages"]["assess"] for h in state()["homes"]}
    assert (homes[(MOMS, "p_01")]["refused"], homes[(MOMS, "p_01")]["asked"]) == (1, 2)
    assert (homes[(OWNER_HUNT, "p_01")]["refused"], homes[(OWNER_HUNT, "p_01")]["asked"]) == (0, 1), "her refusal is hers"
    assert len(w.photo_requests) == len(set(w.photo_requests)) == 3, "the home's photos are fetched once, for both"
    assert steps[-1] == "done: Lena&Tom: judged 1 (1 maybe), 0 waiting, 0 failed; Mom & Dad: judged 1 (1 maybe), 0 waiting, 0 failed"


def test_a_guidance_edit_moves_only_its_hunt():
    w = two(site_homes=many(1))
    assert w.call(["start"])[0] == 0
    versions = ("judge_version", "screen_version", "rules_version")
    first = {e["id"]: {k: e[k] for k in versions} for e in state()["hunts"]}
    w.call(["fail", "a test"])
    w.site.hunts[0]["guidance"] = {"version": 4, "at": 2, "author": "him", "text": WORDS + "\nA garden.\n"}
    w.clock += 60 * 60_000

    assert w.call(["start"])[0] == 0

    again = {e["id"]: {k: e[k] for k in versions} for e in state()["hunts"]}
    assert again[MOMS] == first[MOMS], "her judge is the one she had"
    assert all(again[OWNER_HUNT][k] != first[OWNER_HUNT][k] for k in versions), "his moved with his words"
    said = {h["hunt"]: h for h in leases(w)[-1]["hunts"]}
    assert {k: said[MOMS][k] for k in ("judge_version", "screen_version")} == {k: first[MOMS][k] for k in ("judge_version", "screen_version")}
    assert said[OWNER_HUNT]["judge_version"] == again[OWNER_HUNT]["judge_version"]


# ---------------------------------------------------------------- shares of the cap

@pytest.mark.parametrize("deep, want", [(20, {OWNER_HUNT: 6, MOMS: 4}), (3, {OWNER_HUNT: 3, MOMS: 7})])
def test_shares_split_the_cap(deep, want):
    w = two(share=(60, 40), site_homes=many(20))
    his = hunts.from_row(w.site.hunts[0])
    for i in range(deep + 1, 21):          # judged in his hunt on what they are now: not his to judge again
        settled(w, f"p_{i:02d}", his)

    assert w.call(["start", "--budget", "10"])[0] == 0

    st = state()
    assert planned(st) == want
    assert [e["budget"] for e in st["hunts"]] == [6, want[MOMS]], "his share and what he left; hers and what he left her"


@pytest.mark.parametrize("deep, want", [(20, {OWNER_HUNT: 10}), (3, {OWNER_HUNT: 3})])
def test_a_share_of_nothing_waits_for_its_catch_up(deep, want):
    # A hunt at 0 is in no scheduled run, not even for what the others leave.
    w = two(share=(100, 0), site_homes=many(20))
    his = hunts.from_row(w.site.hunts[0])
    for i in range(deep + 1, 21):
        settled(w, f"p_{i:02d}", his)

    assert w.call(["start", "--budget", "10"])[0] == 0

    assert planned(state()) == want
    assert next(e for e in state()["hunts"] if e["id"] == MOMS)["skipped"] == "no share yet"


def test_a_skipped_hunt_reserves_nothing():
    w = World(site_homes=many(8))
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, share=50),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], "", share=25, version=0),   # no guidance yet
                    hunt_row(FRIENDS, "Friends", ["Ann"], HERS, search=None, share=25)]      # no search yet

    assert w.call(["start", "--budget", "8"])[0] == 0
    assert planned(state()) == {OWNER_HUNT: 8}, "neither keeps a share it cannot use"
    steps = drive(w, lambda hunt, home_id, stage: A_MAYBE)

    assert not [q for _, _, q in w.site.requests if q.get("hunt") in (MOMS, FRIENDS)], "nothing is read for them"
    assert steps[-1] == ("done: Lena&Tom: judged 8 (8 maybe), 0 waiting, 0 failed; Mom & Dad: not judged, no guidance yet; "
                         "Friends: not judged, no search yet")
    assert {h["hunt"] for body in leases(w) for h in body["hunts"]} == {OWNER_HUNT}, "a hunt not judged names no judge"


def test_a_hunt_the_run_cannot_read_is_left_out_not_every_hunt():
    w = two(site_homes=many(1))
    w.site.hunts[1]["members"][0]["name"] = "Mom\nDad"     # a name no judge's task may carry

    steps = drive(w, lambda hunt, home_id, stage: A_MAYBE)

    assert [(v["property_id"], v["hunt"]) for v in sent(w)] == [("p_01", OWNER_HUNT)]
    assert steps[-1] == ("done: Lena&Tom: judged 1 (1 maybe), 0 waiting, 0 failed; Mom & Dad: not judged, its row cannot be "
                         "read: hunt h_mom0000000: members[0] must have an id, a name as the site writes it (1 to 30 letters, digits, spaces and & ' ’ . , -), for_them and removed")


# ---------------------------------------------------------------- the finals of the run

def test_the_finals_cap_holds_while_judging():
    w = World(site_homes=many(6))
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, share=50),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], HERS, share=25),
                    hunt_row(FRIENDS, "Friends", ["Ann"], "Near a park.\n", share=25)]
    friends = hunts.from_row(w.site.hunts[2])
    for pid, score in (("p_05", 84), ("p_06", 79)):        # theirs: opportunities still owed their final call
        settled(w, pid, friends, tier="opportunity", score=score)

    def answer(hunt, home_id, stage):
        if stage == "final":
            return B_FINAL
        return B_OPP if hunt == OWNER_HUNT and home_id in ("p_01", "p_02", "p_03", "p_04") else A_MAYBE

    assert w.call(["start", "--finals", "4"])[0] == 0
    drive(w, answer)

    finals = [(v["hunt"], v["property_id"]) for v in sent(w) if v["stage"] == "final"]
    assert len(finals) <= 4
    assert [p for h, p in finals if h == FRIENDS] == ["p_05"], "theirs keep their reserved final, to their best; p_06 waits"
    assert len([p for h, p in finals if h == OWNER_HUNT]) == 2, "his four opportunities get his share: two"


def test_an_earlier_hunts_reserved_finals_stand_against_a_later_backlog():
    """Mom & Dad's backlog of unsettled opportunities, planned before his assessors find
    any, took every final of the run, and his new opportunities waited a run for theirs."""
    w = World(site_homes=many(9))
    w.site.hunts = [hunt_row(OWNER_HUNT, "Lena&Tom", ["Lena"], WORDS, share=80),
                    hunt_row(MOMS, "Mom & Dad", ["Mom", "Dad"], HERS, numbers=ANTWERP, share=20)]
    theirs = hunts.from_row(w.site.hunts[1])
    for n, pid in enumerate(("p_05", "p_06", "p_07", "p_08", "p_09")):
        settled(w, pid, theirs, tier="opportunity", score=84 - n)

    def answer(hunt, home_id, stage):
        if stage == "final":
            return B_FINAL
        return B_OPP if hunt == OWNER_HUNT and home_id in ("p_01", "p_02", "p_03", "p_04") else A_MAYBE

    assert w.call(["start", "--finals", "5"])[0] == 0
    drive(w, answer)

    finals = [(v["hunt"], v["property_id"]) for v in sent(w) if v["stage"] == "final"]
    assert sorted(p for h, p in finals if h == OWNER_HUNT) == ["p_01", "p_02", "p_03", "p_04"], "his share is four: kept for him"
    assert [p for h, p in finals if h == MOMS] == ["p_05"], "theirs: their share, to their best; four wait for the next run"


# ---------------------------------------------------------------- the steps

def test_a_window_never_mixes_hunts(monkeypatch):
    monkeypatch.setattr(run, "AT_ONCE", 5)
    w = two(site_homes=many(3))
    settled(w, "p_03", hunts.from_row(w.site.hunts[0]))    # his queue: two homes; hers: three

    steps = drive(w, lambda hunt, home_id, stage: A_MAYBE)

    windows = [{hunt for hunt, home_id, _, _ in blocks(out) if home_id != "screen"} for out in steps if out.startswith("judge ")]
    assert [s for s in windows if s] == [{OWNER_HUNT}, {MOMS}], "his two in one window, then her three in another"
    assert [out for out in steps if out.startswith(HOUSE + "photos")] == [
        f"{HOUSE}photos {OWNER_HUNT}:p_01 {OWNER_HUNT}:p_02", f"{HOUSE}photos {MOMS}:p_01 {MOMS}:p_02 {MOMS}:p_03"]
    assert [out.splitlines()[0] for out in steps if out.startswith("judge screen")] == [
        f"judge screen {OWNER_HUNT}", f"judge screen {MOMS}"], "each hunt's screen before its first window"


def test_a_silent_screener_is_asked_again_and_then_given_up():
    w = two(site_homes=many(1))
    assert w.call(["start"])[0] == 0

    said = [w.call(["next"])[1].splitlines()[0] for _ in range(3)]

    assert said == [f"judge screen {OWNER_HUNT}", f"judge screen {OWNER_HUNT}", f"{HOUSE}photos {OWNER_HUNT}:p_01"]
    his, hers = state()["hunts"]
    assert his["screen"]["skipped"] == "the screener was asked 2 times and gave no answer that was accepted"
    assert hers["screen"]["asked"] == 0, "hers is asked when her turn comes"


def test_the_collect_reads_the_search_the_run_holds(monkeypatch):
    from tests.test_run_collect import Cloud, collecting
    w = Cloud()
    collecting(w)
    held = Path(f"out/run/{RUN_ID}/search.json")
    assert json.loads(held.read_text())["hunts"] == [{"id": OWNER_HUNT, "name": "Lena&Tom", "version": 6, "scope": SEARCH}]
    w.site.scope = {"version": 7, "at": 2, "author": "him", "scope": {**SEARCH, "postcodes": ["1000"]}}   # edited during the run
    w.call(["gather"])
    argv = w.spawned[0]
    assert argv[argv.index("--search") + 1] == str(held)

    asked = {}

    def collect(cfg, transport, known, **kw):
        asked["postcodes"] = [a.postcode for a in cfg.areas]
        return {"started": "s", "finished": "f", "listings": [], "seen": [], "row_hashes": {}, "out_of_scope": {},
                "pages": [], "health": []}

    monkeypatch.setattr(house.collect, "collect", collect)
    before = len(w.site.requests)
    assert main(argv[argv.index("collect"):], w.ctx([])) == 0   # the collect as the run starts it

    assert asked["postcodes"] == ["2000", "2800", "2801"], "the search as the run read it at its start"
    assert json.loads(Path(argv[argv.index("--out") + 1]).read_text())["scope_versions"] == {OWNER_HUNT: 6}
    assert not [q for _, _, q in w.site.requests[before:] if q.get("kind") == "hunts"], "the site's search is not read again"


# ---------------------------------------------------------------- a new hunt's first sweep

def test_a_scheduled_run_skips_a_hunt_with_no_places():
    # Without a place every home's ring is infinite (judge.priority): a hunt given a share first would be judged by
    # size alone. It waits for its places, as a hunt with no guidance waits for its words. A row with no stations
    # and no places reads as no places.
    w = two(site_homes=many(3))
    w.site.hunts[1]["numbers"] = NO_PLACES

    code, said = w.call(["start"])

    assert code == 0, said
    assert planned(state()) == {OWNER_HUNT: 3}
    assert next(e for e in state()["hunts"] if e["id"] == MOMS)["skipped"] == "no places yet"
    assert said.endswith("; Mom & Dad: not judged, no places yet"), said


@pytest.mark.parametrize("collect", [(), ("--collect",)])
def test_a_catch_up_of_a_hunt_with_no_search_is_refused(collect):
    w = two(site_homes=many(1))
    w.site.hunts[1]["search"] = None

    code, said = w.call(["start", *collect, "--hunt", MOMS])

    assert (code, said) == (1, "not started: start: Mom & Dad has no search yet: save one on its Search page first")
    assert leases(w) == [] and w.site.ingests() == [], "no lease taken, nothing sent"


@pytest.mark.parametrize("collect", [(), ("--collect",)])
def test_a_catch_up_of_a_hunt_with_no_places_is_refused(collect):
    w = two(site_homes=many(1))
    w.site.hunts[1]["numbers"] = NO_PLACES

    code, said = w.call(["start", *collect, "--hunt", MOMS])

    assert (code, said) == (1, "not started: start: Mom & Dad has no places yet: add one on its search page first")
    assert leases(w) == [] and w.site.ingests() == [], "no lease taken, nothing sent"


def test_a_refused_catch_up_holds_back_no_start():
    # A refusal took no lease and sent nothing, so the start that follows it, once the
    # hunt has its places, or the next scheduled one, is not refused for the half hour `next` says how the last ended.
    w = two(site_homes=many(1))
    w.site.hunts[1]["numbers"] = NO_PLACES
    assert w.call(["start", "--hunt", MOMS])[0] == 1
    w.clock += 5 * 60_000
    assert w.call(["next"])[1].startswith("done (not started): start: Mom & Dad has no places yet"), "next still says it"
    w.site.hunts[1]["numbers"] = dict(ANTWERP)

    code, said = w.call(["start", "--hunt", MOMS])

    assert code == 0 and said.startswith("started r_"), said
    assert len(leases(w)) == 1
    assert len(list(Path("out/run/runs").glob("*.json"))) == 1, "the refused run is kept with the others"


def test_a_run_kept_before_hunts_had_a_floor_reads_77():
    # A run under way at the deploy kept its hunts in run.json with no floor. Its `fail` reads them back
    # (summary, owed, granted, finals_of: hunts.from_state) and still writes its summary, each hunt at the floor it starts at.
    w = two(site_homes=many(1))
    assert w.call(["start"])[0] == 0
    st = state()
    assert [e["alert_floor"] for e in st["hunts"]] == [77, 77], "kept with the run"
    for e in st["hunts"]:
        del e["alert_floor"]
    Path("out/run/run.json").write_text(json.dumps(st), encoding="utf-8")

    assert w.call(["fail", "a test"]) == (0, "failed: a test")
    assert w.site.runs[RUN_ID]["status"] == "failed"
    assert w.site.runs[RUN_ID]["summary"].startswith("a test (Lena&Tom: judged 0, "), w.site.runs[RUN_ID]["summary"]
    assert [hunts.from_state(e).alert_floor for e in state()["hunts"]] == [77, 77]
