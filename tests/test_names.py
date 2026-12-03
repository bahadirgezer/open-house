"""One rule for every name. The run reads a hunt's or a
member's name only as the site writes it: a name the site's rule would change, or refuse, makes the
whole hunt a row the run cannot read, named by its id. The fixture is the site's too
(site/worker/names.test.ts), so the two sides agree on every name."""

import json
from pathlib import Path

import pytest

from house import hunts
from house.site import Site
from tests.fake_site import OWNER_HUNT, FakeSite
from tests.hunt_seed import OWNER
from tests.test_hunts import row

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "names.json").read_text(encoding="utf-8"))


def his(**over):
    """The owner's hunt, as kind=hunts gives it: named after its one person, with a letter that ASCII has not."""
    return row(id=OWNER_HUNT, name="Işıl", members=[{"id": OWNER, "name": "Işıl", "for_them": True, "removed": False}], **over)


def read_each(*rows):
    return hunts.read_each(Site("https://house.test", "tok", transport=FakeSite([], hunts=list(rows)).transport()))


def test_the_run_and_the_site_agree_on_every_name():
    for name in FIXTURE["good"]:
        assert hunts.clean_name(name, FIXTURE["most"]) == name, name
    for case in FIXTURE["bad"]:
        assert hunts.clean_name(case["name"], FIXTURE["most"]) is None, repr(case["name"])
    assert hunts.clean_name("Mom  &  Dad", 30) == "Mom & Dad"
    assert hunts.clean_name("Zoë", 30) == "Zoë"
    assert hunts.clean_name("a" * 29 + "\U0001d400", 30) == "a" * 29 + "\U0001d400", "code points, as the site counts them"
    assert hunts.clean_name("Mom & Dads", hunts.HUNT_NAME) is None


def test_the_run_takes_a_name_only_as_written():
    with pytest.raises(hunts.HuntError, match=r"h_mom0000000: name"):
        hunts.from_row(row(name="Mom  & Dad"))
    with pytest.raises(hunts.HuntError, match=r"members\[0\]"):
        hunts.from_row(row(members=[{"id": "u_mom0000000", "name": " Mom", "for_them": True, "removed": False}]))
    with pytest.raises(hunts.HuntError, match=r"h_mom0000000: name"):
        hunts.from_row(row(name="Mom & Dads"))
    assert hunts.from_row(row(name="Mom & Dad")).name == "Mom & Dad"


def test_a_hunt_with_a_bad_member_name_is_left_out_whole_and_the_others_are_judged():
    bad = row(members=[{"id": "u_mom0000000", "name": "Mom", "for_them": True, "removed": False},
                       {"id": "u_dad0000000", "name": "Dad $(id)", "for_them": True, "removed": False}])

    found = read_each(his(), bad)

    assert isinstance(found[0], hunts.Hunt) and found[0].id == OWNER_HUNT, "his hunt is read, and judged"
    left = found[1]
    assert isinstance(left, hunts.Unreadable)
    assert (left.id, left.name) == ("h_mom0000000", "Mom & Dad")
    assert "members[1]" in left.why and "$(id)" not in left.why


def test_an_unreadable_row_is_named_by_its_id():
    (left,) = read_each(row(name="Mom $(id)"))

    assert isinstance(left, hunts.Unreadable)
    assert (left.id, left.name) == ("h_mom0000000", "h_mom0000000")
    assert "$(id)" not in left.why


def test_a_judges_task_quotes_every_name():
    two = hunts.from_row(row())
    assert hunts.called(two) == 'the house hunt "Mom & Dad" ("Mom" and "Dad")'
    three = hunts.from_row(row(members=[{"id": f"u_{c * 10}", "name": n, "for_them": True, "removed": False} for c, n in (("a", "Ann"), ("b", "Bo"), ("c", "Cy"))]))
    assert hunts.called(three) == 'the house hunt "Mom & Dad" ("Ann", "Bo" and "Cy")'
    alone = hunts.from_row(row(members=[{"id": OWNER, "name": "Işıl", "for_them": False, "removed": False}]))
    assert hunts.called(alone) == 'the house hunt "Mom & Dad"', "with nobody in it for themselves, the name alone"


def test_a_hunt_named_after_its_one_person_reads():
    """One name for the hunt and for its person, and the names of the site's own answer."""
    (h,) = read_each(his())
    assert isinstance(h, hunts.Hunt) and (h.name, h.people) == ("Işıl", ("Işıl",))
    sample = json.loads((Path(__file__).parent / "fixtures" / "contract2" / "kind-hunts.json").read_text(encoding="utf-8"))
    assert [hunts.from_row(r).name for r in sample["rows"]] == ["Lena&Tom", "Mom & Dad"]
