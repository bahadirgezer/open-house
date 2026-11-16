"""One home, one row: an address as a portal writes it becomes parts and a key, by code.
The cases are in schema/address-cases.json, which the site's tests read too."""

import json
from pathlib import Path

import pytest

from house.identity import IDENTITY_VERSION, address_key, address_parts, certificate

SHARED = json.loads((Path(__file__).resolve().parent.parent / "schema" / "address-cases.json").read_text(encoding="utf-8"))
CASES = SHARED["cases"]


def test_the_rules_carry_the_version_the_shared_cases_were_written_for():
    assert IDENTITY_VERSION == SHARED["version"]


@pytest.mark.parametrize("case", CASES, ids=[c["why"] for c in CASES])
def test_an_address_as_written_becomes_its_parts_and_its_key(case):
    parts = address_parts(case["street"], case["number"], case["box"])
    assert list(parts) == case["parts"]
    assert address_key(case["postcode"], *parts) == case["key"]


def test_the_ways_portals_write_one_flat_give_one_key():
    apart = address_key("2800", *address_parts("Modelstraat", "84", "0306"))
    in_the_number = address_key("2800", *address_parts("Modelstraat 84", "0306", None))
    in_the_street = address_key("2800", *address_parts("Modelstraat 84 bus 0306", None, None))
    assert apart == in_the_number == in_the_street == "2800|modelstraat|84|306"
    neighbour = address_key("2800", *address_parts("Modelstraat", "84", "0206"))
    assert neighbour != apart, "the flat one floor down is another home"


AWKWARD = [tuple(x) for x in SHARED["stable"]] + [(c["street"], c["number"], c["box"]) for c in CASES]


@pytest.mark.parametrize("written", AWKWARD, ids=[" | ".join(str(x) for x in a) for a in AWKWARD])
def test_parts_made_of_parts_are_the_same_parts(written):
    # The run reads back what the site stored and parses it again: a second pass must change nothing.
    once = address_parts(*written)
    assert address_parts(*once) == once
    assert address_key("2800", *address_parts(*once)) == address_key("2800", *once)


@pytest.mark.parametrize("case", SHARED["certificates"], ids=[str(c["ref"]) for c in SHARED["certificates"]])
def test_only_a_certificate_of_one_dwelling_is_a_certificate(case):
    assert certificate(case["ref"]) == case["is"]
