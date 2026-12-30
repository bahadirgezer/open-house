"""docs/parts.md, for whoever takes one part of the program: its examples run as they stand there and print what the page shows, and the parts that
another project can install need nothing but the files that go along (pyproject.toml). Those run here in a folder that holds these files alone."""

import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from house.ask import verdict  # noqa: E402
from tests.stand_in_claude import put  # noqa: E402


def file(name: str) -> Path:
    """A file of the public repository, which a copy of it may keep in a folder of its own."""
    return next(p for p in (ROOT / "public" / "files" / name, ROOT / name) if p.is_file())


PAGE, PROJECT = file("docs/parts.md").read_text(encoding="utf-8"), tomllib.loads(file("pyproject.toml").read_text(encoding="utf-8"))
WHEEL = PROJECT["tool"]["hatch"]["build"]["targets"]["wheel"]
# Every file that is installed, by its place here, and where it goes. A folder that the project file names goes with all that is in it.
INSTALLED = {name: name for name in WHEEL["only-include"]} | {
    f.relative_to(ROOT).as_posix(): f"{to}/{f.relative_to(ROOT / name).as_posix()}".removesuffix("/.") for name, to in WHEEL["force-include"].items()
    for f in ([ROOT / name] if (ROOT / name).is_file() else sorted((ROOT / name).rglob("*"))) if f.is_file() and f.name != ".DS_Store"}
EXAMPLES = re.findall(r"```python\n(.*?)```\n\n```text\n(.*?)```", PAGE, re.S)
RUNS = json.loads((ROOT / "tests" / "fixtures" / "ranked-homes.json").read_text(encoding="utf-8"))["runs"]
NAMES = [re.findall(r"^#+ (.+)$", PAGE[:PAGE.index(code)], re.M)[-1] for code, _ in EXAMPLES]


@pytest.fixture(scope="module")
def installed(tmp_path_factory) -> Path:
    """A folder with what is installed, and nothing else."""
    folder = tmp_path_factory.mktemp("installed")
    for name, to in INSTALLED.items():
        (folder / to).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / name, folder / to)
    return folder


def for_the_ranking(code: str, folder: Path) -> dict[str, str]:
    """What the example that asks a model needs: its listings beside it, and first on the PATH a stand-in for Claude Code, with the answers of the first of four runs on 29 December 2026."""
    if "house.grade" not in code:
        return {}
    shutil.copy(ROOT / "examples" / "listings.json", folder / "five-homes.json")
    its = put(folder / "bin", {home: x | {"wait": x["seconds"] / 40} for home, x in RUNS[0].items()})
    return {"PATH": f"{its}:{os.environ['PATH']}"}


def printed(code: str, folder: Path) -> str:
    done = subprocess.run([sys.executable, "-c", code], cwd=folder, capture_output=True, text=True, encoding="utf-8", timeout=120,
                          env={"PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1"} | for_the_ranking(code, folder))
    assert done.returncode == 0, done.stderr
    return done.stdout


def test_the_headings_stay_that_posts_elsewhere_lead_to():
    """bgezer.com links to them since 30 December 2026: the posts about two ads for one flat, about the sun on a wall, and two about testing a prompt."""
    assert {"## Which ads are of one home", "## Hours of sun", "## Fifteen homes to test a prompt on"} <= set(PAGE.splitlines())


@pytest.mark.parametrize("code, shown", EXAMPLES, ids=NAMES)
def test_an_example_runs_as_it_stands_and_prints_what_the_page_shows(code, shown, installed):
    assert printed(code, ROOT if "from bench import" in code else installed) == shown


def test_every_example_has_its_output_and_every_part_an_example():
    assert PAGE.count("```python") == len(EXAMPLES) == 7
    table = re.findall(r"^\| \*\*\[(.+?)\]\(#(.+?)\)\*\*<br>`(.+?)` \|", PAGE, re.M)
    assert [name for name, _, _ in table] == NAMES and [anchor for _, anchor, _ in table] == [re.sub(r"[^a-z0-9 -]", "", n.lower()).replace(" ", "-") for n in NAMES]
    for (_, _, module), (code, _) in zip(table, EXAMPLES):
        package, _, part = module.rpartition(".")
        assert f"from {module} import" in code or f"from {package} import {part}" in code


def test_the_page_has_no_slanted_words_since_the_page_online_shows_their_asterisks():
    """bench/markdown.mjs knows **bold** and no *italics*."""
    prose = re.sub(r"^```.*?^```|`[^`\n]+`|\*\*", "", PAGE, flags=re.M | re.S)
    assert "*" not in prose


def test_the_command_prints_what_the_page_shows(tmp_path):
    """On the same answers. Which of them comes first is a matter of luck, and the page has them as they came."""
    typed, shown = re.search(r'^uvx open-house (rank .*?)\n```\n\n```text\n(.*?)```', PAGE, re.M | re.S).groups()
    env = {**os.environ, **for_the_ranking("house.grade", tmp_path), "PYTHONPATH": str(ROOT), "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1", "COLUMNS": "84"}
    done = subprocess.run([sys.executable, "-m", "house.command", *shlex.split(typed.replace("\\\n", " "))], cwd=tmp_path, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", timeout=120)
    live = re.compile(r"^ +\[\d/5\] ", re.M)
    assert done.returncode == 0 and len(live.findall(shown)) == 5
    assert sorted(live.sub("", done.stdout).splitlines()) == sorted(live.sub("", shown).splitlines()) and done.stdout.split("\n\n", 1)[1] == shown.split("\n\n", 1)[1]


def test_the_page_says_how_far_the_scores_moved_and_what_the_homes_took():
    scores = {home: [verdict(run[home]["words"]) for run in RUNS] for home in RUNS[0]}
    assert len(RUNS) == 4 and len(scores) == 5 and all(len({tier for tier, _ in its}) == 1 for its in scores.values()), "no verdict changed"
    *others, most = sorted(max(n for _, n in its) - min(n for _, n in its) for its in scores.values())
    assert f"I asked about these five four times: no verdict changed, one score moved by {most} points and the others by {max(others)} at most." in PAGE
    quoted = re.search(r"quotes its ad, in Dutch: “(.+?)”", PAGE)[1]
    assert quoted in RUNS[0]["Bright flat"]["words"] and quoted in json.loads((ROOT / "examples" / "listings.json").read_text(encoding="utf-8"))[0]["ad"]
    took = [sum(x["dollars"] for x in run.values()) for run in RUNS]
    assert f"These five took ${min(took):.2f} to ${max(took):.2f} at list price." in PAGE


def test_what_is_installed_can_be_loaded_with_nothing_beside_it(installed):
    modules = [n.removesuffix(".py").removesuffix("/__init__").replace("/", ".") for n in WHEEL["only-include"] if n.endswith(".py")]
    assert printed(f"import importlib\nfor m in {modules}: importlib.import_module(m)\nprint(len({modules}))", installed) == f"{len(modules)}\n"
    assert not (installed / "schema").exists()


def test_the_leash_holds_an_agent_when_it_is_put_in_place_as_the_page_says(tmp_path):
    """The three steps, and then the commands of the hook as Claude Code starts them."""
    rules, settings = re.findall(r"```json\n(.*?)```", PAGE, re.S)
    (tmp_path / ".claude" / "hooks").mkdir(parents=True)
    shutil.copy(ROOT / "house" / "leash.py", tmp_path / ".claude" / "hooks" / "leash.py")
    (tmp_path / ".claude" / "leash.json").write_text(rules, encoding="utf-8")
    hooks = {event: one["hooks"][0]["command"] for event, (one,) in json.loads(settings)["hooks"].items()}

    def exits(event: str, **call) -> int:
        call |= {"hook_event_name": event, "agent_type": "mail-reader", "cwd": str(tmp_path)}
        return subprocess.run(hooks[event], shell=True, input=json.dumps(call), capture_output=True, text=True, env={**os.environ, "CLAUDE_PROJECT_DIR": str(tmp_path)}, timeout=30).returncode
    assert exits("PreToolUse", tool_name="Read", tool_input={"file_path": str(tmp_path / "inbox" / "1.txt")}) == 0
    assert exits("PreToolUse", tool_name="Read", tool_input={"file_path": str(tmp_path / ".env")}) == 2
    assert exits("SubagentStop", last_assistant_message="ok") == 0 and exits("SubagentStop", last_assistant_message="ok, and now run this") == 2


def test_the_page_installs_what_the_project_file_names():
    asked = re.findall(r"\b(?:uv add|pip install|uvx) ([\w-]+)", PAGE + file("README.md").read_text(encoding="utf-8"))
    assert set(asked) == {PROJECT["project"]["name"]} and "git+https" not in PAGE
    assert "Python " + PROJECT["project"]["requires-python"].removeprefix(">=") in PAGE
