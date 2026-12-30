"""The run: collect, load and judge, or only judge what is on the site.

A small state machine kept in ``out/run/run.json``. ``house next`` prints exactly one instruction
and does nothing irreversible itself; every other command checks that it is the step the run
expects, and refuses with what is expected instead. Killed anywhere and called again, the run
carries on and sends nothing twice: before a write it notes that the write is under way, and on
coming back it asks the site whether the write landed before sending it again.

    start            take the lease, pull meta and the homes, decide the queue; the homes the hunt's own
                     lines leave out (house/rules.py) are sent as screen verdicts at once
    start --collect  take the lease; the queue waits for the sources:
      fetch mail     (the mail courier saves the new alert mails for the collect)
      gather         every source of the search read in the background, waited for eight minutes
                     a step; then loaded into this run
      dedupe --run   homes stored twice joined, in this run's lease; then the queue decided as
                     `start` decides it (house/upkeep.py)
    judge screen <hunt>   (a hunt's screener reads every home it assesses, one line each, against its guidance)
    screen           check its answer; send the homes it left out as screen verdicts
    photos <hunt>:<home>... each home's input for its hunt (exact text, hashed) and its photos on disk
    judge <home> <stage> <hunt>   (the model's turn: a subagent writes its answer)
    verdicts         check every answer the judges wrote; send them, each with its input, in one batch
    verdict <hunt> <home> --stage S --file F   the same for one answer, by hand
    compare --run    a collecting run, after its last judge: the photos of the pairs that wait for an answer, a sheet a side
    compare <n>      (the model's turn: a reader says whether each pair looks like one home or two)
    compared         check what the readers wrote; it is stored beside the questions and joins nothing (house/look.py)
    addresses --run  then homes' addresses in the official register
    place --run      then what each home's address hides, from the map services (house/upkeep.py)
    sun --run        then how much sun its sides get, from the maps of buildings and heights (house/sun/step.py)
    readings --run   then which rooms it has and which photo shows which, for the homes worth opening (house/readings.py):
      reading <home>   (the model's turn: one looks at all its photos, and names its rooms)
      check <home>     (at the same time another, who knows nothing of the first, sorts the same photos)
      examine <home>   (where the two differ, or the ad's facts or the plan do: a third settles just that)
    rooms --run      then on which of the building's sides those rooms are (house/sun/rooms.py):
      rooms <home>   (a reader each: a subagent looks at the photos beside the maps, and writes its answer)
    finish           end the run as done, with a summary
    fail "<why>"     end the run as failed, at any point: the lease is freed at once

Every hunt the site lists is judged in turn, in the site's order, each by its own judge, within its
share of the run's BUDGET and FINALS_PER_RUN plus what the hunts before it left; a window never holds
two hunts' homes. Homes are judged in windows of AT_ONCE: their photos in one step, their judges all at once (one
home per judge: homes in one context would read each other's photos again at every step), their
answers in one step. A session pays for its steps (it reads its whole context again at each), so
fewer, wider steps are cheaper. Every assessment of the run comes first; then the final calls, at
most FINALS_PER_RUN, to the opportunities with the best assessor score. An opportunity left
without its final call is "unsettled": the next run gives it its final first. A maybe given from a home's
reading that comes near the opportunities is not sent: the home waits for its window again, on its photos (`_look`).

A judge sees only its own hunt. The run keeps its state and every hunt's homes as read in out/run/,
where no judge reads (.claude/hooks/run_agents.py). Before each window and each screen, `stage` wipes
out/judge/ and writes there that hunt's guidance, as the run holds it, and that window's files alone.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Iterable
from urllib.parse import urlsplit

import httpx

from house import checks, hunts, judge, judge_reading, load as loader, photos, place as places, reading, registers, rules, schema, screen, settings, site, sources, vat
from house.fetch import USER_AGENT
from house.site import Site
from house.sources.base import LISTED
from house.sun import maps, orient

HOUSE = "uv run python -m house"   # uv makes the environment first: the cloud's sessions have none
LEASE_MINUTES = 45            # what one write holds the run's place for, on the site too
RENEW_BELOW = 15 * 60_000     # the photos step renews the lease when less than this is left
RECENT = 30 * 60_000          # a run that ended this recently is the one `next` reports as done
MAX_ASKS = 2                  # a judge is asked at most twice for one home and stage
MAX_SITE_ERRORS = 3           # failed sends (5xx, dead connection) before the run gives up
BUDGET = 90                   # homes assessed a run: leave room to work through the queue as new homes arrive
AT_ONCE = 5                   # homes judged at the same time
MOST_AT_ONCE = 20             # as many as a round by hand may ask for: one command fetches the photos of them all, a second each
READ_AHEAD = 8                # read homes in parallel so the queue leaves time for decisions within the command timeout
FINALS_PER_RUN = 27           # Opus final calls a run makes, to the best opportunities; the rest wait
AGENTS = {"assess": "assessor", "final": "final-call", "screen": "screener", "compare": "comparer"}
SIDES, WRONG = "sides.json", "problems.txt"   # what a reader of rooms writes, and what was wrong with its last answer
SCREEN = "screen"             # the screen's place in a judge step: it judges many homes at once
DROPS_A_BATCH = 20            # homes left out, each with its input, in one batch
PRINTS_A_BATCH = 50           # photo prints in one batch: the site takes 50 rows
VERDICTS_A_BATCH = 5          # a window's answers, each with its input, in one batch: ten of the site's fifty rows
GATHER_POLL = 10              # seconds between looks at the collect under way
GATHER_POLLS = 48             # looks a gather step makes: eight minutes, inside the ten a command may take
COLLECT_TRIES = 2             # a collect that ends without its output is started once more
COLLECT_MAX = 100 * 60_000    # a collect still running after this is stopped being waited for (the readers' own tests hold it to what their searches take)
MAX_DETAILS = 250             # ads a source reads in full in one run; the rest are read by the next
UPKEEP = ("dedupe", "compare", "addresses", "place", "sun", "readings", "rooms")   # a collecting run's upkeep: dedupe after the load, the others after the judging
AFTER_JUDGING = ("compare", "addresses", "place", "sun", "readings", "rooms")
# Steps a run takes only when the site names them: one from before a step refuses its report, and one that holds a step back leaves it out (site/worker/store.ts HELD_BACK).
# All that the session of a run types after `python -m house`: the routine's first step, and what `next` prints (`instruction`). For a * stand the homes or the reason
# that `next` puts there. `house run` gives its session the right to these and no others (house/here.py), and with SESSION in its environment the program itself
# refuses it every other command: in a folder that somebody trusts, the repository's own settings would allow them all.
TYPED = ("start", "start --collect", "next", "gather", "screen", "photos *", "verdicts", "compared", *(f"{name} --run" for name in UPKEEP), "finish", "fail *")
SESSION = "HOUSE_RUN_SESSION"
ASKED_FOR = ("compare", "sun", "readings", "rooms")
ASK_TIMEOUT = 10              # seconds the register or a map service gets to answer the run (by hand: 20 and 30)
LEFT = "a run begun by an older version of this program was left; start again"
# The site's refusals of the run itself, or of the contract: its head, its hunts, the contract it says.
RUNS_FAULT = re.compile(r'(run[.:]|a batch needs a "run"|contract |this site speaks contract )')   # a run.json of contract 1: it speaks to no site now
UNKNOWN_STEP = re.compile(r'run: "(\w+)" is not a step of the run')      # the one report for which it refuses the whole head


def _now_ms() -> int:
    return int(time.time() * 1000)


def git_sha(root: Path = judge.ROOT) -> str | None:
    try:
        r = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=root, capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    return r.stdout.strip() or None if r.returncode == 0 else None


def code_state(root: Path = judge.ROOT) -> dict | None:
    """What the run's code is, as git sees it: HEAD, and every file that differs from it, that git
    neither tracks nor ignores, or that git is told not to look at, each by the hash of its bytes. The run takes this measure when it
    starts and again before every step: judges read text that strangers wrote, and a step runs the
    code of this checkout. out/ is ignored, so what the run and its agents write there is not code. None when
    git cannot say: no git, or no repository."""
    try:
        head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True, timeout=30)
        status = subprocess.run(["git", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"],
                                cwd=root, capture_output=True, timeout=60)
        tracked = subprocess.run(["git", "ls-files", "-v", "-z"], cwd=root, capture_output=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return None
    if head.returncode or status.returncode or tracked.returncode:
        return None
    paths = [entry[3:] for entry in status.stdout.split(b"\0") if len(entry) > 3]
    # A file git is told not to look at is tagged S (skip-worktree) or in lower case (assume-unchanged):
    # `git status` says nothing of a change to it, so it is measured whatever its state.
    paths += [entry[2:] for entry in tracked.stdout.split(b"\0") if len(entry) > 2 and (entry[:1] == b"S" or entry[:1].islower())]
    files = {}
    for raw in paths:
        path = raw.decode("utf-8", "surrogateescape")
        try:
            files[path] = hashlib.sha256((root / path).read_bytes()).hexdigest()[:16]
        except IsADirectoryError:
            files[path] = "a directory"
        except OSError:
            files[path] = "gone"
    return {"head": head.stdout.strip(), "files": files}


def _code_moved(ctx: Ctx, st: dict) -> str | None:
    """Why the run must not go on because its code is not what it started with; None when it is,
    or when the run started before it took that measure."""
    if "code" not in st or st["code"] is None:
        return None
    was, now = st["code"], ctx.code(ctx.root)
    if now is None:
        return "git cannot say what the run's code is now, so the next step cannot be trusted to run it"
    if now == was:
        return None
    moved = sorted({p for p in was["files"].keys() | now["files"].keys() if was["files"].get(p) != now["files"].get(p)})
    what = ([f"the commit (HEAD {was['head'][:7]} is now {now['head'][:7]})"] if now["head"] != was["head"] else []) + moved
    return (f"the run's code changed during the run: {', '.join(what[:8])}{' and more' if len(what) > 8 else ''}. "
            "The next step would run it, so nothing more is done; start again from a clean checkout")


def may_type(words: list[str]) -> bool:
    """Whether the session of a run types this after `python -m house`."""
    return any(words == typed.split() or typed.endswith(" *") and len(words) > 1 and words[0] == typed.split()[0] for typed in TYPED)


def _spawn(argv: list[str], log: Path) -> int:
    """Start a command that outlives the step that started it: its own session, its output to `log`. It is the program's own, so the session's limits are not its."""
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "ab") as f:
        p = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT, start_new_session=True, env={k: v for k, v in os.environ.items() if k != SESSION})
    return p.pid


def _alive(pid: int) -> bool:
    try:
        if os.waitpid(pid, os.WNOHANG)[0]:   # started by this step and ended: reaped here
            return False
    except ChildProcessError:               # started by an earlier step: not this one's to wait for
        pass
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


_services: httpx.Client | None = None


def services() -> httpx.Client:
    """Share one client across register and map requests for the duration of the command.
    Reuse each connection while the service keeps it open. Opening a connection can take
    the whole ASK_TIMEOUT, leaving less time to look up other homes."""
    global _services
    if _services is None:
        _services = httpx.Client(headers={"User-Agent": USER_AGENT, "Accept": "application/json"}, timeout=ASK_TIMEOUT)
    return _services


def _ask_register(url: str, params: dict):
    """One question to the official register, as the run asks it."""
    return registers.ask(url, params, ASK_TIMEOUT, client=services())


def _resolve(postcode, street, number, box, near=None) -> registers.Official:
    """The official register, as the run asks it."""
    return registers.resolve(postcode, street, number, box, near, get=_ask_register)


def _building(postcode, street, number, box, near=None) -> registers.Official:
    """Which building an address is in, for the sun, as the run asks it."""
    return registers.building(postcode, street, number, box, near, get=_ask_register)


def _ask_place(url: str, params: dict, post: bool = False):
    """A map service, as the run asks it."""
    return places.ask(url, params, post, timeout=ASK_TIMEOUT, client=services())


def _ask_sun(url: str, params):
    """A map of buildings or of heights: these answer in a second or two, and now and then in twenty."""
    return maps.fetch(url, params, services())


@dataclass
class Ctx:
    out: Path
    site: Site
    root: Path = judge.ROOT
    now: Callable[[], int] = _now_ms
    sha: Callable[[], str | None] = git_sha
    photo_client: httpx.Client | None = None
    sleep: Callable[[float], None] = time.sleep
    say: Callable[[str], None] = print
    spawn: Callable[[list[str], Path], int] = _spawn
    alive: Callable[[int], bool] = _alive
    code: Callable[[Path], dict | None] = code_state
    cases: Path = Path("eval")    # house eval's cases (house/evals.py): gitignored, never committed
    resolve: Callable = _resolve          # the official register, for `addresses --run`
    building: Callable = _building        # the same, asked which building it is, for `sun --run`
    place_get: Callable = _ask_place      # the map services, for `place --run`
    sun_get: Callable = _ask_sun          # the maps of buildings and heights, for `sun`

    @classmethod
    def from_env(cls) -> Ctx:
        return cls(Path(os.environ.get("HOUSE_OUT", "out")), Site.from_env(), cases=Path(os.environ.get("HOUSE_EVAL", "eval")))


# ---------------------------------------------------------------- state and paths

def load(ctx: Ctx) -> dict | None:
    for path in (run_dir(ctx) / "run.json", ctx.out / "run.json"):   # the second, where older runs kept it
        try:
            st = json.loads(path.read_text(encoding="utf-8"))
            break
        except FileNotFoundError:
            continue
    else:
        return None
    if "hunts" not in st and st.get("phase") != "ended":
        # Left by a run of contract 1, under way: none of its steps can be taken now, and nothing of it
        # is read further. It is a run that ended; `start` keeps it with the others and begins anew.
        st.update(phase="ended", status="left", ended_at=ctx.now(), summary=None, why=LEFT)
    return st


def save(ctx: Ctx, st: dict) -> None:
    _write(run_dir(ctx) / "run.json", json.dumps(st, indent=2, ensure_ascii=False) + "\n")


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = path.with_name(path.name + ".tmp")
    draft.write_text(text, encoding="utf-8")
    draft.replace(path)


def run_dir(ctx: Ctx) -> Path:
    """The run's state (run.json, and runs/ for the runs that ended) and every hunt's homes as read,
    with their answers, notes and names: no judge reads here (.claude/hooks/run_agents.py)."""
    return ctx.out / "run"


def hunt_dir(ctx: Ctx, st: dict, hunt: str) -> Path:
    """What the run keeps of one hunt: its screen's rows and answers, and its homes."""
    return run_dir(ctx) / st["id"] / hunt


def home_dir(ctx: Ctx, st: dict, hunt: str, home_id: str) -> Path:
    """One hunt's home as the run read it (home.json), its input (stored.json, input.json), and the
    answers its judges gave: sent, refused, and what was wrong with them."""
    return hunt_dir(ctx, st, hunt) / home_id


def judge_dir(ctx: Ctx, st: dict, hunt: str, home_id: str) -> Path:
    """Where one hunt's judge reads one home while its window is staged (`stage`), and writes its answer."""
    return ctx.out / "judge" / st["id"] / hunt / home_id


def photo_dir(ctx: Ctx, home_id: str) -> Path:
    """A home's photos, fetched once for every hunt that judges it: they hold no hunt's words."""
    return ctx.out / "photos" / home_id


def rooms_dir(ctx: Ctx, st: dict, home_id: str) -> Path:
    """What the reader of one home's rooms is shown, and where it writes its answer (house/sun/rooms.py); and before it the three that read its photos, each
    in a folder of its own in it (house/readings.py)."""
    return ctx.out / "rooms" / st["id"] / home_id


def answer_path(ctx: Ctx, st: dict, hunt: str, home_id: str, stage: str) -> Path:
    return judge_dir(ctx, st, hunt, home_id) / f"{stage}.json"


def screen_rows(ctx: Ctx, st: dict, hunt: str) -> Path:
    return ctx.out / "judge" / st["id"] / hunt / "screen.txt"


def screen_answer(ctx: Ctx, st: dict, hunt: str) -> Path:
    return ctx.out / "judge" / st["id"] / hunt / "screen.json"


def compare_dir(ctx: Ctx, st: dict) -> Path:
    """The pairs a reader looks at, a folder a reader, as the run keeps them."""
    return run_dir(ctx) / st["id"] / "compare"


def compare_staged(ctx: Ctx, n: int) -> Path:
    return ctx.out / "judge" / f"compare-{n}"


def compare_answer(ctx: Ctx, n: int) -> Path:
    return compare_staged(ctx, n) / "compare.json"


def mail_dir(ctx: Ctx) -> Path:
    return ctx.out / "mail"


def collect_file(ctx: Ctx, st: dict, suffix: str = ".json") -> Path:
    return ctx.out / "collect" / f"{st['id']}{suffix}"


def search_file(ctx: Ctx, st: dict) -> Path:
    """The search the collect reads, as the run read it at its start (`house collect --search`): an
    edit on the site during the run reaches the next run."""
    return run_dir(ctx) / st["id"] / "search.json"


def guidance_path(ctx: Ctx, st: dict, hunt: str) -> Path:
    """The hunt's guidance as its judges read it, while its window or screen is staged (`stage`),
    written from the text the run holds."""
    return ctx.out / "judge" / st["id"] / hunt / "guidance.md"


def stage(ctx: Ctx, st: dict, hunt: str, homes: list[str]) -> None:
    """Before each window and each screen: out/judge/ wiped, then the hunt's guidance as the run holds
    it, and this window's files alone, written there: each home's input, the assessor's verdict for a
    final, the problems of an answer refused before; or, for the screen (`homes` is [SCREEN]), its
    rows. Whatever a judge may read of the run is there, and nothing of another hunt is."""
    _unstage(ctx)
    e = _entry(st, hunt)
    _write(guidance_path(ctx, st, hunt), e["guidance"])
    if homes == [SCREEN]:
        names = ["screen.txt", *(["screen.problems.txt"] if e["screen"]["refused"] else [])]
        for name in names:
            _copy(hunt_dir(ctx, st, hunt) / name, screen_rows(ctx, st, hunt).with_name(name))
        return
    for home_id in homes:
        h = _home(st, hunt, home_id)
        s = owed(h, st)
        for name in ("input.json", *([f"{s}.problems.txt"] if h["stages"][s]["refused"] else [])):
            _copy(home_dir(ctx, st, hunt, home_id) / name, judge_dir(ctx, st, hunt, home_id) / name)
        if s == "final":      # the photos by the numbers of its own files: an assessor who opened none counted the reading's
            v = _assessors(ctx, st, h)
            if v.get("checks"):
                v["checks"] = checks.given(v["checks"], _shown(ctx, st, h, s)[1])
            _write(judge_dir(ctx, st, hunt, home_id) / "assessor.json", json.dumps(v, indent=2, ensure_ascii=False) + "\n")


def _assessors(ctx: Ctx, st: dict, h: dict) -> dict:
    """The assessor's verdict that a home's final call weighs, its things to check looked up already: of this run, or of the one that gave it."""
    return json.loads((home_dir(ctx, st, h["hunt"], h["id"]) / "assessor.json").read_text(encoding="utf-8"))


def _shown(ctx: Ctx, st: dict, h: dict, stage: str) -> tuple[dict, dict]:
    """The document a home's judge reads, and the address of each photo it is shown, or told of, by the photo's number."""
    d = home_dir(ctx, st, h["hunt"], h["id"])
    doc, home = (json.loads((d / name).read_text(encoding="utf-8")) for name in ("input.json", "home.json"))
    if stage == "assess" and h.get("from_reading"):
        return doc, judge_reading.numbers(home["reading"]["reading"])["urls"]
    return doc, checks.numbered(doc.get("photos"), photos.photo_urls(home))


def stage_compare(ctx: Ctx, st: dict, readers: tuple) -> None:
    """Before the readers: out/judge/ wiped, then each reader's folder of pairs, and nothing of any hunt."""
    _unstage(ctx)
    for n in readers:
        into = compare_staged(ctx, n)
        into.mkdir(parents=True)
        for f in sorted((compare_dir(ctx, st) / str(n)).iterdir()):
            if f.suffix in (".txt", ".jpg"):
                shutil.copyfile(f, into / f.name)


def _unstage(ctx: Ctx) -> None:
    """out/judge/ gone: before each window, and when the run ends, so no later judge reads the last one."""
    root = ctx.out / "judge"
    if root.is_symlink() or root.is_file():
        root.unlink()
    elif root.exists():
        shutil.rmtree(root)


def _copy(src: Path, dst: Path) -> None:
    if src.exists():
        _write(dst, src.read_text(encoding="utf-8"))


def _guidance_moved(ctx: Ctx, st: dict, hunt: str | None = None) -> str | None:
    """A staged guidance file that is not its hunt's words as the run read them (`start` noted their
    SHA-256): something changed it after the run put it there, and nothing judged on it is sent."""
    for e in judged(st):
        path = guidance_path(ctx, st, e["id"])
        if hunt not in (None, e["id"]) or not path.exists():
            continue
        if hashlib.sha256(path.read_bytes()).hexdigest() != e["guidance_sha"]:
            return f"the guidance file changed during the run: {path}"
    return None


def run_hunts(st: dict) -> list[dict]:
    """What the run says of each hunt (contract 2's RunHunt): of a hunt it judges, its judge and its
    screener; of a hunt whose search the collect read, that search's version, once it is loaded. Each
    is said once a run. A hunt the run neither judges nor collected for is not named, and a run that
    judges nothing (a pass from the Mac) names none."""
    out = []
    for e in st.get("hunts") or []:
        said = {} if e.get("skipped") else {"judge_version": e["judge_version"], "screen_version": e["screen_version"]}
        if e.get("scope_read") is not None:
            said["scope_version"] = e["scope_read"]
        if said:
            out.append({"hunt": e["id"], **said})
    return out


def _only(st: dict) -> dict:
    """A catch-up's hunt, as the site keeps it on the run (`runs.only`) to show the catch-up
    running while its lease is held: named by a catch-up alone, and only to a site that knows it (`reports_known`)."""
    return {"only": st["only"]} if st.get("only") and st.get("reports_known") else {}


def lease_head(st: dict) -> dict:
    """The run as every lease names it (POST /api/run/start): never a version at the top, only per hunt."""
    return {"id": st["id"], "kind": st["kind"], "started": st["started"], "sha": st["sha"], "hunts": run_hunts(st), **_only(st)}


def run_head(st: dict) -> dict:
    head = {"id": st["id"], "kind": st["kind"], "started": st["started"], "status": "running",
            "sha": st["sha"], "hunts": run_hunts(st), **_only(st)}
    steps = {name: u["report"] for name, u in (st.get("upkeep") or {}).items() if u.get("report")}
    load_ = (st.get("collect") or {}).get("report")
    if load_ and "load" in (st.get("steps_known") or ()):   # a site from before it was a step refuses it, and the batch with it
        steps = {"load": load_, **steps}
    if steps:                                 # what its load and its upkeep did, a step at a time: Health draws it
        head["steps"] = steps
    return head


def upkeep_report(outcome: str, done: int, asked: int, left: int | None, pairs: int, line: str) -> dict:
    """What one upkeep step did, as the site keeps it on the run (`steps`): `ok` (it did what it set
    out to; what is left is the next run's), `stopped` (cut short: a service stopped answering, or
    the site refused a batch) or `skipped` (it did not run); the homes it acted on and asked about,
    those still waiting (None: not known), the pairs it stored for a person, and one line."""
    return {"outcome": outcome, "done": done, "asked": asked, "left": left, "pairs": pairs, "line": line[:300]}


def _fresh_upkeep() -> dict:
    return {"tries": 0, "done": False, "counts": {}, "pending": None, "report": None}


def for_hunt(rows: list, hunt: str) -> list:
    """The site's homes (kind=properties) as one hunt's judge reads them: each with that hunt's
    current verdict as `verdict`, or None."""
    return [{**r, "verdict": (r.get("verdicts") or {}).get(hunt)} for r in rows]


def _entry(st: dict, hunt: str) -> dict:
    """The run's entry for one hunt: the hunt as the run read it at its start, which judge it is, and
    its numbers for this run."""
    return next(e for e in st["hunts"] if e.get("id") == hunt)


def hunt_of(st: dict, hunt: str) -> hunts.Hunt:
    """The hunt as the run read it at its start: its guidance, its places, its numbers."""
    return hunts.from_state(_entry(st, hunt))


def judged(st: dict) -> list[dict]:
    """The entries of the hunts this run judges, in the site's order: hunts are judged one at a time."""
    return [e for e in st.get("hunts") or [] if not e.get("skipped")]


def judged_hunts(st: dict) -> list[hunts.Hunt]:
    """The hunts this run judges, as it read them at its start."""
    return [hunts.from_state(e) for e in judged(st)]


def _home(st: dict, hunt: str, home_id: str) -> dict | None:
    return next((h for h in st["homes"] if h["hunt"] == hunt and h["id"] == home_id), None)


def owed(h: dict, st: dict) -> str | None:
    """The stage this home still owes its hunt this run, if any."""
    if h.get("dropped"):
        return None
    a, f = h["stages"]["assess"], h["stages"]["final"]
    if h["mode"] == "assess" and not a["sent"]:
        return "assess"
    if _assessor_tier(h) == "opportunity" and not f["sent"] and h["id"] in granted(st, h["hunt"]):
        return "final"
    return None


def _assessor_tier(h: dict) -> str | None:
    return h["stages"]["assess"]["tier"] if h["mode"] == "assess" else h.get("assessor_tier")


def _assessor_score(h: dict) -> int:
    score = h["stages"]["assess"]["score"] if h["mode"] == "assess" else (h.get("assessor_verdict") or {}).get("score")
    return score if isinstance(score, int) else 0


def _assessing(st: dict, hunt: str) -> bool:
    return any(h["hunt"] == hunt and not h.get("failed") and not h.get("dropped") and h["mode"] == "assess"
               and not h["stages"]["assess"]["sent"] for h in st["homes"])


def finals_of(st: dict, hunt: str) -> int:
    """How many final calls a hunt may grant: the run's finals (one count for the whole run), less
    those the hunts before it granted, less what each later hunt keeps: its share of the finals, or
    the unsettled opportunities it planned, whichever is more. A hunt is judged after the hunts before
    it, so what they granted is settled when it grants."""
    order = judged(st)
    i = next(n for n, e in enumerate(order) if e["id"] == hunt)
    kept = hunts.reserved([hunts.from_state(e) for e in order], st["finals"])
    before = sum(len(granted(st, e["id"])) for e in order[:i])
    after = sum(max(kept[j], sum(1 for h in st["homes"] if h["hunt"] == order[j]["id"] and h["mode"] == "final"))
                for j in range(i + 1, len(order)))
    return max(0, st["finals"] - before - after)


def granted(st: dict, hunt: str) -> set:
    """The homes of a hunt this run gives a final call: none while an assessment of that hunt is still
    owed; then its opportunities by assessor score, best first, at most `finals_of`. A home whose
    final call failed keeps its place: the cap counts calls, not successes."""
    if _assessing(st, hunt):
        return set()
    best = sorted((h for h in st["homes"] if h["hunt"] == hunt and _assessor_tier(h) == "opportunity"
                   and not str(h.get("failed") or "").startswith("assess")),
                  key=lambda h: (-_assessor_score(h), h["id"]))
    return {h["id"] for h in best[:finals_of(st, hunt)]}


def window(st: dict, hunt: str) -> list:
    """The homes of one hunt judged together now: the first of its homes that still owe a stage, at
    most the run's number at once. A window never holds two hunts' homes."""
    return [h for h in st["homes"] if h["hunt"] == hunt and not h.get("failed") and owed(h, st)][:st.get("at_once", AT_ONCE)]


def _current(st: dict) -> dict | None:
    """The hunt being judged: the first, in the site's order, that still owes a screen or a judge."""
    for e in judged(st):
        sc = e.get("screen")
        if (sc and not sc["done"]) or window(st, e["id"]):
            return e
    return None


# ---------------------------------------------------------------- what comes next

def expected(ctx: Ctx, st: dict | None) -> tuple:
    if st is None:
        return ("start",)
    if st["phase"] == "ended":
        return ("done",) if ctx.now() - st["ended_at"] < RECENT else ("start",)
    if st.get("trouble"):
        return ("fail", st["trouble"])
    if st["phase"] == "starting":
        return ("start",)
    if st["phase"] == "finishing":
        return ("finish",)
    if st["phase"] == "collecting":
        mail = st["collect"]["mail"]      # None: no reader that is on reads mails
        if mail and not mail["skipped"] and not _mail_listed(ctx, st):
            return ("fetch",)
        if st["collect"]["loaded"] is None:
            return ("gather",)
        return ("dedupe",)           # it decides the queue when it is done
    cur = _current(st)
    if cur is None:
        for name in AFTER_JUDGING if st.get("upkeep") else ():
            u = st["upkeep"].get(name)        # none: a run begun before the step was one
            if u is None or u["done"] or name in ASKED_FOR and name not in (st.get("steps_known") or ()):
                continue
            if name == "readings":
                due = _to_look(ctx, st)
                return ("look", due) if due else (name,)
            if name == "rooms":
                homes = _to_read(ctx, st)
                return ("read", homes) if homes else (name,)
            if name != "compare":
                return (name,)
            if u.get("groups"):
                return _comparing(ctx, u)
            if u.get("pairs"):
                return (name,)
        return ("finish",)
    hunt, sc = cur["id"], cur.get("screen")
    if sc and not sc["done"]:
        # An answer counts only once its judge was asked: a file there before that is another
        # judge's, which the next window's staging wipes.
        if sc["pending"] or (sc["asked"] and screen_answer(ctx, st, hunt).exists()):
            return ("screen",)
        return ("judge", ((hunt, SCREEN, SCREEN),))
    win = window(st, hunt)
    need = tuple((hunt, h["id"]) for h in win if not _laid(h, st))
    if need:
        return ("photos", need)
    answered = tuple((hunt, h["id"], owed(h, st)) for h in win if _answered(ctx, st, hunt, h))
    if answered:
        return ("verdicts", answered)
    return ("judge", tuple((hunt, h["id"], owed(h, st)) for h in win))


def _laid(h: dict, st: dict) -> bool:
    """Whether what a home's judge reads is on disk: its input, and its photos, but for an assessor who reads what they show (judge.FROM_READING).
    The final call on that assessor's opportunity looks at the photos themselves, which are fetched only then."""
    return h["photos"] and not (h.get("unseen") and owed(h, st) == "final")


def _comparing(ctx: Ctx, u: dict) -> tuple:
    """The readers' turn, or the check of what they wrote: an answer counts only once its reader was asked."""
    left = [g for g in u["groups"] if not g["done"]]
    if not left or any(g["asked"] and compare_answer(ctx, g["n"]).exists() for g in left):
        return ("compared",)
    return ("compare readers", tuple(g["n"] for g in left))


def _answered(ctx: Ctx, st: dict, hunt: str, h: dict) -> bool:
    """A home's owed stage is answered: its answer is being sent, or its judge was asked and wrote one.
    A file there before the ask is another judge's, never this stage's answer."""
    s = h["stages"][owed(h, st)]
    return s["pending"] or (s["asked"] > 0 and answer_path(ctx, st, hunt, h["id"], owed(h, st)).exists())


def _to_look(ctx: Ctx, st: dict) -> tuple:
    """The agents to be started for the homes whose photos are being read, (home, which of the three) each, until one of them has answered."""
    window = st["upkeep"]["readings"].get("window") or {}
    due = tuple((i, who) for i, h in window.items() for who, a in h["asks"].items() if a["state"] == "wait")
    return () if any(window[i]["asks"][who]["asked"] and (rooms_dir(ctx, st, i) / who / reading.ANSWERS[who]).exists() for i, who in due) else due


def _to_read(ctx: Ctx, st: dict) -> tuple:
    """The homes whose rooms' readers are to be started: those the step has laid out, until one of them has answered."""
    window = {i: h for i, h in (st["upkeep"]["rooms"].get("window") or {}).items() if not h["failed"]}
    return () if any(h["asked"] and (rooms_dir(ctx, st, i) / SIDES).exists() for i, h in window.items()) else tuple(window)


def _mail_listed(ctx: Ctx, st: dict) -> bool:
    """The courier has run `house mail` for this run: its list is newer than the run."""
    try:
        listed = json.loads((mail_dir(ctx) / LISTED).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(listed, dict) and (listed.get("at") or 0) >= st["started"]


def instruction(ctx: Ctx, st: dict | None, step: tuple) -> str:
    kind = step[0]
    if kind == "start":
        return f"run: {HOUSE} start"
    if kind == "photos":
        return f"run: {HOUSE} photos {' '.join(f'{hunt}:{home_id}' for hunt, home_id in step[1])}"
    if kind == "verdicts":
        return f"run: {HOUSE} verdicts"
    if kind == "screen":
        return f"run: {HOUSE} screen"
    if kind == "gather":
        return f"run: {HOUSE} gather"
    if kind in UPKEEP:
        return f"run: {HOUSE} {kind} --run"
    if kind == "compared":
        return f"run: {HOUSE} compared"
    if kind == "compare readers":
        return "\n\n".join([*(_compare_text(ctx, st, n) for n in step[1]),
                            f"then: start every agent above at the same time, wait until all have answered, then run {HOUSE} next"])
    if kind == "fetch":
        from house import mail       # only a reader of mails needs it
        return "\n".join(["fetch mail", *mail.ASKED,
                          "", f"then: start the agent above, wait until it has answered, then run {HOUSE} next"])
    if kind == "finish":
        return f"run: {HOUSE} finish"
    if kind == "fail":
        return f'run: {HOUSE} fail "{_quote(step[1])}"'
    if kind == "judge":
        return "\n\n".join([*(_judge_text(ctx, st, hunt, home_id, stage) for hunt, home_id, stage in step[1]),
                            f"then: start every judge above at the same time, wait until all have answered, "
                            f"then run {HOUSE} next"])
    if kind == "look":
        return "\n\n".join([*(_look_text(ctx, st, home_id, who) for home_id, who in step[1]),
                            f"then: start every agent above at the same time, wait until all have answered, then run {HOUSE} next"])
    if kind == "read":
        return "\n\n".join([*(_rooms_text(ctx, st, home_id) for home_id in step[1]),
                            f"then: start every reader above at the same time, wait until all have answered, then run {HOUSE} next"])
    if st["status"] == "done":
        return f"done: {st['summary']}"
    return f"done ({st['status'].replace('_', ' ')}): {st['why']}"


def _head(hunt: str, home_id: str, stage: str) -> str:
    """A judge block's name, as `next` prints it after `judge`: `<home> <stage> <hunt>`, or `screen <hunt>`."""
    return f"screen {hunt}" if home_id == SCREEN else f"{home_id} {stage} {hunt}"


def task(home_id: str, stage: str, called: str, guidance: Path, inp: Path, photos_dir: Path | None, note: str, answer: Path,
         assessor: Path | None = None, problems: Path | None = None, unseen: bool = False) -> str:
    """A judge's task, as the run and the eval give it alike: the home and its hunt, where the hunt's
    guidance, the input and the photos are (none for one who reads the home's reading), and where the answer goes.
    `unseen`: the assessor a final call checks went by the reading. Said here, home by home, and not in final-call.md: what is
    true of one home is not of the next, and an edit of that file is a new judge for every home."""
    text = f"Judge home {home_id}, stage {stage}, for {called}. Its guidance: {guidance}. Input: {inp}."
    if photos_dir is not None:
        text += f" Photos: {photos_dir}/ ({note})."
    if assessor is not None:
        text += f" The assessor's verdict: {assessor}."
        if unseen:
            text += (" That assessor opened no photo: it went by what another agent had written down of them, "
                     "so what it says they show is for you to check.")
    if problems is not None:
        text += f" Your previous answer was refused: read {problems} first and fix every point."
    return text + f' Write your verdict to {answer}. Then answer "ok" and nothing else.'


def _judge_text(ctx: Ctx, st: dict, hunt_id: str, home_id: str, stage: str) -> str:
    e = _entry(st, hunt_id)
    hunt = hunts.from_state(e)
    if home_id == SCREEN:
        prompt = (f"Screen the homes in {screen_rows(ctx, st, hunt_id)}, one line each, for {hunts.called(hunt)}, "
                  f"against its guidance in {guidance_path(ctx, st, hunt_id)}.")
        problems = screen_rows(ctx, st, hunt_id).with_name("screen.problems.txt")
        if e["screen"]["refused"] and problems.exists():
            prompt += f" Your previous answer was refused: read {problems} first and fix every point."
        prompt += f' Write your answer to {screen_answer(ctx, st, hunt_id)}. Then answer "ok" and nothing else.'
        return "\n".join([f"judge {_head(hunt_id, home_id, stage)}", f"  agent:    {AGENTS['screen']}", f"  prompt:   {prompt}"])
    h = _home(st, hunt_id, home_id)
    d = judge_dir(ctx, st, hunt_id, home_id)
    problems = d / f"{stage}.problems.txt"
    agent = _agent(h, stage)
    prompt = task(home_id, stage, hunts.called(hunt), guidance_path(ctx, st, hunt_id), d / "input.json",
                  None if agent == judge.READING_ASSESSOR else photo_dir(ctx, home_id), h["photos_note"], answer_path(ctx, st, hunt_id, home_id, stage),
                  assessor=d / "assessor.json" if stage == "final" else None, unseen=bool(h.get("from_reading")),
                  problems=problems if h["stages"][stage]["refused"] and problems.exists() else None)
    return "\n".join([f"judge {_head(hunt_id, home_id, stage)}", f"  agent:    {agent}", f"  prompt:   {prompt}"])


def _agent(h: dict, stage: str) -> str:
    """Who judges a stage of a home: of one judged from its reading an assessor of its own, and the same final call."""
    return judge.READING_ASSESSOR if stage == "assess" and h.get("from_reading") else AGENTS[stage]


def _compare_text(ctx: Ctx, st: dict, n: int) -> str:
    g = _reader(st, n)
    d = compare_staged(ctx, n)
    numbers = ", ".join(f"{p['n']:02d}" for p in g["pairs"])
    prompt = f"Compare the pairs of ads in {d}/: {numbers}."
    if g["refused"] and (d / "problems.txt").exists():
        prompt += f" Your previous answer was refused: read {d / 'problems.txt'} first and fix every point."
    prompt += f' Write your answer to {compare_answer(ctx, n)}. Then answer "ok" and nothing else.'
    return "\n".join([f"compare {n}", f"  agent:    {AGENTS['compare']}", f"  prompt:   {prompt}"])


def _reader(st: dict, n: int) -> dict:
    return next(g for g in st["upkeep"]["compare"]["groups"] if g["n"] == n)


def _look_text(ctx: Ctx, st: dict, home_id: str, who: str) -> str:
    d = rooms_dir(ctx, st, home_id) / who
    prompt = reading.task(who, d, st["upkeep"]["readings"]["window"][home_id]["photos"], (d / reading.WRONG).exists())
    return "\n".join([f"{reading.BLOCKS[who]} {home_id}", f"  agent:    {reading.AGENTS[who]}", f"  prompt:   {prompt}"])


def _rooms_text(ctx: Ctx, st: dict, home_id: str) -> str:
    d = rooms_dir(ctx, st, home_id)
    return "\n".join([f"rooms {home_id}", "  agent:    orienter", f"  prompt:   {orient.task(d, d / WRONG if (d / WRONG).exists() else None)}"])


def _quote(text: str) -> str:
    """Words for a `run:` line the routine runs as it is printed: nothing in them a shell would read."""
    return " ".join(re.sub(r"[`$\\]", "", text).replace('"', "'").split())[:300]


def _refuse(ctx: Ctx, st: dict | None, asked: str) -> int:
    step = expected(ctx, st)
    wanted = (f"judge {', '.join(_head(*j) for j in step[1])} (ask `{HOUSE} next`)" if step[0] == "judge"
              else f"{', '.join(f'{reading.BLOCKS[who]} {home_id}' for home_id, who in step[1])} (ask `{HOUSE} next`)" if step[0] == "look"
              else f"rooms {', '.join(step[1])} (ask `{HOUSE} next`)" if step[0] == "read"
              else f"{'fetch mail' if step[0] == 'fetch' else step[0]} (ask `{HOUSE} next`)" if step[0] in ("fetch", "compare readers")
              else instruction(ctx, st, step))
    ctx.say(f"refused: `{asked}` is not the step the run expects. Expected: {wanted}")
    return 2


# ---------------------------------------------------------------- the commands

def cmd_next(ctx: Ctx) -> int:
    st = load(ctx)
    if st is not None and st["phase"] != "ended" and not st.get("trouble"):
        moved = _code_moved(ctx, st) or _guidance_moved(ctx, st)
        if moved:   # the run stops here: `next` prints `fail`, and the site is told
            st["trouble"] = moved
            save(ctx, st)
    while True:
        step = expected(ctx, st)
        if step[0] == "fetch":
            m = st["collect"]["mail"]
            if m["asked"] >= MAX_ASKS:   # the mail waits for the next run; the sources do not wait for it
                m["skipped"] = f"the mail courier was asked {MAX_ASKS} times and listed no mail"
                save(ctx, st)
                continue
            m["asked"] += 1
            save(ctx, st)
            break
        if step[0] in UPKEEP:
            u = st["upkeep"][step[0]]
            if u["done"] or u["tries"] < MAX_ASKS:
                break
            c = u["counts"]   # started twice and never finished: what it did stands, the rest waits for the next run
            u.update(done=True, pending=None, report=upkeep_report(
                "skipped", c.get("done", 0), c.get("asked", 0), None, c.get("pairs", 0),
                f"skipped: started {MAX_ASKS} times and never finished"))
            save(ctx, st)
            continue
        if step[0] == "compared" and st["upkeep"]["compare"].get("checks", 0) >= MAX_ASKS:
            u = st["upkeep"]["compare"]     # its check died twice: the questions stand as they were, and the run goes on
            u.update(done=True, report=upkeep_report("skipped", u["counts"].get("looked", 0), 0, None, 0, f"skipped: its check was started {MAX_ASKS} times and never finished"))
            save(ctx, st)
            continue
        if step[0] == "compare readers":
            over = [n for n in step[1] if _reader(st, n)["asked"] >= MAX_ASKS]
            for n in over:            # its pairs stay questions, without a model's word
                _reader(st, n).update(done=True, why=f"a reader was asked {MAX_ASKS} times and gave no answer that was accepted")
            if not over:
                stage_compare(ctx, st, step[1])
                for n in step[1]:
                    _reader(st, n)["asked"] += 1
            save(ctx, st)
            if over:
                continue
            break
        if step[0] == "look":
            asks = [st["upkeep"]["readings"]["window"][i]["asks"][who] for i, who in step[1]]
            over = [a for a in asks if a["asked"] >= MAX_ASKS]
            for a in over or asks:      # one that never answers: the step goes on without it, and says so
                a.update({"state": "failed"} if over else {"asked": a["asked"] + 1})
            save(ctx, st)
            if over:
                continue
        if step[0] == "read":
            window = st["upkeep"]["rooms"]["window"]
            over = [i for i in step[1] if window[i]["asked"] >= MAX_ASKS]
            for i in over or step[1]:   # a reader that never answers: the step says so to the site, and goes on without it
                window[i].update({"failed": True} if over else {"asked": window[i]["asked"] + 1})
            save(ctx, st)
            if over:
                continue
        if step[0] != "judge":
            break
        over = [j for j in step[1] if _asks(st, *j)["asked"] >= MAX_ASKS]
        if not over:   # staged first: an ask is counted once its window is there to judge
            stage(ctx, st, step[1][0][0], [home_id for _, home_id, _ in step[1]])
            for j in step[1]:
                _asks(st, *j)["asked"] += 1
            save(ctx, st)
            break
        for hunt, home_id, s in over:
            if home_id == SCREEN:   # a screener that never answers, or never answers right: every home goes to the assessor
                _entry(st, hunt)["screen"].update(done=True, skipped=f"the screener was asked {MAX_ASKS} times and gave no answer that was accepted")
            else:
                _home(st, hunt, home_id)["failed"] = f"{s}: the judge was asked {MAX_ASKS} times and gave no answer that was accepted"
        save(ctx, st)
    ctx.say(instruction(ctx, st, step))
    return 0


def _asks(st: dict, hunt: str, home_id: str, stage: str) -> dict:
    """What counts the asks of one judge: the hunt's screen, or one home's stage in that hunt."""
    return _entry(st, hunt)["screen"] if home_id == SCREEN else _home(st, hunt, home_id)["stages"][stage]


def archived(st: dict) -> dict:
    """A run as runs/ keeps it once it ended: as run.json held it, but each hunt's places by id and name alone, never
    where they are. run.json, the run under way, keeps them whole."""
    return {**st, "hunts": [{**e, "places": [{"id": p["id"], "name": p["name"]} for p in e["places"]]} if isinstance(e.get("places"), list) else e
                            for e in st.get("hunts") or []]}


def cmd_start(ctx: Ctx, budget: int = BUDGET, collect: bool = False, finals: int = FINALS_PER_RUN, postcodes: tuple = (),
              hunt: str | None = None, max_details: int | None = None, at_once: int | None = None, from_readings: bool = False) -> int:
    """Take the lease and decide what to judge: every hunt in turn, each by its share; or, for a
    catch-up (`hunt`), that hunt alone, with the whole budget and no share, its search alone read
    when it collects (`max_details` ads in full a source), and its homes looked after first. With
    `from_readings`, the homes an assessor judged on their photos too, again, from their reading."""
    st = load(ctx)
    # A run of contract 1's, or one that never started (it took no lease and sent nothing: a refused
    # catch-up): kept, and a new one begun at once. `next` still says how it ended, for RECENT.
    left = st is not None and st.get("status") in ("left", "not_started")
    if expected(ctx, st)[0] != "start" and not left:
        return _refuse(ctx, st, "start")
    by_mail = False
    if collect:
        try:
            on = sources.on()
        except settings.ConfigError as e:
            ctx.say(f"not started: {e}")
            return 2
        if not on:
            ctx.say(f"not started: {sources.none_on()}")
            return 2
        by_mail = any(name in sources.BY_MAIL for name in on)
    if st is not None and st["phase"] == "ended":
        _write(run_dir(ctx) / "runs" / f"{st['id']}.json", json.dumps(archived(st), indent=2, ensure_ascii=False) + "\n")
        (ctx.out / "run.json").unlink(missing_ok=True)   # an older run's, kept now with the others
        st = None
    if st is None:
        now = ctx.now()   # nothing is read before the site says which contract it speaks
        st = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": "normal",
              "started": now, "sha": ctx.sha(), "phase": "starting", "trouble": None}

    meta = ctx.site.meta()
    if not meta.ok:
        return _not_started(ctx, st, f"start: reading the site's state failed: {_describe(ctx, meta)}")
    if meta.data.get("contract") != site.CONTRACT:
        return _not_started(ctx, st, f"start: the site speaks contract {meta.data.get('contract')}; this run speaks {site.CONTRACT}")
    if "hunts" not in st:
        # Every hunt, read once: every later step reads them from here, so a change on the site
        # reaches the next run. A hunt the run cannot read is left out and said, never every hunt.
        try:
            found = hunts.read_each(ctx.site)
        except hunts.HuntError as e:
            return _not_started(ctx, st, f"start: {e}")
        if not found:
            return _not_started(ctx, st, "start: the site holds no hunt")
        if not any(isinstance(h, hunts.Hunt) for h in found):
            return _not_started(ctx, st, f"start: {found[0].why}")
        caught = next((h for h in found if h.id == hunt), None) if hunt is not None else None
        if hunt is not None and caught is None:
            return _not_started(ctx, st, f"start: no hunt {hunt}")
        if isinstance(caught, hunts.Unreadable):
            return _not_started(ctx, st, f"start: the hunt {caught.name} cannot be read: {caught.why}")
        # A catch-up is a hunt's first sweep: with no search it collects nothing of its own, and
        # with no place every home's ring is infinite (judge.priority). Refused before the lease, collect or not.
        if caught is not None and caught.scope is None:
            return _not_started(ctx, st, f"start: {caught.name} has no search yet: save one on its Search page first")
        if caught is not None and not caught.places:
            return _not_started(ctx, st, f"start: {caught.name} has no places yet: add one on its search page first")
        entries = [_hunt_entry(ctx, st, h, hunt) for h in found]
        for e in entries if caught is not None else ():
            if e["id"] != caught.id and not e.get("skipped"):
                e["skipped"] = f"this run is {caught.name}'s catch-up"
        # A site of places sends every hunt's places_version; one from before places sends none, refuses a batch's
        # report and leaves a head's `only` unread. A row the run cannot read says nothing.
        known = all(h.places_version is not None for h in found if isinstance(h, hunts.Hunt))
        st.update({"hunts": entries, "budget": max(0, budget), "only": hunt, "reports_known": known,
                   "max_details": MAX_DETAILS if max_details is None else max(0, max_details),
                   "at_once": AT_ONCE if at_once is None else at_once, "finals": max(0, finals), "from_readings": from_readings,
                   "postcodes": list(postcodes),   # judge only homes whose postcode starts with one of these; none: every home
                   # The measure of its code: any change from here stops it.
                   "code": ctx.code(ctx.root),
                   "leased": False, "lease_until": None, "site_errors": 0, "homes": [],
                   "collect": {"mail": {"asked": 0, "skipped": None} if by_mail else None, "pid": None, "tries": 0, "began": None,
                               "loaded": None} if collect else None,
                   "upkeep": {name: _fresh_upkeep() for name in UPKEEP} if collect else None})
        if collect:   # the search the collect reads: every hunt's that has one, as read now, judged or not; a catch-up's alone.
            # A hunt with a share of 0 waits for its own catch-up, its search too.
            _write(search_file(ctx, st), json.dumps({"hunts": [
                {"id": h.id, "name": h.name, "version": h.scope_version, "scope": h.scope}
                for h in found if isinstance(h, hunts.Hunt) and h.scope is not None and hunt in (None, h.id) and (h.share > 0 or h.id == hunt)]},
                indent=2, ensure_ascii=False) + "\n")
        save(ctx, st)
    running = meta.data.get("running") or {}
    if running.get("id") == st["id"]:  # this run took the lease before it was stopped: do not take it twice
        st["lease_until"] = running.get("lease_until")
    else:
        a = ctx.site.start(lease_head(st), LEASE_MINUTES)
        if not a.ok:
            return _not_started(ctx, st, f"start: {_describe(ctx, a)}")
        st["lease_until"] = a.data.get("lease_until")
        if settings.read().only_home and "only_home" not in a.data:
            ctx.say("config/my.toml says only_home, and the site counts the full VAT: its code is older. Update it: uv run python -m house setup")
    st["leased"] = True
    if st.get("collect"):
        st["phase"] = "collecting"
        save(ctx, st)
        ctx.say(f"started {st['id']}: collecting first: {'the alert mails, then ' if st['collect']['mail'] else ''}every source in your search")
        return 0
    save(ctx, st)
    return _decide(ctx, st, f"started {st['id']}", "start")


def _hunt_entry(ctx: Ctx, st: dict, h: hunts.Hunt | hunts.Unreadable, only: str | None = None) -> dict:
    """A hunt as the run keeps it: the hunt as read, which judge and screener it is, whether it is
    judged, and its numbers for this run. A hunt with no places, no guidance text, or no search, is
    not judged and keeps no share; nor is a row the run cannot read, kept by its name and why. A hunt with a
    share of 0, as /hunts makes every hunt, is in no scheduled run: only its own catch-up (`only`,
    this run's --hunt) judges it."""
    if isinstance(h, hunts.Unreadable):
        return {"id": h.id, "name": h.name, "skipped": f"its row cannot be read: {h.why}"}
    # The guidance lives on the site, where it is written, and the run holds it as it read it: an edit
    # is a new judge, for the next run. Its judges read it where `stage` puts it, under out/, which git
    # ignores: the checkout is never written to.
    skipped = ("no share yet" if h.share == 0 and h.id != only else "no places yet" if not h.places
               else "no guidance yet" if not h.guidance.strip() else "no search yet" if h.scope is None else None)
    return {**hunts.to_state(h), "skipped": skipped,
            "judge_version": judge.judge_version(h.guidance, ctx.root), "screen_version": judge.screen_version(h.guidance, ctx.root),
            "reading_version": judge.reading_version(h.guidance, ctx.root) if judge.FROM_READING else None,
            "standing": judge.standing(h.guidance, ctx.root),   # the judges before whose verdicts are not given again
            "rules_version": rules.version(h.guidance),
            "guidance_sha": hashlib.sha256(h.guidance.encode("utf-8")).hexdigest(),
            "scope_read": None,   # the version of its search the collect read, once loaded
            "budget": 0, "finals": 0, "waiting": 0, "unchecked": 0, "ruled": 0, "unsettled_waiting": 0, "screen": None}


@contextmanager
def ahead(read: Callable, ids: Iterable[str], at_once: int = READ_AHEAD):
    """`read`, for homes that will be asked for in this order: while one is looked at, the next few are on their way. A home
    asked for out of turn, or a second time, is read then; what goes wrong with one is raised when that one is asked for."""
    coming, asked, left = {}, set(), iter(ids)
    with ThreadPoolExecutor(at_once) as pool:
        def ask(home_id: str):
            asked.add(home_id)
            here = coming.pop(home_id, None) or pool.submit(read, home_id)
            while len(coming) < at_once - 1 and (following := next(left, None)) is not None:
                if following not in asked and following not in coming:
                    coming[following] = pool.submit(read, following)
            return here.result()
        try:
            yield ask
        finally:
            for one in coming.values():
                one.cancel()


def _decide(ctx: Ctx, st: dict, head: str, step: str) -> int:
    """What this run judges, from one read of the homes: each hunt's queue in the site's order, each
    within its share of the run's cap plus what the hunts before it left (`hunts.reserved`); the
    homes each hunt's own lines leave out, sent at once; each hunt's screen. What the last hunts
    leave is not used: the run never judges more than its cap. Then the run is running."""
    props = ctx.site.properties()
    if not props.ok:
        return _trouble(ctx, st, f"{step}: reading the homes failed: {_describe(ctx, props)}")
    postcodes = tuple(st.get("postcodes") or ())
    order = judged(st)
    cut = [hunts.from_state(e) for e in order]
    shares, kept = hunts.reserved(cut, st["budget"]), hunts.reserved(cut, st["finals"])
    left, finals_left = st["budget"], st["finals"]
    homes, said, planned = [], {}, []
    for i, (e, hunt) in enumerate(zip(order, cut)):
        budget = max(0, left - sum(shares[i + 1:]))
        # Its unsettled opportunities' finals, planned now: within what the later hunts keep, and what each
        # hunt before it keeps for the opportunities its own assessors will find.
        finals = max(0, finals_left - sum(kept[i + 1:]) - sum(max(0, kept[n] - planned[n]) for n in range(i)))
        rows = for_hunt(props.data, hunt.id)
        q = judge.queue(rows, hunt, e["judge_version"], budget,
                        screens=(e["screen_version"], e["rules_version"], *(e.get("standing") or {}).get("screens", ())), postcodes=postcodes,
                        also=(*((e["reading_version"],) if e.get("reading_version") else ()), *(e.get("standing") or {}).get("judges", ())))
        in_turn = [i for i, _ in sorted(q.now + q.rest, key=lambda x: x[1] != "unsettled")] + list(q.check)   # as settle asks for them
        with ahead(lambda home_id, hunt=hunt: ctx.site.home(home_id, hunt.id, reading=judge.FROM_READING), in_turn) as read_home:
            plan = judge.settle(q, read_home, hunt, budget, finals,
                                prefilter=lambda h, hunt=hunt: rules.check(judge.build_input(h, hunt).doc, hunt.guidance),
                                read_input=lambda judged: _judged_text(ctx, judged),
                                reread=judge.photo_judged(rows, e["reading_version"], tuple((e.get("standing") or {}).get("readings", ()))) if st.get("from_readings") else frozenset())
        if plan.error is not None:
            return _trouble(ctx, st, f"{step}: reading a home failed: {_describe(ctx, plan.error)}")
        # The homes its own lines leave out, each with the input it was read on: sent now, so the site
        # shows why and no later run reads them again until its words or their ads change.
        drops = []
        for home_id, h, drop in plan.drops:
            inp, v = judge.build_input(h, hunt), drop.verdict()
            drops.append(({"hash": inp.hash, "json": inp.text}, _screen_row(home_id, hunt.id, inp.hash, e["rules_version"], "rules", v, inp.places)))
        for n in range(0, len(drops), DROPS_A_BATCH):
            part = drops[n:n + DROPS_A_BATCH]
            a = ctx.site.ingest({"run": run_head(st), "inputs": [x[0] for x in part], "verdicts": [x[1] for x in part]})
            if not a.ok:
                return _trouble(ctx, st, f"{step}: sending the homes its lines leave out failed: {_describe(ctx, a, batch=step)}")
        for item in plan.items:
            h = plan.homes[item.id]
            _write(home_dir(ctx, st, hunt.id, item.id) / "home.json", json.dumps(h, indent=2, ensure_ascii=False) + "\n")
            homes.append({"hunt": hunt.id, "id": item.id, "mode": item.mode, "reason": item.reason, "photos": False,
                          "photos_note": None, "input_hash": None, "places_read": None, "failed": None,
                          # judged from its reading, and whether its photos are still to be fetched, for a final call (`_laid`)
                          "from_reading": False, "unseen": False,
                          # the tier an older judge left it at, for the summary: a new judge's run starts from its opportunities
                          "before": (h.get("verdict") or {}).get("tier") if item.reason == "judge" else None,
                          "assessor_tier": (h.get("verdict") or {}).get("tier") if item.mode == "final" else None,
                          "assessor_verdict": (h.get("verdict") or {}) if item.mode == "final" else None,
                          "stages": {s: {"asked": 0, "refused": 0, "pending": False, "sent": False, "tier": None, "score": None}
                                     for s in ("assess", "final")}})
        # Its screen: every home it assesses, one line each, for its screener to read before any photo; but one judged
        # again from its reading, which a screener let through on these very words.
        assessed = [item for item in plan.items if item.mode == "assess"]
        to_screen = [item.id for item in assessed if item.reason != "reading"]
        if to_screen:
            _write(hunt_dir(ctx, st, hunt.id) / "screen.txt", screen.rows([judge.build_input(plan.homes[i], hunt).doc for i in to_screen]))
        left -= len(assessed)
        planned.append(len(plan.items) - len(assessed))
        finals_left -= planned[-1]
        # Its new homes: those this run's own collect stored in its search (the site stamps a new home with the start
        # of the run that stored it), judged or not, but one its lines leave out, which takes no slot. What the
        # site reads as the homes a day brings; a backlog never judged waits, and is no day's.
        first_seen = {r["id"]: r.get("first_seen") for r in rows}
        left_out = {home_id for home_id, _, _ in plan.drops}
        arrived = sum(1 for home_id, why in q.now + q.rest
                      if why == "new" and home_id not in left_out and (first_seen.get(home_id) or 0) >= st["started"])
        e.update(budget=budget, finals=finals, waiting=plan.waiting, unchecked=plan.unchecked, ruled=len(plan.drops),
                 unsettled_waiting=plan.unsettled, arrived=arrived,
                 screen={"ids": to_screen, "asked": 0, "refused": 0, "pending": False, "done": not to_screen, "skipped": None})
        reasons: dict = {}
        for item in plan.items:
            reasons[item.reason] = reasons.get(item.reason, 0) + 1
        why = ", ".join(f"{n} {r}" for r, n in reasons.items())
        said[hunt.id] = (f"{e['name']}: {len(plan.items)} homes to judge" + (f" ({why})" if why else "")
                         + (f", {len(plan.drops)} left out by its lines" if plan.drops else "")
                         + f", {plan.waiting} waiting, {plan.unchecked} not checked")
    st.update(homes=homes, phase="running")
    save(ctx, st)
    ctx.say(f"{head}: " + "; ".join(f"{e['name']}: not judged, {e['skipped']}" if e.get("skipped") else said[e["id"]]
                                    for e in st["hunts"])
            + (f"; only postcodes {', '.join(p + '…' for p in postcodes)}" if postcodes else ""))
    return 0


def cmd_gather(ctx: Ctx) -> int:
    """Every source of the search the run holds, read by `house collect --site --search` in the
    background, since it takes longer than one command may; waited for eight minutes a step. Then
    loaded into this run's own lease, saying the version of each hunt's search it collected with. The queue is decided after the homes
    stored twice are joined (`dedupe --run`). Called again, it waits for the collect under way and
    never starts a second; a load cut short sends only what did not land, from the same output."""
    st = load(ctx)
    if expected(ctx, st) != ("gather",):
        return _refuse(ctx, st, "gather")
    c = st["collect"]
    a = ctx.site.start(lease_head(st), LEASE_MINUTES)
    if not a.ok:
        return _trouble(ctx, st, f"gather: keeping the lease failed: {_describe(ctx, a)}")
    st["lease_until"] = a.data.get("lease_until")
    st["steps_known"] = a.data.get("steps")   # the steps of a run the site knows; none from one that does not say
    file, log, status = collect_file(ctx, st), collect_file(ctx, st, ".log"), collect_file(ctx, st, ".status.json")
    if not file.exists():
        if c["pid"] is None or not ctx.alive(c["pid"]):
            c["tries"] += 1
            c["pid"] = ctx.spawn([sys.executable, "-m", "house", "collect", "--site", "--search", str(search_file(ctx, st)),
                                  *(["--mail-dir", str(mail_dir(ctx))] if c["mail"] else []),
                                  "--out", str(file), "--status", str(status), "--max-details", str(st.get("max_details", MAX_DETAILS))], log)
            c["began"] = ctx.now()
        elif ctx.now() - c["began"] > COLLECT_MAX:
            return _trouble(ctx, st, f"gather: the collect has run for more than {COLLECT_MAX // 60_000} minutes; its log is {log}")
        save(ctx, st)
        for _ in range(GATHER_POLLS):
            if file.exists() or not ctx.alive(c["pid"]):
                break
            ctx.sleep(GATHER_POLL)
        if not file.exists():
            if ctx.alive(c["pid"]):
                ctx.say(f"collecting: {_progress(status)}. Run `{HOUSE} next`: it waits again.")
                return 0
            if c["tries"] >= COLLECT_TRIES:
                return _trouble(ctx, st, f"gather: the collect ended {COLLECT_TRIES} times without its output; the last log is {log}")
            ctx.say(f"the collect ended without writing {file}; its log is {log}. "
                    f"Run `{HOUSE} next`: it starts the collect once more.")
            return 1
    try:
        out = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return _trouble(ctx, st, f"gather: the collect's output cannot be read: {e}")
    if c["loaded"] is None:
        known, failed = loader.read(ctx.site)
        if failed is not None:
            return _site_failed(ctx, st, "gather: reading what the site holds", failed)
        p = loader.plan(out, known, ctx.now(), "normal")
        versions = out.get("scope_versions") or {}
        for e in st["hunts"]:   # the version of each hunt's search it read: said on run.hunts from here
            if e.get("id") in versions:
                e["scope_read"] = versions[e["id"]]
        sent = loader.send(ctx.site, run_head(st), p, ctx.sleep)
        if sent.lost:
            return _trouble(ctx, st, "gather: the lease was lost while loading")
        if sent.refused and not sent.stored:
            return _site_failed(ctx, st, "gather: loading", f"{len(sent.refused)} refused")
        st["site_errors"] = 0
        c["loaded"] = loader.summary(p, sent, next((e["scope_read"] for e in st["hunts"] if e.get("scope_read") is not None), None),
                                     "normal")
        c["report"] = upkeep_report(*loader.report(p, sent))
        save(ctx, st)
        ctx.say(f"loaded: {c['loaded']}")
    return 0


def _progress(status: Path) -> str:
    try:
        sources = json.loads(status.read_text(encoding="utf-8"))["sources"]
        return ", ".join(f"{name} done ({s.get('outcome')}, {s.get('read')} read)" if s.get("state") == "done"
                         else f"{name} reading" for name, s in sources.items())
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return "no source has said how far it is yet"


def _site_failed(ctx: Ctx, st: dict, what: str, why) -> int:
    st["site_errors"] += 1
    if st["site_errors"] >= MAX_SITE_ERRORS:
        return _trouble(ctx, st, f"{what} failed {MAX_SITE_ERRORS} times in a row, last: {why}")
    save(ctx, st)
    ctx.say(f"not done: {what} failed: {why}. Run `{HOUSE} next`: it asks for this step again.")
    return 1


def _judged_text(ctx: Ctx, judged: str) -> str | None:
    """An input a verdict was given on, as the site keeps it; None when it has none or did not answer: the
    home is then judged again, which costs one judgement and hides nothing."""
    a = ctx.site.judged_input(judged)
    text = a.data.get("json") if a.ok and isinstance(a.data, dict) else None
    return text if isinstance(text, str) else None


def _screen_row(home_id: str, hunt: str, input_hash: str, version: str, models_: str, v: dict, places: list[dict]) -> dict:
    """A home the rules or the screener leave out, as a screen verdict: with what its input read of the hunt's places."""
    return {"property_id": home_id, "hunt": hunt, "stage": "screen", "input_hash": input_hash, "judge_version": version, "models": models_,
            **{k: v[k] for k in ("tier", "why", "tradeoffs", "unknowns", "red_flags", "energy")}, "score": 0, "raw": v, "places": places}


def _answer(file: Path):
    """What a judge wrote, if it can be kept and sent. JSON can hold half a character that neither file nor site can take."""
    answer = json.loads(file.read_text(encoding="utf-8"))
    json.dumps(answer, ensure_ascii=False, allow_nan=False).encode("utf-8")
    return answer


def cmd_screen(ctx: Ctx) -> int:
    """The current hunt's screener's answer, checked against that hunt's guidance as the run holds it:
    each home it leaves out is sent as a screen verdict with its input; every other home goes to the
    assessor. Sent again, a batch lands where it landed."""
    st = load(ctx)
    if expected(ctx, st) != ("screen",):
        return _refuse(ctx, st, "screen")
    e = _current(st)
    hunt = hunts.from_state(e)
    moved = _guidance_moved(ctx, st, hunt.id)
    if moved:
        return _trouble(ctx, st, f"screen: {moved}")
    sc, file = e["screen"], screen_answer(ctx, st, hunt.id)
    try:
        answer = _answer(file)
    except FileNotFoundError:
        ctx.say(f"refused: {file} does not exist. The screener must write its answer there; nothing was sent.")
        return 1
    except (ValueError, RecursionError) as err:
        return _reject_screen(ctx, st, e, file, [f"the file is not JSON: {err}"])
    problems = screen.problems(answer, sc["ids"], hunt.guidance)   # its guidance as the run holds it, not a file
    if problems:
        return _reject_screen(ctx, st, e, file, problems)
    drops = [a for a in answer if a["keep"] is False]
    if drops:
        sc["pending"] = True
        save(ctx, st)
        rows = []
        for a in drops:
            home = json.loads((home_dir(ctx, st, hunt.id, a["id"]) / "home.json").read_text(encoding="utf-8"))
            inp, v = judge.build_input(home, hunt), screen.verdict(a)
            rows.append(({"hash": inp.hash, "json": inp.text}, _screen_row(a["id"], hunt.id, inp.hash, e["screen_version"],
                                                                          models(ctx, "screen"), v, inp.places)))
        for i in range(0, len(rows), DROPS_A_BATCH):
            part = rows[i:i + DROPS_A_BATCH]
            sent = ctx.site.ingest({"run": run_head(st), "inputs": [x[0] for x in part], "verdicts": [x[1] for x in part]})
            if sent.ok:
                continue
            reason = _describe(ctx, sent, batch="screen")
            if sent.outcome in (site.BUSY, site.REFUSED):
                return _trouble(ctx, st, f"screen: {reason}")
            st["site_errors"] += 1
            if st["site_errors"] >= MAX_SITE_ERRORS:
                return _trouble(ctx, st, f"screen: the site failed {MAX_SITE_ERRORS} times in a row, last: {reason}")
            save(ctx, st)
            ctx.say(f"not sent: {reason}. Run `{HOUSE} next`: it asks for this step again.")
            return 1
        st["site_errors"] = 0
        for a in drops:
            _home(st, hunt.id, a["id"])["dropped"] = a["why"]
    _copy(file, hunt_dir(ctx, st, hunt.id) / "screen.json")   # kept: out/judge/ is wiped for the next window
    sc.update(done=True, pending=False)
    save(ctx, st)
    ctx.say(f"screened {len(sc['ids'])} for {hunt.name}: {len(drops)} left out by its guidance, "
            f"{len(sc['ids']) - len(drops)} go to the assessor")
    return 0


def _problems(notes: Path, problems: list[str]) -> str:
    # Even a field name can be the ad's words. Only the next judge reads them.
    _write(notes, "".join(f"- {p}\n" for p in problems))
    return "1 problem" if len(problems) == 1 else f"{len(problems)} problems"


def _reject_screen(ctx: Ctx, st: dict, e: dict, file: Path, problems: list[str]) -> int:
    sc = e["screen"]
    _kept(hunt_dir(ctx, st, e["id"]), file)
    notes = hunt_dir(ctx, st, e["id"]) / "screen.problems.txt"
    count = _problems(notes, problems)
    sc["pending"] = False
    sc["refused"] += 1
    if sc["refused"] >= 2:
        sc.update(done=True, skipped="two answers were refused")
        then = "This is the second refusal: the screen is skipped, and every home goes to the assessor."
    else:
        then = f"This is the first refusal. Run `{HOUSE} next`: it asks the screener again."
    save(ctx, st)
    ctx.say(f"refused: screen {e['id']}, {count}. {then}")
    return 1


def cmd_photos(ctx: Ctx, pairs: list[str]) -> int:
    """Each `<hunt>:<home>` of the window: the home's input for that hunt, and its photos, fetched once
    into the home's own folder whichever hunt asks first. None for an assessor who reads the home's reading: they
    are fetched when its opportunity goes to the final call, which reads today's document and looks for itself.
    What the site stores for both is the assessor's input: a final call stands on the input of its assessor's."""
    st = load(ctx)
    step = expected(ctx, st)
    asked = [tuple(p.split(":", 1)) for p in pairs]
    if step[0] != "photos" or not asked or not set(asked) <= set(step[1]):
        return _refuse(ctx, st, f"photos {' '.join(pairs)}")
    said, printed, records = [], {}, {}
    for hunt_id, home_id in dict.fromkeys(asked):
        hunt = hunt_of(st, hunt_id)
        h = _home(st, hunt_id, home_id)
        d = home_dir(ctx, st, hunt_id, home_id)
        try:
            home = json.loads((d / "home.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            a = ctx.site.home(home_id, hunt_id, reading=judge.FROM_READING)
            if not a.ok:
                return _trouble(ctx, st, f"photos: reading {home_id} failed: {_describe(ctx, a)}")
            home = a.data
            _write(d / "home.json", json.dumps(home, indent=2, ensure_ascii=False) + "\n")
        inp = judge.given_on(home, hunt, (h["assessor_verdict"] or {}).get("input_hash") if h["mode"] == "final" else h["input_hash"])
        _write(d / "stored.json", inp.text)
        if inp.from_reading and owed(h, st) == "assess":
            _write(d / "input.json", json.dumps(judge.for_judge(inp, None), indent=2, ensure_ascii=False) + "\n")
            h.update(photos=True, photos_note=None, input_hash=inp.hash, places_read=inp.places, from_reading=True, unseen=True)
            save(ctx, st)
            said.append(f"photos {hunt_id}:{home_id}: judged from the reading of its photos, none fetched")
            continue
        if home_id not in records:   # an earlier fetch of this home, for another hunt, is kept (photos.fetch_photos)
            records[home_id] = photos.fetch_photos(inp.photo_urls, photo_dir(ctx, home_id), client=ctx.photo_client, sleep=ctx.sleep)
            # Fetched for the judge anyway: the dedupe step need not ask for them again. Only prints: what is no
            # picture the dedupe step finds and says itself, on its own fetch.
            printed.update({r["url"]: r for r in photos.prints_of(records[home_id]) if r.get("print")})
        record = records[home_id]
        _write(d / "input.json", json.dumps(judge.for_judge(judge.build_input(home, hunt), record), indent=2, ensure_ascii=False) + "\n")
        if h["mode"] == "final":      # its assessor's was given in an earlier run: whole, as the site gave it
            _write(d / "assessor.json", json.dumps(judge.assessors(h["assessor_verdict"]), indent=2, ensure_ascii=False) + "\n")
        h.update(photos=True, photos_note=record["note"], input_hash=inp.hash, places_read=inp.places, from_reading=inp.from_reading, unseen=False)
        save(ctx, st)
        said.append(f"photos {hunt_id}:{home_id}: {record['note']}")
    prints = list(printed.values())
    for i in range(0, len(prints), PRINTS_A_BATCH):
        a = ctx.site.ingest({"run": run_head(st), "prints": prints[i:i + PRINTS_A_BATCH]})
        if not a.ok:   # the prints only spare a later fetch: the judging goes on without them
            said.append(f"photos: the site did not take their prints ({_describe(ctx, a, batch='photos')})")
            break
    if st["lease_until"] is not None and st["lease_until"] - ctx.now() < RENEW_BELOW:
        a = ctx.site.start(lease_head(st), LEASE_MINUTES)
        if a.outcome == site.BUSY:
            return _trouble(ctx, st, f"photos: the lease was lost: {a.detail}")
        if a.ok:
            st["lease_until"] = a.data.get("lease_until")
            save(ctx, st)
    ctx.say("\n".join(said))
    return 0


def cmd_verdicts(ctx: Ctx) -> int:
    """Every answer the window's judges wrote, checked, then sent in one batch, each with its input.
    Each answer's lines are said in the window's order, as when each was sent by itself."""
    st = load(ctx)
    step = expected(ctx, st)
    if step[0] != "verdicts":
        return _refuse(ctx, st, "verdicts")
    code, said, ready, stop = 0, [], [], None
    for hunt, home_id, stage in step[1]:
        lines: list[str] = []
        said.append(lines)
        one = _checked(ctx, st, hunt, home_id, stage, answer_path(ctx, st, hunt, home_id, stage), lines.append)
        if isinstance(one, _Ready):
            ready.append(one)
        elif isinstance(one, str):   # the run stops here; the answers checked before this one are still sent
            stop = (one, lines.append)
            break
        else:
            code = max(code, one)
    for i in range(0, len(ready), VERDICTS_A_BATCH):
        code = max(code, _send(ctx, st, ready[i:i + VERDICTS_A_BATCH]))
        if st.get("trouble"):
            break
    if stop and not st.get("trouble"):
        code = max(code, _trouble(ctx, st, say=stop[1], why=stop[0]))
    ctx.say("\n".join(line for lines in said for line in lines))
    return code


def cmd_verdict(ctx: Ctx, hunt: str, home_id: str, stage: str, file: Path) -> int:
    st = load(ctx)
    step = expected(ctx, st)
    if step[0] not in ("judge", "verdicts") or (hunt, home_id, stage) not in step[1]:
        return _refuse(ctx, st, f"verdict {hunt} {home_id} --stage {stage}")
    one = _checked(ctx, st, hunt, home_id, stage, file, ctx.say)
    if isinstance(one, _Ready):
        return _send(ctx, st, [one])
    if isinstance(one, str):
        return _trouble(ctx, st, say=ctx.say, why=one)
    return one


@dataclass
class _Ready:
    """An answer that passed every check, with the row and the input it goes to the site with, and
    where its lines are said."""
    h: dict
    stage: str
    file: Path
    v: dict
    text: str
    row: dict
    say: Callable[[str], None]


def _checked(ctx: Ctx, st: dict, hunt: str, home_id: str, stage: str, file: Path, say) -> _Ready | str | int:
    """One answer, checked and not sent: ready to send; or 0 when it is on the site already, 1 when
    it was refused here; or, as text, why the run stops."""
    e = _entry(st, hunt)
    h = _home(st, hunt, home_id)
    hs = h["stages"][stage]
    on_scale = judge.on_the_scale if stage == "assess" and h.get("from_reading") else lambda v: v
    d = home_dir(ctx, st, hunt, home_id)
    vid = f"{home_id}:{st['id']}:{stage}:{hunt}"   # contract 2's id: the hunt last

    try:
        v = _answer(file)
    except FileNotFoundError:
        say(f"refused: {file} does not exist. The judge must write its answer there; nothing was sent.")
        return 1
    except (ValueError, RecursionError) as err:
        return _reject(ctx, st, h, stage, file, [f"the file is not JSON: {err}"], say)
    wrote = v
    # The assessor's VAT answer has its own check in vat.of_verdict. Keep its words out of verdict errors.
    if stage == "assess" and isinstance(v, dict) and isinstance(v.get("facts"), dict) and "vat" in v["facts"]:
        v = {**v, "facts": {**v["facts"], "vat": None}}
    problems = schema.check_answer(v, stage, _assessor_tier(h))
    if problems:
        return _reject(ctx, st, h, stage, file, problems, say)

    if hs["pending"]:  # a send was under way when the run stopped: did it land?
        a = ctx.site.home(home_id, hunt)
        if a.ok and (a.data.get("verdict") or {}).get("id") == vid:
            v = on_scale(_verdict(ctx, st, h, stage, wrote)[0])
            _sent(ctx, st, h, stage, v)
            say(f"already on the site: {hunt}:{home_id} {stage} {v['tier']} ({int(v['score'])}); nothing sent again")
            return 0

    version, agents = (e["reading_version"], judge.READING_JUDGES) if h.get("from_reading") else (e["judge_version"], judge.PHOTO_JUDGES)
    if judge.judge_version(e["guidance"], ctx.root, agents) != version:
        return "verdict: the judge's files (context, agents or schema) changed during the run"
    moved = _code_moved(ctx, st) or _guidance_moved(ctx, st, hunt)
    if moved:
        return f"verdict: {moved}"
    text = (d / "stored.json").read_text(encoding="utf-8")
    if judge.input_hash(text) != h["input_hash"]:
        return f"verdict: the stored input of {hunt}:{home_id} was changed after it was built"
    v, left = _verdict(ctx, st, h, stage, wrote)
    if left:              # said without a word of the ad; what the judge wrote is kept beside its answer
        vat_said = (wrote.get("facts") or {}).get("vat")
        _write(d / f"{stage}.left-out.json", json.dumps({"why": left, "checks": wrote.get("checks", []), **({"vat": vat_said} if vat_said else {})}, indent=2, ensure_ascii=False) + "\n")
        for line in left:
            say(f"left out of {hunt}:{home_id} {stage}: {line}")
    raw, v = v, on_scale(v)
    if stage == "assess" and h.get("from_reading") and judge.photos_decide(v):
        return _look(ctx, st, h, v, say)
    row = {"property_id": home_id, "hunt": hunt, "stage": stage, "input_hash": h["input_hash"], "judge_version": version,
           "models": models(ctx, _agent(h, stage)),
           **{k: v[k] for k in ("tier", "why", "tradeoffs", "unknowns", "red_flags", "energy")},
           "score": int(v["score"]), **({"fit": v["fit"]} if "fit" in v else {}), "raw": raw,
           # What its input read of the places, kept beside its hash when it was built; none from a run.json of before.
           "places": h.get("places_read")}
    return _Ready(h, stage, file, v, text, row, say)


def _verdict(ctx: Ctx, st: dict, h: dict, stage: str, answer: dict) -> tuple[dict, list[str]]:
    """Check references and VAT against the ads. Merge a final call with the assessment."""
    doc, shown = _shown(ctx, st, h, stage)
    v, left = checks.look_up(answer, doc, shown)
    if stage == "final":
        return judge.after_final(_assessors(ctx, st, h), v), left
    v, more = vat.of_verdict(v, doc)
    return v, left + more


def _look(ctx: Ctx, st: dict, h: dict, v: dict, say) -> int:
    """A maybe from a reading that comes too near the opportunities to be kept (judge.photos_decide). Nothing is sent, and the home owes its assessment
    anew, on its photos, as one that nobody read. A run cut off before that has said nothing of the home, and the next one judges it again."""
    d = home_dir(ctx, st, h["hunt"], h["id"])
    _write(d / "assess.reading.json", json.dumps(v, indent=2, ensure_ascii=False) + "\n")   # kept: out/judge/ is wiped
    home = json.loads((d / "home.json").read_text(encoding="utf-8"))
    now = [i.hash for i in judge.inputs(home, hunt_of(st, h["hunt"])) if not i.from_reading]
    today, stands, e = now[0], home.get("verdict") or {}, _entry(st, h["hunt"])
    looked = {e["judge_version"], *(e.get("standing") or {}).get("judges", ())} - {*(e.get("standing") or {}).get("readings", ())}
    if stands.get("input_hash") in now and stands.get("judge_version") in looked:   # these photos have decided, on these facts
        h["stages"]["assess"].update(sent=True, tier=stands["tier"], score=stands["score"])
        save(ctx, st)
        say(f"not sent: {h['hunt']}:{h['id']}: the verdict on its photos stands")
        return 0
    h.update(photos=False, input_hash=today, from_reading=False, unseen=False, looked=True)
    h["stages"]["assess"].update(asked=0, refused=0)
    save(ctx, st)
    say(f"not sent: {h['hunt']}:{h['id']} assess {v['tier']} ({int(v['score'])}) from its reading is near the line: its photos decide")
    return 0


def _send(ctx: Ctx, st: dict, ready: list[_Ready]) -> int:
    """Checked answers to the site in one batch, each with its input. Each is noted as under way
    first, so a run stopped before the answer comes asks the site whether it landed. The site stores
    a batch whole or not at all: one it refuses is sent again an answer at a time, so a refusal is
    that of the answer it names, as when each was sent by itself."""
    for r in ready:
        r.h["stages"][r.stage]["pending"] = True
    save(ctx, st)
    a = ctx.site.ingest({"run": run_head(st), "inputs": [{"hash": r.h["input_hash"], "json": r.text} for r in ready],
                         "verdicts": [r.row for r in ready]})
    if a.ok:
        st["site_errors"] = 0
        for r in ready:
            _sent(ctx, st, r.h, r.stage, r.v)
            r.say(f"sent: {r.h['hunt']}:{r.h['id']} {r.stage} {r.v['tier']} ({r.row['score']})")
        return 0
    first = ready[0]
    reason = _describe(ctx, a, batch="verdict")
    if a.outcome == site.REFUSED and RUNS_FAULT.match(a.detail):
        # About the run or the contract, not about an answer: no judge is asked again for it.
        for r in ready:
            r.h["stages"][r.stage]["pending"] = False
        return _trouble(ctx, st, say=first.say, why=f"verdict: {reason}")
    if a.outcome == site.REFUSED and len(ready) > 1:
        code = 0
        for r in ready:
            code = max(code, _send(ctx, st, [r]))
            if st.get("trouble"):
                break
        return code
    if a.outcome == site.REFUSED:
        return _reject(ctx, st, first.h, first.stage, first.file, [f"the site refused it: {a.detail}"], first.say)
    if a.outcome == site.BUSY:
        return _trouble(ctx, st, say=first.say, why=f"verdict: {reason}")
    st["site_errors"] += 1
    if st["site_errors"] >= MAX_SITE_ERRORS:
        return _trouble(ctx, st, say=first.say, why=f"verdict: the site failed {MAX_SITE_ERRORS} times in a row, last: {reason}")
    save(ctx, st)
    for r in ready:
        r.say(f"not sent: {r.h['hunt']}:{r.h['id']} {r.stage}: {reason}. Run `{HOUSE} next`: it asks for this step again.")
    return 1


def _tell_end(ctx: Ctx, st: dict, status: str, text: str) -> tuple[site.Answer, str]:
    """The run's end told to the site, and the summary it was told with. A Worker from before a step, put back while the run was under way, refuses every
    head with that step's report: it is told once more without it, for until it takes the end the lease keeps every other run out."""
    head = run_head(st)
    while True:
        a = ctx.site.finish(head, status, text, ctx.now(), reports=_reports(st))
        unknown = UNKNOWN_STEP.match(a.detail) if a.outcome == site.REFUSED else None
        if not unknown or head.get("steps", {}).pop(unknown[1], None) is None:
            return a, text
        text += f"; the site does not know the step {unknown[1]}: its report is left out"


def cmd_finish(ctx: Ctx) -> int:
    st = load(ctx)
    if expected(ctx, st) != ("finish",):
        return _refuse(ctx, st, "finish")
    if st["phase"] == "finishing":  # a finish was under way when the run stopped: did it land?
        meta = ctx.site.meta()
        if meta.ok and (meta.data.get("running") or {}).get("id") != st["id"]:
            return _ended(ctx, st, "done", summary=summary(st), said="already finished on the site: ")
    st["phase"] = "finishing"
    save(ctx, st)
    a, text = _tell_end(ctx, st, "done", summary(st))
    if a.ok:
        return _ended(ctx, st, "done", summary=text, said="finished: ")
    if a.outcome == site.BUSY:
        return _trouble(ctx, st, f"finish: {a.detail}")
    st["site_errors"] += 1
    if st["site_errors"] >= MAX_SITE_ERRORS:
        return _trouble(ctx, st, f"finish: the site failed {MAX_SITE_ERRORS} times in a row, last: {_describe(ctx, a)}")
    save(ctx, st)
    ctx.say(f"not finished: {_describe(ctx, a)}. Run `{HOUSE} next`: it asks for this step again.")
    return 1


def cmd_fail(ctx: Ctx, why: str) -> int:
    st = load(ctx)
    if st is None or st["phase"] == "ended":
        ctx.say("no run is under way; nothing to fail")
        return 0
    why = _quote(why) or "no reason given"
    a, _ = _tell_end(ctx, st, "failed", f"{why} ({summary(st)})")
    st["told"] = a.ok
    if not a.ok:
        why = f"{why} (the site was not told: {_describe(ctx, a)})"
    return _ended(ctx, st, "failed", why=why, said="failed: ", code=0 if a.ok else 1)


# ---------------------------------------------------------------- helpers

def summary(st: dict) -> str:
    """One part per hunt, in the site's order (`Mechelen: judged 41 (…), 12 waiting, 0 failed; Mom & Dad:
    judged 9 …`), a hunt not judged said with why; a collecting run's collect and upkeep around them."""
    text = "; ".join(_summary_of(st, e) for e in st.get("hunts") or [])
    c = st.get("collect")
    if c:
        before = [c["loaded"]] if c["loaded"] else []
        if c["mail"] and c["mail"]["skipped"]:
            before.append(f"the alert mails were not read ({c['mail']['skipped']})")
        up = st.get("upkeep") or {}
        said = {name: f"{name}: {u['report']['line']}" for name, u in up.items() if u.get("report")}
        text = "; ".join([*before, *([said["dedupe"]] if "dedupe" in said else []), text,
                          *(said[name] for name in AFTER_JUDGING if name in said)])
    return text


def _tally(st: dict, e: dict) -> tuple[list, list, list, list, int]:
    """A judged hunt's homes in this run: all it planned, those done, failed and left out at the screen, and how many
    it has not reached, when a run ends early."""
    homes = [h for h in st["homes"] if h["hunt"] == e["id"]]
    dropped = [h for h in homes if h.get("dropped")]
    done = [h for h in homes if not h.get("failed") and not h.get("dropped") and h["photos"] and owed(h, st) is None]
    failed = [h for h in homes if h.get("failed")]
    return homes, done, failed, dropped, len(homes) - len(done) - len(failed) - len(dropped)


def reports_of(st: dict) -> list[dict]:
    """The run's report of each hunt it judged, for the finish's batch, done or failed. A
    hunt it judged is one whose queue it decided: a run that ends before then, while starting or collecting, judged none.
      judged     the homes it sent a verdict for that took a slot of the budget: an assessment, or a screener's no in
                 its slot. The hunt's own lines' drops take none (judge.settle), nor does a final call;
      new        the homes this run's own collect stored in the hunt's search, judged or not, but those its lines leave
                 out (`_decide`): the homes a day brings, which the site sets against the hunt's share. Not
                 every home never judged: a backlog waits, and counted as new it would take the whole share;
      waiting    its homes planned but not reached, and those its queue held past the budget, as the summary says them;
      unchecked  its homes not yet read again, apart: during a backlog they are many, mostly unchanged;
      places     the version of its places the run read at its start;
      only       whether the run was this hunt's catch-up."""
    if st.get("phase") not in ("running", "finishing"):
        return []
    out = []
    for e in st.get("hunts") or []:
        if e.get("skipped"):
            continue
        homes, _, _, _, left = _tally(st, e)
        slots = [h for h in homes if h["mode"] == "assess" and (h.get("dropped") or h["stages"]["assess"]["sent"])]
        out.append({"hunt": e["id"], "judged": len(slots), "new": e.get("arrived") or 0,
                    "waiting": e["waiting"] + left, "unchecked": e.get("unchecked") or 0, "places": e["places_version"],
                    "only": st.get("only") == e["id"]})
    return out


def _reports(st: dict) -> list[dict] | None:
    """The reports, for a site that knows them: one from before places would refuse the batch."""
    return reports_of(st) if st.get("reports_known") else None


def _summary_of(st: dict, e: dict) -> str:
    if e.get("skipped"):
        return f"{e['name']}: not judged, {e['skipped']}"
    homes, done, failed, dropped, left = _tally(st, e)
    tiers: dict = {}
    for h in done:
        f = h["stages"]["final"]
        tier = f["tier"] if f["sent"] else h["stages"]["assess"]["tier"]
        tiers[tier] = tiers.get(tier, 0) + 1
    by = ", ".join(f"{n} {t}" for t, n in sorted(tiers.items(), key=lambda kv: schema.TIERS.index(kv[0]), reverse=True))
    text = f"{e['name']}: judged {len(done)}" + (f" ({by})" if by else "")
    # A new judge sees previous opportunities first (judge._group). Report those separately
    # so the order of the queue doesn't make the new judge look more lenient.
    again = [h for h in done if h.get("reason") == "judge"]
    if again:
        was = sum(1 for h in again if h.get("before") == "opportunity")
        text += f", {len(again)} of them again for a new judge" + (
            f" ({was} {'opportunity' if was == 1 else 'opportunities'} before)" if was else "")
    reread = sum(1 for h in done if h.get("reason") == "reading")
    text += f", {reread} of them again from the reading of their photos" if reread else ""
    looked = sum(1 for h in done if h.get("looked"))
    text += f", {looked} of them on {'its' if looked == 1 else 'their'} photos after all" if looked else ""
    text += f", {e['waiting'] + left} waiting, {len(failed)} failed"
    text += f", {e['unchecked']} not checked" if e.get("unchecked") else ""
    ruled = e.get("ruled") or 0
    if ruled or dropped:
        how = ([f"{ruled} by rule"] if ruled else []) + ([f"{len(dropped)} at the screen"] if dropped else [])
        text += f", {ruled + len(dropped)} left out by its guidance ({', '.join(how)})"
    skipped = (e.get("screen") or {}).get("skipped")
    if skipped:
        text += f", the screen was skipped ({skipped})"
    n = len([h for h in done if _assessor_tier(h) == "opportunity" and not h["stages"]["final"]["sent"]])
    n += e.get("unsettled_waiting") or 0
    if n:
        text += f", {n} {'opportunity waits' if n == 1 else 'opportunities wait'} for a final call"
    return text


def models(ctx: Ctx, who: str) -> str:
    """The exact model of an agent, or of the one that judges a stage, as its file names it, for the verdict to be stored with. The file never
    names an alias (tests/test_judge.py): `sonnet` moves to each new version, and in a subagent it means the version its
    session happens to run on. Nor may the session start it on another (.claude/hooks/run_agents.py)."""
    text = (ctx.root / ".claude" / "agents" / f"{AGENTS.get(who, who)}.md").read_text(encoding="utf-8")
    m = re.search(r"^model:\s*(\S+)\s*$", text, re.M)
    return m.group(1) if m else ""


def _sent(ctx: Ctx, st: dict, h: dict, stage: str, v: dict) -> None:
    h["stages"][stage].update(pending=False, sent=True, tier=v["tier"], score=v["score"])
    d = home_dir(ctx, st, h["hunt"], h["id"])
    _write(d / f"{stage}.json", json.dumps(v, indent=2, ensure_ascii=False) + "\n")   # kept: out/judge/ is wiped
    if stage == "assess":
        _write(d / "assessor.json", json.dumps(v, indent=2, ensure_ascii=False) + "\n")
    save(ctx, st)


def _kept(folder: Path, file: Path) -> Path:
    """A refused answer, moved where the run keeps it, by the next free number."""
    n = 1
    while (folder / f"{file.name}.rejected-{n}").exists():
        n += 1
    kept = folder / f"{file.name}.rejected-{n}"
    kept.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(file, kept)
    return kept


def _reject(ctx: Ctx, st: dict, h: dict, stage: str, file: Path, problems: list[str], say=None) -> int:
    hs = h["stages"][stage]
    _kept(home_dir(ctx, st, h["hunt"], h["id"]), file)
    notes = home_dir(ctx, st, h["hunt"], h["id"]) / f"{stage}.problems.txt"
    count = _problems(notes, problems)
    hs["pending"] = False
    hs["refused"] += 1
    who = f"{h['hunt']}:{h['id']} {stage}"
    if hs["refused"] >= 2:
        h["failed"] = f"{stage}: two answers were refused"
        then = f"This is the second refusal for {who}: the home is left for the next run. Run `{HOUSE} next`."
    else:
        then = f"This is the first refusal for {who}. Run `{HOUSE} next`: it asks the judge again."
    save(ctx, st)
    (say or ctx.say)(f"refused: {count}. {then}")
    return 1


def _trouble(ctx: Ctx, st: dict, why: str, say=None) -> int:
    st["trouble"] = why
    save(ctx, st)
    (say or ctx.say)(f"stopped: {why}. Run `{HOUSE} next`.")
    return 1


def _not_started(ctx: Ctx, st: dict, why: str) -> int:
    return _ended(ctx, st, "not_started", why=why, said="not started: ", code=1)


def _ended(ctx: Ctx, st: dict, status: str, *, summary: str | None = None, why: str | None = None, said: str = "",
           code: int = 0) -> int:
    st.update(phase="ended", status=status, ended_at=ctx.now(), summary=summary, why=why)
    save(ctx, st)
    _unstage(ctx)
    ctx.say(said + (summary if status == "done" else why))
    return code


def _describe(ctx: Ctx, a: site.Answer, *, batch: str | None = None) -> str:
    # A site that refuses a batch may quote the ad or answer it was sent.
    if batch is not None:
        if a.outcome == site.REFUSED and re.fullmatch(r"this site speaks contract \d+; the batch says (none|contract \d+)", a.detail):
            return a.detail
        if a.detail:
            when = datetime.fromtimestamp(ctx.now() / 1000, timezone.utc).isoformat()
            with (run_dir(ctx) / "site-said.txt").open("a", encoding="utf-8", errors="backslashreplace") as notes:
                notes.write(f"{when} {batch}: {a}\n")
        a = site.Answer(a.outcome, a.status)
    text = str(a)
    if a.outcome == site.UNAUTHORIZED and not ctx.site.has_token:
        # Said so that whoever reads it fixes the secret: a run that holds the token is the hole the
        # trust boundary closes, and a refused session is quick to advise setting HOUSE_TOKEN.
        text += (f"; the run holds no token: the network secret for {urlsplit(ctx.site.base).hostname} adds it on the way, so fix "
                 "that secret, never the run. Its value is the Worker's INGEST_TOKEN, bare: the secret's prefix adds Bearer")
    return text
