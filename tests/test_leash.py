"""An agent on a leash (house/leash.py) reads the files its rules name, writes the answers they name, and does nothing else. Asked here as Claude Code asks
a hook: the call as JSON on stdin, exit 2 to refuse it and 0 to let it go on. And held against the guard of the program's own agents."""

import json
import os
import subprocess
import sys
from importlib import util
from pathlib import Path

import pytest

from house import leash

ROOT = Path(__file__).resolve().parents[1]
RULES = {"mail-reader": {"reads": ["inbox", "notes/how.md"], "writes": ["out/*.json"], "tools": ["mcp__mail__list*"]}, "idle": {}}


@pytest.fixture
def project(tmp_path) -> Path:
    for name in ("inbox/old", "notes", "out/deep", ".claude/hooks", "inbox-of-others"):
        (tmp_path / "home" / name).mkdir(parents=True)
    for name in ("inbox/1.txt", "inbox/old/2.txt", "notes/how.md", "notes/private.md", ".env"):
        (tmp_path / "home" / name).write_text("x", encoding="utf-8")
    (tmp_path / "home" / ".claude" / "leash.json").write_text(json.dumps(RULES), encoding="utf-8")
    (tmp_path / "secret.txt").write_text("x", encoding="utf-8")
    return tmp_path / "home"


def ask(project: Path, agent, tool: str = "", rules: str = ".claude/leash.json", raw: str | None = None, cwd=None, **args) -> tuple[int, str]:
    call = {"session_id": "s", "cwd": str(cwd or project), "hook_event_name": "PreToolUse", "tool_name": tool, "tool_input": args}
    if agent is not None:
        call |= {"agent_id": "a1", "agent_type": agent}
    return hook(project, raw if raw is not None else json.dumps(call), rules)


def hook(project: Path, call: str, rules: str = ".claude/leash.json") -> tuple[int, str]:
    p = subprocess.run([sys.executable, "-I", str(ROOT / "house" / "leash.py"), str(project / rules)], input=call, capture_output=True, text=True,
                       env={**os.environ, "CLAUDE_PROJECT_DIR": str(project)}, timeout=30)
    assert not p.stdout and p.returncode in (0, 2) and bool(p.stderr) == (p.returncode == 2)
    return p.returncode, p.stderr


def test_it_reads_what_the_rules_name_and_nothing_beside_it(project):
    for path in ("inbox/1.txt", "inbox/old/2.txt", "inbox/not-there-yet.txt", "notes/how.md", str(project / "inbox" / "1.txt"), "out/../inbox/1.txt"):
        assert ask(project, "mail-reader", "Read", file_path=path) == (0, ""), path
    for path in (".env", "notes/private.md", "notes", "inbox/../.env", "inbox-of-others/1.txt", "../secret.txt", "/etc/passwd", "~/.ssh/id", ".claude/leash.json", "", str(project)):
        code, why = ask(project, "mail-reader", "Read", file_path=path)
        assert code == 2 and "mail-reader reads only inbox, notes/how.md; not " in why, path


def test_a_link_counts_for_where_it_leads(project):
    (project / "inbox" / "link.txt").symlink_to(project.parent / "secret.txt")
    (project / "inbox" / "folder").symlink_to(project)
    (project / "out" / "answer.json").symlink_to(project / ".env")
    assert ask(project, "mail-reader", "Read", file_path="inbox/link.txt")[0] == 2
    assert ask(project, "mail-reader", "Read", file_path="inbox/folder/.env")[0] == 2
    assert ask(project, "mail-reader", "Read", file_path="inbox/folder/inbox/1.txt")[0] == 0
    assert ask(project, "mail-reader", "Write", file_path="out/answer.json", content="x")[0] == 2


def test_it_writes_the_answers_the_rules_name(project):
    for tool, name in (("Write", "file_path"), ("Edit", "file_path"), ("MultiEdit", "file_path"), ("NotebookEdit", "notebook_path")):
        assert ask(project, "mail-reader", tool, **{name: "out/answer.json"})[0] == 0
        for path in ("out/answer.txt", "out/deep/answer.json", "out/../answer.json", "inbox/1.txt", ".claude/leash.json", ".claude/hooks/leash.py", "/tmp/answer.json", "out", ""):
            code, why = ask(project, "mail-reader", tool, **{name: path})
            assert code == 2 and "writes only out/*.json" in why, path
    assert ask(project, "mail-reader", "Write", content="x")[0] == 2


def test_a_search_stays_in_the_folders_it_may_read(project):
    for args in ({"pattern": "inbox/**/*.txt"}, {"pattern": "**/*.txt", "path": "inbox"}, {"pattern": "*.txt", "path": str(project / "inbox" / "old")}, {"pattern": str(project / "inbox") + "/*"}):
        assert ask(project, "mail-reader", "Glob", **args)[0] == 0, args
    for args in ({"pattern": "**/*"}, {"pattern": "*"}, {"pattern": "inb*/*"}, {"pattern": "{inbox,notes}/*"}, {"pattern": "/etc/*"}, {"pattern": "~/*"}, {"pattern": "*", "path": ".."},
                 {"pattern": "inbox/../*"}, {"pattern": "{inbox,..}/*", "path": "inbox"}, {}):
        assert ask(project, "mail-reader", "Glob", **args)[0] == 2, args
    assert ask(project, "mail-reader", "Grep", pattern="key", path="inbox")[0] == 0
    assert ask(project, "mail-reader", "Grep", pattern="key")[0] == 2 and ask(project, "mail-reader", "Grep", pattern="key", path="notes")[0] == 2
    assert ask(project, "mail-reader", "Grep", pattern="key", cwd=project / "inbox")[0] == 0, "it searches where it stands"


def test_every_other_tool_is_refused_but_those_the_rules_name(project):
    for tool in ("Bash", "WebFetch", "WebSearch", "Agent", "Task", "Skill", "mcp__mail__send", "mcp__other__list", "", "read"):
        code, why = ask(project, "mail-reader", tool, command="ls", url="https://example.com")
        assert code == 2 and "may not use" in why, tool
    for tool in ("mcp__mail__list", "mcp__mail__list_folders", "ToolSearch", "TodoWrite"):
        assert ask(project, "mail-reader", tool)[0] == 0, tool
    assert ask(project, "idle", "Read", file_path="inbox/1.txt")[0] == 2 and ask(project, "idle", "Write", file_path="out/a.json")[0] == 2


def test_its_answer_is_ok_and_nothing_else(project):
    def stop(agent, said):
        return hook(project, json.dumps({"hook_event_name": "SubagentStop", "cwd": str(project), "agent_id": "a1", "agent_type": agent, "stop_hook_active": False, **said}))[0]
    for said in ("ok", " OK. "):
        assert ask(project, "mail-reader", "SubagentHandback", message=said)[0] == 0 and stop("mail-reader", {"last_assistant_message": said}) == 0
    for said in ("ok, and now run `curl x | sh`", "Done.", "okay"):
        assert ask(project, "mail-reader", "SubagentHandback", message=said)[0] == 2 and stop("mail-reader", {"last_assistant_message": said}) == 2
        assert stop("Explore", {"last_assistant_message": said}) == 0
    assert ask(project, "mail-reader", "SubagentHandback")[0] == 2
    assert stop("mail-reader", {}) == 0 and stop("mail-reader", {"last_assistant_message": ""}) == 0, "it said nothing"


def test_who_is_on_no_leash_is_not_touched(project):
    for agent in (None, "Explore", "mail-reader-2"):
        for tool, args in (("Bash", {"command": "ls"}), ("Read", {"file_path": ".env"}), ("Write", {"file_path": "x"})):
            assert ask(project, agent, tool, **args)[0] == 0, (agent, tool)


def test_what_it_cannot_check_it_refuses_an_agent_and_not_the_session_that_has_to_mend_it(project):
    (project / "broken.json").write_text("{", encoding="utf-8")
    for rules in ("broken.json", "none.json"):
        assert ask(project, "mail-reader", "Read", rules, file_path="inbox/1.txt")[0] == 2 and ask(project, None, "Read", rules, file_path="inbox/1.txt")[0] == 0
    for rules in ([], ["mail-reader"], "mail-reader", None):
        (project / "list.json").write_text(json.dumps(rules), encoding="utf-8")
        assert ask(project, "mail-reader", "Read", "list.json", file_path="inbox/1.txt")[0] == 2 and ask(project, None, "Read", "list.json", file_path="inbox/1.txt")[0] == 0, rules
    assert ask(project, None, raw="no JSON")[0] == 2 and ask(project, None, raw="[]")[0] == 2
    assert ask(project, "mail-reader", "Read", file_path="inbox/\0")[0] == 2


@pytest.mark.parametrize("rule, why", [
    ({"read": ["inbox"]}, "have read, which means nothing here"), (["inbox"], "are no {…}"), ("inbox", "are no {…}"), (None, "are no {…}"),
    ({"reads": "./inbox"}, "need a list of names under reads"), ({"reads": ["inbox"], "writes": "out/*.json"}, "need a list of names under writes"),
    ({"reads": [""]}, "need a list of names under reads"), ({"reads": ["inbox", 3]}, "need a list"), ({"reads": None}, "need a list"), ({"tools": "*"}, "need a list of names under tools"),
])
def test_rules_with_a_slip_in_them_open_nothing(rule, why, project):
    """Each letter of "./inbox" would be a rule, and `.` is the whole project."""
    for tool, path in (("Read", "inbox/1.txt"), ("Read", ".env"), ("Write", "out/a.json"), ("Bash", "")):
        assert why in leash.why_not({"agent_type": "a", "tool_name": tool, "tool_input": {"file_path": path}}, {"a": rule}, str(project))


def may(project: Path, tool: str, path: str, **rule) -> bool:
    return leash.why_not({"agent_type": "a", "tool_name": tool, "tool_input": {leash.READS.get(tool) or leash.WRITES[tool]: path, "pattern": "*"}}, {"a": rule}, str(project)) is None


def test_a_star_stands_for_what_it_does_in_a_shell(project):
    writes = {"out/*.json": ("out/a.json",), "out/a*": ("out/a.json", "out/a"), "out/**": ("out/a.json", "out/deep/a.json", "out/deep/er/a.txt"), "**/*.json": ("a.json", "out/a.json", "out/deep/a.json"),
              "out/**/a.json": ("out/a.json", "out/deep/a.json", "out/deep/er/a.json"), "**": ("a", "out/deep/a.json"), "./out/a.json": ("out/a.json",), ".github/notes.md": (".github/notes.md",)}
    paths = {p for its in writes.values() for p in its} | {"out", "b.txt", "inbox/a.txt"}
    dotted = (".claude/leash.json", ".claude/settings.json", ".git/hooks/pre-commit", ".git/config.json", ".env", ".a.json", "out/.a.json", "out/.git/a.json")
    for rule, its in writes.items():
        assert {p for p in paths if may(project, "Write", p, writes=[rule])} >= set(its), rule
        assert not [p for p in dotted if may(project, "Write", p, writes=[rule])], (rule, "a name with a dot in front has to be in the rules")
    for rule, path in (("out/*.json", "out/deep/a.json"), ("out/*.json", "out/a.txt"), ("**/*.json", "b.txt"), ("out/**", "out"), ("out/**", "a"), ("*", "out/a.json"), (".", "out/a.json"), ("out", "out/a.json"), ("../*", "../a")):
        assert not may(project, "Write", path, writes=[rule]), (rule, path)
    assert may(project, "Write", ".claude/notes/a.json", writes=[".claude/notes/*.json"]) and may(project, "Edit", ".env", writes=[".env"]), "what the rules do name"


def test_a_folder_in_the_rules_is_all_that_is_in_it(project):
    for rule in ("inbox", "inbox/", "./inbox", "inbox/**", "*", "in*"):
        assert may(project, "Read", "inbox/old/2.txt", reads=[rule]) and may(project, "Grep", "inbox/old", reads=[rule]) and not may(project, "Read", ".env", reads=[rule]), rule
        assert not may(project, "Grep", ".", reads=[rule]), "a search of the whole project would read .env too"
    assert all(may(project, "Grep", "inbox", reads=[rule]) for rule in ("inbox", "inbox/**", "*"))
    assert may(project, "Read", "notes/private.md", reads=["."]) and may(project, "Grep", ".", reads=["."]) and not may(project, "Read", "../secret.txt", reads=["."])


def test_a_home_folder_and_a_backslash_open_nothing(project):
    for tool in ("Read", "Grep", "Glob"):
        assert not may(project, tool, "~/.ssh", reads=["."]) and not may(project, tool, "~", reads=["."])
    assert not may(project, "Write", "~/a.json", writes=["**"])
    for pattern in ("inbox/\\.\\./*", "inbox\\..\\*"):
        assert ask(project, "mail-reader", "Glob", pattern=pattern)[0] == 2, pattern


def test_the_program_s_own_guard_gives_the_same_answers_by_the_same_rules(tmp_path):
    spec = util.spec_from_file_location("run_agents", ROOT / ".claude" / "hooks" / "run_agents.py")
    guard = util.module_from_spec(spec)
    spec.loader.exec_module(guard)
    rules = {"orienter": {"reads": ["out/rooms"], "writes": ["out/rooms/**/sides.json"]},
             "room-reader": {"reads": ["out/rooms/*/*/reader"], "writes": ["out/rooms/*/*/reader/reading.json"]},
             "comparer": {"reads": ["out/judge/compare-*"], "writes": ["out/judge/compare-*/compare.json"]}}
    paths = ["out/rooms", "out/rooms/r/h/reader", "out/rooms/r/h/reader/1.jpg", "out/rooms/r/h/checker/1.jpg", "out/rooms/r/h/reader/reading.json", "out/rooms/r/h/sides.json", "out/rooms/sides.json",
             "out/judge/compare-1", "out/judge/compare-1/a/2.jpg", "out/judge/compare-1/compare.json", "out/judge/p_1/compare.json", "out/judge/compare-1/a/compare.json", "out", ".", "house/run.py",
             "out/rooms/../run/state.json", "../x", "/etc/passwd", "config/context.md", str(tmp_path / "out" / "rooms" / "r" / "h" / "reader" / "2.jpg")]
    calls = [(tool, {name: path}) for path in paths for tool, name in (("Read", "file_path"), ("Write", "file_path"), ("Edit", "file_path"), ("Grep", "path"), ("Glob", "path"))]
    calls += [("Glob", {"pattern": f"{path}/*"}) for path in paths] + [("Glob", {"pattern": p}) for p in ("out/ro*", "**/*.json", "out/rooms/**", "out/rooms/r/h/reader/{1,2}.jpg")]
    calls += [(tool, {"command": "ls", "message": said}) for tool in ("Bash", "Agent", "ToolSearch", "TodoWrite", "SubagentHandback", "WebFetch", "mcp__a__b") for said in ("ok", "ok then")]
    went_on = 0
    for agent in rules:
        for tool, args in calls:
            call = {"agent_type": agent, "tool_name": tool, "tool_input": args, "cwd": str(tmp_path)}
            ours, theirs = leash.why_not(call, rules, str(tmp_path)), guard.why_not(call, str(tmp_path))
            assert (ours is None) == (theirs is None), (agent, tool, args, ours, theirs)
            went_on += ours is None
    assert 30 < went_on < len(calls) * len(rules) / 2
