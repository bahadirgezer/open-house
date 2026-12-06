"""A home outside a hunt's search, and why. The
run's own rule, `Search.why_out`, asked through `scope.outside`, by the fixture the site reads too
(site/worker/inside.test.ts), so the run's filter and the site's words never disagree. `Search.wants`
is `why_out(...) is None`, but for a union, which keeps what any one of its parts wants."""

import json
from pathlib import Path

import pytest

from house import scope
from tests.test_scope import SEARCH
from tests.test_scope_union import FACTS, H1, H2

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "search.json").read_text(encoding="utf-8"))
CASES = FIXTURE["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_every_case_of_the_fixture(case):
    why = scope.outside(case["home"], case["search"])
    assert (list(why) if why is not None else None) == case["outside"]


def test_wants_is_why_out_is_none():
    searches = [c["search"] for c in CASES] + [SEARCH, H1, H2]
    homes = [c["home"] for c in CASES] + [FACTS, {"postcode": "1000", "price": 300000, "bedrooms": 2, "type": "apartment"}, {}]
    for s in searches:
        bounds = scope._bounds(s)
        for h in homes:
            assert bounds.wants(h) is (bounds.why_out(h) is None), (s, h)


def test_a_union_still_wants_what_any_part_wants():
    cfg = scope.searched([H1, H2])
    assert cfg.wants({"postcode": "2800", "price": 250000}), "through h2"
    assert not cfg.wants({"postcode": "2811", "price": 450000}), "h1 does not search 2811, h2 not at that price"
    assert cfg.why_out({"postcode": "2811", "price": 450000}) is None, "why_out reads the union's own, wider bounds: parts play no part in it"
