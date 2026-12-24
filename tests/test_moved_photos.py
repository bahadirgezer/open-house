"""A portal that moves its photos to another host says nothing of its homes: a verdict stands when every photo of an ad has another host, there are
as many as before, and the ad is otherwise word for word what the judge read (house/judge.py `_relinked`)."""

import copy

import pytest

from house import judge
from tests.homes import listing
from tests.test_joined_judged import AT, one, world
from tests.test_judge import JV, OWNERS, Homes, row

OLD = [f"https://images.portal.example/cp-{n}-w2560.jpeg" for n in "abc"]
NEW = [f"https://d3.cloud.example/{n}{n}-{n}.jpg" for n in "xyz"]
AD = dict(source="site-c", source_id="7", price=301_000, status="for_sale", photos=OLD, description="Lichte flat met terras.")


def judged(now: dict, url: str = "https://portal.example/7ABC", **over) -> tuple[dict, dict]:
    """A home judged on AD, and its ad as it is now, its own link another too."""
    was = judge.build_input(one("p_a", [AD]), OWNERS)
    h = one("p_a", [{**AD, **now}], **over)
    h["listings"][0]["url"] = url
    h["verdict"] = {"id": "p_a:r:assess", "stage": "assess", "tier": "maybe", "score": 60, "judge_version": JV, "input_hash": was.hash, "places": was.places}
    return h, {was.hash: was.text}


@pytest.mark.parametrize("now", [dict(photos=NEW), dict(photos=OLD)], ids=["its photos and its own link", "its own link alone"])
def test_an_ad_whose_portal_moved_it_is_not_judged_again(now):
    h, inputs = judged(now)
    assert judge.build_input(h, OWNERS).hash not in inputs, "another input: its links are in it"
    assert judge.judged_on(h, OWNERS, inputs.get)
    assert judge.settle(judge.queue([row(h)], OWNERS, JV), Homes([h]), OWNERS, budget=9, read_input=inputs.get).items == []


CHANGED = {
    "a photo more came with the move": dict(photos=[*NEW, "https://d3.cloud.example/w.jpg"]),
    "a photo went with the move": dict(photos=NEW[:2]),
    "all its photos went": dict(photos=[]),
    "its agent put others in their place, where they always stood": dict(photos=[f"https://images.portal.example/cp-{n}-w2560.jpeg" for n in "klm"]),
    "one of them was replaced": dict(photos=[*OLD[:2], "https://images.portal.example/cp-z-w2560.jpeg"]),
    "one of them stands elsewhere": dict(photos=[*OLD[:2], NEW[2]]),
    "they stand in another order": dict(photos=OLD[::-1]),
    "its price came down with the move": dict(photos=NEW, price=281_000),
    "its text changed with the move": dict(photos=NEW, description="Lichte flat met terras. Verhuurd."),
    "it says another area with the move": dict(photos=NEW, living_m2=61),
    "it is under option": dict(photos=NEW, status="under_option"),
}


@pytest.mark.parametrize("what", CHANGED)
def test_it_is_judged_again_when(what):
    h, inputs = judged(copy.deepcopy(CHANGED[what]))
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_an_ad_that_came_with_the_move_or_went_is_news():
    h, inputs = judged(dict(photos=NEW))
    h["listings"].append(listing(**{**AT, **AD, "source": "site-a", "source_id": "9"}))
    assert not judge.judged_on(h, OWNERS, inputs.get)
    h, inputs = judged(dict(photos=NEW))
    h["listings"][0]["gone"] = True
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_a_home_of_two_joined_ones_stands_when_one_of_their_portals_moved():
    web, vlan = dict(AD, source="site-a", source_id="1", photos=["https://x/a.jpg"]), dict(AD, source_id="2")
    h, inputs = world(web=web, vlan=vlan, web_now=web, vlan_now=dict(vlan, photos=NEW))
    assert judge.judged_on(h, OWNERS, inputs.get)
    h, inputs = world(web=web, vlan=vlan, web_now=web, vlan_now=dict(vlan, photos=NEW, price=281_000))
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_what_a_judge_read_has_to_be_there_to_say_so():
    h, _ = judged(dict(photos=NEW))
    assert not judge.judged_on(h, OWNERS) and not judge.judged_on(h, OWNERS, lambda _: None)
