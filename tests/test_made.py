"""The fixtures that this program makes for the site's tests are what it makes today (tests/made.py), and hold every state they are there for."""

import json

import pytest

from tests import made

WRITTEN = made.written()


@pytest.mark.parametrize("file", WRITTEN, ids=lambda f: f.name)
def test_the_file_is_what_the_program_makes(file):
    assert json.loads(file.read_text(encoding="utf-8")) == json.loads(WRITTEN[file]), "after a deliberate change: python -m tests.made"


FLANDERS, BRUSSELS = "be-vl", "be-bru"
# What each state is there for, by the keys that make it one: written from what was asked and what answered, not from the file.
STATES = {
    "whole": dict(region=FLANDERS, noise_front="Lden6569", noise_garden="Lden5559", flood_plot=0, flood_near=1, error=None),
    "quiet_street": dict(noise_front=None, noise_garden=None, flood_near=1, error=None),
    "front_silent": dict(noise_front=None, noise_garden="Lden5559", noise_source=None),
    "garden_silent": dict(noise_front="Lden6569", noise_garden=None, noise_source=None),
    "roads_silent": dict(parcel_ring=None, noise_front=None, noise_source=None, flood_plot=None, flood_near=0),
    "no_plot": dict(parcel_ring=None, garden_lat=None, noise_front="Lden6569", flood_plot=None, flood_near=1, error=None),
    "no_plot_dry_street": dict(parcel_ring=None, flood_plot=None, flood_near=0, error=None),
    "cadastre_silent": dict(parcel_ring=None, parcel_source=None, flood_plot=None, flood_near=1),
    "plot_flood_silent": dict(flood_plot=None, flood_near=1),
    "street_flood_silent": dict(flood_plot=0, flood_near=None),
    "wet_plot_street_silent": dict(flood_plot=3, flood_near=None),
    "all_silent": dict(parcel_ring=None, noise_front=None, flood_plot=None, flood_near=None, noise_source=None, flood_source=None),
    "dry": dict(garden_lat=None, flood_plot=0, flood_near=0, error=None),
    "quiet_garden": dict(noise_front="Lden6569", noise_garden=None, flood_plot=0, flood_near=3, error=None),
    "apartment": dict(garden_lat=None, noise_garden=None, noise_front="Lden6569", error=None),
    "no_number": dict(precision="street", parcel_ring=None, noise_source=None, error=None),
    "brussels": dict(region=BRUSSELS, noise_front="Lden0040", parcel_ring=None, flood_near=None, error=None),
    "brussels_silent": dict(region=BRUSSELS, noise_front=None, noise_source=None),
    "brussels_no_value": dict(region=BRUSSELS, noise_front=None, noise_source="Bruxelles Environnement, bruit routier Lden 2016", error=None),
    "brussels_loudest": dict(region=BRUSSELS, noise_front="Lden75", error=None),
    "outside": dict(region=None, noise_source=None, error=None),
}


def test_every_state_is_there_and_is_what_it_is_called():
    rows = {name: state["row"] for name, state in json.loads(WRITTEN[made.ROWS]).items()}
    assert set(rows) == set(STATES)
    for name, want in STATES.items():
        assert {k: rows[name][k] for k in want} == want, name
        silent = name.endswith("silent")
        assert (rows[name]["error"] is not None) is silent, f"{name}: an error where a service said nothing, and nowhere else"
        assert (rows[name]["garden_lat"] is not None) is (name in ("whole", "quiet_street", "front_silent", "garden_silent", "plot_flood_silent", "street_flood_silent",
                                                                   "wet_plot_street_silent", "quiet_garden")), name
