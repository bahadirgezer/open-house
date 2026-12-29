"""`house try` (house/try_home.py): an example home through every step with a run's own functions, on answers that agents once gave (tests/fixtures/try/).

A fixture has what each agent wrote on that home, in one real run, and the result that `bench/through.py` made of exactly these answers before the steps
moved to house/try_home.py and took the sun by the way of a real address (house/sun/step.py, maps.py, sums.py). No model is asked here, and no service."""

import hashlib
import json
import os
import subprocess

import pytest

from bench import examples, places
from house import agents, judge, registers, run, try_home
from house.__main__ import main
from tests.tried import Claude, kept, left, out  # noqa: F401

HOMES = examples.homes()
LEFT_OUT = ("read_at", "of", "at", "seconds", "print")


def result(r: dict) -> dict:
    """Without what a clock says, with the home's id and the judge's input as the fixture has them, from before each ad had its form; the two who look at the photos at the
    same time end in either order."""
    doc = json.loads(r["input"])
    for ad in doc["listings"]:
        ad.pop("form", None)
    r = json.loads(json.dumps({**r, "input": hashlib.sha256(judge.canonical(doc).encode()).hexdigest()}).replace(r["home"], "HOME"))
    return {**still(r), "calls": sorted(still(r["calls"]), key=lambda c: c["who"])}


def still(x):
    if isinstance(x, dict):
        return {k: still(v) for k, v in x.items() if k not in LEFT_OUT}
    return [still(v) for v in x] if isinstance(x, list) else x


def tried(monkeypatch, name: str, *more: str) -> Claude:
    claude = Claude(kept(name)["answers"])
    monkeypatch.setattr(subprocess, "run", claude)
    assert main(["try", f"examples/{name}", *more]) == 0
    return claude


@pytest.mark.parametrize("name", ["02-honest-one", "15-quiet-one"])      # with a street and a final call; without a street, and near the line
def test_an_example_gives_what_it_gave_before(monkeypatch, out, name):
    claude = tried(monkeypatch, name)
    now, words = json.loads(left(out, name)), examples.hunt().guidance
    assert now.pop("look")["name"] == name
    assert now.pop("judge") == (judge.judge_version if now["near"] else judge.reading_version)(words)      # of the judges' files as they are here
    then = kept(name)["result"]
    if len(then["verdicts"]) == 2:
        first, last = then["verdicts"]
        second = {k: last["verdict"][k] for k in ("tier", "score", "why")}
        last["verdict"] = {**first["verdict"], "score": second["score"]}
        last["raw"] = {**last["verdict"], "second": second}
    assert result(now) == {**then, "calls": sorted(then["calls"], key=lambda c: c["who"])}


@pytest.mark.parametrize("name", [n for n, h in HOMES.items() if h.where["street"]])
def test_the_way_of_a_real_address_gives_a_made_up_street_the_same_sun(out, name):
    home = HOMES[name]
    row, was = try_home.sun(home, try_home.made_up(home)), places.sun(home)
    assert row["sides"] and {k: row[k] for k in was} == was


def test_a_made_up_register_knows_its_one_home():
    town = places.Town(HOMES["02-honest-one"])
    assert town.building("2800", "Wilgenveerstraat", "9", "304").outcome == registers.FOUND
    assert town.building("2800", "Wilgenveerstraat", "11", None).outcome == registers.NOT_FOUND


def test_the_official_maps_are_the_run_s_own(out):
    ctx = try_home.context(HOMES["02-honest-one"], try_home.OFFICIAL, out, print)
    assert (ctx.sun_get, ctx.building, ctx.site) == (run._ask_sun, run._building, None)


def test_a_photo_that_is_no_file_of_the_home_is_asked_of_nobody(out):
    assert try_home.camera(HOMES["02-honest-one"]).get("https://site-a.example/another.jpg").status_code == 404


def test_the_judges_of_a_try_stand_under_the_run_s_guard(tmp_path):
    """The settings in the folder that they are started in name the hook, and that hook, run as they say, lets a judge read its own window and nothing of the program."""
    base = try_home.Judging(HOMES["02-honest-one"], examples.hunt(), "", tmp_path, {}).base
    hooks = json.loads((base / ".claude" / "settings.json").read_text(encoding="utf-8"))["hooks"]["PreToolUse"]
    command = next(h["command"] for m in hooks if m["matcher"] == "*" for h in m["hooks"])

    def ends(tool: str, file: str, agent: str = "assessor") -> int:
        call = {"agent_type": agent, "tool_name": tool, "tool_input": {"file_path": str(base / file)}, "cwd": str(base)}
        return subprocess.run(command, shell=True, input=json.dumps(call), text=True, capture_output=True, env={"PATH": os.environ["PATH"], "CLAUDE_PROJECT_DIR": str(base)}).returncode
    assert ends("Read", "out/judge/h_examples/guidance.md") == 0 and ends("Write", "out/judge/h_examples/x/assess.json") == 0
    assert ends("Read", "house/run.py") == ends("Read", "../elsewhere.txt") == ends("Write", "house/run.py") == ends("Write", "out/judge/h_examples/x/final.json") == 2
    assert ends("Read", "out/photos/x/01.jpg", "assessor-reading") == 2 and ends("Bash", "") == 2


def test_a_home_that_is_not_there_is_said_and_starts_nothing(monkeypatch, out, capsys):
    assert main(["try", "examples/99-no-such"]) == 2 and main(["try", "elsewhere/02-honest-one"]) == 2
    assert "examples/02-honest-one" in capsys.readouterr().out


# ---------------------------------------------------------------- whose account

OTHERS = ("CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "HTTPS_PROXY", "ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "HOUSE_TOKEN")


def test_a_key_that_lies_there_reaches_no_agent_and_that_is_said(monkeypatch, out, capsys):
    for name in (agents.KEY, *OTHERS):
        monkeypatch.setenv(name, "made up")
    claude = tried(monkeypatch, "02-honest-one")
    assert len(claude.started) == 5 and all(set(env) <= set(agents.KEPT) for _, env in claude.started)
    said = capsys.readouterr().out
    assert "It is not used" in said and "billed to your API key" not in said and "made up" not in said


def test_a_key_that_is_to_be_used_reaches_every_agent_and_who_is_billed_is_said_first(monkeypatch, out, capsys):
    for name in (agents.KEY, *OTHERS):
        monkeypatch.setenv(name, "made up")
    at_start = []
    use = agents.use_key
    monkeypatch.setattr(agents, "use_key", lambda say: (use(say), at_start.append(capsys.readouterr().out)))
    claude = tried(monkeypatch, "02-honest-one", "--key")
    assert "billed to your API key" in at_start[0]
    assert [w for w, _ in claude.started][-2:] == ["assessor-reading", "final-call"] and len(claude.started) == 5
    assert all(env[agents.KEY] == "made up" and set(env) <= {*agents.KEPT, agents.KEY} for _, env in claude.started)


def test_a_key_that_is_asked_for_and_not_there_starts_nothing(monkeypatch, out, capsys):
    assert main(["try", "examples/02-honest-one", "--key"]) == 2 and "there is no ANTHROPIC_API_KEY" in capsys.readouterr().out
