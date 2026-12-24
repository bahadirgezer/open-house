"""One home through both steps of a run: what `readings --run` keeps of its photos is what `rooms --run` asks the sides of. No network and no agent."""

import json
from pathlib import Path

from house.sun import orient, sums
from tests.neighbourhood import Street
from tests.test_readings import ROOMS, Agents, flats, to_readings
from tests.test_run import RUN_ID
from tests.test_sun_orient import Maps
from tests.test_sun_rooms import placed
from tests.test_upkeep import finish, in_tmp, steps_of  # noqa: F401


def test_the_rooms_that_were_read_of_a_home_s_photos_are_the_ones_put_on_its_sides_in_the_same_run(monkeypatch):
    town = Street()
    row = sums.work_out(*town.point, None, get=town, wait=lambda s: None)      # before the sun's own step is stood in for
    w = Agents(flats(1), monkeypatch)
    w.site.suns["p_001"] |= row
    to_readings(w).read()
    w.get = Maps()
    assert w.next().startswith(ROOMS) and w.call(["rooms", "--run"]) == (0, "rooms: 1 to be read now")
    assert w.next().startswith("rooms p_001\n")
    folder, read = Path("out") / "rooms" / RUN_ID / "p_001", w.site.home_reads["p_001"]
    rooms = {r["name"]: r["id"] for r in read["reading"]["rooms"]}
    record = json.loads((folder / "record.json").read_text())
    assert [r["id"] for r in record["rooms"]] == [rooms[n] for n in ("Living room and kitchen", "Terrace", "Bedroom 1", "Bedroom 2")], "no bathroom"
    assert {f"photo-{n:02d}.jpg" for n in record["open"]} <= {f.name for f in folder.iterdir()} and record["open"][0] == 8, "its plan first"
    said = {"seen": [], "floor": None, "open": [{"room": rooms[n], "missing": "Nothing is seen from its window."} for n in ("Bedroom 1", "Bedroom 2")],
            "rooms": [placed(rooms["Living room and kitchen"], photos=[1], why="Photo 1 looks over the gardens."), placed(rooms["Terrace"], photos=[7], sure=50, why="Photo 7 shows a wall.")]}
    (folder / "sides.json").write_text(json.dumps(said), encoding="utf-8")
    assert w.call(["rooms", "--run"])[1] == "rooms: 1 home read: the living room of 1"
    row = w.site.readings["p_001"]
    assert row["of"] == read["at"] and set(row["rooms"]) == {rooms["Living room and kitchen"]} and row["left"] == {rooms["Terrace"]: "unsure", rooms["Bedroom 1"]: "missing", rooms["Bedroom 2"]: "missing"}
    assert set(row["looks"]) == {orient.key(s) for s in w.site.suns["p_001"]["sides"]}
    assert finish(w)[-1].startswith("done") and {k: v["outcome"] for k, v in steps_of(w).items() if k in ("readings", "rooms")} == {"readings": "ok", "rooms": "ok"}
