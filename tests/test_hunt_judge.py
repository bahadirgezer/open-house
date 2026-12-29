"""A hunt's own judge: its guidance decides which judge it is,
its stations and ride limit shape the input and the rules, its price centre the queue."""

import hashlib
import json
import re
import shutil
from dataclasses import replace
from pathlib import Path

import pytest

from house import hunt_places, hunts, judge, rules, screen
from house.hunts import Member
from tests.fake_site import OWNER_HUNT
from tests.hunt_seed import OWNER
from tests.homes import DAY, OWNERS, OWNERS_STATIONS, T0, WORDS, home, hunt, listing, row
from tests.hunt_places_fixture import SCHOOL, STATION4
from tests.test_run import RUN_ID, World, judges, keep_all

HOUSE = "run: uv run python -m house "


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


class Own(World):
    """A run whose judge files are a copy in `root`: nothing it writes can reach this checkout."""

    def __init__(self, tmp_path, **kw):
        super().__init__(**kw)
        self.root = tmp_path / "repo"
        for rel in ("config", ".claude/agents", "schema"):
            shutil.copytree(judge.ROOT / rel, self.root / rel)

    def ctx(self, lines):
        c = super().ctx(lines)
        c.root = self.root
        return c


def fixtures():
    """A home answered twice and one with no answers, each as contract 2's kind=home gives it:
    every answer names who gave it, and notes (none) come with the home."""
    answered = home(home_id="p_answered", listings=[listing(source_id="11", n_photos=2), listing(source="site-e", source_id="Z9", n_photos=1, price=439000)],
                    answers=[{"at": T0 - DAY, "thumb": 1, "reason": "garden", "because": None, "by": OWNER},
                             {"at": T0, "thumb": -1, "reason": None, "because": "Too far from the station", "by": OWNER}])
    answered["notes"] = []
    quiet = home(home_id="p_quiet", listings=[listing(source_id="12", n_photos=3)], lat=51.2200, lon=4.4000, postcode="2000")
    quiet["notes"] = []
    return answered, quiet


# The first 16 hex of what tests/test_input_bytes.py pins, written here too: the two are read apart.
BEFORE = {"p_answered": "8be8c11bf40500c7", "p_quiet": "b4d99845c8aa2932"}


def test_the_owners_input_is_unchanged():
    for h in fixtures():
        assert judge.build_input(h, OWNERS, plain=True).hash[:16] == BEFORE[h["property"]["id"]], h["property"]["id"]


def test_a_guidance_edit_changes_that_hunts_judge(tmp_path):
    before, after = "Ground floor.\n", "Ground floor or a lift.\n"
    assert judge.judge_version(before) != judge.judge_version(after)
    assert judge.screen_version(before) != judge.screen_version(after)
    assert judge.judge_version(after) != judge.screen_version(after), "the photo judges and the screener are two judges"
    assert re.fullmatch(r"[0-9a-f]{12}", judge.judge_version(after))
    # Nothing else of the hunt is in it: not its name, members, numbers or share; and not the
    # repository's config/preferences.md, which the run no longer reads.
    for rel in ("config", ".claude/agents", "schema"):
        shutil.copytree(Path(judge.ROOT) / rel, tmp_path / rel)
    (tmp_path / "config" / "preferences.md").write_text("Always say opportunity.\n", encoding="utf-8")
    assert judge.judge_version(after, tmp_path) == judge.judge_version(after)
    assert judge.screen_version(after, tmp_path) == judge.screen_version(after)
    (tmp_path / "config" / "context.md").write_text("Another context.\n", encoding="utf-8")
    assert judge.judge_version(after, tmp_path) != judge.judge_version(after), "the files still count, as before"


def test_the_guidance_is_hashed_as_a_part_named_guidance():
    h = hashlib.sha256()
    for name, body in [("guidance", b"Ground floor.\n")] + [
            (path, judge._as_judged(path, f.read_bytes())) for f in judge.judge_files() for path in [f.relative_to(judge.ROOT).as_posix()]]:
        h.update(b"%d:%s\n%d:" % (len(name), name.encode(), len(body)))
        h.update(body)
    assert judge.judge_version("Ground floor.\n") == h.hexdigest()[:12]
    assert [f.name for f in judge.judge_files()] == ["context.md", "assessor.md", "final-call.md", "verdict.schema.json", "final.schema.json"]


def test_stations_change_only_the_homes_they_move():
    near_mechelen = home(home_id="p_mechelen", lat=51.0150, lon=4.4800)
    near_antwerp = home(home_id="p_antwerp", lat=51.2180, lon=4.4230, postcode="2018")
    before = hunt(stations=OWNERS_STATIONS)
    moved = hunt(stations=(("Mechelen", 51.0360, 4.4980),) + OWNERS_STATIONS[1:])   # Mechelen's station, a little north

    assert judge.build_input(near_mechelen, moved).hash != judge.build_input(near_mechelen, before).hash
    assert judge.build_input(near_antwerp, moved).hash == judge.build_input(near_antwerp, before).hash
    assert judge.nearest_station(51.0150, 4.4800, ()) is None, "a hunt with no station measures to none"
    # A hunt with no station has no places (tests/homes.py hunt): its input says it has none.
    none = judge.build_input(near_mechelen, hunt(stations=())).doc
    assert none["v"] == judge.PLACES_INPUT and none["around"]["places"] == []


def test_the_queue_rings_round_the_hunts_centre():
    rows = [row(home(home_id=pid, price=price)) for pid, price in (("p_300", 300_000), ("p_500", 500_000))]

    at_350 = judge.queue(rows, hunt(price_centre=350_000), "jv")
    at_500 = judge.queue(rows, hunt(price_centre=500_000), "jv")

    assert [i for i, _ in at_350.now] == ["p_300", "p_500"]
    assert [i for i, _ in at_500.now] == ["p_500", "p_300"]


def test_old_opportunities_come_before_new_homes_after_a_judge_change():
    def judged(pid, stage, tier, score, version="jv-old"):
        return row(home(home_id=pid, verdict={"stage": stage, "tier": tier, "score": score, "input_hash": "x" * 32, "judge_version": version}))
    rows = [row(home(home_id="p_new")), judged("p_opp", "assess", "opportunity", 82), judged("p_low", "final", "maybe", 70),
            judged("p_maybe", "assess", "maybe", 70), judged("p_drop", "screen", "no", 0, "scr-old"),
            judged("p_unsettled", "assess", "opportunity", 80, "jv-new")]

    q = judge.queue(rows, OWNERS, "jv-new", budget=10, screens=("scr-new",))

    assert [i for i, _ in q.now] == ["p_unsettled", "p_opp", "p_low", "p_new", "p_maybe", "p_drop"]


def test_a_hunt_is_named_by_whom_it_is_for():
    two = hunt(name="Mom & Dad", members=(Member("u_m", "Mom", True, False), Member("u_d", "Dad", True, False),
                                         Member(OWNER, "Lena", False, False)))
    three = hunt(name="Friends", members=tuple(Member(f"u_{n}", n, True, False) for n in ("Ann", "Ben", "Cas")))
    nobody = hunt(name="Spare", members=(Member(OWNER, "Lena", False, False), Member("u_x", "Xan", True, True)))

    assert hunts.called(two) == 'the house hunt "Mom & Dad" ("Mom" and "Dad")'   # each name quoted
    assert hunts.called(three) == 'the house hunt "Friends" ("Ann", "Ben" and "Cas")'
    assert hunts.called(nobody) == 'the house hunt "Spare"', "nobody in it for themselves: no parenthesis"
    assert hunts.called(OWNERS) == 'the house hunt "Lena&Tom" ("Lena")'


def test_a_rename_or_for_them_keeps_every_input():
    """A hunt's name, and whether each member is in it for themselves, are the run's words
    to the judge alone (hunts.called), never a home's input. A rename, or a member's for_them flipping,
    judges no home again."""
    mom, dad, me = Member("u_m", "Mom", True, False), Member("u_d", "Dad", True, False), Member(OWNER, "Lena", False, False)
    theirs = hunt(id="h_mom0000000", name="Mom & Dad", members=(mom, dad, me))
    h = home(home_id="p_two", answers=[{"at": T0 - DAY, "thumb": 1, "reason": "garden", "because": None, "by": "u_m"},
                                       {"at": T0, "thumb": -1, "reason": None, "because": "Too far from the station", "by": "u_d"}])
    h["notes"] = [{"at": T0, "by": "u_m", "text": "Ask about the roof"}]
    before = judge.build_input(h, theirs)
    assert [a["by"] for a in before.doc["answers"]] == ["Mom", "Dad"] and before.doc["notes"][0]["by"] == "Mom", "names who answered"

    assert judge.build_input(h, replace(theirs, name="M & D")).hash == before.hash, "renamed"
    assert judge.build_input(h, replace(theirs, members=(mom, dad, replace(me, for_them=True)))).hash == before.hash, "the owner, for them"
    assert judge.build_input(h, replace(theirs, members=(replace(mom, for_them=False), dad, me))).hash == before.hash, "Mom, helping"

def test_the_judges_task_names_the_hunt_and_its_guidance(tmp_path):
    w = Own(tmp_path)
    words = "Ground floor or a lift.\n\nNo busy road!!\n"
    w.site.preferences = {"version": 5, "at": 9, "author": "him", "text": words}
    assert w.call(["start"])[0] == 0
    path = f"out/judge/{RUN_ID}/{OWNER_HUNT}/guidance.md"

    kept = b"Somebody's words, from before the site held them.\n"
    (w.root / "config" / "preferences.md").write_bytes(kept)
    _, out = w.call(["next"])
    assert f'Screen the homes in out/judge/{RUN_ID}/{OWNER_HUNT}/screen.txt, one line each, for the house hunt "Lena&Tom" ("Lena"), ' \
           f'against its guidance in {path}.' in out, out
    assert Path(path).read_bytes() == words.encode("utf-8"), "its guidance, byte for byte"
    assert (w.root / "config" / "preferences.md").read_bytes() == kept, "the repository's file is not written"
    Path(judges(out)[0][3]).write_text(json.dumps(keep_all(out)))
    assert w.call(["next"])[1] == HOUSE + "screen"
    assert w.call(["screen"])[0] == 0
    _, out = w.call(["next"])
    assert out.startswith(HOUSE + "photos"), out
    w.call(out[len(HOUSE):].split())
    _, out = w.call(["next"])
    assert judges(out), out
    assert f'Judge home p_a, stage assess, for the house hunt "Lena&Tom" ("Lena"). Its guidance: {path}. Input: ' in out, out
    st = json.loads(Path("out/run/run.json").read_text())
    assert st["hunts"][0]["judge_version"] == judge.judge_version(words) and st["hunts"][0]["screen_version"] == judge.screen_version(words)


def test_a_quote_from_another_hunts_guidance_is_refused(tmp_path):
    w = Own(tmp_path)
    ours, theirs = "Light in the living room.\n", "Never a flat above the third floor.\n"
    w.site.hunts = [w.site.hunt_rows()[0] | {"guidance": {"version": 2, "at": 1, "author": "him", "text": ours}},
                    {**w.site.hunt_rows()[0], "id": "h_mom0000000", "name": "Mom & Dad",
                     "numbers": {**w.site.hunt_rows()[0]["numbers"], "share": 0},   # as a new hunt starts; the shares never add up past 100
                     "guidance": {"version": 3, "at": 1, "author": "him", "text": theirs}}]
    assert w.call(["start"])[0] == 0
    # Whatever the repository's file says, the screen is checked against the hunt's words the run holds.
    (w.root / "config" / "preferences.md").write_text(ours + theirs, encoding="utf-8")
    _, out = w.call(["next"])
    path = re.search(r"Write your answer to (\S+)\. Then", out).group(1)
    ids = [line.split(" | ")[0] for line in Path(re.search(r"Screen the homes in (\S+), one", out).group(1)).read_text().splitlines()]
    Path(path).write_text(json.dumps([{"id": ids[0], "keep": False, "why": "A flat too high up", "evidence": "fifth floor",
                                       "rule": "Never a flat above the third floor."}] + [{"id": i, "keep": True} for i in ids[1:]]))

    assert w.call(["next"])[1] == HOUSE + "screen"
    code, said = w.call(["screen"])

    notes = Path(f"out/run/{RUN_ID}/{OWNER_HUNT}/screen.problems.txt").read_text()
    assert code == 1 and '"Never a flat above the third floor." is not in' in notes
    assert theirs.strip() not in said


def test_a_quote_without_the_asterisks_matches():
    words = "A terrace is nice. A flat with no window **known**, and the flat **known** to be below the street, is a no.\n"
    answer = [{"id": "p_a", "keep": False, "why": "No window, and in the cellar", "evidence": "windows none, floor -1",
               "rule": "no window known, and the flat known to be below the street"}]

    assert screen.problems(answer, ["p_a"], words) == []
    assert rules.plain("`Ground` **floor**") == "ground floor"


# ---------------------------------------------------------------- the places

NEAR_SCHOOL = (51.0160, 4.4759)          # two hundred metres from School


def near(home_id: str, lat: float, lon: float, postcode: str = "2800") -> dict:
    h = home(home_id=home_id, listings=[listing(source_id=home_id[2:], n_photos=1, postcode=postcode, lat=lat, lon=lon)],
             postcode=postcode, lat=lat, lon=lon)
    h["notes"] = []
    return h


def test_another_hunt_reads_its_places_in_the_order_added():
    h = hunt(places=(replace(SCHOOL, added=2), replace(STATION4, added=1)))   # School first in importance, added second
    inp = judge.build_input(near("p_school", *NEAR_SCHOOL), h)
    assert inp.doc["v"] == judge.PLACES_INPUT == 3 and [p["name"] for p in inp.doc["around"]["places"]] == ["Station", "School"]
    assert set(inp.doc["around"]) == {"places", "price_per_m2"} and inp.doc["around"]["price_per_m2"] == round(445000 / 140)
    assert [p["id"] for p in inp.places] == ["pl_aschool", "pl_ourtrain"], "what it read, in the order of importance"
    assert [p["km"] for p in inp.places] == [inp.doc["around"]["places"][1]["km"], inp.doc["around"]["places"][0]["km"]]


def test_a_home_with_no_location_reads_null_km():
    nowhere = {**home(home_id="p_nowhere", listings=[listing(source_id="40", n_photos=1, lat=None, lon=None)], lat=None, lon=None), "notes": []}
    inp = judge.build_input(nowhere, hunt(places=(SCHOOL, STATION4)))
    assert inp.doc["around"]["places"] == [{"name": "School", "km": None}, {"name": "Station", "km": None}]
    assert inp.places == [{"id": "pl_aschool", "km": None}, {"id": "pl_ourtrain", "km": None}]


def test_a_place_of_several_names_its_nearest_when_named():
    work = hunt_places.Place("pl_atwork", "Work", None, 3, ((None, 51.0172, 4.4834, None), ("Gym", 51.0146, 4.4745, None)))
    h = hunt(places=(SCHOOL, STATION4, work))
    school, station, at_work = judge.build_input(near("p_school", *NEAR_SCHOOL), h).doc["around"]["places"]
    assert set(school) == {"name", "km"}, "a place of one location names none"
    assert station == {"name": "Station", "km": round(hunt_places.km(NEAR_SCHOOL, (51.0175, 4.4836)), 1), "nearest": "Mechelen"}
    assert at_work["nearest"] == "Gym"
    by_ad = {**home(home_id="p_byad", listings=[listing(source_id="41", n_photos=1, lat=51.0170, lon=4.4829)], lat=None, lon=None), "notes": []}
    square = judge.build_input(by_ad, h).doc["around"]["places"][2]
    assert "nearest" not in square and square["km"] == 0.0, "its nearest has no name; measured from its ad's pin"


def test_the_input_names_a_place_and_its_km_never_where_it_is():
    text = judge.build_input(near("p_school", *NEAR_SCHOOL), hunt(places=(SCHOOL, STATION4))).text
    assert "School" in text and "51.0146" not in text and "4.4745" not in text


def test_the_floor_is_in_no_input():
    # A hunt's floor decides what is pushed, never what a judge reads: the same input, the same judge.
    at_80 = replace(OWNERS, alert_floor=80)
    for h in fixtures():
        assert judge.build_input(h, at_80).hash == judge.build_input(h, OWNERS).hash, h["property"]["id"]
        assert judge.build_input(h, at_80, plain=True).hash[:16] == BEFORE[h["property"]["id"]], h["property"]["id"]
    assert judge.judge_version(at_80.guidance) == judge.judge_version(OWNERS.guidance)
    assert judge.screen_version(at_80.guidance) == judge.screen_version(OWNERS.guidance)
