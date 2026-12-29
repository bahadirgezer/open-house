"""Whoever installs the parts of docs/parts.md gets what the page says: the wheel is built, goes into a clean environment outside this folder, and the
page's examples run there with the network shut. It is the one test that asks PyPI for packages, as `uv run` does: without uv or a connection it is skipped."""

import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from tests.stand_in_claude import asked, put
from tests.test_parts import EXAMPLES, INSTALLED, NAMES, PAGE, PROJECT, ROOT, file, for_the_ranking

HERE = [(code, shown, name) for (code, shown), name in zip(EXAMPLES, NAMES) if "from bench import" not in code]      # the last needs a clone
SHUT = '''import sys
def shut(event, args):
    if event.startswith("socket."):
        raise OSError("the network is shut")
sys.addaudithook(shut)
'''


def run(*command, cwd: Path, **more: str) -> subprocess.CompletedProcess:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTHON", "VIRTUAL_ENV", "UV_PROJECT"))}
    return subprocess.run([str(c) for c in command], cwd=cwd, env=env | {"PYTHONUTF8": "1"} | more, capture_output=True, text=True, encoding="utf-8", timeout=120)


def done(command: subprocess.CompletedProcess) -> None:
    """A step that needs PyPI went well; without a connection there is nothing to test, unless this very wheel is about to go out."""
    if ("Failed to fetch" in command.stderr or "network was disabled" in command.stderr) and not os.environ.get("OPEN_HOUSE_WHEEL"):
        pytest.skip("PyPI does not answer")
    assert command.returncode == 0, command.stderr


@pytest.fixture(scope="module")
def wheel(tmp_path_factory) -> Path:
    """Built from the files that the project file names, and no others. Before a version goes to PyPI, the very one that goes there."""
    if given := os.environ.get("OPEN_HOUSE_WHEEL"):
        return Path(given)
    if not (uv := shutil.which("uv")):
        pytest.skip("uv is not on this computer")
    source = tmp_path_factory.mktemp("source")
    for name in [*INSTALLED, "pyproject.toml", PROJECT["project"]["readme"], *PROJECT["project"]["license-files"]]:
        (source / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(file(name), source / name)
    done(run(uv, "build", "--wheel", "--out-dir", source / "dist", cwd=source))
    (made,) = (source / "dist").glob("*.whl")
    return made


@pytest.fixture(scope="module")
def python(wheel, tmp_path_factory) -> Path:
    """A clean environment with the wheel in it, and the folder it is used from, which is empty."""
    folder, uv = tmp_path_factory.mktemp("elsewhere"), shutil.which("uv")
    done(run(uv, "venv", "--python", sys.executable, "env", cwd=folder))
    done(run(uv, "pip", "install", "--python", "env", "--exclude-newer", PROJECT["tool"]["uv"]["exclude-newer"], wheel, cwd=folder))
    return next(p for p in sorted(folder.glob("env/*/python*")) if p.is_file())         # Linux has a folder of that name in env/lib64


def test_the_wheel_holds_the_parts_and_nothing_else(wheel):
    with zipfile.ZipFile(wheel) as z:
        names, about = z.namelist(), z.read(next(n for n in z.namelist() if n.endswith("/METADATA"))).decode()
    parts = {n for n in names if ".dist-info/" not in n}
    assert parts == set(INSTALLED.values()) and all(n.startswith("house/") for n in parts)
    assert {n.partition("/licenses/")[2] for n in names if "/licenses/" in n} == set(PROJECT["project"]["license-files"])
    assert wheel.name == f"{PROJECT['project']['name'].replace('-', '_')}-{PROJECT['project']['version']}-py3-none-any.whl"
    assert about.endswith(PAGE) and f"Summary: {PROJECT['project']['description']}\n" in about


@pytest.mark.parametrize("code, shown", [(c, s) for c, s, _ in HERE], ids=[n for _, _, n in HERE])
def test_an_example_runs_where_only_the_wheel_is_and_the_network_is_shut(code, shown, python):
    ran = run(python, "-I", "-c", SHUT + code, cwd=python.parents[2], **for_the_ranking(code, python.parents[2]))
    assert (ran.returncode, ran.stdout) == (0, shown), ran.stderr


def test_the_command_ranks_a_file_where_only_the_wheel_is(python, tmp_path):
    """With a stand-in for Claude Code, which is asked with the skill's own prompt and notes."""
    program, claude = python.with_name("open-house"), put(tmp_path / "bin", {"Bright flat": "**No, 14.** Too dear.", "": "**Maybe, 50.** It depends."})
    shutil.copy(ROOT / "examples" / "listings.json", tmp_path)
    ran = run(program, "rank", "listings.json", "--must", "Two bedrooms", "--out", "ranked.csv", cwd=tmp_path, PATH=f"{claude}:{os.environ['PATH']}", COLUMNS="100")
    assert ran.returncode == 0, ran.stderr
    assert " 14  no           Bright flat  (row 1, id a17)\n     Too dear.\n" in ran.stdout and ran.stdout.count("  maybe  ") == 4 and (tmp_path / "ranked.csv").is_file()
    skill = ROOT / "plugins" / "open-house" / "skills" / "open-house"
    its = next(x["text"] for x in asked(claude) if x["home"] == "Bright flat")
    assert (skill / "prompt.md").read_text(encoding="utf-8").rsplit("}}", 1)[1] in its and (skill / "notes" / "belgium.md").read_text(encoding="utf-8").strip() in its
    ran = run(program, "try", "examples/02-honest-one", cwd=tmp_path)
    assert (ran.returncode, ran.stdout) == (2, "") and ran.stderr.count("\n") == 1 and "need the files of the repository" in ran.stderr


def test_the_network_is_shut_there_and_the_parts_come_from_the_wheel(python):
    for call in ("socket.create_connection(('127.0.0.1', 9))", "socket.getaddrinfo('example.org', 80)", "__import__('httpx').get('http://127.0.0.1:9')"):
        ran = run(python, "-I", "-c", SHUT + f"import socket\n{call}", cwd=python.parents[2])
        assert ran.returncode == 1 and "the network is shut" in ran.stderr, call
    ran = run(python, "-I", "-c", "import house.ads; print(house.ads.__file__)", cwd=python.parents[2])
    assert "site-packages" in ran.stdout and str(ROOT) not in ran.stdout


# ------------------------------------------------------------ how it gets to PyPI

FLOW = file(".github/workflows/publish.yml").read_text(encoding="utf-8")


def test_nothing_is_published_unless_a_person_starts_it():
    assert re.search(r"^on:\n  release:\n    types: \[published\]\n  workflow_dispatch:\n\n", FLOW, re.M) and "schedule" not in FLOW and "push:" not in FLOW
    assert FLOW.index('"$GITHUB_REF" = "refs/tags/v$(uv version --short)"') < FLOW.index("uv build") < FLOW.index("OPEN_HOUSE_WHEEL=") < FLOW.index("gh-action-pypi-publish")
    assert "!github.event.release.prerelease" in FLOW and FLOW.index("tests/test_wheel.py\n") < FLOW.index("run: perl") < FLOW.index("uv build")
    assert re.search(r"^permissions: \{\}$", FLOW, re.M) and FLOW.count("id-token: write") == 1 and "secrets." not in FLOW


def test_every_action_is_pinned_to_a_commit_and_the_shared_ones_as_in_the_tests():
    used = re.findall(r"uses: (\S+?)@(\S+)( # v[\d.]+)?$", FLOW, re.M)
    assert len(used) == 5 and all(re.fullmatch(r"[0-9a-f]{40}", commit) and version for _, commit, version in used)
    tests = file(".github/workflows/tests.yml").read_text(encoding="utf-8")
    assert all(f"{name}@{commit}{version}" in tests for name, commit, version in used if f"{name}@" in tests)


def test_the_page_on_pypi_has_whole_addresses(tmp_path):
    """What the workflow does to the page before it builds, and that each address is a file of the repository."""
    command = re.search(r"- run: (perl .+)$", FLOW, re.M)[1]
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "parts.md").write_text(PAGE, encoding="utf-8")
    subprocess.run(command, shell=True, cwd=tmp_path, env={**os.environ, "GITHUB_REPOSITORY": "you/fork"}, check=True)
    links = re.findall(r"\]\(([^)\s]+)\)", re.sub(r"^```.*?^```", "", (tmp_path / "docs" / "parts.md").read_text(encoding="utf-8"), flags=re.M | re.S))
    ours = [link.removeprefix("https://github.com/you/fork/blob/main/").split("#")[0] for link in links if link.startswith("https://github.com/you/fork/")]
    assert all(link.startswith(("https://", "#")) for link in links) and len(ours) >= 8 and all(file(name).is_file() for name in ours)
