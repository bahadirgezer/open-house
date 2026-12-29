"""`house doctor`: what of the set-up stands in the way, each with what to do about it.

    python -m house doctor --local [--no-models]
    python -m house doctor [--no-models]

It looks and changes nothing. `--local` looks at the site that `house setup --local` made (out/local/); without it, at the one on your Cloudflare account, by the
sign-in that wrangler has there: no token is needed, and none is read. Either way it looks at

    the programs a run needs, and with one short call each at the models that the agents name (`--no-models` leaves the calls out: they count for your plan)
    the site: the names of its secrets, never what they hold; that it answers, asks for a sign-in, and lets no run in without a token
    the database: its tables, and each hunt's share, search, wishes and places
    the last run: when it reached the site, from which commit, and how it ended
    the public services: one real answer from the address registers, the outlines of buildings and the heights

and for the site on an account also at the repository on GitHub, which must not be public, at config/my.toml as it was pushed, since a run in the cloud sees no
other, and whether the account has what site/made.json says was made: the Worker and the database by name and id, the address and the secrets' names. One thing of
it cannot be compared: wrangler does not tell which timers a Worker has. Every deploy sets them from site/wrangler.jsonc. It ends with 0 when all is well, and with 1 when something is not.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable, Iterator, NamedTuple

import httpx

from house import agents, registers, settings, setup, site, sources
from house.place import NoAnswer
from house.setup import held_in as held
from house.sun import maps

LATE = 26 * 3600       # seconds without a run after which a task that runs every day is said to be late


class Found(NamedTuple):
    """One thing looked at. `do`: what to do about it; none when it is well."""
    what: str
    do: str | None = None


# ---------------------------------------------------------------- the programs and the models

def version(*command: str) -> str | None:
    """What a program says of its version; None when it is not there."""
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return None
    found = re.search(r"\d+(\.\d+)+", done.stdout)
    return found[0] if found and not done.returncode else None


def node() -> Found:
    there = version("node", "--version")
    at = tuple(int(n) for n in (there or "0.0").split(".")[:2])
    if there is None or not (at[0] >= 24 or (at[0] == 22 and at[1] >= 18)):
        return Found(f"Node is {'not here' if there is None else 'too old: ' + there}", "get Node 22 or 24 at https://nodejs.org")
    return Found(f"Node {there}")


def programs() -> Iterator[Found]:
    yield node()
    uv, claude = version("uv", "--version"), version("claude", "--version")
    yield Found(f"uv {uv}") if uv else Found("uv is not here", "get it at https://docs.astral.sh/uv/")
    yield Found(f"Claude Code {claude}") if claude else Found("Claude Code is not here, so no home can be judged", "get it at https://code.claude.com/docs/en/setup, then type `claude` and sign in")


def named_models(root: Path) -> dict[str, list[str]]:
    """The models that the agents' files name, each with its agents."""
    out: dict[str, list[str]] = {}
    for file in sorted((root / ".claude" / "agents").glob("*.md")):
        if found := re.search(r"^model:\s*(\S+)\s*$", file.read_text(encoding="utf-8"), re.M):
            out.setdefault(found[1], []).append(file.stem)
    return out


def call(model: str) -> str | None:
    """One short question to a model, from an empty folder and with nobody's settings. None when it answered, else what was said."""
    with tempfile.TemporaryDirectory() as empty:
        try:
            done = subprocess.run(["claude", "-p", "Answer with the word ok.", "--model", model, "--setting-sources", "project", "--strict-mcp-config", "--output-format", "json"],
                                  cwd=empty, env=agents.environment(), capture_output=True, text=True, timeout=120)
            said = json.loads(done.stdout)
        except (OSError, subprocess.SubprocessError) as e:
            return type(e).__name__
        except ValueError:
            return (done.stdout + done.stderr).strip()[-200:]
    return str(said.get("result"))[:200] if done.returncode or said.get("is_error") else None


def ahead(root: Path) -> str:
    """What is said before the models are asked. The price was $0.10 six times out of six on 29 December 2026, by the tokens that Claude Code noted."""
    return f"Each of the {len(named_models(root))} models that a run uses is asked for one word. That counts towards your Claude plan: about $0.10 at list price in all."


def models(root: Path) -> Iterator[Found]:
    named = named_models(root)
    with ThreadPoolExecutor(len(named) or 1) as pool:
        for (model, who), wrong in zip(named.items(), pool.map(call, named)):
            yield (Found(f"{model} does not answer, and it is the model of {', '.join(who)}: {wrong}", "type `claude`: are you signed in, and does /model offer it on your plan?")
                   if wrong else Found(f"{model} answers"))


# ---------------------------------------------------------------- the site

def named(required: list[str], there: set[str], put: str) -> Found:
    """The secrets the site needs, by name. `put`: how one is put there."""
    if gone := [name for name in required if name not in there]:
        return Found(f"no secret {', '.join(gone)}: missing or empty", put)
    return Found(f"its {len(required)} secrets are there")


def answers(base: str, token: str | None, start: str, transport: httpx.BaseTransport | None = None) -> Iterator[Found]:
    """What the site says to somebody without a session, to a run without the token, and to one with it. `start`: how it is started, or sent."""
    with httpx.Client(base_url=base, transport=transport, timeout=30) as web:
        try:
            first, door, bare = web.get("/"), web.get("/login/"), web.get("/api/state", params={"kind": "meta"})
        except httpx.TransportError as e:
            yield Found(f"{base} does not answer ({type(e).__name__})", f"start it: {start}")
            return
    if first.status_code == 503 and "not configured" in first.text:
        yield Found(f"{base} answers, and is shut: it was started while a secret was missing or empty", f"start it again: {start}")
        return
    if first.status_code != 303 or not first.headers.get("location", "").startswith("/login/"):
        yield Found(f"{base} does not ask for a sign-in (HTTP {first.status_code}): that is another program", "stop that program, then start the site; or give the site another port: uv run python -m house setup --local --port 8790")
        return
    if door.status_code != 200 or not ('name="password"' in door.text or 'name="email"' in door.text):
        yield Found(f"{base} answers, but its sign-in page does not come (HTTP {door.status_code})", "look at what the site says where it runs")
        return
    yield Found(f"{base} answers, and asks for a sign-in")
    if bare.status_code != 401:
        yield Found(f"/api answers a run without a token (HTTP {bare.status_code}, and it should be 401)", "take the site down until you know why")
        return
    yield Found("/api refuses a run without the token")
    if token:
        meta = site.Site(base, token, transport=transport).meta()
        if meta.outcome == site.UNAUTHORIZED:
            yield Found("/api refuses the token too: the site was started with another one", f"start the site again: {start}")
        elif not meta.ok:
            yield Found(f"/api takes the token, but cannot say how things stand: {meta}", "look at what the site says where it runs. Is its database there?")
        elif meta.data.get("contract") != site.CONTRACT:
            yield Found(f"the site speaks contract {meta.data.get('contract')} and the program {site.CONTRACT}", "bring both to the same version")
        else:
            yield Found("/api lets the run in with it")


# ---------------------------------------------------------------- the database

HUNTS = """SELECT h.name, h.budget_share AS share, json_array_length(h.places) AS places, EXISTS (SELECT 1 FROM scopes s WHERE s.hunt_id = h.id) AS search,
 COALESCE((SELECT trim(p.text) <> '' FROM preferences p WHERE p.hunt_id = h.id ORDER BY p.version DESC LIMIT 1), 0) AS wishes FROM hunts h ORDER BY h.made_at"""
LAST = "SELECT id, status, started, finished, lease_until, summary, sha FROM runs WHERE kind <> 'mac' ORDER BY started DESC LIMIT 1"
Rows = Callable[[str], subprocess.CompletedProcess]


def database(root: Path, ask: Rows, make: str) -> Iterator[Found | list]:
    """Its tables and its hunts. The last thing given is the last run's row, in a list, for `last_run`. `make`: how the tables are made."""
    said = ""

    def rows(sql: str) -> list[dict] | None:
        nonlocal said
        done = ask(" ".join(sql.split()))
        said = done.stdout + done.stderr
        try:
            return json.loads(done.stdout)[0]["results"] if not done.returncode else None
        except (ValueError, LookupError):
            return None
    made = rows(setup.APPLIED)
    if made is None and "no such table" in said:
        yield Found("the database has no tables", make)
        return
    if made is None:        # nothing is known of it then: never a reason to make it anew
        yield Found(f"the database could not be asked: {' '.join(said.split())[-300:] or 'wrangler said nothing'}", "mend that, or what is named above, and look again")
        return
    here, there = {f.name for f in (root / "site" / "migrations").glob("*.sql")}, {row["name"] for row in made}
    if newer := sorted(there - here):
        yield Found(f"this folder is older than what runs: the database has {', '.join(newer)}, and the folder does not", "get the newer code first: git pull")
        return
    if late := sorted(here - there):
        yield Found(f"the database is older than the code: {', '.join(late)} is still to be done", make)
        return
    hunts, last = rows(HUNTS), rows(LAST)
    if hunts is None or last is None:
        yield Found("the database's tables are not as this code has them", make)
        return
    yield Found("the database has all its tables")
    if not hunts:
        yield Found("there is no hunt", "make one under House hunts and people")
    for h in hunts:
        wrong = [Found(f"{h['name']}: {what}", do) for ok, what, do in (
            (h["share"], "its share of a run is 0, so no scheduled run judges for it", "give it a share under House hunts and people"),
            (h["search"], "it has no search, so nothing is looked for", "set one under The search"),
            (h["wishes"], "it has no wishes, so nothing is judged", "write them under Guidance"),
            (h["places"], "it has no place, so nothing is judged", "add one under The search")) if not ok]
        yield from wrong or [Found(f"{h['name']}: a share of {h['share']}, a search, wishes and {h['places']} place{'s' if h['places'] > 1 else ''}")]
    yield last


def ago(ms: int, now: float) -> str:
    minutes = max(0, int(now - ms / 1000)) // 60
    return f"{minutes} min" if minutes < 120 else f"{minutes // 60} h" if minutes < 72 * 60 else f"{minutes // 1440} days"


def last_run(root: Path, last: list[dict], now: float, none: str, late: str | None, elsewhere: str) -> Iterator[Found]:
    """When a run last reached the site, from which commit, and how it ended. `none`: what to do when none ever did; `late`: when none came for a day, if
    one should; `elsewhere`: when it ran on code that this folder does not have."""
    if not last:
        yield Found("no run has ever reached the site", none)
        return
    [r] = last
    when = f"the last run reached the site {ago(r['started'], now)} ago"
    if r["status"] == "running":
        if (r["lease_until"] or 0) < now * 1000:
            yield Found(f"{when} and never ended", "look at where it ran, then start another: it does not stand in the way")
        else:
            yield Found(f"{when} and is still going")
        return
    if r["status"] == "failed":
        yield Found(f"{when} and failed: {r['summary'] or 'it did not say why'}", "mend what it says, then run again")
        return
    if r["sha"] and subprocess.run(["git", "cat-file", "-e", f"{r['sha']}^{{commit}}"], cwd=root, capture_output=True).returncode:
        yield Found(f"{when}, on a commit that this folder does not have ({r['sha'][:12]})", elsewhere)
        return
    if late and now - r["started"] / 1000 > LATE:
        yield Found(f"{when}, and one should come every day", late)
        return
    yield Found(f"{when}{', on commit ' + r['sha'][:12] if r['sha'] else ''}, and ended well: {r['summary'] or 'nothing to say'}")


# ---------------------------------------------------------------- the public services

BUILDINGS = {"Flanders": ("2000", "Hanzestedenplaats", "1"), "Brussels": ("1000", "Rue Montagne de la Cour", "2")}      # two museums


def services() -> Iterator[Found]:
    """One real answer from each, about two public buildings."""
    wait = "a public service is down now and then: look again later. A run goes on without it and asks again another day"
    for where, (postcode, street, number) in BUILDINGS.items():
        said = registers.building(postcode, street, number, None)
        if said.outcome != registers.FOUND or said.lat is None:
            yield Found(f"the address register of {where} does not answer as it should ({said.outcome})", wait)
            continue
        x, y = maps.to_lambert(said.lat, said.lon)
        for what, look in (("the outlines of buildings", lambda: maps.around(x, y, 40)), ("the heights", lambda: maps.heights(maps.SURFACE, x, y, 64, 1))):
            try:
                look()
            except NoAnswer as e:
                yield Found(f"{where}: {what} do not come ({e})", wait)
                break
        else:
            yield Found(f"{where}: the address register, the outlines and the heights answer")


# ---------------------------------------------------------------- the repository, for a run in the cloud

def repository(root: Path, transport: httpx.BaseTransport | None = None) -> Iterator[Found]:
    """Whether somebody who is not signed in can see it."""
    name = setup.origin(root)
    if name is None:
        yield Found("this folder has no repository on GitHub, and a run in the cloud has nothing to clone", "make a private one of your own and push there: docs/hunt.md")
        return
    try:
        with httpx.Client(transport=transport, timeout=30) as web:
            seen = web.get(f"https://api.github.com/repos/{name}", follow_redirects=True).status_code
    except httpx.TransportError as e:
        seen = type(e).__name__
    if seen == 200:
        yield Found(f"{name} on GitHub is public: anybody can read your settings there", "make it private: on GitHub, Settings, General, Change visibility. If it is a fork, make a new repository instead")
    elif seen == 404:
        yield Found(f"{name} on GitHub is not public")
    else:
        yield Found(f"GitHub did not say whether {name} is public ({seen})", "look yourself, signed out, whether its page opens")


def pushed(root: Path, address: str) -> Iterator[Found]:
    """config/my.toml as the default branch on GitHub has it."""
    git = lambda *args: subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)     # noqa: E731
    fetched = git("fetch", "--quiet", "origin", "HEAD")
    if fetched.returncode:
        yield Found("what was pushed could not be read from GitHub", "try `git fetch origin` and see what it says")
        return
    push = f"commit {setup.MINE} and push it to the default branch"
    there = git("show", f"FETCH_HEAD:{setup.MINE}")
    if there.returncode:
        yield Found(f"{setup.MINE} was never pushed: a run in the cloud has no settings", push)
        return
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "my.toml"
        file.write_text(there.stdout, encoding="utf-8")
        try:
            s = settings.read(file)
        except settings.ConfigError as e:
            yield Found(f"{setup.MINE} as pushed is wrong: {str(e).removeprefix(str(file)).lstrip(': ')}", f"mend it, then {push}")
            return
    yield from chosen(s, " as pushed", push)
    if s.site != address:
        yield Found(f"{setup.MINE} as pushed says that the site is at {s.site}, and it is at {address}", f"mend `site`, then {push}")
    here = root / setup.MINE
    if here.exists() and here.read_text(encoding="utf-8") != there.stdout:
        yield Found(f"{setup.MINE} here differs from the one that was pushed, and the cloud goes by that one", push)


def chosen(s: settings.Settings, which: str, then: str) -> Iterator[Found]:
    """The readers that are on, and who asks."""
    if not s.on:
        yield Found(f"{setup.MINE}{which}: no reader is on, so no property site is read", f"name those you want in `on`, then {then}")
    elif strange := [name for name in s.on if name not in sources.SOURCES]:
        yield Found(f"{setup.MINE}{which}: no reader is called {', '.join(strange)}", f"there are {', '.join(sources.SOURCES) or 'none'}; mend `on`, then {then}")
    elif s.contact == settings.read(setup.ROOT / setup.MINE_EXAMPLE).contact:
        yield Found(f"{setup.MINE}{which}: `contact` is still the example's, so a site cannot reach you", f"put your own there, then {then}")
    else:
        yield Found(f"{setup.MINE}{which}: {len(s.on)} reader{'s are' if len(s.on) > 1 else ' is'} on, and who asks is said")


# ---------------------------------------------------------------- all of it

def the_rest(root: Path, ask: Rows, make: str, now: float, **run: str | None) -> Iterator[Found]:
    for found in database(root, ask, make):
        if isinstance(found, list):
            yield from last_run(root, found, now, **run)
        else:
            yield found


def local(root: Path, cloud: setup.Cloudflare, transport: httpx.BaseTransport | None = None) -> Iterator[Found]:
    from house import daily, here
    at = root / setup.LOCAL
    whole = "type: uv run python -m house setup --local. It makes what is missing and keeps what is in the database"
    if not (at / setup.HELD).exists() or not (at / setup.CONFIG).exists():
        yield Found("there is no local site", "make it: uv run python -m house setup --local")
        return
    s = setup.settings_at(root, setup.LOCAL / setup.CONFIG)
    has = held(at / setup.HELD)
    names = named(s["secrets"]["required"], {name for name, value in has.items() if value}, whole)
    yield names
    if not names.do:        # without them the site is shut: what it says adds nothing
        started = transport or here.started(here.here(root))      # what somebody else started there is shown no token
        well = True
        for found in answers(s["vars"]["SITE_URL"], has.get("INGEST_TOKEN") if started else None, setup.START, transport):
            yield found
            well = well and not found.do
        if well and not started:
            yield Found("this command did not start what answers there. So it was not shown the token, and a run stops at it",
                        f"if it is this site in a terminal, press Ctrl-C there. If not, stop that program. Then start the site: {setup.START}")
    if (root / setup.MINE).exists():      # a local run needs it only once it reads property sites
        try:
            yield from chosen(settings.read(root / setup.MINE), "", "start the run again")
        except settings.ConfigError as e:
            yield Found(f"{setup.MINE} is wrong: {str(e).removeprefix(str(root / setup.MINE)).lstrip(': ')}", "mend it")
    yield from the_rest(root, lambda sql: cloud.here("d1", "execute", setup.database_of(s)["database_name"], "--config", str(at / setup.CONFIG), "--json", "--command", sql), whole, time.time(),
                        none="let one begin: uv run python -m house run", late=daily.late(root), elsewhere="no harm on this computer. In the cloud it would say that another repository ran")


NEVER = """these three go wrong, in this order. Look at each on claude.ai:
         1. the environment's network access is not Full
         2. the network secret is missing, names another site than {host}, or its value begins with the word Bearer
         3. the task has another repository than {repo}, or what it needs was not pushed
      `uv run python -m house setup --task` prints every field again"""


def as_recorded(root: Path, cloud: setup.Cloudflare, made: dict) -> Iterator[Found | set]:
    """Whether the account has what site/made.json says was made. The last thing given, when it has, is the names of the Worker's secrets, in a set."""
    try:
        has_database, there = setup.still_ours(root, cloud, made)
        if not has_database or there is None:
            yield Found(f"your account has no {'Worker' if has_database else 'database'} called {made['name']}, and {setup.MADE} says that one was made",
                        "is another account signed in? Else send the site again: uv run python -m house setup")
            return
        runs_at = setup.bound(cloud, made["name"]).get("SITE_URL")
    except setup.Stopped as why:
        yield Found(str(why), "nothing is sent and nothing deleted while this is so")
        return
    if runs_at != made["address"]:
        yield Found(f"the Worker that runs takes its address for {runs_at}, and {setup.MADE} says {made['address']}", "send the site again: uv run python -m house setup")
    else:
        yield Found(f"your account has what {setup.MADE} says: the Worker {made['name']}, its database and its address")
    yield there


def on_account(root: Path, cloud: setup.Cloudflare, transport: httpx.BaseTransport | None = None) -> Iterator[Found]:
    yield from repository(root, transport)
    made = setup.recorded(root)
    if made is None and (root / setup.REAL).exists():
        yield Found(f"{setup.REAL} is there and {setup.MADE} is not, so nothing says that `house setup` made this site", "put it back if it was lost: git log -- site/made.json")
        return
    if made is None or not made["address"]:
        yield Found("there is no site yet, or its set-up was cut off", "make it: uv run python -m house setup")
        return
    address, name = made["address"], made["name"]
    yield from pushed(root, address)
    setup.signed_in(cloud)
    there = None
    for found in as_recorded(root, cloud, made):
        if isinstance(found, set):
            there = found
        else:
            yield found
    if there is None:
        return
    names = named(made["secrets"], there, "put it, with a value of your own: (cd site && corepack pnpm exec wrangler secret put NAME)")
    yield names
    send = "uv run python -m house setup"
    yield from answers(address, None, send, transport)
    host = address.split("://", 1)[1]
    never = NEVER.format(host=host, repo=setup.origin(root) or "your own")
    yield from the_rest(root, lambda sql: cloud.there("d1", "execute", name, "--remote", "--json", "--command", sql), send, time.time(), none=never,
                        late=f"look at the task's runs on claude.ai: is it switched on? Else {never}",
                        elsewhere="is it your repository that the task names? If you pushed from another computer, `git fetch` first")


def which(root: Path, here: bool) -> str:
    """The hunt that is looked at, by its name."""
    if here:
        return f"The local site, in {setup.LOCAL}/."
    made = setup.recorded(root)
    return f"The hunt {made['name']}, at {made['address'] or 'an address not yet known'}." if made else "No hunt on an account yet."


def cmd_doctor(here: bool = False, ask_models: bool = True, root: Path = setup.ROOT, say: Callable[[str], None] = print,
               transport: httpx.BaseTransport | None = None, cloud: setup.Cloudflare | None = None, outside: bool = True) -> int:
    """`outside`: whether this computer's programs and the public services are looked at too."""
    cloud, wrong = cloud or setup.Cloudflare(root), 0

    def all_() -> Iterator[Found]:
        if outside:
            yield from programs()
            if ask_models and shutil.which("claude"):
                say(f"      {ahead(root)} Add --no-models to leave that out.")
                yield from models(root)
        yield from (local if here else on_account)(root, cloud, transport)
        if outside:
            yield from services()
    try:
        say(which(root, here) + "\n")
        for f in all_():
            say(f"NO    {f.what}\n      -> {f.do}" if f.do else f"well  {f.what}")
            wrong += bool(f.do)
    except setup.Stopped as why:
        say(f"NO    {why}")
        wrong += 1
    say(f"\n{wrong} thing{'s' if wrong > 1 else ''} to mend." if wrong else "\nAll well.")
    return 1 if wrong else 0
