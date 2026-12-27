"""The house hunt the tests stand on, tests/fixtures/hunt.json: Lena and Tom's, made up. The site's tests read the same file (site/worker/lib/testdb.ts).
Everything the program's tests take for granted of the owner's hunt comes from here: tests/fake_site.py gives it as the site would, tests/homes.py as the run
keeps it."""

import json
from pathlib import Path

SEED = json.loads((Path(__file__).resolve().parent / "fixtures" / "hunt.json").read_text(encoding="utf-8"))

OWNER, HUNT = "u_k000000000", "h_t000000000"      # as the site names them (site/worker/people.ts)
OWNER_NAME, NAME = SEED["owner"], SEED["name"]
WORDS: str = SEED["guidance"][-1]                  # their guidance in force
GUIDANCE_VERSION = len(SEED["guidance"])         # and its version, as the site's database counts them
SEARCH: dict = SEED["search"]
STATIONS = tuple((s["name"], s["lat"], s["lon"]) for s in SEED["stations"])
PLACES: list[dict] = SEED["places"]                # as contract 2 sends them (kind=hunts numbers.places)
NUMBERS = {k: SEED[k] for k in ("stations", "ride_km", "price_centre", "price_per_km")} | {"share": 100}
