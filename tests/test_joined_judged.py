"""A home two homes were joined into, both judged: its verdict stands when judges have read all there is of it
and agree (house/judge.py `judged_on`, `_all_read`). Two readings of one flat by one judge are 3 points apart in
the middle case, two of one input 2."""

import copy

import pytest

from house import judge
from house.site import Answer
from tests.homes import T0, home, listing
from tests.test_judge import JV, OWNERS, Homes, row

FIRST = dict(source="site-a", source_id="1", price=300_000, status="for_sale", photos=["https://x/a.jpg", "https://x/b.jpg"], description="Bright flat.")
SECOND = dict(FIRST, source="site-b", source_id="2", photos=["https://y/a.jpg", "https://y/b.jpg"], description="Appartement lumineux.")
AT = dict(postcode="2800", street="Modelstraat", number="24", box="3", lat=51.0303, lon=4.4750, price=300_000)


def one(home_id: str, ads: list[dict], **over) -> dict:
    h = home(home_id=home_id, listings=[listing(**{**AT, **a}) for a in ads], **AT)
    h["history"] = [{"at": T0, "kind": "new", "old": None, "new": "300000", "listing_key": f"{a['source']}:{a['source_id']}"} for a in ads]
    h["property"].update({k: v for k, v in over.items() if k in h["property"]})
    h.update({k: v for k, v in over.items() if k not in h["property"]})
    return h


def world(tier="maybe", other="maybe", web=FIRST, vlan=SECOND, **now):
    """p_a (one site's ad) and p_b (another's) judged apart, then p_b joined into p_a: the home as the site gives it."""
    a, b = (judge.build_input(one(i, [x]), OWNERS) for i, x in (("p_a", web), ("p_b", vlan)))
    joined = one("p_a", [now.pop("web_now", web), now.pop("vlan_now", vlan)], **now)
    joined["verdict"] = {"id": "p_a:r:assess", "stage": "assess", "tier": tier, "score": 60, "judge_version": JV, "input_hash": a.hash, "places": a.places}
    joined["judged"] = [{"stage": "assess", "tier": other, "input_hash": b.hash, "judge_version": JV}]
    return joined, {a.hash: a.text, b.hash: b.text}


def test_two_homes_judged_alike_and_joined_are_not_judged_again():
    h, inputs = world()
    assert judge.build_input(h, OWNERS).hash not in inputs, "another input, with both ads in it"
    assert judge.judged_on(h, OWNERS, inputs.get)
    assert not judge.judged_on(h, OWNERS), "no way to read what they read: judged again"
    plan = judge.settle(judge.queue([row(h)], OWNERS, JV), Homes([h]), OWNERS, budget=9, read_input=inputs.get)
    assert plan.items == []
    assert [i.id for i in judge.settle(judge.queue([row(h)], OWNERS, JV), Homes([h]), OWNERS, budget=9).items] == ["p_a"]


CHANGED = {
    "they call it differently": dict(other="opportunity"),
    "an ad was cut in price since": dict(vlan_now=dict(SECOND, price=280_000)),
    "an ad says something else since": dict(web_now=dict(FIRST, description="Bright flat. Sold with a tenant.")),
    "an ad has another photo": dict(vlan_now=dict(SECOND, photos=[*SECOND["photos"], "https://y/c.jpg"])),
    "it is under option": dict(status="under_option"),
    "it stands elsewhere": dict(lat=51.0310, lon=4.4900),
    "it was answered since": dict(answers=[{"at": T0, "thumb": -1, "reason": "price", "because": None}]),
}


@pytest.mark.parametrize("what", CHANGED)
def test_it_is_judged_again_when(what):
    h, inputs = world(**copy.deepcopy(CHANGED[what]))
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_an_ad_gone_since_is_news():
    h, inputs = world()
    h["listings"][1]["gone"] = True
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_an_ad_no_judge_has_read_is_new():
    h, inputs = world()
    h["judged"] = []
    assert not judge.judged_on(h, OWNERS, inputs.get)
    h, inputs = world()
    third = one("p_a", [FIRST, SECOND, dict(SECOND, source="site-c", source_id="3")])
    h["listings"], h["history"] = third["listings"], third["history"]
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_an_ad_taken_out_of_the_home_leaves_a_verdict_given_on_both():
    # After a split, the verdict may rely on facts from the other flat.
    both = judge.build_input(one("p_a", [FIRST, SECOND]), OWNERS)
    left = one("p_a", [FIRST])
    left["verdict"] = {"tier": "maybe", "input_hash": both.hash, "places": both.places}
    assert not judge.judged_on(left, OWNERS, {both.hash: both.text}.get)


def test_two_ads_that_contradict_each_other_leave_a_verdict_that_was_given_on_what_counts():
    """Code settles which of the two counts (house/settle.py): a judge who had read that one has read all there is, one who had read the other has not."""
    for counts, not_ in ((dict(price=300_000), dict(price=340_000)), (dict(epc_kwh=120), dict(epc_kwh=480))):
        h, inputs = world(web=dict(FIRST, **counts), vlan=dict(SECOND, **not_))
        assert judge.judged_on(h, OWNERS, inputs.get), counts
        h, inputs = world(web=dict(FIRST, **not_), vlan=dict(SECOND, **counts))
        assert not judge.judged_on(h, OWNERS, inputs.get), not_


@pytest.mark.parametrize("first, second", [(dict(renovation_obligation=False), dict(renovation_obligation=True)), (dict(flood_g="A"), dict(flood_g="D")), (dict(condition="GOOD"), dict(condition="TO_RENOVATE"))])
def test_two_ads_that_contradict_each_other_were_read_by_no_judge(first, second):
    h, inputs = world(web=dict(FIRST, **first), vlan=dict(SECOND, **second))
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_a_fact_the_standing_verdict_was_given_on_is_still_said():
    first = dict(FIRST, epc_kwh=95)
    h, inputs = world(web=first, vlan=dict(SECOND, epc_kwh=None))
    assert judge.judged_on(h, OWNERS, inputs.get)
    for now in (480, None):
        h, inputs = world(web=first, vlan=dict(SECOND, epc_kwh=480), web_now=dict(first, epc_kwh=now))
        assert not judge.judged_on(h, OWNERS, inputs.get), "corrected, or no longer stated"


def test_an_older_judges_half_counts_only_where_a_new_judge_would_leave_it_and_a_screens_never():
    h, inputs = world()
    h["judged"][0].update(judge_version="old", score=60)
    assert judge.judged_on(h, OWNERS, inputs.get)
    h["judged"][0]["score"] = 65
    assert not judge.judged_on(h, OWNERS, inputs.get), "judged anew by a new judge (REJUDGE_MAYBE_FROM)"
    h["judged"][0].update(score=60, stage="screen", judge_version="s1")
    assert not judge.judged_on(h, OWNERS, inputs.get), "no photo was seen"


def test_one_home_posted_under_two_postcodes_is_one_place():
    # A flat on a street that 2800 and 2801 share, posted in both.
    h, inputs = world(vlan=dict(SECOND, postcode="2801"))
    assert judge.judged_on(h, OWNERS, inputs.get)


def test_without_a_pin_another_address_is_another_place():
    def of(street, postcode):
        ads = [dict(x, lat=None, lon=None, street=street, postcode=postcode) for x in (FIRST,)]
        h = one("p_a", ads)
        h["property"].update(lat=None, lon=None, street=street, postcode=postcode)
        return h
    was, now = judge.build_input(of("Modelstraat", "2800"), OWNERS), of("Rue du Modele", "1000")
    now["verdict"] = {"tier": "maybe", "input_hash": was.hash, "places": was.places}
    assert [p["km"] for p in was.places] == [None, None] and not judge.judged_on(now, OWNERS, {was.hash: was.text}.get)


def test_an_event_no_judge_has_read_is_news():
    h, inputs = world()
    h["history"].append({"at": T0, "kind": "status", "old": "under_option", "new": "for_sale", "listing_key": "site-a:1"})
    assert not judge.judged_on(h, OWNERS, inputs.get), "it was under option, and is not"


def test_the_place_may_be_the_other_halfs_and_a_home_read_whole_since_needs_no_half():
    # The register's point was the pin of the ad that was joined in: the judge who read that one had the distances.
    h, inputs = world(vlan=dict(SECOND, lat=51.0310, lon=4.4900))
    b = one("p_b", [dict(SECOND, lat=51.0310, lon=4.4900)])
    b["property"].update(lat=51.0310, lon=4.4900)
    read = judge.build_input(b, OWNERS)
    h["judged"][0]["input_hash"], inputs[read.hash] = read.hash, read.text
    h["property"].update(lat=51.0310, lon=4.4900)
    assert judge.judged_on(h, OWNERS, inputs.get)
    whole = judge.build_input(one("p_a", [FIRST, SECOND]), OWNERS)
    now = one("p_a", [FIRST, SECOND], box="4")
    for l in now["listings"]:
        l["data"]["box"] = "4"
    now["verdict"] = {"tier": "maybe", "input_hash": whole.hash, "places": whole.places}
    now["judged"] = [{"stage": "assess", "tier": "no", "score": 10, "input_hash": "f" * 32, "judge_version": "old"}]
    assert judge.judged_on(now, OWNERS, {whole.hash: whole.text}.get), "both ads were read together: what the halves were called is past"


def test_an_input_that_cannot_be_read_or_is_of_another_shape_says_nothing():
    h, inputs = world()
    gone = {k: v for k, v in inputs.items() if k == h["verdict"]["input_hash"]}
    assert not judge.judged_on(h, OWNERS, gone.get)
    assert not judge.judged_on(h, OWNERS, {k: v.replace('"v":3', '"v":1') for k, v in inputs.items()}.get)


def test_an_address_read_right_since_is_no_news_while_the_place_is_the_same():
    # The ad said "Modelstraat 7 bus" and 204: the home's row says 7 and 204 now, its ads what they said, and it moved 11 m.
    ad = dict(FIRST, street="Modelstraat 7 bus", number="204", box=None)
    was = judge.build_input(one("p_a", [ad], street="Modelstraat 7 bus", number="204", box=None), OWNERS)
    now = one("p_a", [dict(ad, street="Modelstraat", number="7", box="204")], street="Modelstraat", number="7", box="204", lat=51.0304)
    now["verdict"] = {"tier": "maybe", "input_hash": was.hash, "places": was.places}
    assert judge.build_input(now, OWNERS).hash != was.hash
    assert judge.judged_on(now, OWNERS, {was.hash: was.text}.get)
    now["property"]["lat"] = 51.0375
    assert not judge.judged_on(now, OWNERS, {was.hash: was.text}.get)


def test_a_fact_one_of_the_two_ads_gave_is_read_and_one_neither_gave_is_not():
    first, second = dict(FIRST, epc_kwh=164, condition="GOOD"), dict(SECOND, epc_kwh=None, condition=None)
    h, inputs = world(web=first, vlan=second)
    assert judge.judged_on(h, OWNERS, inputs.get)
    h, inputs = world(web=first, vlan=second, vlan_now=dict(second, epc_kwh=420))
    assert judge.judged_on(h, OWNERS, inputs.get), "a number that does not go with its label is set aside"
    h, inputs = world(web=first, vlan=second, vlan_now=dict(second, flood_g="D"))
    assert not judge.judged_on(h, OWNERS, inputs.get)


def test_an_opportunity_owes_its_final_call_on_the_very_input_all_the_same():
    h, inputs = world("opportunity", "opportunity")
    plan = judge.settle(judge.queue([row(h)], OWNERS, JV), Homes([h]), OWNERS, budget=9, read_input=inputs.get)
    assert [(i.id, i.mode, i.reason) for i in plan.items] == [("p_a", "assess", "input")]


def test_the_run_reads_a_judged_input_from_the_site():
    from house import run

    class Ctx:
        class site:
            judged_input = staticmethod(lambda h: Answer("ok", 200, {"hash": h, "json": "{}"}) if h == "a" else Answer("not_found", 404, None, "no"))
    assert run._judged_text(Ctx, "a") == "{}" and run._judged_text(Ctx, "b") is None
