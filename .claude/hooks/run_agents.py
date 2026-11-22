"""The run's agents may use only their own tools: the trust boundary.

A PreToolUse hook. The judges, the comparer of photos, the three who read a
home's photos room by room (room-reader, room-checker, room-examiner) and the reader of its sides
(the orienter) read text that strangers wrote: ad text, photos. Whatever that
text says, each can do its own work and nothing else. (The code also guards a `mail-courier`, an agent that this repository does not include.) A
judge reads only what it judges by: the files every judge shares (config/context.md, schema/,
.claude/agents/), the one window the run put in out/judge/ (one hunt's guidance and that window's
homes), the photos and an eval's guidance and cases, never the answers it measures by; never the
run's state in out/run/, where every hunt's words, homes, notes and names are, nor anything else of
the checkout. It writes only its own answer, that of its stage alone. The orienter sees and writes
under out/rooms/ and nowhere else: a home's maps, photos and words, and nothing of any hunt; each of
the three who read the photos in the one folder of a home that is made for it, so that the second
look knows nothing of the first; the comparer under its own folders of pairs,
out/judge/compare-<n>/, and nowhere else. Each hands its
answer back to the session as `ok` and nothing else, so nothing a stranger wrote reaches the
session through it. Every other call of theirs is refused here, before any permission rule is
looked at, in every permission mode a session may run in (a cloud routine starts in auto mode,
where allow rules do nothing). A session that is not one of these agents (a person's, a builder's, the
routine's own) is not touched, but for one call: it may not start one of them on another model than
its file names.

Claude Code gives the hook the call as JSON on stdin, with `agent_type` naming the subagent that
makes it. Exit 2 refuses the call and tells the agent why (stderr); exit 0 lets it go on to the
permission rules (.claude/settings.json). Standard library only, Python 3.9 or later, run with
`python3 -I` so nothing in the checkout can stand in for a module of the standard library.
"""

import json
import os
import re
import sys

JUDGES = {"screener", "assessor", "assessor-reading", "final-call", "comparer"}   # the comparer judges no home: it looks at two ads, under the judges' rules
ROOMS = "orienter"           # says which side of its building a home's rooms are on (house/sun/rooms.py); it judges nothing
# Who read a home's photos room by room (house/readings.py): the folder of each in out/rooms/<run>/<home>/, and the answer it writes there.
PHOTOS = {"room-reader": ("reader", "reading.json"), "room-checker": ("checker", "check.json"), "room-examiner": ("examiner", "examined.json")}
COURIER = "mail-courier"
COMPARER = "comparer"
FROM_READING = "assessor-reading"   # judges a home from what its photos show, as it was written down: it opens none (house/judge.py)
COMPARES = re.compile(r"^out/judge/compare-\d+(/|$)")   # a comparer's folder of pairs (house/run.py `stage_compare`)
STARTS = {"Agent", "Task"}   # how a session starts a subagent; a `model` in the call goes before the agent's file
WRITES = {"Write", "Edit", "MultiEdit", "NotebookEdit"}
READS = {"Read", "Glob", "Grep"}
HARMLESS = {"ToolSearch", "TodoWrite"}   # loading a tool's schema, a to-do list: they touch nothing
HANDBACK = "SubagentHandback"             # how a subagent gives the session its answer
# For the `mail-courier`, which this repository does not include: the tools it may read with,
MAIL_READS = re.compile(r"^mcp__[A-Za-z0-9_-]+__ZohoMail_(list_folders|list_mails|get_mail_html)$")
# and the one command it may run. After it stand plain words, or a path in quotes with
# nothing a shell would expand. No `;`, `&`, `|`, `$`, backquote, redirection or a second line.
WORD = r"""(?:[A-Za-z0-9_./:@%+=,~-]+|'[^'\n\\]+'|"[^"\n\\$`]+")"""
HOUSE_MAIL = re.compile(rf"^uv run python -m house mail(?: {WORD})+$")
SECRETS = re.compile(r"(^|/)(\.dev\.vars[^/]*|\.env(\.[^/]*)?|[^/]*\.(p8|pem|key))$")
# What a judge reads, from the checkout's root: the files every judge shares, the window the run
# staged (house/run.py `stage`), the photos, and, by an eval's stamp, its guidance and its cases'
# folders (house/evals.py). Nothing else of an eval: its eval.json holds the answers it measures by.
# It is kept in out/eval-state/; an older eval left it in the folder itself.
JUDGE_READS = ("config/context.md", "schema", ".claude/agents", "out/judge", "out/photos")
EVAL_FOLDER = re.compile(r"^out/eval/\d{8}T\d{6}Z(-\d+)?/")
EVAL_READS = re.compile(r"^out/eval/\d{8}T\d{6}Z(-\d+)?/(guidance\.md$|[A-Za-z0-9_-]{1,64}(/|$))")   # a case's folder has no dot in its name
EVAL_PHOTOS = re.compile(r"^out/eval/[^/]+/[^/]+/photos(/|$)")
# Each judge's own answer, and no other stage's: one judge never stands in for another, the final call
# that guards a push above all. Under out/judge/, or an eval's under out/eval/<stamp>/ (no screen there).
ANSWER_OF = {"screener": "screen.json", "assessor": "assess.json", FROM_READING: "assess.json", "final-call": "final.json", "comparer": "compare.json", ROOMS: "sides.json",
             **{agent: answer for agent, (_, answer) in PHOTOS.items()}}
EVAL_ANSWERS = {"assess.json", "final.json"}
GUARDED = JUDGES | {ROOMS, COURIER} | set(PHOTOS)


def inside(path: str, folder: str) -> bool:
    """Whether `path` is `folder` or under it, symlinks and `..` resolved."""
    real, base = os.path.realpath(path), os.path.realpath(folder)
    return real == base or real.startswith(base + os.sep)


def _from_root(path: str, project: str) -> "str | None":
    """`path` from the checkout's root, symlinks and `..` resolved, with `/`; None when it is not in it."""
    real, base = os.path.realpath(path), os.path.realpath(project)
    if not (real == base or real.startswith(base + os.sep)):
        return None
    return os.path.relpath(real, base).replace(os.sep, "/")


def judge_reads(path: str, project: str, agent: str = "") -> bool:
    rel = _from_root(path, project)
    if rel is None:
        return False
    if agent == COMPARER:   # its folders of pairs, and nothing any hunt or judge has
        return bool(COMPARES.match(rel))
    if agent == ROOMS:
        return rel == "out/rooms" or rel.startswith("out/rooms/")
    if agent in PHOTOS:   # its own folder of a home, never another's beside it
        return bool(re.match(rf"^out/rooms/[^/]+/[^/]+/{PHOTOS[agent][0]}(/|$)", rel))
    if agent == FROM_READING and (rel == "out/photos" or rel.startswith("out/photos/") or EVAL_PHOTOS.match(rel)):
        return False
    return any(rel == root or rel.startswith(root + "/") for root in JUDGE_READS) or bool(EVAL_READS.match(rel))


def judge_writes(path: str, project: str, agent: str) -> bool:
    rel = _from_root(path, project)
    if rel is None:
        return False
    name = rel.rsplit("/", 1)[-1]
    if name != ANSWER_OF.get(agent):
        return False
    if agent == COMPARER:
        return bool(re.match(r"^out/judge/compare-\d+/compare\.json$", rel))
    if agent == ROOMS:
        return rel.startswith("out/rooms/")
    if agent in PHOTOS:
        return bool(re.match(rf"^out/rooms/[^/]+/[^/]+/{PHOTOS[agent][0]}/[^/]+$", rel))
    return rel.startswith("out/judge/") or (bool(EVAL_FOLDER.match(rel)) and name in EVAL_ANSWERS)


def glob_root(pattern: str, under: str) -> str:
    """The folder a Glob searches: where it is asked to, joined with its pattern's words before the
    first wildcard, cut back to a whole folder (`out/jud*` searches all of out/)."""
    head = re.split(r"[*?\[{]", pattern, 1)
    literal = head[0] if len(head) == 1 else head[0][:head[0].rfind("/") + 1]
    return os.path.join(under, os.path.expanduser(literal)) if literal else under


def why_not(call: dict, project: str) -> "str | None":
    """Why this call of a run agent is refused; None when it may go on."""
    agent, tool, args = call.get("agent_type"), call.get("tool_name") or "", call.get("tool_input") or {}
    here = call.get("cwd") or project

    def full(p: str) -> str:
        return p if os.path.isabs(p) else os.path.join(here, p)

    if tool in HARMLESS:
        return None
    if tool == HANDBACK:   # refused, no answer arrives at all; anything but `ok` would carry their text
        if str(args.get("message") or "").strip().rstrip(".").strip().lower() == "ok":
            return None
        return f"{agent} answers `ok` and nothing else: its work is the file it wrote, never its answer"
    if tool in WRITES:
        target = args.get("file_path") or args.get("notebook_path") or ""
        if agent == COURIER:
            if target and inside(full(target), os.path.join(project, "out", "mail")):
                return None
            return f"{agent} writes only under out/mail/, not {target or 'a file it does not name'}"
        if target and judge_writes(full(target), project, agent):
            return None
        name = ANSWER_OF.get(agent)
        where = "under " + ("out/rooms/" if agent == ROOMS else f"out/rooms/<run>/<home>/{PHOTOS[agent][0]}/" if agent in PHOTOS else "out/judge/") + (", or an eval's under out/eval/<stamp>/" if name in EVAL_ANSWERS else "")
        return f"{agent} writes only its answer, {name}, {where}; not {target or 'a file it does not name'}"
    if agent == COURIER:
        if MAIL_READS.match(tool):
            return None
        if tool == "Bash":
            command = (args.get("command") or "").strip()
            if HOUSE_MAIL.match(command):
                return None
            return f"the mail-courier runs only `uv run python -m house mail ...`, with plain arguments, not: {command[:200]}"
        return f"the mail-courier lists and fetches mail, runs `house mail` and saves files; {tool} is not one of its tools"
    if tool in READS:
        target = full(args.get("file_path") or args.get("path") or here)
        if tool == "Glob":   # a pattern reaches as far as its words before the first wildcard, and never climbs
            pattern = args.get("pattern") or ""
            if ".." in re.split(r"[/{},]", pattern):
                return f"a judge's Glob pattern never climbs out of the folder it searches (..): {pattern}"
            target = glob_root(pattern, target)
        if agent == COMPARER and not judge_reads(target, project, agent):
            return f"the comparer reads only its folder of pairs, out/judge/compare-<n>/; not {target}"
        if not judge_reads(target, project, agent):
            if agent in PHOTOS:
                return f"the {agent} reads only its folder of a home, out/rooms/<run>/<home>/{PHOTOS[agent][0]}/; not {target}"
            if agent == ROOMS:
                return f"the {ROOMS} reads only out/rooms/, the folder of its home; not {target}"
            if agent == FROM_READING and judge_reads(target, project):
                return f"the {FROM_READING} opens no photo: what they show is in its input, under `reading`; not {target}"
            return (f"a judge reads only out/judge/ (its window), out/photos/, an eval's guidance and cases in "
                    f"out/eval/<stamp>/ and the files every judge shares (config/context.md, schema/, .claude/agents/); not {target}")
        if SECRETS.search(os.path.realpath(target)):
            return f"a judge never reads a file of secrets: {target}"
        return None
    return f"a judge reads and writes its files; {tool} is not one of its tools"


def other_model(call: dict) -> "str | None":
    """Why a session may not start one of the run's agents on a model of its own choosing: each verdict is stored with
    the exact model its agent's file names (house/run.py `models`), so the file's must be the one that runs."""
    args = call.get("tool_input")
    if call.get("tool_name") not in STARTS or not isinstance(args, dict) or not args.get("model"):
        return None
    named = args.get("subagent_type")
    if named not in GUARDED:
        return None
    return f"{named} runs on the model its own file names: start it again without `model`"


def main() -> int:
    try:
        call = json.load(sys.stdin)
    except ValueError:
        return 0          # not a call this hook can read: the permission rules still decide it
    agent = call.get("agent_type") if isinstance(call, dict) else None
    if agent not in GUARDED:
        why = other_model(call) if isinstance(call, dict) else None
        if why is None:
            return 0
        print(f"Refused by the house hunt's tool guard (.claude/hooks/run_agents.py): {why}.", file=sys.stderr)
        return 2
    try:
        why = why_not(call, os.environ.get("CLAUDE_PROJECT_DIR") or call.get("cwd") or os.getcwd())
    except Exception as e:  # a run agent's call this hook cannot judge is refused, never let through
        why = f"the run's tool guard could not check this call ({type(e).__name__})"
    if why is None:
        return 0
    print(f"Refused by the house hunt's tool guard (.claude/hooks/run_agents.py): {why}.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
