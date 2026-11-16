"""`python -m house dedupe`: homes already stored twice become one, by rule, under a lease."""

import json
from pathlib import Path

import pytest

from house import dedupe
from house.__main__ import main
from house.identity import IDENTITY_VERSION, Candidate, Plan
from house.run import Ctx
from house.site import Site
from tests.fake_site import FakeSite
from tests.homes import T0, home, listing

LOAD = json.loads((Path(__file__).parent / "fixtures" / "identity" / "load.json").read_text(encoding="utf-8"))


def flat(home_id, street="Modelstraat", number="26", box="0504", source="site-a", epc_ref=None, **over):
    facts = dict(postcode="2800", street=street, number=number, box=box, type="apartment", bedrooms=2, living_m2=87,
                 price=470000, epc_kwh=119, lat=51.02638, lon=4.46720)
    facts.update(over)
    return home(home_id=home_id, listings=[listing(source=source, source_id=home_id, epc_ref=epc_ref, **facts)], **facts)


def three():
    return [flat("p_web"), flat("p_vlan", street="Modelstraat 26", number="0504", box=None, source="site-b"),
            flat("p_other", street="Voorbeeldhof", number="23", box="02.03", lat=51.0310, lon=4.4621, epc_kwh=88)]


def world(homes, tmp_path):
    site = FakeSite(homes, now=lambda: T0 + 60_000)
    said = []
    ctx = Ctx(tmp_path / "out", Site("https://site.test", "tok", transport=site.transport()), now=lambda: T0 + 60_000,
              sha=lambda: "abc1234", say=said.append, sleep=lambda seconds: None)
    return site, ctx, said


def live(site):
    return sorted(i for i, h in site.homes.items() if not h["property"].get("merged_into"))


def test_without_apply_it_reads_says_what_it_would_do_and_sends_nothing(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    assert main(["dedupe"], ctx=ctx) == 0
    assert site.writes == []
    text = "\n".join(said)
    assert "3 homes" in text and "1 to merge" in text and "address" in text and "nothing sent" in text


def test_apply_merges_by_rule_under_a_lease_and_ends_the_run(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert live(site) == ["p_other", "p_vlan"] or live(site) == ["p_other", "p_web"]
    paths = [path for path, _ in site.writes]
    assert paths[0] == "/api/run/start" and paths.count("/api/ingest") == 2          # the merge, then the end
    run = list(site.runs.values())[0]
    assert (run["kind"], run["status"]) == ("mac", "done"), "a pass from this Mac: no source reports in it, and none is missed"
    assert f"identity {IDENTITY_VERSION}" in run["summary"] and "address" in run["summary"] and "p_" in run["summary"]


def test_the_home_he_answered_on_stays(tmp_path):
    site, ctx, _ = world(three(), tmp_path)
    site.actions = [{"id": 1, "at": 1, "kind": "react", "property_id": "p_web", "data": {}}]      # not the one that sorts first
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert live(site) == ["p_other", "p_web"]
    assert site.homes["p_vlan"]["property"]["merged_into"] == "p_web"


def test_his_read_marks_are_no_answer_on_a_home(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    site.actions = [{"id": 1, "at": 1, "kind": "react", "property_id": "p_web", "data": {}},
                    {"id": 2, "at": 2, "kind": "read", "property_id": "p_vlan", "data": {}},
                    {"id": 3, "at": 3, "kind": "unread", "property_id": "p_vlan", "data": {}},
                    {"id": 4, "at": 4, "kind": "read_all", "property_id": None, "data": {"through": 4}}]
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert site.homes["p_vlan"]["property"]["merged_into"] == "p_web", "merged, not asked: he answered on one of the two only"
    text = "\n".join(said)
    assert "1 to merge, 0 to decide" in text and "which holds 1 of your clicks" in text, "his marks are none of his clicks"


def test_more_merges_than_one_batch_holds_go_in_several(tmp_path):
    homes = [flat(f"p_{n}", source=f"s{n}") for n in range(7)]
    site, ctx, _ = world(homes, tmp_path)
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert len(live(site)) == 1
    sizes = [len(b.get("merges", [])) for b in site.ingests()]
    assert sizes == [4, 2, 0]


def test_nothing_to_merge_takes_no_lease(tmp_path):
    site, ctx, said = world(three()[1:], tmp_path)
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert site.writes == [] and "no home is stored twice" in "\n".join(said)


def test_a_refused_batch_is_said_and_the_rest_goes_on(tmp_path):
    # The site stores nothing of a batch it refuses. That is said; it is not the run failing: the questions still go, the
    # run ends as done and says what was not stored, and the lease is free.
    a = flat("p_a", street="Nieuwbouwlaan", number="1", box=None, type="house", epc_kwh=90)
    b = flat("p_b", street="Nieuwbouwlaan", number="1", box=None, type="house", epc_kwh=90, source="site-b")
    b["property"].update(price=700000)
    b["listings"][0].update(price=700000)
    site, ctx, said = world([*three(), a, b], tmp_path)
    site.refuse_merges = True
    assert main(["dedupe", "--apply"], ctx=ctx) == 1, "not everything it planned is stored"
    run = list(site.runs.values())[0]
    assert run["status"] == "done" and site.holder() is None
    assert len(live(site)) == 5 and "refused" in "\n".join(said)
    assert [c["reason"] for body in site.ingests() for c in body.get("candidates", [])] == ["same address, different facts"]
    assert "0 rows were homes already stored" in run["summary"] and "1 not stored" in run["summary"]


HELD = {"pair": 7, "his": "different", "reason": "you said these are two homes (pair 7). Only you can join them"}


def test_a_merge_his_answer_holds_is_said_and_the_run_goes_on(tmp_path):
    homes = [*three(), flat("p_x", street="Voorbeeldhof", number="23", box="02.03", lat=51.0310, lon=4.4621, source="site-e")]
    site, ctx, said = world(homes, tmp_path)
    site.hold[frozenset(("p_vlan", "p_web"))] = HELD
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    text = "\n".join(said)
    assert len(live(site)) == 3, "the merge he did not speak about is made; the one his answer holds is not"
    assert "held" in text and "Only you can join them" in text and "p_vlan" in text and "p_web" in text
    run = list(site.runs.values())[0]
    assert run["status"] == "done"
    assert "1 rows were homes already stored" in run["summary"] and "1 held by your answers" in run["summary"]
    assert not any(f"{x} is {y}" in run["summary"] for x, y in (("p_vlan", "p_web"), ("p_web", "p_vlan"))), "a merge that was not made is not named as made"


def test_a_batch_that_lost_a_race_to_his_answer_is_sent_again(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    site.again = 1
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    run = list(site.runs.values())[0]
    assert run["status"] == "done" and len(live(site)) == 2
    assert [path for path, _ in site.requests_of("POST")].count("/api/ingest") == 3, "the batch, the batch again, the end"


def test_a_batch_that_keeps_losing_is_said_and_the_run_still_ends_done(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    site.again = 99
    assert main(["dedupe", "--apply"], ctx=ctx) == 1
    run = list(site.runs.values())[0]
    assert run["status"] == "done" and site.holder() is None and len(live(site)) == 3
    assert "run dedupe again" in "\n".join(said)


def test_a_lost_lease_still_stops_the_run(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    site.status_for["/api/ingest"] = 409        # no `again`: another run holds the lease
    assert main(["dedupe", "--apply"], ctx=ctx) == 1
    assert "lease" in "\n".join(said) or "busy" in "\n".join(said)


def test_a_site_that_cannot_be_read_is_an_error_not_an_empty_site(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    site.status_for["/api/state"] = 500
    assert main(["dedupe", "--apply"], ctx=ctx) == 1
    assert site.writes == []


def test_a_question_is_reported_and_stored_but_never_merged(tmp_path):
    a = flat("p_a", street="Nieuwbouwlaan", number="1", box=None, type="house")
    b = flat("p_b", street="Nieuwbouwlaan", number="1", box=None, type="house", source="site-b")
    b["property"].update(price=700000)
    b["listings"][0].update(price=700000)
    site, ctx, said = world([a, b], tmp_path)
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert len(live(site)) == 2
    sent = [c for body in site.ingests() for c in body.get("candidates", [])]
    assert sent == [{"a": "p_a", "b": "p_b", "reason": "same address, different facts"}]
    assert "1 to decide" in "\n".join(said)


def test_a_first_load_of_11_rows_becomes_7_homes_and_his_clicks_stay_put(tmp_path):
    homes = []
    for r in LOAD["homes"]:
        l = listing(source=r["source"], source_id=r["id"], epc_ref=r["epc_refs"][0] if r["epc_refs"] else None, epc_kwh=119,
                    **{k: r[k] for k in ("postcode", "street", "number", "box")})
        homes.append(home(home_id=r["id"], listings=[l], **{k: r[k] for k in ("postcode", "street", "number", "box", "lat", "lon",
                                                                         "type", "bedrooms", "living_m2", "price", "first_seen")}))
    site, ctx, _ = world(homes, tmp_path)
    n = 0
    for r in LOAD["homes"]:
        for _ in range(r["clicks"]):
            n += 1
            site.actions.append({"id": n, "at": n, "kind": "react", "property_id": r["id"], "data": {}})
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert len(live(site)) == 7
    clicked = {r["id"] for r in LOAD["homes"] if r["clicks"]}
    assert clicked <= set(live(site)), "every home he answered on is still the home"
    assert main(["dedupe", "--apply"], ctx=ctx) == 0 and len(live(site)) == 7, "a second pass finds nothing"


def test_a_batch_whose_answer_is_lost_is_sent_again_and_the_run_ends_done(tmp_path):
    # The site stored the merges and took longer to say so than the run waits.
    site, ctx, said = world(three(), tmp_path)
    site.lose_answers = 2
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    run = list(site.runs.values())[0]
    assert run["status"] == "done" and len(live(site)) == 2
    assert [len(b.get("merges", [])) for b in site.ingests()] == [1, 1, 1, 0], "the same batch three times, then the end"


def test_a_site_that_never_answers_fails_the_run_and_says_it_did_not_answer(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    site.lose_answers = 99
    assert main(["dedupe", "--apply"], ctx=ctx) == 1
    text = "\n".join(said)
    assert "did not answer" in text and "refused" not in text
    assert "may be stored" in text, "an answer that was lost is not a batch that was lost"


def test_the_time_to_wait_for_the_site_can_be_set(monkeypatch):
    assert Site.from_env({"HOUSE_SITE": "https://site.test"})._client.timeout.read == 30
    assert Site.from_env({"HOUSE_SITE": "https://site.test", "HOUSE_SITE_TIMEOUT": "120"})._client.timeout.read == 120


def test_a_pair_he_called_different_is_never_merged_and_never_asked_again(tmp_path):
    site, ctx, said = world(three(), tmp_path)
    site.candidates = [{"a": "p_vlan", "b": "p_web", "reason": "same address", "decided": "different"}]
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert len(live(site)) == 3 and site.writes == []


def test_a_question_and_a_merge_in_one_pass_both_land(tmp_path):
    # A question that names a row merged in the same pass would be refused.
    a = flat("p_a", street="Kladstraat", number="42", box=None, type="house")
    b = flat("p_b", street="Kladstraat", number="42", box=None, type="house", source="site-b")
    d = flat("p_d", street=None, number=None, box=None, type="house", price=520000, source="site-c")    # 10 % dearer: unsure
    site, ctx, said = world([a, b, d], tmp_path)
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    run = list(site.runs.values())[0]
    assert run["status"] == "done"
    stays = live(site)
    sent = [c for body in site.ingests() for c in body.get("candidates", [])]
    assert len(stays) == 2 and len(sent) == 1 and {sent[0]["a"], sent[0]["b"]} == set(stays), "the question names the two homes that are left"


def test_only_the_pairs_the_site_does_not_hold_are_sent_at_most_40_a_batch(tmp_path, monkeypatch):
    # A pair already stored is a question that stands; 45 in one batch would be refused as too large past 50.
    homes = [flat(f"p_{i:03d}", street="Teststraat", number=str(i), box=None, type="house") for i in range(1, 91)]
    site, ctx, said = world(homes, tmp_path)
    pairs = [(f"p_{i:03d}", f"p_{i + 1:03d}") for i in range(1, 90, 2)]
    site.candidates = [{"a": a, "b": b, "reason": "stored", "decided": None} for a, b in pairs[:3]]
    monkeypatch.setattr(dedupe, "plan", lambda homes, clicks, first, decided: Plan(
        [], [Candidate(a, b, "same place and facts") for a, b in pairs]))

    assert main(["dedupe", "--apply"], ctx=ctx) == 0

    assert [len(b["candidates"]) for b in site.ingests() if b.get("candidates")] == [40, 2]


# ---------------------------------------------------------------- questions the rules settle

def held(a="p_a", b="p_b", reason="same address, no box", **over):
    return {"a": a, "b": b, "reason": reason, "decided": None, "settled": None, "his": False, **over}


def at_26(home_id, kwh, source="site-a", slot=0):
    """A flat at Modelstraat 26 whose ad names no box, as some sites never do; the load
    put a second one in the next slot and asked about the pair."""
    h = flat(home_id, box=None, epc_kwh=kwh, source=source)
    h["property"]["address_slot"] = slot
    return h


def settled(site):
    return [r for body in site.ingests() for r in body.get("settled", [])]


def test_a_question_a_hard_fact_now_answers_leaves_his_stack(tmp_path):
    site, ctx, said = world([at_26("p_a", 152), at_26("p_b", 420, "site-b", slot=1)], tmp_path)
    site.candidates = [held()]
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert settled(site) == [{"a": "p_a", "b": "p_b", "rule": "another energy use"}]
    assert site.candidates[0]["settled"] == "another energy use" and len(live(site)) == 2
    assert "1 settled as two homes" in "\n".join(said)


def test_a_question_the_rules_settled_once_and_leave_open_now_is_his_again(tmp_path):
    site, ctx, said = world([at_26("p_a", 152), at_26("p_b", 152, "site-b", slot=1)], tmp_path)
    site.candidates = [held(settled="another energy use")]
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert settled(site) == [{"a": "p_a", "b": "p_b", "rule": None}] and site.candidates[0]["settled"] is None


def test_a_question_settled_as_it_was_is_not_sent_again(tmp_path):
    site, ctx, said = world([at_26("p_a", 152), at_26("p_b", 420, "site-b", slot=1)], tmp_path)
    site.candidates = [held(settled="another energy use")]
    assert main(["dedupe", "--apply"], ctx=ctx) == 0
    assert site.writes == []


@pytest.mark.parametrize("over", [dict(his=True), dict(decided="same"), dict(decided="different")])
def test_a_question_he_said_anything_about_is_never_settled_by_the_rules(tmp_path, over):
    site, ctx, said = world([at_26("p_a", 152), at_26("p_b", 420, "site-b", slot=1)], tmp_path)
    site.candidates = [held(**over)]
    main(["dedupe", "--apply"], ctx=ctx)
    assert settled(site) == []


def test_a_question_of_the_register_is_never_settled_by_the_rules(tmp_path):
    # Two spellings the register gives one address: the rules see two addresses, and that is the question.
    a = flat("p_a", street="Modelstraat", number="26", box="0504", epc_kwh=152)
    b = flat("p_b", street="Modelstraat", number="28", box="0504", epc_kwh=420, source="site-b")
    site, ctx, said = world([a, b], tmp_path)
    site.candidates = [held(reason="same register address")]
    main(["dedupe", "--apply"], ctx=ctx)
    assert settled(site) == []


def test_without_apply_what_would_be_settled_is_said_and_nothing_is_sent(tmp_path):
    site, ctx, said = world([at_26("p_a", 152), at_26("p_b", 420, "site-b", slot=1)], tmp_path)
    site.candidates = [held()]
    assert main(["dedupe"], ctx=ctx) == 0
    assert site.writes == [] and "1 settled as two homes" in "\n".join(said)
