"""The site on this computer in use (house/here.py): started, stopped, filled with the example, and searched by a run. In the place of `wrangler dev` stands the Worker
itself on an empty database (tests/local_site.mjs), so the example goes through the site's real forms. Claude Code is a stand-in: the run itself was tried by hand."""

import json
import os
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from bench import example_collect, examples
from house import daily, doctor, here, hunts, load, run, settings, setup
from house.__main__ import main
from tests.test_setup import copy, program  # noqa: F401

START, ON = here.start, here.sources.on        # as they are before a fixture puts others in their place
WHOLE = "exec node --import {root}/site/worker/lib/text-modules.mjs {root}/tests/local_site.mjs \"$@\"\n".format(root=shlex.quote(str(setup.ROOT)))
TABLES = """case "$*" in *execute*) echo '[{"results": []}]'; exit 0;; *migrations*) exit 0;; esac\n"""


@pytest.fixture
def one(copy, monkeypatch):  # noqa: F811
    """A local site that was made and started, by the command itself. It is stopped when the test ends."""
    monkeypatch.setattr(here, "start", START)
    monkeypatch.setattr(here.sources, "on", ON)
    monkeypatch.setattr(settings, "FILE", copy / setup.MINE)
    program(copy, TABLES + WHOLE)
    yield copy
    if (copy / setup.LOCAL / setup.HELD).exists():
        here.stop(copy)


def unused():
    """A port that nobody has. The system hands out another one each time, so tests that run at the same time don't take each other's."""
    with socket.socket() as s:
        s.bind(("localhost", 0))
        return s.getsockname()[1]


def typed(root, **how):
    said, port = [], how.pop("port") if "port" in how else unused()      # None: it keeps the one that it has
    code = setup.cmd_setup(True, port, root=root, say=said.append, **how)
    return code, "\n".join(said)


def site(root, *args):
    said = []
    return here.cmd_site(*args, root=root, say=said.append), "\n".join(said)


def looked(root):
    said = []
    return doctor.cmd_doctor(True, False, root=root, say=said.append, outside=False), "\n".join(said)


def asked(root, ask):
    return (root / "asked.txt").read_text(encoding="utf-8").count(ask)


def test_one_command_makes_the_site_and_starts_it_and_a_second_time_does_no_harm(one):
    code, said = typed(one)
    h = here.here(one)
    assert code == 0 and "The site is made" in said and h.base in said and h.held["SITE_PASSWORD"] in said and said.count("uv run") == 1, said
    pid = here.started(h)
    assert here.ours(h) and os.getsid(pid) == pid, "a program of its own, that ends with nobody's terminal"
    assert site(one)[1].startswith("The site runs already") and here.started(h) == pid
    code, said = typed(one, port=None)
    assert code == 0 and "was there already" in said and here.ours(h) and here.started(h) != pid and here.here(one).base == h.base
    code, said = site(one, True)
    assert code == 0 and "stopped" in said and not here.taken(h.port) and here.started(h) is None
    assert site(one, True)[1].startswith("The site did not run")
    code, said = site(one)
    assert code == 0 and said.startswith("The site runs now") and h.held["SITE_PASSWORD"] in said and here.ours(h)


def test_a_port_that_another_program_has_is_left_to_it(one, monkeypatch):
    with socket.create_server(("127.0.0.1", 0)) as other:
        port = other.getsockname()[1]
        code, said = typed(one, port=port)
        assert code == 1 and f"another program answers at http://localhost:{port}" in said and "--port" in said and "dev --local" not in (one / "asked.txt").read_text(encoding="utf-8")
        monkeypatch.setattr(setup, "PORT", port)
        (one / setup.LOCAL / setup.CONFIG).unlink()
        (one / setup.LOCAL / setup.HELD).unlink()
        code, said = typed(one, port=None)
        assert code == 0 and here.here(one).port != port, "a new site takes the next free one by itself"


def test_another_program_at_its_port_is_shown_no_token(ready):
    """Whoever listens there once the site is stopped could answer yes to anything, and would have the key to every home."""
    assert "/api lets the run in with it" in looked(ready)[1], "the site that this command started is"
    here.stop(ready)
    h, seen = here.here(ready), []

    class Other(BaseHTTPRequestHandler):
        """It answers as the site does to somebody without the token, so that the doctor gets as far as the token."""
        def do_GET(self):
            seen.append(self.headers.get("Authorization"))
            code, body = {"/": (303, b""), "/login/": (200, b'<input name="password">')}.get(self.path, (200 if seen[-1] else 401, b'{"contract": 3}'))
            self.send_response(code)
            self.send_header("Location", "/login/")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    server = ThreadingHTTPServer(("localhost", h.port), Other)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        for code, said in (site(ready), ran(ready), typed(ready, port=None), typed(ready, port=None, down=True, yes=True), site(ready, True)):
            assert code == 1 and f"answers at {h.base}" in said, said
        code, said = looked(ready)
        assert len(seen) == 3 and not any(seen), "the doctor asks it three things, and shows it nothing"
        assert code == 1 and "refuses a run without the token" in said and "did not start what answers there" in said, said
        assert typed(ready, port=here.free(h.port + 1))[0] == 0, "with a port of its own it goes on"
    finally:
        server.shutdown()
        server.server_close()


def test_a_site_that_ends_as_it_starts_says_why(one):
    program(one, TABLES + "echo no space left; exit 1\n")
    code, said = typed(one)
    assert code == 1 and "stopped as it was started" in said and said.endswith("no space left")
    program(one, TABLES + "sleep 30\n")
    with pytest.raises(setup.Stopped, match="does not answer"):
        here.start(one, wait=.5)
    here.stop(one)


def test_a_number_that_another_program_has_by_now_is_not_stopped(one):
    typed(one)
    h, pid = here.here(one), here.started(here.here(one))
    here.stop(one)
    (h.at / here.PID).write_text(str(os.getpid()), encoding="utf-8")
    assert here.started(h) is None and here.stop(one) is False and pid != os.getpid()


# ---------------------------------------------------------------- the example

def test_the_example_goes_in_through_the_sites_own_forms(one):
    code, said = typed(one, example=True)
    assert code == 0 and "Lena and Tom" in said and "No judge has seen the two yet" in said and "\n    uv run python -m house run" in said, said
    api, theirs, boxes = here.here(one).api(), examples.hunt(), examples.filter_boxes()
    [h] = hunts.read(api)
    assert h.scope == {"types": ["house", "apartment"], "postcodes": sorted(boxes["towns"]), "price_min": None, "price_max": boxes["price_max"], "bedrooms_min": boxes["bedrooms_min"]}
    assert (h.scope_version, h.places_version, h.guidance_version) == (1, 1, 1) and h.guidance.strip() == theirs.guidance.strip()
    assert [(p.name, p.limit_km, [q[:3] for q in p.points]) for p in h.places] == [(p.name, p.limit_km, [q[:3] for q in p.points]) for p in theirs.places]
    rows = api.listings().data
    assert len(rows) == len(api.properties().data) == len(example_collect.NAMES) == 2
    # Typed again it changes nothing: the site makes a new version of each thing that is saved.
    words, waits = here.example(one)
    [again] = hunts.read(api)
    assert waits and (again.scope_version, again.places_version, again.guidance_version) == (1, 1, 1) and api.listings().data == rows


def test_cut_off_halfway_the_example_is_made_whole(one):
    typed(one)
    h = here.here(one)
    [bare] = hunts.read(h.api())
    here.Person(h).wishes(bare, examples.hunt().guidance)
    here.example(one)
    [whole] = hunts.read(h.api())
    assert whole.guidance_version == 1 and whole.scope and len(whole.places) == 2


@pytest.mark.parametrize("own", ["search", "wishes"])
def test_a_search_of_ones_own_is_never_written_over(one, own):
    typed(one)
    h = here.here(one)
    [bare] = hunts.read(h.api())
    person = here.Person(h)
    if own == "search":
        person.search(bare, {"types": ["house"], "postcodes": ["2800"], "price_max": 500000, "bedrooms_min": 3}, None)
    else:
        person.wishes(bare, "A garden.")
    before = h.api().hunts().data
    with pytest.raises(setup.Stopped, match=f"this site has .*{own} of its own, and the example is not put over it"):
        here.example(one)
    assert h.api().hunts().data == before and h.api().properties().data == []


def test_what_the_site_refuses_is_said_in_its_words(one):
    typed(one)
    h = here.here(one)
    [bare] = hunts.read(h.api())
    with pytest.raises(setup.Stopped, match="did not take the search: Keep at least one postcode"):
        here.Person(h).search(bare, {"types": ["house"], "postcodes": [], "price_max": 500000, "bedrooms_min": 3}, None)
    here.Person(h).wishes(bare, "A garden.")
    with pytest.raises(setup.Stopped, match="did not take the wishes"):
        here.Person(h).wishes(bare, "No garden.")      # made over a version that is not the last one
    with pytest.raises(setup.Stopped, match="does not take its own password"):
        here.Person(h._replace(held={**h.held, "SITE_PASSWORD": "another"}))


def test_the_photos_of_the_example_stand_where_a_browser_finds_them(tmp_path):
    out = tmp_path / "out"
    ads = json.loads(example_collect.write(example_collect.NAMES, out).read_text(encoding="utf-8"))["listings"]
    for name, ad in zip(example_collect.NAMES, ads, strict=True):
        assert ad["photos"] and all(u.startswith(f"{example_collect.PHOTOS}/{name}/") for u in ad["photos"])
        kept = json.loads((out / "photos" / load.new_home_id(f"{ad['source']}:{ad['source_id']}") / "photos.json").read_text(encoding="utf-8"))
        for url, file in zip(kept["urls"], kept["files"], strict=True):
            assert (tmp_path / file).read_bytes() == (examples.EXAMPLES / "photos" / name / url.rsplit("/", 1)[1]).read_bytes(), "the run has a copy, and fetches none"


# ---------------------------------------------------------------- a run

CLAUDE = f"""#!{sys.executable}
import json, os, sys, time
from pathlib import Path
run = Path("out/run/run.json")
with open("sessions.txt", "a") as f:
    f.write("one\\n")
Path("claude.json").write_text(json.dumps({{"args": sys.argv[1:], "env": dict(os.environ), "there": run.exists()}}))
ends = json.loads(Path("ends.json").read_text())
if "st" in ends:
    run.parent.mkdir(parents=True, exist_ok=True)
    run.write_text(json.dumps(ends["st"]))
time.sleep(ends.get("sleep", 0))
print(json.dumps(ends.get("said", {{"result": "done", "total_cost_usd": 0.55}})))
"""
ENDED = {"id": "r_2", "hunts": [], "homes": [], "phase": "ended", "status": "done", "ended_at": 1, "summary": "My hunt: judged 2", "why": None}


@pytest.fixture
def ready(one, monkeypatch):
    """The same with a stand-in for Claude Code. `ready.ends(...)`: how its next session ends."""
    typed(one)
    (one / "bin").mkdir()
    file = one / "bin" / "claude"
    file.write_text(CLAUDE, encoding="utf-8")
    file.chmod(0o755)
    monkeypatch.setenv("PATH", f"{one / 'bin'}:{os.environ['PATH']}")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    monkeypatch.setenv("CLAUDE_CODE_SOMETHING", "of the session that typed it")
    (one / "ends.json").write_text(json.dumps({"st": ENDED}), encoding="utf-8")
    return one


def ran(root, **ends):
    (root / "ends.json").write_text(json.dumps({"st": ENDED, **ends}), encoding="utf-8")
    said = []
    return here.cmd_run(root=root, say=said.append), "\n".join(said)


def test_a_run_is_started_as_the_guide_once_had_it_typed(ready):
    here.stop(ready)
    code, said = ran(ready)
    h, asked_ = here.here(ready), json.loads((ready / "claude.json").read_text(encoding="utf-8"))
    assert code == 0 and "The site did not run, and is started." in said and "judged 2. It took 1 min and $0.55 of models at list price" in said and h.base in said
    assert asked_["args"][:2] == ["-p", "Read ROUTINE.md in this folder and follow it exactly, but leave --collect out of its first step."]
    assert ["claude", *asked_["args"]] == here.session(collect=False) and setup.MODEL in asked_["args"] and asked_["env"][run.SESSION]
    assert (asked_["env"]["HOUSE_SITE"], asked_["env"]["HOUSE_TOKEN"]) == (h.base, h.held["INGEST_TOKEN"])
    assert not {"ANTHROPIC_API_KEY", "CLAUDE_CODE_SOMETHING"} & set(asked_["env"]), "nobody's key and no other session's settings"
    assert h.held["INGEST_TOKEN"] not in said


def test_its_session_may_type_what_the_routine_and_next_give_it_and_no_more():
    """A run stops halfway for one command too few, and reads strangers' ads with rights that it does not need for one too many."""
    steps = [("start",), ("gather",), ("screen",), ("photos", (("h_1", "p_1"), ("h_1", "p_2"))), ("verdicts",), ("compared",), ("finish",), ("fail", 'the site said "no" to $HOME and `x`'), *((name,) for name in run.UPKEEP)]
    printed = [run.instruction(None, None, step) for step in steps]
    assert all(line.startswith(f"run: {run.HOUSE} ") for line in printed)
    asked = re.findall(rf"{re.escape(run.HOUSE)} ([^`\n]+)", (setup.ROOT / "ROUTINE.md").read_text(encoding="utf-8"))
    assert len(asked) >= 3
    for line in [*(p.removeprefix(f"run: {run.HOUSE} ") for p in printed), *asked, "next"]:
        assert run.may_type(shlex.split(line)), line
    names = {typed.split()[0] for typed in run.TYPED}
    told = "\n".join(f.read_text(encoding="utf-8") for f in (setup.ROOT / "house").rglob("*.py") if f.name not in ("here.py", "daily.py", "evals.py"))
    assert set(re.findall(r"\{(?:run\.)?HOUSE\} ([a-z]+)", told)) | set(run.UPKEEP) == names, "every command that a step of a run tells the session to type, and none that nobody tells it"
    for other in ("", "site", "run", "setup --local --take-down --yes", "daily --at 8:00", "doctor", "collect --config x --out out/local/.dev.vars", "start --budget 1000", "photos", "verdict h_1 p_1 --stage final --file x", "place --apply"):
        assert not run.may_type(other.split()), other


def test_its_rights_are_that_list_and_the_folders_of_the_answers():
    args = here.session(collect=True)
    may, never = args[args.index("--allowedTools") + 1:args.index("--disallowedTools")], args[args.index("--disallowedTools") + 1:]
    assert [rule for rule in may if rule.startswith("Bash")] == [f"Bash({run.HOUSE} {typed})" for typed in run.TYPED]
    assert [rule for rule in may if rule.startswith("Edit")] == ["Edit(out/judge/**)", "Edit(out/rooms/**)"]
    assert {f"{tool}({at})" for tool in ("Read", "Edit") for at in ("out/local/**", "out/setup/**", "data/**")} <= set(never) and "Edit(out/run/**)" in never
    closed = [rule[rule.index("(") + 1:-1] for rule in never]
    assert all(at.endswith("/**") and not f"{answers}/".startswith(at.removesuffix("**")) for at in closed for answers in ("out/judge", "out/rooms")), "a rule for out/* would hold for the answers too"


def test_in_its_session_the_program_itself_refuses_every_other_command(monkeypatch, capsys, tmp_path):
    """In a folder that somebody trusts, the repository's own settings allow Claude Code every command of the program."""
    monkeypatch.delenv("HOUSE_SITE", raising=False)
    monkeypatch.setattr(here, "cmd_site", lambda *a: 0)
    assert main(["site"]) == 0
    monkeypatch.setenv(run.SESSION, "1")
    for words in (["site"], ["start", "--budget", "1000"]):
        assert main(words) == 2 and "house: refused" in capsys.readouterr().err
    main(["next"])
    assert "refused" not in capsys.readouterr().err
    run._spawn([sys.executable, "-c", f"import os; print('told:', os.environ.get({run.SESSION!r}))"], tmp_path / "log")      # as `gather` starts the program's own `collect`
    until = time.monotonic() + 20
    while "told:" not in (said := (tmp_path / "log").read_text(encoding="utf-8")) and time.monotonic() < until:
        time.sleep(.05)
    assert said.strip() == "told: None"


def test_its_lines_come_while_it_goes_on(ready):
    """Into a pipe too: an agent that typed it sees that something happens."""
    (ready / "ends.json").write_text(json.dumps({"st": ENDED, "sleep": 3}), encoding="utf-8")
    typed_ = [sys.executable, "-c", "import sys; from pathlib import Path; from house import here; sys.exit(here.cmd_run(Path(sys.argv[1])))", str(ready)]
    with subprocess.Popen(typed_, cwd=setup.ROOT, stdout=subprocess.PIPE, text=True) as p:
        first = p.stdout.readline()
        if first == "The site did not run, and is started.\n":
            first = p.stdout.readline()
        assert first.startswith("A run begins") and p.poll() is None
        assert "The run has ended well" in p.stdout.read()


def test_with_a_reader_on_it_collects_first(ready, monkeypatch):
    name = next(iter(here.sources.NAMES), "site-a")
    monkeypatch.setattr(here.sources, "SOURCES", {name: None})
    (ready / setup.MINE).write_text(f'on = ["{name}"]\ncontact = "me@example.com"\n', encoding="utf-8")
    code, said = ran(ready)
    assert code == 0 and f"It reads {name} first" in said
    assert json.loads((ready / "claude.json").read_text(encoding="utf-8"))["args"][1] == "Read ROUTINE.md in this folder and follow it exactly."
    (ready / setup.MINE).write_text('on = ["nosuch"]\ncontact = "me@example.com"\n', encoding="utf-8")
    code, said = ran(ready)
    assert code == 1 and "no reader called nosuch" in said


def test_a_second_run_right_after_the_first_is_a_new_one(ready):
    code, said = ran(ready)
    assert code == 0, said
    st = {**ENDED, "id": "r_1", "ended_at": int(time.time() * 1000)}
    ctx = run.Ctx(ready / "out", None, ready)
    (ready / "out" / "run" / "run.json").write_text(json.dumps(st), encoding="utf-8")
    assert run.expected(ctx, run.load(ctx)) == ("done",), "for half an hour the program takes it for the run of now"
    assert ran(ready)[0] == 0
    assert not json.loads((ready / "claude.json").read_text(encoding="utf-8"))["there"] and json.loads((ready / "out" / "run" / "runs" / "r_1.json").read_text(encoding="utf-8"))["id"] == "r_1"


def test_a_run_that_did_not_end_says_so_and_is_taken_up_again(ready):
    going = {**ENDED, "phase": "running", "status": None}
    code, said = ran(ready, st=going, said={"is_error": True, "result": "Not logged in"})
    assert code == 1 and "the session ended before the run did. It said: Not logged in" in said and "goes on where it was" in said
    code, said = ran(ready, st=going, said={"result": "words of an ad"})
    assert code == 1 and "A run was cut off before, and goes on now." in said and "words of an ad" not in said
    assert "words of an ad" in (ready / setup.LOCAL / here.RUN_LOG).read_text(encoding="utf-8")
    assert json.loads((ready / "claude.json").read_text(encoding="utf-8"))["there"]
    code, said = ran(ready, st={**ENDED, "status": "failed", "why": "the site refused it"})
    assert code == 1 and "the run failed: the site refused it" in said


def sessions(root):
    return (root / "sessions.txt").read_text(encoding="utf-8").count("one")


@pytest.mark.parametrize("meanwhile, told, code", [("nothing", "judged 2", 0), ("off", "switched off or set anew meanwhile", 1), ("moved", "switched off or set anew meanwhile", 1),
                                                   ("another run", "another run did the rest", 0), ("another run, which failed", "which failed: the site refused it", 1), ("deleted", "no site on this computer", 1)])
def test_a_run_that_was_cut_off_is_taken_up_again_only_while_it_is_wanted(ready, meanwhile, told, code):
    """Between its tries it holds nothing, so whatever somebody did meanwhile counts: a session costs money."""
    state, went = ready / setup.LOCAL / daily.STATE, ready / "out" / "run" / "run.json"
    state.write_text('{"since": 1}', encoding="utf-8")
    (ready / "ends.json").write_text(json.dumps({"st": {**ENDED, "phase": "running", "status": None}, "said": {"is_error": True, "result": "no network"}}), encoding="utf-8")

    def sleep(seconds):
        if not seconds:
            return
        (ready / "ends.json").write_text(json.dumps({"st": ENDED}), encoding="utf-8")
        if meanwhile == "off":
            state.unlink()
        elif meanwhile == "moved":
            state.write_text('{"since": 2}', encoding="utf-8")
        elif meanwhile.startswith("another run"):
            went.write_text(json.dumps(ENDED if meanwhile == "another run" else {**ENDED, "status": "failed", "why": "the site refused it"}), encoding="utf-8")
        elif meanwhile == "deleted":
            here.stop(ready)
            shutil.rmtree(ready / setup.LOCAL)
    said = []
    assert daily.now(ready, said.append, sleep) == code and told in said[-1], said
    assert sessions(ready) == (2 if meanwhile == "nothing" else 1)
    assert not (ready / setup.LOCAL).exists() or [r["well"] for r in daily.record(ready)] == [not code]


STUBBORN = f"""#!{sys.executable}
import json, os, signal, subprocess, sys, time
from pathlib import Path
signal.signal(signal.SIGTERM, signal.SIG_IGN)
its = subprocess.Popen([sys.executable, "-c", "import signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); time.sleep(40)"])
Path("pids.json").write_text(json.dumps([os.getpid(), its.pid]))
with open("sessions.txt", "a") as f:
    f.write("one\\n")
time.sleep(40)
"""


def test_a_session_that_does_not_end_is_made_to_and_all_it_started(ready, monkeypatch):
    (ready / "bin" / "claude").write_text(STUBBORN, encoding="utf-8")
    monkeypatch.setattr(here, "LONGEST", 1)
    monkeypatch.setattr(here, "GRACE", 1)
    began, said = time.monotonic(), []
    assert daily.now(ready, said.append, lambda seconds: None) == 1 and "took longer than" in said[-1] and "house run" in said[-1], said
    assert time.monotonic() - began < 25 and sessions(ready) == 1, "and nothing begins it anew by itself"
    until = time.monotonic() + 5
    while (left := [pid for pid in json.loads((ready / "pids.json").read_text(encoding="utf-8")) if run._alive(pid)]) and time.monotonic() < until:
        time.sleep(.1)
    assert not left


def test_no_run_begins_while_the_site_is_made_or_deleted(ready, monkeypatch):
    """Else a scheduled one starts the site again halfway, and judges homes that are about to be gone."""
    free = []

    def seen(does):
        def wrapped(*args, **more):
            try:
                with here.alone(ready):
                    free.append(does.__name__)
            except setup.Stopped:
                free.append(None)
            return does(*args, **more)
        return wrapped
    for where, name in ((setup.Cloudflare, "here"), (here, "start"), (here, "stop"), (setup.shutil, "rmtree"), (daily, "off")):
        monkeypatch.setattr(where, name, seen(getattr(where, name)))
    assert typed(ready, port=None)[0] == 0 and len(free) > 3 and not any(free), free
    free.clear()
    assert typed(ready, port=None, down=True, yes=True)[0] == 0 and len(free) > 2 and not any(free), free


def test_while_a_run_is_under_way_nothing_takes_the_site_from_under_it(ready):
    with here.alone(ready):
        assert all("a run is under way" in said for code, said in (ran(ready), site(ready, True), typed(ready, port=None), typed(ready, port=None, down=True, yes=True)))
    assert here.ours(here.here(ready)) and (ready / setup.LOCAL / setup.HELD).exists()


def test_a_site_that_answers_late_is_still_ours(ready):
    """A run keeps the computer busy. The site is held still for six seconds here, and nobody may take it for another program's, or say that the run stands in the way."""
    h = here.here(ready)
    os.killpg(here.started(h), signal.SIGSTOP)
    on = threading.Timer(6, os.killpg, (here.started(h), signal.SIGCONT))
    on.start()
    try:
        with here.alone(ready):
            assert site(ready)[0] == 0
    finally:
        on.join()


def test_without_claude_code_it_says_where_to_get_it(one, monkeypatch):
    which = here.shutil.which
    monkeypatch.setattr(here.shutil, "which", lambda name, *more, **how: None if name == "claude" else which(name, *more, **how))
    code, said = typed(one)
    assert code == 0 and said.endswith("type `claude` and sign in."), "the site is made all the same"
    code, said = ran(one)
    assert code == 1 and "Claude Code is not here" in said and "code.claude.com" in said


# ---------------------------------------------------------------- the way back

def test_taking_it_away_leaves_what_was_there_before_and_follows_no_link(one, tmp_path_factory):
    """By hand somebody may have runs of another site in the same folder, or keep photos on another disk."""
    out, elsewhere = one / "out", tmp_path_factory.mktemp("elsewhere")
    for file in (out / "photos" / "p_mine" / "01.jpg", out / "run" / "runs" / "r_mine.json", elsewhere / "mine.txt"):
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("mine", encoding="utf-8")
    assert typed(one)[0] == 0 and typed(one, port=None)[0] == 0      # a second time it must not take its own things for older ones, nor the older for its own
    for file in (out / "judge" / "r_1" / "guidance.md", out / "collect" / "r_1.json"):
        file.parent.mkdir(parents=True)
        file.write_text("of a run", encoding="utf-8")
    (out / "rooms").symlink_to(elsewhere)
    code, said = typed(one, port=None, down=True, yes=True)
    assert code == 0 and "Gone: out/local, out/judge, out/collect." in said and "Left as it is, since nothing says that this set-up made it: out/run, out/photos, out/rooms." in said, said
    assert sorted(f.name for f in out.iterdir()) == ["photos", "rooms", "run"]
    assert (out / "photos" / "p_mine" / "01.jpg").exists() and (out / "run" / "runs" / "r_mine.json").exists() and (elsewhere / "mine.txt").exists()


def test_a_site_that_was_made_before_this_was_written_down_takes_only_its_own_folder_along(one):
    typed(one)
    (one / setup.LOCAL / setup.BEFORE).unlink()
    (one / "out" / "run").mkdir()
    code, said = typed(one, port=None, down=True, yes=True)
    assert code == 0 and "Gone: out/local." in said and "out/run" in said and [f.name for f in (one / "out").iterdir()] == ["run"]


@pytest.mark.parametrize("link", ["out", "out/local"])
def test_nothing_is_deleted_through_a_link(one, tmp_path_factory, link):
    typed(one)
    here.stop(one)
    there = tmp_path_factory.mktemp("disk") / "there"
    (one / link).rename(there)
    (one / link).symlink_to(there)
    code, said = typed(one, port=None, down=True, yes=True)
    assert code == 1 and f"{link} is a link to" in said and "nothing is deleted through a link" in said and (one / setup.LOCAL / setup.HELD).exists()


def test_nobody_else_on_this_computer_reads_a_hunt(ready):
    """Homes, wishes, names and secrets lie in these folders, and a folder of one's own is often open to others."""
    mask = os.umask(0o022)
    try:
        (ready / "out" / "run").mkdir(mode=0o755, exist_ok=True)      # as an older version left it
        (ready / setup.LOCAL).chmod(0o755)
        assert typed(ready, port=None)[0] == 0 and daily.now(ready, lambda text: None, lambda seconds: None) == 0
        for name in ("local", "run"):
            folder = ready / "out" / name
            open_ = [str(f.relative_to(ready)) for f in (folder, *folder.rglob("*")) if not f.is_symlink() and f.stat().st_mode & 0o077]
            assert len(list(folder.rglob("*"))) > 0 and not open_, open_
        assert os.umask(0o022) == 0o022, "and what this program writes elsewhere is as it was"
    finally:
        os.umask(mask)


def test_taking_it_away_asks_first_and_leaves_what_is_not_its_own(ready, monkeypatch):
    monkeypatch.setattr(daily, "off", lambda root, by=None: True)
    (ready / "out" / "try").mkdir(parents=True)
    ran(ready)
    h = here.here(ready)
    code, said = typed(ready, port=None, down=True)
    assert code == 1 and "asks first" in said
    code, said = typed(ready, port=None, down=True, ask=lambda question: "no")
    assert code == 1 and "nothing is deleted" in said and here.ours(h)
    code, said = typed(ready, port=None, down=True, ask=lambda question: "yes")
    assert code == 0 and "out/local, out/run" in said and not here.taken(h.port)
    assert sorted(f.name for f in (ready / "out").iterdir()) == ["try"]
    code, said = typed(ready, port=None, down=True, yes=True)
    assert code == 1 and "nothing to take away" in said
    assert site(ready)[1].startswith("stopped: there is no site on this computer yet")
