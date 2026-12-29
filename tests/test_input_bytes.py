"""What the judges are given of a home, pinned to the byte. A judge's verdict stands while its input is the same, so a change of one byte here has
every home judged again: it may be made, and never by accident. Each hash is the SHA-256 of build_input's text.

The homes and the hunt are made up (tests/homes.py)."""

import hashlib

from house import judge
from tests.homes import OWNERS, home, listing
from tests.test_hunt_judge import fixtures


def homes() -> dict[str, dict]:
    """One answered twice and one with no answers, pinned by the property; one with no pin; one pinned only by its ad; and one by each of
    the hunt's three stations."""
    answered, quiet = fixtures()
    out = {"p_answered": answered, "p_quiet": quiet,
           "p_nopin": home(home_id="p_nopin", listings=[listing(source_id="31", n_photos=1, lat=None, lon=None)], lat=None, lon=None),
           "p_adpin": home(home_id="p_adpin", listings=[listing(source_id="32", n_photos=1, lat=51.0300, lon=4.4600)], lat=None, lon=None)}
    for hid, postcode, lat, lon in (("p_mechelen", "2800", 51.0200, 4.4800), ("p_central", "2000", 51.2160, 4.4170), ("p_berchem", "2000", 51.2010, 4.4300)):
        out[hid] = home(home_id=hid, listings=[listing(source_id=hid[2:], n_photos=2, postcode=postcode, lat=lat, lon=lon)],
                        postcode=postcode, lat=lat, lon=lon)
    for h in out.values():
        h["notes"] = []
    return out


def digest(h: dict) -> str:
    return hashlib.sha256(judge.build_input(h, OWNERS, plain=True).text.encode("utf-8")).hexdigest()


PINNED = {
    "p_answered": "8be8c11bf40500c72b106dff384aa39d67e32a57c1593bcbab018d07914763df",
    "p_quiet": "b4d99845c8aa2932371e02d1dc5bd9be46ff03401ae70fe1fb90139c4c6c8e68",
    "p_nopin": "9ce2206ed0f96b16e18d50351251bdf8f2ada3fe148ef6295f1c24ee7e226a4f",
    "p_adpin": "d653387c39f3e6165c3f1b7c80d8be0730d8dad2067c622688a3262806f6032b",
    "p_mechelen": "3722901b7896203c79647fef8d294f553dd4acc9d440c2871846370f0b93ee5f",
    "p_central": "cce61a45fd965254f7b995ff22fc26c2ec8b32ef23a906f588a0108f44e4400e",
    "p_berchem": "bd1256b1c9d9f7ce56b35fbab3d674d21e0255d26e0b224dc3c841ea20c7d18f",
}


def test_the_homes_are_the_cases_they_name():
    hs = homes()
    near = {hid: judge.nearest_station(h["property"]["lat"], h["property"]["lon"], OWNERS.stations)[0]
            for hid, h in hs.items() if h["property"]["lat"] is not None}
    assert {k: near[k] for k in ("p_mechelen", "p_central", "p_berchem")} == {
        "p_mechelen": "Mechelen", "p_central": "Antwerp-Central", "p_berchem": "Antwerp-Berchem"}
    assert hs["p_nopin"]["property"]["lat"] is None and hs["p_nopin"]["listings"][0]["data"]["lat"] is None
    assert hs["p_adpin"]["property"]["lat"] is None and hs["p_adpin"]["listings"][0]["data"]["lat"] == 51.0300


def test_the_inputs_keep_their_bytes():
    assert {hid: digest(h) for hid, h in homes().items()} == PINNED
