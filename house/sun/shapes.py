"""What the sums of the sun are worked out on: outlines of buildings and streets, and grids of heights. Where they come from, house/sun/maps.py knows."""

from __future__ import annotations

import math
from array import array
from dataclasses import dataclass, field

NO_DATA = -100.0           # below this a height is none

Ring = list                # [(x, y), …] in metres, x to the east and y to the north, not closed


@dataclass
class Outline:
    """One building, or one stretch of street: its outer ring and the holes in it."""
    id: str
    ring: Ring
    holes: list = field(default_factory=list)
    outbuilding: bool = False
    since: int | None = None        # the year its outline was surveyed, where the map says (Flanders)


class Grid:
    """Heights on a square grid: `n` by `n` cells of `cell` metres, the first at the north-west corner (west, north)."""

    def __init__(self, west: float, north: float, n: int, cell: float, values: array):
        self.west, self.north, self.n, self.cell, self.values = west, north, n, cell, values

    def at(self, x: float, y: float) -> float | None:
        """The height of the cell a point is in; None outside the grid, and where the scan has nothing."""
        i, j = int((x - self.west) // self.cell), int((self.north - y) // self.cell)
        if not (0 <= i < self.n and 0 <= j < self.n):
            return None
        v = self.values[j * self.n + i]
        return v if v > NO_DATA else None

    def smooth(self, x: float, y: float) -> float | None:
        """The height at a point between the four cells round it: for the ground, whose cells are 4 m."""
        a, b = (x - self.west) / self.cell - 0.5, (self.north - y) / self.cell - 0.5
        i, j = min(max(math.floor(a), 0), self.n - 2), min(max(math.floor(b), 0), self.n - 2)
        f, g = min(max(a - i, 0.0), 1.0), min(max(b - j, 0.0), 1.0)
        v = self.values
        k = j * self.n + i
        four = ((v[k], (1 - f) * (1 - g)), (v[k + 1], f * (1 - g)), (v[k + self.n], (1 - f) * g), (v[k + self.n + 1], f * g))
        share = sum(w for h, w in four if h > NO_DATA)
        return sum(h * w for h, w in four if h > NO_DATA) / share if share > 0.2 else None
