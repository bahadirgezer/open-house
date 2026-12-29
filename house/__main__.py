"""The ``house`` command.

    python -m house collect (--site [--search out/run/<run>/search.json] | --config config/search.toml)
        --out out/collect.json [--known known.json] [--mail-dir DIR] [--raw-dir data/raw] [--max-details N]
        [--status out/status.json]

``--site`` reads the search as it stands on the site (house/scope.py) and what the site has
already read, and says in the output which version of each hunt's search it collected with
(``scope_versions``, by hunt); with ``--search``, the search a run holds, as it read it at its start,
in place of the site's (a run's `gather` starts it so). ``--config`` reads a scope file instead, for a run by hand. ``--known`` is a
JSON object of listing key → row hash from the last run; without it (and without ``--site``) every
listing page in scope is read. ``--status`` names a file that is rewritten as each source finishes,
for a collect started in the background. Exit 0 when it ran (each source's outcome is in the file and on
screen), 2 when the scope file or the transport is misconfigured.

    python -m house place [--apply] [--only HOME] [--again]
    python -m house place --run

What a home's address hides (house/place.py): its plot, road noise at the front and in the garden,
and whether rain floods the plot or the street, asked once of public Flemish and Brussels services
and stored on the site. It takes the homes never looked up, and those that have since moved more
than 5 m from where they were read or gained a house number; ``--again`` also those whose last
look left an error; ``--only`` that one home, whatever its state. A home that is gone is never
taken, nor one whose coordinates are on no globe (it is named and left out). A row the site
refuses is left out and named, the rest are sent, and the command ends with 1. Without
``--apply`` it only says what it would do: no service is asked and nothing is sent. By hand it
takes a lease of its own.

``--run`` is the same as a step of the scheduled run (house/upkeep.py), printed by ``next`` after
the last judge: in the run's own lease, the homes most worth it first, a run's share of them, and
a look that failed again a day later. It takes no other option. ``dedupe --run`` and
``addresses --run`` are the run's steps in the same way.

    python -m house sun [--apply] [--only HOME]
    python -m house sun --run
    python -m house readings [--apply] [--most N]
    python -m house readings --run
    python -m house rooms [--apply] [--most N]
    python -m house rooms --run

How much direct sun each side of a home gets (house/sun/): its building and its free sides from official
maps, and how high the sun must stand to reach each of them, worked out once a home and stored on the site,
which makes hours and points of it. By hand it takes every home the site asks for, in a lease of its own,
and may be stopped: it goes on where it was. ``--run`` is the scheduled run's step after ``place --run``.
``readings --run`` is the one after that (house/readings.py): the photos of the homes worth opening are read
once, by one agent that names the rooms and which photo shows which, by a second one blind to the first, and
by a third where they differ. ``rooms --run`` comes last (house/sun/rooms.py): a reader each says from the
photos on which sides of the building those rooms are. By hand both do the same for the homes that wait, with
Claude Code's own command as the agents.

    python -m house load <collect.json> [--kind normal|mac] [--dry]

One collect sent to the site (house/load.py): every new listing placed by identity's rules
against the homes the site holds, a home row only where it cannot undo another source's facts,
events only for what changed, batches of at most 48 rows a home kept whole, then what was read
outside the search, the mails read, health and failing pages. ``--kind mac`` only adds listings:
no health, no pages, no version of the search. ``--dry`` only says what it would send. Exit 1
when the site refused anything or could not be read.

What the code says of mails (``--mail-dir``, ``mail``) is for a reader that goes by alert mails. This repository includes none.

    python -m house next

The run (house/run.py, ROUTINE.md): prints the one next step. The steps it prints are
``start [--budget N] [--finals N] [--collect] [--postcodes 280,2811]``, ``gather``, ``dedupe --run``, ``screen``, ``photos <hunt>:<home>...``, ``verdicts`` (or one, by hand: ``verdict <hunt> <home> --stage
assess|final|screen --file <path>``), ``addresses --run``, ``place --run``, ``sun --run``, ``readings --run``, ``rooms --run``, ``compare --run``, ``compared``,
``finish`` and ``fail "<why>"``;
each refuses to run out of order. Exit 2 for a step out of order. The ``--run`` steps are a
collecting run's upkeep (house/upkeep.py).

    python -m house eval cases | --dry-run | next | start | verdicts | report | fail "<why>"

The eval (house/evals.py): the answered homes judged again by the judges as
their files are now. ``cases`` reads the answers that stand from the site, each with the verdict
it was given on, and keeps each case in eval/ (gitignored): its input under its hash, its photos
fetched once. ``--dry-run`` says how many cases, what each would cost and the estimate, and calls
no model. ``next`` prints the eval's one next step as ``house next`` prints the run's; when every
case is judged it prints the flips and the agreement before and after; ``report`` prints the last
finished eval's again, calling no model and not the site. It never writes to the site.

    python -m house addresses [--apply]
    python -m house addresses --run

Each home's address is looked up in the official register (house/registers.py); with ``--apply``
the id is stored on the home. Two homes with one id become a question for a person. By hand it asks
about every home without an id, in a lease of its own. ``--run`` is the scheduled run's step,
printed by ``next`` after the last judge: a run's share of the homes, the most worth it first,
and an address the register does not have is noted on the site and not asked about again until
it changes.

    python -m house dedupe [--apply] [--registers]
    python -m house dedupe --run

Homes the site holds twice become one, by the rules in house/identity.py. Without ``--apply`` it
only says what it would do. ``--registers`` also asks the official address registers about every
home's address, and stores nothing. ``--run`` is the scheduled run's step, printed by ``next``
after the load: the merges, a run's share of them, and the new pairs in the run's own lease, then
the run's queue is decided without the homes joined away.

    python -m house part <home> <ad>... [--apply]

The ads named (`site-a:1234567`) leave a home that holds two flats' and become one of their own
(house/part.py). By hand only: `dedupe` and Health name such homes, a person says which ads leave.

    python -m house try <home> [--key]
    python -m house try --new my-homes/first

One home through every step of a run that asks a model, on this computer alone (house/try_home.py): `examples/02-honest-one` is one of the
made-up homes, and ``--new`` makes the files for one of your own. It needs no site and no search, and asks no property site. ``--key`` has its agents billed to the API key in
ANTHROPIC_API_KEY; without it that key is not used.

    python -m house rank listings.json --must "Two bedrooms" --prefer "Outside space"

Your own list of property ads, graded against what you want and put in order (house/grade.py). It needs no site and no search either, and nothing of the rest of the program:
``open-house rank`` is the same where the package is installed (house/command.py).

    python -m house setup --local [--example] [--port N] | --local --take-down [--yes]
    python -m house site [--stop]
    python -m house run
    python -m house daily [--at 8:00 | --off | --now]

A site on this computer alone, with no account (house/setup.py): made and started, with ``--example`` a made-up search and two made-up homes in it. ``site`` starts it
again, or stops it, and ``run`` does one run (house/here.py). ``daily`` has your computer do one every day (house/daily.py): alone it says how the last ones went.

    python -m house setup [--name NAME | --task | --take-down]
    python -m house doctor [--local] [--no-models]

A site of your own on your Cloudflare account (house/setup.py). ``--task`` prints the fields of the scheduled task, ``--take-down`` deletes what was made on the account,
after the name is typed. ``doctor`` (house/doctor.py) says what stands in the way and what to do, and changes nothing. Exit 1 when something does.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
from pathlib import Path

import house.place
import house.collect
from house import addresses, config, dedupe, evals, fetch, judge, load, look, part, readings, run, scope, sources, upkeep
from house.site import Site
from house.sun import rooms, step as sun


def _postcodes(text: str) -> tuple:
    """`--postcodes 280,2811`: postcodes or their first digits, 1 to 4 digits each, comma-separated."""
    parts = tuple(text.split(","))
    if not all(p.isascii() and p.isdigit() and len(p) <= 4 for p in parts):
        raise argparse.ArgumentTypeError(f"{text!r}: postcodes or their first digits, 1 to 4 digits each, comma-separated (28 or 2800,2801)")
    return parts


def _at_once(text: str) -> int:
    n = int(text) if text.isdigit() else 0
    if not 1 <= n <= run.MOST_AT_ONCE:
        raise argparse.ArgumentTypeError(f"{text!r}: 1 to {run.MOST_AT_ONCE}")
    return n


def _time(text: str) -> tuple[int, int]:
    from house import daily
    try:
        return daily.time_of(text)
    except ValueError as e:
        raise argparse.ArgumentTypeError(str(e)) from None


def main(argv: list[str] | None = None, ctx: run.Ctx | None = None) -> int:
    typed = sys.argv[1:] if argv is None else argv
    if os.environ.get(run.SESSION) and not run.may_type(typed):
        print(f"house: refused. The session of a run types only what the routine and `next` give it. Run `{run.HOUSE} next`.", file=sys.stderr)
        return 2
    if typed[:1] == ["rank"]:
        from house import grade         # has options of its own, and needs nothing of what follows
        return grade.main(typed[1:])
    parser = argparse.ArgumentParser(prog="house")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("rank", add_help=False, help="grade and rank the property listings in a JSON or CSV file")
    commands.add_parser("next", help="print the run's next step")
    s = commands.add_parser("start", help="take the lease and decide what to judge")
    s.add_argument("--budget", type=int, default=run.BUDGET)
    s.add_argument("--finals", type=int, default=run.FINALS_PER_RUN,
                   help="Opus final calls this run may make, to its best opportunities (0: none; the rest wait)")
    s.add_argument("--collect", action="store_true",
                   help="read every source of the search first, and load what they have in this run")
    s.add_argument("--postcodes", type=_postcodes, default=(),
                   help="judge only homes whose postcode starts with one of these (28: Mechelen and around); the rest wait")
    s.add_argument("--hunt", metavar="ID",
                   help="a catch-up: judge that hunt alone, with the budget given and no share; upkeep looks after its homes "
                        "first, and a collect reads its search alone")
    s.add_argument("--max-details", type=int, metavar="N",
                   help=f"with --collect: ads a source may read in full this run (default {run.MAX_DETAILS}; a new hunt's first sweep: 1000)")
    s.add_argument("--at-once", type=_at_once, metavar="N", help=f"homes judged at the same time (default {run.AT_ONCE}, at most {run.MOST_AT_ONCE})")
    s.add_argument("--from-readings", action="store_true",
                   help="judge again, from the reading of its photos, each home whose verdict is an assessor's who looked at them: after the homes "
                        "whose facts changed, the best score first. A home a final call has looked at keeps its verdict")
    commands.add_parser("gather", help="the sources of a collecting run, read in the background, then loaded")
    p = commands.add_parser("photos", help="each home's input for its hunt, and its photos, for its judge")
    p.add_argument("homes", nargs="+", metavar="HUNT:HOME")
    commands.add_parser("verdicts", help="check every answer the judges wrote and send it")
    commands.add_parser("screen", help="check the screener's answer and send the homes it leaves out")
    v = commands.add_parser("verdict", help="check a judge's answer and send it")
    v.add_argument("hunt")
    v.add_argument("home")
    v.add_argument("--stage", required=True, choices=["assess", "final", "screen"])
    v.add_argument("--file", required=True, type=Path)
    commands.add_parser("finish", help="end the run as done")
    f = commands.add_parser("fail", help="end the run as failed, freeing the lease")
    f.add_argument("why")
    d = commands.add_parser("dedupe", help="merge homes the site holds twice, by rule")
    d.add_argument("--apply", action="store_true", help="send the merges; without it, only say what would be done")
    d.add_argument("--registers", action="store_true", help="also ask the official address registers about every home")
    d.add_argument("--run", action="store_true", help="the scheduled run's step, as `next` prints it")
    pa = commands.add_parser("part", help="take ads that are another flat's out of a home")
    pa.add_argument("home")
    pa.add_argument("ads", nargs="+", metavar="ad", help="an ad of it, like site-a:1234567")
    pa.add_argument("--apply", action="store_true", help="do it; without it, only say what would be done")
    ad = commands.add_parser("addresses", help="look every home's address up in the official register")
    ad.add_argument("--apply", action="store_true", help="store the ids that were found; without it, only say what was found")
    ad.add_argument("--run", action="store_true", help="the scheduled run's step, as `next` prints it")
    cm = commands.add_parser("compare", help="the photos of the pairs that wait for a person, on sheets, for a reader to look at")
    cm.add_argument("--run", action="store_true", required=True, help="the scheduled run's step, as `next` prints it")
    commands.add_parser("compared", help="check what the readers wrote of the pairs and store it beside the questions")
    c = commands.add_parser("collect", help="read every enabled source for the scope")
    where = c.add_mutually_exclusive_group(required=True)
    where.add_argument("--site", action="store_true", help="the search as it stands on the site, and what the site knows")
    where.add_argument("--config", type=Path, help="a scope file, for a run by hand")
    c.add_argument("--search", type=Path, help="with --site: the search a run holds (out/run/<run>/search.json), in place of the site's")
    c.add_argument("--out", required=True, type=Path)
    c.add_argument("--known", type=Path)
    c.add_argument("--mail-dir", type=Path)
    c.add_argument("--raw-dir", type=Path)
    c.add_argument("--max-details", type=int)
    c.add_argument("--status", type=Path)
    if importlib.util.find_spec("house.mail"):      # only a reader of mails needs it
        ma = commands.add_parser("mail", help="of the alert mails listed, the ones not read yet, and where to save each")
        ma.add_argument("ids", nargs="*")
        ma.add_argument("--saved", type=Path, metavar="FILE",
                        help="write one mail from the connector's answer Claude Code kept in this file")
    lo = commands.add_parser("load", help="send one collect to the site")
    lo.add_argument("collect", type=Path)
    lo.add_argument("--kind", choices=load.KINDS, default="normal")
    lo.add_argument("--dry", action="store_true", help="only say what would be sent")
    w = commands.add_parser("place", help="look up what each home's address hides, once, and store it")
    w.add_argument("--apply", action="store_true", help="ask the services and send the rows; without it, only say what would be done")
    w.add_argument("--only", metavar="HOME", help="that one home, whatever its state")
    w.add_argument("--again", action="store_true", help="also the homes whose last look left an error")
    w.add_argument("--run", action="store_true", help="the scheduled run's step, as `next` prints it")
    su = commands.add_parser("sun", help="work out how much direct sun each home's sides get, once, and store it")
    su.add_argument("--apply", action="store_true", help="ask the maps and send the rows; without it, only say how many there are")
    su.add_argument("--only", metavar="HOME", help="that one home, whatever its state")
    su.add_argument("--run", action="store_true", help="the scheduled run's step, as `next` prints it")
    re_ = commands.add_parser("readings", help="have the photos of the homes worth opening read room by room")
    re_.add_argument("--apply", action="store_true", help="read them, by a `claude -p` an agent, and send the rows; without it, only say how many wait")
    re_.add_argument("--most", metavar="N", type=int, help="read at most N homes")
    re_.add_argument("--run", action="store_true", help="the scheduled run's step, as `next` prints it")
    ro = commands.add_parser("rooms", help="have it said on which sides of their building the rooms of the homes worth opening are")
    ro.add_argument("--apply", action="store_true", help="read them, each by a `claude -p` of its own, and send the rows; without it, only say how many wait")
    ro.add_argument("--most", metavar="N", type=int, help="read at most N homes")
    ro.add_argument("--run", action="store_true", help="the scheduled run's step, as `next` prints it")
    t = commands.add_parser("try", help="one home through every step that asks a model, on this computer alone")
    t.add_argument("home", type=Path, help="an example home, like examples/02-honest-one, or the folder of one of your own, like my-homes/first")
    t.add_argument("--new", action="store_true", help="make the files for a home of your own there, to fill in")
    t.add_argument("--key", action="store_true", help="bill the agents to the API key in ANTHROPIC_API_KEY, in place of the Claude plan that is signed in")
    se = commands.add_parser("setup", help="make a site of your own")
    se.add_argument("--local", action="store_true", help="on this computer alone, with no account")
    se.add_argument("--example", action="store_true", help="with --local: a made-up search and two made-up homes in it, to see it work")
    se.add_argument("--port", type=int, metavar="N", help="with --local: the port it answers at (by default the one it has, or the first free one from 8787)")
    se.add_argument("--task", action="store_true", help="only print the fields of the scheduled task in the cloud")
    se.add_argument("--take-down", action="store_true", help="delete from the account what this command made there, after you typed its name; with --local, the site on this computer")
    se.add_argument("--yes", action="store_true", help="with --local --take-down: do not ask first")
    se.add_argument("--name", help="what the Worker and the database are called on your account (default house)")
    si = commands.add_parser("site", help="start the site on this computer, and say where it is")
    si.add_argument("--stop", action="store_true", help="stop it; what is in it is kept")
    commands.add_parser("run", help="one run for the site on this computer")
    da = commands.add_parser("daily", help="a run every day on this computer: how the last ones went")
    da_ = da.add_mutually_exclusive_group()
    da_.add_argument("--at", type=_time, metavar="TIME", help="switch it on, at this time of the day, like 8:00")
    da_.add_argument("--off", action="store_true", help="take it away")
    da_.add_argument("--now", action="store_true", help="today's run, now, as the scheduler starts it")
    da_.add_argument("--look", action="store_true", help=argparse.SUPPRESS)      # the scheduler, before it is switched on
    do = commands.add_parser("doctor", help="what of the set-up stands in the way, and what to do about it")
    do.add_argument("--local", action="store_true", help="the site that setup --local made")
    do.add_argument("--no-models", action="store_true", help="ask no model anything")
    ev = commands.add_parser("eval", help="the answered homes judged again by the judges as they are now: the flips")
    ev.add_argument("step", nargs="?", choices=evals.STEPS,
                    help="cases: read them from the site; next: the eval's next step; start, verdicts, fail: as next prints them; report: the last finished eval's report again")
    ev.add_argument("why", nargs="?", help="for fail: what went wrong")
    ev.add_argument("--dry-run", action="store_true", help="the cases, what each would cost and the estimate; nothing is judged")
    ev.add_argument("--hunt", metavar="ID", help="cases, start: that hunt's (by default, the first the site lists)")
    ev.add_argument("--guidance", metavar="FILE", type=Path, help="start: measure this draft of the hunt's guidance in place of its own")
    args = parser.parse_args(argv)
    if args.command == "eval" and (args.dry_run == (args.step is not None) or (args.why is not None) != (args.step == "fail")):
        ev.error('say --dry-run, or one of cases, next, start, verdicts, report, fail "<why>"')
    if args.command == "eval" and ((args.hunt and args.step not in ("cases", "start")) or (args.guidance and args.step != "start")):
        ev.error("--hunt goes with cases or start, --guidance with start")
    upkept = {"dedupe": (d, ("apply", "registers")), "addresses": (ad, ("apply",)), "place": (w, ("apply", "only", "again")),
              "sun": (su, ("apply", "only")), "readings": (re_, ("apply", "most")), "rooms": (ro, ("apply", "most"))}
    if args.command == "collect" and args.search and not args.site:
        c.error("--search is the search a run holds, read with --site")
    if args.command == "start" and args.max_details is not None and not args.collect:
        s.error("--max-details is for the collect: it goes with --collect")
    if args.command == "start" and args.from_readings and not judge.FROM_READING:
        s.error("--from-readings: no home is judged from its reading while FROM_READING is off (house/judge.py)")
    if args.command in upkept and args.run:
        sub, others = upkept[args.command]
        if any(getattr(args, o) for o in others):
            sub.error("--run is the scheduled run's step, as `next` prints it: it takes no other option")
    if args.command == "try":
        from house import try_home      # no step of a run needs it
        return try_home.cmd_try(args.home, args.key, args.new)
    if args.command == "setup":
        from house import setup         # nor these
        if args.local and (args.task or args.name) or args.task + args.take_down + bool(args.name) > 1:
            se.error("--name, --task and --take-down each go alone, and --name and --task are for a site on your account")
        if (args.port or args.example) and (not args.local or args.take_down) or args.yes and not (args.local and args.take_down):
            se.error("--example and --port go with --local, and --yes with --local --take-down")
        return setup.cmd_setup(args.local, args.port, args.task, args.take_down, args.name, example=args.example, yes=args.yes)
    if args.command == "site":
        from house import here
        return here.cmd_site(args.stop)
    if args.command == "run":
        from house import here
        return here.cmd_run()
    if args.command == "daily":
        from house import daily
        return daily.cmd_daily(args.at, args.off, args.now, args.look)
    if args.command == "doctor":
        from house import doctor
        return doctor.cmd_doctor(args.local, not args.no_models)
    if args.command != "collect":
        try:
            ctx = ctx or run.Ctx.from_env()
        except fetch.ConfigError as e:
            print(f"house: {e}", file=sys.stderr)
            return 2
        if args.command in upkept and args.run:
            return {"dedupe": upkeep.cmd_dedupe, "addresses": upkeep.cmd_addresses, "place": upkeep.cmd_place,
                    "sun": sun.cmd_run, "readings": readings.cmd_run, "rooms": rooms.cmd_run}[args.command](ctx)
        if args.command == "eval":
            if args.dry_run:
                return evals.cmd_dry_run(ctx)
            if args.step == "fail":
                return evals.cmd_fail(ctx, args.why)
            if args.step == "cases":
                return evals.cmd_cases(ctx, args.hunt)
            if args.step == "start":
                return evals.cmd_start(ctx, args.hunt, args.guidance)
            return {"next": evals.cmd_next, "verdicts": evals.cmd_verdicts, "report": evals.cmd_report}[args.step](ctx)
        if args.command == "place":
            return house.place.cmd_place(ctx, args.apply, args.only, args.again)
        if args.command == "sun":
            return sun.cmd_sun(ctx, args.apply, args.only)
        if args.command == "readings":
            return readings.cmd_readings(ctx, args.apply, args.most)
        if args.command == "rooms":
            return rooms.cmd_rooms(ctx, args.apply, args.most)
        if args.command == "mail":
            from house import mail
            return mail.cmd_mail_saved(ctx, args.saved, args.ids) if args.saved else mail.cmd_mail(ctx, args.ids)
        if args.command == "load":
            return load.cmd_load(ctx, args.collect, args.kind, args.dry)
        if args.command == "compare":
            return look.cmd_compare(ctx)
        if args.command == "compared":
            return look.cmd_compared(ctx)
        if args.command == "next":
            return run.cmd_next(ctx)
        if args.command == "start":
            return run.cmd_start(ctx, args.budget, args.collect, args.finals, args.postcodes, args.hunt, args.max_details, args.at_once, args.from_readings)
        if args.command == "gather":
            return run.cmd_gather(ctx)
        if args.command == "photos":
            return run.cmd_photos(ctx, args.homes)
        if args.command == "verdicts":
            return run.cmd_verdicts(ctx)
        if args.command == "screen":
            return run.cmd_screen(ctx)
        if args.command == "verdict":
            if args.stage == "screen":
                print(f"refused: the screener's answer is checked and sent with `{run.HOUSE} screen`")
                return 2
            return run.cmd_verdict(ctx, args.hunt, args.home, args.stage, args.file)
        if args.command == "finish":
            return run.cmd_finish(ctx)
        if args.command == "addresses":
            return addresses.cmd_addresses(ctx, args.apply)
        if args.command == "dedupe":
            return dedupe.cmd_dedupe(ctx, args.apply, args.registers)
        if args.command == "part":
            return part.cmd_part(ctx, args.home, args.ads, args.apply)
        return run.cmd_fail(ctx, args.why)

    versions = None
    try:
        if args.site:
            api = ctx.site if ctx is not None else Site.from_env()
            versions, cfg = scope.from_file(args.search) if args.search else scope.from_site(api)
            known, held, skipped = ({}, [], {}) if args.known else scope.site_knows(api)
        else:
            cfg = config.load(args.config)
            known, held, skipped = {}, [], {}
        if not cfg.sources:
            raise fetch.ConfigError(sources.none_on())
        transport = fetch.transport_from_env()
        if args.known:
            known = json.loads(args.known.read_text(encoding="utf-8"))
        if not isinstance(known, dict):
            raise fetch.ConfigError(f"{args.known} must hold a JSON object of listing key to row hash")
    except (fetch.ConfigError, OSError, ValueError) as e:
        print(f"house: {e}", file=sys.stderr)
        return 2

    out = house.collect.collect(cfg, transport, known, mail_dir=args.mail_dir, held=held, skipped=skipped,
                                raw_dir=args.raw_dir, max_details=args.max_details, status_path=args.status)
    if versions is not None:
        out["scope_versions"] = versions
    args.out.parent.mkdir(parents=True, exist_ok=True)
    draft = args.out.with_name(args.out.name + ".tmp")   # whole or not at all: a run may be waiting for it
    draft.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    draft.replace(args.out)
    for h in out["health"]:
        print(f"{h['outcome']:<17} {h['source']:<10} requests={h['requests']:<3} seen={h['seen']:<4} "
              f"results={h['results']:<4} read={h['read']:<3} parse_failures={h['parse_failures']} {h['detail']}".rstrip())
    absent = sum(1 for n in (out.get("missed") or {}).values() if n)
    print(f"{len(out['listings'])} listings read, {len(out['seen'])} rows seen, {absent} absent from their search, "
          f"{len(out.get('gone') or {})} gone -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
