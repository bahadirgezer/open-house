#!/usr/bin/env python3
"""In the place of Claude Code where .github/workflows/linux.yml tries a run: it follows ROUTINE.md, and gives for the made-up homes the answers that the
judges gave in examples/results/. So all of a run is tried but the model.

It is put on the PATH as `claude`, and is started as deploy/run.py starts that one. What it does it says on stderr, and at the end, as Claude Code does, how it went."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

HOUSE = "uv run python -m house "
STEPS = 40


def house(command: str) -> str:
    done = subprocess.run(command.split(), capture_output=True, text=True)
    print(f"$ {command}\n{done.stdout}{done.stderr}", file=sys.stderr, flush=True)
    return done.stdout


def answer(what: str, home: str, stage: str, prompt: str) -> None:
    """The file that the agent named in the block would write."""
    if what != "judge":
        raise SystemExit(f"the stand-in knows no answer to: {what} {home}")
    [to] = re.findall(r"(?:Write your (?:answer|verdict) to|to) (out/judge/\S+\.json)", prompt)[-1:]
    if home == "screen":
        rows = Path(re.search(r"out/judge/\S+screen\.txt", prompt)[0]).read_text(encoding="utf-8").splitlines()
        said = [{"id": row.split(" | ")[0], "keep": True} for row in rows if row.startswith("p_")]
    else:
        asked = json.loads((Path(to).parent / "input.json").read_text(encoding="utf-8"))["home"]
        for kept in (json.loads(f.read_text(encoding="utf-8")) for f in sorted(Path("examples/results").glob("*.json"))):
            its = json.loads(kept["input"])["home"]
            if [its["street"], its["number"], its["box"]] == [asked["street"], asked["number"], asked["box"]]:
                [said] = [v.get("raw") or v["verdict"] for v in kept["verdicts"] if v["stage"] == stage]
                if stage == "final":      # what is kept of it is joined with the first judge's words already
                    said = {k: said[k] for k in json.loads(Path("schema/final.schema.json").read_text(encoding="utf-8"))["required"]}
                else:
                    said["facts"].setdefault("parking_kind", "unsaid")      # judges are asked this since the answers were kept
    Path(to).write_text(json.dumps(said, ensure_ascii=False), encoding="utf-8")
    print(f"written: {to}", file=sys.stderr, flush=True)


def main(words: list[str]) -> None:
    task = words[words.index("-p") + 1]
    if not task.startswith("Read ROUTINE.md in this folder and follow it exactly") or "--model" not in words:
        raise SystemExit(f"started in another way than a run is: {words}")
    house(HOUSE + ("start" if "leave --collect out" in task else "start --collect"))
    for _ in range(STEPS):
        said = house(HOUSE + "next")
        if re.search(r"^done", said, re.M):
            print(json.dumps({"type": "result", "is_error": False, "result": "done", "total_cost_usd": 0}))
            return
        if command := re.search(rf"^run: ({re.escape(HOUSE)}.+)$", said, re.M):
            house(command[1])
            continue
        blocks = re.findall(r"^(\w+) (\S+) (\S+)[^\n]*\n\s+agent:\s+(\S+)\n\s+prompt:\s+([^\n]+)", said, re.M)
        if not blocks:
            raise SystemExit("the stand-in does not follow what the run printed")
        for what, home, stage, _, prompt in blocks:
            answer(what, home, stage, prompt)
    raise SystemExit(f"the run did not end within {STEPS} steps")


if __name__ == "__main__":
    main(sys.argv[1:])
