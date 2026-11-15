import sys

import httpx
import pytest

from house import fetch
from house.fetch import DirectTransport, transport_from_env


def direct():
    # Local servers only: keep any proxy set in this machine's environment out of the way.
    return DirectTransport(trust_env=False)


# ---------------------------------------------------------------- direct

def test_direct_ok_returns_the_html(origin):
    r = direct().fetch(origin + "/listing")
    assert (r.outcome, r.status, r.transport) == (fetch.OK, 200, "direct")
    assert "MK40A" in r.html


def test_cloudflare_challenge_is_a_challenge(origin):
    r = direct().fetch(origin + "/challenge")
    assert r.outcome == fetch.CHALLENGE and not r.ok
    assert "cloudflare" in r.detail.lower()


def test_datadome_captcha_is_a_challenge(origin):
    assert direct().fetch(origin + "/datadome").outcome == fetch.CHALLENGE


def test_401_is_unauthorized(origin):
    assert direct().fetch(origin + "/login").outcome == fetch.UNAUTHORIZED


def test_plain_403_is_forbidden_not_a_challenge(origin):
    assert direct().fetch(origin + "/forbidden").outcome == fetch.FORBIDDEN


def test_404_is_an_http_error(origin):
    r = direct().fetch(origin + "/nope")
    assert (r.outcome, r.status) == (fetch.HTTP_ERROR, 404)


def test_nothing_listening_is_a_connection_error(closed_port):
    r = direct().fetch(f"http://127.0.0.1:{closed_port}/")
    assert r.outcome == fetch.CONNECTION_ERROR and r.status is None


def test_environment_proxy_refusing_the_tunnel_is_egress_blocked(refusing_egress, monkeypatch):
    # What a cloud sandbox does for a host its network policy does not allow.
    for k in ("HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy", "NO_PROXY", "no_proxy",
              "https_proxy"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("HTTPS_PROXY", refusing_egress)
    r = DirectTransport().fetch("https://www.site-a.invalid/")
    assert r.outcome == fetch.EGRESS_BLOCKED
    assert "403" in r.detail


# ---------------------------------------------------------------- configuration

def test_default_transport_is_direct():
    assert isinstance(transport_from_env({}), DirectTransport)


def test_unknown_transport_is_a_config_error():
    with pytest.raises(fetch.ConfigError, match="tor"):
        transport_from_env({"HOUSE_TRANSPORT": "tor"})


def test_a_way_that_is_not_there_is_said_and_no_other_is_taken(monkeypatch):
    monkeypatch.setitem(sys.modules, "house.transports", None)      # as in a tree that has the direct way alone
    with pytest.raises(fetch.ConfigError, match="HOUSE_TRANSPORT=other asks for a way to fetch that this program does not have"):
        transport_from_env({"HOUSE_TRANSPORT": "other"})
    assert isinstance(transport_from_env({"HOUSE_TRANSPORT": "direct"}), DirectTransport)


# ---------------------------------------------------------------- a question to a public service

def test_a_question_that_got_no_answer_at_all_is_asked_once_more():
    # A reset can interrupt a lookup even when the service can answer on a fresh connection.
    tries = []

    def cut_once():
        tries.append(1)
        if len(tries) == 1:
            raise httpx.ConnectError("[Errno 104] Connection reset by peer")
        return httpx.Response(200, json={"result": []})
    assert fetch.once_more(cut_once).json() == {"result": []} and len(tries) == 2


def test_a_question_is_asked_twice_at_most_and_an_answer_never_again():
    tries = []

    def hangs():
        tries.append(1)
        raise httpx.ReadTimeout("timed out")
    with pytest.raises(httpx.ReadTimeout):
        fetch.once_more(hangs)
    assert len(tries) == 2
    tries.clear()

    def busy():
        tries.append(1)
        return httpx.Response(503)
    assert fetch.once_more(busy).status_code == 503 and len(tries) == 1
