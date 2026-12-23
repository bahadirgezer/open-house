"""The run's step `sun --run`, and `house sun` by hand (house/sun/step.py): which homes, in whose lease, in what batches, and what
happens when a map falls silent, the site refuses a home or the pass is stopped."""

from array import array
from datetime import datetime
from zoneinfo import ZoneInfo

import httpx
import pytest

from house import run, site, upkeep
from house.place import NoAnswer
from house.registers import FOUND, UNREACHABLE, Official
from house.sun import maps, step, sums
from house.sun.lambert import to_lambert, to_wgs
from tests.fake_site import Killed
from tests.homes import DAY, T0
from tests.neighbourhood import tiled
from tests.neighbourhood import Street
from tests.test_upkeep import HOUSE, Upkeep, at, finish, in_tmp, judged, steps_of, through  # noqa: F401
from tests.test_run import RUN_ID

SUN, KNOWN = f"{HOUSE}sun --run", ("load", "dedupe", "addresses", "place", "sun")
ROW = {"version": sums.VERSION, "x": 157100.9, "y": 192207.9, "lat": 51.040, "lon": 4.470, "why": None, "building": "7000012", "plan": {"reach": 320, "houses": [], "streets": []},
       "sides": [{"az": 130, "length": 57, "street": None, "court": 0, "walls": [[-29, -28, 25, 12, 0]], "first": 30, "sky": ["abc"], "air": {"first": 30, "sky": ["abc"]}}], "top": 4, "back": 0, "guessed": 0}


class Sunny(Upkeep):
    """The upkeep's world on a site that knows the step. The sums themselves are in tests/test_sun_sums.py: here one is a row."""

    def __init__(self, homes, monkeypatch, known=KNOWN, **kw):
        super().__init__(homes, **kw)
        self.site.step_names = known
        self.worked, self.told, self.no_answer, self.per_home, self.places = [], [], {}, 0, {}
        monkeypatch.setattr(sums, "work_out", self.work_out)

    def ctx(self, lines):
        c = super().ctx(lines)
        c.sun_get, c.building = self.get, self.building
        return c

    def call(self, args, *rest, **kw):
        self.running = args[0]
        return super().call(args, *rest, **kw)

    def building(self, postcode, street, number, box, near=None):
        if self.running == "addresses":      # the sun's buildings are far from the places the place step has answers for: no home moves there
            return super().building(postcode, street, number, box, near)
        if street in self.silent:
            return Official(UNREACHABLE)
        lat, lon = self.places.get((street, number), (51.040 + int(number) / 10_000, 4.470))
        return Official(FOUND, None, street, number, box, postcode=postcode, lat=lat, lon=lon)

    def get(self, url, params):
        if url in self.no_answer and self.no_answer[url] != 0:
            self.no_answer[url] -= 1
            raise NoAnswer("no answer in 30 s")
        return "maps"

    def work_out(self, x, y, client, get, wanted, known, wait, also, unit, flat, built):
        self.worked.append((round(x), round(y), known))
        self.told.append((flat, built))
        self.clock += self.per_home
        get(maps.URBIS if y < 180_000 else maps.GRB, {})
        get(maps.HEIGHTS, {})
        return {**ROW, "x": round(x, 2), "y": round(y, 2)}

    def batches(self):
        return [b for path, b in self.site.writes if path == "/api/sun" and b["rows"]]


def homes(n: int, first: int = 1, **more) -> list[dict]:
    return [at("house", f"p_{i:03d}", str(i), **more) for i in range(first, first + n)]


def brussels_ones(n: int, first: int = 501) -> list[dict]:
    return [at("square", f"p_{i:03d}", str(i), street="Rue du Modele") for i in range(first, first + n)]


def in_brussels(w, n: int, first: int = 501):
    w.places.update({("Rue du Modele", str(i)): (50.855 + i / 100_000, 4.365) for i in range(first, first + n)})
    return w


def test_sun_comes_after_place_and_before_finish(monkeypatch):
    w = Sunny(homes(2), monkeypatch)
    seen = through(w, SUN)
    assert any(s.startswith("place: ") for s in seen)
    assert w.call(["finish"])[0] == 2, "not before the step is done"
    assert w.call(["sun", "--run"]) == (0, "sun: 2 worked out: 2 with their sides")
    assert finish(w)[-1].startswith("done")
    assert steps_of(w)["sun"] == {"outcome": "ok", "done": 2, "asked": 2, "left": 0, "pairs": 0, "line": "2 worked out: 2 with their sides"}
    assert w.site.runs[RUN_ID]["summary"].endswith("sun: 2 worked out: 2 with their sides")


@pytest.mark.parametrize("known", [None, ("load", "dedupe", "addresses", "place")])
def test_a_site_from_before_the_step_is_never_asked_for_it(monkeypatch, known):
    w = Sunny(homes(2), monkeypatch, known=known)
    seen = through(w, f"{HOUSE}finish")
    assert not any("sun --run" in s for s in seen)
    assert not [r for r in w.site.requests if r[1] == "/api/sun" or r[2].get("kind") == "sun"]
    assert finish(w)[-1].startswith("done")


def test_the_best_homes_come_first_ten_a_batch_and_a_run_s_share_of_them(monkeypatch):
    monkeypatch.setattr(step, "SUNS_PER_RUN", 24)
    w = Sunny(homes(30), monkeypatch)
    judged(w.site, "p_030", "opportunity", 88)
    judged(w.site, "p_029", "maybe", 61)
    through(w, SUN)
    assert w.call(["sun", "--run"])[1] == "sun: 24 worked out: 24 with their sides; 6 wait for the next run"
    sent = w.batches()
    assert [len(b["rows"]) for b in sent] == [10, 10, 4] and {b["run"] for b in sent} == {RUN_ID}
    assert [r["property_id"] for r in sent[0]["rows"]][:3] == ["p_030", "p_029", "p_001"]


def test_the_step_ends_once_its_time_is_spent(monkeypatch):
    w = Sunny(homes(30), monkeypatch)
    w.per_home = 60_000
    through(w, SUN)
    assert w.call(["sun", "--run"])[1] == "sun: 6 worked out: 6 with their sides; 24 wait for the next run"


def test_the_flats_of_one_building_share_its_maps(monkeypatch):
    flats = [at("house", f"p_{i:03d}", "9", box=str(i), type="apartment") for i in range(1, 9)]
    for i, flat in enumerate(flats, 1):
        flat["listings"][0]["data"] |= {"box": str(i), "build_year": 2018}        # a home stands at the address its ads give
    w = Sunny(flats, monkeypatch)
    through(w, SUN)
    w.call(["sun", "--run"])
    assert len(w.worked) == 1 and len(w.site.suns) == 8
    assert w.told == [(True, 2018)], "the sums are told that they are flats, and of what year"


def test_what_was_worked_out_at_a_point_is_used_again_only_where_all_else_is_the_same(monkeypatch):
    w = Sunny([], monkeypatch)
    worker, get = step.Worker(w.ctx([])), lambda url, params: "maps"
    there = maps.Place(157104.13, 192209.29)
    asked = [(there, None, True, None), (there._replace(known=False, also=(157100.0, 192200.0)), None, True, None),
             (there._replace(known=False, also=(157110.0, 192200.0)), None, True, None), (there._replace(unit=True), None, True, None),
             (there, "7000012", True, None), (there, None, False, None), (there, None, True, 2018)]
    for _ in range(2):
        for at, wanted, flat, built in asked:
            worker.at(at, wanted, get, flat, built)
    assert len(w.worked) == len(asked)


def test_a_map_that_is_out_holds_back_only_the_homes_that_need_it(monkeypatch):
    w = in_brussels(Sunny([*brussels_ones(6), *homes(6, first=600)], monkeypatch), 6)
    w.no_answer = {maps.URBIS: -1}
    through(w, SUN)
    code, said = w.call(["sun", "--run"])
    assert (code, said) == (0, "sun: 9 worked out: 6 with their sides, 3 a map did not answer for; 3 wait for the next run; "
                               "stopped: Brussels' building map did not answer (no answer in 30 s)")
    assert w.site.suns["p_501"]["error"] == "Brussels' building map: no answer in 30 s"
    assert "p_504" not in w.site.suns, "not marked as failed: it was not asked about"
    assert steps_of(w)["sun"]["outcome"] == "stopped"


def test_a_map_that_misses_a_home_now_and_then_is_not_out(monkeypatch):
    w = Sunny(homes(8), monkeypatch)
    real, n = w.get, [0]

    def now_and_then(url, params):
        n[0] += url == maps.HEIGHTS
        if url == maps.HEIGHTS and n[0] % 3 == 0:
            raise NoAnswer("HTTP 503")
        return real(url, params)
    w.get = now_and_then
    through(w, SUN)
    assert w.call(["sun", "--run"])[1] == "sun: 8 worked out: 6 with their sides, 2 a map did not answer for"


def test_a_silent_register_is_a_failure_and_never_an_unknown_address(monkeypatch):
    w = Sunny(homes(2, street="Stille"), monkeypatch)
    w.silent = {"Stille"}
    through(w, SUN)
    w.call(["sun", "--run"])
    assert w.site.suns["p_001"]["error"] == "Flanders' address register: no answer" and not w.site.suns["p_001"].get("why")


def test_a_failure_is_asked_again_a_day_later_and_keeps_what_was_there(monkeypatch):
    w = Sunny(homes(1), monkeypatch)
    old = {"property_id": "p_001", "looked_up_at": T0 - 2 * DAY, "address_key": None, "asked": None, "error": None, **ROW, "version": 0}
    w.site.suns["p_001"] = old
    w.no_answer = {maps.HEIGHTS: -1}
    through(w, SUN)
    w.call(["sun", "--run"])
    kept = w.site.suns["p_001"]
    assert kept["error"] == "the height map: no answer in 30 s" and kept["sides"] == ROW["sides"]
    assert w.call(["sun"])[1].startswith("0 homes"), "not again today"
    w.clock += DAY + 1
    assert w.call(["sun"])[1].startswith("1 home to")


def test_a_home_the_site_refuses_is_kept_as_a_failure_and_the_rest_of_its_batch_lands(monkeypatch):
    w = Sunny(homes(5), monkeypatch)
    w.site.refuse_suns = {"p_003"}
    through(w, SUN)
    code, said = w.call(["sun", "--run"])
    assert code == 0 and said == "sun: 5 worked out: 4 with their sides, 1 the site would not take"
    assert w.site.suns["p_003"]["error"].startswith('the site refused it: sun 3 (p_003): "plan"') and len(w.site.suns) == 5


def test_a_step_stopped_midway_sends_nothing_twice_and_counts_what_landed(monkeypatch):
    w = Sunny(homes(14), monkeypatch)
    through(w, SUN)
    w.site.kill_after = len(w.site.requests) + 3       # the lease renewed, the list read, the first batch stored: the session dies
    with pytest.raises(Killed):
        w.call(["sun", "--run"])
    assert len(w.site.suns) == 10
    assert w.call(["next"])[1] == SUN
    assert w.call(["sun", "--run"])[1] == "sun: 14 worked out: 14 with their sides"
    assert sorted(r["property_id"] for b in w.batches() for r in b["rows"]) == [f"p_{i:03d}" for i in range(1, 15)]


def test_a_lease_lost_stops_the_run(monkeypatch):
    w = Sunny(homes(3), monkeypatch)
    through(w, SUN)
    real = w.work_out

    def slow(*a):
        w.site.runs[RUN_ID]["lease_until"] = 0
        return real(*a)
    monkeypatch.setattr(sums, "work_out", slow)
    assert w.call(["sun", "--run"])[0] != 0
    assert w.site.suns == {} and w.call(["next"])[1].startswith(f"{HOUSE}fail")


def test_scores_that_no_longer_stand_are_made_anew(monkeypatch):
    w = Sunny(homes(1), monkeypatch)
    w.site.stale = 20
    through(w, SUN)
    w.call(["sun", "--run"])
    assert w.site.stale == 0


def test_a_site_that_cannot_be_read_skips_the_step_and_the_run_still_ends_done(monkeypatch):
    w = Sunny(homes(1), monkeypatch)
    through(w, SUN)
    ask = w.site.state
    monkeypatch.setattr(w.site, "state", lambda q: (500, {"error": "down"}) if q.get("kind") == "sun" else ask(q))
    assert "skipped" in w.call(["sun", "--run"])[1]
    assert finish(w)[-1].startswith("done")


# ------------------------------------------------------------ answers that are none, and homes that never work

class Real:
    """The step's own way to the maps, on the street's answers, one of them changed. The homes are Voorbeeldstraat 12 and its neighbours."""
    now, sleep = staticmethod(lambda: T0), staticmethod(lambda s: None)

    def __init__(self, change=lambda key, params: None):
        self.recorded, self.change, self.asked = Street(), change, []

    def sun_get(self, url, params):
        self.asked.append(url)
        said = self.change(url, params)
        return self.recorded(url, params) if said is None else said

    def building(self, postcode, street, number, *rest):
        x, y = self.recorded.point
        lat, lon = to_wgs(x + 0.2 * int(number), y)
        return Official(FOUND, None, lat=lat, lon=lon)

    @staticmethod
    def home(n: int = 0, **more) -> dict:
        return {"property_id": f"p_{n}", "address_key": "k", "postcode": "2800", "street": "Voorbeeldstraat", "number": str(n), "building": None, **more}


@pytest.mark.parametrize("body, said", [
    ({"content": b"<html>Onderhoud</html>"}, "the answer is not JSON"),
    ({"json": {"exceptions": []}}, "no list of outlines"),
    ({"json": {"type": "FeatureCollection", "features": []}}, "no building within 130 m of an address"),
    ({"json": {"features": [{"id": "GBG.1", "geometry": {"type": "Polygon", "coordinates": [[[None, None], [1, 1], [2, 2]]]}}]}}, "outlines that cannot be read"),
])
def test_an_answer_of_200_that_is_no_use_counts_against_its_service(body, said):
    worker = step.Worker(Real(lambda url, params: httpx.Response(200, **body) if url == maps.GRB else None))
    rows = [worker.row(Real.home(n)) for n in range(3)]
    assert all(r["error"].startswith("Flanders' building map: ") and said in r["error"] for r in rows)
    assert list(worker.watch.out()) == ["Flanders' building map"] and worker.open() == ["be-bru"]


def test_a_map_without_streets_is_looked_at_further_out_and_only_then_not_believed():
    def none(near_only):
        return lambda url, params: httpx.Response(200, json={"features": []}) if params["typeNames"] == "GRB:WBN" and (
            not near_only or float(params["bbox"].split(",")[2]) - float(params["bbox"].split(",")[0]) < 300) else None
    streets = lambda near_only: (lambda url, params: none(near_only)(url, params) if url == maps.GRB else None)
    assert step.Worker(Real(streets(True))).row(Real.home())["why"] is None
    assert step.Worker(Real(streets(False))).row(Real.home())["error"] == "Flanders' building map: no street within 400 m of an address"


def test_heights_that_are_none_under_the_home_are_a_failed_look():
    left_out = lambda url, params: httpx.Response(200, content=tiled(array("f", [30.0]) * 65536, 256, (0, 1, 2, 3))) if dict(params).get("COVERAGEID") == maps.SURFACE else None
    row = step.Worker(Real(lambda url, params: left_out(url, params) if url == maps.HEIGHTS else None)).row(Real.home())
    assert row["error"] == "the height map: nothing where this home stands" and "sides" not in row


def test_an_address_number_the_register_took_back_is_asked_for_by_its_street():
    def gone(url, params):
        if url.startswith(maps.ADDRESS):
            raise maps.Gone("HTTP 404")
    world = Real(gone)
    worker = step.Worker(world)
    rows = [worker.row(Real.home(n, address_id=f"be-vl:{n + 1}")) for n in range(4)]
    assert all(r["building"] == "7000012" for r in rows) and not worker.watch.out()


def test_one_odd_home_is_a_failed_look(monkeypatch):
    w = Sunny(homes(8), monkeypatch)
    real, bad = w.work_out, {1}

    def odd(x, *a):
        if len(w.worked) + 1 in bad:
            w.worked.append(None)
            raise TypeError("must be real number, not NoneType")
        return real(x, *a)
    monkeypatch.setattr(sums, "work_out", odd)
    through(w, SUN)
    assert w.call(["sun", "--run"])[1] == "sun: 8 worked out: 7 with their sides, 1 a map did not answer for"
    assert w.site.suns["p_001"]["error"] == "the sums: TypeError: must be real number, not NoneType"


def test_three_odd_homes_in_a_row_stop_the_step(monkeypatch):
    w = Sunny(homes(8), monkeypatch)
    monkeypatch.setattr(sums, "work_out", lambda *a: 1 / 0)
    through(w, SUN)
    assert w.call(["sun", "--run"])[1].endswith("stopped: the sums failed (ZeroDivisionError: division by zero)")
    assert len(w.site.suns) == 3 and steps_of(w)["sun"]["outcome"] == "stopped"


def test_the_flats_of_one_building_that_fail_count_as_one_home(monkeypatch):
    flats = [at("house", f"p_{i:03d}", "9", box=str(i)) for i in range(1, 6)]
    for i, flat in enumerate(flats, 1):
        flat["listings"][0]["data"]["box"] = str(i)
    w = Sunny([*flats, *homes(12, first=100)], monkeypatch)
    for i in range(1, 6):
        judged(w.site, f"p_{i:03d}", "opportunity", 88)        # the best, so first on the list, one after another
    real, there = w.work_out, to_lambert(51.040 + 9 / 10_000, 4.470)

    def odd(x, y, client, get, *rest):
        if abs(x - there[0]) + abs(y - there[1]) < 1:
            get(maps.GRB, {})
            raise NoAnswer("no building within 130 m of an address")
        return real(x, y, client, get, *rest)
    monkeypatch.setattr(sums, "work_out", odd)
    through(w, SUN)
    assert w.call(["sun", "--run"])[1] == "sun: 17 worked out: 12 with their sides, 5 a map did not answer for"
    assert steps_of(w)["sun"]["outcome"] == "ok"


def test_a_pin_off_the_maps_is_an_address_nobody_knows_and_no_service_that_is_down():
    world = Real()
    world.building = lambda *a: Official("not found")
    worker = step.Worker(world)
    rows = [worker.row(Real.home(n, lat=50.5010 + n / 1000, lon=4.4765)) for n in range(4)]      # near Charleroi
    assert [(r["why"], r.get("error"), "plan" in r) for r in rows] == [("address", None, False)] * 4
    assert not worker.watch.out() and not world.asked, "their maps are not asked about a place they do not have"


def test_a_site_that_refuses_every_row_is_not_a_step_well_done(monkeypatch):
    w = Sunny(homes(25), monkeypatch)
    w.site.refuse_suns = {f"p_{n:03d}" for n in range(1, 26)}
    through(w, SUN)
    code, said = w.call(["sun", "--run"])
    assert said.startswith("sun: 10 worked out: 0 with their sides, 10 the site would not take; 15 wait for the next run; stopped: the site refused a whole batch (")
    assert (steps_of(w)["sun"]["outcome"], steps_of(w)["sun"]["done"]) == ("stopped", 0)


def test_the_time_a_home_takes_is_bounded_and_its_look_is_left_for_the_next_run(monkeypatch):
    w = Sunny(homes(3), monkeypatch)
    real, hung = w.get, [0]

    def slow(url, params):
        w.clock += 4 * 60_000
        hung[0] += 1
        return real(url, params)
    w.get = slow
    through(w, SUN)
    began = w.clock
    code, said = w.call(["sun", "--run"])
    assert said == "sun: 1 worked out: 1 with their sides; 2 wait for the next run" and hung[0] == 2 and w.clock - began < 10 * 60_000


def test_a_step_of_which_every_look_failed_is_not_well(monkeypatch):
    w = Sunny(homes(2), monkeypatch)
    w.no_answer = {maps.HEIGHTS: -1}
    through(w, SUN)
    assert w.call(["sun", "--run"])[1].endswith("stopped: not one home came to anything")
    assert steps_of(w)["sun"]["outcome"] == "stopped"


def test_the_other_region_s_homes_are_asked_for_when_the_page_holds_none(monkeypatch):
    w = in_brussels(Sunny([*homes(6, first=600), *brussels_ones(12)], monkeypatch), 12)
    w.site.page, w.no_answer = 12, {maps.URBIS: -1}
    through(w, SUN)
    w.call(["sun", "--run"])
    assert sorted(h for h, s in w.site.suns.items() if not s["error"]) == [f"p_{n}" for n in range(600, 606)]


def test_a_home_that_never_works_is_one_look_in_four(monkeypatch):
    monkeypatch.setattr(step, "SUNS_PER_RUN", 8)
    w = Sunny(homes(30), monkeypatch)
    for n in range(1, 11):
        w.site.suns[f"p_{n:03d}"] = {"property_id": f"p_{n:03d}", "looked_up_at": T0 - 2 * DAY, "error": "HTTP 500", "version": 0, "address_key": None}
    through(w, SUN)
    w.call(["sun", "--run"])
    assert [r["property_id"] for b in w.batches() for r in b["rows"]] == ["p_011", "p_012", "p_013", "p_001", "p_014", "p_015", "p_016", "p_002"]


# ------------------------------------------------------------ by hand

def test_by_hand_it_ends_before_the_next_run_and_says_so(monkeypatch):
    w = Sunny(homes(30), monkeypatch)
    eight = int(step.next_run(w.clock).timestamp() * 1000)
    w.clock, w.per_home = eight - 25 * 60_000, 60_000
    code, said = w.call(["sun", "--apply"])
    assert code == 0 and said.splitlines()[-1] == "sun: 9 worked out: 9 with their sides; 21 wait for the next run; stopped: the run of 13:00 comes first, so go on after it"
    [mine] = w.site.runs.values()
    assert mine["status"] == "done" and w.clock <= eight - 14 * 60_000
    w.clock = eight - 5 * 60_000
    assert w.call(["sun", "--apply"]) == (1, "21 homes to work out\nsun: the run of 13:00 is about to start, and this would keep it out: run it again after that")
    assert w.call(["sun", "--apply", "--only", "p_002"])[0] == 0, "one home takes a second"


@pytest.mark.parametrize("now, then", [("2026-12-23T22:30", "2026-12-24T08:00"), ("2026-12-24T08:00", "2026-12-24T13:00"), ("2026-03-28T14:00", "2026-03-29T08:00")])
def test_the_next_run_is_at_eight_or_at_one_on_brussels_clock(now, then):
    here = datetime.fromisoformat(now).replace(tzinfo=ZoneInfo("Europe/Brussels"))
    assert f"{step.next_run(int(here.timestamp() * 1000)):%Y-%m-%dT%H:%M}" == then


def test_by_hand_it_says_how_many_and_sends_nothing_without_apply(monkeypatch):
    w = Sunny(homes(3), monkeypatch)
    assert w.call(["sun"]) == (0, "3 homes to work out\nnothing asked, nothing sent: run it again with --apply")
    assert not w.site.writes and not w.worked


def test_by_hand_every_page_is_done_in_a_lease_of_its_own(monkeypatch):
    w = Sunny(homes(23), monkeypatch)
    w.site.page = 10
    code, said = w.call(["sun", "--apply"])
    assert code == 0 and said.splitlines()[-1] == "sun: 23 worked out: 23 with their sides"
    [mine] = w.site.runs.values()
    assert (mine["kind"], mine["status"]) == ("mac", "done") and len(w.site.suns) == 23


def test_by_hand_a_map_that_is_out_ends_the_pass_and_not_in_a_circle(monkeypatch):
    w = Sunny(homes(23), monkeypatch)
    w.site.page, w.no_answer = 10, {maps.HEIGHTS: -1}
    code, said = w.call(["sun", "--apply"])
    assert code == 0 and said.splitlines()[-1] == ("sun: 3 worked out: 0 with their sides, 3 a map did not answer for; 20 wait for the next run; "
                                                   "stopped: the height map did not answer (no answer in 30 s)")


def test_by_hand_one_home_whatever_its_state(monkeypatch):
    w = Sunny(homes(3), monkeypatch)
    w.call(["sun", "--apply"])
    w.worked.clear()
    w.clock += 1000
    assert w.call(["sun", "--apply", "--only", "p_002"])[0] == 0 and len(w.worked) == 1
    assert w.call(["sun", "--only", "p_none"])[0] == 1


def test_by_hand_a_run_under_way_keeps_it_out_and_a_stop_lets_the_lease_go(monkeypatch):
    w = Sunny(homes(12), monkeypatch)
    w.site.runs["r_other"] = {"id": "r_other", "status": "running", "lease_until": w.clock + DAY, "started": 1}
    assert w.call(["sun", "--apply"])[0] == 1 and not w.worked
    del w.site.runs["r_other"]
    real = w.work_out

    def stopped(*a):
        if len(w.worked) == 11:
            raise KeyboardInterrupt
        return real(*a)
    monkeypatch.setattr(sums, "work_out", stopped)
    with pytest.raises(KeyboardInterrupt):
        w.call(["sun", "--apply"])
    [mine] = w.site.runs.values()
    assert mine["status"] == "failed" and len(w.site.suns) == 10, "what was sent stands"


@pytest.mark.parametrize("begun, dies", [(66, 15.2), (68, 15.2), (70, 15.2), (68, 25), (17, 15.5)])
def test_by_hand_a_pass_that_dies_never_keeps_the_next_run_out(monkeypatch, begun, dies):
    w = Sunny(homes(700), monkeypatch)
    start = int(step.next_run(w.clock).timestamp() * 1000)
    w.clock, w.per_home = start - begun * 60_000, 6_000
    real = w.work_out

    def killed(*a):
        if w.clock >= start - dies * 60_000:
            raise Killed
        return real(*a)
    with monkeypatch.context() as dying:
        dying.setattr(sums, "work_out", killed)
        dying.setattr(site.Site, "finish", killed)              # the terminal is closed, the Mac sleeps: its end does not get out either
        with pytest.raises(Killed):
            w.call(["sun", "--apply"])
    [mine] = w.site.runs.values()
    assert mine["status"] == "running" and w.site.suns, "it died with its lease in its hand"
    w.clock = start + 1_000
    assert w.call(["start", "--collect"])[0] == 0
    assert not w.call(["next"])[1].startswith("done")


def test_the_whole_way_on_the_maps_as_they_answered():
    """Voorbeeldstraat 12 from its address to the row the site is sent, on the street's answers."""
    recorded = Street()
    (lat, lon), next_door = to_wgs(*recorded.point), to_wgs(*recorded.on_map(8, -4))

    class C:
        now, sleep = staticmethod(lambda: T0), staticmethod(lambda s: None)
        sun_get = staticmethod(lambda url, params: recorded(url, params))
        building = staticmethod(lambda *a: Official(FOUND, None, lat=lat, lon=lon))
    home = {"property_id": "p_g", "address_key": "k", "postcode": "2800", "street": "Voorbeeldstraat", "number": "12", "building": None, "lat": next_door[0], "lon": next_door[1]}
    row = step.Worker(C).row(home)
    assert row["building"] == "7000012" and [s["az"] for s in row["sides"]] == [40, 130, 310]
    assert (row["property_id"], row["looked_up_at"], row["address_key"], row["asked"]) == ("p_g", T0, "k", None)
    recorded.down = {"ground-4": 99}
    assert step.Worker(C).row(home)["error"] == "the height map: HTTP 503"
    C.building = staticmethod(lambda *a: Official("not found"))
    recorded.down = {}
    assert step.Worker(C).row(home)["why"] == "address", "the pin says where to draw, and never which building"
    assert step.Worker(C).row({**home, "lat": None, "lon": None}) == {"property_id": "p_g", "looked_up_at": T0, "address_key": "k", "asked": None, "version": sums.VERSION, "why": "address"}
    C.building = staticmethod(lambda *a: Official(FOUND, None, lat=lat, lon=lon, ask_pin=True))
    assert step.Worker(C).row(home)["why"] == "address", "the portal's pin is in the next building, and the letter may be that one's"
    assert step.Worker(C).row({**home, "lat": lat, "lon": lon})["building"] == "7000012"
