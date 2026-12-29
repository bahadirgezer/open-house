# Belgian postcode areas: where they come from

`belgium-postcodes.topo.json` holds every postcode area of Belgium, 1,144 of them, as one TopoJSON
object, `postcodes`. Each geometry's `id` is its four-digit postcode.

## Source and licence

- **Source.** OpenStreetMap. The shapes are the relations tagged `boundary=postal_code` inside
  Belgium. The names come from OSM place nodes (`place` = city, town, village, suburb, quarter,
  hamlet) and the municipal boundaries (`boundary=administrative`, `admin_level` 8 and 9, with
  `ref:INS`). Fetched from the public Overpass API (overpass-api.de) on 17 November 2026. The data
  is as of `2026-11-17T11:11:05Z` (`meta.osm_base`).
- **Licence.** [Open Database License (ODbL) 1.0](../../docs/licences/odbl-1.0.txt):
  <https://opendatacommons.org/licenses/odbl/1-0/>, and <https://www.openstreetmap.org/copyright>.
- **Attribution, wherever the map is shown.** `© OpenStreetMap contributors`, linked to
  <https://www.openstreetmap.org/copyright>. The map on The search has `© OpenStreetMap` in its
  corner, with that link.
- **What the licence asks.** This file is a derivative database of OSM, and it is offered under the
  ODbL as well. `site/worker/map/towns.ts` and `cover.ts` are made from it. The numbers that the site
  draws over the map are not part of it. This is a reading of ODbL sections 4.3 to 4.6, not legal advice.
- **Automated access.** The build sent three Overpass queries, once, under a named User-Agent, and
  backed off when the server was busy. The public instance was at capacity on the first try, and the
  retry went through. That instance welcomes light use and asks heavy or automated users to run
  their own. A scheduled rebuild should use an extract instead (see Rebuilding). Everything in
  the file was taken from those three answers, and no source that refuses automated access was asked.

## What each area carries

| key | what |
|---|---|
| `id` | the postcode, for example `"2800"` |
| `l` | the languages spoken there, its own first: `nl`, `fr`, `fr nl` (Brussels), `de fr` (the German-speaking Community), and `nl fr`, `fr nl` or `fr de` where a municipality has language facilities |
| `nl`, `fr` | its Dutch and French names, whenever OSM has them |
| `de` | its German name, only where German is spoken |
| `o` | the other localities that share the postcode, in its own language |
| `m` | the NIS code of its municipality. `municipalities[m]` holds that municipality's names |
| `x`, `y` | a label point inside the area (longitude, latitude, 3 decimals) |

At the top level, `municipalities` maps NIS codes to names, and `meta` repeats the source, licence,
attribution, `osm_base`, build date and simplification.

## How it was made

1. **Shapes.** `build/stitch.mjs` joins each relation's member ways into closed rings: outer rings
   anticlockwise, holes clockwise inside the outer ring that holds them. All 1,144 relations closed,
   and no postcode had two relations.
2. **One correction.** Relation 16537783 is tagged `postal_code=7024`, but its name and description
   both say `7032 Spiennes`. 7024 is Ciply, which has its own relation. The build takes 7032 and logs
   it in `build/build-report.json`. The tag should be fixed in OSM itself.
3. **Names.** A postcode relation names its localities the way bpost does ("<code> Town - Village", "Ath; 7811 Arbre"). A word counts when an OSM place of that name lies inside
   the area, and its other spellings come from that place. The main name is the biggest such place.
   That gave 968 postcodes. 47 were named from the relation's words alone, 125 after the biggest
   place inside, and 4 Antwerp district postcodes after the city, with their quarters as the other
   localities. These 176 are listed under `unsure` in `build/build-report.json` for review.
4. **Municipality.** The `admin_level` 8 boundary that holds the label point. Every postcode found
   one.
5. **Languages, from the postcode.** 1000 to 1299 is Brussels (French and Dutch). 1300 to 1499 and
   4000 to 7999 are Wallonia (French). The rest is Flanders (Dutch). The 20 postcodes of the
   German-speaking Community are German and French. Municipalities with language facilities get
   their second language:
   - the six around Brussels, plus Voeren, Ronse, Mesen, Spiere-Helkijn, Bever and Herstappe (French)
   - Comines-Warneton, Mouscron, Enghien and Flobecq (Dutch)
   - Malmedy and Waimes (German)
6. **Simplified for a phone.** This used mapshaper 0.7.101 (MPL-2.0, pinned in `build/package.json`).
   - `-clean` first.
   - Visvalingam with an interval of 250 m, the same for the whole country. Every shape is kept. It
     was run twice, the second time on the first's result, so a new build from the same downloads
     differs from this file in some points.
   - Then TopoJSON quantized to 1/20,000 of the extent, about 14 m across Belgium.
   - Neighbours share each line, so no gaps or slivers open between them.
7. **Checks.** `node build/check.mjs --raw <dir>` says what simplifying changed in each area.
   - **Before simplifying** (what a new build writes in `build/build-report.json`), every relation stitched. The union of all
     areas has 23 pieces: the mainland and Baarle-Hertog's 22 enclaves. Its 13 holes are:
     - the German exclaves along the Vennbahn, the largest 10 km²
     - the Dutch enclaves of Baarle-Nassau, each under 0.06 km²
     - one 0.006 km² sliver near Manage
   - **After simplifying**, the areas tile the country without overlap: their summed area equals
     their union, 30,645 km². Belgium's official area is 30,689 km². The union has 2 pieces and
     3 holes, which is what `build/build-report.json` here says of this file (its 30,577 km² are the same
     area on a slightly smaller globe). Most of Baarle-Hertog's enclaves are smaller than 250 m tells
     apart. So is the Vennbahn strip in places: two of its lines cross there, and `check.mjs`, which
     opens such a spot, counts 2 holes.
   - Every postcode the watcher can search has its area: 541, all of Flanders and Brussels
     (`site/worker/map/towns.test.ts`).
8. **Size.** 384,137 bytes. That is 114,210 gzipped (`gzip -9`) and 93,506 with brotli, for 17,797
   points.

## How the site uses it

The Worker holds the file as a Text module (`wrangler.jsonc`, `rules`) and serves it as it is at
`/search/postcodes.<12 hex>.json`, the hex being the start of its SHA-256, for the browser to keep
a year (`worker/map/shapes.ts`). The search page names that address; a rebuilt file gets a new one.
Nothing is inlined in a page, and the map draws the shapes with no tiles under them.

Three things more are made from it:

- `house/towns.json` and `site/worker/lib/town-names.ts`: the 541 towns the watcher can search, each
  with its name, and in the first with the middle of its area.
- `site/worker/map/towns.ts`, by `build/town-outlines.mjs`: where each of those towns stands, and its
  outline to about 100 m.
- `site/worker/map/cover.ts`, by `cover-build.ts` beside it: where Flanders' own tiles show something.

## The villages Immoscoop searches

`house/sources/villages.json` adds 218 names in 72 postcodes to those on the map.
The names are © OpenStreetMap contributors, under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
I checked which villages had a search on Immoscoop’s Dutch pages on 23 December 2026.

A separate Overpass query on 28 December 2026 covered Belgium's place nodes (village, hamlet,
suburb, town, quarter and neighbourhood) and administrative boundaries at levels 9 and 10.
I used the node or the centre returned for the boundary to locate each place in a postcode.
The file keeps OpenStreetMap's Dutch name (`name:nl`) or plain `name`, including any municipality
in parentheses. For example, the reader searches for `9520-oombergen` for Oombergen (Sint-Lievens-Houtem).
Five further searches had no match inside their postcode and are exceptions in `house/sources/immoscoop.py`.

I have left out Immovlan’s and Immoscoop’s own files. The readers work out the same search addresses from OpenStreetMap’s names and a few exceptions in the code.

## Rebuilding

```sh
cd site/postcodes/build
npm ci --ignore-scripts                    # mapshaper 0.7.101, as locked
node build.mjs --raw /some/dir --fetch     # three Overpass queries into /some/dir, then the build
node build.mjs --raw /some/dir             # the build again, from what is already there
node check.mjs --raw /some/dir             # what simplifying changed, and the tiling
```

To keep finer lines where you look, give both the postcodes: `--finer 2300-2399,8000-8499` keeps those to
40 m and the rest to 250 m. The file grows with it.

Keep `/some/dir` outside this folder. It holds data from the network (about 94 MB of JSON), never
code. The build is deterministic: the same downloads give the same file byte for byte,
apart from `meta.built`, in about 4 seconds.

Then make anew what comes from it, from the repository root: `node site/postcodes/build/town-outlines.mjs`. `towns.test.ts` and `cover.test.ts` in
`site/worker/map/` fail while the outlines or the grid are not the new shapes'; the message of the
second holds the new grid.

For a scheduled rebuild, don't use the public Overpass instance. Take Geofabrik's daily Belgium
extract instead (`belgium-latest.osm.pbf` from download.geofabrik.de, also ODbL). Filter it with
osmium (`tags-filter` for `r/boundary=postal_code`, `n/place`, `r/boundary=administrative`) and
convert it to the same JSON shape. That adapter is not written yet.

## Looked at and not used

- **bpost's postal zones** (bpost is the authority on postcodes). The national catalogue record
  (NGI) names no licence and says to contact the NGI's sales office: not open. A record in the Brussels Geobru
  catalogue names bpost as custodian but states no terms. OSM Belgium contributors describe those
  polygons as not open and of poor geometry.
- **Flanders' postinfo register** (Digitaal Vlaanderen). It is open, but it has postcodes and names
  only, no shapes, and covers Flanders only.
- **GeoNames postal codes.** Points, not areas.
- **Deriving areas from the open address registers.** Every address carries its postcode, so
  Voronoi cells around the addresses could be dissolved by postcode and clipped to the
  municipalities. That is the fallback if OSM ever falls short. It means millions of points to
  download and process, and its edges follow no street or field.
- **Commercial sets** (GeoPostcodes and similar). Paid, not open.
