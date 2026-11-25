"""The scheduled run's upkeep: `dedupe --run` after the load and
before the queue, `addresses --run` and `place --run` after the last judge and before `finish`.
Each works in the run's own lease and under its id, within the run's budget, says itself in a line
or two that name no address, can be stopped and started again, and never stops the judging."""

import shlex

import pytest

from house import dedupe, place, run, upkeep
from house.identity import Candidate, Merge, Plan
from house.registers import FOUND, NOT_FOUND, UNREACHABLE, Official
from tests.fake_site import Killed
from tests.homes import DAY, T0, home, listing
from tests.neighbourhood import POINTS, Services
from tests.test_load import collected
from tests.test_run import RUN_ID, World, drive
from tests.test_run_collect import Cloud

HOUSE = "run: uv run python -m house "
DEDUPE, ADDRESSES, PLACE, FINISH = (f"{HOUSE}{step}" for step in ("dedupe --run", "addresses --run", "place --run", "finish"))


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def at(name: str, home_id: str, number: str, street: str = "Teststraat", postcode: str | None = None, **prop) -> dict:
    """A home at one of the made-up points the maps answer about (tests/neighbourhood.py), with its own address."""
    lat, lon = POINTS[name]
    postcode = postcode or ("1000" if name in ("square", "avenue") else "2800")
    facts = dict(postcode=postcode, street=street, number=number, lat=lat, lon=lon)
    return home(home_id=home_id, listings=[listing(source_id=home_id, **facts)], **facts, **prop)


def brussels(n: int, first: int = 1) -> list[dict]:
    """n homes at the square in Brussels, each its own address: one question to the noise map each."""
    return [at("square", f"p_{i:03d}", str(i)) for i in range(first, first + n)]


class Upkeep(Cloud):
    """The scheduled session's world, with the official register and the map services standing in
    for the real ones. A run that judges nothing (budget 0) has its upkeep as all there is to do."""

    def __init__(self, homes, out=None, **kw):
        super().__init__(site_homes=homes, out=collected(scope_version=6) if out is None else out, **kw)
        self.site.scope["scope"]["postcodes"].append("1000")      # Brussels has a noise map of its own, so some homes stand there
        self.found: dict = {}         # (street, number) -> the register's id; any other address is not in it
        self.points: dict = {}        # (street, number) -> where the register puts that address
        self.buildings: dict = {}     # (street, number) -> where a building stands whose flats the register has under other numbers
        self.silent: set = set()      # streets the register does not answer for
        self.asked: list = []         # every question to the register: (postcode, street, number, box)
        self.services = Services()
        self.per_question = 0         # ms the clock moves for each question to the register

    def ctx(self, lines):
        c = super().ctx(lines)
        c.resolve, c.building, c.place_get = self.resolve, self.building, self.services
        return c

    def resolve(self, postcode, street, number, box, near=None):
        self.asked.append((postcode, street, number, box))
        self.clock += self.per_question
        if street in self.silent:
            return Official(UNREACHABLE)
        found = self.found.get((street, number))
        lat, lon = self.points.get((street, number), POINTS["square"] if (street, number) in self.found else (None, None))    # both registers give one with every id
        return Official(FOUND, found, street, number, box, postcode=postcode, lat=lat, lon=lon) if found else Official(NOT_FOUND)


    def building(self, postcode, street, number, box, near=None):
        """As `resolve`, and for an address it does not have the building it is in, if that is in `buildings`."""
        said = self.resolve(postcode, street, number, box, near)
        at = self.buildings.get((street, number)) if said.outcome == NOT_FOUND else None
        return Official(FOUND, None, street, number, box, "the register has it as", postcode, *at[:2], ask_pin=len(at) > 2) if at else said


def judged(site, home_id: str, tier: str, score: int, stage: str = "assess"):
    """A verdict already on the site, from an earlier run."""
    vid = f"{home_id}:r_earlier:{stage}"
    site.verdicts[vid] = {"id": vid, "property_id": home_id, "stage": stage, "tier": tier, "score": score,
                          "input_hash": "h" * 32, "judge_version": "older", "run_started": T0 - DAY}


def through(w, until, budget="0", finals="0"):
    """The scheduled session from `start --collect` to the step `next` prints that starts with `until`.
    Judges write nothing, so each home is asked twice and left. Returns
    every line `next` and the steps printed, in order."""
    code, said = w.call(["start", "--collect", "--budget", budget, "--finals", finals])
    assert code == 0, said
    seen = [said]
    for _ in range(60):
        _, out = w.call(["next"])
        seen.append(out)
        if out.startswith(until):
            return seen
        first = out.splitlines()[0]
        if first.startswith(HOUSE):
            seen.append(w.call(shlex.split(first[len(HOUSE):]))[1])
        elif not first.startswith("judge "):
            raise AssertionError("\n".join(seen))
    raise AssertionError("never reached " + until + ":\n" + "\n".join(seen))


def finish(w):
    """From where the run is to `done`, doing what `next` prints."""
    seen = []
    for _ in range(20):
        _, out = w.call(["next"])
        seen.append(out)
        if out.startswith("done"):
            return seen
        seen.append(w.call(shlex.split(out.splitlines()[0][len(HOUSE):]))[1])
    raise AssertionError("\n".join(seen))


def register_batches(w):
    return [b for b in w.site.ingests() if b.get("register_ids") or b.get("register_checked")]


def steps_of(w):
    return w.site.runs[RUN_ID].get("steps") or {}


# ---------------------------------------------------------------- where each step is in a run

def test_dedupe_comes_after_the_load_and_before_the_queue_is_decided():
    w = Upkeep([at("house", "p_a", "1"), at("corner", "p_b", "2")])

    seen = through(w, DEDUPE, budget="30")

    assert any(s.startswith("loaded: ") for s in seen), "the load first"
    st = run.load(w.ctx([]))
    assert st["phase"] == "collecting" and st["homes"] == [], "nothing queued before the homes stored twice are joined"
    assert w.call(["screen"])[0] == 2, "nothing is judged before dedupe"


def test_a_home_stored_twice_is_joined_in_the_runs_own_lease_and_then_the_queue_is_decided_without_it():
    w = Upkeep([home(home_id="p_a"), home(home_id="p_b", listings=[listing(source_id="2")])])   # one address, two rows
    through(w, DEDUPE, budget="30")

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert w.site.homes["p_b"]["property"]["merged_into"] == "p_a"
    merges = [b for b in w.site.ingests() if b.get("merges")]
    assert merges and all(b["run"]["id"] == RUN_ID and b["run"]["kind"] == "normal" for b in merges)
    assert list(w.site.runs) == [RUN_ID], "no run of its own: the site sees one run"
    assert {b["id"] for p, b in w.site.writes if p == "/api/run/start"} == {RUN_ID}
    assert [h["id"] for h in run.load(w.ctx([]))["homes"]] == ["p_a"], "the home joined away is not judged"
    assert said.splitlines()[-1].startswith(f"judging {RUN_ID}: Lena&Tom: 1 home"), said
    assert w.call(["next"])[1].startswith("judge screen")


def test_addresses_then_place_come_after_the_last_judge_and_before_finish():
    w = Upkeep([at("house", "p_a", "1"), at("corner", "p_b", "2")])

    seen = through(w, ADDRESSES, budget="30")

    assert any("judge p_a assess" in s for s in seen), "the judging first"
    assert w.call(["addresses", "--run"])[0] == 0
    assert w.call(["next"])[1] == PLACE
    assert w.call(["place", "--run"])[0] == 0
    assert w.call(["next"])[1] == FINISH


def said_judged(w):
    """Which of its batches said the judges were done, by their place among them all."""
    return [i for i, b in enumerate(w.site.ingests()) if b["run"].get("judged")]


def test_the_run_says_once_that_its_judges_are_done_before_the_minutes_that_follow():
    # The site tells of the run's homes then (site/worker/api.ts): the end of the run can be an hour later.
    w = Upkeep(brussels(3))
    w.found.update({("Teststraat", str(i)): f"be-bru:{i}" for i in range(1, 4)})
    through(w, ADDRESSES, budget="30")
    assert said_judged(w) == [], "not while a judge is owed an answer"

    finish(w)

    batches = w.site.ingests()
    assert len(said_judged(w)) == 1 and batches[said_judged(w)[0]].keys() == {"contract", "run"}, "once, in a batch of its own"
    assert said_judged(w)[0] < min(i for i, b in enumerate(batches) if b.get("register_ids") or b.get("register_checked") or b.get("places"))
    assert not any(b["run"].get("judged") for b in batches if b["run"].get("status") != "running"), "the end says itself"


def test_a_site_that_did_not_hear_the_judges_are_done_is_told_by_the_next_step():
    w = Upkeep(brussels(2))
    through(w, ADDRESSES)
    w.site.fail_ingests = 1

    code, said = w.call(["addresses", "--run"])
    assert code == 0 and said.startswith("addresses: "), "the step goes on: the end of the run tells of them at the latest"
    assert said_judged(w) == []
    finish(w)

    assert len(said_judged(w)) == 1


def test_a_step_out_of_order_is_refused():
    w = Upkeep([at("house", "p_a", "1")])
    w.call(["start", "--collect"])

    for step in ("dedupe", "addresses", "place"):
        code, said = w.call([step, "--run"])
        assert code == 2 and said.startswith(f"refused: `{step} --run` is not the step the run expects"), said


@pytest.mark.parametrize("argv", [["dedupe", "--run", "--apply"], ["dedupe", "--run", "--registers"],
                                  ["addresses", "--run", "--apply"], ["place", "--run", "--again"],
                                  ["place", "--run", "--only", "p_a"]])
def test_a_step_of_the_run_takes_no_option_of_the_command_by_hand(argv, capsys):
    w = Upkeep([at("house", "p_a", "1")])
    through(w, DEDUPE)

    with pytest.raises(SystemExit) as stopped:
        w.call(argv)

    assert stopped.value.code == 2 and "--run" in capsys.readouterr().err
    assert run.load(w.ctx([]))["upkeep"]["dedupe"]["tries"] == 0, "nothing of the step was done"


def test_a_run_that_only_judges_takes_none_of_the_upkeep():
    w = World()

    transcript = drive(w, {})

    assert not any("--run" in line for line in transcript)
    assert run.load(w.ctx([])).get("upkeep") is None


def test_the_whole_scheduled_run_says_its_upkeep_in_its_end_and_on_the_site():
    w = Upkeep([at("house", "p_a", "1"), at("square", "p_b", "2")])
    w.found[("Teststraat", "1")] = "be-vl:1"
    through(w, DEDUPE)

    seen = finish(w)

    done = seen[-1]
    assert done.startswith("done: ") and "dedupe: " in done and "addresses: " in done and "place: " in done, done
    steps = steps_of(w)
    assert set(steps) == {"load", "dedupe", "addresses", "place"} and {s["outcome"] for s in steps.values()} == {"ok"}
    assert (steps["addresses"]["asked"], steps["addresses"]["done"]) == (2, 1)
    assert (steps["place"]["asked"], steps["place"]["done"]) == (2, 2)
    assert w.site.runs[RUN_ID]["status"] == "done"


def test_each_step_says_itself_in_two_lines_at_most_and_names_no_address():
    w = Upkeep(brussels(4, first=10) + [home(home_id="p_x"), home(home_id="p_y", listings=[listing(source_id="9")])])
    w.found.update({("Teststraat", "10"): "be-bru:1", ("Teststraat", "11"): "be-bru:2"})
    seen = through(w, DEDUPE)

    said = [w.call(["dedupe", "--run"])[1], w.call(["addresses", "--run"])[1], w.call(["place", "--run"])[1]]

    for text in said:
        assert len(text.splitlines()) <= 2, text
        assert "Teststraat" not in text and "Voorbeeldstraat" not in text, text
    assert said[0].startswith("dedupe: ") and said[1].startswith("addresses: ") and said[2].startswith("place: ")


# ---------------------------------------------------------------- dedupe

def test_dedupe_sends_only_the_pairs_the_site_does_not_hold_and_at_most_40_a_batch(monkeypatch):
    # The rules' questions are made here (identity's own tests hold the rules): 45 pairs, 3 of them stored already.
    w = Upkeep([at("square", f"p_{i:03d}", str(i)) for i in range(1, 91)])
    pairs = [(f"p_{i:03d}", f"p_{i + 1:03d}") for i in range(1, 90, 2)]
    w.site.candidates = [{"a": a, "b": b, "reason": "stored", "decided": None} for a, b in pairs[:3]]
    monkeypatch.setattr(dedupe, "plan", lambda homes, clicks, first, decided: Plan(
        [], [Candidate(a, b, "same place and facts") for a, b in pairs]))
    through(w, DEDUPE)

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    sent = [len(b["candidates"]) for b in w.site.ingests() if b.get("candidates")]
    assert sent == [40, 2], "the 3 pairs the site holds are not sent again; the 42 others in batches of at most 40"
    assert steps_of(w)["dedupe"]["pairs"] == 42


def test_dedupe_settles_the_questions_a_hard_fact_now_answers_and_says_so():
    # Two flats at one number without a box, the second in the next slot, asked about at their load.
    flat = dict(type="apartment", bedrooms=2, living_m2=85)
    a = home(home_id="p_a", listings=[listing(source_id="1", epc_kwh=152, **flat)], **flat)
    b = home(home_id="p_b", listings=[listing(source="site-b", source_id="2", epc_kwh=420, **flat)], address_slot=1, **flat)
    w = Upkeep([a, b])
    w.site.candidates = [{"a": "p_a", "b": "p_b", "reason": "same address, no box", "decided": None, "settled": None, "his": False}]
    through(w, DEDUPE)

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert [r for body in w.site.ingests() for r in body.get("settled", [])] == [{"a": "p_a", "b": "p_b", "rule": "another energy use"}]
    assert w.site.candidates[0]["settled"] == "another energy use"
    assert "1 settled as two homes" in said


def test_dedupe_makes_at_most_its_number_of_merges_a_run_and_the_rest_wait(monkeypatch):
    monkeypatch.setattr(upkeep, "MERGES_PER_RUN", 4)
    w = Upkeep([at("square", f"p_{i:03d}", str(i)) for i in range(1, 13)])
    monkeypatch.setattr(dedupe, "plan", lambda homes, clicks, first, decided: Plan(
        [Merge(f"p_{i + 1:03d}", f"p_{i:03d}", "address") for i in range(1, 12, 2)], []))      # 6 merges
    through(w, DEDUPE)

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert sum(len(b.get("merges", [])) for b in w.site.ingests()) == 4
    assert (steps_of(w)["dedupe"]["done"], steps_of(w)["dedupe"]["left"]) == (4, 2)
    assert "2 wait for the next run" in said


def test_dedupe_stopped_after_its_merges_does_not_merge_again_and_decides_the_queue():
    w = Upkeep([home(home_id="p_a"), home(home_id="p_b", listings=[listing(source_id="2")]), at("corner", "p_c", "3")])
    through(w, DEDUPE, budget="30")
    real, reads = w.site.state, []

    def dies_at_the_queue(params):
        if params.get("kind") == "properties":
            reads.append(1)
            if len(reads) == 2:          # the first read is dedupe's; the second, the queue's
                w.site.state = real
                raise Killed("the session died after the merges, before the queue")
        return real(params)

    w.site.state = dies_at_the_queue
    with pytest.raises(Killed):
        w.call(["dedupe", "--run"])
    merged = [b for b in w.site.ingests() if b.get("merges")]
    assert w.call(["next"])[1] == DEDUPE, "asked again"
    code, said = w.call(["dedupe", "--run"])

    assert code == 0 and said.splitlines()[-1].startswith(f"judging {RUN_ID}: Lena&Tom: 2 homes"), said
    assert [b for b in w.site.ingests() if b.get("merges")] == merged, "nothing merged twice"
    assert steps_of(w)["dedupe"]["done"] == 1


def test_dedupe_that_cannot_read_the_site_is_skipped_and_the_queue_is_still_decided():
    w = Upkeep([at("house", "p_a", "1"), at("corner", "p_b", "2")])
    through(w, DEDUPE, budget="30")
    w.site.status_for["/api/actions"] = 503

    code, said = w.call(["dedupe", "--run"])

    assert code == 0, said
    assert said.splitlines()[0].startswith("dedupe: skipped: ") and "503" in said
    assert steps_of(w)["dedupe"]["outcome"] == "skipped"
    assert said.splitlines()[-1].startswith(f"judging {RUN_ID}: Lena&Tom: 2 homes")


def test_a_lease_lost_during_dedupe_stops_the_run():
    w = Upkeep([home(home_id="p_a"), home(home_id="p_b", listings=[listing(source_id="2")])])
    through(w, DEDUPE, budget="30")
    w.site.runs["r_other"] = {"id": "r_other", "status": "running", "started": w.clock, "lease_until": w.clock + 10**9}

    assert w.call(["dedupe", "--run"])[0] == 1
    assert w.call(["next"])[1].startswith(f'{HOUSE}fail "dedupe: ')


# ---------------------------------------------------------------- addresses

def test_register_ids_go_to_the_site_25_a_batch_under_the_runs_own_id():
    w = Upkeep(brussels(30))
    w.found.update({("Teststraat", str(i)): f"be-bru:{i}" for i in range(1, 31)})
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    assert [len(b.get("register_ids", [])) for b in register_batches(w)] == [25, 5]
    assert all(b["run"]["id"] == RUN_ID for b in register_batches(w))
    assert all(h["property"]["address_id"] == f"be-bru:{int(i[2:])}" for i, h in w.site.homes.items())


def test_a_home_the_register_does_not_have_is_not_asked_again_until_its_address_changes():
    w = Upkeep(brussels(2))
    w.found[("Teststraat", "1")] = "be-bru:1"
    through(w, ADDRESSES)
    w.call(["addresses", "--run"])
    finish(w)
    assert [a[2] for a in w.asked] == ["1", "2"]
    assert w.site.homes["p_002"]["property"]["register_checked"] == "1000|teststraat|2|"

    w.clock += run.RECENT + 60_000              # the next scheduled run
    w.asked.clear()
    through(w, ADDRESSES)
    w.call(["addresses", "--run"])
    assert w.asked == [], "asked once: the register's answer is kept on the site"

    finish(w)
    w.site.homes["p_002"]["property"]["number"] = "2A"       # its ad gave its number otherwise since
    w.site.homes["p_002"]["listings"][0]["data"]["number"] = "2A"
    w.clock += run.RECENT + 60_000
    through(w, ADDRESSES)
    w.call(["addresses", "--run"])
    assert [a[2] for a in w.asked] == ["2A"]


def test_a_home_whose_flat_the_register_does_not_have_stands_at_its_building():
    """All ads of a home may give one wrong pin, far from its street."""
    w = Upkeep(brussels(3))
    w.buildings.update({("Teststraat", "1"): (51.0150, 4.4690), ("Teststraat", "3"): (51.05, 4.57, "only by the ad's pin")})
    before = {i: (h["property"]["lat"], h["property"]["lon"]) for i, h in w.site.homes.items()}
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    p = {i: h["property"] for i, h in w.site.homes.items()}
    assert (p["p_001"]["lat"], p["p_001"]["lon"]) == (51.0150, 4.4690) and p["p_001"]["placed_key"] == "1000|teststraat|1|"
    assert p["p_001"].get("address_id") is None, "the building's point is no id of the flat's address"
    assert all((p[i]["lat"], p[i]["lon"]) == before[i] and not p[i].get("placed_key") for i in ("p_002", "p_003"))
    assert len(w.asked) == 3 and all(p[i]["register_checked"] for i in p), "one question a home, and none again"


def test_at_most_its_number_of_homes_are_asked_a_run_by_worth(monkeypatch):
    monkeypatch.setattr(upkeep, "ADDRESSES_PER_RUN", 2)
    w = Upkeep(brussels(4))
    judged(w.site, "p_003", "opportunity", 81, stage="final")
    judged(w.site, "p_002", "maybe", 60)
    judged(w.site, "p_004", "no", 0, stage="screen")
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    assert [a[2] for a in w.asked] == ["3", "2"], "the opportunity first, then the maybe; a home never judged, then the one left out, wait"
    assert steps_of(w)["addresses"]["left"] == 2 and "2 wait" in said


def test_a_home_without_a_pin_is_asked_about_before_any_with_one(monkeypatch):
    """The register's point is the only one a home from an alert mail can get: until it is asked, the
    map cannot draw it. By worth alone such homes would wait behind all the others."""
    monkeypatch.setattr(upkeep, "ADDRESSES_PER_RUN", 2)
    w = Upkeep(brussels(4))
    judged(w.site, "p_003", "opportunity", 81, stage="final")
    judged(w.site, "p_002", "maybe", 60)
    for has in (w.site.homes["p_004"]["property"], w.site.homes["p_004"]["listings"][0]["data"]):     # from an alert mail, never judged
        has["lat"] = has["lon"] = None
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    assert [a[2] for a in w.asked] == ["4", "3"], "the home without a pin, then the opportunity; the maybe waits"


def test_asking_stops_once_the_steps_time_is_spent():
    w = Upkeep(brussels(5))
    w.per_question = 2 * 60_000
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    assert len(w.asked) == 3, "asked at 0, 2 and 4 minutes; at 6 the step's 5 minutes are spent"
    assert steps_of(w)["addresses"]["left"] == 2 and steps_of(w)["addresses"]["outcome"] == "ok"


def test_three_unanswered_in_a_row_stop_the_step_and_the_run_goes_on():
    w = Upkeep(brussels(5))
    w.silent.add("Teststraat")
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    assert len(w.asked) == 3
    assert steps_of(w)["addresses"]["outcome"] == "stopped" and "did not answer" in said
    assert not any(h["property"].get("register_checked") for h in w.site.homes.values()), "no answer is not an answer"
    assert w.call(["next"])[1] == PLACE


def test_two_homes_at_one_register_address_are_a_question_and_the_rest_of_the_batch_lands():
    w = Upkeep(brussels(3))
    w.found.update({("Teststraat", "1"): "be-bru:9", ("Teststraat", "2"): "be-bru:9", ("Teststraat", "3"): "be-bru:3"})
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    ids = {i: h["property"].get("address_id") for i, h in w.site.homes.items()}
    assert ids == {"p_001": "be-bru:9", "p_002": None, "p_003": "be-bru:3"}
    pairs = [c for b in w.site.ingests() for c in b.get("candidates", [])]
    assert [(c["a"], c["b"], c["reason"]) for c in pairs] == [("p_001", "p_002", "same register address")]
    assert w.site.homes["p_002"]["property"]["register_checked"] == "1000|teststraat|2|", "not asked again"
    assert steps_of(w)["addresses"]["pairs"] == 1


def test_a_home_with_no_number_or_no_register_is_neither_asked_nor_waiting():
    w = Upkeep([at("square", "p_001", "1"), at("square", "p_002", None), at("house", "p_003", "3", postcode="4000")])
    through(w, ADDRESSES)

    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    assert [a[2] for a in w.asked] == ["1"]
    assert (steps_of(w)["addresses"]["asked"], steps_of(w)["addresses"]["left"]) == (1, 0)


def test_a_batch_the_site_refuses_for_no_one_home_stops_the_step_and_the_run_still_ends_done():
    w = Upkeep(brussels(3))
    w.found.update({("Teststraat", str(i)): f"be-bru:{i}" for i in range(1, 4)})
    through(w, ADDRESSES)
    w.site.status_for["/api/ingest"] = 400

    code, said = w.call(["addresses", "--run"])
    del w.site.status_for["/api/ingest"]

    assert code == 0, said
    assert "refused" in said
    seen = finish(w)
    assert seen[-1].startswith("done: ") and w.site.runs[RUN_ID]["status"] == "done"
    assert steps_of(w)["addresses"]["outcome"] == "stopped"


def test_addresses_stopped_midway_is_asked_again_and_sends_nothing_twice(monkeypatch):
    monkeypatch.setattr(upkeep, "REGISTER_A_BATCH", 2)
    w = Upkeep(brussels(5))
    w.found.update({("Teststraat", str(i)): f"be-bru:{i}" for i in range(1, 6)})
    through(w, ADDRESSES)
    real = w.site.ingest

    def lands_then_dies(body):
        status, answer = real(body)
        if status == 200 and body.get("register_ids"):
            w.site.ingest = real
            w.site.writes.append(("/api/ingest", body))     # it landed
            raise Killed("the session died after the first batch of ids landed")
        return status, answer

    w.site.ingest = lands_then_dies
    with pytest.raises(Killed):
        w.call(["addresses", "--run"])
    assert w.call(["next"])[1] == ADDRESSES
    code, said = w.call(["addresses", "--run"])

    assert code == 0, said
    sent = [r["property_id"] for b in register_batches(w) for r in b.get("register_ids", [])]
    assert sorted(sent) == ["p_001", "p_002", "p_003", "p_004", "p_005"] and len(sent) == 5, "each id sent once"
    assert (steps_of(w)["addresses"]["asked"], steps_of(w)["addresses"]["done"]) == (5, 5)


def test_a_step_tried_twice_and_never_finished_is_skipped_and_the_run_finishes():
    w = Upkeep(brussels(2))
    through(w, ADDRESSES)

    def dies(*a, **k):
        raise Killed("the session died while asking the register")

    w.building = dies
    for _ in range(2):
        assert w.call(["next"])[1] == ADDRESSES
        with pytest.raises(Killed):
            w.call(["addresses", "--run"])

    assert w.call(["next"])[1] == PLACE
    assert steps_of(w).get("addresses", {}).get("outcome") in (None, "skipped")
    seen = finish(w)
    assert "addresses: skipped" in seen[-1], seen[-1]
    assert steps_of(w)["addresses"]["outcome"] == "skipped"


# ---------------------------------------------------------------- place

def test_places_go_to_the_site_10_a_batch_under_the_runs_own_id():
    w = Upkeep(brussels(12))
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    batches = [b for b in w.site.ingests() if b.get("places")]
    assert [len(b["places"]) for b in batches] == [10, 2] and all(b["run"]["id"] == RUN_ID for b in batches)
    assert sorted(w.site.places) == sorted(w.site.homes)
    assert w.services.whats() == ["noise-front"] * 12, "Brussels: its noise map, one question a home"


def test_at_most_its_number_of_homes_are_looked_up_a_run_by_worth(monkeypatch):
    monkeypatch.setattr(upkeep, "PLACES_PER_RUN", 2)
    w = Upkeep(brussels(3) + [at("house", "p_t", "9")])
    judged(w.site, "p_t", "opportunity", 79, stage="final")
    judged(w.site, "p_002", "maybe", 70)
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    assert sorted(w.site.places) == ["p_002", "p_t"]
    assert steps_of(w)["place"]["left"] == 2 and "2 wait" in said


def test_three_homes_in_a_row_with_a_map_that_does_not_answer_stop_the_step():
    w = Upkeep(brussels(6))
    w.services.down.add("noise-front")
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    assert len(w.services.asked) == 3
    assert steps_of(w)["place"]["outcome"] == "stopped" and "did not answer" in said
    assert len(w.site.places) == 3 and all(p["error"] for p in w.site.places.values()), "what was asked is stored as not read"
    assert w.call(["next"])[1] == FINISH


GONE = place.Declined("LayerNotDefined: The layer 'bruenvi_noise_road_lden_16' does not exist.")


def flemish(n: int, first: int = 501) -> list[dict]:
    """n homes in Voorbeeldstraat, each its own address: plot, noise at the front and in the garden, flood twice."""
    return [at("house", f"p_{i:03d}", str(i)) for i in range(first, first + n)]


def looked_at_before(w, home_id: str, name: str, error: str, ago: int = 2 * DAY):
    """A look of an earlier run that failed, as the site keeps it."""
    region = "be-bru" if name in ("square", "avenue") else "be-vl"
    w.site.places[home_id] = {"property_id": home_id, "looked_up_at": w.clock - ago, "read_lat": POINTS[name][0], "read_lon": POINTS[name][1],
                              "region": region, "precision": "exact", "error": error}


def test_a_map_that_is_gone_holds_back_only_the_homes_that_need_it():
    """A missing noise layer in Brussels must not block lookups in Flanders."""
    w = Upkeep(brussels(6) + flemish(4))
    for i in range(1, 7):
        judged(w.site, f"p_{i:03d}", "opportunity", 79, stage="final")       # the homes of Brussels come first
    w.services.instead[("square", "noise-front")] = GONE
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    assert len(w.services.whats("square")) == 3, "asked for three homes, and then left alone"
    places = w.site.places
    assert sorted(places) == ["p_001", "p_002", "p_003", "p_501", "p_502", "p_503", "p_504"], "a home nothing can be asked for is left as it was"
    assert all(places[f"p_50{i}"]["error"] is None for i in range(1, 5))
    step = steps_of(w)["place"]
    assert (step["outcome"], step["done"], step["asked"], step["left"]) == ("stopped", 4, 7, 6)
    assert "Brussels' noise map said \"LayerNotDefined: The layer 'bruenvi_noise_road_lden_16' does not exist.\"" in step["line"]
    assert w.call(["next"])[1] == FINISH


def test_homes_that_wait_for_a_map_that_is_out_take_no_place_in_the_run(monkeypatch):
    monkeypatch.setattr(upkeep, "PLACES_PER_RUN", 5)
    w = Upkeep(brussels(9) + flemish(3))
    for i in range(1, 10):
        judged(w.site, f"p_{i:03d}", "opportunity", 79, stage="final")
    w.services.down.add(("square", "noise-front"))
    through(w, PLACE)

    w.call(["place", "--run"])

    assert sorted(w.site.places) == ["p_001", "p_002", "p_003", "p_501", "p_502"], "the run's five: three that failed, and two it could do"


def test_a_flemish_home_is_stored_with_what_the_other_maps_said():
    w = Upkeep(flemish(5))
    w.services.down |= {"flood-plot", "flood-near"}
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    assert len(w.site.places) == 5 and len([x for x in w.services.whats() if x.startswith("flood")]) == 6, "three homes, two questions each"
    for row in w.site.places.values():
        assert (row["parcel_m2"], row["noise_front"], row["flood_near"]) == (143, "Lden6569", None) and row["error"].startswith("flood on the plot: ")
    step = steps_of(w)["place"]
    assert (step["outcome"], step["asked"], step["left"]) == ("stopped", 5, 5) and "the flood map did not answer (no answer in 30 s)" in step["line"]


def test_the_step_ends_early_only_when_every_map_fails():
    w = Upkeep(brussels(6) + flemish(6))
    w.services.down |= {"parcel", "noise-front", "flood-near"}
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    assert len(w.site.places) == 6 and w.services.whats("house") == ["parcel", "noise-front", "flood-near"] * 3 and len(w.services.whats("square")) == 3
    line = steps_of(w)["place"]["line"]
    assert all(name in line for name in ("the plot map", "Flanders' noise map", "Brussels' noise map", "the flood map")), line


def test_a_map_that_misses_a_home_now_and_then_is_not_out():
    w = Upkeep(brussels(9))

    class Now(Services):
        def __call__(self, url, params, post=False):
            self.down = {"noise-front"} if len(self.asked) % 3 else set()       # two of three go unanswered
            return super().__call__(url, params, post)

    w.services = Now()
    through(w, PLACE)

    w.call(["place", "--run"])

    assert len(w.site.places) == 9 and steps_of(w)["place"]["outcome"] == "ok"


def test_a_home_is_not_looked_up_again_for_a_map_that_is_still_out():
    w = Upkeep(flemish(5))
    looked_at_before(w, "p_501", "house", "flood on the plot: no answer (HTTP 503); flood in the street: no answer (HTTP 503)")
    looked_at_before(w, "p_502", "house", "the plot: no answer (HTTP 503)")
    before = dict(w.site.places["p_501"])
    judged(w.site, "p_501", "maybe", 60)            # of the two the later
    judged(w.site, "p_502", "opportunity", 79, stage="final")
    w.services.down |= {"flood-plot", "flood-near"}
    through(w, PLACE)

    w.call(["place", "--run"])

    assert w.site.places["p_501"] == before, "only its flood facts are missing, and the flood map is out"
    assert w.site.places["p_502"]["parcel_m2"] == 143, "its plot was missing, and the plot map answers"


def test_looks_that_failed_get_a_share_of_every_run_however_many_homes_are_new(monkeypatch):
    """Else they stand behind every home never looked up, opportunities among them, and are never asked again."""
    monkeypatch.setattr(upkeep, "PLACES_PER_RUN", 8)
    w = Upkeep(brussels(20))
    for i in range(15, 21):
        looked_at_before(w, f"p_{i:03d}", "square", "noise at the front: no answer (HTTP 503)")
    judged(w.site, "p_019", "opportunity", 79, stage="final")
    judged(w.site, "p_020", "opportunity", 78, stage="final")
    through(w, PLACE)

    w.call(["place", "--run"])

    again = [h for h, p in w.site.places.items() if h >= "p_015" and not p["error"]]
    assert sorted(again) == ["p_019", "p_020"], "one look in four, the homes most worth it first"
    assert sum(1 for h in w.site.places if h < "p_015") == 6
    assert steps_of(w)["place"]["left"] == 12


def test_the_share_of_failed_looks_is_spread_so_a_run_cut_by_the_clock_has_some_too():
    w = Upkeep(brussels(12))
    looked_at_before(w, "p_012", "square", "noise at the front: no answer (HTTP 503)")

    class Slow(Services):
        def __call__(self, url, params, post=False):
            w.clock += 90_000                   # four homes fill the step's six minutes
            return super().__call__(url, params, post)

    w.services = Slow()
    through(w, PLACE)

    w.call(["place", "--run"])

    assert len(w.services.asked) == 4 and w.site.places["p_012"]["error"] is None


def test_what_one_kind_of_home_leaves_of_a_run_the_other_takes(monkeypatch):
    monkeypatch.setattr(upkeep, "PLACES_PER_RUN", 8)
    w = Upkeep(brussels(9))
    for i in range(2, 10):
        looked_at_before(w, f"p_{i:03d}", "square", "noise at the front: no answer (HTTP 503)")
    through(w, PLACE)

    w.call(["place", "--run"])

    assert w.site.places["p_001"]["error"] is None and sum(1 for p in w.site.places.values() if not p["error"]) == 8


def test_looking_up_stops_once_the_steps_time_is_spent():
    w = Upkeep(brussels(9))

    class Slow(Services):
        def __call__(self, url, params, post=False):
            w.clock += 60_000                   # a minute a question
            return super().__call__(url, params, post)

    w.services = Slow()
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    assert len(w.site.places) == 6, "a minute a home: at 6 minutes the step's time is spent"
    assert steps_of(w)["place"]["left"] == 3


def test_a_look_that_failed_is_asked_again_by_a_run_a_day_later_and_not_sooner():
    w = Upkeep(brussels(1))
    w.site.places["p_001"] = {"property_id": "p_001", "looked_up_at": w.clock - DAY // 2, "read_lat": POINTS["square"][0],
                              "read_lon": POINTS["square"][1], "region": "be-bru", "precision": "exact",
                              "error": "noise at the front: no answer (no answer in 30 s)"}
    through(w, PLACE)
    w.call(["place", "--run"])
    assert w.services.asked == [], "half a day: not yet"
    finish(w)

    w.clock += DAY
    through(w, PLACE)
    w.call(["place", "--run"])
    assert w.services.whats() == ["noise-front"] and w.site.places["p_001"]["error"] is None


def test_a_row_the_site_refuses_is_stored_as_a_failed_look_and_the_run_goes_on(monkeypatch):
    w = Upkeep(brussels(2))
    real = w.site.places_problem

    def refuses_the_first(rows):
        named = next((n for n, r in enumerate(rows, 1) if r["property_id"] == "p_001" and not r.get("error")), None)
        return f'place {named} (p_001): "noise_front" no band the site knows' if named else real(rows)

    w.site.places_problem = refuses_the_first
    through(w, PLACE)

    code, said = w.call(["place", "--run"])

    assert code == 0, said
    assert w.site.places["p_001"]["error"].startswith("the site refused what was read") and w.site.places["p_002"]["error"] is None
    assert w.call(["next"])[1] == FINISH


def test_every_home_the_register_knows_stands_at_the_registers_point_one_with_an_id_from_before_too_and_is_asked_once():
    w = Upkeep(brussels(3))
    w.site.homes["p_003"]["property"]["address_id"] = "be-bru:3"          # stored before the run took the point
    for has in (w.site.homes["p_001"]["property"], w.site.homes["p_001"]["listings"][0]["data"]):     # from an alert mail
        has["lat"] = has["lon"] = None
    w.found.update({("Teststraat", str(n)): f"be-bru:{n}" for n in (1, 2, 3)})
    w.points.update({("Teststraat", str(n)): POINTS["avenue"] for n in (1, 2, 3)})
    through(w, ADDRESSES)
    w.call(["addresses", "--run"])
    finish(w)
    assert [a[2] for a in w.asked] == ["1", "2", "3"], "no pin first, then no id, then the ones that wait for their point alone"
    assert all((p["lat"], p["lon"]) == POINTS["avenue"] for p in (h["property"] for h in w.site.homes.values())), "the ads' pins said the square"

    w.clock += run.RECENT + 60_000              # the next scheduled run
    w.asked.clear()
    through(w, ADDRESSES)
    w.call(["addresses", "--run"])
    assert w.asked == []


def test_when_more_homes_are_to_be_joined_than_a_run_takes_those_never_judged_go_first(monkeypatch):
    # Left for the next run, a home no judge has read would be judged, and pushed, by itself.
    monkeypatch.setattr(upkeep, "MERGES_PER_RUN", 1)
    twice = [home(home_id=i, listings=[listing(source=s, source_id=i, epc_ref=None, **f)], **f)
             for n in ("1", "2") for i, s in ((f"p_{n}a", "site-a"), (f"p_{n}b", "site-b"))
             for f in [dict(postcode="2800", street="Kladstraat", number=n, box="3", price=300_000 + int(n))]]
    w = Upkeep(twice)
    plan = dedupe.planned

    def judged(got):
        rows, made, clicks = plan(got)
        for i, r in rows.items():
            r["verdicts"] = {"h": {"stage": "assess"}} if i.startswith("p_1") else {}
        return rows, made, clicks
    monkeypatch.setattr(dedupe, "planned", judged)
    through(w, DEDUPE)
    w.call(["dedupe", "--run"])
    assert [m["from"][:3] for b in w.site.ingests() for m in b.get("merges", [])] == ["p_2"]


# ---------------------------------------------------------------- a site put back to one from before a step, while the run is under way

@pytest.mark.parametrize("how", ["finish", "fail"])
def test_a_site_put_back_to_before_some_steps_takes_the_end_of_the_run_without_their_reports(how):
    w = Upkeep([at("house", "p_a", "1")])
    through(w, FINISH)
    did = set(steps_of(w))
    w.site.step_names = ("load", "dedupe", "compare")          # it refuses every head that names another, whatever else is in it

    code, said = w.call(["finish"] if how == "finish" else ["fail", "a test"])

    assert code == 0 and said.startswith("finished: " if how == "finish" else "failed: a test"), said
    end = w.site.ingests()[-1]["run"]
    assert (end["status"], set(end["steps"])) == ("done" if how == "finish" else "failed", did - {"addresses", "place"}) and {"addresses", "place"} < did
    assert w.site.holder() is None, "no lease keeps the next run out"
    assert end["summary"].endswith("; the site does not know the step addresses: its report is left out; the site does not know the step place: its report is left out")
    assert how == "fail" or said == f"finished: {end['summary']}"


def test_a_refusal_that_names_no_report_the_run_sent_is_said_as_it_is():
    w = Upkeep([at("house", "p_a", "1")])
    through(w, FINISH)
    w.site.head_problem = lambda head: "run: \"sun\" is not a step of the run's upkeep"      # none of this run's

    code, said = w.call(["finish"])

    assert code == 1 and said.startswith("not finished: refused (HTTP 400): run: \"sun\"") and len(w.site.refused) == 1, "and is not asked for ever"
