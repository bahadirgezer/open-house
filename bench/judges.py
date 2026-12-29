"""Run judges on saved inputs to compare their answers for the same home.

This sends the guidance, ads and photos to Claude under your own account. You pay for the calls.

    uv run python -m bench.judges <jobs.json> [--at-once 8]

Supply a JSON array with one job per call. Give each job a unique `key`, the project folder
`judges`, the home id `home`, the hunt name `called` and the judge `stage` (assess or final).
Use only letters A to Z or a to z, digits, - and _ in `key` and `home`. One wrong job stops the
batch before the first call. Set `guidance` to
the path of the hunt's Markdown file, `input` to the path of the home's JSON file and `photos`
to a list of image paths. Include the photo coverage `note` and, for the final stage, the
`assessor` verdict. The judge reads a copy of the guidance as `guidance.md`.

The run's own checks send a refused answer back once with its faults. Each result is saved as
`<key>.json` under RUNS. A saved key is skipped so an interrupted batch can resume.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from house import agents, run, schema

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "judge-check"
RUNS = DATA / "runs"   # Created on the first saved answer. Supply only the job files.
STAGES = ("assess", "final")   # the screener reads many homes at once and answers with a list, which nothing here takes


def _ask(job: dict, base: Path, folder: Path, problems: list[str] | None) -> dict:
    """One judge, once: its files staged under a folder no other judge is told of, then the call itself."""
    here = base / folder
    guidance = folder.parent / "guidance.md"
    (base / guidance).write_text(Path(job["guidance"]).read_text(encoding="utf-8"), encoding="utf-8")
    shots = folder / "photos"
    files = [str(shots / Path(p).name) for p in job["photos"]]
    doc = json.loads(Path(job["input"]).read_text(encoding="utf-8"))
    (here / "input.json").write_text(json.dumps({**doc, "photos": files, "photos_read": job["note"]}, indent=2, ensure_ascii=False) + "\n")
    if job["stage"] == "final":
        (here / "assessor.json").write_text(json.dumps(job["assessor"], indent=2, ensure_ascii=False) + "\n")
    if problems:
        (here / f"{job['stage']}.problems.txt").write_text("".join(f"- {p}\n" for p in problems))
    answer = folder / f"{job['stage']}.json"
    (base / answer).unlink(missing_ok=True)
    task = run.task(job["home"], job["stage"], job["called"], guidance, folder / "input.json", shots, job["note"], answer,
                    assessor=folder / "assessor.json" if job["stage"] == "final" else None,
                    problems=folder / f"{job['stage']}.problems.txt" if problems else None)
    said, seconds = agents.judge(base, run.AGENTS[job["stage"]], task)
    file = base / answer
    return {"text": file.read_text(encoding="utf-8") if file.exists() else None, "seconds": seconds,
            "said": str(said.get("result"))[:300], "error": bool(said.get("is_error")), "turns": said.get("num_turns"),
            "models": said.get("modelUsage"), "denied": said.get("permission_denials"), "session": said.get("session_id"),
            "list_price_usd": said.get("total_cost_usd")}


def checked(job: dict) -> None:
    for field in ("key", "home"):
        if not isinstance(job.get(field), str) or not re.fullmatch(r"[A-Za-z0-9_-]+", job[field]):
            raise ValueError(f"invalid {field}")
    if job.get("stage") not in STAGES:
        raise ValueError("invalid stage")


def one(job: dict) -> dict:
    checked(job)
    target = RUNS / f"{job['key']}.json"
    if target.exists():
        return json.loads(target.read_text(encoding="utf-8"))
    base = Path(job["judges"])
    root = base / "out" / "judge"
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as work:
        folder = Path("out") / "judge" / Path(work).name / "h_bench" / job["home"]
        shots = base / folder / "photos"
        shots.mkdir(parents=True)
        for photo in job["photos"]:
            os.link(photo, shots / Path(photo).name)
        return _run(job, base, folder, target)


def _run(job: dict, base: Path, folder: Path, target: Path) -> dict:
    asks, problems, verdict = [], None, None
    for _ in range(2):   # as the run: a refused answer is asked for once more, then the home waits
        a = _ask(job, base, folder, problems)
        asks.append({k: v for k, v in a.items() if k != "text"})
        if a["text"] is None:
            problems = None
            if a["error"]:
                break
            continue
        try:
            v = json.loads(a["text"])
            now = (base / "schema" / "final.schema.json").exists()      # earlier final calls wrote a whole verdict
            problems = (schema.check_answer if now else schema.check_verdict)(v, job["stage"], (job.get("assessor") or {}).get("tier"))
        except ValueError as e:
            v, problems = None, [f"the file is not JSON: {e}"]
        asks[-1]["problems"] = problems
        if not problems:
            verdict = v
            break
    out = {k: job.get(k) for k in ("key", "home", "stage", "arm", "variant", "rep")} | {"verdict": verdict, "asks": asks, "at": int(time.time() * 1000)}
    if verdict is not None or not asks[-1]["error"]:   # a call that failed on its own is no answer: it is run again next time
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return out


def tried(job: dict) -> dict:
    """One job that breaks stops no other: it is said, and run again the next time."""
    try:
        return one(job)
    except (OSError, subprocess.SubprocessError) as e:
        return {"key": job["key"], "verdict": None, "asks": [{"said": f"{type(e).__name__}: {e}"}]}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("jobs", type=Path)
    p.add_argument("--at-once", type=int, default=8)
    a = p.parse_args()
    jobs = json.loads(a.jobs.read_text(encoding="utf-8"))
    for n, job in enumerate(jobs, start=1):   # all of them before the first call, which costs money
        try:
            checked(job)
        except ValueError as e:
            raise SystemExit(f"job {n}: {e}. Nothing was asked") from None
    began, done = time.time(), 0
    with ThreadPoolExecutor(a.at_once) as pool:
        for r in pool.map(tried, jobs):
            done += 1
            v = r["verdict"]
            print(f"{done}/{len(jobs)} {r['key']}: " + (f"{v['tier']} {v['score']}" if v else f"no answer: {r['asks'][-1]['said'][:120]}"), flush=True)
    print(f"done in {time.time() - began:.0f} s")


if __name__ == "__main__":
    main()
