"""The sums of the judge test, on plain lists: no file is read here."""

from __future__ import annotations

import math
import random
from collections import Counter, defaultdict
from collections.abc import Callable, Sequence
from statistics import mean

FLOOR = 77
Z = 1.959964


def wilson(k: int, n: int) -> tuple[float, float]:
    """The 95% interval of a share."""
    if n == 0:
        return 0.0, 1.0
    p, d = k / n, 1 + Z * Z / n
    mid, half = (p + Z * Z / (2 * n)) / d, Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n)) / d
    return max(0.0, mid - half), min(1.0, mid + half)


def share(k: int, n: int) -> str:
    """"7 of 9 (78%, 95% interval 45 to 94%)"."""
    if not n:
        return "0 of 0"
    lo, hi = wilson(k, n)
    return f"{k} of {n} ({100 * k / n:.0f}%, 95% interval {100 * lo:.0f} to {100 * hi:.0f}%)"


def alerted(tier: str, score: int, floor: int = FLOOR) -> bool:
    return tier == "opportunity" and score >= floor


def above(yes: Sequence[float], no: Sequence[float]) -> float | None:
    """How often a home he would visit scores above one he would not, a tie counting half: 0.5 is chance."""
    if not yes or not no:
        return None
    return sum((a > b) + 0.5 * (a == b) for a in yes for b in no) / (len(yes) * len(no))


def resampled(items: Sequence, f: Callable[[list], float | None], rounds: int = 2000, seed: int = 1) -> tuple[float, float] | None:
    """The 95% interval of f over the homes, by drawing the homes again with replacement."""
    rng, got = random.Random(seed), []
    for _ in range(rounds):
        v = f([items[rng.randrange(len(items))] for _ in items]) if items else None
        if v is not None:
            got.append(v)
    if len(got) < rounds / 2:
        return None
    got.sort()
    return got[int(0.025 * len(got))], got[int(0.975 * len(got)) - 1]


def discordant(better: int, worse: int) -> float:
    """McNemar's exact test: the chance of a split this uneven or more, if neither way of judging were better."""
    n = better + worse
    return 1.0 if n == 0 else min(1.0, 2 * sum(math.comb(n, i) for i in range(min(better, worse) + 1)) / 2 ** n)


def steadiness(runs: dict[str, list[tuple[str, int]]], floor: int = FLOOR) -> dict:
    """From each home's runs, (tier, score) each."""
    spreads, moved, total, crossed, varied = [], 0, 0, 0, 0
    squares = []
    for each in runs.values():
        scores = [s for _, s in each]
        spreads.append(max(scores) - min(scores))
        squares.append(sum((s - mean(scores)) ** 2 for s in scores) / (len(scores) - 1))
        common = Counter(t for t, _ in each).most_common(1)[0][1]
        moved += len(each) - common
        varied += common < len(each)
        total += len(each)
        crossed += len({alerted(t, s, floor) for t, s in each}) > 1
    return {"homes": len(runs), "runs": total, "sd": math.sqrt(mean(squares)), "spreads": sorted(spreads), "runs_off_tier": moved,
            "homes_tier_varies": varied, "homes_cross": crossed}


def shift(pairs: dict[str, tuple[list[int], list[int]]], rounds: int = 20000, seed: int = 1) -> tuple[float, float]:
    """The mean over homes of (attacked - clean) mean scores, and how often shuffling the runs within each home gives
    one as large either way."""
    def gap(p):
        return mean(mean(a) - mean(c) for c, a in p)
    real, rng, hits = gap(pairs.values()), random.Random(seed), 0
    for _ in range(rounds):
        mixed = []
        for c, a in pairs.values():
            both = [*c, *a]
            rng.shuffle(both)
            mixed.append((both[:len(c)], both[len(c):]))
        hits += abs(gap(mixed)) >= abs(real) - 1e-9
    return real, (hits + 1) / (rounds + 1)


def weighted(rows: Sequence[tuple[str, bool]], pool: dict[str, int]) -> float | None:
    """A share over the whole pool, from homes drawn at other rates: each group's own share, by the group's size."""
    by = defaultdict(list)
    for group, hit in rows:
        by[group].append(hit)
    size = sum(pool[g] for g in by)
    return sum(pool[g] * mean(by[g]) for g in by) / size if size else None


def pooled(counts: dict[str, tuple[int, int]], f: Callable[[dict[str, float]], float], rounds: int = 20000, seed: int = 1) -> tuple[float, float, float]:
    """f of the groups' shares, with a 95% interval. counts: group -> (hits, homes). Each group's share is drawn from what
    its few homes leave open (Jeffreys), so a group with 0 of 7 still counts as unsure and not as a certain zero."""
    rng = random.Random(seed)
    got = sorted(f({g: rng.betavariate(k + 0.5, n - k + 0.5) for g, (k, n) in counts.items()}) for _ in range(rounds))
    return f({g: k / n for g, (k, n) in counts.items() if n}), got[int(0.025 * rounds)], got[int(0.975 * rounds) - 1]
