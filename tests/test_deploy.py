"""What it takes to run the site and the run on a machine of one's own (deploy/, docs/deploy.md). Whether it works there is seen on GitHub's Linux machines
(.github/workflows/linux.yml). Here: that the page, the containers and that workflow say the same, and that a run is started as it should."""

import fnmatch
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DEPLOY = ROOT / "deploy"
sys.path.insert(0, str(DEPLOY))
import steps  # noqa: E402

from house import here, run  # noqa: E402


def public(name: str) -> Path:
    """A file of this repository."""
    return ROOT / name


PAGE = steps.PAGE.read_text(encoding="utf-8")
WORKFLOW = public(".github/workflows/linux.yml").read_text(encoding="utf-8")
read = lambda name: (DEPLOY / name).read_text(encoding="utf-8")      # noqa: E731


# ---------------------------------------------------------------- the page and what tries it

def test_every_step_that_the_workflow_takes_out_of_the_page_is_there(capsys):
    asked = re.findall(r'steps\.py ("[^"]+"|\w+)((?: (?:"[^"]+"|\d\.))+)', WORKFLOW)
    assert len(asked) >= 4
    for heading, wanted in asked:
        steps.main(heading.strip('"'), *(a or b for a, b in re.findall(r'"([^"]+)"|(\d\.)', wanted)))
        assert capsys.readouterr().out.strip()


def test_every_block_that_the_page_gives_to_be_typed_is_tried():
    headings = re.findall(r"^## (.+)$", PAGE, re.M)
    blocks = {(h, step, n) for h in headings for step, found in steps.steps(PAGE, h).items() for n, _ in enumerate(found, 1)}
    taken = set()
    for heading, wanted in re.findall(r'steps\.py ("[^"]+"|\w+)((?: (?:"[^"]+"|\d\.))+)', WORKFLOW):
        for a, b in re.findall(r'"([^"]+)"|(\d\.)', wanted):
            begins, _, nth = (a or b).partition("#")
            taken |= {k for k in blocks if k[0] == heading.strip('"') and k[1].startswith(begins) and (not nth or k[2] == int(nth))}
    assert len(blocks) == PAGE.count("\n```bash\n") and blocks == taken


def test_lines_that_are_pasted_at_once_write_nothing_when_the_first_one_fails(tmp_path):
    """The clone fails where there is one already. What follows it must not go into the folder that somebody happens to be in."""
    (tmp_path / "bin").mkdir()
    for name, does in (("git", "exit 128"), ("docker", f"touch {tmp_path}/started")):
        (tmp_path / "bin" / name).write_text(f"#!/bin/sh\n{does}\n")
        (tmp_path / "bin" / name).chmod(0o755)
    (tmp_path / ".env").write_text("SOMEBODY=else\nCOMPOSE_PROFILES=run\n")
    [typed] = steps.steps(PAGE, "With containers")["2. The site."]
    done = subprocess.run(["bash", "-c", typed], cwd=tmp_path, env={"PATH": f"{tmp_path / 'bin'}:/usr/bin:/bin"}, capture_output=True)
    assert done.returncode == 128 and not (tmp_path / "started").exists()
    assert (tmp_path / ".env").read_text() == "SOMEBODY=else\nCOMPOSE_PROFILES=run\n"
    assert not re.search(r"[^>]> \.env", PAGE), "and nowhere does a line put a new .env in the place of one that is there"


def test_the_page_names_nothing_that_is_not_there():
    """The recovery drill uses the host command tested in site/host/serve.test.mjs."""
    program = (ROOT / "site/host/commands.mjs").read_text(encoding="utf-8")
    known = set(re.findall(r"what === '(\w+)'", program))
    assert known == {"new", "local", "check", "copy", "restore"} and set(re.findall(r"serve\.mjs (\w+)", PAGE)) <= known
    for path in re.findall(r"\]\(\.\./(deploy/[^)#]+)\)", PAGE):
        assert (ROOT / path).exists(), path
    assert "node site/host/serve.mjs local" in PAGE and "does not say how to move a site" in PAGE and "site restore /tmp/backup.sqlite" in PAGE and "serve.mjs restore /path/to/backup.sqlite" in PAGE
    assert "**The copy lies on the same machine,**" in PAGE


def test_a_step_that_the_page_does_not_have_stops_the_workflow():
    with pytest.raises(SystemExit, match="there is no step 9"):
        steps.main("With containers", "9.")
    with pytest.raises(SystemExit, match="has no heading"):
        steps.main("Somewhere", "1.")


def test_preview_substitutes_validated_hostname_without_side_effects(capsys, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    steps.main("--preview", "Flat.Example.ORG")
    out = capsys.readouterr()
    assert out.err == ""
    assert "ADDRESS=flat.example.org" in out.out
    assert "https://flat.example.org" in out.out
    assert "homes.example.org" not in out.out
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("bad_args", [
    ("--preview",),
    ("--preview", "flat.example.org", "extra"),
    ("--preview", "localhost"),
    ("--preview", "bad;id.example.org"),
    ("--preview", "\u212aitchen.example.org"),
])
def test_preview_rejects_invalid_hostname_with_no_stdout(capsys, bad_args):
    with pytest.raises(SystemExit) as exc:
        steps.main(*bad_args)
    assert exc.value.code != 0
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize("raw, expected", [
    ("Homes.Example.org", "homes.example.org"),
    ("a.b", "a.b"),
    ("my-site-1.example.co.uk", "my-site-1.example.co.uk"),
    ("a" * 63 + ".example.org", "a" * 63 + ".example.org"),
])
def test_site_name_accepts_and_lowercases_valid_hostnames(raw, expected):
    assert steps.site_name(raw) == expected


def test_site_name_accepts_253_chars_and_rejects_254():
    valid = ".".join(["a" * 61] * 4 + ["ab123"])
    assert len(valid) == 253
    assert steps.site_name(valid) == valid
    too_long = valid + "a"
    assert len(too_long) == 254
    with pytest.raises(ValueError):
        steps.site_name(too_long)


@pytest.mark.parametrize("raw", [
    "",
    "localhost",
    "example",
    "https://homes.example.org",
    "http://homes.example.org",
    "homes.example.org:443",
    "homes.example.org/path",
    "homes.example.org/",
    "homes..example.org",
    ".homes.example.org",
    "homes.example.org.",
    "-homes.example.org",
    "homes-.example.org",
    "homes.-example.org",
    "homes.example-.org",
    "homes.example .org",
    "homes example.org",
    " homes.example.org",
    "homes.example.org\n",
    "homes;rm.example.org",
    "$(whoami).example.org",
    "`id`.example.org",
    "homes.example.org&&id",
    "hömes.example.org",
    "\u212aitchen.example.org",
    "a" * 64 + ".example.org",
    "homes." + "b" * 64 + ".org",
])
def test_site_name_rejects_invalid_hostnames(raw):
    with pytest.raises(ValueError):
        steps.site_name(raw)


# ---------------------------------------------------------------- the files among themselves

def test_the_site_is_not_given_what_pays_for_claude():
    """The run alone reads that file, and the container of the site has another folder of its own. The run in turn has no way into the site's."""
    compose = read("compose.yaml")
    site, run_ = compose[compose.index("\n  site:\n"):compose.index("\n  proxy:\n")], compose[compose.index("\n  run:\n"):compose.index("\nvolumes:\n")]
    assert "../data/run.env" in run_ and "env_file" not in site and "../" not in site
    assert 'volumes: ["site:/data"]' in site and "site:/data" not in run_


def test_claude_codes_packages_are_held_to_one_key():
    assert re.findall(r"\b[0-9A-F]{40}\b", read("Dockerfile")) == ["31DDDE24DDFAB679F42D7BD2BAA929FF1A7ECACE"]      # as https://code.claude.com/docs/en/setup has it


def test_no_image_can_hold_a_secret():
    """Each COPY names what it takes, all of it is in the repository, and the folder that Docker is handed holds no more than that."""
    taken = [source for line in re.findall(r"^COPY (?!--from)(.+)$", read("Dockerfile"), re.M) for source in line.split()[:-1]]
    let_in = re.findall(r"^!(.+)$", read("Dockerfile.dockerignore"), re.M)
    assert sorted(taken) == sorted(let_in)
    assert read("Dockerfile.dockerignore").splitlines()[1] == "*"
    held = subprocess.run(["git", "ls-files", "--", *taken], cwd=ROOT, capture_output=True, text=True).stdout.split()
    for source in taken:
        assert any(h == source or h.startswith(source + "/") for h in held), source
        assert not any(fnmatch.fnmatch(source, bad) for bad in (".", "data*", "out*", "config", ".claude", "deploy", "*.env"))


def test_no_container_runs_as_root_or_can_be_reached_but_the_proxy():
    users = re.findall(r"^(FROM|USER) (.+)$", read("Dockerfile"), re.M)
    last = {}
    for word, value in users:
        if word == "FROM":
            stage = value.split(" AS ")[1]
        last[stage] = value
    assert last == {"site": "node", "run": "node", "proxy": "1000:1000"}
    compose = read("compose.yaml")
    assert compose.count("    ports:") == 1 and compose.count("<<: *closed") == 3
    assert "ports:" in compose[compose.index("  proxy:\n"):compose.index("  run:\n")]


# ---------------------------------------------------------------- a run

CLAUDE = """#!{python}
import json, os, pathlib, sys
pathlib.Path({asked!r}).write_text(json.dumps([sys.argv, dict(os.environ)]))
{ends}
print(json.dumps({{"result": "all done", "total_cost_usd": 1.234}}))
"""
ENDED = {"id": "r_2", "phase": "ended", "status": "done", "summary": "My hunt: judged 2", "hunts": [], "homes": []}


@pytest.fixture
def machine(tmp_path):
    """run.py on a machine whose `claude` notes how it was started, and leaves the run as it is told to. `on`: the readers that are on there, whatever this checkout's settings say."""
    (tmp_path / "bin").mkdir()
    state, asked = tmp_path / "out/run/run.json", tmp_path / "asked.json"

    def once(ends: dict | None = ENDED, on: tuple = (), **more):
        file = tmp_path / "bin/claude"
        write = f"pathlib.Path({str(state)!r}).parent.mkdir(parents=True, exist_ok=True); pathlib.Path({str(state)!r}).write_text(json.dumps({ends!r}))" if ends else ""
        file.write_text(CLAUDE.format(python=sys.executable, asked=str(asked), ends=write), encoding="utf-8")
        file.chmod(file.stat().st_mode | stat.S_IXUSR)
        env = {"PATH": f"{tmp_path / 'bin'}:/usr/bin:/bin", "HOME": str(tmp_path), "HOUSE_OUT": str(tmp_path / "out"), "HOUSE_SITE": "http://localhost:1", "HOUSE_TOKEN": "t",
               "ANTHROPIC_API_KEY": "k", "UV_NO_SYNC": "1", "SOMEBODYS_SECRET": "s"} | more
        there = f"import runpy; from house import sources; sources.on = lambda: {on!r}; runpy.run_path({str(DEPLOY / 'run.py')!r}, run_name='__main__')"
        done = subprocess.run([sys.executable, "-c", there], cwd=ROOT, capture_output=True, text=True, env={k: v for k, v in env.items() if v})
        return done, json.loads(asked.read_text(encoding="utf-8")) if asked.exists() else None
    once.state, once.asked = state, asked
    return once


@pytest.mark.parametrize("on", ((), ("notaris",)))
def test_a_run_is_started_with_the_rights_of_one_on_ones_own_computer(machine, on):
    done, (words, env) = machine(on=on)
    assert ("It looks for no new ads" in done.stdout) is not bool(on)
    assert done.returncode == 0 and "The run has ended well. My hunt: judged 2. It took 1 min and $1.23 of models at list price." in done.stdout
    assert words[1:] == here.session(collect=bool(on))[1:] and {"Read(data/**)", "Edit(data/**)"} <= set(words), "and the folder of the site is closed to it"
    assert "--disallowedTools" in words[:-2] and words[-3] not in ("--disallowedTools", "Agent")
    assert env[run.SESSION] == "1" and env["HOUSE_TOKEN"] == "t" and env["ANTHROPIC_API_KEY"] == "k" and env["UV_NO_SYNC"] == "1"
    assert "SOMEBODYS_SECRET" not in env and "HOUSE_OUT" not in env


def test_a_run_that_ended_makes_room_for_the_next_and_one_cut_off_goes_on(machine):
    machine()
    done, _ = machine(ENDED | {"id": "r_3"})
    assert "A run begins" in done.stdout and (machine.state.parent / "runs/r_2.json").exists()
    machine.state.write_text(json.dumps(ENDED | {"phase": "judging"}), encoding="utf-8")
    assert "A run was cut off before, and goes on now." in machine()[0].stdout


def test_one_run_at_a_time_also_when_the_second_is_typed_by_hand(machine):
    """Both would go on with the same run, and pay for the same judges. The lock lies on out/, which two containers share."""
    with here.alone(ROOT):
        done, asked = machine()
    assert done.returncode == 1 and done.stderr.startswith("stopped: a run is under way") and asked is None
    assert machine()[0].returncode == 0


def test_what_went_wrong_is_said_and_the_exit_code_tells(machine):
    for ends, words in ((None, "stopped: the session ended before the run did. It said: all done"), (ENDED | {"status": "failed", "why": "the site did not answer"}, "stopped: the run failed: the site did not answer")):
        machine.state.unlink(missing_ok=True)
        done, _ = machine(ends)
        assert done.returncode == 1 and done.stderr.strip() == words


def test_what_is_missing_is_said_before_anything_starts(machine):
    for name, words in (("HOUSE_TOKEN", "there is no HOUSE_TOKEN"), ("ANTHROPIC_API_KEY", "Claude Code is not signed in")):
        done, asked = machine(**{name: ""})
        assert done.returncode == 1 and done.stderr.startswith(f"stopped: {words}") and asked is None
    done, asked = machine(ANTHROPIC_API_KEY="", CLAUDE_CODE_OAUTH_TOKEN="t")
    assert done.returncode == 0 and asked[1]["CLAUDE_CODE_OAUTH_TOKEN"] == "t"


@pytest.mark.skipif(sys.platform != "linux", reason="it needs GNU's date, which its container has")
def test_the_daily_run_says_when_the_next_one_is():
    env = os.environ | {"RUN_AT": "08:07", "TZ": "Europe/Brussels", "HOUSE_TOKEN": "t"}
    with subprocess.Popen(["sh", str(DEPLOY / "daily.sh")], stdout=subprocess.PIPE, text=True, env=env) as p:
        said = p.stdout.readline()
        p.kill()
    assert re.fullmatch(r"The next run is on \w+ \d+ \w+ at 08:07\.\n", said)
