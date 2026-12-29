"""A run every day on this computer, by its own scheduler: launchd on a Mac, cron on Linux.

    python -m house daily --at 8:00     switched on, or moved to another time
    python -m house daily               whether it is on, and how the last runs went
    python -m house daily --off         taken away
    python -m house daily --now         today's run, now: this is what the scheduler types

It needs the site that `house setup --local` made, and nothing on any account but Claude's. The run is that of `house run` (house/here.py), which starts the site when
it does not run. A session that ends before its run did is started twice more, after some minutes: a computer that has just woken up may have no network yet. Before
that it looks whether it is still wanted: not when the daily run was switched off meanwhile, or when somebody's own `house run` did the rest.

A scheduler starts a program with hardly any environment. So before anything is switched on, the scheduler itself starts this program once, and it looks whether the
programs are found, the folder can be read and the models answer (`--look`). What is switched on is one file in ~/Library/LaunchAgents or one line in your crontab,
under a name that goes with this folder: a second copy of the program has its own. How each run went is kept in out/local/daily.jsonl, and what it said in daily.log.

A Mac that sleeps at that time runs it when it wakes. One that is switched off skips the day, and with cron a computer that sleeps does so too.
"""

from __future__ import annotations

import hashlib
import json
import os
import plistlib
import re
import shlex
import shutil
import subprocess
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable

from house import here, setup, sources
from house.settings import ConfigError
from house.setup import LOCAL, Stopped

LABEL = "com.bgezer.open-house"
STATE, RECORD, LOG, LOOKED = "daily.json", "daily.jsonl", "daily.log", "daily-look.json"      # in out/local/
AGAIN = (120, 600)          # seconds after which a run that was cut off is taken up again
LOOK = 300                  # seconds the scheduler gets to start this program, and it to ask each model for a word
GONE = 15                   # seconds launchd gets to let a job go
SHOWN = 7                   # runs that are told
LATE = 26 * 3600            # seconds without a run after which it is said to be late


class Unasked(Stopped):
    """The scheduler could not be asked what it has."""


def label(root: Path) -> str:
    return f"{LABEL}.{hashlib.sha256(str(root.resolve()).encode()).hexdigest()[:8]}"


def way() -> str:
    """The folders of the programs that a run needs, in the order of this terminal's own path: where two folders have a program, the scheduler takes the same one.
    After them the places behind their links, since either may go with a program's next version."""
    found = [at for program in ("uv", "claude", "node", "corepack", "git") if (at := shutil.which(program))]
    own, needed = os.environ.get("PATH", "").split(os.pathsep), {os.path.dirname(at) for at in found}
    return ":".join(dict.fromkeys([*(folder for folder in own if folder in needed), *(str(Path(at).resolve().parent) for at in found), "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]))


def typed(what: str) -> list[str]:
    uv = shutil.which("uv")
    if uv is None:
        raise Stopped("uv is not found, and the scheduler has to start it. Get it at https://docs.astral.sh/uv/")
    return [uv, "run", "python", "-m", "house", "daily", what]


# ---------------------------------------------------------------- the two schedulers

class Launchd:
    """A Mac's own: one file in ~/Library/LaunchAgents, for the user who is signed in."""
    called = "launchd"

    def __init__(self, root: Path, home: Path | None = None):
        self.root, self.name = root, label(root)
        self.file = (home or Path.home()) / "Library" / "LaunchAgents" / f"{self.name}.plist"
        self.domain = f"gui/{os.getuid()}"

    def _ctl(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(["launchctl", *args], capture_output=True, text=True)

    def _write(self, file: Path, name: str, what: str, **when) -> None:
        log = str(self.root / LOCAL / LOG)
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(plistlib.dumps({"Label": name, "ProgramArguments": ["/usr/bin/caffeinate", "-i", *typed(what)], "WorkingDirectory": str(self.root),      # caffeinate: no falling asleep halfway
                                         "EnvironmentVariables": {"PATH": way()}, "ProcessType": "Interactive",      # else launchd holds it back, and the look took four times as long
                                         "StandardOutPath": log, "StandardErrorPath": log, **when}))

    def _begin(self, file: Path) -> None:
        for _ in range(5):      # one that was just taken away may take a moment to go
            done = self._ctl("bootstrap", self.domain, str(file))
            if not done.returncode:
                return
            time.sleep(1)
        file.unlink(missing_ok=True)
        raise Stopped(f"launchd did not take it: {done.stderr.strip() or done.stdout.strip()}. Is this typed on the computer itself, and not from another one?")

    def once(self, what: str) -> None:
        file = self.root / LOCAL / "look.plist"
        self._ctl("bootout", f"{self.domain}/{self.name}.look")
        self._write(file, f"{self.name}.look", what, RunAtLoad=True)
        self._begin(file)

    def forget(self) -> None:
        self._ctl("bootout", f"{self.domain}/{self.name}.look")
        (self.root / LOCAL / "look.plist").unlink(missing_ok=True)

    def put(self, hour: int, minute: int) -> None:
        self.take()
        self._write(self.file, self.name, "--now", StartCalendarInterval={"Hour": hour, "Minute": minute})
        self._begin(self.file)

    def _known(self) -> str | None:
        """What launchd itself says of the job, and None when it has none by this name. The file alone tells nothing: launchd goes by what it has read."""
        done = self._ctl("print", f"{self.domain}/{self.name}")
        if not done.returncode:
            return done.stdout
        if "Could not find" in done.stdout + done.stderr:      # the service, or the domain of a user who is not signed in
            return None
        raise Unasked(f"launchd does not say whether it has a run of this folder: {done.stderr.strip() or done.stdout.strip()}")

    def at(self) -> tuple[int, int] | None:
        """The time it is set to, asked of launchd itself."""
        said = self._known()
        if said is None:
            return None
        when = {name: int(n) for name, n in re.findall(r'"(Hour|Minute)" => (\d+)', said)} or (plistlib.loads(self.file.read_bytes())["StartCalendarInterval"] if self.file.exists() else {})
        return when.get("Hour", 0), when.get("Minute", 0)

    def take(self) -> bool:
        """Its file goes last: while launchd has the job, it may start it, and this says so."""
        was = self._known() is not None or self.file.exists()
        done = self._ctl("bootout", f"{self.domain}/{self.name}")
        until = time.monotonic() + GONE
        while self._known() is not None:
            if time.monotonic() > until:
                raise Stopped(f"launchd keeps the daily run, so it is NOT off, and may begin by itself: {done.stderr.strip() or done.stdout.strip() or 'it says no reason'}. "
                              f"Type this, and then the same again:\n\n    launchctl bootout {self.domain}/{self.name}")
            time.sleep(.2)
        self.file.unlink(missing_ok=True)
        return was


class Cron:
    """Linux: one line in your crontab, and every other line stays as it is."""
    called = "cron"

    def __init__(self, root: Path):
        self.root, self.name = root, label(root)

    def _tab(self, *args: str, **more) -> subprocess.CompletedProcess:
        try:
            return subprocess.run(["crontab", *args], capture_output=True, text=True, **more)
        except OSError:
            raise Unasked(f"there is no cron on this computer. Install it, or let your own scheduler type this once a day:\n\n    {self._line('--now')}") from None

    def _lines(self) -> list[str]:
        done = self._tab("-l")
        if done.returncode and "no crontab" not in done.stderr.lower():
            raise Unasked(f"your crontab could not be read, so nothing is written in it: {done.stderr.strip()}")
        return done.stdout.splitlines() if not done.returncode else []

    def _line(self, what: str) -> str:
        return f"cd {shlex.quote(str(self.root))} && PATH={shlex.quote(way())} {shlex.join(typed(what))} >> {shlex.quote(str(self.root / LOCAL / LOG))} 2>&1"

    def _set(self, lines: list[str]) -> None:
        done = self._tab("-", input="".join(f"{line}\n" for line in lines))
        if done.returncode:
            raise Stopped(f"cron did not take it: {done.stderr.strip()}")

    def once(self, what: str) -> None:
        """With what cron gives a program, and no more."""
        few = {k: os.environ[k] for k in ("HOME", "LOGNAME") if k in os.environ} | {"SHELL": "/bin/sh", "PATH": "/usr/bin:/bin"}
        subprocess.Popen(["/bin/sh", "-c", self._line(what)], env=few, stdin=subprocess.DEVNULL, start_new_session=True)

    def forget(self) -> None:
        pass

    def put(self, hour: int, minute: int) -> None:
        line = self._line("--now").replace("%", r"\%")      # which cron reads as the end of a line
        self._set([*(l for l in self._lines() if not l.endswith(f"# {self.name}")), f"{minute} {hour} * * * {line} # {self.name}"])

    def at(self) -> tuple[int, int] | None:
        line = next((l for l in self._lines() if l.endswith(f"# {self.name}")), None)
        return (int(line.split()[1]), int(line.split()[0])) if line else None

    def take(self) -> bool:
        lines = self._lines()
        left = [l for l in lines if not l.endswith(f"# {self.name}")]
        if len(left) < len(lines):
            self._set(left)
        return len(left) < len(lines)


def scheduler(root: Path) -> Launchd | Cron:
    return Launchd(root) if sys.platform == "darwin" else Cron(root)


# ---------------------------------------------------------------- on, off, and today's run

def time_of(text: str) -> tuple[int, int]:
    found = re.fullmatch(r"(\d{1,2})(?::(\d{2}))?", text.strip())
    hour, minute = (int(found[1]), int(found[2] or 0)) if found else (99, 99)
    if hour > 23 or minute > 59:
        raise ValueError(f"{text!r} is not a time. Give one like 8:00 or 18:30")
    return hour, minute


def look(root: Path) -> int:
    """Started by the scheduler: what a run would miss here, written down for `on`."""
    from house import doctor
    wrong = [f"{f.what}: {f.do}" for f in (*doctor.programs(), *doctor.models(root)) if f.do]
    draft = root / LOCAL / f"{LOOKED}.new"
    draft.write_text(json.dumps(wrong), encoding="utf-8")
    draft.replace(root / LOCAL / LOOKED)
    return 0


def _looked(root: Path, by: Launchd | Cron, wait: float) -> None:
    file = root / LOCAL / LOOKED
    file.unlink(missing_ok=True)
    by.once("--look")
    until = time.monotonic() + wait
    while not file.exists() and time.monotonic() < until:
        time.sleep(.5)
    by.forget()
    if not file.exists():
        raise Stopped(f"{by.called} started this program and it did not get as far as looking. What it said is in {LOCAL / LOG}. "
                      + ("On a Mac, Documents, Desktop and Downloads are closed to a program that starts by itself, until you allow it: move this folder to another place, such as your home folder. "
                         if by.called == "launchd" else "") + "Nothing is switched on")
    wrong = json.loads(file.read_text(encoding="utf-8"))
    file.unlink()
    if wrong:
        raise Stopped(f"started by {by.called}, a run would miss something here. Nothing is switched on.\n" + "\n".join(f"- {w}" for w in wrong))


def _since(root: Path) -> str | None:
    """Since when it is on, as it was written down, and None when it was not switched on here."""
    try:
        return (root / LOCAL / STATE).read_text(encoding="utf-8")
    except OSError:
        return None


def on(root: Path, hour: int, minute: int, say: Callable[[str], None], by: Launchd | Cron | None = None, wait: float = LOOK) -> None:
    from house import doctor
    by = by or scheduler(root)
    here.here(root)
    with here.alone(root):
        setup.for_you_alone(root)
        (root / LOCAL / LOG).touch()      # by us, so for this user alone: the scheduler would make it for everybody to read
        say(f"Looking whether a program that {by.called} starts finds all that a run needs … {doctor.ahead(root)}")
        _looked(root, by, wait)
        state = root / LOCAL / STATE
        state.write_text(json.dumps({"since": time.time()}), encoding="utf-8")      # first: whatever the scheduler has from here is known here
        try:
            by.put(hour, minute)
        except Stopped:
            if by.at() is None:
                state.unlink()
            raise
    say(f"From now on a run begins every day at {hour:02d}:{minute:02d}, by {by.called}, on this computer. It counts for your Claude plan.\n"
        f"How the runs went:  {here.TYPE} daily\nTo take it away:    {here.TYPE} daily --off")
    try:
        if not sources.on():
            say(f"No property site is on in {setup.MINE}, so it looks for no new ads yet: docs/hunt.md, Real ads.")
    except ConfigError as e:
        say(f"Before the first one, mend this: {e}")


def off(root: Path, by: Launchd | Cron | None = None) -> bool:
    """Taken away, and whether there was one. A scheduler that cannot be asked, or that is not there, is in the way only when a run was switched on from here."""
    try:
        was = (by or scheduler(root)).take()
    except Unasked:
        if _since(root) is not None:
            raise
        was = False
    (root / LOCAL / STATE).unlink(missing_ok=True)
    return was


def now(root: Path, say: Callable[[str], None] = here.aloud, sleep: Callable[[float], None] = time.sleep) -> int:
    """Today's run, and a line on how it went, whatever happened."""
    began, said, well, since, cut = time.time(), "", False, _since(root), False

    def needed(st: dict | None) -> str | None:
        """Asked before one that was cut off is taken up again, when nothing else can begin a run here: nobody meant a second one."""
        if cut and _since(root) != since:
            raise Stopped("it was cut off, and is not taken up again: the daily run was switched off or set anew meanwhile")
        if not cut or st is None or st["phase"] != "ended":
            return None
        if st["status"] != "done":
            raise Stopped(f"it was cut off, and another run went on with it, which failed: {st['why']}")
        return f"{st['summary']}. It was cut off, and another run did the rest"
    say(f"\n{datetime.now():%Y-%m-%d %H:%M}")
    for wait in (0, *AGAIN):
        sleep(wait)
        try:
            said, well = here.once(root, say, needed=needed), True
        except here.Cut as why:
            said, cut = str(why), True
            say(f"cut off: {why}")
            continue
        except Exception as e:      # the line has to say this too: nobody is there to see it
            said = str(e) if isinstance(e, Stopped) else f"{type(e).__name__}: {e}"
        break
    say(said)
    if (root / LOCAL).exists():      # the site may have been deleted meanwhile
        with open(root / LOCAL / RECORD, "a", encoding="utf-8", opener=lambda path, flags: os.open(path, flags, 0o600)) as f:
            f.write(json.dumps({"began": began, "seconds": round(time.time() - began), "well": well, "said": said}, ensure_ascii=False) + "\n")
    return 0 if well else 1


def record(root: Path) -> list[dict]:
    file = root / LOCAL / RECORD
    return [json.loads(line) for line in file.read_text(encoding="utf-8").splitlines()] if file.exists() else []


def late(root: Path, by: Launchd | Cron | None = None) -> str | None:
    """What to do when none came for a day although one should: None while it is off, or not on for a day yet."""
    try:
        since = json.loads((root / LOCAL / STATE).read_text(encoding="utf-8"))["since"]
    except (OSError, ValueError, LookupError):
        return None
    return f"see how the runs went: {here.TYPE} daily" if time.time() - since > LATE and (by or scheduler(root)).at() else None


def told(root: Path, by: Launchd | Cron, moment: datetime) -> str:
    """Whether it is on, when the next one is, and how the last ones went."""
    at, runs = by.at(), record(root)
    if at is None:
        lines = [f"Off: no run begins by itself here. To switch it on: {here.TYPE} daily --at 8:00"]
    else:
        today = moment.replace(hour=at[0], minute=at[1], second=0, microsecond=0)
        lines = [f"On: a run begins every day at {at[0]:02d}:{at[1]:02d}, by {by.called}. The next one {'today' if today > moment else 'tomorrow'}, {today if today > moment else today + timedelta(days=1):%a %-d %b}."]
    lines += [f"  {datetime.fromtimestamp(r['began']):%a %-d %b %H:%M}  {'ended well' if r['well'] else 'did not end well'}. {r['said']}" for r in runs[-SHOWN:]]
    return "\n".join(lines if runs else [*lines, "None has come yet."])


def cmd_daily(at: tuple[int, int] | None = None, away: bool = False, today: bool = False, looking: bool = False, root: Path = setup.ROOT, say: Callable[[str], None] = print,
              by: Launchd | Cron | None = None) -> int:
    try:
        if looking:
            return look(root)
        here.here(root)
        if today:
            return now(root)
        if at:
            on(root, *at, say, by)
        elif away:
            with here.alone(root):
                was = off(root, by)
            say(f"{'It is taken away: no run begins by itself any more' if was else 'There was none to take away'}. The site and what is in it are kept.")
        else:
            say(told(root, by or scheduler(root), datetime.now()))
    except Stopped as why:
        say(f"stopped: {why}")
        return 1
    return 0
