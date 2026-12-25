"""A run that decides reads its homes several at a time: one after the other, a few thousand can take most of the ten minutes one command has."""
import threading
import time

import httpx
import pytest

from house import run
from house.site import Site
from tests.homes import home
from tests.test_run import World


class Slow:
    """Answers after a moment, and knows how many were asked for at the same time."""

    def __init__(self, answer, takes=0.01):
        self.answer, self.takes, self.lock = answer, takes, threading.Lock()
        self.asked, self.now, self.most = [], 0, 0

    def __call__(self, x):
        with self.lock:
            self.asked.append(x)
            self.now += 1
            self.most = max(self.most, self.now)
        try:
            time.sleep(self.takes)
            return self.answer(x)
        finally:
            with self.lock:
                self.now -= 1


IDS = [f"p_{n}" for n in range(40)]


def test_the_homes_come_in_order_each_read_once_and_several_at_a_time():
    read = Slow(lambda i: i.upper())
    with run.ahead(read, IDS) as ask:
        assert [ask(i) for i in IDS] == [i.upper() for i in IDS]
    assert sorted(read.asked) == sorted(IDS)
    assert 1 < read.most <= run.READ_AHEAD


def test_a_run_that_stops_early_has_read_no_more_than_the_few_ahead():
    read = Slow(lambda i: i)
    with run.ahead(read, IDS) as ask:
        for i in IDS[:3]:
            ask(i)
    assert len(read.asked) <= 3 + run.READ_AHEAD


def test_a_home_asked_for_out_of_turn_is_read_and_the_others_still_come():
    read = Slow(lambda i: i)
    with run.ahead(read, IDS) as ask:
        assert [ask(i) for i in ("p_30", "p_0", "another", "p_1", "p_30")] == ["p_30", "p_0", "another", "p_1", "p_30"]
        assert [ask(i) for i in IDS[2:]] == IDS[2:]


def test_what_goes_wrong_with_a_home_is_said_when_that_home_is_asked_for():
    def answer(i):
        if i == "p_2":
            raise httpx.ConnectError("no road")
        return i
    with run.ahead(Slow(answer), IDS) as ask:
        assert [ask("p_0"), ask("p_1")] == ["p_0", "p_1"]
        with pytest.raises(httpx.ConnectError):
            ask("p_2")
        assert ask("p_3") == "p_3"


def test_a_run_reads_the_homes_it_decides_on_so(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)     # a run keeps its state under out/
    w = World([home(f"p_{n:016x}") for n in range(24)])
    seen = Slow(w.site.handle)

    def handle(request):
        return seen(request) if request.url.params.get("kind") == "home" else w.site.handle(request)
    monkeypatch.setattr(w.site, "transport", lambda: httpx.MockTransport(handle))
    code, said = w.call(["start", "--budget", "24"])
    assert code == 0, said
    assert sorted(r.url.params["id"] for r in seen.asked) == sorted(w.site.homes)
    assert 1 < seen.most <= run.READ_AHEAD
