"""The site as the run sees it: house/site.py. Every answer is an outcome, never a hidden exception."""

import json

import httpx
import pytest

from house import fetch, settings, site
from tests.hunt_seed import HUNT

RUN = {"id": "r_20261116T070000Z", "kind": "normal", "started": 1794812400000, "sha": "abc1234",
       "hunts": [{"hunt": HUNT, "judge_version": "0123456789ab"}]}


def client(handler, token="tok-secret", base="https://house.test"):
    seen = []

    def wrapped(request: httpx.Request):
        seen.append(request)
        return handler(request)

    return site.Site(base, token, transport=httpx.MockTransport(wrapped)), seen


def answer(status, body):
    return lambda request: httpx.Response(status, json=body)


def test_from_env_reads_the_base_and_the_token(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "FILE", tmp_path / "my.toml")
    s = site.Site.from_env({"HOUSE_SITE": "https://example.test/", "HOUSE_TOKEN": "t"})
    assert s.base == "https://example.test"
    nowhere = site.Site.from_env({})
    assert nowhere.base == "" and "config/my.toml" in str(nowhere.meta())
    settings.FILE.write_text('site = "https://house.example/"\n', encoding="utf-8")
    assert site.Site.from_env({}).base == "https://house.example"


def test_the_token_is_sent_as_a_bearer_and_never_shown():
    s, seen = client(answer(200, {"contract": 1}))
    s.meta()
    assert seen[0].headers["authorization"] == "Bearer tok-secret"
    assert seen[0].headers["user-agent"] == fetch.USER_AGENT
    assert "tok-secret" not in repr(s) and "tok-secret" not in str(vars(s))


def test_without_a_token_no_authorization_header_is_sent():
    s, seen = client(answer(200, {"contract": 1}), token=None)
    s.meta()
    assert "authorization" not in seen[0].headers


def test_start_sends_the_run_with_its_lease(monkeypatch):
    monkeypatch.setattr(site.settings, "read", lambda: site.settings.Settings())
    s, seen = client(answer(200, {"ok": True, "lease_until": 1, "calibrated": False, "last_done": None}))
    a = s.start(RUN, lease_minutes=45)
    assert a.ok and a.data["lease_until"] == 1
    assert seen[0].method == "POST" and seen[0].url.path == "/api/run/start"
    assert json.loads(seen[0].content) == {**RUN, "contract": 2, "lease_minutes": 45, "only_home": False}


def test_start_says_what_the_settings_say_of_the_buyer(monkeypatch):
    monkeypatch.setattr(site.settings, "read", lambda: site.settings.Settings(only_home=True))
    s, seen = client(answer(200, {"ok": True}))
    s.start(RUN, lease_minutes=45)
    assert json.loads(seen[0].content)["only_home"] is True


def test_another_runs_lease_is_its_own_outcome():
    s, _ = client(answer(409, {"error": "another run holds the lease", "run": {"id": "r_other", "lease_until": 5}}))
    a = s.start(RUN, lease_minutes=45)
    assert (a.outcome, a.status) == (site.BUSY, 409)
    assert a.detail == "another run holds the lease (r_other)"


def test_a_batch_that_lost_a_race_is_to_be_sent_again_and_is_not_a_lost_lease():
    s, _ = client(answer(409, {"error": "you answered about these ads while the batch was being stored; send the batch again", "again": True, "guard": "apart_in_one"}))
    a = s.ingest({"run": RUN, "merges": [{"from": "p_1", "into": "p_2"}]})
    assert (a.outcome, a.status) == (site.AGAIN, 409)
    assert "send the batch again" in a.detail


def test_what_his_answers_held_back_is_read_from_a_yes():
    held = [{"kind": "merge", "from": "p_1", "into": "p_2", "pair": 7, "his": "different", "reason": "you said these are two homes (pair 7). Only you can join them"}]
    s, _ = client(answer(200, {"ok": True, "counts": {}, "pushed": 0, "held": held}))
    assert s.ingest({"run": RUN, "merges": [{"from": "p_1", "into": "p_2"}]}).held == held
    s, _ = client(answer(200, {"ok": True, "counts": {}, "pushed": 0}))
    assert s.ingest({"run": RUN}).held == []
    s, _ = client(answer(400, {"error": "no"}))
    assert s.ingest({"run": RUN}).held == []
    s, _ = client(answer(409, {"error": "send the batch again", "again": True, "held": held}))
    assert s.ingest({"run": RUN}).held == [], "nothing of a batch that was not stored was held: it is judged again when it is sent again"


def test_a_refused_batch_keeps_the_sites_sentence():
    s, seen = client(answer(400, {"error": "verdict for p_1: fit lacks \"light\""}))
    a = s.ingest({"run": RUN, "verdicts": []})
    assert (a.outcome, a.detail) == (site.REFUSED, 'verdict for p_1: fit lacks "light"')
    assert json.loads(seen[0].content)["contract"] == 2


@pytest.mark.parametrize("status,outcome", [(500, site.SERVER_ERROR), (503, site.SERVER_ERROR), (401, site.UNAUTHORIZED),
                                            (404, site.NOT_FOUND), (413, site.REFUSED), (418, site.HTTP_ERROR)])
def test_each_status_is_its_own_outcome(status, outcome):
    s, _ = client(lambda r: httpx.Response(status, text="<html>oops</html>"))
    a = s.meta()
    assert (a.outcome, a.status, a.ok) == (outcome, status, False)
    assert str(status) in a.detail


def test_a_dead_connection_is_an_outcome_too():
    def dead(request):
        raise httpx.ConnectError("connection refused")

    s, _ = client(dead)
    a = s.meta()
    assert (a.outcome, a.status) == (site.CONNECTION_ERROR, None)
    assert "connection refused" in a.detail


def test_an_answer_that_is_not_json_is_not_ok():
    s, _ = client(lambda r: httpx.Response(200, text="<html>a login page</html>"))
    a = s.meta()
    assert a.outcome == site.HTTP_ERROR and "not JSON" in a.detail


def test_properties_reads_every_page():
    pages = {"": {"rows": [{"id": "p_1"}, {"id": "p_2"}], "next": "p_2"}, "p_2": {"rows": [{"id": "p_3"}], "next": None}}
    s, seen = client(lambda r: httpx.Response(200, json=pages[r.url.params.get("after", "")]))
    a = s.properties()
    assert a.ok and [r["id"] for r in a.data] == ["p_1", "p_2", "p_3"]
    assert [dict(r.url.params) for r in seen] == [{"kind": "properties"}, {"kind": "properties", "after": "p_2"}]


def test_a_page_that_fails_fails_the_whole_read():
    calls = iter([httpx.Response(200, json={"rows": [{"id": "p_1"}], "next": "p_1"}), httpx.Response(502, text="bad gateway")])
    s, _ = client(lambda r: next(calls))
    a = s.properties()
    assert a.outcome == site.SERVER_ERROR


def test_one_home_and_a_missing_one():
    s, seen = client(lambda r: httpx.Response(200, json={"property": {"id": "p_1"}}) if r.url.params["id"] == "p_1"
                     else httpx.Response(404, json={"error": "no such home"}))
    assert s.home("p_1", HUNT).data["property"]["id"] == "p_1"
    missing = s.home("p_9", HUNT)
    assert (missing.outcome, missing.detail) == (site.NOT_FOUND, "no such home")
    assert dict(seen[0].url.params) == {"kind": "home", "id": "p_1", "hunt": HUNT}


def test_finish_ends_the_run_with_its_status_and_summary():
    s, seen = client(answer(200, {"ok": True, "counts": {}, "pushed": 0}))
    assert s.finish(RUN, "done", "judged 2, 0 waiting, 0 failed", finished=1794812500000).ok
    body = json.loads(seen[0].content)
    assert body == {"contract": 2, "run": {**RUN, "status": "done", "finished": 1794812500000,
                                           "summary": "judged 2, 0 waiting, 0 failed"}}
    with pytest.raises(ValueError):
        s.finish(RUN, "running", "", finished=1)
