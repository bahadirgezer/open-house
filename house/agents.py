"""How an agent is started as a program of its own, `claude -p`: with which variables, and what a call cost.

One function, `environment`, makes the list of variables for every agent that this repository starts so. The rest of the shell's environment stays out
of it: it may hold another session's settings, or a secret, and an agent reads strangers' words. So a key for the API that lies there is not used either,
and Claude Code goes by whoever is signed in. Only `use_key` lets it through, and says who is billed before any agent starts.
"""

from __future__ import annotations

import json
import os
import subprocess
import time
from pathlib import Path
from typing import Callable

KEPT = ("HOME", "PATH", "USER", "LOGNAME", "SHELL", "LANG", "TMPDIR")
KEY = "ANTHROPIC_API_KEY"
MINUTES = 15                  # a judge has
_key = False
calls: list[tuple[str, dict]] | None = None      # a list here has the price of every call noted in it, with the folder it was started in


class NoKey(Exception):
    """A key was to be used, and there is none."""


def use_key(say: Callable[[str], None]) -> None:
    """From now on agents are started with the key for the API that this shell has."""
    global _key
    if not os.environ.get(KEY):
        raise NoKey(f"there is no {KEY} in this shell's environment")
    _key = True
    say(f"Every call from here on is billed to your API key ({KEY}).")


def environment() -> dict[str, str]:
    """The variables an agent is started with."""
    return {k: os.environ[k] for k in (*KEPT, *((KEY,) if _key else ())) if k in os.environ}


def run(args: list[str], folder: Path, seconds: float) -> subprocess.CompletedProcess:
    """`claude` with these arguments in this folder. Raises subprocess.TimeoutExpired."""
    began = time.time()
    done = subprocess.run(["claude", *args, *(["--output-format", "json"] if calls is not None else [])], cwd=folder, timeout=seconds, capture_output=True, text=True, env=environment())
    if calls is not None:
        try:
            said = json.loads(done.stdout)
            done.stdout = str(said.get("result") or "")
        except ValueError:
            said = {}
        calls.append((str(folder), priced(Path(folder).name, said, time.time() - began)))
    return done


def priced(who: str, said: dict, seconds: float) -> dict:
    """What Claude Code says of a call, as it is kept: the model that wrote most of it, its list price, its seconds."""
    used = said.get("modelUsage") or {}
    return {"who": who, "model": max(used, key=lambda m: used[m].get("outputTokens", 0), default=None), "list_price_usd": said.get("total_cost_usd"), "seconds": round(seconds, 1)}


def judge(base: Path, agent: str, task: str) -> tuple[dict, float]:
    """One judge of `base`, a folder that holds the judges' files (.claude/, config/, schema/), once: what Claude Code says of the call, and its seconds.
    With that folder's settings and nobody's own: no personal instructions, plugins or connectors reach a judge. The two permissions of
    .claude/settings.json are given by name, since a folder nobody has opened by hand is not trusted to grant its own."""
    began = time.time()
    p = subprocess.run(["claude", "-p", task, "--agent", agent, "--setting-sources", "project", "--strict-mcp-config",
                        "--output-format", "json", "--allowedTools", "Read", "Edit(out/**)"], cwd=base,
                       env=environment(), capture_output=True, text=True, timeout=MINUTES * 60)
    try:
        said = json.loads(p.stdout)
    except ValueError:
        said = {"is_error": True, "result": (p.stdout + p.stderr)[-500:]}
    return said, round(time.time() - began, 1)
