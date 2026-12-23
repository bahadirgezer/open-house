"""Belgian Lambert 72 metres (EPSG:31370) and degrees (WGS 84), both ways, by the national institute's
seven-parameter shift: within some 0.3 m of PROJ all over Belgium (tests/test_sun_sums.py).

The address registers' own conversion (house/registers.py, three parameters) is 0.2 to 0.6 m off this one: fine for a pin,
and too much for walls that have to lie where the map's picture has them.
"""

from __future__ import annotations

import math

INTL = (6378388.0, 1 / 297)                    # the ellipsoid of Lambert 72, Hayford's
WGS = (6378137.0, 1 / 298.257223563)
SHIFT = (-106.8686, 52.2978, -103.7239)        # metres
TURN = tuple(math.radians(s / 3600) for s in (0.3366, -0.457, 1.8422))
SCALE = 1 - 1.2747e-6

LON0 = math.radians(4.367486666666666)         # the meridian that points straight up
X0, Y0 = 150000.013, 5400088.438
_E2 = INTL[1] * (2 - INTL[1])
_E = math.sqrt(_E2)


def _m(lat: float) -> float:
    return math.cos(lat) / math.sqrt(1 - _E2 * math.sin(lat) ** 2)


def _t(lat: float) -> float:
    s = _E * math.sin(lat)
    return math.tan(math.pi / 4 - lat / 2) / ((1 - s) / (1 + s)) ** (_E / 2)


_P1, _P2 = math.radians(49.8333339), math.radians(51.16666723333333)
N = (math.log(_m(_P1)) - math.log(_m(_P2))) / (math.log(_t(_P1)) - math.log(_t(_P2)))
_AF = INTL[0] * _m(_P1) / (N * _t(_P1) ** N)


def _space(lat: float, lon: float, ellipsoid: tuple[float, float]) -> tuple[float, float, float]:
    a, f = ellipsoid
    e2 = f * (2 - f)
    n = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    return n * math.cos(lat) * math.cos(lon), n * math.cos(lat) * math.sin(lon), n * (1 - e2) * math.sin(lat)


def _ground(p: tuple[float, float, float], ellipsoid: tuple[float, float]) -> tuple[float, float]:
    a, f = ellipsoid
    e2 = f * (2 - f)
    r, lat = math.hypot(p[0], p[1]), 0.0
    lat = math.atan2(p[2], r * (1 - e2))
    for _ in range(6):
        n = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
        lat = math.atan2(p[2] + e2 * n * math.sin(lat), r)
    return lat, math.atan2(p[1], p[0])


def to_wgs(x: float, y: float) -> tuple[float, float]:
    """Lambert metres to (latitude, longitude) in degrees."""
    dx, dy = x - X0, Y0 - y
    t = (math.hypot(dx, dy) / _AF) ** (1 / N)
    lat = math.pi / 2 - 2 * math.atan(t)
    for _ in range(8):
        s = _E * math.sin(lat)
        lat = math.pi / 2 - 2 * math.atan(t * ((1 - s) / (1 + s)) ** (_E / 2))
    p, (rx, ry, rz) = _space(lat, LON0 + math.atan2(dx, dy) / N, INTL), TURN
    q = (SHIFT[0] + SCALE * (p[0] - rz * p[1] + ry * p[2]), SHIFT[1] + SCALE * (rz * p[0] + p[1] - rx * p[2]),
         SHIFT[2] + SCALE * (-ry * p[0] + rx * p[1] + p[2]))
    lat, lon = _ground(q, WGS)
    return math.degrees(lat), math.degrees(lon)


def to_lambert(lat: float, lon: float) -> tuple[float, float]:
    """(Latitude, longitude) in degrees to Lambert metres."""
    q, (rx, ry, rz) = _space(math.radians(lat), math.radians(lon), WGS), TURN
    p = tuple((v - s) / SCALE for v, s in zip(q, SHIFT))
    p = (p[0] + rz * p[1] - ry * p[2], -rz * p[0] + p[1] + rx * p[2], ry * p[0] - rx * p[1] + p[2])
    la, lo = _ground(p, INTL)
    r, turn = _AF * _t(la) ** N, N * (lo - LON0)
    return X0 + r * math.sin(turn), Y0 - r * math.cos(turn)


def grid_turn(lon: float) -> float:
    """How far the grid's north stands clockwise of true north at a longitude, in degrees: under 1.4 in Belgium."""
    return math.degrees(N * (math.radians(lon) - LON0))
