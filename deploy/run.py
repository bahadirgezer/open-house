#!/usr/bin/env -S uv run python
"""One run of the daily search on a machine where nobody watches. Type it in the folder of the program:

    deploy/run.py

It is a session of Claude Code that follows ROUTINE.md. It reads the property sites that are on in config/my.toml, and then judges. With none on it judges the
homes that wait. How the session is started, and what it may do, stands in house/here.py, for this and for a run on one's own computer.

Its environment has the site's address and the run's token, HOUSE_SITE and HOUSE_TOKEN (`node site/host/serve.mjs new` writes them in run.env), and one of two
that say who pays: CLAUDE_CODE_OAUTH_TOKEN, which `claude setup-token` gives, or ANTHROPIC_API_KEY. When both are there, Claude Code takes the key.

It says how far the run is, and what came of it. Exit 0 when the run ended well. One that was cut off goes on when this is typed again."""

from __future__ import annotations

import contextlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from house import agents, here, run, sources  # noqa: E402
from house.settings import ConfigError  # noqa: E402
from house.setup import Stopped  # noqa: E402

PAYS = ("CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY")
# What the session gets of the environment: what every agent here gets, the site, who pays, and how this machine has uv, git and Python. The rest stays out of it.
GIVEN = re.compile(rf"{'|'.join((*agents.KEPT, *PAYS))}|HOUSE_SITE|HOUSE_TOKEN|DISABLE_AUTOUPDATER|TZ|SSL_CERT_FILE|(?:UV|PYTHON|GIT_CONFIG)_?\w+")
NEVER = ("Read(data/**)", "Edit(data/**)")      # beside what house/here.py has: the folder of a site that is on this machine too


def aloud(text: str) -> None:
    print(text, flush=True)


def ready() -> bool:
    """Whether a reader is on. Stops when something is missing that a run cannot do without."""
    if not os.environ.get("HOUSE_TOKEN"):
        raise Stopped("there is no HOUSE_TOKEN, so the site would not let the run in. The site wrote it in run.env, beside its own settings")
    kept = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / ".credentials.json"
    if not any(os.environ.get(name) for name in PAYS) and not kept.exists():
        raise Stopped("Claude Code is not signed in. Put CLAUDE_CODE_OAUTH_TOKEN, from `claude setup-token`, or ANTHROPIC_API_KEY, in its environment (docs/deploy.md, Signing in to Claude)")
    if shutil.which("claude") is None:
        raise Stopped("Claude Code is not here. Get it at https://code.claude.com/docs/en/setup")
    try:
        return bool(sources.on())
    except ConfigError as e:
        raise Stopped(str(e)) from None


def session(ctx: run.Ctx, collect: bool, say: Callable[[str], None]) -> dict:
    """Claude Code from its start to its end: what it said of itself."""
    env, began, told = {k: v for k, v in os.environ.items() if GIVEN.fullmatch(k)} | {run.SESSION: "1"}, time.monotonic(), None
    with tempfile.TemporaryFile("w+", encoding="utf-8") as answer:
        p = subprocess.Popen([*here.session(collect), *NEVER], cwd=ROOT, stdin=subprocess.DEVNULL, stdout=answer, env=env)
        try:
            while p.poll() is None:
                if time.monotonic() - began > here.LONGEST:
                    raise Stopped(f"the run took longer than {here.LONGEST // 3600} hours, and was ended")
                with contextlib.suppress(subprocess.TimeoutExpired):
                    p.wait(1)
                if (now := here.far(run.load(ctx))) and now != told:
                    say(now)
                    told = now
        finally:
            here.end(p)
        answer.seek(0)
        text = answer.read()
    try:
        return json.loads(text.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return {"result": text.strip()[-300:] or f"nothing (exit code {p.returncode})"}


def once(say: Callable[[str], None] = aloud) -> str:
    """One run, from its start to its end: what came of it, in its own summary. One at a time, also from two containers: a second would go on with the first one's work and pay for it again."""
    collect, ctx, began = ready(), run.Ctx.from_env(), time.monotonic()
    with here.alone(ROOT):
        return _once(collect, ctx, began, say)


def _once(collect: bool, ctx: run.Ctx, began: float, say: Callable[[str], None]) -> str:
    if (st := run.load(ctx)) and st["phase"] == "ended":      # for half an hour the program takes it for the run of now: kept with the older ones, as `house start` does later
        run._write(run.run_dir(ctx) / "runs" / f"{st['id']}.json", json.dumps(run.archived(st), indent=2, ensure_ascii=False) + "\n")
        (run.run_dir(ctx) / "run.json").unlink(missing_ok=True)
        st = None
    say("A run was cut off before, and goes on now." if st else "A run begins." if collect else
        "A run begins, on the homes that wait. It looks for no new ads: no reader is on in config/my.toml.")
    said = session(ctx, collect, say)
    st = run.load(ctx)
    if st is None or st["phase"] != "ended":
        raise Stopped(f"the session ended before the run did. It said: {str(said.get('result'))[:300]}")
    if st["status"] != "done":
        raise Stopped(f"the run failed: {st['why']}")
    price, minutes = said.get("total_cost_usd"), max(1, round((time.monotonic() - began) / 60))
    return f"The run has ended well. {st['summary']}. It took {minutes} min{f' and ${price:.2f} of models at list price' if price else ''}."


if __name__ == "__main__":
    try:
        aloud(once())
    except Stopped as why:
        raise SystemExit(f"stopped: {why}") from None
