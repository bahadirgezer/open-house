# Fixtures

What the tests read. Homes, hunts, addresses and map tiles are made up.

## Read by both suites

The run's tests and the site's read these, so both sides keep one rule.

| File | What |
|---|---|
| `identity/load.json` | A first load, made up: 11 rows as the portals gave them, 7 homes, with every kind of pair |
| `hunt.json` | The hunt the tests stand on, made up: Lena and Tom's, in Mechelen and Antwerp. `site/worker/lib/testdb.ts` writes it into each test's database, `tests/hunt_seed.py` gives it to the run's tests |
| `search.json` | A hunt's search and why a home is outside it: `house/scope.py` and `site/worker/inside.ts` |
| `names.json` | Names, as both sides clean them: `house/hunts.py` and `site/worker/names.ts` |
| `places.json` | Places, shapes and homes, both suites, made up: School and Work in Mechelen, Station and Centre of `hunt.json`, what each change of a list does to the judges' inputs, and homes at a limit's edge |
| `contract2/kind-hunts.json` | Two hunts as the site answers `kind=hunts`: `house/hunts.py` and `site/worker/contract2-read.test.ts`, which writes it anew with `UPDATE_SAMPLES=1` |
| `place/rows.json` | One row for every state `house place` can leave a home in, 21, made up: written by `uv run python -m tests.made`, held by `tests/test_made.py`, read by `site/worker/pages/place.test.ts` |

## tiles

Eleven map pictures, at least one of each of the seven layers, drawn by `uv run python -m tests.made_tiles` and held by
`tests/test_made_tiles.py`: nobody's map. The relay's tests (`site/worker/tiles.test.ts`) pass every one whole and
refuse each one cut short. They have the size, the kind and the name a source's own tile has: 256 by 256, PNG with four
channels, OpenStreetMap Belgium's with a palette, the satellite's a JPEG. The names are those of a square in Mechelen and
one in Brussels.

| File | What it stands for |
|---|---|
| `cloudless-12-…jpg` | The satellite |
| `osm-be-15-…png` | OpenStreetMap Belgium |
| `aerial-18-…png` | Flanders' photos from the air |
| `plan-grey-17-…png` | Flanders' grey map |
| `noise-17-…png` | Flanders' road noise |
| `noise-bxl-{16,17,18}-…png` | Brussels' road noise. The one at 17 is outside Brussels: fully clear |
| `flood-{16,17,18}-…png` | Flooding from rain. The one at 17 is in Brussels: fully clear |
