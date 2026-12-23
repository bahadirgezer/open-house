"""`house part`: ads that are another flat's leave the home they were put in (house/part.py). The home is
Rue Modèle 126/128, two house numbers of one building, with the ads of two flats in it."""

import pytest

from house import load
from house.__main__ import main
from tests.homes import home, listing
from tests.test_dedupe import world

BIG = dict(postcode="1030", street="Rue Modèle", number="126/128", price=390_000, living_m2=100, bedrooms=3, type="apartment", epc_kwh=600, plot_m2=None)
SMALL = {**BIG, "price": 240_000, "living_m2": 64, "bedrooms": 1, "epc_kwh": 250}
NEW = load.new_home_id("site-a:2")


def mixed(**over):
    ads = [listing(source_id="1", **BIG), listing(source_id="2", **SMALL), listing(source="site-b", source_id="3", **SMALL)]
    return home("p_mixed", ads, postcode="1030", street="Rue Modèle", number="126-128", type="apartment", price=240_000, living_m2=64, bedrooms=1, **over)


def ads_of(site, i):
    return sorted(l["key"] for l in site.homes[i]["listings"])


def test_the_ads_named_become_a_home_of_their_own(tmp_path):
    site, ctx, said = world([mixed()], tmp_path)
    assert main(["part", "p_mixed", "site-a:2", "site-b:3"], ctx=ctx) == 0
    assert site.writes == [] and "nothing sent" in "\n".join(said)

    assert main(["part", "p_mixed", "site-a:2", "site-b:3", "--apply"], ctx=ctx) == 0
    assert ads_of(site, "p_mixed") == ["site-a:1"] and ads_of(site, NEW) == ["site-a:2", "site-b:3"]
    old, new = site.homes["p_mixed"]["property"], site.homes[NEW]["property"]
    assert (old["price"], old["living_m2"], old["bedrooms"], old["merged_into"]) == (390_000, 100, 3, None), "its facts are those of the ad that stays"
    assert (new["price"], new["living_m2"], new["address_slot"], new["number"]) == (240_000, 64, 1, "126/128"), "the next free place at its address"
    assert [(e["property_id"], e["kind"]) for e in site.events] == [(NEW, "new")]
    assert list(site.runs.values())[0]["status"] == "done"


@pytest.mark.parametrize("args, why", [(["p_mixed", "site-a:9"], "not an ad of it: site-a:9"), (["p_none", "site-a:1"], "no such home"),
                                       (["p_mixed", "site-a:1", "site-a:2", "site-b:3"], "has to stay")])
def test_what_cannot_be_parted_is_refused_and_nothing_is_sent(args, why, tmp_path):
    site, ctx, said = world([mixed()], tmp_path)
    assert main(["part", *args, "--apply"], ctx=ctx) == 2
    assert why in "\n".join(said) and site.writes == []


def test_a_home_he_or_a_join_or_a_push_has_touched_is_left_whole(tmp_path):
    def refused(why, homes, **seed):
        site, ctx, said = world(homes, tmp_path)
        for k, v in seed.items():
            setattr(site, k, v)
        assert main(["part", "p_mixed", "site-a:2", "--apply"], ctx=ctx) == 2
        assert why in "\n".join(said) and site.writes == []

    refused("you acted on it", [mixed()], actions=[{"id": 1, "at": 1, "kind": "react", "property_id": "p_mixed", "data": {}}])
    was = home("p_was", [listing(source_id="77")], postcode="1030", street="Rue X", number="1")
    was["listings"], was["property"]["merged_into"] = [], "p_mixed"
    refused("Not this home", [mixed(), was])
    v = {"id": "v_1", "property_id": "p_mixed", "stage": "final", "tier": "opportunity", "score": 80, "input_hash": "x", "judge_version": "y", "run_started": 1}
    refused("may have been pushed", [mixed()], verdicts={"v_1": v})


def test_neither_side_is_left_without_an_ad_on_its_site(tmp_path):
    for gone, why in (("site-a:1", "has to stay"), ("site-a:2", "has to be on its site")):
        whole = mixed()
        whole["listings"] = [l for l in whole["listings"] if l["key"] != "site-b:3"]
        next(l for l in whole["listings"] if l["key"] == gone)["gone"] = True
        site, ctx, said = world([whole], tmp_path)
        assert main(["part", "p_mixed", "site-a:2", "--apply"], ctx=ctx) == 2
        assert why in "\n".join(said) and site.writes == []


def test_the_ad_the_home_was_made_of_can_leave_beside_another(tmp_path):
    own = load.new_home_id("site-a:2")
    whole = mixed()
    whole["property"]["id"] = own
    site, ctx, said = world([whole], tmp_path)
    assert main(["part", own, "site-a:2", "--apply"], ctx=ctx) == 2 and "made of that ad" in "\n".join(said)
    assert main(["part", own, "site-a:2", "site-b:3", "--apply"], ctx=ctx) == 0
    assert ads_of(site, load.new_home_id("site-b:3")) == ["site-a:2", "site-b:3"]
