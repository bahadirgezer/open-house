# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy>=2", "shapely>=2.1", "httpx", "pillow"]
# ///
"""uv run --script bench/build_town.py [--fetch] FOLDER

Choose a folder outside the repository. With --fetch and an empty folder, I ask overpass-api.de
six questions ten seconds apart, then geo.api.vlaanderen.be for 65 squares of heights a second
apart. I use the name House-Hunt-example/1.0 and keep the answers in raw/ and heights/ there.
I skip files I already have. Without --fetch I use only the saved files.
With or without --fetch I overwrite examples/look/town.json.

The town in Look. Keep the two small surveys in Belgian metres, including the roofs for the sun map.
Further out a street is a line and a town a patch. Join the pieces before simplifying either.
"""

import argparse
import base64
import collections
import itertools
import json
import math
import sys
import time
from pathlib import Path

import httpx
import numpy as np
import shapely as geo
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bench import examples, places, town_sun
from house.sun import maps
from house.sun.lambert import to_lambert

LOOK = examples.EXAMPLES / "look"
AREAS = {"a": ("51.000,4.455,51.055,4.562", 156000, 187500, 8, 7),
         "b": ("50.855,4.365,50.875,4.398", 150000, 172000, 2, 2)}
BUILDINGS = '[out:json][timeout:240];(way["building"](BOX);relation["building"]["type"="multipolygon"](BOX););out tags geom qt;'
REST = '[out:json][timeout:240];(way["highway"](BOX);way["railway"~"^(rail|platform)$"](BOX);way["waterway"~"^(river|canal|stream|ditch|dock)$"](BOX);way["natural"~"^(water|wood|grassland|scrub|tree_row)$"](BOX);relation["natural"="water"](BOX);way["landuse"](BOX);relation["landuse"](BOX);way["leisure"~"^(park|garden|pitch|playground|sports_centre|track|nature_reserve)$"](BOX);relation["leisure"~"^(park|nature_reserve)$"](BOX);way["amenity"~"^(school|hospital|parking|university|college)$"](BOX);node["railway"~"^(station|halt)$"](BOX);node["place"](BOX);node["natural"="tree"](BOX););out tags geom qt;'
WIDE = '[out:json][timeout:240];(way["highway"~"^(motorway|trunk|primary)$"](50.75,4.20,51.30,4.75);way["railway"="rail"]["usage"="main"](50.75,4.20,51.30,4.75);way["waterway"~"^(river|canal)$"](50.75,4.20,51.30,4.75);way["natural"="water"]["water"~"^(river|canal|lake|dock|harbour|basin)$"](50.75,4.20,51.30,4.75);relation["natural"="water"]["water"~"^(river|canal|lake|dock|harbour)$"](50.75,4.20,51.30,4.75);way["landuse"~"^(forest|residential|industrial)$"](if: length() > 1500)(50.75,4.20,51.30,4.75););out tags geom qt;'
BELGIUM = '[out:json][timeout:280];area["ISO3166-1"="BE"][admin_level=2]->.be;(way["highway"="motorway"](area.be);way["railway"="rail"]["usage"="main"]["service"!~"."](area.be);way["waterway"~"^(river|canal)$"]["name"](area.be););out tags geom qt;'


def fetch(folder):
    """One request at a time. A second run can finish an interrupted survey."""
    raw, scans = folder / "raw", folder / "heights"
    raw.mkdir(parents=True, exist_ok=True)
    scans.mkdir(exist_ok=True)
    questions = {f"{a}-{k}": query.replace("BOX", box) for a, (box, *_) in AREAS.items()
                 for k, query in (("buildings", BUILDINGS), ("rest", REST))}
    with httpx.Client(timeout=320, headers={"User-Agent": "House-Hunt-example/1.0"}) as client:
        for name, query in {**questions, "wide": WIDE, "belgium": BELGIUM}.items():
            file = raw / f"{name}.json"
            if not file.exists():
                time.sleep(10)
                r = client.post("https://overpass-api.de/api/interpreter", data={"data": query}).raise_for_status()
                if not r.json()["elements"] or "remark" in r.json():
                    raise ValueError(name)
                file.write_bytes(r.content)
        for key in AREAS:
            for file, x, y, cell in squares(scans, key):
                if file.exists():
                    continue
                params = [("SERVICE", "WCS"), ("VERSION", "2.0.1"), ("REQUEST", "GetCoverage"),
                          ("COVERAGEID", maps.SURFACE if cell == 1 else maps.GROUND), ("FORMAT", "image/tiff"),
                          ("SUBSET", f"x({x},{x+1000*cell})"), ("SUBSET", f"y({y},{y+1000*cell})")]
                if cell == 4:
                    params.append(("SCALESIZE", "x(1000),y(1000)"))
                time.sleep(1)
                data = maps.read_heights(client.get(maps.HEIGHTS, params=params).raise_for_status().content, 1000)
                np.clip(np.rint(np.array(data) * 10), -32768, 32767).astype("<i2").tofile(file)


def squares(folder, key):
    _, west, south, nx, ny = AREAS[key]
    for name, cell in (("ground", 4), ("surface", 1)):
        for i in range(0, nx, cell):
            for j in range(0, ny, cell):
                x, y = west + i * 1000, south + j * 1000
                yield folder / f"{name}-{key}-{x}-{y}-1000x{cell}.i16", x, y, cell


def scan(folder, key):
    """Decimetres over the ground, running east and north from the lower left."""
    _, w, s, nx, ny = AREAS[key]
    heights = np.zeros((ny * 1000, nx * 1000), dtype=np.int16)
    for file, x, y, cell in squares(folder / "heights", key):
        data = np.fromfile(file, "<i2").reshape(1000, 1000)[::-1]
        cut = heights[y-s:y-s+1000*cell, x-w:x-w+1000*cell]
        if cell == 4:
            cut[:] = data.repeat(4, 0).repeat(4, 1)[:cut.shape[0], :cut.shape[1]]
        else:
            cut[:] = np.where((data == -32768) | (cut == -32768), 0, np.clip(data - cut, 0, 1200))
    return heights, w, s


def ways(folder, name):
    data = json.loads((folder / "raw" / f"{name}.json").read_bytes())
    if data.get("remark"):
        raise ValueError(data["remark"])
    for item in data["elements"]:
        tags = item["tags"]
        if item["type"] == "node":
            if "place" in tags or "railway" in tags:
                yield tags, geo.Point(to_lambert(item["lat"], item["lon"]))
        elif points := item.get("geometry"):
            yield tags, geo.LineString([to_lambert(p["lat"], p["lon"]) for p in points])


# In drawing order within each family. Widths are whole metres. Only names of roads, stations and places survive.
ROADS = {"motorway": (9, 12), "trunk": (8, 10), "primary": (7, 9), "secondary": (6, 8), "tertiary": (5, 7),
         "residential": (4, 6), "unclassified": (4, 6), "living_street": (4, 5), "service": (3, 4), "pedestrian": (3, 5),
         "track": (2, 3), "cycleway": (2, 2), "path": (1, 1), "steps": (1, 1), "footway": (1, 2)}
LAND = {"residential": "built", "industrial": "works", "commercial": "works", "retail": "works", "forest": "wood",
        "meadow": "grass", "farmland": "field", "orchard": "field", "grass": "grass", "cemetery": "cemetery",
        "village_green": "park", "recreation_ground": "park", "allotments": "garden", "basin": "water"}
LEISURE = {"park": "park", "garden": "garden", "nature_reserve": "park", "pitch": "sports", "playground": "sports", "sports_centre": "sports"}
NATURE = {"grassland": "grass", "scrub": "wood", "wood": "wood", "water": "water"}


def feature(t, g, far):
    name = t.get("name:fr" if not far and g.bounds[1] < 180000 else "name:nl", t.get("name", "")).split(" - ")[0]
    rail, road = t.get("railway"), t.get("highway", "")
    if g.geom_type == "Point":
        if name and (rail in ("station", "halt") or t.get("place") in ("neighbourhood", "suburb", "village", "quarter", "hamlet")):
            return ("station" if rail else "place", g, 0, name)
        return
    if t.get("tunnel", "no") != "no" or t.get("covered") == "yes" or t.get("indoor") == "yes":
        return
    if g.is_closed and len(g.coords) >= 4:
        kind = NATURE.get(t.get("natural")) or LEISURE.get(t.get("leisure")) or LAND.get(t.get("landuse"))
        if t.get("amenity") == "parking" and t.get("parking") not in ("underground", "multi-storey"):
            kind = "parking"
        if t.get("area") == "yes" and road:
            kind = "plaza"
        if kind:
            return kind, geo.Polygon(g).buffer(0), 0, ""
    if rail == "rail":
        return "rail", g, 0, ""
    if "waterway" in t:
        return ("river" if t["waterway"] in ("river", "canal") else "stream"), g, 0, ""
    if road.removesuffix("_link") in ROADS:
        rank, width = ROADS[road.removesuffix("_link")]
        if road.endswith("_link"):
            rank, width = 5, 5
        if t.get("width", "").replace(".", "", 1).isdigit():
            width = max(1, min(25, round(float(t["width"]))))
        return str(rank), g, width, name if not far and (rank >= 4 or road == "pedestrian") else ""


def parts(g):
    if hasattr(g, "geoms"):
        for p in g.geoms:
            yield from parts(p)
    elif not g.is_empty:
        yield g


def joined(folder, name):
    """A way can stop at every crossing or change of paving. Join by name for the lettering too."""
    far = name in ("wide", "belgium")
    lines = collections.defaultdict(list)
    for t, g in ways(folder, name):
        if not (item := feature(t, g, far)):
            continue
        kind, shape, width, label = item
        if shape.geom_type == "LineString":
            lines[kind, width, label].append(shape)
        else:
            for p in parts(shape):
                yield kind, p, width, label
    for (kind, width, label), pieces in lines.items():
        for p in parts(geo.line_merge(geo.MultiLineString(pieces))):
            yield kind, p, width, label


def surveys(folder, towns):
    """An underpass where the railway crosses a row. The three streets on the Dijle cover it like a quay.
    On the other banks the houses stop short of the water. Keep bridge ends clear of buildings too."""
    plots = [geo.Polygon([t.on_map(u, v) for u, v in ((-150, b), (150, b), (150, f), (-150, f))])
             for t in towns for b, f in [(min(r.v0 for r in t.blocks) - 5, t.place["street"] + 23)]]
    all_plots = geo.union_all(plots)
    covers = geo.union_all([p for t, p in zip(towns, plots) if t.street in ("Wilgenveerstraat", "Sint-Goriksvest", "Nieuwe Beemdstraat")])
    data, roads, water = [], [], []
    for key in AREAS:
        for kind, g, width, name in joined(folder, key + "-rest"):
            line = g.geom_type == "LineString"
            if not line and g.area and g.area < 24:
                continue
            g = g.simplify(0.65 if line else 1)
            if kind in ("river", "water"):
                if kind == "river":
                    for part in parts(g.intersection(all_plots)):
                        data.append(("culvert", part, 0, ""))
                g = g.difference(covers)
                if kind == "water":
                    water.append(g)
            elif line or kind in ("parking", "plaza", "sports"):
                if kind == "rail":
                    for part in parts(g.intersection(all_plots)):
                        data.append(("tunnel", part, 0, ""))
                g = g.difference(all_plots)
            for p in parts(g):
                if line and p.length < 1:
                    continue
                if kind in ("3", "4", "5", "6", "7"):
                    roads.append((p, name))
                data.append((kind, p, width, name))
    # Here OpenStreetMap gives the routes on foot across the square, but no closed way
    # for the paving. Its outermost crossings trace the edges of the Grote Markt.
    market = [g for k, g, _, name in data if name == "Grote Markt" and k in ("3", "4")]
    if market:
        paving = geo.union_all(market).convex_hull.buffer(3, quad_segs=1)
        data = [item for item in data if not (item[0] == "3" and item[3] == "Grote Markt")]
        data.extend([("plaza", paving, 0, ""), ("square", paving.centroid, 0, "Grote Markt")])
    joins = []
    for t in towns:
        ends = []
        for u in (-150, 150):
            start = geo.Point(t.on_map(u, t.place["street"] / 2))
            choices = []
            for road, name in roads:
                if not road.dwithin(start, 145):
                    continue
                end = road.interpolate(road.project(start))
                along, _ = t.local(end.x, end.y)
                if along * u < 0 or abs(along) < 144 and start.distance(end) > 85:
                    continue
                choices.append((start.distance(end) + (0 if name else 8) + (6 if abs(along) < 144 else 0), end, name))
            if choices:
                _, end, name = min(choices, key=lambda a: a[0])
                # When the next street ends at the garden wall, go around the last house.
                along, away = t.local(end.x, end.y)
                via = [t.on_map(u, away)] if abs(along) < 144 else []
                link = geo.LineString([start, *via, end])
                joins.append(link.buffer(4))
                data.append(("4", link, 6, ""))
                ends.append((name, round(link.length)))
            else:
                ends.append(None)
        print(t.street, ends, flush=True)
    return data, geo.union_all([all_plots, *joins]), geo.union_all(water)


def edge(wide):
    """Continue the roads and woods off the edge of the two detailed surveys."""
    boxes = []
    for box, *_ in AREAS.values():
        a, b, c, d = map(float, box.split(","))
        boxes.append(geo.Polygon([to_lambert(x, y) for x, y in ((a, b), (a, d), (c, d), (c, b))]))
    rim = geo.union_all(boxes).buffer(4000).difference(geo.union_all(boxes))
    for k, g, _, _ in wide:
        if not g.intersects(rim):
            continue
        for p in parts(g.intersection(rim).simplify(3)):
            if (not g.area and p.length > 10) or p.area > 500:
                yield k, p, {"9": 12, "8": 10, "7": 9}.get(k, 0), ""


def overview(wide):
    for k, g, *_ in wide:
        if not g.area and g.length > 300 or g.area > 150000:
            for p in parts(g.simplify(75, preserve_topology=False)):
                yield k, p, 0, ""


def roof(g, scan, mask):
    """Use the 92nd percentile inside the walls. Test both axes of the enclosing rectangle for a high centre
    and two lower eaves. Store the direction across the roof in steps of two degrees."""
    a, w, s = scan
    x0, y0, x1, y1 = g.bounds
    mask.polygon([(x-w, y-s) for x, y in g.exterior.coords], fill=1)
    i, j = max(0, int(x0)-w), max(0, int(y0)-s)
    h = a[j:max(0, math.ceil(y1)-s), i:max(0, math.ceil(x1)-w)]
    y, x = np.indices(h.shape)
    x, y = x + w + i + .5, y + s + j + .5
    ok = geo.contains_xy(g, x, y) & (h > 14)
    z = h[ok]
    if len(z) < 6:
        return 0
    z = z.astype(float)
    high = int(np.partition(z, int(.92 * len(z)))[int(.92 * len(z))])
    drop = angle = 0
    if high > 40 and len(z) >= 18 and np.std(z) > 4:
        box = list(g.oriented_envelope.exterior.coords)
        for (u, v), (r, q) in zip(box[:2], box[1:3]):
            dx, dy = r-u, q-v
            f = ((x[ok]-u)*dx + (y[ok]-v)*dy) / (dx*dx + dy*dy)
            bands = [z[f < .25], z[abs(f-.5) < .17], z[f > .75]]
            if min(map(len, bands)) < 3:
                continue
            left, middle, right = map(np.median, bands)
            fall = round(min(high * .55, (middle - max(left, right)) * 1.5))
            if fall > max(10, drop):
                drop, angle = min(99, fall), round(math.degrees(math.atan2(dy, dx))/2) % 90
    return high * 10000 + drop * 100 + angle


def buildings(folder, key, cut):
    scan_data = scan(folder, key)
    a, w, s = scan_data
    image = Image.new("L", a.shape[::-1])
    mask = ImageDraw.Draw(image)
    geo.prepare(cut)
    for t, g in ways(folder, key + "-buildings"):
        if not g.is_closed or len(g.coords) < 4:
            continue
        g = geo.Polygon(g)
        if g.area < 12:
            continue
        g = geo.set_precision(g.buffer(0).simplify(.24), .25)
        for p in parts(g):
            if p.area < 12:
                continue
            value = roof(p, scan_data, mask)
            if cut.intersects(p):
                continue
            if not value:
                levels = t.get("building:levels", "")
                value = (min(500, 30 * int(levels)) if levels.isdigit() else 75 if p.area > 50 else 30) * 10000
            yield "house", p, value, ""
    # No tree on a building, including one cleared for a new street. Keep one crown per patch,
    # with enough high returns around the top to rule out wires, walls and single noisy cells.
    a[np.asarray(image) > 0] = 0
    step = 20
    h = a.reshape(a.shape[0]//step, step, -1, step).transpose(0, 2, 1, 3).reshape(-1, step*step)
    for k in np.flatnonzero((h > 40).sum(axis=1) > 24):
        row, col = divmod(int(k), a.shape[1]//step)
        dy, dx = divmod(int(h[k].argmax()), step)
        x, y = col*step+dx, row*step+dy
        patch = a[max(0, y-4):y+5, max(0, x-4):x+5]
        high = min(32, round(int(a[y, x])/10))
        if high <= 4 or (patch > high*4).sum() < 23 or a[y, x] > 355:
            continue
        point = geo.Point(w+x, s+y)
        if not cut.dwithin(point, 5):
            yield "tree", point, high, ""


def small(items, country):
    for k, g, _, name in items:
        if g.area:
            if g.area < (22000 if k == "water" else 60000):
                continue
        elif g.length < (180 if country else 40):
            continue
        for p in parts(g.simplify(120 if country else 22, preserve_topology=False)):
            yield k, p, 0, ""


def number(out, n):
    while n >= 128:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)


def cells(items, step, unit):
    """The index holds the full bounds, so that a feature crossing several cells is only stored once.
    Within each kind, visit nearby starts together. Signed differences, including between features.
    Houses and trees are in cells of their own so the street map need not read them at town scale."""
    groups = collections.defaultdict(list)
    for k, g, value, name in items:
        if g.is_empty:
            continue
        ring = g.geom_type == "Polygon"
        xy = list(g.exterior.coords)[:-1] if ring else list(g.coords)
        x, y = xy[0]
        groups[math.floor(x/step), math.floor(y/step)].append((k, xy, value, name))
    result = []
    for group in groups.values():
        out = bytearray()
        px = py = 0
        west = south = math.inf
        east = north = -math.inf
        for kind, pieces in itertools.groupby(sorted(group, key=lambda a: (a[0], int(a[1][0][1]/48), a[1][0][0])), key=lambda a: a[0]):
            rows = list(pieces)
            number(out, KINDS.index(kind))
            number(out, len(rows))
            for _, xy, value, name in rows:
                if kind == "house":
                    high, pitch = divmod(value, 10000)
                    number(out, high*2 + bool(pitch))
                    if pitch:
                        number(out, pitch)
                elif kind == "tree":
                    number(out, value)
                elif kind.isdigit() or name:
                    number(out, value)
                    # Keep directions separate when joining roads, but leave them off the map.
                    raw = b"" if "<->" in name else name.encode()
                    number(out, len(raw))
                    out += raw
                if kind not in ("tree", "station", "place", "square"):
                    number(out, len(xy))
                for x, y in xy:
                    west, south, east, north = min(west, x), min(south, y), max(east, x), max(north, y)
                    x, y = round(x/unit), round(y/unit)
                    for d in (x-px, y-py):
                        number(out, (d << 1) ^ (d >> 31))
                    px, py = x, y
        result.append([math.floor(west-unit), math.floor(south-unit), math.ceil(east+unit), math.ceil(north+unit),
                       base64.b64encode(out).decode()])
    print(len(result), "cells,", sum(len(row[-1]) for row in result), "bytes")
    return {"metres": unit, "cells": result}


def borders():
    """Each postcode boundary once. Arcs belonging to only one postcode form the national outline."""
    topo = json.loads((LOOK.parents[1] / "site/postcodes/belgium-postcodes.topo.json").read_bytes())
    sx, sy = topo["transform"]["scale"]
    tx, ty = topo["transform"]["translate"]
    counts = collections.Counter()
    for area in topo["objects"]["postcodes"]["geometries"]:
        for polygon in ([area["arcs"]] if area["type"] == "Polygon" else area["arcs"]):
            for ring in polygon:
                counts.update(i if i >= 0 else ~i for i in ring)
    edges = []
    for i, arc in enumerate(topo["arcs"]):
        points = []
        x = y = 0
        for dx, dy in arc:
            x, y = x+dx, y+dy
            points.append(to_lambert(y*sy+ty, x*sx+tx))
        line = geo.LineString(points)
        if counts[i] == 1:
            edges.append(line)
        else:
            yield "border", line.simplify(155), 0, ""
    for p in geo.polygonize(edges).geoms:
        if p.area > 1e6:
            yield "land", p.simplify(200), 0, ""


def blocks(houses):
    """Where the houses are too small to see separately, draw the shape of the rows."""
    for p in parts(geo.union_all([g.buffer(3, quad_segs=1) for k, g, *_ in houses if k == "house"])):
        if p.area > 380:
            for g in parts(p.buffer(-2, quad_segs=1).simplify(3)):
                if g.area > 180:
                    yield "block", g, 0, ""


def district(data):
    for k, g, v, name in data:
        if k in ("1", "2", "stream", "parking", "garden") or 0 < g.area < 450:
            continue
        yield k, g.simplify(3), v, name if k in ("place", "station", "square") or k in ("6", "7", "8") else ""


KINDS = "land border block culvert tunnel 1 2 3 4 5 6 7 8 9 rail river stream water built works wood park field garden grass sports cemetery parking plaza station place house tree square".split()


def write(streets, buildings, data, wide, country, date):
    wide, country, edges = list(wide), list(country), list(borders())
    data = [*data, *edge(wide)]
    # Below zoom 8 it costs more to unpack the postcode boundaries than to draw the country.
    outline = [item for item in edges + country if item[0] == "land" or item[0] != "border" and item[1].length > 700]
    result = {"source": "© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright",
              "heights": "Digitaal Vlaanderen, Digitaal Hoogtemodel Vlaanderen II, Modellicentie voor gratis hergebruik 1.0",
              "fetched": date, "grid": "EPSG:31370", "kinds": KINDS, "streets": streets,
              "houses": cells((p for p in buildings if p[0] == "house"), 512, .25),
              "trees": cells((p for p in buildings if p[0] == "tree"), 512, 1),
              "town": cells(data, 512, .5),
              "district": cells(district(data), 1024, 1),
              "blocks": cells(blocks(buildings), 1024, 1),
              "borders": cells(edges, 16000, 25),
              "outline": cells(small(outline, True), 50000, 100),
              "region": cells(small(wide, False), 5000, 8),
              "overview": cells(overview(wide), 10000, 25),
              "country": cells(small(country, True), 25000, 50)}
    text = "{\n" + ",\n".join(json.dumps(k) + ":" + json.dumps(v, ensure_ascii=False, separators=(",", ":")) for k, v in result.items()) + "\n}\n"
    print(len(text.encode()), "bytes")
    if len(text.encode()) > 3_000_000:
        raise ValueError("the town no longer fits")
    (LOOK / "town.json").write_text(text, encoding="utf-8")


def build(folder):
    towns = list({h.where["street"]: places.Town(h) for h in examples.homes().values() if h.where["street"]}.values())
    data, cut, water = surveys(folder, towns)
    houses = [item for key in AREAS for item in buildings(folder, key, cut)]
    streets, kept = town_sun.clear(towns, houses, water, json.loads((LOOK / "hunt.json").read_text()))
    # Keep a covered crossing wherever moving a roof off the bank would change the sun.
    covered = []
    for t in towns:
        for i, b in enumerate(t.blocks):
            if streets[t.street]["roofs"].get(i, True) is not None:
                p = geo.Polygon([t.on_map(u, v) for u, v in ((b.u0, b.v0), (b.u1, b.v0), (b.u1, b.v1), (b.u0, b.v1))])
                if p.dwithin(water, 2):
                    covered.append(p.buffer(3))
    if covered:
        quay = geo.union_all(covered)
        data = [(k, part, v, name) for k, g, v, name in data
                for part in parts(g.difference(quay) if k in ("river", "water") else g)]
    date = json.loads((folder / "raw/a-rest.json").read_bytes())["osm3s"]["timestamp_osm_base"][:10]
    write(streets, kept, data, joined(folder, "wide"), joined(folder, "belgium"), date)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    if args.fetch:
        fetch(args.folder)
    build(args.folder)
