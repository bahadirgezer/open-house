"""The run of every day by this computer's own scheduler (house/daily.py). `launchctl`, `crontab` and `uv` are stand-ins here, and nothing is written in anybody's home:
on a Mac it was watched for real, on Linux it was not tried."""

import json
import os
import plistlib
import time
from datetime import datetime

import pytest

from house import daily, here, setup
from tests.test_setup import copy, made  # noqa: F401

# Each keeps what it was given in the folder that $KEEP names. `launchctl` says and returns what the real one does for a job it has, and for one it has not (macOS 27). `uv` is what the scheduler starts: it looks, and finds what the test wrote in finds.json.
LAUNCHCTL = """echo "$@" >> "$KEEP/ctl.txt"
case "$1" in
  bootstrap) [ -f "$KEEP/refuses" ] && echo "Bootstrap failed: 125: Domain does not support specified action" >&2 && exit 125
             cp "$3" "$KEEP/loaded-$(grep -A1 '<key>Label' "$3" | tail -1 | sed 's/.*<string>//;s/<.*//').plist"; case "$3" in *look.plist) cp "$KEEP/finds.json" "$(dirname "$3")/daily-look.json" 2>/dev/null; true;; esac;;
  bootout) [ -f "$KEEP/keeps" ] && echo "Boot-out failed: 5: Input/output error" >&2 && exit 5
           [ -f "$KEEP/loaded-$(basename "$2").plist" ] || { echo "Boot-out failed: 3: No such process" >&2; exit 3; }
           rm "$KEEP/loaded-$(basename "$2").plist";;
  print) [ -f "$KEEP/silent" ] && echo "Operation not permitted" >&2 && exit 1
         [ -f "$KEEP/loaded-$(basename "$2").plist" ] || { echo "Could not find service \\"$(basename "$2")\\" in domain for user gui: 501" >&2; exit 113; }
         tr -d '\\n\\t' < "$KEEP/loaded-$(basename "$2").plist" | sed 's/.*<key>Hour<.key><integer>\\([0-9]*\\)<.integer><key>Minute<.key><integer>\\([0-9]*\\)<.*/descriptor = { "Minute" => \\2 "Hour" => \\1 }/';;
esac
"""
CRONTAB = """case "$1" in
  -l) [ -f "$KEEP/tab" ] && cat "$KEEP/tab" || { echo "no crontab for you" >&2; exit 1; };;
  -) cat > "$KEEP/tab";;
esac
"""
UV = """echo "$PWD $@" >> {keep}/uv.txt; env > {keep}/env.txt; cp {keep}/finds.json out/local/daily-look.json\n"""


@pytest.fixture(params=["launchd", "cron"])
def by(request, copy, monkeypatch):  # noqa: F811
    """A made site, and one of the two schedulers for it."""
    made(copy)
    keep, bin_ = copy / "keep", copy / "bin"
    keep.mkdir()
    bin_.mkdir()
    for name, text in (("launchctl", LAUNCHCTL), ("crontab", CRONTAB), ("uv", UV.format(keep=keep)), ("claude", "")):
        (bin_ / name).write_text(f"#!/bin/sh\n{text}", encoding="utf-8")
        (bin_ / name).chmod(0o755)
    monkeypatch.setenv("KEEP", str(keep))
    monkeypatch.setenv("PATH", f"{bin_}:{os.environ['PATH']}")
    monkeypatch.setenv("HOUSE_TOKEN", "x")
    monkeypatch.setattr(daily.sources, "on", lambda: ())
    monkeypatch.setattr(daily.time, "sleep", lambda seconds, wait=time.sleep: wait(min(seconds, .05)))
    finds(copy, [])
    return daily.Launchd(copy, home=copy / "home") if request.param == "launchd" else daily.Cron(copy)


def finds(root, wrong):
    (root / "keep" / "finds.json").write_text(json.dumps(wrong), encoding="utf-8")


def typed(by, **how):
    said = []
    return daily.cmd_daily(root=by.root, say=said.append, by=by, **how), "\n".join(said)


def test_on_and_moved_and_off_again(by):
    assert typed(by) == (0, f"Off: no run begins by itself here. To switch it on: {here.TYPE} daily --at 8:00\nNone has come yet.")
    code, said = typed(by, at=(8, 0))
    assert code == 0 and f"every day at 08:00, by {by.called}" in said and "No property site is on" in said, said
    assert by.at() == (8, 0) and typed(by)[1].startswith("On: a run begins every day at 08:00")
    assert typed(by, at=(18, 30))[0] == 0 and by.at() == (18, 30), "moved, and not a second one"
    code, said = typed(by, away=True)
    assert code == 0 and "taken away" in said and by.at() is None and typed(by)[1].startswith("Off")
    assert "none to take away" in typed(by, away=True)[1]
    if by.called == "launchd":
        assert not list(by.file.parent.iterdir()) and not list((by.root / "keep").glob("loaded-*")) and not (by.root / setup.LOCAL / "look.plist").exists()


def test_off_is_said_only_once_launchd_has_let_it_go(by, monkeypatch):
    """A job that launchd keeps goes on starting runs that cost money, whether its file is there or not."""
    if by.called == "cron":
        pytest.skip("launchd's alone")
    monkeypatch.setattr(daily, "GONE", .3)
    typed(by, at=(8, 0))
    (by.root / "keep" / "keeps").touch()
    code, said = typed(by, away=True)
    assert code == 1 and "it is NOT off" in said and "Input/output error" in said and f"launchctl bootout {by.domain}/{by.name}" in said, said
    assert by.file.exists() and (by.root / setup.LOCAL / daily.STATE).exists()
    by.file.unlink()
    assert typed(by)[1].startswith("On: a run begins every day at 08:00"), "launchd is asked, and not the file"
    (by.root / "keep" / "silent").touch()
    code, said = typed(by)
    assert code == 1 and "launchd does not say" in said and "Operation not permitted" in said
    for name in ("keeps", "silent"):
        (by.root / "keep" / name).unlink()
    assert typed(by, away=True)[0] == 0 and by.at() is None


def test_what_the_look_costs_is_said_before_the_models_are_asked(by, monkeypatch):
    said = []
    monkeypatch.setattr(daily, "_looked", lambda *a: said.append("asked"))
    daily.on(by.root, 8, 0, said.append, by)
    assert "asked for one word" in said[0] and "$0.10 at list price" in said[0] and said[1] == "asked", said


def test_what_the_scheduler_refuses_is_known_as_off(by):
    """Written down before it is handed over, so that a set-up which is cut off in between leaves no run that nobody knows of."""
    seen, put = [], by.put
    by.put = lambda *at: (seen.append((by.root / setup.LOCAL / daily.STATE).exists()), put(*at))
    typed(by, at=(8, 0))
    assert seen == [True]
    typed(by, away=True)

    def refuses(*at):
        raise setup.Stopped("no")
    by.put = refuses
    assert typed(by, at=(8, 0))[0] == 1 and not (by.root / setup.LOCAL / daily.STATE).exists()


def test_without_cron_there_is_nothing_to_take_away_unless_something_was_switched_on(by, monkeypatch):
    if by.called == "launchd":
        pytest.skip("cron's alone")
    (by.root / "bin" / "crontab").unlink()
    monkeypatch.setenv("PATH", str(by.root / "bin"))
    assert daily.off(by.root, by) is False and "none to take away" in typed(by, away=True)[1]
    (by.root / setup.LOCAL / daily.STATE).write_text("{}", encoding="utf-8")
    code, said = typed(by, away=True)
    assert code == 1 and "there is no cron" in said and (by.root / setup.LOCAL / daily.STATE).exists()


def test_what_the_scheduler_is_given(by):
    typed(by, at=(7, 5))
    if by.called == "launchd":
        job = plistlib.loads(by.file.read_bytes())
        assert job["Label"] == by.name == by.file.stem and job["StartCalendarInterval"] == {"Hour": 7, "Minute": 5} and job["WorkingDirectory"] == str(by.root)
        command, path = job["ProgramArguments"], job["EnvironmentVariables"]["PATH"]
        assert command[:2] == ["/usr/bin/caffeinate", "-i"] and "RunAtLoad" not in job
    else:
        [line] = (by.root / "keep" / "tab").read_text(encoding="utf-8").splitlines()
        assert line.startswith("5 7 * * * cd ") and line.endswith(f"# {by.name}")
        command, path = line.split(" >> ")[0].split(), line.split("PATH=")[1].split()[0]
        env = dict(row.split("=", 1) for row in (by.root / "keep" / "env.txt").read_text(encoding="utf-8").splitlines())
        assert "HOUSE_TOKEN" not in env and env["PATH"] == path, "it looked with what cron gives a program"
    assert command[-7:] == [str(by.root / "bin" / "uv"), "run", "python", "-m", "house", "daily", "--now"]
    assert path.split(":")[0] == str(by.root / "bin") and "/usr/bin" in path.split(":")


def test_the_scheduler_finds_the_very_programs_that_the_terminal_finds(tmp_path, monkeypatch):
    """Two versions of a program: the first on the path counts, wherever the other programs stand."""
    for folder, programs in (("mine", ("claude", "node")), ("brew", ("uv", "claude", "node", "corepack")), ("unused", ("something",)), ("late", ("uv", "git"))):
        (tmp_path / folder).mkdir()
        for name in programs:
            (tmp_path / folder / name).write_text("#!/bin/sh\n", encoding="utf-8")
            (tmp_path / folder / name).chmod(0o755)
    monkeypatch.setenv("PATH", ":".join(str(tmp_path / f) for f in ("unused", "mine", "brew", "late")))
    way = daily.way()
    for name in ("uv", "claude", "node", "corepack", "git"):
        assert daily.shutil.which(name, path=way) == daily.shutil.which(name), name
    assert way.split(":")[:3] == [str(tmp_path / f) for f in ("mine", "brew", "late")] and str(tmp_path / "unused") not in way


def test_another_folder_has_a_run_of_its_own_and_other_lines_stay(by, tmp_path_factory):
    assert by.name != daily.label(tmp_path_factory.mktemp("another"))
    if by.called == "cron":
        tab = by.root / "keep" / "tab"
        tab.write_text("# mine\n0 3 * * * backup\n5 7 * * * x # com.bgezer.open-house.00000000\n", encoding="utf-8")
        was = tab.read_text(encoding="utf-8")
        typed(by, at=(8, 0))
        assert tab.read_text(encoding="utf-8").startswith(was) and len(tab.read_text(encoding="utf-8").splitlines()) == 4
        typed(by, away=True)
        assert tab.read_text(encoding="utf-8") == was


def test_nothing_is_switched_on_when_the_scheduler_misses_something(by):
    finds(by.root, ["Claude Code is not here: get it"])
    code, said = typed(by, at=(8, 0))
    assert code == 1 and "- Claude Code is not here: get it" in said and "Nothing is switched on" in said and by.at() is None
    (by.root / "keep" / "finds.json").unlink()
    with pytest.raises(setup.Stopped, match="did not get as far as looking(?s:.*)Nothing is switched on"):
        daily.on(by.root, 8, 0, lambda _: None, by, wait=.3)
    assert by.at() is None


def test_what_launchd_refuses_is_said_and_leaves_nothing(by):
    if by.called == "cron":
        pytest.skip("launchd's alone")
    (by.root / "keep" / "refuses").touch()
    code, said = typed(by, at=(8, 0))
    assert code == 1 and "launchd did not take it: Bootstrap failed: 125" in said and not by.file.exists() and by.at() is None


def test_without_cron_it_says_what_to_have_typed(by, monkeypatch):
    if by.called == "launchd":
        pytest.skip("cron's alone")
    (by.root / "bin" / "crontab").unlink()
    monkeypatch.setenv("PATH", str(by.root / "bin"))
    code, said = typed(by)
    assert code == 1 and "there is no cron on this computer" in said and f"cd {by.root} && PATH=" in said and "daily --now" in said


def test_each_run_leaves_a_line_however_it_went(by, monkeypatch):
    went = iter([here.Cut("no network yet"), here.Cut("no network yet"), "My hunt: judged 2", setup.Stopped("Claude Code is not here"), ValueError("a surprise"),
                 here.Cut("cut"), here.Cut("cut"), here.Cut("cut")])

    def once(root, say, needed):
        came = next(went)
        if isinstance(came, Exception):
            raise came
        return came
    monkeypatch.setattr(here, "once", once)
    waited, said = [], []
    codes = [daily.now(by.root, said.append, waited.append) for _ in range(4)]
    assert codes == [0, 1, 1, 1] and waited == [0, *daily.AGAIN, 0, 0, 0, *daily.AGAIN], "one that was cut off is taken up again, twice"
    rows = daily.record(by.root)
    assert [(r["well"], r["said"]) for r in rows] == [(True, "My hunt: judged 2"), (False, "Claude Code is not here"), (False, "ValueError: a surprise"), (False, "cut")]
    shown = daily.told(by.root, by, datetime(2026, 12, 29, 9, 0))
    assert shown.count("did not end well") == 3 and "ended well. My hunt: judged 2" in shown


def test_the_next_one_is_told_by_the_clock(by):
    typed(by, at=(8, 0))
    assert "The next one today, Tue 29 Dec." in daily.told(by.root, by, datetime(2026, 12, 29, 7, 59))
    assert "The next one tomorrow, Wed 30 Dec." in daily.told(by.root, by, datetime(2026, 12, 29, 8, 0))


def test_one_that_stays_away_is_late_only_after_a_day(by):
    assert daily.late(by.root, by) is None
    typed(by, at=(8, 0))
    assert daily.late(by.root, by) is None, "switched on just now"
    (by.root / setup.LOCAL / daily.STATE).write_text(json.dumps({"since": time.time() - 2 * 86400}), encoding="utf-8")
    assert "house daily" in daily.late(by.root, by)
    typed(by, away=True)
    assert daily.late(by.root, by) is None


@pytest.mark.parametrize("text, at", [("8:00", (8, 0)), ("08:05", (8, 5)), ("18", (18, 0)), ("0:00", (0, 0))])
def test_a_time(text, at):
    assert daily.time_of(text) == at


@pytest.mark.parametrize("text", ["24:00", "8:60", "8.00", "eight", "", "8:5"])
def test_no_time(text):
    with pytest.raises(ValueError, match="not a time"):
        daily.time_of(text)
