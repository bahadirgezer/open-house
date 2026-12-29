"""`house try`: one home through every step of a run that asks a model, on this computer.

    python -m house try examples/02-honest-one [--key]
    python -m house try --new my-homes/first          the files of a home of your own, to fill in (house/my_home.py)
    python -m house try my-homes/first [--key]

A home outside Flanders and Brussels goes the same way, without the maps, and its readers and judges are told of where it is and not of Belgium (house/elsewhere.py).

The steps and their order are a run's own, and so is their code: the building and the sun of its sides from the maps (house/sun/step.py), the readers of
its photos (house/readings.py), the reader of its sides (house/sun/rooms.py), then the judge, who goes by what was read (house/judge.py `inputs`). Near the
line the photos decide, by the judge who looks at them, and an opportunity gets the second one. The agents are the run's too (.claude/agents/), each a
program by itself (house/agents.py), and what they write is checked and kept as a run does it.

What differs between a home of examples/ and one that stands somewhere is only who answers for the outside world, `Maps`: the made-up street of bench/places.py,
or the official maps and the address register. A register is asked for the address, and the maps for squares round the point that it gives. The photos are files
of this computer. No property site is asked, nothing is sent to a hunt's site, and
nothing leaves this computer but what the model is shown and what those services are asked. What comes of it lies in out/try/.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable, NamedTuple

import httpx

from house import agents, checks, elsewhere, hunt_places, hunts, judge, photos, readings, registers, run, schema, try_look
from house import reading as readers
from house.hunts import Hunt
from house.sun import orient, rooms, step, sums

OUT = judge.ROOT / "out" / "try"
MEASURED = 10
CALLED = "Lena and Tom"       # the example hunt, as its judges are told of it


class Maps(NamedTuple):
    """Who answers for the outlines, the heights, the photos from the air and the streets (called as house/sun/maps.py `fetch`), and for where an address
    stands (called as house/registers.py `building`)."""
    get: Callable
    building: Callable


OFFICIAL = Maps(run._ask_sun, run._building)


def made_up(home) -> Maps:
    """The made-up street of an example home. For one whose ads give no street there is none, and nobody is asked."""
    from bench import places
    town = places.Town(home) if home.where["street"] else None
    return Maps(town, town and town.building)


class Failed(Exception):
    """A step without which there is no verdict, and why. `r`: what was read until then, as a file of results without a verdict."""
    r: dict | None = None


def camera(home) -> httpx.Client:
    """The property sites, as far as this home's photos go: a photo's address gives the file, and any other address nothing."""
    files = {u: home.shot(u) for _, ad in home.ads for u in ad.photos}
    kind = {".png": "image/png", ".webp": "image/webp"}

    def answer(request: httpx.Request) -> httpx.Response:
        file = files.get(str(request.url))
        return httpx.Response(200, content=file.read_bytes(), headers={"content-type": kind.get(file.suffix.lower(), "image/jpeg")}) if file and file.exists() else httpx.Response(404)
    return httpx.Client(transport=httpx.MockTransport(answer))


def _pause(seconds: float) -> None:
    """Photos are fetched a second apart, for a site's sake: here they are files, and nobody is spared by it. Whoever waits longer waits for a map that stumbled."""
    if seconds > photos.PER_HOST:
        time.sleep(seconds)


def context(home, maps: Maps, out: Path, say: Callable[[str], None]) -> run.Ctx:
    """What a run's steps are given: with no site, so that none of them can send anything."""
    return run.Ctx(out, None, photo_client=camera(home), sleep=_pause, sun_get=maps.get, building=maps.building, say=say)


def sun(home, maps: Maps, address_id: str | None = None) -> dict | None:
    """The home's building and its sides with their skylines, as a run's step works them out. None for a home whose ads give no street: no map can be asked."""
    if not home.where["street"]:
        return None
    live = next(l for i, l in home.ads if i not in home.gone)
    return step.Worker(context(home, maps, OUT, print)).row({"property_id": home.id, **home.where, "address_id": address_id, "year": live.build_year})


def read_photos(home, ctx: run.Ctx) -> dict:
    """The reading of its photos: the row as the site is sent it."""
    return readings._by_hand(ctx, {"id": "r_examples"}, _its(home), threading.Semaphore(1), threading.Semaphore(3))


def read_sides(home, ctx: run.Ctx, row: dict, read: dict) -> dict:
    """The side of each room, from that reading and the maps: the row as the site is sent it."""
    of = {**_its(home), "sun": row, "reading": read["reading"], "of": read["read_at"], "ads": len([l for l in home.state()["listings"] if not l["gone"]]), "photos": len(read["reading"]["photos"])}
    return rooms._by_hand(ctx, {"id": "r_examples"}, of, threading.Semaphore(1))


def _there(home) -> elsewhere.There | None:
    """Where a home of one's own is, outside Flanders and Brussels. An example home has no such thing."""
    return getattr(home, "there", None)


def _its(home) -> dict:
    """The home as the readers of its photos are given it: elsewhere without the address in its ads' words, which house/reading.py knows only as Belgian ads write it."""
    listings = home.state()["listings"]
    if _there(home):
        listings = [{**l, "data": {**l["data"], "description": elsewhere.bare(l["data"]["description"], home.where)}} for l in listings]
    return {"property_id": home.id, **home.row(), "listings": listings, "prints": None}


class Judging:
    """What the judges say of one home for one hunt, as a run asks them (house/run.py cmd_photos, _checked, _look). `called`: the hunt, as they are told of it."""

    def __init__(self, home, hunt: Hunt, called: str, folder: Path, read: dict):
        self.home, self.calls, self.out, self.there = {**home.state(), "id": home.id, "reading": read if "reading" in read else None}, [], [], _there(home)
        self.hunt, self.called, self.base, self.camera = hunt, called, folder / "judges", camera(home)
        for part in (".claude", "config", "schema", "house"):
            shutil.copytree(judge.ROOT / part, self.base / part, ignore=shutil.ignore_patterns("__pycache__", "settings.local.json", "worktrees"))
        if self.there:
            elsewhere.put(self.base, self.there)
        self.here = Path("out") / "judge" / hunt.id.rstrip("0") / home.id
        (self.base / self.here).mkdir(parents=True)
        self.guidance = self.here.parent / "guidance.md"
        (self.base / self.guidance).write_text(hunt.guidance, encoding="utf-8")
        self.shots = Path("out") / "photos" / home.id

    def write(self, name: str, doc: dict) -> None:
        (self.base / self.here / name).write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    def ask(self, stage: str, agent: str, note: str | None, above: dict | None, unseen: bool) -> dict:
        """One judge's answer, asked for once more when the run's own checks refuse it. `note`: how many photos it has to look at, none for one who reads the reading."""
        file, problems = self.here / f"{stage}.json", self.here / f"{stage}.problems.txt"
        for f in (file, problems):
            (self.base / f).unlink(missing_ok=True)
        if above:
            shown = dict(above)
            if above.get("checks"):
                shown["checks"] = checks.given(above["checks"], self.urls)
            self.write("assessor.json", shown)
        for _ in range(run.MAX_ASKS):
            task = run.task(self.home["id"], stage, self.called, self.guidance, self.here / "input.json", self.shots if note else None, note, file,
                            assessor=self.here / "assessor.json" if above else None, problems=problems if (self.base / problems).exists() else None, unseen=unseen)
            try:
                said, seconds = agents.judge(self.base, agent, task)
            except OSError as e:
                raise Failed(f"Claude Code cannot be started: {e.strerror}. Does `claude --version` work here?") from None
            self.calls.append(agents.priced(agent, said, seconds))
            try:
                answer = json.loads((self.base / file).read_text(encoding="utf-8"))
                wrong = schema.check_answer(elsewhere.metric(answer) if self.there else answer, stage, (above or {}).get("tier"))
            except (OSError, ValueError) as e:
                answer, wrong = None, [f"the file is not JSON: {e}"]
            if not wrong:
                return checks.look_up(answer, self.doc, self.urls)[0]
            (self.base / problems).write_text("".join(f"- {p}\n" for p in wrong), encoding="utf-8")
        raise Failed(f"no verdict: {str(said.get('result'))[:200] if said.get('is_error') else f'the {agent} gave no answer that could be, asked twice ({wrong[0][:200]})'}")

    def input(self, read: bool) -> judge.Input:
        """What the home gives its judge now, `read`: from the reading of its photos where there is one. Elsewhere each ad's facts as they stand, since the words that code settles them by are of Belgian ads."""
        if not self.there:
            return judge.inputs(self.home, self.hunt)[0] if read else judge.build_input(self.home, self.hunt)
        today = judge.build_input(self.home, self.hunt, plain=True)
        return elsewhere.given(read and judge._by_reading(self.home, today) or today, self.home, self.there)

    def shown(self, given: judge.Input, record: dict | None) -> dict:
        """The same as the judge opens it."""
        doc = judge.for_judge(given, record)
        return elsewhere.shown(doc) if self.there else doc

    def look(self) -> str:
        """The photos put where a judge looks at them, and the input that names them."""
        today = self.input(read=False)
        record = photos.fetch_photos(today.photo_urls, self.base / self.shots, client=self.camera, sleep=lambda _: None)
        (self.base / self.shots / "photos.json").unlink(missing_ok=True)
        record["files"] = [str(self.shots / Path(f).name) for f in record["files"]]
        self.doc = self.shown(today, record)
        self.urls = checks.numbered(record["files"], today.photo_urls)
        self.write("input.json", self.doc)
        return record["note"]

    def keep(self, stage: str, v: dict, raw: dict) -> None:
        self.out.append({"stage": stage, "verdict": v, **({"raw": raw} if raw != v else {}), "models": self.calls[-1]["model"], "at": int(time.time() * 1000)})

    def all(self) -> tuple[judge.Input, str]:
        given, unseen, near = self.input(read=True), False, None
        if given.from_reading:
            self.doc = self.shown(given, None)
            self.urls = given.numbers["urls"]
            self.write("input.json", self.doc)
            raw = self.ask("assess", judge.READING_ASSESSOR, None, None, False)
            v, unseen = judge.on_the_scale(raw), True
            if judge.photos_decide(v):
                near, unseen, given = v, False, self.input(read=False)
        if not unseen:
            note = self.look()
            raw = v = self.ask("assess", run.AGENTS["assess"], note, None, False)
        self.near = near
        self.keep("assess", v, raw)
        if v["tier"] == "opportunity":
            final = self.ask("final", run.AGENTS["final"], self.look(), v, unseen)
            combined = judge.after_final(v, final)
            self.keep("final", {k: value for k, value in combined.items() if k != "second"}, combined)
        version = judge.reading_version if unseen else judge.judge_version
        return given, version(self.hunt.guidance, self.base if self.there else judge.ROOT)


class Kept:
    """What was read of a home, kept until there is a verdict, so that a judge who fails does not cost it: the next try goes on from there. The reading of the photos and
    that of the sides each stand by themselves, and each is used only for the very thing it was read of. The wishes are no part of either, for no reader is shown them."""

    def __init__(self, home, row: dict | None, file: Path | None):
        self.file, self.has, self.answered = file, {}, row is not None
        its = _its(home)
        h = hashlib.sha256(json.dumps([{k: v for k, v in its.items() if k not in ("lat", "lon")}, readers.EDITION, readers.version()], sort_keys=True).encode())
        for shot in dict.fromkeys(home.shot(u) for _, ad in home.ads for u in ad.photos):
            h.update(hashlib.sha256(shot.read_bytes() if shot.exists() else b"").digest())
        self.photos_of, self.sides_of = h.hexdigest(), None
        if (row or {}).get("sides"):      # by the bytes of its reader's files, and not by its edition alone as a run goes: nobody gets the sides of an older one unawares
            its = json.dumps([self.photos_of, {**row, "looked_up_at": None}, orient.version()], sort_keys=True).encode()
            self.sides_of = hashlib.sha256(its + orient.AGENT.read_bytes() + orient.SCHEMA.read_bytes()).hexdigest()
        try:
            was = json.loads(file.read_text(encoding="utf-8")) if file else {}
            self.has = was if was["photos_of"] == self.photos_of and {"reading", "read_at"} <= set(was["reading"]) and isinstance(was["calls"], list) else {}
        except (OSError, ValueError, KeyError, TypeError):
            pass

    @property
    def photos(self) -> bool:
        return bool(self.has)

    @property
    def sides(self) -> bool:
        """Whether the sides that were read are of the building as the maps give it now."""
        return self.sides_of is not None and self.has.get("sides_of") == self.sides_of

    @property
    def waiting(self) -> bool:
        """Whether sides were read, and the maps did not answer now, to hold them against."""
        return not self.answered and "sides_of" in self.has

    def put(self, **more) -> None:
        self.has |= more
        if self.file:
            self.file.parent.mkdir(parents=True, exist_ok=True)
            draft = self.file.with_suffix(".tmp")
            draft.write_text(json.dumps(self.has, ensure_ascii=False), encoding="utf-8")
            draft.replace(self.file)

    def done(self) -> None:
        """There is a verdict, and nothing left to read."""
        if self.file:
            self.file.unlink(missing_ok=True)


def through(home, hunt: Hunt, called: str, maps: Maps, row: dict | None, say: Callable[[str], None], kept: Kept | None = None) -> dict:
    """The home from its photos to its verdict: a file of results. `row`: its sun (`sun`). `kept`: what an earlier try read of it. `agents.calls` has to be a list: the
    readers' prices come from there."""
    kept = kept or Kept(home, row, None)
    with tempfile.TemporaryDirectory(prefix="try-") as tmp:
        folder = Path(tmp).resolve()
        ctx = context(home, maps, folder / "out", say)

        def asked() -> list[dict]:
            return [c for where, c in agents.calls if Path(where).resolve().is_relative_to(folder)]
        read, calls = (kept.has["reading"], kept.has["calls"]) if kept.photos else (read_photos(home, ctx), asked())
        if "reading" in read and not kept.photos:
            kept.put(photos_of=kept.photos_of, reading=read, calls=calls)
        sides, before = None, len(asked())
        if kept.sides:
            sides, calls = kept.has["sides"], calls + kept.has["sides_calls"]
        elif "reading" in read and kept.sides_of:
            sides = read_sides(home, ctx, row, read)
            new = asked()[before:]
            calls = calls + new
            if "why" not in sides:
                kept.put(sides_of=kept.sides_of, sides=sides, sides_calls=new)
        judging = Judging(home, hunt, called, folder, read)
        try:
            given, version = judging.all()
        except (Failed, subprocess.TimeoutExpired) as e:
            why = Failed(f"no verdict: a judge took longer than {agents.MINUTES} minutes and was stopped. Try again later" if isinstance(e, subprocess.TimeoutExpired) else str(e))
            why.r = {"home": home.id, "input": "", "judge": "", "reading": read, "sides": sides, "near": None, "verdicts": [], "calls": calls + judging.calls}
            raise why from None
    if home.where["lat"] is None or _there(home) or row and not row.get("sides") or sides and "why" not in sides:      # else its sides are still open: the maps did not answer, or their reader failed. The next try goes on from here
        kept.done()
    return {"home": home.id, "input": given.text, "judge": version, "reading": read, "sides": sides, "near": judging.near, "verdicts": judging.out, "calls": calls + judging.calls}


# ---------------------------------------------------------------- the command

def told(name: str, r: dict) -> list[str]:
    """What came of it, for whoever ran it."""
    v = r["verdicts"][-1]["verdict"]
    out = [f"{name}: {v['tier']}, {v['score']} of 100. {v['why']}"]
    if "reading" in r["reading"]:
        names, sides = {room["id"]: room["name"] for room in r["reading"]["reading"]["rooms"]}, (r["sides"] or {}).get("rooms") or {}
        out += [f"  {names[room]}: faces {' and '.join(dict.fromkeys(orient.faces(int(k.split('c')[0].rstrip('s'))) for k in keys))}" for room, keys in sides.items() if keys]
        if left := [names[room] for room in (r["sides"] or {}).get("left") or {} if room in names]:
            out.append(f"  Not told by the photos, which way it faces: {', '.join(left)}")
    return [*out, *(f"  {t}" for t in try_look.lacking(r)), f"  {len(r['calls'])} call{'s' * (len(r['calls']) != 1)} of a model, ${sum(c['list_price_usd'] or 0 for c in r['calls']):.2f} at list price."]


def once(maps: Maps) -> Maps:
    """The same, each question asked once: the drawings for the reader of sides ask much of what the sun asked before. No answer is kept that did not come."""
    kept: dict = {}

    def get(url: str, params, client=None):
        asked = (url, tuple(params.items() if isinstance(params, dict) else params))
        if asked not in kept:
            kept[asked] = maps.get(url, params)
        return kept[asked]
    return Maps(get, maps.building)


NO_SIDES = {"none": "there is no building on them at this address", "two": "the address is between two buildings", "large": "which walls of its large building are this home's is not known",
            "shut": "every wall of its building stands against another"}      # house/sun/sums.py `work_out`
EMPTY = {"no building within": "there is no building on them near this address", "no street within": "there is no street on them near this address",
         "nothing where this home stands": "their heights have nothing where it stands"}      # and what maps.py and sums.py say of a map that answered with nothing in it


def looked_up(home, maps: Maps, say: Callable[[str], None], places: bool = False, lacks: Callable[[str], None] | None = None) -> tuple[Maps, dict | None]:
    """The home's own pin, from the official register, and its sun; or why there is none, in a sentence (`lacks`): then a row without sides where the maps answered, and none where they did not. The maps to go on with know the register's answer."""
    lacks = lacks or say
    w, none = home.where, "so no sun and no walls are known. The judging goes on without."
    nowhere = none.replace("known.", "known, nor how far it is from your places.") if places else none
    if _there(home):
        lacks(elsewhere.NO_SUN)
        if places and w["lat"] is None:
            lacks(elsewhere.NO_PIN)
        return maps, None
    if not w["street"] or not w["number"]:
        lacks(f"ad.toml gives no {'house number' if w['street'] else 'street'}, {nowhere}")
        return maps, None
    try:
        at = maps.building(w["postcode"], w["street"], w["number"], w["box"], None)
    except (AttributeError, TypeError, KeyError, ValueError):      # an answer of another shape
        at = registers.Official(registers.UNREACHABLE)
    address = f"{w['street']} {w['number']}, {w['postcode']}"
    if at.outcome != registers.FOUND or at.lat is None:
        raise Failed(f"the official address register {'gave no answer that can be read' if at.outcome == registers.UNREACHABLE else 'does not know ' + address}. Nothing was started. "
                     f"{'Try again later' if at.outcome == registers.UNREACHABLE else 'Look at how it is written'}, or take the number out of ad.toml to go on without sun, walls and distances")
    say(f"The register knows {at.street} {at.number}, {at.postcode or w['postcode']}.")
    w.update(lat=at.lat, lon=at.lon)
    maps = maps._replace(building=lambda *_: at)
    row = sun(home, maps, at.id)
    if empty := next((says for words, says in EMPTY.items() if words in ((row or {}).get("error") or "")), None):      # a run asks again another day, for many homes; here it is the answer
        row = {**{k: v for k, v in row.items() if k != "error"}, "version": sums.VERSION, "why": "none"}
    if (row or {"error": "no time"}).get("error"):
        lacks(f"The official maps did not all answer ({row['error'] if row else 'no answer in time'}), {none}")
        return maps, None
    if not row.get("sides"):      # an answer, and another try would hear the same
        lacks(f"The official maps answered: {empty or NO_SIDES.get(row.get('why'), 'they do not tell which building it is in')}. So no room gets a side, and no hours of sun are counted. Another try would most likely hear the same. The judging goes on without.")
        return maps, row
    say(f"The official maps give its building, with {len(row['sides'])} free sides.")
    return maps, row


def cost(home, key: bool, kept: Kept | None = None) -> str:
    """What a home costs, before anything of it is spent, as far as it is known: it was measured on the example homes, with 5 to MEASURED photos each."""
    n = len({home.shot(u) for _, ad in home.ads for u in ad.photos})
    who = "It is billed to your API key." if key else ("Signed in to Claude Code with a Claude plan, it counts towards the plan's limits; signed in with a Console (API) account, "
                                                       "that account is billed.")
    if kept and kept.photos:
        used = "Its photos were read in an earlier try, and neither they nor the ads changed since: that reading is used."
        if kept.sides_of and not kept.sides:
            return (f"{used} Read anew: which way its rooms face, since that was not kept, or the maps or its reader are not the same now. Then the judges. 2 to 5 calls of a model, "
                    f"usually $0.15 to $0.75 at list price. {who}")
        more = (" So is what was read of its sides." if kept.sides else
                " What was read of its sides waits for a try in which the maps answer: this one goes without." if kept.waiting else "")
        return f"{used}{more} Only the judges are asked now. 1 to 4 calls of a model, usually $0.05 to $0.60 at list price. {who}"
    usual = "usually $0.20 to $0.75 at list price"
    if not n:
        return f"Now 1 or 2 calls of a model, on the ads' words alone: less than for a home with photos, which is {usual}. {who}"
    many = f"{n} photo{'' if n == 1 else 's'}" + (f", of which {readers.MOST} are read" if n > readers.MOST else "")
    price = f"{usual}, and one to three minutes" if n <= MEASURED else f"what that costs is not known. With 5 to {MEASURED} photos it is {usual}, and every photo more adds to it"
    calls = "3 to 6" if _there(home) else "4 to 7"      # elsewhere nobody reads which way the rooms face
    return f"Now {calls} calls of a model, on {many}: {price}. More when an answer has to be asked for twice. {who}"


def mine(folder: Path, say: Callable[[str], None], lacks: Callable[[str], None]) -> tuple:
    """A home of one's own, its hunt, the maps and its sun. `lacks`: hears what there is not."""
    from house import my_home

    if not folder.is_dir() or not (folder / "ad.toml").exists():
        inside = sorted(f.parent.name for f in folder.glob("*/ad.toml")) if folder.is_dir() else []
        raise my_home.Wrong(f"one home a call: {', '.join(str(folder / n) for n in inside)}" if inside else
                            f"there is no {folder / 'ad.toml'}. `python -m house try --new my-homes/first` makes the files for a home of your own")
    hunt, home = my_home.hunt(folder.parent, my_home.country(folder) != "BE"), my_home.home(folder)
    if not hunt.places:
        lacks(f"{folder.parent / 'hunt.toml'} has no place, so no distance is told.")
    if not home.files:
        lacks(f"{folder / 'photos'} has no photos: the judge has the ads' words alone, and no room gets a side.")
    maps, row = looked_up(home, once(OFFICIAL), say, bool(hunt.places), lacks)
    if past := hunt_places.outside(home.where, hunt.places):
        lacks(f"It is further from {past} than your limit. A hunt would leave it out here. It is judged, since you ask.")
    return home, hunt, hunts.called(hunt), maps, row


def _near(path: Path) -> Path:
    return path.relative_to(judge.ROOT) if path.is_relative_to(judge.ROOT) else path


def cmd_try(asked: Path, key: bool = False, new: bool = False, say: Callable[[str], None] = print) -> int:
    from bench import examples      # what is made up: a run never needs it
    from house import my_home

    gaps: list[str] = []
    if not asked.name or ".." in asked.parts:      # `try .` in the home's own folder: the folder above it is not `.`
        asked = asked.resolve()
    try:
        if new:
            say("\n".join(my_home.make(asked)))
            return 0
        example = examples.homes().get(asked.name) if asked.parent.resolve() == examples.EXAMPLES else None
        if example is None and asked.parent.resolve() == examples.EXAMPLES:
            raise my_home.Wrong(f"{asked} is no example home. They are: {', '.join(f'examples/{n}' for n in examples.homes())}")
        if shutil.which("claude") is None:
            raise my_home.Wrong("Claude Code is not on this computer, and its agents do the reading: https://code.claude.com. Install it, start `claude` once and sign in")
        if key:
            agents.use_key(say)
        elif os.environ.get(agents.KEY):
            say(f"There is an API key here ({agents.KEY}). It is not used: the agents go by whoever is signed in to Claude Code. --key uses it.")
        if example:
            maps = made_up(example)
            home, hunt, called, row = example, examples.hunt(), CALLED, sun(example, maps)
        else:
            home, hunt, called, maps, row = mine(asked, say, lambda t: (say(t), gaps.append(t)))
    except (my_home.Wrong, agents.NoKey, Failed) as e:
        say(f"house try: {e}")
        return 2
    # By the whole path: a home of the same name elsewhere has a file of its own.
    kept = Kept(home, row, OUT / "read" / f"{try_look.called(asked)}.json")
    leave = lambda r, failed=None: try_look.keep(OUT, asked, home, hunt, row, r, gaps, example is not None, failed)  # noqa: E731
    say(cost(home, key, kept))
    agents.calls = []
    try:
        r = through(home, hunt, called, maps, row, lambda t: say(f"  {t.strip()}"), kept)
    except Failed as e:
        say(f"{home.name}: {e}")
        say("What was read of its photos is kept, and what a judge answered is not. Run the same command again: it goes on from the reading, and every judge is asked again."
            if kept.photos else "Nothing of this try could be kept.")
        if e.r and (file := leave(e.r, str(e))):
            say(f"To see {'the verdict of the try before' if json.loads(file.read_text(encoding='utf-8'))['verdicts'] else 'what was read'}: node look.mjs {_near(OUT)}")
        return 1
    say("\n".join([*told(home.name, r), f"  All of it: {_near(leave(r))}", f"  To see it: node look.mjs {_near(OUT)}",
                   *(["  And with the map of its surroundings, which asks the official map services: the same with --maps behind it."] if home.where["lat"] is not None and not example and not _there(home) else [])]))
    if kept.file.exists():
        say("  Which way its rooms face is still open. What was read is kept: the same command goes on from there, for instance once the maps answer again.")
    return 0
