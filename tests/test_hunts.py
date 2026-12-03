"""The run speaks contract 2: it reads the site's hunts, and names the hunt it works for on every lease and every
verdict."""

import json
import shlex
from pathlib import Path

import pytest

from house import hunts, run
from house.site import Site
from tests.fake_site import OWNER_HUNT, FakeSite
from tests.hunt_seed import OWNER
from tests.test_load import new_id
from tests.test_run import A_MAYBE, RUN_ID, World, drive, full_answers, judges, screen
from tests.test_run_collect import Cloud, collecting

HOUSE = "run: uv run python -m house "
NUMBERS = {"stations": [{"name": "Mechelen", "lat": 51.0175, "lon": 4.4836}], "ride_km": 5.0, "price_centre": 350000,
           "price_per_km": 20000, "share": 100}
SEARCH = {"types": ["house"], "postcodes": ["2800"], "price_min": None, "price_max": 480000, "bedrooms_min": 3}


def row(**over):
    """A hunt as kind=hunts gives it."""
    return {"id": "h_mom0000000", "name": "Mom & Dad", "made_at": 2,
            "members": [{"id": "u_mom0000000", "name": "Mom", "for_them": True, "removed": False},
                        {"id": "u_dad0000000", "name": "Dad", "for_them": True, "removed": False},
                        {"id": OWNER, "name": "Lena", "for_them": False, "removed": False}],
            "guidance": {"version": 3, "at": 1, "author": "him", "text": "A garden.\n"},
            "search": {"version": 4, "at": 1, "author": "him", "scope": SEARCH},
            "numbers": NUMBERS, **over}


@pytest.fixture(autouse=True)
def in_tmp(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def test_a_contract_one_site_stops_the_run():
    w = World()
    w.site.contract = 1

    code, said = w.call(["start", "--collect"])

    assert w.site.requests[0][1:] == ("/api/state", {"kind": "meta"}), "the contract is read before anything else"
    assert code == 1 and said == "not started: start: the site speaks contract 1; this run speaks 2"
    assert w.site.requests_of("POST") == [], "no lease is taken, and nothing is sent"


def test_every_lease_names_the_contract_and_no_top_level_version():
    w = Cloud()
    collecting(w)
    drive(w, {(h, "assess"): [A_MAYBE] for h in ("p_a", "p_b", new_id("site-b:X1"))})

    leases = [body for path, body in w.site.writes if path == "/api/run/start"]
    assert len(leases) >= 3, "the start, the gather and the upkeep each keep the lease"
    for body in leases:
        assert body["contract"] == 2 and [h["hunt"] for h in body["hunts"]] == [OWNER_HUNT], body
        assert not {"judge_version", "screen_version", "scope_version"} & set(body), body
    assert w.site.run_hunts[(RUN_ID, OWNER_HUNT)]["scope_version"] == 6, "said once it collected, of the hunt it is"
    for body in w.site.ingests():
        assert body["contract"] == 2 and not {"judge_version", "screen_version", "scope_version"} & set(body["run"]), body["run"]
    assert w.site.runs[RUN_ID]["status"] == "done"


def test_hunts_come_in_the_sites_order():
    site = FakeSite([], hunts=[row(id="h_zzzzzzzzzz", name="Zoe"), row(id="h_aaaaaaaaaa", name="Al")])

    found = hunts.read(Site("https://house.test", "tok", transport=site.transport()))

    assert [(h.id, h.name) for h in found] == [("h_zzzzzzzzzz", "Zoe"), ("h_aaaaaaaaaa", "Al")]
    assert found[0].people == ("Mom", "Dad"), "those in it for themselves, not the one who helps"
    assert (found[0].guidance_version, found[0].guidance, found[0].scope_version, found[0].scope) == (3, "A garden.\n", 4, SEARCH)
    assert found[0].stations == (("Mechelen", 51.0175, 4.4836),)


def test_the_sites_own_answer_is_read():
    """The site's kind=hunts as its own test writes it (site/worker/contract2-read.test.ts): the two
    sides of contract 2 held to one text. The first hunt, and Mom's, with no guidance or search yet."""
    sample = json.loads((Path(__file__).parent / "fixtures" / "contract2" / "kind-hunts.json").read_text(encoding="utf-8"))

    first, moms = (hunts.from_row(r) for r in sample["rows"])

    assert (first.id, first.people, first.ride_km, first.share) == (OWNER_HUNT, ("Lena",), 1000.0, 100)
    assert first.stations == () and first.places[0].points[0] == ("Mechelen", 51.0175, 4.4836, "station") and first.places[0].limit_km == 5.0 and first.scope_version == 1
    assert (moms.name, moms.people, moms.guidance, moms.scope, moms.stations) == ("Mom & Dad", ("Mom", "Dad"), "", None, ())
    assert [m.name for m in moms.members if m.removed] == ["Aunt"]
    assert (first.alert_floor, moms.alert_floor) == (77, 77), "each hunt's floor, as the site sends it"


def test_reserved_rounds_down_and_never_exceeds_the_cap():
    """Shares that do not split the cap evenly are kept in whole homes,
    rounded down, so what the hunts keep never adds up to more than a run may judge."""
    def kept(cap, *shares):
        return hunts.reserved([hunts.from_row(row(numbers={**NUMBERS, "share": s})) for s in shares], cap)

    assert kept(10, 33, 33, 34) == [3, 3, 3]
    assert kept(10, 25, 75) == [2, 7]
    assert kept(27, 33, 33, 34) == [8, 8, 9]
    assert kept(90, 60, 40) == [54, 36]
    for cap in (1, 10, 27, 90):
        assert sum(kept(cap, 33, 33, 34)) <= cap, cap


def test_a_malformed_hunt_is_named():
    with pytest.raises(hunts.HuntError, match=r"h_mom0000000.*numbers\.ride_km"):
        hunts.from_row(row(numbers={**NUMBERS, "ride_km": "six"}))
    with pytest.raises(hunts.HuntError, match=r"numbers\.stations"):
        hunts.from_row(row(numbers={**NUMBERS, "stations": [{"name": "Mechelen", "lat": "north", "lon": 4.4836}]}))
    with pytest.raises(hunts.HuntError, match=r"numbers\.share"):
        hunts.from_row(row(numbers={**NUMBERS, "share": True}))
    with pytest.raises(hunts.HuntError, match=r"\bid\b"):
        hunts.from_row(row(id="mom"))
    site = FakeSite([], hunts=[row(guidance=None)])
    with pytest.raises(hunts.HuntError, match=r"guidance"):
        hunts.read(Site("https://house.test", "tok", transport=site.transport()))
    site.status_for["/api/state"] = 503
    with pytest.raises(hunts.HuntError, match=r"reading the hunts failed"):
        hunts.read(Site("https://house.test", "tok", transport=site.transport()))


def test_a_name_with_a_newline_is_refused():
    with pytest.raises(hunts.HuntError, match=r"\bname\b"):
        hunts.from_row(row(name="Mom\nDad"))
    with pytest.raises(hunts.HuntError, match=r"members"):
        hunts.from_row(row(members=[{"id": "u_mom0000000", "name": "Mom\u0007", "for_them": True, "removed": False}]))
    with pytest.raises(hunts.HuntError, match=r"numbers\.stations"):
        hunts.from_row(row(numbers={**NUMBERS, "stations": [{"name": "Mechelen\r", "lat": 51.0175, "lon": 4.4836}]}))


def test_ride_km_six_and_six_point_oh_are_one_hunt():
    six = hunts.from_row(row(numbers={**NUMBERS, "ride_km": 6, "stations": [{"name": "Mechelen", "lat": 51, "lon": 4}]}))
    point = hunts.from_row(row(numbers={**NUMBERS, "ride_km": 6.0, "stations": [{"name": "Mechelen", "lat": 51.0, "lon": 4.0}]}))

    assert six == point
    assert type(six.ride_km) is float and all(type(x) is float for s in six.stations for x in s[1:])


def test_every_verdict_names_its_hunt():
    w = World()

    drive(w, full_answers())

    verdicts = [v for body in w.site.ingests() for v in body.get("verdicts", [])]
    assert verdicts and {v["hunt"] for v in verdicts} == {OWNER_HUNT}
    assert f"p_b:{RUN_ID}:final:{OWNER_HUNT}" in w.site.verdicts, "contract 2's id: the hunt last"
    assert w.site.current("p_b", OWNER_HUNT)["stage"] == "final"


def test_a_run_of_an_older_version_is_ended_not_raised():
    w = World()
    assert w.call(["start"])[0] == 0
    st = json.loads(Path("out/run/run.json").read_text())
    del st["hunts"]                            # as a run of contract 1 left it, under way, where it kept it
    st.update(id="r_20261202T070100Z", judge_version="aaaaaaaaaaaa", scope_version=5)
    Path("out/run.json").write_text(json.dumps(st))
    Path("out/run/run.json").unlink()

    assert w.call(["next"]) == (0, "done (left): a run begun by an older version of this program was left; start again")
    assert w.call(["photos", "p_a"])[0] == 2, "refused: no step of it is taken"
    w.clock += 46 * 60_000                     # its lease on the site has run out
    code, said = w.call(["start"])

    assert code == 0 and said.startswith("started r_20261116T074700Z"), said
    assert json.loads(Path("out/run/runs/r_20261202T070100Z.json").read_text())["status"] == "left", "kept, as an ended run is"
    assert not Path("out/run.json").exists(), "and read no more"


def test_a_contract_400_is_not_the_verdicts_fault():
    w = World()
    assert w.call(["start"])[0] == 0
    screen(w)
    _, out = w.call(["next"])
    assert out.startswith(HOUSE + "photos"), out
    w.call(shlex.split(out[len(HOUSE):]))
    _, out = w.call(["next"])
    asked = judges(out)
    for _, _, _, path in asked:
        Path(path).write_text(json.dumps(A_MAYBE))
    w.site.contract = 3                        # the site moved on while the judges worked

    assert w.call(["next"])[1] == HOUSE + "verdicts"
    code, said = w.call(["verdicts"])

    assert code == 1 and "stopped: verdict: this site speaks contract 3; the batch says contract 2" in said, said
    assert not list(Path("out").rglob("*.rejected-*")), "no answer is refused for it"
    _, out = w.call(["next"])
    assert out.startswith(HOUSE + 'fail "verdict: this site speaks contract 3'), "no judge is asked again"
    code, said = w.call(shlex.split(out[len(HOUSE):]))
    assert said.startswith("failed: ")
    assert json.loads(Path("out/run/run.json").read_text())["status"] == "failed"


def test_a_fail_line_carries_nothing_a_shell_would_read():
    assert run._quote('he said "no" `rm -rf ~` $HOME and C:\\temp') == "he said 'no' rm -rf ~ HOME and C:temp"


# ---------------------------------------------------------------- each hunt's floor

def test_from_row_reads_a_hunts_floor():
    for floor in (80, 0, 100):
        assert hunts.from_row(row(numbers={**NUMBERS, "alert_floor": floor})).alert_floor == floor


def test_a_site_that_sends_no_floor_reads_77():
    # An older site sends no floor: its hunts read as the one every hunt starts at (schema/alert-rule.json).
    assert "alert_floor" not in NUMBERS
    assert hunts.from_row(row()).alert_floor == hunts.ALERT_FLOOR == 77


def test_a_bad_floor_makes_the_hunt_unreadable_and_says_which_field():
    for bad in ("80", 80.5, 101, -1, None, True):
        with pytest.raises(hunts.HuntError) as e:
            hunts.from_row(row(numbers={**NUMBERS, "alert_floor": bad}))
        words = str(e.value)
        assert words == "hunt h_mom0000000: numbers.alert_floor must be a whole number, 0 to 100", bad
        assert str(bad) not in words, f"the words hold none of the value: {bad!r}"
