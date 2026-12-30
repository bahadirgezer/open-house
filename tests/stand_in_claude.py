"""A stand-in for the program `claude`: it answers about the homes that a file names, and writes down what it was asked. For tests/test_grade.py and the examples of docs/parts.md.

    put(folder, {"Bright flat": "**No, 12.** Too dear.", "Garage flat": {"fault": "busy"}, "Garden flat": {"wait": 5}, "": "**Maybe, 50.** For every other home."})

`folder` then goes first on the PATH, and asked(folder) gives each question with the command it came by."""

import json
import re
import sys
import time
import uuid
from pathlib import Path


def put(folder: Path, answers: dict) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "answers.json").write_text(json.dumps(answers), encoding="utf-8")
    (folder / "asked").mkdir(exist_ok=True)
    program = folder / "claude"
    program.write_text(f'#!/bin/sh\nexec "{sys.executable}" -I "{Path(__file__).resolve()}" "{folder}" "$@"\n', encoding="utf-8")
    program.chmod(0o755)
    return folder


def asked(folder: Path) -> list[dict]:
    return [json.loads(f.read_text(encoding="utf-8")) for f in sorted((folder / "asked").glob("*.json"))]


def main() -> None:
    folder, typed = Path(sys.argv[1]), sys.argv[2:]
    text = sys.stdin.buffer.read().decode("utf-8")
    home = re.search(r"<home>\n(.*?)\n", text)[1]
    written = folder / "asked" / f"{time.time_ns()}-{uuid.uuid4().hex}.new"
    written.write_text(json.dumps({"home": home, "typed": typed, "text": text, "cwd": sorted(p.name for p in Path.cwd().iterdir())}), encoding="utf-8")
    written.rename(written.with_suffix(".json"))        # a test that looks at that moment never finds half a file
    answers = json.loads((folder / "answers.json").read_text(encoding="utf-8"))
    its = answers.get(home, answers.get("", {"fault": "no such home"}))
    its = its if isinstance(its, dict) else {"words": its}
    time.sleep(its.get("wait", 0))
    if "raw" in its:
        sys.stdout.write(its["raw"])
        return
    said = {"is_error": "fault" in its, "result": its.get("fault") or its.get("words", ""), "total_cost_usd": its.get("dollars", 0.016), "usage": {"input_tokens": 2400, "output_tokens": 600}}
    sys.stdout.buffer.write(json.dumps(said, ensure_ascii=False).encode())


if __name__ == "__main__":
    main()
