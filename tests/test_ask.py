"""house/ask.py, with a stand-in for Claude Code and one for the chat interface."""

import os
import subprocess

from house import agents, ask


def test_claude_gets_only_the_variables_of_an_agent(monkeypatch):
    for name in (agents.KEY, "UNRELATED_SECRET", "CLAUDE_CONFIG_DIR"):
        monkeypatch.setenv(name, "made up")

    def started(command, **how):
        names = set(how.get("env", os.environ))
        assert names == set(agents.KEPT).intersection(os.environ)
        return subprocess.CompletedProcess(command, 0, '{"result": "yes"}')

    monkeypatch.setattr(subprocess, "run", started)
    assert ask.model().ask("A flat?").words == "yes"


def test_claude_too_can_run_out_of_room_after_the_score(monkeypatch):
    cut = '{"result": "**Maybe, 60.** The ho", "stop_reason": "max_tokens", "total_cost_usd": 0.03}'
    monkeypatch.setattr(subprocess, "run", lambda command, **how: subprocess.CompletedProcess(command, 0, cut))
    said = ask.model().ask("A flat?")
    assert not said.words and "cut off" in said.fault and said.dollars == 0.03


def test_only_the_key_named_for_the_service_goes_to_it(monkeypatch):
    monkeypatch.setenv(agents.KEY, "another")
    monkeypatch.setenv("ITS_KEY", "made up")
    keys = []

    def sent(url, key, body, until):
        keys.append(key)
        return 200, {}, b'{"choices": [{"message": {"content": "yes"}}]}'

    monkeypatch.setattr(ask, "post", sent)
    for name in (None, "ITS_KEY"):
        ask.model("m", api="https://model.test", key_from=name).ask("A flat?")
    assert keys == ["", "made up"]
