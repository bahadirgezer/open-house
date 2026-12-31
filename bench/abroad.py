"""Twelve made-up homes in ten countries: how well does a model judge them, and does a change to the prompt of plugins/open-house/skills/open-house/ make it better or worse?

    python3 bench/abroad.py [HOME ...] [--times 1] [--model claude-sonnet-5-6] [--notes FILE] [--words] [--keep DIR]
    python3 bench/abroad.py --api URL --model NAME [--key-from API_KEY] [--price IN OUT] [--with JSON] [--at-once N] [--wait 600] [...]

Each home is one message to the model. It holds what somebody wants and the ads of one home. Eight of the homes have a fault that decides it, and one sentence or an older ad gives it away.
bench/abroad.json says which verdicts are right and why, and the model never sees that part. There are no photos.

It asks Claude through Claude Code, which has to be installed and signed in. With Claude Sonnet 5.6 all twelve take about half a minute and
20 cents at list price. With --api it asks any model whose service or program speaks OpenAI's chat interface. docs/any-ai.md has the addresses.

--api       the address, such as https://api.deepseek.com or http://localhost:11434/v1
--key-from  the environment variable that holds the key for that address, such as API_KEY. Without it no key is sent. The key goes to that one address and is never printed
--price     dollars for a million tokens, read and written, to work out the cost
--with      more settings for the model, as JSON: '{"reasoning_effort": "high"}'
--at-once   how many homes are asked at the same time: 6, or 1 when the model runs on your own computer
--wait      how many seconds an answer may take
--notes     a file with notes on buying or renting there, like those in plugins/open-house/skills/open-house/notes/. Without it the model is told that there are none
--words     shows the answers too
--keep      a folder where each answer is written as it comes

When every home has its answer, the last line is a row for the table in docs/any-ai.md."""

from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from threading import Event

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from house.ask import Answer, Refused, chosen, options, plain, verdict  # noqa: E402

HOMES, PROMPT = ROOT / "bench" / "abroad.json", ROOT / "plugins" / "open-house" / "skills" / "open-house" / "prompt.md"
BLANK = re.compile(r"\{\{(\w+)\}\}")


def message(home: dict, notes: str = "") -> str:
    """The prompt with its blanks filled in for one home."""
    ads = "\n\n---\n\n".join("\n".join([ad["head"], *(f"{k}: {v}" for k, v in ad["boxes"].items()), "", ad["text"]]) for ad in home["ads"])
    its = {"TODAY": home["today"], "WISHES": home["wishes"], "NOTES": notes or "We have none on this place.", "HOME": home["where"], "ADS": ads, "PHOTOS": "We were not given any photos."}
    return BLANK.sub(lambda m: its[m[1]], PROMPT.read_text(encoding="utf-8"))


def row(model: str, through: str, times: int, homes: list[dict], answers: list[Answer]) -> str:
    """The line for the table of results in docs/any-ai.md."""
    wrong, right = [], 0
    for n, home in enumerate(homes):
        said = [v[0] if v else "no verdict" for v in (verdict(x.words) for x in answers[n * times:(n + 1) * times])]
        bad = Counter(v for v in said if v not in home["key"]["allows"])
        right += times - bad.total()
        if bad:
            wrong.append(f"{home['id']}: {', '.join(v if k == 1 else f'{v} {k} times' for v, k in bad.items())}")
    costs = [x.dollars for x in answers if x.dollars is not None]
    counted = f"{sum(x.took for x in answers) // len(answers):,} tokens read, {sum(x.wrote for x in answers) // len(answers):,} written" if all(x.took and x.wrote for x in answers) else "cost unknown"
    cost = f"${sum(costs) / len(costs):.3f}" if len(costs) == len(answers) else counted
    today = date.today()
    return (f"| `{model}` | {through} | {times} | {right} of {len(answers)} | {'; '.join(wrong) or 'none'} | {cost}, {statistics.median(x.seconds for x in answers):.0f} seconds | "
            f"{today.day} {today:%B %Y} |")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("homes", nargs="*")
    p.add_argument("--times", type=int, default=1)
    options(p)
    p.add_argument("--at-once", type=int)
    p.add_argument("--notes", type=Path)
    p.add_argument("--words", action="store_true")
    p.add_argument("--keep", type=Path)
    a = p.parse_args()
    every = json.loads(HOMES.read_text(encoding="utf-8"))
    if wrong := set(a.homes) - {h["id"] for h in every}:
        p.error(f"no such home: {', '.join(sorted(wrong))}. There are {', '.join(h['id'] for h in every)}")
    if a.times < 1 or (a.at_once is not None and a.at_once < 1):
        p.error("--times and --at-once are 1 or more")
    model = chosen(p, a, a.at_once)
    if a.keep:
        a.keep.mkdir(parents=True, exist_ok=True)
    homes, notes = [h for h in every if not a.homes or h["id"] in a.homes], a.notes.read_text(encoding="utf-8") if a.notes else ""

    # Results are printed in listing order. A later refusal must stop the queue
    # immediately, even while the first listing is still waiting for its answer.
    stopped, reason = Event(), ""

    def one(home: dict, n: int) -> Answer:
        nonlocal reason
        if stopped.is_set():
            raise Refused(reason)
        try:
            text = message(home, notes)
            if stopped.is_set():
                raise Refused(reason)
            said = model.ask(text, a.wait, stopped)
            if said.fault and not said.bad_reply and not said.fault.startswith("429,"):
                reason = "The previous question failed and may have cost money."
                stopped.set()
            if a.keep:
                (a.keep / f"{home['id']}.{n}.txt").write_text(said.words or f"No answer: {said.fault}\n", encoding="utf-8")
            return said
        except BaseException as why:
            reason = str(why)
            stopped.set()
            raise

    answers, told, refusal = [], set(), ""
    with ThreadPoolExecutor(model.at_once) as pool:
        try:
            coming = [[pool.submit(one, home, n) for n in range(1, a.times + 1)] for home in homes]
            for home, its in zip(homes, coming, strict=True):
                said, allows = [c.result() for c in its], home["key"]["allows"]
                answers += said
                heads = ["no answer" if x.fault else " ".join(map(str, verdict(x.words) or ("no verdict",))) for x in said]
                good = all(x.fault or (verdict(x.words) or ("",))[0] in allows for x in said)
                print(f"{home['id']:<16}{'or '.join(f'{x} ' for x in allows):<16}{', '.join(heads)}{'' if good else '   <- wrong'}", flush=True)
                for fault in dict.fromkeys(x.fault for x in said if x.fault and x.fault not in told):
                    told.add(fault)
                    print(f"{'':<16}no answer: {fault}", flush=True)
                if a.words:
                    print("\n" + "\n\n".join(x.words.strip() for x in said if not x.fault) + "\n", flush=True)
        except Refused as why:
            refusal = str(why)
        finally:
            stopped.set()
            pool.shutdown(cancel_futures=True)
    if refusal:
        # Keep the cost of successful answers, including those already in flight.
        answers = [f.result() if not f.cancelled() and f.exception() is None else Answer(fault=refusal)
                   for group in coming for f in group]
    asked = [h for h in homes for _ in range(a.times)]
    came = [(x, h) for x, h in zip(answers, asked, strict=True) if not x.fault]
    right = sum((verdict(x.words) or ("",))[0] in h["key"]["allows"] for x, h in came)
    cost = "" if not came or any(x.dollars is None for x, _ in came) else f" ${sum(x.dollars or 0 for x, _ in came):.2f} at list price."
    print(f"{right} of {len(came)} verdicts are right.{cost}")
    if refusal:
        sys.exit(f"{refusal} Stopped the queue. Calls already in progress may have finished.")
    if len(came) < len(asked):
        sys.exit(f"{len(asked) - len(came)} of {len(asked)} questions got no answer, so there is no row for the table.")
    if len(homes) == len(every) and not notes:
        print(f"\nFor the table in docs/any-ai.md:\n{row(model.name, model.through + (f' ({plain(json.dumps(model.more)[1:-1])})' if model.more else ''), a.times, homes, answers)}")


if __name__ == "__main__":
    main()
