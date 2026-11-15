"""The notaries' site, immo.notaris.be: private sales only.

Each search page embeds every record in full (``<script id="estates_json">``), so the search
page is the whole record and no listing page is read. The site searches by distance or by
province, not postcode: `rounds` says where, and the coarse filter in collect keeps the
search's postcodes.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import quote

from house.config import Search
from house.hunt_places import km
from house.listing import Listing
from house.sources.base import Getter, Stub, script_json, to_int

NAME = "notaris"
FREE_DETAIL = True  # detail() makes no request, so collect does not count it against --max-details
BASE = "https://immo.notaris.be"
PRIVATE_SALE = "Vente de gré à gré"  # the /fr/ pages' word; the province page ignores its filter
PROVINCE_PATH = {"BXL": "bruxelles-capitale"}
TYPE = {"HOUSE": "house", "APARTMENT": "apartment"}

# It searches around a point: one search round each of these that is the nearest to some postcode of the search, its radius reaching the middle of
# the farthest of them and a little more, since a postcode's area spreads around its middle. By name. Brussels has a province search of its own.
CENTRES: dict[str, tuple[float, float]] = {
    "Antwerpen": (51.2213, 4.3997), "Brugge": (51.2085, 3.2247), "Gent": (51.0545, 3.7219), "Hasselt": (50.9295, 5.3376),
    "Kortrijk": (50.8279, 3.2649), "Leuven": (50.8798, 4.7005), "Mechelen": (51.0282, 4.4803), "Turnhout": (51.3227, 4.9448),
}
MARGIN_KM = 3.0
LEAST_RADIUS_KM = 10


@dataclass(frozen=True)
class Round:
    """One search: round a point, or of a province."""
    area: str | None = None
    lat: float | None = None
    lon: float | None = None
    radius_km: int | None = None
    province: str | None = None


def rounds(middles: dict[str, tuple[float, float]]) -> tuple[Round, ...]:
    """The searches that cover these postcodes, each with the middle of its area."""
    rest = {pc: at for pc, at in middles.items() if not 1000 <= int(pc) <= 1299}
    nearest = {pc: min(CENTRES, key=lambda c: km(CENTRES[c], at)) for pc, at in rest.items()}
    out = []
    for centre, at in CENTRES.items():
        far = max((km(at, rest[pc]) for pc in rest if nearest[pc] == centre), default=None)
        if far is not None:
            out.append(Round(area=centre, lat=at[0], lon=at[1], radius_km=max(LEAST_RADIUS_KM, math.ceil(far + MARGIN_KM))))
    if len(rest) < len(middles):
        out.append(Round(province="BXL"))
    return tuple(out)


def _url(n: Round) -> str:
    if n.province:
        return (f"{BASE}/fr/biens-a-vendre-dans-la-province/{PROVINCE_PATH[n.province]}"
                f"?province={n.province}&sale_type_accurate=S")
    return (f"{BASE}/fr/biens-a-vendre?area={quote(n.area or '')}&latitude={n.lat}&longitude={n.lon}"
            f"&radius={n.radius_km}&sale_type_accurate=S&order_by=publicationStartDate:DESC")


def search_urls(cfg: Search) -> list[str]:
    return [_url(n) for n in rounds({a.postcode: a.middle for a in cfg.areas if a.middle})]


def search(cfg: Search, get: Getter) -> list[Stub]:
    stubs: dict[str, Stub] = {}
    for url in search_urls(cfg):
        body = get(url)
        for record in script_json(body, "estates_json") or []:
            kind = TYPE.get(record.get("propertyType"))
            if (record.get("saleType") != PRIVATE_SALE or kind not in cfg.types
                    or record.get("saleOrRental") not in (None, "SALE")):
                continue
            source_id = str(record.get("id"))
            href = re.search(r'href="([^"]*/' + re.escape(source_id) + r')"', body)
            page = href.group(1) if href else url
            stubs.setdefault(source_id, Stub(NAME, source_id, BASE + page if page.startswith("/") else page,
                                             _row(record, kind)))
    return list(stubs.values())


def _row(r: dict, kind: str) -> dict:
    label = r.get("energyLabelRF") or r.get("energyLabelRBC") or r.get("epc")
    published = r.get("publicationStartDate")
    return {
        "price": to_int(r.get("price")), "type": kind,
        "postcode": str(r["zip"]) if r.get("zip") is not None else None,
        "street": (r.get("street") or {}).get("street_Nl"),
        "number": r.get("streetnb"), "box": r.get("boxnb"), "floor": r.get("floorOfProperty"),
        "lat": r.get("latitude"), "lon": r.get("longitude"),
        "bedrooms": r.get("numberOfBedroom"),
        "living_m2": to_int(r.get("livingArea")), "plot_m2": to_int(r.get("terrainSurface")),
        "epc_label": label.removeprefix("CLASS_") if isinstance(label, str) else None,
        "epc_kwh": to_int(r.get("energySpecificConsumption")), "epc_ref": r.get("energyUniqueCode"),
        "parking_indoor": r.get("numberOfIndoorParkingPlace"),
        "parking_outdoor": r.get("numberOfOutdoorParkingPlace"),
        "flood_g": r.get("gscoreType"), "flood_p": r.get("pscoreType"),
        "flood_zone": r.get("floodZoneType"),
        "build_year": r.get("builtYear"), "condition": r.get("buildingState"),
        "description": _text(r.get("desc")),
        "photos": [BASE + path for path in r.get("mainURL") or []],
        "agency": f"notary study {r['studyId']}" if r.get("studyId") else None,
        "published": (datetime.fromtimestamp(published / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                      if isinstance(published, (int, float)) else None),
    }


def detail(stub: Stub, get: Getter) -> Listing:
    """No request: the search page already gave the whole record."""
    return Listing(source=NAME, source_id=stub.source_id, url=stub.url, detail="search", **stub.row)


def _text(desc) -> str | None:
    """The record's description. It comes as one text per language, often the same text four
    times, sometimes the real text in one and a stub in the others: take the longest, Dutch
    first on a tie."""
    if isinstance(desc, str):
        return desc or None
    if not isinstance(desc, dict):
        return None
    texts = [desc.get("freeText_Nl")] + [v for k, v in desc.items() if k != "freeText_Nl"]
    texts = [t for t in texts if isinstance(t, str) and t.strip()]
    return max(texts, key=len) if texts else None
