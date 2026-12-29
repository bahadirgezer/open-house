# What is in here, and whose it is

**The [MIT licence](LICENSE) covers the code of this repository and the made-up homes: their ads, wishes and streets. It does not cover what is listed below.** Each line has its source, and the terms were read on 27 December 2026 unless otherwise noted.

## Data in this repository

| What | Whose | What it asks |
|---|---|---|
| Streets, buildings, water, railways, land and place names in `examples/look/town.json` | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), 28 December 2026. Drawn by `bench/build_town.py` | The database is offered under the [Open Database License 1.0](docs/licences/odbl-1.0.txt) |
| Most building heights, roof shapes and trees in `examples/look/town.json` | Bron: Digitaal Vlaanderen, Digitaal Hoogtemodel Vlaanderen II, 28 December 2026 | [Modellicentie voor gratis hergebruik 1.0](docs/licences/modellicentie-gratis-hergebruik-1.0.txt) |
| The postcode areas and what is made from them: `site/postcodes/belgium-postcodes.topo.json`, `site/worker/map/towns.ts`, `site/worker/map/cover.ts`, `site/worker/lib/town-names.ts`, `house/towns.json` | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors ([how they were made](site/postcodes/SOURCE.md)) | [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) ([local copy](docs/licences/odbl-1.0.txt)): name OpenStreetMap, and offer what you make of this data under the same licence. That is how these files are offered here |
| The additional village names in `house/sources/villages.json` | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, selected by which villages have a search on Immoscoop | [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), as for the postcode areas |
| The outline of the Flemish Region, `house/regions.json` | Bron: Digitaal Vlaanderen, "Voorlopig referentiebestand gemeentegrenzen" in [the Flemish catalogue](https://metadata.vlaanderen.be/srv/dut/catalog.search), simplified | [Modellicentie voor gratis hergebruik 1.0](docs/licences/modellicentie-gratis-hergebruik-1.0.txt): name the source |
| The places of the stations, in `site/worker/lib/cities.ts` and `examples/` | [iRail](https://github.com/iRail/stations), rounded | CC0: nothing. iRail likes to be named |
| The main squares, in `site/worker/lib/cities.ts`, `house/hunt_places.py` and `examples/` | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, rounded | As the postcode areas |

**Look** draws the town from the map and the scan. Where the scan falls short, I use the number of floors or a fixed height. The homes and the streets they stand in are made up. The view from the air is drawn from the same data.

## Pictures in this repository

| What | Where from | Terms |
|---|---|---|
| The photos of the made-up homes, `examples/photos/` | Generated with an image model of OpenAI, through Codex, from the words in `examples/photos.toml`. No place was photographed | [OpenAI's terms](https://openai.com/policies/eu-terms-of-use/) assign the user whatever rights OpenAI has in the output. It is not certain that generated pictures have copyright. [Not settled](#not-settled): the licence |
| The pictures of the pages, `docs/pictures/` and `plugins/open-house/pictures/` | `how-it-works.png` and `grade-a-home.png` are drawn by `bench/how-picture.mjs`, the others are taken of Look. The map in `sun-in-december.jpg` is drawn from © OpenStreetMap contributors, with most building heights from Digitaal Vlaanderen | MIT, but for the map: its data as in the first two rows of the table above |
| The map pictures of the tests, `tests/fixtures/tiles/` | Drawn by `tests/made_tiles.py` | Part of the code |

The icons are drawn in the code. No font is included: a page uses the one of your computer.

## What a running copy asks others for

None of this is in the repository. What a map shows carries the credit of the second column on it: leave it there. Addresses are only looked up, so their registers are credited here alone. The outlines of plots are drawn on the map. For Flanders the credit has the words that its catalogue asks for ("Bron" is Dutch for source), as the licence wants.

| What | Whose | Terms |
|---|---|---|
| **The satellite picture**, layer `cloudless` in `site/worker/tiles.ts` | EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) ([EOX terms](https://cloudless.eox.at/documentation/license)). **For non-commercial use only: whoever uses the site for business takes this layer out, or buys EOX's own licence** |
| The map | Map data [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), tiles by [Champs-Libres](https://www.champs-libres.coop) | [OpenStreetMap Belgium's policy](https://github.com/osmbe/openstreetmap-carto-be/wiki/Tile-Usage-Policy): show both names |
| Photos from the air | Bron: Luchtopnamen Digitaal Vlaanderen | [Modellicentie voor gratis hergebruik](docs/licences/modellicentie-gratis-hergebruik-1.0.txt), by the record "Orthofotomozaïek, middenschalig, winteropnamen, kleur, meest recent, Vlaanderen" in [the Flemish catalogue](https://metadata.vlaanderen.be/srv/dut/catalog.search) |
| Outlines of buildings and streets, and the grey map, Flanders | Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen | [The same](https://www.vlaanderen.be/datavindplaats/catalogus/grbgis) |
| Plots of land, Flanders | Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen | [The same](https://www.vlaanderen.be/datavindplaats/catalogus/adpf-administratieve-percelen-fiscaal) |
| Heights of the ground and of what stands on it | Bron: Digitaal Vlaanderen, for Brussels too | The same, for [the surface](https://www.vlaanderen.be/datavindplaats/catalogus/digitaal-hoogtemodel-vlaanderen-ii-dsm-raster-1-m) and [the ground](https://www.vlaanderen.be/datavindplaats/catalogus/digitaal-hoogtemodel-vlaanderen-ii-dtm-raster-1-m) |
| Addresses, Flanders | Bron: Digitaal Vlaanderen | [The same](https://www.vlaanderen.be/datavindplaats/catalogus/gebouwen-en-adressenregister-adressen) |
| Flooding by rain | Bron: VMM | [The same](https://www.vlaanderen.be/datavindplaats/catalogus/overstromingsgevoelige-gebieden-pluviaal) |
| Noise of the roads, Flanders | Road noise 2021: Departement Omgeving, Agentschap Wegen en Verkeer, Stad Antwerpen, Stad Brugge, Stad Gent, Stad Leuven | [Modellicentie voor gratis hergebruik 1.0](docs/licences/modellicentie-gratis-hergebruik-1.0.txt) for both maps ([first record](https://metadata.omgeving.vlaanderen.be/srv/api/records/facea4de-c37e-5fea-805a-c2872b5f875a) and [second record](https://metadata.omgeving.vlaanderen.be/srv/api/records/536e5c8e-230f-5ba7-b3ac-01842d25ee3f), read on 28 December 2026) |
| Addresses, Brussels | Paradigm, UrbIS | CC0, by the record "Brussels address register" in [the catalogue of the Brussels Region](https://geobru-geonetwork.irisnet.be/geonetwork/srv/eng/catalog.search). [The federal page on addresses](https://www.opendata.bosa.be/download/best/bestinabox/bestinabox_conditionsdutilisation.pdf) names CC BY 4.0 for the regions' data instead, and says to follow each region's own licence. No terms for calling the service itself were found |
| Outlines of buildings and streets, Brussels | Paradigm, UrbIS | [Open data](https://be.brussels/en/about-region/urbis-data). We could not confirm the exact conditions of each service |
| [Noise of the roads, Brussels](https://datastore.brussels/web/data/dataset/2e0538f9-f7f4-4210-b645-08c9f7c732cb) | Road noise 2016 © Bruxelles Environnement, CC BY | [CC BY](https://environnement.brussels/pro/documentation-et-outils/cartes/des-donnees-cartographiques-accessibles-publiquement-pour-vos-analyses-et-publications). The record gives no version |

**The property sites** are no part of this. Their ads and photos belong to them and to the sellers, and [each site has terms](docs/sources.md).

I have left out Immovlan’s and Immoscoop’s own files. The readers work out the same search addresses from OpenStreetMap’s names and a few exceptions in the code. Both use `house/towns.json`. Immoscoop also uses the localities and municipalities in the postcode map and the village names above.

## Not settled

- **The drawn photos.** They were made with a model, under its provider's terms, and are offered with this repository. Whether the MIT licence covers them too has not been decided. Until it is, take it that it does not.

## Packages

No package is included. The three lock files name those that are fetched when you install, and [the list](docs/licences/packages.md) has each with its licence. Most are under MIT, Apache 2.0, BSD or ISC. The others ask for more only from those who pass them on, changed or not: `certifi` (MPL 2.0) with the program, `libvips` (LGPL 3.0) with the tool that deploys the site, and `mapshaper` and `resvg` (MPL 2.0) with the tool that makes the map file.
