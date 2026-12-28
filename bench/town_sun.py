"""Which neighbours can stand round the homes in Look? Run with build_town.py, never at the visitor's end."""

import json
import math
import subprocess
from array import array
from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace
from pathlib import Path

import httpx
import numpy as np
import shapely as geo

from bench import examples, places
from house.sun import maps, sums

# Compare the actual hours (each of the three parts of each month) at the advertised floor.
# A flat has windows and a balcony, a house also has its first floor. Test all sides, even those
# on which no room was named, and the hours with the trees bare as well.
COMPARE = """
import {sunKit} from './site/worker/lib/sun-kit.ts';
import {readFileSync} from 'node:fs';
const [before, after, floors] = JSON.parse(readFileSync(0,'utf8')), k = sunKit();
const year = k.year(Math.round(before.lat*10)/10, Math.round(before.lon*10)/10);
const hours = row => row.sides.map(s => [s,s.air,s.bare || s].map(sky =>
  floors.map(f => k.hours(k.skyOf(sky,f), year))));
process.exitCode = JSON.stringify(hours(before)) === JSON.stringify(hours(after)) ? 0 : 3;
"""


class Gable(places.Block):
    """The short end of the roof faces the street."""

    def at(self, u, v):
        if self.u0 <= u <= self.u1 and self.v0 <= v <= self.v1:
            return self.high + (self.ridge - self.high) * (1 - abs((2*u-self.u0-self.u1)/(self.u1-self.u0)))


def changed(t, water, start, gentle=False):
    """Where the water crosses the end of a row the houses stop at the bank. The rest stand as before."""
    out, changes = [], {}
    for i, b in enumerate(t.blocks):
        part = b
        if abs(b.u0+b.u1) / 2 >= start:
            if not gentle and water.intersects(geo.Polygon([t.on_map(u, v) for u in (b.u0, b.u1) for v in (b.v0, b.v1)]).convex_hull):
                changes[i] = None
                continue
            eaves = round(b.high + ((i*7 % 11)-5)*.11, 1)
            ridge = 0 if i % 7 == 0 else round((b.ridge if b.ridge > b.high else b.high + 2.2) + (i*3 % 9-4)*.1, 1)
            if gentle:
                # The eaves of these houses decide an hour. Keep the crest and move only the gutter.
                eaves = round(b.high - .1 * (i % 5 + 1), 1)
                ridge = max(b.high, b.ridge)
            part = replace(b, high=eaves, ridge=ridge)
            changes[i] = [eaves, ridge]
            if not gentle and i % 6 == 3 and ridge > eaves:
                part = Gable(**vars(part))
                changes[i].append(1)
        out.append(part)
    return out, changes


def pixels(item, west, north, cell):
    kind, g, value, _ = item
    x0, y0, x1, y1 = g.bounds
    r = 0
    if kind == "tree":
        r, value = value if isinstance(value, tuple) else (min(6, max(2, round(value / 3))), value)
    if x1+r < west or y0-r > north or x0-r > west+256*cell or y1+r < north-256*cell:
        return [], [], 0
    j, i = np.mgrid[max(0, int((north-y1-r)/cell)):min(256, math.ceil((north-y0+r)/cell)),
                    max(0, int((x0-r-west)/cell)):min(256, math.ceil((x1+r-west)/cell))]
    x, y = west + (i+.5)*cell, north - (j+.5)*cell
    if r:
        keep = (x-x0)**2 + (y-y0)**2 <= r*r
        return j[keep], i[keep], value
    keep = geo.contains_xy(g, x, y)
    if isinstance(value, tuple):
        top, drop, angle = value
    else:
        top, drop, angle = value//10000, value//100 % 100, math.radians(value % 100 * 2)
    a, b = math.cos(angle), math.sin(angle)
    axis = [a*u + b*v for u, v in g.exterior.coords]
    low, high = min(axis), max(axis)
    slope = abs(2*(x[keep]*a + y[keep]*b-low)/(high-low)-1)
    return j[keep], i[keep], np.rint(top - drop * slope)/10


class Neighbours(places.Town):
    """The same service as places.Town, with the extra outlines and the heights on both grids."""

    def __init__(self, home, nearby):
        super().__init__(home)
        self.nearby = nearby
        self.extra = {}
        self.base = {}

    def height(self, x, y):
        h = super().height(x, y)
        if self.pots:
            u, v = self.local(x, y)
            for a, b, top in self.pots:
                if abs(a - u) <= .65 and abs(b - v) <= .65:
                    return max(h, places.GROUND + top)
        return h

    def __call__(self, url, params, client=None, timeout=0):
        args = dict(params)
        if url != maps.HEIGHTS or args["COVERAGEID"] == maps.GROUND:
            result = super().__call__(url, params, client, timeout)
            if args.get("typeNames") not in {layers[1] for layers in maps.LAYERS.values()}:
                return result
            data = result.json()
            for k, (distance, (kind, g, *_)) in enumerate(self.nearby):
                if kind == "house" and k not in self.skip and distance <= 135:
                    data["features"].append({"id": f"town.{700000+k}", "geometry": geo.geometry.mapping(g), "properties": {}})
            return httpx.Response(200, json=data)
        cell = 2 if "SCALESIZE" in args else 1
        if cell not in self.base:
            result = super().__call__(url, params, client, timeout)
            self.base[cell] = np.array(maps.read_heights(result.content, 256)).reshape(256, 256)
        if cell not in self.extra:
            self.extra[cell] = [pixels(item, round(self.x)-128*cell, round(self.y)+128*cell, cell) for _, item in self.nearby]
        values = self.base[cell].copy()
        for k, (j, i, h) in enumerate(self.extra[cell]):
            if k not in self.skip:
                values[j, i] = np.maximum(values[j, i], places.GROUND + h)
        return httpx.Response(200, content=places._tiff(array("f", values.ravel()), 256))


def matches(t, home, before):
    ad = next(a for i, a in home.ads if i not in home.gone)
    flat = home.where["type"] == "apartment"
    floors = [ad.floor if ad.floor is not None else 1] if flat else [0, 1]
    row = sums.work_out(t.x, t.y, None, t, flat=flat, built=ad.build_year)
    code = subprocess.run(["node", "--input-type=module", "-e", COMPARE], cwd=Path(__file__).resolve().parents[1],
                          input=json.dumps([before, row, floors]), text=True).returncode
    if code not in (0, 3):
        raise RuntimeError("could not compare hours")
    return code == 0


def fit(home, nearby, water, before):
    t = Neighbours(home, nearby)

    def same(skip):
        t.skip = skip
        return matches(t, home, before)

    original = places.Town(home)
    for start, gentle in ((48, False), (72, False), (96, False), (120, False), (56, True), (100, True), (130, True), (140, True), (151, False)):
        t.blocks, changes = changed(original, water, start, gentle)
        # A chimney near the party wall. Include it in both scans before accepting a roof.
        t.pots = [(b.u0+1, (b.v0+b.v1)/2, max(b.high, b.ridge)+1.2) for i, b in enumerate(t.blocks)
                  if abs(b.u0+b.u1)/2 >= start and i % 5 == 2 and not gentle]
        t.base.clear()
        if hasattr(t, "_cells"):
            del t._cells
        if same(set(range(len(nearby)))):
            break
    else:
        raise ValueError(home.name)
    # A whole metre from the pin to the nearest wall or trunk. Find the first distance that works,
    # then put back groups that cast no shade on the home. Otherwise a single tower can empty a quarter.
    def within(d):
        return {i for i, (distance, _) in enumerate(nearby) if distance < d}

    low, high = -1, 370
    if same(set()):
        high = 0
    while low + 1 < high:
        mid = (low+high)//2
        if same(within(mid)):
            high = mid
        else:
            low = mid
    skip = within(high)
    print(t.street, "roofs from", start, "clear", high, len(skip), flush=True)
    if skip:
        def restore(group):
            nonlocal skip
            if same(skip - set(group)):
                skip.difference_update(group)
            elif len(group) > 1:
                mid = len(group) // 2
                restore(group[:mid])
                restore(group[mid:])

        # Travel round the compass. A group in the shade of the same building can usually go
        # back in one go. Split a group which makes a difference down to individual roofs.
        def direction(k):
            x, y = nearby[k][1][1].bounds[:2]
            return math.atan2(y-t.y, x-t.x)

        restore(sorted(skip, key=direction))
    print(t.street, "left out", len(skip), flush=True)
    return high, changes, skip, t.pots


def clear(towns, buildings, water, hunt):
    index = geo.STRtree([p for _, p, *_ in buildings])
    homes = {h.where["street"]: h for h in examples.homes().values()}
    saved = {row["property_id"]: row for row in hunt["sun"]}
    omit, streets = set(), {}
    jobs = []
    with ProcessPoolExecutor(max_workers=4) as pool:
        for town in towns:
            home = homes[town.street]
            pin = geo.Point(town.x, town.y)
            ids = sorted(index.query(pin, predicate="dwithin", distance=365))
            nearby = [(pin.distance(buildings[i][1]), buildings[i]) for i in ids]
            jobs.append((town, ids, pool.submit(fit, home, nearby, water, saved[home.id])))
        for town, ids, job in jobs:
            distance, changes, skip, pots = job.result()
            omit.update(ids[i] for i in skip)
            streets[town.street] = {"clear": distance, "roofs": changes, "pots": pots}
    kept = [item for k, item in enumerate(buildings) if k not in omit]
    check(streets, kept, saved)
    return streets, kept


def check(streets, kept, saved):
    """Do the sums once more over the combined result. Two streets can reach into each
    other's far scan, and the two flats at the same address each have their own reading."""
    homes = [h for h in examples.homes().values() if h.where["street"]]
    rows = {}
    for home in homes:
        t = Neighbours(home, [])
        plan = streets[t.street]
        t.pots, t.skip = plan["pots"], set()
        blocks = []
        for i, b in enumerate(t.blocks):
            change = plan["roofs"].get(i, [b.high, b.ridge])
            if change is not None:
                part = replace(b, high=change[0], ridge=change[1])
                blocks.append(Gable(**vars(part)) if len(change) > 2 else part)
        t.blocks = blocks
        rows[home.name] = t

    surroundings = list(kept)
    for t in {t.street: t for t in rows.values()}.values():
        def box(a, b, c, d):
            return geo.Polygon([t.on_map(u, v) for u, v in ((a, b), (a, d), (c, d), (c, b))])

        for b in t.blocks:
            top = max(b.high, b.ridge)
            angle = (math.pi if isinstance(b, Gable) else math.pi/2) - t.turn
            surroundings.append(("house", box(b.u0, b.v0, b.u1, b.v1), (10*top, 10*(top-b.high), angle), t.street))
        for u, v, top in t.pots:
            surroundings.append(("house", box(u-.65, v-.65, u+.65, v+.65), (10*top, 0, 0), t.street))
        for v, u, r, h in t.trees:
            surroundings.append(("tree", geo.Point(t.on_map(u, v)), (r, h), t.street))

    index = geo.STRtree([p for _, p, *_ in surroundings])
    for home in homes:
        t = rows[home.name]
        pin = geo.Point(t.x, t.y)
        for i in index.query(pin, predicate="dwithin", distance=365):
            item = surroundings[i]
            if item[3] != t.street:
                t.nearby.append((pin.distance(item[1]), item))
        if not matches(t, home, saved[home.id]):
            raise ValueError(f"{home.name}: the finished town changed the hours of sun")
