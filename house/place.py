"""`python -m house place`: what a home's address hides, looked up once and stored on the site.

For every home with coordinates: the cadastral plot under it, road noise at the front and in the
garden, and whether the plot or the street floods from rain. All of it comes from public Flemish
and Brussels services. The site keeps the answers; nothing is asked when a page is viewed.

What is stored is only what a service said, with the point it was said of (`read_lat`, `read_lon`:
the home's coordinates when it was looked up) and the region whose maps cover that point (`region`:
`be-vl`, `be-bru`, or null for neither):

- a service that does not answer, or answers with an error in words ("LayerNotDefined"), leaves its
  fact null and its reason in `error`: never 0, never "none", and a `*_source` is set only for a
  service that was read;
- `noise_source` is set only when every point that was asked about answered. It is what tells the
  site that a null band means "the map has no contour here": with the front or the garden not
  answering, noise as a whole was not read, and the site says so;
- "the map has no value here" (no noise contour, no flood cell, no parcel) is an answer, and is
  stored as one: null noise with no error, flood class 0, no plot;
- Brussels has a noise map and no flood map, so flood stays null there with no error;
- a point outside Flanders and Brussels is not asked about at all: its row says `region` null,
  which is an answer and not an error, and it is not looked up again until the home moves;
- a home with no house number is placed to its street (`precision` `street`): the portal hid the
  address, so its pin is blurred and whatever lies under it is a neighbour's or the road's.
  Nothing is asked at such a point;
- an apartment has no garden point: the garden rule sees only the parcel's shape, and the yard
  behind a block is not the flat's garden;
- Brussels' loudest band is assumed, not read, to arrive with no upper end (its legend ends in
  "> 75"; only quieter bands were ever seen in an answer): a band from 75 with no `db_high` is
  stored as the open top band, `Lden75`. Any other band without an end is an error;
- a value is read from the one field that carries it, and an answer in any other shape is an
  error, not a guess; a plot's outline that is not a closed ring of sane size is dropped.

A home is looked up again when it stands more than 5 m from where its place was read, or when its
precision would now be another (its house number became known). A house that a later listing
calls an apartment is not: the site's pages leave an apartment's garden out, whatever its row
holds (lib/place.ts), so there is nothing to ask. A look that fails never takes away what a
complete look of the same point, with the same precision, stored: that is the site's rule
(lib/place.ts), and the tool says so when it happens instead of pointing at `--again`.

A home whose stored coordinates are on no globe (a latitude beyond 90, a longitude beyond 180) is
left out and named: the site refuses such a row. A row the site refuses all the same is sent
again as a failed look: what was read is dropped, and the site's reason is its error. So it is
stored like any look that failed, and asked again only with `--again`, never on every run. Only
when the site refuses that too (a home it no longer has) is the home left out of its batch and
named. Either way the rest of the batch and every batch after it are sent: one row never loses
the others. A refusal that names no row of the batch stops the tool, as before: then it is not
one row that is wrong.

These are other people's public services: one request at a time, one home after the other with a
pause between them, under our own name, with a timeout. In the run, each service's connection is
kept for the next request (run.services), and a request on which no answer came back at all is
made once more on a new one (fetch.once_more). There too, a service that gave three homes in a row
no answer, or an error, is not asked again in that run (`Watch`): only what needs it goes without.

By hand the run is of kind `mac`, like dedupe's: a pass in which no source reports. In the
scheduled run it is the step `place --run` (house/upkeep.py), in that run's own lease: it picks
homes with `sort_out` and sends each batch with `store`, as this command does.
"""

from __future__ import annotations

import html
import json
import math
import re
import sys
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Callable

import httpx

from house.fetch import USER_AGENT, once_more
from house.site import CONNECTION_ERROR, REFUSED, SERVER_ERROR

FLANDERS, BRUSSELS = "be-vl", "be-bru"         # a region as the site's wire names it; neither is None

PARCELS = "https://geo.api.vlaanderen.be/Adpf/wfs"
NOISE = "https://www.mercator.vlaanderen.be/raadpleegdienstenmercatorpubliek/ows"
NOISE_AGGLO = "hh:hh_agglo_weg_lden_2021_c"       # every road inside an agglomeration; the band is in `category`
NOISE_ROADS = "hh:hh_weg_aan_lden_2021_c"         # major roads everywhere; the band is in `categorie`
# The same map, moved: it was `bruenvi_noise_road_lden_16` at wms.environnement.brussels/be_wms, which holds no noise layer
# any more. The new server has 2021's too, `noise_road_lden_21`, whose two ends are named db_lo and db_hi.
NOISE_BRUSSELS_AT = "https://ows.environnement.brussels/noise"
NOISE_BRUSSELS = "noise_road_lden_16"
FLOOD = "https://inspirepub.waterinfo.be/arcgis/rest/services/watertoets/watertoets_pluviaal/MapServer/identify"

PARCEL_SOURCE = "Digitaal Vlaanderen, Adpf (administratieve percelen)"
NOISE_SOURCE = "Departement Omgeving, strategische geluidsbelastingskaart 2021, wegverkeer agglomeraties, Lden"
NOISE_SOURCE_ROADS = ("Departement Omgeving, strategische geluidsbelastingskaart 2021, "
                      "wegverkeer agglomeraties en belangrijke wegen, Lden")
NOISE_SOURCE_BRUSSELS = "Bruxelles Environnement, bruit routier Lden 2016"
FLOOD_SOURCE = "VMM, overstromingsgevoelige gebieden pluviaal 2023"

# Each service by the address it is asked at: what a line calls it, and the region whose homes need it.
NAMES = {PARCELS: "the plot map", NOISE: "Flanders' noise map", NOISE_BRUSSELS_AT: "Brussels' noise map", FLOOD: "the flood map"}
SERVICES = {FLANDERS: frozenset({PARCELS, NOISE, FLOOD}), BRUSSELS: frozenset({NOISE_BRUSSELS_AT}), None: frozenset()}

# The five bands both Flemish maps have, quietest first. The open top band has a name on each map
# (LdenGreaterThan75 for the agglomerations, LdenVanaf75 for the major roads) and one on the site's wire: Lden75.
BANDS = ("Lden5559", "Lden6064", "Lden6569", "Lden7074", "Lden75")
TOP_BAND = {"LdenGreaterThan75": "Lden75", "LdenVanaf75": "Lden75"}
BRUSSELS_TOP_FROM = 75          # dB: where the legend of Brussels' map says its last band begins ("> 75")
CAPAKEY = re.compile(r"\d{5}[A-Z]\d{4}/\d{2}[A-Z_]\d{3}")     # 12345A0003/00C000
FLOOD_CLASSES = (1, 2, 3)       # B, C, D: small chance under climate change, small chance, medium chance

TIMEOUT = 30                    # seconds one service gets to answer
PAUSE = 1.0                     # seconds between two homes
GARDEN_FROM_M = 12              # a plot whose far corner is further than this runs back from the house
GARDEN_BELOW_M2 = 2000          # and a plot this large is a block, not a garden
GARDEN_AT = 0.66                # of the way from the home to that corner
SHRINK_M = 1.5                  # so a flood cell that only touches the street edge does not count
STREET_M = 20                   # the street in front: a square this far each way
RING_POINTS = 400               # the most the site stores for one outline
RING_M2 = (1, 1_000_000)        # smaller is a sliver, larger is no building plot

# What a look reads: all null for a point no map covers, and for a home placed to its street only.
FACTS = ("parcel_capakey", "parcel_ring", "parcel_m2", "parcel_source", "garden_lat", "garden_lon",
         "noise_front", "noise_garden", "noise_source", "flood_plot", "flood_near", "flood_source")
# A `places` row without its home and its time: where it was read, whose maps cover it, how exactly, the facts.
ROW = ("read_lat", "read_lon", "region", "precision", *FACTS, "error")
SAME_POINT_M = 5                # nearer than this, two positions of a home are one point: a portal's rounding, not a move

PLACES_A_BATCH = 5              # a batch may hold 50 rows; five keeps what is done safe as it goes
LEASE_MINUTES = 20              # five homes whose seven requests all time out take under 18
WAITS = (2, 5)                  # seconds before sending a batch again when no answer came back


class NoAnswer(Exception):
    """The service did not answer: a timeout, a dead line, an HTTP error, something that is not JSON."""


class Declined(Exception):
    """The service answered, and its answer is an error in words: a layer it no longer has, a question it
    cannot take. Its text is what the service said (`_words`)."""


class Unexpected(Exception):
    """The service answered in a shape other than the one it was seen to answer in."""


# ------------------------------------------------------------ geometry

R = 6378137                     # Web Mercator's sphere
M_LAT = 110574                  # metres in a degree of latitude here
M_LON = 111320                  # and in a degree of longitude at the equator


def mercator(lat: float, lon: float) -> tuple[float, float]:
    return math.radians(lon) * R, R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def _metres(lat: float, lon: float, lat0: float, lon0: float) -> tuple[float, float]:
    """East and north of (lat0, lon0), in metres: flat, which is true enough over one plot."""
    return (lon - lon0) * M_LON * math.cos(math.radians(lat0)), (lat - lat0) * M_LAT


def _number(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _whole(x) -> bool:
    return isinstance(x, int) and not isinstance(x, bool)


def area_m2(ring: list) -> float:
    """The area inside a ring of [lat, lon] points."""
    lat0, lon0 = ring[0]
    p = [_metres(lat, lon, lat0, lon0) for lat, lon in ring]
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2


def sane_ring(ring) -> bool:
    """A closed ring of [lat, lon] numbers, of no more points than the site stores, round a plausible area."""
    if not isinstance(ring, list) or not 4 <= len(ring) <= RING_POINTS:
        return False
    if not all(isinstance(p, list) and len(p) == 2 and _number(p[0]) and _number(p[1]) for p in ring):
        return False
    return ring[0] == ring[-1] and RING_M2[0] <= area_m2(ring) <= RING_M2[1]


def _inside(lat: float, lon: float, ring: list) -> bool:
    inside = False
    for (a, b), (c, d) in zip(ring, ring[1:] + ring[:1]):
        if (a > lat) != (c > lat) and lon < b + (lat - a) * (d - b) / (c - a):
            inside = not inside
    return inside


def _on_edge(lat: float, lon: float, ring: list, within_m: float = 1.0) -> bool:
    for a, b in zip(ring, ring[1:] + ring[:1]):
        (ax, ay), (bx, by) = _metres(*a, lat, lon), _metres(*b, lat, lon)
        dx, dy = bx - ax, by - ay
        t = max(0.0, min(1.0, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) if dx or dy else 0.0
        if math.hypot(ax + t * dx, ay + t * dy) <= within_m:
            return True
    return False


def garden_point(lat: float, lon: float, ring: list, m2: float) -> tuple[float, float] | None:
    """Where the garden is, for a plot that runs back from the house: 66 % of the way from the home to
    the plot's farthest corner. None for a plot with no corner further than 12 m (an apartment's footprint)
    or of 2,000 m² and more (a whole block)."""
    def away(p):
        return math.hypot(*_metres(p[0], p[1], lat, lon))
    far = max(ring, key=away)
    if away(far) <= GARDEN_FROM_M or m2 >= GARDEN_BELOW_M2:
        return None
    return round(lat + (far[0] - lat) * GARDEN_AT, 7), round(lon + (far[1] - lon) * GARDEN_AT, 7)


def shrink(ring: list, by_m: float = SHRINK_M) -> list:
    """The ring with every corner moved 1.5 m toward the middle of its corners (never past it)."""
    corners = ring[:-1]
    lat0, lon0 = sum(p[0] for p in corners) / len(corners), sum(p[1] for p in corners) / len(corners)
    out = []
    for lat, lon in ring:
        d = math.hypot(*_metres(lat, lon, lat0, lon0))
        keep = max(0.0, (d - by_m) / d) if d else 0.0
        out.append([lat0 + (lat - lat0) * keep, lon0 + (lon - lon0) * keep])
    return out


def square(lat: float, lon: float, half_m: float = STREET_M) -> list:
    """A square of 40 m round a point: the street in front."""
    dlat, dlon = half_m / M_LAT, half_m / (M_LON * math.cos(math.radians(lat)))
    return [[lat - dlat, lon - dlon], [lat - dlat, lon + dlon], [lat + dlat, lon + dlon], [lat + dlat, lon - dlon],
            [lat - dlat, lon - dlon]]


@lru_cache(maxsize=1)
def _outlines() -> dict:
    """The Flemish Region's outline as Digitaal Vlaanderen publishes it, and the hole in it that is the
    Brussels-Capital Region; simplified to 5 m (house/regions.json says from what, and when)."""
    return json.loads(Path(__file__).with_name("regions.json").read_text(encoding="utf-8"))


def region(lat, lon) -> str | None:
    """"be-vl" (the Flemish Region), "be-bru" (the Brussels-Capital Region), or None for anywhere else
    (Wallonia, abroad, a point that is no point). Within 5 m of a border the outline cannot tell the two
    sides apart."""
    if not _number(lat) or not _number(lon):
        return None
    outlines = _outlines()
    if _inside(lat, lon, outlines["brussels"]):
        return BRUSSELS
    for part in outlines["flanders"]:
        if _inside(lat, lon, part["outer"]) and not any(_inside(lat, lon, hole) for hole in part["holes"]):
            return FLANDERS
    return None


# ------------------------------------------------------------ the requests: (url, params, post)

def parcel_request(lat: float, lon: float) -> tuple[str, dict, bool]:
    """The parcel under a point. The point is lat lon: that is EPSG:4326's order under its urn name."""
    point = ('<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2">'
             '<fes:Intersects><fes:ValueReference>SHAPE</fes:ValueReference>'
             f'<gml:Point srsName="urn:ogc:def:crs:EPSG::4326"><gml:pos>{lat} {lon}</gml:pos></gml:Point>'
             '</fes:Intersects></fes:Filter>')
    return PARCELS, {"SERVICE": "WFS", "VERSION": "2.0.0", "REQUEST": "GetFeature", "TYPENAMES": "Adpf:Adpf",
                     "outputFormat": "application/json", "SRSNAME": "EPSG:4326", "FILTER": point}, False


def noise_request(lat: float, lon: float, layer: str) -> tuple[str, dict, bool]:
    """What a noise map holds at a point: the middle pixel of a 4 m box round it."""
    x, y = mercator(lat, lon)
    params = {"SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetFeatureInfo", "LAYERS": layer, "QUERY_LAYERS": layer,
              "STYLES": "", "CRS": "EPSG:3857", "BBOX": f"{x - 2},{y - 2},{x + 2},{y + 2}", "WIDTH": 5, "HEIGHT": 5,
              "I": 2, "J": 2, "INFO_FORMAT": "application/json"}
    if layer == NOISE_BRUSSELS:
        return NOISE_BRUSSELS_AT, params, False
    return NOISE, {**params, "FEATURE_COUNT": 10}, False


def flood_request(ring: list) -> tuple[str, dict, bool]:
    """The flood cells a ring of [lat, lon] points touches."""
    points = [list(mercator(lat, lon)) for lat, lon in ring]
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return FLOOD, {"geometry": json.dumps({"rings": [points], "spatialReference": {"wkid": 3857}}),
                   "geometryType": "esriGeometryPolygon", "sr": 3857, "layers": "all", "tolerance": 0,
                   "mapExtent": f"{min(xs) - 50},{min(ys) - 50},{max(xs) + 50},{max(ys) + 50}",
                   "imageDisplay": "400,400,96", "returnGeometry": "false", "f": "json"}, True


SAID = 100                      # characters kept of a service's error in words


def _words(text: str) -> str:
    """What a service said in an answer that is an error: its code and its text, without the markup, at most
    SAID characters. Every number with a decimal point is left out: a service may repeat the point it was
    asked about, and the run's line, which quotes this, names no home."""
    code = re.search(r"""\b(?:exceptionCode|code)=["']([^"']+)""", text)
    said = html.unescape(re.sub(r"<[^>]*>", " ", re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", text)))
    said = " ".join(re.sub(r"\d+\.\d+", "…", said).split())
    return (f"{code[1]}: {said}" if code and said else said or (code[1] if code else ""))[:SAID]


def ask(url: str, params: dict, post: bool = False, transport: httpx.BaseTransport | None = None, timeout: float = TIMEOUT,
        client: httpx.Client | None = None):
    """One request, as ourselves: on `client`, whose connection the run keeps (run.services), else on
    a connection of its own. Made once more when no answer came back at all (fetch.once_more). The
    JSON that came back; else Declined with what the service said, when it answered with an error in
    words, or NoAnswer with the reason no answer came."""
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}

    def send(c: httpx.Client) -> httpx.Response:
        return once_more(lambda: (c.post(url, data=params, headers=headers, timeout=timeout) if post
                                  else c.get(url, params=params, headers=headers, timeout=timeout)))
    try:
        if client is not None:
            r = send(client)
        else:
            with httpx.Client(headers=headers, timeout=timeout, transport=transport) as own:
                r = send(own)
    except httpx.ConnectTimeout:
        raise NoAnswer(f"no connection in {timeout:g} s") from None
    except httpx.TimeoutException:
        raise NoAnswer(f"no answer in {timeout:g} s") from None
    except httpx.HTTPError as e:
        raise NoAnswer(f"{type(e).__name__}: {e}"[:200]) from None
    # A map server's own report of an error comes with HTTP 200 from one and 400 from another.
    if r.status_code != 200 and "Exception" not in r.text:
        raise NoAnswer(f"HTTP {r.status_code}")
    try:
        if r.status_code == 200:
            return r.json()
    except ValueError:
        pass
    said = "" if r.text.lstrip()[:1] in ("{", "[") else _words(r.text)      # JSON cut short says nothing
    if said:
        raise Declined(said)
    raise NoAnswer("the answer is not JSON" if r.status_code == 200 else f"HTTP {r.status_code}")


# ------------------------------------------------------------ reading the answers

def _features(answer) -> list:
    if not isinstance(answer, dict) or not isinstance(answer.get("features"), list):
        raise Unexpected("no list of features in it")
    return answer["features"]


def _properties(feature) -> dict:
    if not isinstance(feature, dict) or not isinstance(feature.get("properties"), dict):
        raise Unexpected("a feature with no properties")
    return feature["properties"]


def read_parcel(answer, lat: float, lon: float) -> dict | None:
    """The parcel the cadastre gave for a point: `capakey` and `ring` ([lat, lon], 7 decimals), or None
    when it has no parcel there. It is taken only when it is round the point that was asked about; its
    ring is None when it is not a closed ring of sane size."""
    features = _features(answer)
    for feature in features:
        capakey = _properties(feature).get("CAPAKEY")
        geometry = feature.get("geometry")
        if not isinstance(capakey, str) or not CAPAKEY.fullmatch(capakey):
            raise Unexpected(f"a parcel with no CAPAKEY that is one: {capakey!r}"[:120])
        if not isinstance(geometry, dict) or geometry.get("type") != "MultiPolygon" or not isinstance(geometry.get("coordinates"), list):
            raise Unexpected("a parcel whose geometry is not a MultiPolygon")
        for polygon in geometry["coordinates"]:
            outer = polygon[0] if isinstance(polygon, list) and polygon else None
            if (not isinstance(outer, list) or len(outer) < 3
                    or not all(isinstance(p, list) and len(p) == 2 and _number(p[0]) and _number(p[1]) for p in outer)):
                raise Unexpected("a parcel whose outline is not a list of lon, lat points")
            ring = [[round(y, 7), round(x, 7)] for x, y in outer]
            if _inside(lat, lon, ring) or _on_edge(lat, lon, ring):
                return {"capakey": capakey, "ring": ring if sane_ring(ring) else None}
    if features:
        raise Unexpected("the parcel in it is not round the point asked about")
    return None


def read_noise(answer, field: str = "category") -> str | None:
    """The loudest band a Flemish noise map has at the point, or None when it has no contour there:
    under 55 dB, or outside what the map covers; the map does not say which."""
    loudest = None
    for feature in _features(answer):
        band = _properties(feature).get(field)
        band = TOP_BAND.get(band, band) if isinstance(band, str) else band
        if band not in BANDS:
            raise Unexpected(f"no band this map is known to have in `{field}`: {band!r}"[:120])
        if loudest is None or BANDS.index(band) > BANDS.index(loudest):
            loudest = band
    return loudest


def read_noise_brussels(answer) -> str | None:
    """The loudest band Brussels' noise map has at the point, written from its two ends (0 to 40 is
    Lden0040), or None when the map has no value there: it has such points, it seems inside buildings.

    The map's last band has no upper end on its legend ("> 75"). How the service sends that band was
    never read: it is ASSUMED to come as `db_low` 75 with `db_high` null or left out, and is then the
    open top band, Lden75, which the site words "75 dB or more". A band without an upper end that
    starts anywhere else is not a band this map is known to have."""
    loudest = None
    for feature in _features(answer):
        p = _properties(feature)
        low, high = p.get("db_low"), p.get("db_high")
        top = _whole(low) and low == BRUSSELS_TOP_FROM and high is None
        if not top and not (_whole(low) and _whole(high) and 0 <= low < high <= 99):
            raise Unexpected(f"no band in db_low and db_high: {low!r}, {high!r}"[:120])
        if loudest is None or low > loudest[0]:
            loudest = (low, high)
    if loudest is None:
        return None
    return f"Lden{loudest[0]:02d}" if loudest[1] is None else f"Lden{loudest[0]:02d}{loudest[1]:02d}"


def read_flood(answer) -> int:
    """The worst flood class among the cells that were touched: 1, 2 or 3, and 0 when none was."""
    if not isinstance(answer, dict) or not isinstance(answer.get("results"), list):
        said = answer.get("error") if isinstance(answer, dict) else None
        if isinstance(said, dict) and said.get("message"):
            raise Declined(_words(str(said["message"])))        # this service sends its errors as JSON, with HTTP 200
        raise Unexpected("no list of results in it")
    worst = 0
    for result in answer["results"]:
        attributes = result.get("attributes") if isinstance(result, dict) else None
        if not isinstance(attributes, dict) or result.get("layerId") != 0:
            raise Unexpected("a result that is not from the pluvial layer")
        code = attributes.get("gridcode")       # the service writes it as text: "2"
        code = int(code) if isinstance(code, str) and code in ("1", "2", "3") else code
        if not (_whole(code) and code in FLOOD_CLASSES):
            raise Unexpected(f"no flood class in gridcode: {attributes.get('gridcode')!r}"[:120])
        worst = max(worst, code)
    return worst


# ------------------------------------------------------------ one home

_SILENT = object()      # asked, and no usable answer came: not the same as None, "no value here"


class Watch:
    """How each service does over the homes of one run. One that gave `limit` homes in a row no answer, or an
    error in words, is out: no home after them asks it. A home that never needed it says nothing of it."""

    def __init__(self, limit: int):
        self.limit = limit
        self.missed: Counter = Counter()    # service -> homes in a row
        self.why: dict[str, str] = {}       # service -> how the last of them failed

    def out(self) -> dict[str, str]:
        return {service: self.why[service] for service, n in self.missed.items() if n >= self.limit}

    def saw(self, asked: set[str], failed: dict[str, str]) -> None:
        """One home is done: the services it asked, and how those that failed it did."""
        for service in asked:
            self.missed[service] = self.missed[service] + 1 if service in failed else 0
        self.why.update(failed)


def look_up(lat: float, lon: float, get: Callable | None = None, *, numbered: bool = True, apartment: bool = False,
            watch: Watch | None = None) -> dict:
    """Everything the services say about one point, as the site's `places` row without its home and
    its time. `get(url, params, post)` makes every request; it returns the JSON or raises NoAnswer.
    `numbered`: the home has a house number; without one the point is its street's, and nothing is
    asked at it. `apartment`: no garden point is made, and none is asked about. `watch`: a service that
    is out by it is not asked, and it is told how the others did."""
    get = get or ask
    row = dict.fromkeys(ROW)
    where = region(lat, lon)
    row["read_lat"], row["read_lon"], row["region"] = lat, lon, where
    row["precision"] = "exact" if numbered else "street"
    if not numbered:            # the pin is blurred to the street: what lies under it is not this home's
        return row
    errors: list[str] = []
    out = watch.out() if watch else {}
    asked: set[str] = set()
    failed: dict[str, str] = {}

    def read(what: str, request: tuple, reader: Callable):
        service = request[0]
        if service in out:
            errors.append(f"{what}: not asked, {NAMES[service]} {out[service]}")
            return _SILENT
        asked.add(service)
        try:
            return reader(get(*request))
        except NoAnswer as e:
            failed[service] = f"did not answer ({e})"
            errors.append(f"{what}: no answer ({e})")
        except Declined as e:
            failed[service] = f'said "{e}"'
            errors.append(f"{what}: the service said: {e}")
        except Unexpected as e:
            errors.append(f"{what}: an answer that cannot be read ({e})")
        return _SILENT

    if where == BRUSSELS:       # its own noise map; the Flemish cadastre and flood map stop at its border
        front = read("noise at the front", noise_request(lat, lon, NOISE_BRUSSELS), read_noise_brussels)
        if front is not _SILENT:
            row["noise_front"], row["noise_source"] = front, NOISE_SOURCE_BRUSSELS
    elif where == FLANDERS:
        ring = None
        parcel = read("the plot", parcel_request(lat, lon), lambda answer: read_parcel(answer, lat, lon))
        if parcel is not _SILENT:
            row["parcel_source"] = PARCEL_SOURCE
        if parcel is not _SILENT and parcel is not None:
            row["parcel_capakey"], ring = parcel["capakey"], parcel["ring"]
        if ring:
            row["parcel_ring"], row["parcel_m2"] = ring, round(area_m2(ring))
            if not apartment:   # the yard behind a block is not a flat's garden
                row["garden_lat"], row["garden_lon"] = garden_point(lat, lon, ring, row["parcel_m2"]) or (None, None)

        maps: set[str] = set()      # the noise maps that answered
        back = None                 # the garden: not asked about unless there is a garden point

        def noise(what: str, at_lat: float, at_lon: float, and_roads: bool):
            band = read(what, noise_request(at_lat, at_lon, NOISE_AGGLO), read_noise)
            if band is not _SILENT:
                maps.add(NOISE_AGGLO)
            if band is None and and_roads:      # outside the agglomerations only major roads are mapped
                band = read(what, noise_request(at_lat, at_lon, NOISE_ROADS), lambda answer: read_noise(answer, "categorie"))
                if band is not _SILENT:
                    maps.add(NOISE_ROADS)
            return band

        front = noise("noise at the front", lat, lon, and_roads=True)
        if front is not _SILENT:
            row["noise_front"] = front
        if row["garden_lat"] is not None:
            # a front with a band on the agglomeration map is inside one, and so is its garden
            back = noise("noise in the garden", row["garden_lat"], row["garden_lon"], and_roads=NOISE_ROADS in maps or front is _SILENT)
            if back is not _SILENT:
                row["noise_garden"] = back
        # Noise was read only when every point asked about answered. With one of them silent, a null
        # band would be taken for "no contour here", which nobody said: the bands that did answer are
        # kept on the row, and the map is not named.
        if front is not _SILENT and back is not _SILENT:
            row["noise_source"] = NOISE_SOURCE_ROADS if NOISE_ROADS in maps else NOISE_SOURCE

        if ring and area_m2(shrink(ring)) >= RING_M2[0]:        # a plot too small to shrink has no inside to read
            plot = read("flood on the plot", flood_request(shrink(ring)), read_flood)
            if plot is not _SILENT:
                row["flood_plot"], row["flood_source"] = plot, FLOOD_SOURCE
        near = read("flood in the street", flood_request(square(lat, lon)), read_flood)
        if near is not _SILENT:
            row["flood_near"], row["flood_source"] = near, FLOOD_SOURCE

    if watch:
        watch.saw(asked, failed)
    row["error"] = "; ".join(errors)[:500] or None
    return row


# ------------------------------------------------------------ the command

WHERE = {FLANDERS: "Flanders", BRUSSELS: "Brussels", None: "outside Flanders and Brussels, nothing to ask"}


def _send(ctx, call):
    """Send, and send again when no answer came back: a batch sent twice lands once, and an
    answer that was lost says nothing about the batch."""
    for wait in (*WAITS, None):
        a = call()
        if a.outcome not in (CONNECTION_ERROR, SERVER_ERROR) or wait is None:
            return a
        ctx.sleep(wait)


def _found(row: dict) -> str:
    """One line on what a look found, in the row's own values."""
    where = row["region"]
    if where is None:
        return "outside Flanders and Brussels: nothing asked"
    if row["precision"] != "exact":
        return "no house number: placed to its street, nothing read at the point"
    said = []
    if where == FLANDERS:
        if row["parcel_ring"]:
            said.append(f"plot {row['parcel_capakey']}, {row['parcel_m2']} m²")
        elif row["parcel_capakey"]:
            said.append(f"plot {row['parcel_capakey']}, its outline not kept")
        elif row["parcel_source"]:
            said.append("no plot at this point")
    if row["noise_source"]:
        said.append(f"noise front {row['noise_front'] or 'no value'}"
                    + (f", garden {row['noise_garden'] or 'no value'}" if row["garden_lat"] is not None else ""))
    if where == BRUSSELS:
        said.append("no flood map for Brussels")
    elif row["flood_source"]:
        said.append("flood " + ", ".join(f"{name} {row[k]}" for name, k in (("plot", "flood_plot"), ("street", "flood_near"))
                                         if row[k] is not None))
    if row["error"]:
        said.append(f"NOT READ: {row['error']}")
    return "; ".join(said)


def _precision(r: dict) -> str:
    """How exactly a home is placed: to the home when it has a house number, else to its street."""
    return "exact" if r["has_number"] else "street"


def _on_the_globe(lat, lon) -> bool:
    """Whether two numbers are a latitude and a longitude at all. The site refuses a row read anywhere else."""
    return _number(lat) and _number(lon) and abs(lat) <= 90 and abs(lon) <= 180


def _stale(r: dict) -> str | None:
    """Why a home that has a place must be looked up again, or None: it stands somewhere else than
    where the place was read, or it would now be placed more, or less, exactly. Not because it is
    called an apartment now: the site shows no garden for one, and nothing else changes."""
    if not _number(r.get("read_lat")) or not _number(r.get("read_lon")):
        return "its place does not say where it was read"
    off = math.hypot(*_metres(r["lat"], r["lon"], r["read_lat"], r["read_lon"]))
    if off > SAME_POINT_M:
        return f"it now stands {off:.0f} m from where it was read"
    if r.get("precision") != _precision(r):
        return "its house number is now known" if r["has_number"] else "it no longer has a house number"
    return None


def _kept_by_the_site(r: dict) -> bool:
    """Whether the site would keep this home's stored place if the look about to be made failed: it has
    one with no error, read within 5 m of where the home stands, with the precision it has now (the
    site's rule: lib/place.ts). A failed look of such a home is not stored, and `--again` will not find it."""
    if r.get("looked_up_at") is None or r.get("error") or not _number(r.get("read_lat")) or not _number(r.get("read_lon")):
        return False
    off = math.hypot(*_metres(r["lat"], r["lon"], r["read_lat"], r["read_lon"]))
    return off <= SAME_POINT_M and r.get("precision") == _precision(r)


def _plan(r: dict) -> str:
    """What `--apply` will do with a home, said before it is done: where it will be asked about, or
    that nothing will be asked. A home with no house number gets a row that places it to its street."""
    where = region(r["lat"], r["lon"])
    if where is not None and not r["has_number"]:
        return "no house number, so nothing is asked: stored as placed to its street"
    return WHERE[where]


_NAMED = re.compile(r"place (\d+)(?: \(([^)]*)\))?: (.+)", re.S)


def _refused_row(a, batch: list[dict]) -> tuple[int, str] | None:
    """The row of `batch` that a refusal names, as (where it is in the batch, the site's reason), or
    None when it names none. The site names a refused place by its position, from 1, and its home:
    beside the position for a field it will not take (lib/place.ts: `place 2 (p_x): "field" why`), in
    the reason for a home it no longer has (store.ts: `place 2: p_x was merged into p_y; use that id`,
    `place 2: unknown property p_x`). Both must be what was sent: a refusal of anything else is not
    one row's, and is not answered by leaving a row out."""
    m = _NAMED.fullmatch(a.detail or "") if a.outcome == REFUSED and a.status == 400 else None
    if not m or not 1 <= int(m[1]) <= len(batch):
        return None
    home = batch[int(m[1]) - 1]["property_id"]
    named = m[2] == home if m[2] is not None else re.search(rf"(?<![\w-]){re.escape(home)}(?![\w-])", m[3]) is not None
    return (int(m[1]) - 1, m[3]) if named else None


@dataclass
class Sorted:
    """The site's `places` rows, sorted out: the homes that can be looked up (coordinates on the
    globe), those whose coordinates are on no globe, how many rows are no home with coordinates at
    all, and of the homes: never looked up, to look up again (`stale`: why, by home), and those
    whose last look left an error."""
    homes: list
    off_globe: list
    not_homes: int
    never: list
    moved: list
    stale: dict
    failed: list


def sort_out(data: list) -> Sorted:
    # A row must say whether the home has a house number: without that, how exactly it is placed would be a guess.
    rows_ = sorted((r for r in data if isinstance(r, dict) and r.get("property_id") and _number(r.get("lat")) and _number(r.get("lon"))
                    and isinstance(r.get("has_number"), bool)), key=lambda r: r["property_id"])
    # Coordinates that are on no globe are a reader's mistake, stored before the site refused them. A row read at
    # such a point is refused by the site, and its whole batch with it: left out here, it stops no other home.
    homes = [r for r in rows_ if _on_the_globe(r["lat"], r["lon"])]
    off_it = [r for r in rows_ if not _on_the_globe(r["lat"], r["lon"])]
    never = [r for r in homes if r.get("looked_up_at") is None]
    stale = {r["property_id"]: why for r in homes if r.get("looked_up_at") is not None and (why := _stale(r))}
    moved = [r for r in homes if r["property_id"] in stale]
    failed = [r for r in homes if r.get("looked_up_at") is not None and r["property_id"] not in stale and r.get("error")]
    return Sorted(homes, off_it, len(data) - len(rows_), never, moved, stale, failed)


def row_of(ctx, r: dict, get: Callable | None, watch: Watch | None = None) -> dict:
    """One home looked up now, as the `places` row the site stores."""
    return {"property_id": r["property_id"], "looked_up_at": ctx.now(),
            **look_up(r["lat"], r["lon"], get, numbered=r["has_number"], apartment=r.get("type") == "apartment", watch=watch)}


def needs(r: dict) -> frozenset[str]:
    """The services that looking a home up may ask: none without a house number, or outside Flanders and Brussels."""
    return SERVICES[region(r["lat"], r["lon"])] if r["has_number"] else frozenset()


_LACKS = {"the plot": {PARCELS}, "noise": {NOISE, NOISE_BRUSSELS_AT}, "flood": {FLOOD}}


def lacks(r: dict) -> frozenset[str]:
    """The services a home whose last look failed still has nothing of, by the error look_up wrote; all it
    needs when the error names none (the site refused what was read, and kept nothing of it)."""
    named = re.findall(r"(?:^|; )(the plot|noise|flood)\b", r.get("error") or "")
    return (needs(r) & frozenset().union(*(_LACKS[what] for what in named))) or needs(r)


def asks(r: dict) -> bool:
    """Whether looking a home up asks any service."""
    return bool(needs(r))


def store(ctx, run: dict, batch: list[dict], unread_by_site: list, refused: list, say: Callable | None = None):
    """One batch of rows to the site under `run`. A row the site refuses is sent again as a failed
    look, with the site's reason as its error; a failed look the site refuses too is left out and
    named in `refused`; the rest of the batch is sent either way. Each try turns one row into a
    failed look or leaves one out, at most twice a row, so this ends. The last answer, or None when
    every row of the batch was left out. `batch` is left as it was stored."""
    say = say or ctx.say
    a = None
    while batch:
        a = _send(ctx, lambda: ctx.site.ingest({"run": run, "places": batch}))
        named = None if a.ok else _refused_row(a, batch)
        if named is None:
            return a
        at, reason = named
        pid = batch[at]["property_id"]
        if pid in unread_by_site:
            unread_by_site.remove(pid)
            say(f"place: the site refused {pid}, and it was left out: {reason}")
            refused.append(batch.pop(at)["property_id"])
        else:
            unread_by_site.append(pid)
            batch[at] = {**batch[at], **dict.fromkeys(FACTS), "error": f"the site refused what was read: {reason}"[:500]}
            say(f"place: the site refused what was read of {pid}: {reason}. Sent as a failed look instead: "
                f"asked again only with --again")
    return None


def cmd_place(ctx, apply: bool = False, only: str | None = None, again: bool = False, get: Callable | None = None) -> int:
    a = ctx.site.places()
    if not a.ok:
        ctx.say(f"place: reading the site's places failed: {a}")
        return 1
    s = sort_out(a.data)
    if s.not_homes:
        ctx.say(f"place: {s.not_homes} rows from the site are no home with coordinates, and were left out")
    homes, off_it, never, stale, moved, failed = s.homes, s.off_globe, s.never, s.stale, s.moved, s.failed
    if off_it:
        ctx.say(f"place: {len(off_it)} home{'s have' if len(off_it) > 1 else ' has'} coordinates that are on no globe, and "
                f"{'were' if len(off_it) > 1 else 'was'} left out: " + ", ".join(f"{r['property_id']} ({r['lat']}, {r['lon']})" for r in off_it))
    ctx.say(f"{len(homes)} homes with coordinates: {len(never)} never looked up, {len(failed)} with an error, "
            f"{len(homes) - len(never) - len(failed) - len(moved)} done"
            + (f", {len(moved)} to look up again, each for the reason beside it" if moved else ""))
    if only:
        picked = [r for r in homes if r["property_id"] == only]
        if not picked:
            ctx.say(f"place: the site has no home {only} with coordinates on the globe that is still for sale")
            return 1
    else:
        picked = sorted(never + moved + (failed if again else []), key=lambda r: r["property_id"])
    for r in picked:
        why = ("never looked up" if r.get("looked_up_at") is None else stale.get(r["property_id"])
               or (f"last look: {r['error']}" if r.get("error") else "looked up before"))
        ctx.say(f"  {r['property_id']} ({r['lat']:.5f}, {r['lon']:.5f}): {_plan(r)} ({why})")
    if not picked:
        ctx.say("nothing to look up" + (f": {len(failed)} with an error, --again asks about those again" if failed else ""))
        return 0
    if not apply:
        ctx.say("nothing asked, nothing sent: run it again with --apply")
        return 0

    now = ctx.now()
    run = {"id": datetime.fromtimestamp(now / 1000, timezone.utc).strftime("r_%Y%m%dT%H%M%SZ"), "kind": "mac",
           "started": now, "sha": ctx.sha(), "hunts": []}   # a pass from the Mac: it judges for no hunt
    a = ctx.site.start(run, LEASE_MINUTES)
    if not a.ok:
        ctx.say(f"place: the lease was not given: {a}")
        return 1
    rows: list[dict] = []
    refused: list[str] = []   # homes whose row the site refused, even as a failed look: left out, named, and not stored
    unread_by_site: list[str] = []   # homes whose row the site refused, sent again as a failed look
    shielded = {r["property_id"] for r in picked if _kept_by_the_site(r)}
    asked = False
    ended = False           # the run was told its end, done or failed: until then the lease is ours to let go
    try:
        for i in range(0, len(picked), PLACES_A_BATCH):
            batch = []
            for r in picked[i:i + PLACES_A_BATCH]:
                if asks(r) and asked:
                    ctx.sleep(PAUSE)        # one home, then the next: never two at once
                asked = asked or asks(r)
                row = row_of(ctx, r, get)
                ctx.say(f"  {r['property_id']}: {_found(row)}")
                batch.append(row)
            # A row the site refuses is sent again as a failed look; one refused even so is left out (`store`).
            # The rest of the batch is sent either way: one row loses neither its batch nor the homes after it.
            a = store(ctx, run, batch, unread_by_site, refused)
            if not batch:
                ctx.site.start(run, LEASE_MINUTES)      # nothing of this batch was sent, and it is a batch that renews the lease
            if batch and not a.ok:
                if a.outcome in (CONNECTION_ERROR, SERVER_ERROR):
                    ctx.say(f"place: the site did not answer ({a}); the batch may be stored: run place again to see what is left")
                else:
                    ctx.say(f"place: the site refused a batch: {a}")
                ended = True
                ctx.site.finish(run, "failed", f"place stopped: {a}"[:500], ctx.now())
                return 1
            rows += batch
        unread = [row["property_id"] for row in rows if row["error"]]
        # A failed look of a home whose complete place the site keeps is not stored: `--again` would not find it.
        kept = [pid for pid in unread if pid in shielded]
        stored = [pid for pid in unread if pid not in shielded]
        summary = (f"place: {len(rows)} homes looked up: {len(rows) - len(unread)} complete"
                   + (f", {len(unread)} with something not read ({', '.join(unread)})" if unread else "")
                   + (f"; {len(unread_by_site)} of them because the site refused what was read ({', '.join(unread_by_site)})"
                      if unread_by_site else "")
                   + (f"; {len(refused)} the site refused ({', '.join(refused)})" if refused else ""))
        ended = True
        a = _send(ctx, lambda: ctx.site.finish(run, "done", summary[:2000], ctx.now()))
        if not a.ok:
            ctx.say(f"place: the rows are stored, but ending the run failed: {a}")
            return 1
        ctx.say(f"sent: {len(rows)} homes in run {run['id']}"
                + (f"; {len(stored)} with something not read: --again asks about those again" if stored else "")
                + (f"; {len(kept)} with something not read that the site did not take: it keeps the complete look it had of "
                   f"{', '.join(kept)} (--only {kept[0]} asks again)" if kept else "")
                + (f"; {len(unread_by_site)} of them because the site refused what was read: {', '.join(unread_by_site)} "
                   f"(the site's reason is above)" if unread_by_site else "")
                + (f"; {len(refused)} the site refused, and left out: {', '.join(refused)} (not stored: the site's reason is above)"
                   if refused else ""))
        # A row the site refused, stored as a failed look or not stored at all, means something read it wrongly: never a clean end.
        return 1 if refused or unread_by_site else 0
    finally:
        # Whatever stopped it (a hand on the keyboard, a lookup that threw, a mistake in this file): the
        # run is ended as failed, which lets the lease go. It never stays `running` until the lease runs
        # down, keeping the scheduled run out.
        if not ended:
            stopped = sys.exc_info()[1]
            why = "by hand" if isinstance(stopped, KeyboardInterrupt) else f"by {type(stopped).__name__}: {stopped}"
            ctx.site.finish(run, "failed", f"place stopped {why}, after {len(rows)} of {len(picked)} homes"[:500], ctx.now())
