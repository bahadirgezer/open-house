"""A stand-in for the site's run API, as an httpx transport: enough of the contract, in
contract 2, to walk a run end to end. It keeps
every write that landed, and every request, in order.

Its hunts are `hunts=`, as kind=hunts gives them; by default the tests' own hunt alone (tests/hunt_seed.py),
whose guidance is `preferences` and whose search is `scope`. A verdict stored or seeded without a hunt is the first
hunt's, so the tests written for one hunt stand."""

import copy
import hashlib
import json
import math
import re
import unicodedata

import httpx

from house import gone as gone_rule
from house.identity import address_key, address_parts
from tests import hunt_seed

STAGES = ["screen", "assess", "final"]
CONTRACT = 2
OWNER, OWNER_HUNT = hunt_seed.OWNER, hunt_seed.HUNT
VERSION = re.compile(r"[0-9a-f]{12}")
SAID_PER_HUNT = ("judge_version", "screen_version", "scope_version")
# The hunt's numbers: its stations, the ride limit, the queue's centre and its weight, all of each run.
OWNERS_NUMBERS = hunt_seed.NUMBERS
LEASE = 45 * 60_000
# What a batch may carry (store.ts BATCH_KEYS): a site of places knows the run's reports too.
BATCH_KEYS = ("contract", "run", "properties", "listings", "events", "verdicts", "health", "proposals", "inputs", "pages", "merges",
              "candidates", "skipped", "mail", "places", "register_ids", "missed", "register_checked", "prints", "settled", "readdressed")
REPORT_KEYS = ("hunt", "judged", "new", "waiting", "unchecked", "places", "only")
EVENT_KINDS = ("new", "price", "status", "description", "photos", "gone", "relisted")
HISTORY_KINDS = ("new", "price", "status", "relisted")   # what GET /api/state?kind=home gives a judge


# ---------------------------------------------------------------- a reading, as the site takes it (its own check is worker/lib/home-read.ts)

ROOM_KINDS = "living dining kitchen bedroom bathroom toilet office hall stairs storage laundry terrace balcony garden court garage cellar attic other".split()
NO_ROOM = "front back common plan view area drawing card elsewhere unclear".split()


def _text(x, most, empty=False):
    """A text of at most `most` signs as JavaScript counts them, with no sign nobody sees and none that turns the direction of writing."""
    return x is None and empty or isinstance(x, str) and 0 < len(x.encode("utf-16-le")) // 2 <= most and x == x.strip() and not any(unicodedata.category(c) in ("Cc", "Cf", "Cs", "Zl", "Zp") for c in x)


def _whole(x, low, high):
    return type(x) is int and low <= x <= high


def wrong_read(row, kept) -> str | None:
    """What the site would not take of one home's row. `kept`: what it has of the home."""
    if stray := set(row) - {"property_id", "read_at", "reader", "ads", "why", "error", "reading", "same", "trace"}:
        return f"{stray} is not part of a row"
    if not (_whole(row["read_at"], 1, 10**14) and re.fullmatch(r"[0-9a-f]{12}", row["reader"]) and all(_whole(n, 0, 1000) for n in row["ads"].values())):
        return '"read_at", "reader" or "ads"'
    if sum(k in row for k in ("why", "reading", "same")) != 1 or row.get("why", "portal") not in ("answer", "photos", "refused", "portal") or not _text(row.get("error"), 300, True):
        return 'one of "why", "reading" and "same", and "error" in plain words'
    if "trace" in row and not (isinstance(row["trace"], dict) and len(json.dumps(row["trace"], ensure_ascii=False)) <= 12_000):
        return '"trace" is too long'
    address = lambda u: _text(u, 600) and u.startswith("https://")
    if "same" in row:
        photos = ((kept or {}).get("reading") or {}).get("photos") or []
        return None if all(_whole(n, 1, len(photos)) and address(u) and _whole(w, 1, 20_000) and _whole(h, 1, 20_000) for n, u, w, h in row["same"]) and row["same"] else '"same" names photos of the reading it has'
    r = row.get("reading")
    if r is None:
        return None
    if set(r) != {"shows", "rooms", "photos", "flags", "missing", "unsure", "rang", "all"} or r["shows"] not in ("one home", "several homes", "drawings only"):
        return "the reading's own fields"
    if len(r["rooms"]) > 40 or [q["id"] for q in r["rooms"]] != [f"r{i}" for i in range(1, len(r["rooms"]) + 1)] or len({q["name"].casefold() for q in r["rooms"]}) < len(r["rooms"]):
        return "the rooms' ids or names"
    its = [p["in"] for p in r["photos"]]
    for q in r["rooms"]:
        if set(q) != {"id", "is", "name", "floor", "m2", "from", "seen", "says", "light", "why"} or not q["is"] or not set(q["is"]) <= set(ROOM_KINDS) or len(set(q["is"])) < len(q["is"]) \
                or q["from"] not in ("photos", "plan", "words") or (q["from"] == "photos") != (q["id"] in its) or not (q["floor"] is None or _whole(q["floor"], -3, 60)) \
                or not (q["m2"] is None or 1 <= q["m2"] <= 2000) or not (_text(q["name"], 60) and _text(q["seen"], 160, True) and _text(q["says"], 160, True) and _text(q["light"], 160, True) and _text(q["why"], 300, True)):
            return f"room {q['id']}"
        if re.search(r"\b(1[89]|20)\d\d\b", q["seen"] or ""):
            return f"a year in what is seen of {q['id']}"
    if not 0 < len(its) <= 60 or [p["n"] for p in r["photos"]] != list(range(1, len(its) + 1)) or not _whole(r["all"], len(its), 10_000):
        return "the photos' numbers"
    for p in r["photos"]:
        if set(p) != {"n", "print", "url", "w", "h", "in", "window", "sees", "shows", "real", "of"} or not re.fullmatch(r"[0-9a-f]{32}", p["print"]) or not address(p["url"]) \
                or not (_whole(p["w"], 1, 20_000) and _whole(p["h"], 1, 20_000)) or p["in"] not in NO_ROOM and p["in"] not in [q["id"] for q in r["rooms"]] or type(p["window"]) is not bool \
                or not (_text(p["sees"], 160, True) and _text(p["shows"], 160, True)) or p["real"] not in ("photo", "furnished", "drawn") or p["of"] not in ("this", "another", "unknown") \
                or p["of"] == "another" and p["in"] != "elsewhere":
            return f"photo {p['n']}"
    if len(r["flags"]) > 20 or not all(_whole(f["photo"], 1, len(its)) and _text(f["what"], 160) for f in r["flags"]):
        return "flags"
    if not all(len(r[k]) <= 12 and all(_text(t, 200) for t in r[k]) for k in ("missing", "unsure")):
        return "missing or unsure"
    return None if set(r["rang"]) <= {"bedrooms", "checker", "plan", "several", "unsure"} else "rang"


class Killed(BaseException):
    """The session died: raised after a request reached the site, before its answer arrived."""


class FakeSite:
    def __init__(self, homes, now=lambda: 1794812400000 + 60_000, hunts=None, contract=CONTRACT, places=True):
        self.hunts = None if hunts is None else copy.deepcopy(hunts)   # rows as kind=hunts gives them; None: the tests' own alone
        # A site of places: kind=hunts sends each hunt's places and their version, and a
        # batch may carry the run's reports and a catch-up's `only`. One from before places sends neither, and refuses
        # both: `reports` as store.ts BATCH_KEYS does; the head's `only` more strictly than store.ts, which leaves a
        # head's unknown keys unread, so that a run that sends it is seen to.
        self.knows_places = places
        self.older = False      # a site from before config/my.toml said only_home: its answer to a start doesn't speak of it
        # The steps of a run it knows, as its answer to a start says them; None: a site from before it said so, which knows
        # the three there were. It refuses a batch that names another (store.ts stepsOf). `sun` is in it where a test adds it:
        # else every home of every test would ask for its maps.
        self.step_names: tuple | None = ("load", "dedupe", "compare", "addresses", "place")
        self.places_version = 1           # the hunt's, when `hunts` is not given: Station and Centre
        self.reports: dict = {}           # (run id, hunt) -> its report, one a hunt however often it comes (store.ts keepReports)
        self.refuse_reports = 0           # answer 400 to this many batches that carry reports, saying `refuse_saying`
        self.refuse_saying = '"reports" is not part of a batch'   # as a site from before places says it
        self.refused: list = []           # (path, body, answer) of every write refused
        self.contract = contract          # what kind=meta says, and the only one it takes
        self.run_hunts: dict = {}         # (run id, hunt) -> the versions the run said of it, each once
        self.preferences = None  # the hunt's guidance, when `hunts` is not given; None: the seed's
        self.homes = {h["property"]["id"]: copy.deepcopy(h) for h in homes}
        self.now = now
        self.runs: dict = {}
        self.inputs: dict = {}
        self.verdicts: dict = {}          # id -> stored verdict
        self.places: dict = {}            # home id -> its place row, as the last batch that carried it left it
        self.suns: dict = {}              # home id -> its sun row, as POST /api/sun left it
        self.refuse_suns: set = set()     # homes whose worked-out row is refused, by name
        self.readings: dict = {}          # home id -> what a reader said of its rooms, as POST /api/rooms left it
        self.refuse_readings: set = set() # homes whose reading is refused
        self.unread = False               # kind=readings hands out homes only where a test says so: else every home of every test would have its photos fetched
        self.home_reads: dict = {}        # home id -> its `home_reads` row, as POST /api/readings left it
        self.gives_reading = True         # whether kind=home hands the reading out where it is asked for; a site from before says nothing of it
        self.gives_raw = True             # whether kind=home gives an opportunity's whole answer with it until its final call; a site from before gives its tier and score
        self.refuse_reads: set = set()    # homes whose reading, as it was read from their photos, is refused
        self.stale = 0                    # scores that no longer stand: `rescore` makes eight anew
        self.writes: list = []            # (path, body) of every write that landed
        self.requests: list = []          # (method, path, params) of every request
        self.kill_after: int | None = None  # die after this many requests
        self.status_for: dict = {}        # path -> forced status, for broken-site tests
        self.require_token = False        # answer 401 to a request without a bearer token
        self.actions: list = []           # the members' clicks, as GET /api/actions returns them
        self.refuse_merges = False        # answer 400 to a batch that carries merges
        self.lose_answers = 0             # store this many ingests, then drop the answer on the way back
        self.candidates: list = []        # pairs to decide, as GET /api/state?kind=candidates returns them
        self.merge_before_ingest: tuple | None = None   # (from, into): merged by someone else before the next ingest lands
        self.hold: dict = {}              # frozenset({a, b}) -> what a member's answer says: a merge of those two is not made, and listed under `held`
        self.again = 0                    # answer 409 `again` to this many batches that carry merges, storing nothing
        # The hunt's search, when `hunts` is not given: the seed's.
        self.scope = {"version": 1, "at": 1, "author": "him", "scope": copy.deepcopy(hunt_seed.SEARCH)}
        self.skipped: dict = {}           # key -> row hash: rows read and found outside the search
        self.skipped_facts: dict = {}     # key -> the facts it was left out for, or None (sent without them)
        self.mail_seen: list = []         # `mail` rows: the alert mails already read
        self.events: list = []            # every event row that landed
        self.health: list = []            # (run id, health row)
        self.pages: list = []             # (run id, page row)
        self.hold_listings: dict = {}     # listing key -> reason: stored, but left in the home it is in, and listed under `held`
        self.fail_ingests = 0             # answer 503 to this many ingests, storing nothing
        self.reactions: list = []         # the members' answers, as the `reactions` table holds them: id, property_id, verdict_id, at, thumb, reason, because, undone_at
        self.page = 500                   # rows a page of `kind=answers`, as store.ts PAGE
        self.prints: dict = {}            # photo url -> {"print"} or {"error"}, as `photo_prints` holds them

    def transport(self):
        return httpx.MockTransport(self.handle)

    # ------------------------------------------------------------ the wire

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.requests.append((request.method, path, dict(request.url.params)))
        if self.require_token and not request.headers.get("authorization", "").startswith("Bearer "):
            return httpx.Response(401, json={"error": "unauthorized"})
        if path in self.status_for:
            return httpx.Response(self.status_for[path], json={"error": "forced"})
        if request.method == "POST":
            body = json.loads(request.content)
            status, answer = {"/api/run/start": self.start, "/api/sun": self.sun, "/api/rooms": self.rooms, "/api/readings": self.read}.get(path, self.ingest)(body)
            if status == 200:
                self.writes.append((path, body))
            elif 400 <= status < 500:
                self.refused.append((path, body, answer))
            if status == 200 and path == "/api/ingest" and self.lose_answers:
                self.lose_answers -= 1
                raise httpx.ReadTimeout("timed out", request=request)
        elif path == "/api/actions":     # every hunt's, each naming its hunt and person
            status, answer = 200, {"rows": [{"hunt": self.first_hunt(), "person": OWNER, **copy.deepcopy(a)} for a in self.actions],
                                   "next": None, "asked": 1}
        elif request.url.params.get("kind") == "photos":
            status, answer = self.photos(request.url.params.get_list("key"))
        else:
            status, answer = self.state(dict(request.url.params))
        if self.kill_after is not None and len(self.requests) >= self.kill_after:
            self.kill_after = None
            raise Killed(f"killed after request {len(self.requests)}")
        return httpx.Response(status, json=answer)

    def holder(self, other_than=None):
        now = self.now()
        for r in self.runs.values():
            if r["id"] != other_than and r["status"] == "running" and r["lease_until"] > now:
                return r
        return None

    # ------------------------------------------------------------ the hunts

    def first_hunt(self):
        return OWNER_HUNT if self.hunts is None else self.hunts[0]["id"]

    def hunt_ids(self):
        return [OWNER_HUNT] if self.hunts is None else [h["id"] for h in self.hunts]

    @staticmethod
    def verdict_places_problem(places) -> str | None:
        """What store.ts placesRead refuses of what a verdict read of its hunt's places: anything but none, or a list of at
        most 8, each an id of its form (pl_ and 6 to 8 lowercase letters) and a km of 0 or more or null, and nothing else."""
        if places is None:
            return None
        why = '"places" must be a list of at most 8 places, each its id and km'
        if not isinstance(places, list) or len(places) > 8:
            return why
        for p in places:
            if not isinstance(p, dict):
                return why
            if set(p) - {"id", "km"}:
                return f'places: "{sorted(set(p) - {"id", "km"})[0][:40]}" is not part of a place it read'
            if not (isinstance(p.get("id"), str) and re.fullmatch(r"pl_[a-z]{6,8}", p["id"])):
                return "places: an id is pl_ and 6 to 8 lowercase letters"
            km = p.get("km")
            if km is not None and not (isinstance(km, (int, float)) and not isinstance(km, bool) and math.isfinite(km) and km >= 0):
                return f"places: {p['id']}'s km must be 0 or more, or null"
        return None

    def hunt_rows(self):
        """kind=hunts: the hunts given, or the seed's alone, its guidance `preferences` (by default the
        seed's) and its search `scope`."""
        if self.hunts is not None:
            rows = copy.deepcopy(self.hunts)
            for r in rows if not self.knows_places else ():
                for k in ("places", "places_version"):
                    (r.get("numbers") or {}).pop(k, None)
            return rows
        guidance = self.preferences
        if guidance is None:
            guidance = {"version": hunt_seed.GUIDANCE_VERSION, "at": 1, "author": "him", "text": hunt_seed.WORDS}
        return [{"id": OWNER_HUNT, "name": hunt_seed.NAME, "made_at": 1,
                 "members": [{"id": OWNER, "name": hunt_seed.OWNER_NAME, "for_them": True, "removed": False}],
                 "guidance": copy.deepcopy(guidance), "search": copy.deepcopy(self.scope),
                 "numbers": {**copy.deepcopy(OWNERS_NUMBERS), **({"places": copy.deepcopy(hunt_seed.PLACES),
                                                                  "places_version": self.places_version} if self.knows_places else {})}}]

    def places_version_of(self, hunt):
        row = next((r for r in self.hunt_rows() if r["id"] == hunt), None)
        return ((row or {}).get("numbers") or {}).get("places_version") or 0

    def contract_problem(self, said, what):
        if said == self.contract:
            return None
        return f"this site speaks contract {self.contract}; {what} says {'none' if said is None else f'contract {said}'}"

    def facts_problem(self, skipped):
        """What store.ts refuses of a skipped row's facts: anything but null, or an object of postcode
        and type (text or null) and price and bedrooms (numbers or null). A row without them is taken."""
        for s in skipped:
            f = s.get("facts")
            if f is None:
                continue
            if not isinstance(f, dict):
                return f'skipped {s["key"]}: "facts" must be postcode, type, price and bedrooms, as read, or null'
            stray = next((k for k in f if k not in ("postcode", "type", "price", "bedrooms")), None)
            if stray:
                return f'skipped {s["key"]}: "{stray}" is not one of its facts'
            for k in ("postcode", "type"):
                if f.get(k) is not None and not isinstance(f[k], str):
                    return f'skipped {s["key"]}: "{k}" must be text or null'
            for k in ("price", "bedrooms"):
                if f.get(k) is not None and (isinstance(f[k], bool) or not isinstance(f[k], (int, float))):
                    return f'skipped {s["key"]}: "{k}" must be a number or null'
        return None

    def head_problem(self, head):
        """What store.ts refuses of a run's head in contract 2: a version said at the top, run.hunts
        naming a hunt it does not hold, or a version that is not 12 hex; and run.only naming no hunt it holds."""
        if any(k in head for k in SAID_PER_HUNT):
            return "contract 2 names them per hunt, in run.hunts"
        if "only" in head and not self.knows_places:
            return 'run: "only" is not known to a site from before places'
        if head.get("only") is not None and head["only"] not in self.hunt_ids():
            return f"run.only: no hunt {head['only']}"
        for name in head.get("steps") or {}:
            if name not in (self.step_names or ("dedupe", "addresses", "place")):
                return f"run: \"{name}\" is not a step of the run's upkeep"
        for h in head.get("hunts") or []:
            if h.get("hunt") not in self.hunt_ids():
                return f"run.hunts: no hunt {h.get('hunt')}"
            for k in ("judge_version", "screen_version"):
                if h.get(k) is not None and not VERSION.fullmatch(str(h[k])):
                    return f"run.hunts: {h['hunt']}'s {k} must be 12 hex characters"
        return None

    def versions_said(self, run_id, said):
        """409 when a version said of a hunt differs from what this run said of it before; else None."""
        for h in said or []:
            was = self.run_hunts.get((run_id, h["hunt"]), {})
            for k in SAID_PER_HUNT:
                if h.get(k) is not None and was.get(k) is not None and was[k] != h[k]:
                    return {"error": f"run.hunts: {h['hunt']}'s {k} is said once a run, and this run said {was[k]}"}
        return None

    def note_versions(self, run_id, said):
        for h in said or []:
            was = self.run_hunts.setdefault((run_id, h["hunt"]), {})
            for k in SAID_PER_HUNT:
                if h.get(k) is not None:
                    was.setdefault(k, h[k])

    def reports_problem(self, reports):
        """What store.ts refuses of a batch's reports (reportsOf, reportsKnown): a key it doesn't know, a hunt named
        twice or not held, a count that isn't a whole number of 0 or more, `only` that isn't true or false, and places
        of a version the hunt's places haven't reached."""
        if reports is None:
            return None
        if not isinstance(reports, list):
            return "reports must be a list"
        named = set()
        for r in reports:
            stray = next((k for k in r if k not in REPORT_KEYS), None)
            if stray:
                return f'reports: "{stray[:40]}" is not part of a hunt\'s report'
            hunt = r.get("hunt")
            if not isinstance(hunt, str) or not hunt:
                return 'reports: "hunt" is required, the hunt the report is of'
            if hunt in named:
                return f"reports: {hunt} is named twice"
            named.add(hunt)
            for k in ("judged", "new", "waiting", "unchecked", "places"):
                if isinstance(r.get(k), bool) or not isinstance(r.get(k), int) or r[k] < 0:
                    return f"reports: {hunt}'s {k} must be a whole number, 0 or more"
            if not isinstance(r.get("only"), bool):
                return f"reports: {hunt}'s only must be true or false"
            if hunt not in self.hunt_ids():
                return f"reports: no hunt {hunt}"
            if r["places"] > self.places_version_of(hunt):
                return f"reports: {hunt}'s places {r['places']} is not a version its places have reached"
        return None

    # ------------------------------------------------------------ the writes

    def start(self, body):
        problem = self.contract_problem(body.get("contract"), "the start") or self.head_problem(body)
        if problem:
            return 400, {"error": problem}
        held = self.holder(body["id"])
        if held:
            return 409, {"error": "another run holds the lease", "run": {"id": held["id"]}}
        r = self.runs.get(body["id"])
        if r and r["status"] != "running":
            return 409, {"error": "this run already ended", "run": {"id": r["id"], "status": r["status"]}}
        twice = self.versions_said(body["id"], body.get("hunts"))
        if twice:
            return 409, twice
        self.note_versions(body["id"], body.get("hunts"))
        only = (self.runs.get(body["id"]) or {}).get("only") or body.get("only")   # the first named stands (store.ts COALESCE)
        # As long as was asked for, and never shorter than it already was (store.ts startRun).
        until = max((r or {}).get("lease_until") or 0, self.now() + (body["lease_minutes"] * 60_000 if body.get("lease_minutes") else LEASE))
        self.runs[body["id"]] = {**body, "only": only, "status": "running", "lease_until": until}
        return 200, {"ok": True, "lease_until": until, "calibrated": False, "last_done": None, **({} if self.older else {"only_home": bool(body.get("only_home"))}),
                     **({"steps": list(self.step_names)} if self.step_names else {})}

    def ingest(self, body):
        # As store.ts: a batch that names no contract is taken; one that names another is not.
        problem = None if body.get("contract") is None else self.contract_problem(body.get("contract"), "the batch")
        stray = next((k for k in body if k not in BATCH_KEYS + (("reports",) if self.knows_places else ())), None)
        problem = problem or (f'"{stray}" is not part of a batch' if stray else None)
        problem = problem or self.head_problem(body["run"]) or self.facts_problem(body.get("skipped", []))
        if problem:
            return 400, {"error": problem}
        if body.get("reports") is not None and self.refuse_reports:
            self.refuse_reports -= 1
            return 400, {"error": self.refuse_saying}
        problem = self.reports_problem(body.get("reports"))
        if problem:
            return 400, {"error": problem}
        run = body["run"]
        held = self.holder(run["id"])
        if held:
            return 409, {"error": "another run holds the lease", "run": {"id": held["id"]}}
        twice = self.versions_said(run["id"], run.get("hunts"))
        if twice:
            return 409, twice
        merges = body.get("merges", [])
        if merges and (self.refuse_merges or len(merges) > 4):
            return 400, {"error": "at most 4 merges a batch" if len(merges) > 4 else "refused"}
        if merges and self.again:
            self.again -= 1
            return 409, {"error": "you answered about these ads while the batch was being stored. Nothing was stored. Please send the batch again",
                         "again": True, "guard": "apart_in_one"}
        held = [{"kind": "merge", "from": m["from"], "into": m["into"], **self.hold[frozenset((m["from"], m["into"]))]}
                for m in merges if frozenset((m["from"], m["into"])) in self.hold]
        merges = [m for m in merges if frozenset((m["from"], m["into"])) not in self.hold]
        for m in merges:
            if m["from"] not in self.homes or m["into"] not in self.homes:
                return 400, {"error": f"merge: unknown property {m['from']} or {m['into']}"}
            if self.homes[m["into"]]["property"].get("merged_into"):
                return 400, {"error": f"merge: {m['into']} is itself merged"}
        if self.merge_before_ingest and body.get("register_ids"):
            gone, into = self.merge_before_ingest
            self.merge_before_ingest = None
            self.homes[gone]["property"]["merged_into"] = into
        ids = body.get("register_ids", [])
        if ids and body.get("properties"):
            return 400, {"error": "register ids are sent by themselves"}
        checks = body.get("register_checked", [])
        for what, rows_ in (("register id", ids), ("register check", checks)):
            for r in rows_:
                target = self.homes.get(r["property_id"])
                if target is None:
                    return 400, {"error": f"{what} for {r['property_id']}: unknown property {r['property_id']}"}
                if target["property"].get("merged_into"):
                    return 400, {"error": f"{what} for {r['property_id']}: {r['property_id']} was merged into {target['property']['merged_into']}; use that id"}
        holders = {h["property"]["address_id"]: i for i, h in sorted(self.homes.items())
                   if not h["property"].get("merged_into") and h["property"].get("address_id")}
        for r in ids:   # as store.ts `registered`: the homes holding an id, and the batch's own rows before this one
            taken = holders.get(r["address_id"])
            if taken and taken != r["property_id"]:
                return 400, {"error": f"property {r['property_id']}: {taken} is already the home with the register's address {r['address_id']}",
                             "property": r["property_id"], "same_as": taken, "address_id": r["address_id"]}
            holders[r["address_id"]] = r["property_id"]
        for r in ids:   # as store.ts: the register's point, sent with the id, is the home's pin from then on
            prop = self.homes[r["property_id"]]["property"]
            prop.update({k: r[k] for k in ("lat", "lon") if r.get(k) is not None}, address_id=r["address_id"],
                        **({"register_checked": self._stored_key(prop), "placed_key": self._stored_key(prop)} if r.get("lat") is not None else {}))
        for r in checks:   # kept only while its address is still the one asked about
            prop = self.homes[r["property_id"]]["property"]
            if self._key(prop) == r["address_key"]:
                prop.update({k: r[k] for k in ("lat", "lon") if r.get(k) is not None}, register_checked=r["address_key"],
                            **({"placed_key": r["address_key"]} if r.get("lat") is not None else {}))
        if self.fail_ingests:
            self.fail_ingests -= 1
            return 503, {"error": "the site is busy"}
        problem = self.rows_problem(body)
        if problem:
            return 400, {"error": problem}
        for p in body.get("properties", []):
            if p["id"] not in self.homes:
                continue
            taken = next((i for i, h in self.homes.items() if i != p["id"] and not h["property"].get("merged_into")
                          and p.get("address_id") and h["property"].get("address_id") == p["address_id"]), None)
            if taken:
                return 400, {"error": f"property {p['id']}: {taken} is already the home with the register's address {p['address_id']}",
                             "property": p["id"], "same_as": taken, "address_id": p["address_id"]}
        for p in body.get("properties", []):
            if p["id"] in self.homes:
                prop = self.homes[p["id"]]["property"]
                placed = prop.get("placed_key") and prop["placed_key"] == self._key({**prop, **{k: v for k, v in p.items() if v is not None}}) and prop.get("lat") is not None
                prop.update({k: v for k, v in p.items() if k != "id" and v is not None and not (placed and k in ("lat", "lon"))})
        for c in body.get("candidates", []):
            for end in (c["a"], c["b"]):
                went = self.homes.get(end, {}).get("property", {}).get("merged_into") or {m["from"]: m["into"] for m in merges}.get(end)
                if went:
                    return 400, {"error": f"candidate {c['a']}, {c['b']}: {end} was merged into {went}; use that id"}
        for c in body.get("candidates", []):
            asked = next((x for x in self.candidates if {x["a"], x["b"]} == {c["a"], c["b"]}), None)
            if asked is None:
                self.candidates.append({**c, "decided": None})
            elif asked.get("decided") is None and c.get("evidence") is not None:    # as same.ts candidateStatement
                asked["evidence"] = copy.deepcopy(c["evidence"])
        for r in body.get("settled", []):     # as same.ts settledStatement: never a pair somebody answered or touched
            for x in self.candidates:
                if {x["a"], x["b"]} == {r["a"], r["b"]} and x.get("decided") is None and not x.get("his"):
                    x["settled"] = r["rule"]
        anew = body.get("readdressed", [])    # as store.ts `readdress`: the home's address, whole; never one another live home holds
        if anew and (body.get("properties") or ids or body.get("merges")):
            return 400, {"error": "addresses read anew are sent by themselves"}
        spots = {(self._stored_key(h["property"]), h["property"].get("address_slot") or 0): i for i, h in self.homes.items()
                 if not h["property"].get("merged_into") and self._stored_key(h["property"]) and i not in {a["property_id"] for a in anew}}
        for a in anew:
            went = self.homes[a["property_id"]]["property"].get("merged_into")
            if went:
                return 400, {"error": f"address of {a['property_id']}: {a['property_id']} was merged into {went}; use that id"}
            spot = (self._key(a), a["address_slot"])
            if spot[0] and spots.get(spot, a["property_id"]) != a["property_id"]:
                return 400, {"error": f"property {a['property_id']}: {spots[spot]} is already the home at its address",
                             "property": a["property_id"], "same_as": spots[spot], "address_key": spot[0]}
            spots[spot] = a["property_id"]
        for a in anew:
            prop = self.homes[a["property_id"]]["property"]
            if self._stored_key(prop) != self._key(a) or (prop.get("address_slot") or 0) != a["address_slot"]:
                prop["address_id"] = None
            prop.pop("address_key", None)
            prop.update({k: a.get(k) for k in ("street", "number", "box", "address_slot")}, postcode=a.get("postcode") or prop.get("postcode"),
                        **{k: a[k] for k in ("lat", "lon") if a.get(k) is not None})
        for m in merges:
            gone, stays = self.homes[m["from"]], self.homes[m["into"]]
            gone["property"]["merged_into"] = m["into"]
            stays["listings"] += gone["listings"]
            gone["listings"] = []
        for i in body.get("inputs", []):
            if hashlib.sha256(i["json"].encode()).hexdigest()[:32] != i["hash"]:
                return 400, {"error": f"input {i['hash']}: the hash is not the hash of its text"}
        for v in body.get("verdicts", []):
            if v["input_hash"] not in self.inputs and v["input_hash"] not in {i["hash"] for i in body.get("inputs", [])}:
                return 400, {"error": f"verdict for {v['property_id']}: unknown input {v['input_hash']}"}
            if v["property_id"] not in self.homes:
                return 400, {"error": f"verdict for {v['property_id']}: unknown property"}
            if not v.get("hunt"):
                return 400, {"error": f'verdict for {v["property_id"]}: "hunt" is required, the hunt it judged for'}
            if v["hunt"] not in self.hunt_ids():
                return 400, {"error": f"verdict for {v['property_id']}: no hunt {v['hunt']}"}
            problem = self.verdict_places_problem(v.get("places"))
            if problem:
                return 400, {"error": f"verdict for {v['property_id']}: {problem}"}
        # The site's own rules for verdicts (site/worker/store.ts verdict_guard): a verdict is
        # written once, and a final call stands on the assessor's opportunity, same home, same
        # input, same hunt.
        for v in body.get("verdicts", []):
            vid = f"{v['property_id']}:{run['id']}:{v['stage']}:{v['hunt']}"
            was = self.verdicts.get(vid)
            # What it read of the places is not part of what it said (store.ts CHANGED): sent again with other places,
            # a verdict is the same verdict.
            if was is not None and {k: x for k, x in was.items() if k not in ("id", "run_started", "places")} != {k: x for k, x in v.items() if k != "places"}:
                return 409, {"error": f"verdict {vid}: already stored with other content. A verdict is written once"}
            if v["stage"] == "final" and not any(
                    a["stage"] == "assess" and a["tier"] == "opportunity" and a["property_id"] == v["property_id"]
                    and a["input_hash"] == v["input_hash"] and a.get("hunt", self.first_hunt()) == v["hunt"]
                    for a in [*self.verdicts.values(), *body.get("verdicts", [])]):
                return 400, {"error": f"verdict for {v['property_id']} in hunt {v['hunt']}: a final call stands only on the assessor's "
                                      f"opportunity for the same home, in the same hunt, on the same input, and there is none on input {v['input_hash']}"}
        if sum(len(rows) for rows in body.values() if isinstance(rows, list)) > 50:
            return 413, {"error": "at most 50 rows a batch"}
        problem = self.places_problem(body.get("places", [])) or self.prints_problem(body.get("prints", []))
        if problem:
            return 400, {"error": problem}
        for r in body.get("prints", []):      # as store.ts: a print stands; what is not one is replaced by a later answer
            if "print" not in self.prints.get(r["url"], {}):
                self.prints[r["url"]] = {k: r[k] for k in ("print", "error") if r.get(k) is not None}
        for i in body.get("inputs", []):
            self.inputs.setdefault(i["hash"], i["json"])
        for v in body.get("verdicts", []):
            vid = f"{v['property_id']}:{run['id']}:{v['stage']}:{v['hunt']}"
            self.verdicts[vid] = {**v, "id": vid, "run_started": run["started"]}
        for p in body.get("places", []):
            self.store_place(p)
        held += self.store_rows(body, run)
        self.note_versions(run["id"], run.get("hunts"))
        for rep in body.get("reports") or []:
            self.reports[(run["id"], rep["hunt"])] = copy.deepcopy(rep)
        r = self.runs.setdefault(run["id"], {**run, "lease_until": 0})
        if r.get("only") is None and run.get("only") is not None:
            r["only"] = run["only"]
        if r["status"] == "running":
            r.update({k: run[k] for k in ("status", "finished", "summary") if run.get(k) is not None})
        if run.get("steps") is not None:   # what the run's upkeep did, as the run last said it (store.ts runStatement)
            r["steps"] = copy.deepcopy(run["steps"])
            r["lease_until"] = self.now() + LEASE if r["status"] == "running" else 0
        return 200, {"ok": True, "counts": {}, "pushed": 0, "held": held}

    @staticmethod
    def prints_problem(rows):
        """A `prints` row checked the way site/worker/store.ts checks it."""
        for r in rows:
            stray = set(r) - {"url", "print", "error"}
            if stray:
                return f"print: \"{sorted(stray)[0]}\" is not part of it"
            if not isinstance(r.get("url"), str) or not r["url"].startswith("https://") or len(r["url"]) > 2000:
                return "print: \"url\" must be the photo's https address"
            if (r.get("print") is None) == (r.get("error") is None):
                return f"print of {r['url']}: a print or an error, one of the two"
            if r.get("print") is not None and not re.fullmatch(r"[0-9a-f]{32}", str(r["print"])):
                return f"print of {r['url']}: \"print\" must be 32 hex characters"
        return None

    def photos(self, keys):
        """GET /api/state?kind=photos, as store.ts statePhotos: each ad's first 40 photos, with what is held of each."""
        if not keys or len(keys) > 25:
            return 400, {"error": "photos: 1 to 25 ads a request"}
        ads = {l["key"]: l for h in self.homes.values() for l in h["listings"]}
        rows = [{"key": k, "photos": [{"url": u, "print": self.prints.get(u, {}).get("print"), "error": self.prints.get(u, {}).get("error")}
                                      for u in ((ads[k].get("data") or {}).get("photos") or [])[:40]]}
                for k in keys if k in ads]
        return 200, {"rows": rows}

    PROPERTY_FIELDS = ("id", "postcode", "street", "number", "box", "lat", "lon", "type", "bedrooms", "living_m2",
                       "plot_m2", "price", "status", "main_photo", "address_slot")

    @staticmethod
    def _key(p):
        return address_key(p.get("postcode"), *address_parts(p.get("street"), p.get("number"), p.get("box")))

    def _stored_key(self, p):
        """The key the site holds: of this version's reading, or the one a test gives one home stored by an older one."""
        return p["address_key"] if "address_key" in p else self._key(p)

    def rows_problem(self, body):
        """What the real site refuses of homes, listings and events, the whole batch with it: a row about a
        home that is neither in the batch nor on the site, or merged away; a listing whose key is not
        source:source_id; an event of a kind it does not know; coordinates off the globe; and a new home at
        an address another home holds in the same slot (one home, one row)."""
        new = {p["id"] for p in body.get("properties", []) if p["id"] not in self.homes}
        for row, what in [(l, f"listing {l.get('key')}") for l in body.get("listings", [])] + \
                         [(m, f"missed {m.get('key')}") for m in body.get("missed", [])] + \
                         [(e, f"event {e.get('kind')}") for e in body.get("events", [])]:
            pid = row.get("property_id")
            if pid not in self.homes and pid not in new:
                return f"{what}: unknown property {pid}"
            went = self.homes.get(pid, {}).get("property", {}).get("merged_into")
            if went:
                return f"{what}: {pid} was merged into {went}; use that id"
        for l in body.get("listings", []):
            if l.get("key") != f"{l.get('source')}:{l.get('source_id')}":
                return f"listing {l.get('key')}: the key must be source:source_id"
        for e in body.get("events", []):
            if e.get("kind") not in EVENT_KINDS:
                return f"event.kind must be one of {', '.join(EVENT_KINDS)}"
        # The gone rule, as store.ts refuses it (schema/gone-rule.json): an ad the site holds, in the
        # home that holds it, marked gone only at the count and for a reason the rule names.
        for m in body.get("missed", []):
            where = next((hid for hid, h in self.homes.items() if any(x["key"] == m.get("key") for x in h["listings"])), None)
            if where is None:
                return f"missed: unknown listing {m.get('key')}"
            if where != m.get("property_id"):
                return f"missed: listing {m['key']} is in home {where}, not {m.get('property_id')}"
            if m.get("status") is not None and (m["status"] != "under_option" or m.get("gone") is not None):
                return f"missed {m['key']}: \"status\" is what an ad that is not gone says of itself, under_option and nothing else"
            if m.get("gone") is not None and (m["gone"] not in gone_rule.BECAUSE or m.get("missed_runs", 0) < gone_rule.after(m["gone"])
                                              or (m["gone"] == gone_rule.OTHERS and m["key"].split(":", 1)[0] not in gone_rule.UNCOUNTED)):
                return f"missed: listing {m['key']} is gone only after {gone_rule.GONE_AFTER} runs absent, for a reason the rule names"
        for p in body.get("properties", []):
            for name, most in (("lat", 90), ("lon", 180)):
                if p.get(name) is not None and abs(p[name]) > most:
                    return f'property {p["id"]}: "{name}" must be a {"latitude" if name == "lat" else "longitude"}'
        held = {}
        for hid, h in self.homes.items():
            q = h["property"]
            if not q.get("merged_into") and self._key(q):
                held[(self._key(q), q.get("address_slot") or 0)] = hid
        for p in body.get("properties", []):
            if p["id"] in self.homes or not self._key(p):
                continue
            spot = (self._key(p), p.get("address_slot") or 0)
            if spot in held:
                return f"property {p['id']}: {held[spot]} is already the home at this address"
            held[spot] = p["id"]
        return None

    def store_rows(self, body, run):
        """Homes, listings, events, skipped rows, health, pages and mail, as the real site stores them.
        Answers what was held: ads an answer keeps in the home they are in."""
        for p in body.get("properties", []):
            if p["id"] not in self.homes:
                prop = {k: None for k in self.PROPERTY_FIELDS}
                prop.update({k: v for k, v in p.items() if v is not None}, merged_into=None, user_status=None,
                            first_seen=run["started"])
                prop["status"] = prop["status"] or "for_sale"
                self.homes[p["id"]] = {"property": prop, "listings": [], "history": [], "verdict": None, "answers": []}
        held = []
        for l in body.get("listings", []):
            row = {k: l.get(k) for k in ("key", "source", "url", "price", "status", "hash", "row_hash", "missed_runs")}
            row.update(gone=bool(l.get("gone")), data=copy.deepcopy(l.get("data") or {}), last_seen=run["started"])
            where = next((hid for hid, h in self.homes.items() if any(x["key"] == l["key"] for x in h["listings"])), None)
            was_gone = where is not None and any(x["key"] == l["key"] and x.get("gone") for x in self.homes[where]["listings"])
            to = l["property_id"]
            if l["key"] in self.hold_listings:
                held.append({"kind": "listing", "key": l["key"], "property_id": where or to, "wanted": to,
                             "reason": self.hold_listings[l["key"]]})
                to = where or to
            before = next((x.get("seen_in_search") for h in self.homes.values() for x in h["listings"] if x["key"] == l["key"]), None)
            row["seen_in_search"] = before if l.get("seen") is False else run["started"]
            for h in self.homes.values():
                h["listings"] = [x for x in h["listings"] if x["key"] != l["key"]]
            self.homes[to]["listings"].append(row)
            # A new or returning live ad puts a home back on sale (home_back_with_an_ad).
            if not row["gone"] and (was_gone or where != to) and row.get("status") != "sold":
                prop = self.homes[to]["property"]
                if prop.get("status") == "gone" and not prop.get("merged_into"):
                    prop["status"] = "under_option" if row.get("status") == "under_option" else "for_sale"
        for m in body.get("missed", []):
            hid = next(i for i, h in self.homes.items() if any(x["key"] == m["key"] for x in h["listings"]))
            ad = next(x for x in self.homes[hid]["listings"] if x["key"] == m["key"])
            if ad.get("gone"):
                continue
            ad.update(missed_runs=m["missed_runs"], last_seen=run["started"])
            prop = self.homes[hid]["property"]
            if m.get("status"):                      # the home is under option when an ad of it still there says so (joins.ts OFFERED)
                ad["status"] = m["status"]
                if prop.get("status") == "for_sale":
                    prop["status"] = m["status"]
            if m.get("gone"):
                ad["gone"] = True
                # the home is gone when every ad of it is (home_gone_with_its_ads)
                if all(x.get("gone") for x in self.homes[hid]["listings"]) and not prop.get("merged_into"):
                    prop["status"] = "gone"
        for e in body.get("events", []):
            self.events.append(copy.deepcopy(e))
            if e["kind"] in HISTORY_KINDS:
                self.homes[e["property_id"]].setdefault("history", []).append(
                    {"at": e["at"], "kind": e["kind"], "old": e.get("old"), "new": e.get("new"), "listing_key": e.get("listing_key")})
        for s in body.get("skipped", []):
            self.skipped[s["key"]] = s["row_hash"]
            f = s.get("facts")
            self.skipped_facts[s["key"]] = None if f is None else {k: f.get(k) for k in ("postcode", "type", "price", "bedrooms")}
        self.health += [(run["id"], copy.deepcopy(h)) for h in body.get("health", [])]
        self.pages += [(run["id"], copy.deepcopy(p)) for p in body.get("pages", [])]
        for m in body.get("mail", []):
            if not any(x["id"] == m["id"] for x in self.mail_seen):
                self.mail_seen.append(copy.deepcopy(m))
        return held

    def current(self, home_id, hunt=None):
        """The hunt's current verdict on one home (the first hunt's unless named): a verdict seeded
        without a hunt is the first hunt's."""
        given = self.given(home_id, hunt)
        return given[0] if given else None

    def given(self, home_id, hunt=None):
        """The hunt's last verdict on each home this one is made of, the latest first: a join keeps the better founded of
        two (site/worker/joins.ts STANDS; here simply the later), and the run is told of the others (`judged`)."""
        hunt, last = hunt or self.first_hunt(), {}
        rank = lambda v: (v["run_started"], STAGES.index(v["stage"]))
        for v in self.verdicts.values():
            on = v["property_id"]
            of = (self.homes.get(on, {}).get("property", {}).get("merged_into")) or on
            if of == home_id and v.get("hunt", self.first_hunt()) == hunt and (on not in last or rank(v) > rank(last[on])):
                last[on] = v
        return sorted(last.values(), key=rank, reverse=True)

    def state(self, params):
        kind = params.get("kind")
        if kind == "meta":
            held = self.holder()
            return 200, {"contract": self.contract, "calibrated": False, "calibrated_at": None, "last_run": None,
                         "running": None if held is None else {"id": held["id"], "started": held["started"],
                                                                "lease_until": held["lease_until"]}}
        if kind == "hunts":
            return 200, {"rows": self.hunt_rows()}
        if kind in ("preferences", "scope"):
            return 400, {"error": "contract 2: read kind=hunts"}
        if kind in ("home", "answers"):     # as store.ts knownHunt: the hunt is named, and held
            hunt = params.get("hunt")
            if not hunt:
                return 400, {"error": "hunt is required: the id of a hunt kind=hunts lists"}
            if hunt not in self.hunt_ids():
                return 400, {"error": f"no hunt {hunt}"}
        if kind == "properties":
            rows = []
            for hid in sorted(self.homes):
                p = self.homes[hid]["property"]
                verdicts = {}
                for hunt in self.hunt_ids():
                    v = self.current(hid, hunt)
                    if v is not None:
                        verdicts[hunt] = {k: v.get(k) for k in ("stage", "tier", "score", "input_hash", "judge_version")}
                rows.append({**{k: p.get(k) for k in ("id", "postcode", "street", "number", "box", "lat", "lon", "type",
                                                        "bedrooms", "living_m2", "price", "status", "merged_into",
                                                        "first_seen", "address_slot", "address_id", "register_checked", "placed_key")},
                             "address_key": self._stored_key(p), "verdicts": verdicts})
            return 200, {"rows": rows, "next": None}
        if kind == "candidates":
            return 200, {"rows": copy.deepcopy(self.candidates)}
        if kind == "listings":
            rows = [{"key": l["key"], "property_id": hid, "epc_ref": (l.get("data") or {}).get("epc_ref") or None,
                     **{k: l.get(k) for k in ("hash", "row_hash", "price", "status")},
                     "missed_runs": l.get("missed_runs") or 0, "gone": bool(l.get("gone")),
                     "last_seen": l.get("last_seen"), "seen_in_search": l.get("seen_in_search"),
                     "source": l.get("source") or l["key"].split(":", 1)[0], "url": l.get("url"),
                     **{k: (l.get("data") or {}).get(k) for k in ("postcode", "street", "number", "box", "lat", "lon", "type", "bedrooms", "living_m2",
                                                                      "epc_kwh", "build_year", "condition")}}
                    for hid in sorted(self.homes) for l in self.homes[hid]["listings"]]
            return 200, {"rows": sorted(rows, key=lambda r: r["key"]), "next": None}
        if kind == "skipped":
            listed = {l["key"] for h in self.homes.values() for l in h["listings"]}
            return 200, {"rows": [{"key": k, "row_hash": v, "facts": copy.deepcopy(self.skipped_facts.get(k))}
                                  for k, v in sorted(self.skipped.items()) if k not in listed], "next": None}
        if kind == "mail":
            return 200, {"rows": [{"id": m["id"]} for m in self.mail_seen]}
        if kind == "home":       # for its judge in one hunt: that hunt's verdict, answers and notes
            h = self.homes.get(params.get("id"))
            if h is None:
                return 404, {"error": "no such home"}
            v = self.current(h["property"]["id"], params["hunt"])
            home = copy.deepcopy(h)
            home["answers"] = [{**a, "by": a.get("by", OWNER)} for a in home.get("answers") or []]
            notes = [n for n in home.get("notes") or [] if n.get("hunt", self.first_hunt()) == params["hunt"]]   # that hunt's alone
            if params.get("reading") == "1" and self.gives_reading:
                read = self.home_reads.get(h["property"]["id"]) or {}
                home["reading"] = copy.deepcopy({k: read[k] for k in ("at", "ads", "reading")}) if read.get("reading") and not read.get("why") else None
            return 200, {**home, "notes": notes, "verdict": None if v is None else
                         {**{k: v[k] for k in ("id", "stage", "tier", "score", "input_hash", "judge_version")}, "places": v.get("places"),
                          **({"raw": copy.deepcopy(v["raw"])} if self.gives_raw and v.get("raw") and (v["stage"], v["tier"]) == ("assess", "opportunity") else {})},
                         "judged": [{k: x[k] for k in ("stage", "tier", "input_hash", "judge_version")} for x in self.given(h["property"]["id"], params["hunt"])[1:]]}
        if kind == "answers":    # as store.ts stateAnswers: the hunt's latest answer not taken back, per home, with its verdict
            stands: dict = {}
            for r in self.reactions:
                if r.get("hunt", self.first_hunt()) != params["hunt"]:
                    continue
                if r.get("undone_at") is None and (r["property_id"] not in stands
                                                   or (r["at"], r["id"]) > (stands[r["property_id"]]["at"], stands[r["property_id"]]["id"])):
                    stands[r["property_id"]] = r
            rows = []
            for pid in sorted(p for p in stands if p > params.get("after", "")):
                r, v = stands[pid], self.verdicts.get(stands[pid].get("verdict_id"))
                rows.append({"property_id": pid, "answer": {**{k: r.get(k) for k in ("id", "at", "thumb", "reason", "because", "verdict_id")},
                                                            "by": r.get("by", OWNER)},
                             "verdict": None if v is None else {"id": v["id"], **{k: v.get(k) for k in
                                                                                    ("stage", "tier", "score", "judge_version", "input_hash")}}})
            full = len(rows) > self.page
            return 200, {"rows": rows[:self.page], "next": rows[self.page - 1]["property_id"] if full else None}
        if kind == "input":
            h = params.get("hash", "")
            if not re.fullmatch(r"[0-9a-f]{32}", h):
                return 400, {"error": "hash must be the 32 hex characters an input is stored under"}
            if h not in self.inputs:
                return 404, {"error": "no such input"}
            return 200, {"hash": h, "json": self.inputs[h], "at": 1}
        if kind == "places":     # every home the run may look up, what it needs to decide how, and what its place says
            rows = []
            for hid in sorted(self.homes):
                p, place = self.homes[hid]["property"], self.places.get(hid) or {}
                if p.get("lat") is not None and p.get("lon") is not None and not p.get("merged_into") and p.get("status") != "gone":
                    rows.append({"property_id": hid, "lat": p["lat"], "lon": p["lon"], "type": p.get("type"),
                                 "has_number": bool((p.get("number") or "").strip()),
                                 **{k: place.get(k) for k in ("looked_up_at", "error", "read_lat", "read_lon", "precision")}})
            return 200, {"rows": rows, "next": None}
        if kind == "sun":        # lib/sun.ts stateSun: never worked out, older sums, another address, or a failure a day old; best first
            def due(hid, p):
                s = self.suns.get(hid)
                return s is None or (s["looked_up_at"] < self.now() - 86_400_000 if s.get("error") else
                                     s["version"] < int(params["version"]) or s["address_key"] != self._key(p))
            rows = []
            for hid in self.homes:
                p = self.homes[hid]["property"]
                if (p.get("street") or "").strip() and (p.get("number") or "").strip() and not p.get("merged_into") and p.get("status") != "gone" \
                        and (hid == params["id"] if params.get("id") else due(hid, p)) \
                        and params.get("region") in (None, "be-bru" if p["postcode"].startswith("1") and p["postcode"] < "1300" else "be-vl"):
                    rows.append({"property_id": hid, **{k: p.get(k) for k in ("postcode", "street", "number", "box", "lat", "lon", "type", "address_id")},
                                 "address_key": self._key(p), "building": None,
                                 "year": max((l["data"]["build_year"] for l in self.homes[hid]["listings"] if l["data"].get("build_year")), default=None)})
            best = {hid: max((v["score"] + {"opportunity": 1000, "maybe": 500}.get(v["tier"], 0) for v in self.verdicts.values()
                              if v["property_id"] == hid), default=0) for hid in self.homes}
            rows.sort(key=lambda r: (-best[r["property_id"]], r["property_id"]))
            again = [r for r in rows if (self.suns.get(r["property_id"]) or {}).get("error")]       # one look in four is of one that failed
            new, rows = [r for r in rows if r not in again], []
            while new or again:
                rows += new[:3] + again[:1]
                new, again = new[3:], again[1:]
            return 200, {"rows": rows[:self.page], "waiting": len(rows)}
        if kind == "readings":   # homes worth opening whose photos no agent of this edition has read as they are now; best first
            if not 0 <= int(params["most"]) <= 40:
                return 400, {"error": '"most" must be how many homes to hand out, 0 to 40'}
            rows = []
            for hid, h in self.homes.items() if self.unread else ():
                p, last, ads = h["property"], self.home_reads.get(hid) or {}, self._ads(h)
                score = max((v["score"] for v in self.verdicts.values() if v["property_id"] == hid), default=0)
                stands = last.get("reader") == params["reader"] and all((last.get("ads") or {}).get(k) == n for k, n in ads.items()) and \
                    (last.get("why") != "portal" or last["read_at"] > self.now() - 72_000_000)
                if score >= 65 and any(ads.values()) and not p.get("merged_into") and p.get("status") != "gone" and not stands:
                    rows.append((-score, hid, {"property_id": hid, **{k: p.get(k) for k in ("type", "bedrooms", "living_m2", "box")},
                                               "prints": [[x["n"], x["print"]] for x in last["reading"]["photos"]] if last.get("reading") and last["reader"] == params["reader"] and not last.get("why") else None,
                                               "listings": [{**{k: l.get(k) for k in ("key", "source", "gone")},
                                                             "data": {k: l["data"].get(k) for k in ("photos", "description", "build_year", "floor")}} for l in h["listings"]]}))
            return 200, {"rows": copy.deepcopy([r for *_, r in sorted(rows, key=lambda r: r[:2])][:int(params["most"])]), "waiting": len(rows)}
        if kind == "rooms":      # homes worth opening whose sides are known and whose photos were read, and that no reader of this edition saw as they are now; best first
            rows = []
            for hid, h in self.homes.items():
                s, last = self.suns.get(hid) or {}, self.readings.get(hid) or {}
                ads = [l for l in h["listings"] if not l.get("gone")]
                has = {"ads": len(ads), "photos": sum(len(l["data"].get("photos") or []) for l in ads)}
                score = max((v["score"] for v in self.verdicts.values() if v["property_id"] == hid), default=0)
                read = self.home_reads.get(hid) or {}
                stands = last.get("reader") == params["reader"] and last.get("building") == s.get("building") and last.get("of") == read.get("at") and \
                    (last.get("why") != "maps" or last["read_at"] > self.now() - 72_000_000)
                if s.get("sides") and s["version"] == int(params["version"]) and score >= 65 and read.get("reading") and not stands:
                    p = h["property"]
                    rows.append((-score, hid, {"property_id": hid, **{k: p.get(k) for k in ("type", "bedrooms", "living_m2", "box")}, **has,
                                               "listings": [{k: l.get(k) for k in ("key", "source", "gone", "data")} for l in h["listings"]],
                                               "sun": {k: s.get(k) for k in ("building", "top", "back", "x", "y", "lat", "lon", "sides", "plan")}, "reading": read["reading"], "of": read["at"]}))
            return 200, {"rows": copy.deepcopy([r for *_, r in sorted(rows, key=lambda r: r[:2])][:int(params["most"])]), "waiting": len(rows)}
        return 400, {"error": "kind?"}

    def rooms(self, body):
        """`POST /api/rooms`: a batch under the run that holds the lease, whole or not at all, one row for each home, and no more of them than it can
        work the hours of sun out for in one request."""
        r = self.runs.get(body.get("run"))
        if not r or r["status"] != "running" or r["lease_until"] <= self.now():
            return 409, {"error": "this run does not hold the lease", "run": None}
        assert len(body["rows"]) <= 5, "the run sends five at most"
        for n, row in enumerate(body["rows"], 1):
            wrong = '"notes" is too long' if row["property_id"] in self.refuse_readings and not row.get("why") else \
                self._wrong_reading(row, self.home_reads.get(row["property_id"]) or {})
            if wrong:
                return 400, {"error": f'rooms {n} ({row["property_id"]}): {wrong}'}
        stale = [row["property_id"] for row in body["rows"] if row["of"] != (self.home_reads.get(row["property_id"]) or {}).get("at")]
        rows = [row for row in body["rows"] if row["property_id"] not in stale]
        for row in rows:                     # one that could not be read keeps what an earlier reading said
            self.readings[row["property_id"]] = {**(self.readings.get(row["property_id"], {}) if row.get("why") else {}), **copy.deepcopy(row)}
        return 200, {"ok": True, "stored": len(rows), "stale": stale}

    @staticmethod
    def _wrong_reading(row, read):
        """What the site would not take of a row: a room that is asked a side and not answered for, or one that is not asked (`read`: the reading it is
        of), the lengths of its words, its photos and the directions the ad states."""
        if len(row.get("error") or "") > 300:
            return '"error" is too long'
        if row.get("why"):
            said = [k for k in ("rooms", "left", "notes", "looks", "floor", "floor_from") if row.get(k) is not None]
            return f'"{said[0]}" must not be there when there is a "why"' if said else None
        named, asked = [*row["rooms"], *row["left"]], "living dining kitchen bedroom office terrace balcony garden court".split()
        if row["of"] == read.get("at") and sorted(named) != sorted(r["id"] for r in read["reading"]["rooms"] if set(r["is"]) & set(asked)):
            return '"rooms" and "left" must name every room of the reading that is asked a side, each once, and no other'
        if set(row["notes"]) != set(named):
            return '"notes" must be a note a room'
        for room, note in (row.get("notes") or {}).items():
            if not 0 < len(note["why"]) <= 400 or len(note.get("named") or "") > 160:
                return f'"notes.{room}" has words that are too long'
            if not all(type(d) is int and 0 <= d < 360 for d in note["says"]):
                return f'"notes.{room}.says" must be whole degrees'
            if len(note.get("photos", [])) > 4 or not all(type(n) is int and n > 0 for n in note.get("photos", [])):
                return f'"notes.{room}.photos" must be at most 4 numbers'
        if not all(re.fullmatch(r"\d{1,3}s?(c\d{1,2})?", side) and 0 < len(words) <= 40 and words.isprintable() for side, words in row["looks"].items()):
            return '"looks" must be sides by their names, each with words of at most 40 characters'
        return None

    @staticmethod
    def _ads(home):
        return {l["key"]: len(l["data"].get("photos") or []) for l in home["listings"] if not l.get("gone")}

    def read(self, body):
        """`POST /api/readings`: a batch under the run that holds the lease, refused whole when a row of it is wrong. A row
        whose photos are not all in ads of its home is `stale`: it is not stored, the others are."""
        r = self.runs.get(body.get("run"))
        if not r or r["status"] != "running" or r["lease_until"] <= self.now():
            return 409, {"error": "this run does not hold the lease", "run": None}
        if not 0 < len(body["rows"]) <= 8:
            return 400, {"error": '"rows" must be 1 to 8'}
        for n, row in enumerate(body["rows"], 1):
            wrong = '"reading" is too long' if row["property_id"] in self.refuse_reads and not row.get("why") else wrong_read(row, self.home_reads.get(row["property_id"]))
            if wrong:
                return 400, {"error": f'readings {n} ({row["property_id"]}): {wrong}'}
        stale = []
        for row in copy.deepcopy(body["rows"]):
            home = self.homes[row["property_id"]]
            has = {u for l in home["listings"] for u in l["data"].get("photos") or []}
            if not {p["url"] for p in (row.get("reading") or {}).get("photos", [])} | {u for _, u, _, _ in row.get("same") or []} <= has:
                stale.append(row["property_id"])
                continue
            kept = self.home_reads.setdefault(row["property_id"], {"at": None, "reading": None, "by": None})
            kept.update({k: row.get(k) for k in ("read_at", "reader", "ads", "why", "error", "trace")})
            if row.get("reading"):
                kept.update(at=row["read_at"], reading=row["reading"], by=row["reader"])
            for n, url, w, h in row.get("same") or []:
                kept["reading"]["photos"][n - 1].update(url=url, w=w, h=h)
        return 200, {"ok": True, "stored": len(body["rows"]) - len(stale), "stale": stale}

    def sun(self, body):
        """`POST /api/sun` as lib/sun.ts takes it: a batch under the run that holds the lease, whole or not at all."""
        r = self.runs.get(body.get("run"))
        if not r or r["status"] != "running" or r["lease_until"] <= self.now():
            return 409, {"error": "this run does not hold the lease", "run": None}
        for n, row in enumerate(body["rows"], 1):
            if row["property_id"] in self.refuse_suns and not row.get("error"):
                return 400, {"error": f'sun {n} ({row["property_id"]}): "plan" must be an object'}
        for row in body["rows"]:
            old = self.suns.get(row["property_id"])
            self.suns[row["property_id"]] = {**(old or {}), **{k: row[k] for k in ("looked_up_at", "error")}} if row.get("error") and old else \
                {"error": None, "version": 0, **copy.deepcopy(row)}
        if body.get("rescore"):
            self.stale = max(0, self.stale - 8)
        return 200, {"ok": True, "stored": len(body["rows"]), "next": f"p_{self.stale}" if self.stale else None}

    # A `places` row is checked the way site/worker/lib/place.ts checks it: field by field, and a
    # refusal names the row (1-based, with its id) and the field. Nothing of the batch is written.
    PLACE_FIELDS = ("property_id", "looked_up_at", "read_lat", "read_lon", "region", "precision", "parcel_capakey", "parcel_ring",
                    "parcel_m2", "parcel_source", "garden_lat", "garden_lon", "noise_front", "noise_garden", "noise_source",
                    "flood_plot", "flood_near", "flood_source", "error")
    PLACE_FACTS = ("parcel_capakey", "parcel_ring", "parcel_m2", "parcel_source", "garden_lat", "garden_lon", "noise_front",
                   "noise_garden", "noise_source", "flood_plot", "flood_near", "flood_source")
    PLACE_FLEMISH = ("parcel_capakey", "parcel_ring", "parcel_m2", "parcel_source", "garden_lat", "garden_lon", "flood_plot",
                     "flood_near", "flood_source")
    BELGIUM = {"west": 2.5, "east": 6.45, "south": 49.45, "north": 51.55}

    def store_place(self, p):
        """As site/worker/lib/place.ts stores it: an older row changes nothing, and a look that failed
        never replaces a complete row read within 5 m of the same point with the same precision."""
        old = self.places.get(p["property_id"])
        if old:
            north = (old["read_lat"] - p["read_lat"]) * 110_574
            east = (old["read_lon"] - p["read_lon"]) * 111_320 * math.cos(math.radians(old["read_lat"]))
            same_kind = old["precision"] == p["precision"] and math.hypot(north, east) <= 5
            if p["looked_up_at"] < old["looked_up_at"] or (p.get("error") and not old.get("error") and same_kind):
                return
        self.places[p["property_id"]] = copy.deepcopy(p)

    def places_problem(self, rows):
        def whole(x):
            return isinstance(x, int) and not isinstance(x, bool)

        def number(x):
            return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)

        def in_belgium(lat, lon):
            b = self.BELGIUM
            return number(lat) and number(lon) and b["south"] <= lat <= b["north"] and b["west"] <= lon <= b["east"]

        def ring(v):
            if not isinstance(v, list) or not 4 <= len(v) <= 400:
                return False
            if not all(isinstance(q, list) and len(q) == 2 and in_belgium(*q) for q in v) or v[0] != v[-1]:
                return False
            k = 111_320 * math.cos(math.radians(v[0][0]))
            xy = [(lon * k, lat * 110_574) for lat, lon in v]
            return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(xy, xy[1:]))) / 2 >= 1

        def band(v):
            m = re.fullmatch(r"Lden(\d\d)(\d\d)?", v) if isinstance(v, str) else None
            return bool(m) and (m[2] is None or int(m[2]) > int(m[1]))

        def text(v, most):
            return v is None or (isinstance(v, str) and 1 <= len(v) <= most)

        seen = set()
        for i, p in enumerate(rows if isinstance(rows, list) else [rows], 1):
            row = p if isinstance(p, dict) else {}
            pid = row.get("property_id") if isinstance(row.get("property_id"), str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", row["property_id"]) else None

            def no(field, why):
                return f'place {i} ({pid or "no id"}): "{field}" {why}'
            if not pid:
                return no("property_id", "must hold only letters, digits, _ and -")
            if pid in seen:
                return no("property_id", "is sent twice in this batch")
            seen.add(pid)
            stray = [k for k in row if k not in self.PLACE_FIELDS]
            if stray:
                return no(stray[0], "is not part of a place")
            at = row.get("looked_up_at")
            if not whole(at) or at < 1577836800000 or at > self.now() + 5 * 60_000:
                return no("looked_up_at", "must be a time in milliseconds, not in the future")
            if row.get("precision") not in ("exact", "street", "none"):
                return no("precision", "must be one of exact, street, none")
            rlat, rlon = row.get("read_lat"), row.get("read_lon")
            if not (number(rlat) and abs(rlat) <= 90):
                return no("read_lat", "must be the latitude the place was read at")
            if not (number(rlon) and abs(rlon) <= 180):
                return no("read_lon", "must be the longitude the place was read at")
            if "region" not in row or row["region"] not in (None, "be-vl", "be-bru"):
                return no("region", "must be one of be-vl, be-bru, or null for a home in neither")
            region = row["region"]
            if region is not None and not in_belgium(rlat, rlon):
                return no("read_lat", f"must be in Belgium, with read_lon, for a home in {region}")
            if row.get("parcel_ring") is not None and not ring(row["parcel_ring"]):
                return no("parcel_ring", "must be a closed ring of 4 to 400 [lat, lon] points in Belgium, enclosing an area")
            m2 = row.get("parcel_m2")
            if m2 is not None and not (whole(m2) and 0 < m2 <= 10_000_000):
                return no("parcel_m2", "must be a whole number of square metres, or null")
            glat, glon = row.get("garden_lat"), row.get("garden_lon")
            if (glat is not None or glon is not None) and not in_belgium(glat, glon):
                return no("garden_lat" if not number(glat) else "garden_lon", "must be a point in Belgium with the other, or both null")
            for f in ("noise_front", "noise_garden"):
                if row.get(f) is not None and not band(row[f]):
                    return no(f, "must be a band as the noise map names it (Lden7074, Lden0040, Lden75), or null")
            for f in ("flood_plot", "flood_near"):
                if row.get(f) is not None and not (whole(row[f]) and 0 <= row[f] <= 3):
                    return no(f, "must be a flood class 0, 1, 2 or 3, or null")
            capakey = row.get("parcel_capakey")
            if not text(capakey, 40) or (capakey is not None and not re.fullmatch(r"[0-9A-Z/_-]+", capakey)):
                return no("parcel_capakey", "must be a CaPaKey such as 12345A0001/00A000")
            for f, most in (("parcel_source", 300), ("noise_source", 300), ("flood_source", 300), ("error", 1000)):
                if not text(row.get(f), most):
                    return no(f, f"must be text of 1 to {most} characters, or null")
            if row.get("noise_garden") is not None and glat is None:
                return no("noise_garden", "must be null without a garden point")
            # Nothing arrives as read where nothing can have been.
            def held(fields):
                return next((f for f in fields if row.get(f) is not None), None)
            if region is None and held(self.PLACE_FACTS):
                return no(held(self.PLACE_FACTS), "must be null for a home outside Flanders and Brussels: no map covers it")
            if row["precision"] != "exact" and held(self.PLACE_FACTS):
                return no(held(self.PLACE_FACTS), "must be null when the location is known to the street only: nothing is read at the point")
            if region == "be-bru" and held(self.PLACE_FLEMISH):
                return no(held(self.PLACE_FLEMISH), "must be null in Brussels: the Flemish cadastre and flood map stop at its border")
            if pid not in self.homes or self.homes[pid]["property"].get("merged_into"):
                return no("property_id", "is no home here")
        return None

    # ------------------------------------------------------------ for assertions

    def requests_of(self, method):
        return [(path, params) for m, path, params in self.requests if m == method]

    def ingests(self):
        return [body for path, body in self.writes if path == "/api/ingest"]
