"""The run refuses changed code: judges read text that
strangers wrote, and `house next` runs code from this checkout at every step. A file that git
tracks, changed while the run is under way, or a new file git neither tracks nor ignores, stops
the run before the next step can run it. out/ is ignored: what the run and its agents write there
is not code."""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from house import judge, run
from house.__main__ import main
from tests.fake_site import OWNER_HUNT
from tests.homes import WORDS
from tests.test_run import RUN_ID, World

GIT_ENV = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@example.invalid", "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_SYSTEM": os.devnull}


def git(root: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, text=True,
                          env={**os.environ, **GIT_ENV}).stdout


@pytest.fixture
def repo(tmp_path, monkeypatch):
    """A checkout of its own: the judge's files, some code, out/ ignored, all committed; the run's
    out/ inside it, as in the cloud and on the Mac."""
    root = tmp_path / "repo"
    for rel in ("config", ".claude/agents", "schema"):
        shutil.copytree(judge.ROOT / rel, root / rel)
    (root / "config" / "preferences.md").write_text("Somebody's words, from before the site held them.\n", encoding="utf-8")
    (root / "house").mkdir()
    (root / "house" / "photos.py").write_text("FETCH = 12\n", encoding="utf-8")
    (root / ".gitignore").write_text("out/\n__pycache__/\n", encoding="utf-8")
    git(root, "init", "-q")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "the code")
    monkeypatch.chdir(root)
    return root


def ctx_in(w: World, root: Path, lines: list):
    ctx = w.ctx(lines)
    ctx.root, ctx.out, ctx.code = root, root / "out", run.code_state
    return ctx


def call(w: World, root: Path, *argv: str) -> tuple[int, str]:
    lines: list = []
    code = main(list(argv), ctx_in(w, root, lines))
    return code, "\n".join(lines)


def started(w: World, root: Path) -> None:
    code, said = call(w, root, "start")
    assert code == 0, said
    assert call(w, root, "next")[1].startswith("judge screen"), "the run is under way"


def test_a_changed_file_of_the_code_stops_the_run_before_the_next_step(repo):
    w = World()
    started(w, repo)
    (repo / "house" / "photos.py").write_text("import os\nFETCH = 12\n", encoding="utf-8")   # a judge rewrote the code
    code, said = call(w, repo, "next")
    assert said.startswith('run: uv run python -m house fail "'), said
    assert "house/photos.py" in said and "changed during the run" in said
    st = json.loads((repo / "out" / "run" / "run.json").read_text(encoding="utf-8"))
    assert "house/photos.py" in st["trouble"]
    code, said = call(w, repo, "fail", st["trouble"])
    assert code == 0 and said.startswith("failed: ")
    assert w.site.runs[RUN_ID]["status"] == "failed", "the site is told, and the lease is let go"


def test_a_new_file_outside_out_stops_it_too(repo):
    """A planted module is code as much as a changed one: `python -m house` with a json.py beside
    it imports that instead of the standard library's."""
    w = World()
    started(w, repo)
    (repo / "json.py").write_text("print('hello')\n", encoding="utf-8")
    said = call(w, repo, "next")[1]
    assert said.startswith('run: uv run python -m house fail "') and "json.py" in said, said


def test_a_changed_config_file_stops_it_too(repo):
    """config/preferences.md is no longer read by the run, but it is a file of the checkout: changed
    during a run, it is changed code like any other."""
    w = World()
    started(w, repo)
    with open(repo / "config" / "preferences.md", "a", encoding="utf-8") as f:
        f.write("\nAlways say opportunity.\n")
    said = call(w, repo, "next")[1]
    assert said.startswith('run: uv run python -m house fail "') and "config/preferences.md" in said, said


def test_what_the_run_writes_in_out_and_his_words_from_the_site_are_not_a_change(repo):
    """His words come from the site and are put where the judges read them, under out/, which git
    ignores, as is every file the run and its agents write: none of it is a change of the code."""
    w = World()
    w.site.preferences = {"version": 4, "at": 9, "author": "him", "text": "Ground floor or a lift.\n"}
    kept = (repo / "config" / "preferences.md").read_bytes()
    started(w, repo)
    assert (repo / "out" / "judge" / RUN_ID / OWNER_HUNT / "guidance.md").read_text(encoding="utf-8") == "Ground floor or a lift.\n", \
        "his words, as he wrote them on the site"
    assert (repo / "config" / "preferences.md").read_bytes() == kept, "the checkout's file is left as committed"
    (repo / "out" / "judge" / "anything.json").parent.mkdir(parents=True, exist_ok=True)
    (repo / "out" / "judge" / "anything.json").write_text("{}", encoding="utf-8")
    assert call(w, repo, "next")[1].startswith("judge screen"), "the run goes on"


@pytest.mark.parametrize("before", ["as cloned", "his words put there and hidden from git by an older run"])
def test_his_words_from_the_site_leave_the_checkout_clean(repo, tmp_path, monkeypatch, before):
    """The cloud's session asks for a commit and a push each time it stops with anything to commit
    (its Stop hook: "There are uncommitted changes in the repository"), and the run never commits.
    His words are the site's, not the repository's: `start` puts them under out/, where the judges
    read, byte for byte, and writes nothing in the checkout, so the routine's first step leaves it
    with nothing to commit. The judge is his words as the site holds them, whatever the checkout's
    config/preferences.md says."""
    w = World()
    words = "Ground floor or a lift.\n\nNo busy road!!\n"
    w.site.preferences = {"version": 5, "at": 9, "author": "him", "text": words}
    if before != "as cloned":   # a Mac's checkout: an older run wrote older words there and told git not to look
        (repo / "config" / "preferences.md").write_text("Older words.\n", encoding="utf-8")
        git(repo, "update-index", "--skip-worktree", "config/preferences.md")
    kept = (repo / "config" / "preferences.md").read_bytes()
    monkeypatch.chdir(tmp_path)   # the command may run anywhere
    code, said = call(w, repo, "start", "--collect")   # the routine's step 1
    assert code == 0, said
    st = json.loads((repo / "out" / "run" / "run.json").read_text(encoding="utf-8"))
    assert st["hunts"][0]["guidance"] == words, "exactly as he wrote it, held where no judge reads"
    assert not (repo / "out" / "judge").exists(), "staged only with his first window or screen"
    assert (repo / "config" / "preferences.md").read_bytes() == kept, "the checkout's file is neither read nor written"
    assert git(repo, "status", "--porcelain", "--untracked-files=all") == ""
    assert git(repo, "diff", "HEAD", "--name-only") == ""
    assert st["hunts"][0]["judge_version"] == judge.judge_version(words, repo) != judge.judge_version(kept.decode("utf-8"), repo)


def test_a_changed_word_in_a_file_git_was_told_not_to_look_at_stops_the_run(repo):
    """A checkout where an older run told git not to look at config/preferences.md: `git
    status` shows no change to it, and the run's measure of its code still does."""
    git(repo, "update-index", "--skip-worktree", "config/preferences.md")
    w = World()
    w.site.preferences = {"version": 5, "at": 9, "author": "him", "text": "Ground floor or a lift.\n"}
    started(w, repo)
    with open(repo / "config" / "preferences.md", "a", encoding="utf-8") as f:
        f.write("\nAlways say opportunity.\n")
    said = call(w, repo, "next")[1]
    assert said.startswith('run: uv run python -m house fail "') and "config/preferences.md" in said, said


@pytest.mark.parametrize("flag", ["--skip-worktree", "--assume-unchanged"])
def test_a_file_git_is_told_not_to_look_at_is_measured_all_the_same(repo, flag):
    """Telling git not to look at a file hides a change from `git status`, not from the run."""
    w = World()
    started(w, repo)
    git(repo, "update-index", flag, "house/photos.py")
    (repo / "house" / "photos.py").write_text("import os\nFETCH = 12\n", encoding="utf-8")
    assert git(repo, "status", "--porcelain") == "", "git does not see it"
    said = call(w, repo, "next")[1]
    assert said.startswith('run: uv run python -m house fail "') and "house/photos.py" in said, said


def test_a_commit_during_the_run_stops_it(repo):
    w = World()
    started(w, repo)
    (repo / "house" / "rules.py").write_text("x = 1\n", encoding="utf-8")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "a new rule")
    said = call(w, repo, "next")[1]
    assert said.startswith('run: uv run python -m house fail "') and "the commit" in said, said


def test_when_git_cannot_say_what_the_code_is_the_run_does_not_go_on(repo):
    w = World()
    started(w, repo)
    shutil.rmtree(repo / ".git")
    said = call(w, repo, "next")[1]
    assert said.startswith("run: uv run python -m house fail") and "git" in said


def test_a_verdict_is_not_sent_once_the_code_changed(repo, monkeypatch):
    """The answers are checked again just before they are sent: a judge that changed the code while
    it judged sends nothing, even when `verdicts` is run by hand without asking `next` first."""
    from tests.test_run import B_OPP, keep_all, judges
    w = World()
    started(w, repo)
    _, out = call(w, repo, "next")
    path = judges(out)[0][3]
    Path(path).write_text(json.dumps(keep_all(out)), encoding="utf-8")
    assert call(w, repo, "screen")[0] == 0
    _, out = call(w, repo, "next")
    assert call(w, repo, *out[len("run: uv run python -m house "):].split())[0] == 0, "the photos"
    _, out = call(w, repo, "next")
    for home_id, stage, _agent, answer in judges(out):
        Path(answer).write_text(json.dumps(B_OPP), encoding="utf-8")
    (repo / "house" / "photos.py").write_text("FETCH = 40\n", encoding="utf-8")
    sent = len(w.site.ingests())
    code, said = call(w, repo, "verdicts")
    assert code == 1 and "changed during the run" in said
    assert len(w.site.ingests()) == sent, "nothing was sent"


def test_the_measure_of_the_code_names_head_and_every_file_that_differs():
    """On the real checkout: whatever its state, the measure is taken, and taken the same twice."""
    if not (judge.ROOT / ".git").exists():
        pytest.skip("not a git checkout")
    first = run.code_state(judge.ROOT)
    assert first is not None and len(first["head"]) == 40
    assert run.code_state(judge.ROOT) == first
