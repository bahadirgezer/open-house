"""The site on this computer in use, once `house setup --local` has made it (house/setup.py).

    python -m house site [--stop]
    python -m house run

`site` starts it, and says where it is and with which password. It is a program of its own: it goes on when the terminal is closed, or when the session that
started it ends. `--stop` stops it, and keeps what is in it.

`run` does one run. That is a session of Claude Code that follows ROUTINE.md, on the model and with the permissions that a run needs, with the site's address and
token in its environment and nobody's own settings. It starts the site when it does not run, and reads property sites only when a reader is on in config/my.toml.
Typed while a run is under way it says so. After one that was cut off it goes on with that one. `house daily` types the same every day (house/daily.py).

The example (`house setup --local --example`) is Lena and Tom's search and wishes from examples/, and two of the made-up homes. The search goes through the site's
own forms, as somebody types it who has signed in, so the site's checks hold for it. A search or wishes that are there already are never written over.
"""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import shutil
import signal
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Callable, Iterator, NamedTuple

import httpx

from house import agents, hunts, load, run, setup, site, sources
from house.settings import ConfigError
from house.setup import LOCAL, Stopped

PID, SITE_LOG, RUN_LOG = "site.pid", "site.log", "run.log"      # in out/local/
WAIT = 120                   # seconds the site gets to answer once it is started: it takes two or three, and longer on a busy computer
LONGEST = 4 * 3600           # seconds after which a run is stopped: a first one of a new search takes up to an hour
GRACE = 20                   # seconds Claude Code then has to end by itself, before it is made to
WRITES = ("out/judge/**", "out/rooms/**")      # where the agents of a run put their answers
# What its session may neither read nor write: the site's secrets, and those of one on Cloudflare. And the folders in out/ that the program alone writes. Each by its
# name: a rule for out/* holds for all that is under it, so the answers' folders too.
SECRET, ITS_OWN = ("out/local/**", "out/setup/**", "data/**"), ("out/run/**", "out/photos/**", "out/eval/**", "out/eval-state/**", "out/try/**")
TYPE = "uv run python -m house"
NONE = f"there is no site on this computer yet. Make it:\n\n    {TYPE} setup --local --example\n\nThat is with two made-up homes, to see it work. For a search of your own leave out --example"


class Cut(Stopped):
    """The session ended before the run did: typed again, it goes on."""


class Here(NamedTuple):
    """The site on this computer: its folder, its address and its port, and its secrets."""
    at: Path
    base: str
    port: int
    held: dict[str, str]

    def api(self, seconds: float = 30) -> site.Site:
        return site.Site(self.base, self.held.get("INGEST_TOKEN"), timeout=seconds)


def here(root: Path) -> Here:
    at = root / LOCAL
    if not (at / setup.HELD).exists() or not (at / setup.CONFIG).exists():
        raise Stopped(NONE)
    s = setup.settings_at(root, LOCAL / setup.CONFIG)
    return Here(at, s["vars"]["SITE_URL"], s["dev"]["port"], setup.held_in(at / setup.HELD))


# ---------------------------------------------------------------- the site, started and stopped

def taken(port: int) -> bool:
    """Whether a program listens at this port of this computer."""
    try:
        socket.create_connection(("localhost", port), 2).close()
    except OSError:
        return False
    return True


def free(port: int) -> int:
    """This port, or the next one that nothing listens at."""
    return next((n for n in range(port, port + 100) if not taken(n)), port)


def ours(h: Here, seconds: float = 30) -> bool:
    """Whether this very site answers at its address: it takes the token that was made for it. The token is shown only while the program that `start` started goes
    on: once it has ended, any program may listen there. On a busy computer the answer may take a while. Where nobody listens the "no" comes at once, and a site
    that hangs takes the whole wait."""
    return started(h) is not None and h.api(seconds).meta().ok


def _typed(pid: int) -> str:
    """What a program was started with, or nothing when there is no such program."""
    try:
        return subprocess.run(["ps", "-ww", "-o", "args=", "-p", str(pid)], capture_output=True, text=True).stdout
    except OSError:
        return ""


def started(h: Here) -> int | None:
    """The program that `start` started, by its number, while it goes on. A number that another program has by now is none."""
    try:
        pid = int((h.at / PID).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return pid if run._alive(pid) and str(h.at / setup.CONFIG) in _typed(pid) else None


def start(root: Path, cloud: setup.Cloudflare | None = None, wait: float = WAIT) -> bool:
    """The site answers when this returns. True when it is this call that started it."""
    h = here(root)
    if ours(h):
        return False
    if started(h) is None:
        if taken(h.port):
            raise Stopped(f"another program answers at {h.base}. Stop that one, or give the site another port:\n\n    {TYPE} setup --local --port {free(h.port + 1)}")
        pid = (cloud or setup.Cloudflare(root)).serve(h.at / setup.CONFIG, h.at / SITE_LOG)
        (h.at / PID).write_text(str(pid), encoding="utf-8")
    until = time.monotonic() + wait
    while not ours(h, 5):
        if started(h) is None:
            said = (h.at / SITE_LOG).read_text(encoding="utf-8", errors="replace").strip()
            raise Stopped(f"the site stopped as it was started. The end of what it said ({LOCAL / SITE_LOG}):\n{said[-1500:]}")
        if time.monotonic() > until:
            raise Stopped(f"the site was started and does not answer. What it says is in {LOCAL / SITE_LOG}. Stop it and try once more: {TYPE} site --stop")
        time.sleep(.2)
    return True


def stop(root: Path) -> bool:
    """The site that `start` started, stopped, and whether there was one."""
    h = here(root)
    pid = started(h)
    for sign, seconds in ((signal.SIGTERM, 10), (signal.SIGKILL, 5)) if pid else ():
        with contextlib.suppress(ProcessLookupError, PermissionError):      # a program that has just ended may say either
            os.killpg(pid, sign)      # it is the first of a group: what it started itself goes with it
        until = time.monotonic() + seconds
        while (going := run._alive(pid) or taken(h.port)) and time.monotonic() < until:
            time.sleep(.1)
        if not going:
            break
    (h.at / PID).unlink(missing_ok=True)
    return pid is not None


@contextlib.contextmanager
def alone(root: Path) -> Iterator[None]:
    """One at a time: a run, a set-up, a deletion, and whatever else starts or stops the site. The lock lies on out/ itself, which none of them deletes, and goes
    with the program that holds it, however that ends. What is written meanwhile, also by the programs that are started, is for this user alone."""
    (root / "out").mkdir(exist_ok=True)
    fd, mask = os.open(root / "out", os.O_RDONLY), os.umask(0o077)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise Stopped("a run is under way on this computer already, or its site is just being made or deleted. Wait until that has ended") from None
        yield
    finally:
        os.umask(mask)
        os.close(fd)


def stop_alone(root: Path) -> bool:
    """The same, and never under a run."""
    with alone(root):
        return stop(root)


def door(h: Here) -> str:
    return f"{h.base}\n\nOpen it in Chrome or Firefox. The password:\n\n    {h.held['SITE_PASSWORD']}"


def cmd_site(stop_it: bool = False, root: Path = setup.ROOT, say: Callable[[str], None] = print, cloud: setup.Cloudflare | None = None) -> int:
    try:
        h = here(root)
        if not stop_it:
            with contextlib.nullcontext() if ours(h) else alone(root):
                began = start(root, cloud)
            say(f"The site {'runs now' if began else 'runs already'}, on this computer alone. It goes on when you close this window: {door(h)}\n\nTo stop it: {TYPE} site --stop")
        elif stop_alone(root):
            say(f"The site is stopped, and what is in it is kept. To start it again: {TYPE} site")
        elif taken(h.port):
            raise Stopped(f"this command did not start what answers at {h.base}, so it is left alone. If it is this site in a terminal, Ctrl-C there stops it")
        else:
            say(f"The site did not run. To start it: {TYPE} site")
    except Stopped as why:
        say(f"stopped: {why}")
        return 1
    return 0


# ---------------------------------------------------------------- the example

class Person:
    """Somebody who has signed in, and saves what a page of the site saves, by the same forms."""

    def __init__(self, h: Here):
        self.web = httpx.Client(base_url=h.base, timeout=60)
        said = self.web.post("/login/password", data={"password": h.held["SITE_PASSWORD"]})
        if said.status_code != 303 or "set-cookie" not in said.headers:
            raise Stopped(f"the site does not take its own password (HTTP {said.status_code}). Stop it and try once more: {TYPE} site --stop")
        self.web.headers["cookie"] = said.headers["set-cookie"].split(";", 1)[0]      # it is for https alone, which a browser lets pass on this computer and httpx does not

    def search(self, h: hunts.Hunt, scope: dict | None, places: list[dict] | None) -> None:
        """The search, its places or both, in one Save. Each part says which version it was made over: one that was saved since is kept, and this is refused."""
        form: dict = {"part": [], "base": h.scope_version or 0, "placed": h.places_version or 0}
        if scope:
            form |= {"part": ["type", "price", "where"], "type": scope["types"], "price_max": scope["price_max"], "beds": scope["bedrooms_min"], "postcode": scope["postcodes"]}
        if places:
            form |= {"part": [*form["part"], "places"], "places": json.dumps(places)}
        said = self.web.post("/search", data=form, headers={"x-live": "1"})
        if said.status_code != 200:
            why = f"HTTP {said.status_code}"
            with contextlib.suppress(ValueError):
                why = said.json().get("refused") or "it was changed meanwhile"
            raise Stopped(f"the site did not take the search: {why}")

    def wishes(self, h: hunts.Hunt, words: str) -> None:
        said = self.web.post("/guidance", data={"text": words, "base": h.guidance_version})
        if said.status_code != 303 or "saved=" not in said.headers.get("location", ""):
            raise Stopped(f"the site did not take the wishes (HTTP {said.status_code})")


def example(root: Path) -> tuple[str, bool]:
    """Lena and Tom's search and wishes, and two made-up homes, on the site: what is in it now, and whether a judge still has to see the two. Cut off halfway, it is
    typed again and puts in what is missing."""
    from bench import example_collect, examples      # what is made up: no run needs it
    h = here(root)
    try:
        [hunt] = hunts.read(h.api())
    except (hunts.HuntError, ValueError) as e:
        raise Stopped(f"this site has more than one hunt, or one that cannot be read, and the example is for a new site alone ({e})") from None
    theirs, boxes = examples.hunt(), examples.filter_boxes()
    scope = {"types": ["house", "apartment"], "postcodes": sorted(boxes["towns"]), "price_min": None, "price_max": boxes["price_max"], "bedrooms_min": boxes["bedrooms_min"]}
    told = lambda places: [(p.name, p.limit_km, tuple(q[:3] for q in p.points)) for p in places]      # noqa: E731
    own = {"a search": hunt.scope not in (None, scope), "wishes": hunt.guidance.strip() not in ("", theirs.guidance.strip()), "places": told(hunt.places) not in ([], told(theirs.places))}
    if any(own.values()):
        raise Stopped(f"this site has {' and '.join(what for what, is_so in own.items() if is_so)} of its own, and the example is not put over it. It is as it was.\n"
                      f"To see the example, take this site away first ({TYPE} setup --local --take-down), or do it in another copy of the folder")
    person = None if hunt.scope and hunt.places and hunt.guidance.strip() else Person(h)
    if person and not (hunt.scope and hunt.places):
        person.search(hunt, None if hunt.scope else scope, None if hunt.places else [
            {"id": None, "name": p.name, "limit": "" if p.limit_km is None else str(p.limit_km), "points": [{"name": q[0], "lat": str(q[1]), "lon": str(q[2])} for q in p.points]} for p in theirs.places])
    if person and not hunt.guidance.strip():
        person.wishes(hunt, theirs.guidance)
    homes = examples.homes()
    ids = {load.new_home_id(next(ad.key for i, ad in homes[name].ads if i not in homes[name].gone)) for name in example_collect.NAMES}

    def there() -> dict[str, dict]:
        held = h.api().properties()
        if not held.ok:
            raise Stopped(f"the site did not say which homes it has: {held}")
        return {row["id"]: row for row in held.data if row["id"] in ids}
    if set(there()) != ids:
        said: list[str] = []
        if load.cmd_load(run.Ctx(root / "out", h.api(), root, say=said.append), example_collect.write(example_collect.NAMES, root / "out"), "mac"):
            raise Stopped("the two homes were not loaded:\n" + "\n".join(said))
    return ("In it are the search and the wishes of Lena and Tom, two made-up people, and two made-up homes.", not all(row.get("verdicts") for row in there().values()))


# ---------------------------------------------------------------- a run

def far(st: dict | None) -> str | None:
    """How far a run is, in words, or None when there is nothing to say yet."""
    if st is None or st["phase"] in ("starting", "ended"):
        return None
    if st["phase"] == "collecting":
        return "reading the property sites that are on"
    left = sum(run._tally(st, e)[4] for e in run.judged(st))
    return "no home waits for a judge" if not st["homes"] else f"{len(st['homes']) - left} of {len(st['homes'])} homes judged"


def once(root: Path, say: Callable[[str], None], cloud: setup.Cloudflare | None = None, needed: Callable[[dict | None], str | None] = lambda st: None) -> str:
    """One run, from the site's start to the run's end: what came of it, in its own summary. `Stopped` says what stood in the way. `needed` is asked once nothing
    else can begin here, with the run that is there: what it says, when it says something, is what came of it, and no run begins."""
    here(root)
    if shutil.which("claude") is None:
        raise Stopped("Claude Code is not here, and a run is a session of it. Get it at https://code.claude.com/docs/en/setup, type `claude` and sign in")
    try:
        on = sources.on()
    except ConfigError as e:
        raise Stopped(str(e)) from None
    with alone(root):
        h = here(root)      # as it is now that nobody else changes it
        ctx = run.Ctx(root / "out", h.api(), root)
        st = run.load(ctx)
        if came := needed(st):
            return came
        setup.for_you_alone(root)
        if start(root, cloud):
            say("The site did not run, and is started.")
        if st is not None and st["phase"] == "ended":      # for half an hour the program takes it for the run of now: kept with the older ones, as `house start` does later
            run._write(run.run_dir(ctx) / "runs" / f"{st['id']}.json", json.dumps(run.archived(st), indent=2, ensure_ascii=False) + "\n")
            (run.run_dir(ctx) / "run.json").unlink(missing_ok=True)
            st = None
        say(("A run was cut off before, and goes on now." if st else f"A run begins. It reads {', '.join(on)} first." if on else
             f"A run begins, on the homes that wait. It looks for no new ads: no property site is on in {setup.MINE}.")
            + " It is a session of Claude Code, and counts for your Claude plan.")
        said, seconds = _session(root, h, collect=bool(on), say=say, ctx=ctx)
        st = run.load(ctx)
    if st is None or st["phase"] != "ended":
        raise Cut(f"the session ended before the run did. {'It said: ' + str(said.get('result'))[:300] if said.get('is_error') else f'What it said is in {LOCAL / RUN_LOG}'}\n"
                  "Type the same again: it goes on where it was")
    if st["status"] != "done":
        raise Stopped(f"the run failed: {st['why']}")
    price = said.get("total_cost_usd")
    return f"{st['summary']}. It took {max(1, round(seconds / 60))} min{f' and ${price:.2f} of models at list price' if price else ''}"


def below(pid: int) -> list[int]:
    """The programs that this one started, and those that they did."""
    rows = [tuple(map(int, line.split())) for line in subprocess.run(["ps", "-Ao", "pid=,ppid="], capture_output=True, text=True).stdout.splitlines()]
    found, more = [], [pid]
    while more := [child for child, parent in rows if parent in more]:
        found += more
    return found


def end(p: subprocess.Popen, grace: float | None = None) -> None:
    """A program that goes on, ended with all that it started: asked first, then made to. It returns within twice the grace, whatever the program does. It has no
    group of its own: so a terminal that is closed, and a scheduler that takes its job away, end it too."""
    if p.poll() is not None:
        return
    grace, theirs = GRACE if grace is None else grace, {pid: _typed(pid) for pid in below(p.pid)}
    p.terminate()
    with contextlib.suppress(subprocess.TimeoutExpired):
        p.wait(grace)
    for pid in (pid for pid, typed in theirs.items() if typed and _typed(pid) == typed):      # a number that another program has by now is left alone
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.kill(pid, signal.SIGKILL)
    if p.poll() is None:
        p.kill()
        with contextlib.suppress(subprocess.TimeoutExpired):
            p.wait(grace)


def session(collect: bool) -> list[str]:
    """Claude Code as a run starts it, with the least that a run needs. A rule against something goes before every rule for it, whoever made that one."""
    return ["claude", "-p", f"Read ROUTINE.md in this folder and follow it exactly{'' if collect else ', but leave --collect out of its first step'}.",
            "--model", setup.MODEL, "--setting-sources", "project", "--strict-mcp-config", "--output-format", "json",
            "--allowedTools", *(f"Bash({run.HOUSE} {typed})" for typed in run.TYPED), "Read", "Agent", *(f"Edit({at})" for at in WRITES),
            "--disallowedTools", *(f"Read({at})" for at in SECRET), *(f"Edit({at})" for at in (*SECRET, *ITS_OWN))]


def _session(root: Path, h: Here, collect: bool, say: Callable[[str], None], ctx: run.Ctx) -> tuple[dict, float]:
    """Claude Code from its start to its end, and how far the run is meanwhile. What it says is kept in a file, and not shown: ads and judges speak in it too."""
    began, told = time.monotonic(), None
    with tempfile.TemporaryFile("w+", encoding="utf-8") as answer, open(h.at / RUN_LOG, "w", encoding="utf-8") as log:
        p = subprocess.Popen(session(collect), cwd=root, stdin=subprocess.DEVNULL, stdout=answer, stderr=log,
                             env={**agents.environment(), "HOUSE_SITE": h.base, "HOUSE_TOKEN": h.held["INGEST_TOKEN"], run.SESSION: "1"})
        try:
            while p.poll() is None:
                if time.monotonic() - began > LONGEST:      # no Cut: nothing takes it up again by itself
                    raise Stopped(f"the run took longer than {LONGEST // 3600} hours and was stopped. To go on with it: {TYPE} run")
                with contextlib.suppress(subprocess.TimeoutExpired):
                    p.wait(1)
                if (now := far(run.load(ctx))) and now != told:
                    say(f"  {time.strftime('%H:%M')}  {now}")
                    told = now
        finally:
            end(p)
        answer.seek(0)
        text = answer.read()
        try:
            said = json.loads(text)
        except ValueError:
            said = {"is_error": True, "result": text.strip()[-300:] or f"nothing (exit code {p.returncode})"}
        log.write(f"\n{said.get('result')}\n")
    return said, time.monotonic() - began


def aloud(text: str) -> None:
    """Said at once, also into a file or to an agent: they too see how far the run is."""
    print(text, flush=True)


def cmd_run(root: Path = setup.ROOT, say: Callable[[str], None] = aloud, cloud: setup.Cloudflare | None = None) -> int:
    try:
        say(f"The run has ended well. {once(root, say, cloud)}.\n\nSee the homes at {door(here(root))}")
    except Stopped as why:
        say(f"stopped: {why}")
        return 1
    except KeyboardInterrupt:
        say("Stopped. Type the same again: the run goes on where it was.")
        return 130
    return 0
