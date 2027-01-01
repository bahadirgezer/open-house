# Bring it to your region

Grading a home works in every country. Open House can fetch the maps it needs for sunlight estimates and run a daily search in Flanders and Brussels only. This page says what works where you live, what is missing, and what you can put in its place.

## What you have today, wherever you are

- **A verdict on a home,** to buy or to rent, from its ads and photos: [Grade a home](../README.md#grade-a-home).
- **A home for sale through every step,** with [Run](../README.md#run): the rooms on its photos, how far it is from your places, a judge, and a second one if the first is for it. Give the country and the price in local currency. Outside Flanders and Brussels, add `lat` and `lon` if you want distances.
- **The hours of sun on each side of a building,** when you give the corners and the height of that building and of those around it: [in Python](parts.md#hours-of-sun).

Outside Flanders and Brussels there is no daily search, no map of noise, floods or plots, and nothing that says which way a room faces.

## When something is missing

This is what each source is for. You can supply the first three yourself.

```mermaid
flowchart LR
  ads[Ads and photos] --> verdict[A verdict]
  wishes[Your wishes] --> verdict
  notes[Your notes on buying there] --> verdict
  address[Register of addresses] --> sides
  outlines[Outlines of buildings] --> sides
  heights[Heights of roofs,<br/>trees and ground] --> sides[Hours of sun on each<br/>side of the building]
  sides --> rooms[Hours of sun in rooms<br/>whose direction is known]
  air[Photo from the air] --> rooms
  postcodes[Postcodes with<br/>their outlines] --> daily[A daily search]
  site[A property site<br/>that may be read] --> daily
```

| | What it gives you | Without it | What to put in its place |
|---|---|---|---|
| **[Notes on buying or renting](#notes-on-buying-or-renting)** | What an energy grade, a lease or a fee means there | The model goes by what it knows and says when it is unsure | Give the local rule that matters to you with the ad |
| **A register of addresses** | A street and a number become a point on the building | Run asks you for the point, and tells no distances without it. The daily search takes the ad's own pin, and works out no sun until you say which building it is | Click on the building with the right button on [openstreetmap.org](https://www.openstreetmap.org) and choose "Show address". That is exact if it is the right building |
| **Outlines of buildings** | Which walls are free, and what stands before them | No hours of sun | OpenStreetMap. [A study of 2023](https://doi.org/10.1038/s41467-023-39698-6) says it has over 80% of the buildings in 1,848 cities, and under 20% in 9,163. A building that is missing there casts no shadow in the calculation, so look at the map first |
| **Heights of roofs and trees** | How much sun they take | No hours of sun in Run or the daily search | The heights and floors that OpenStreetMap has, and [a guess for the rest](#buildings-but-no-heights) |
| **The height of the ground** | What a hill takes, and where the floors are counted from | The same | Take it as flat. In a flat town you lose nothing. For a slope, [Mapterhorn](https://mapterhorn.com) has the national models of most of Europe, the United States, Canada and Japan |
| **A photo from the air** | Which way a room faces: the view through its windows is looked for on it | You get hours of sun for each side of the building, and none for a room | A compass at the visit, or a question to the agent |
| **A map of road noise** | The noise at the front and in the garden, on the home's page | The page says that no map covers it | In the EU, busy roads and cities of more than 100,000 people [have a public map](https://environment.ec.europa.eu/topics/noise/environmental-noise-directive_en) |
| **A map of floods** | Whether rain floods the plot or the street, on the home's page | The same | The official flood map of your country |
| **Plots of land** | The shape and the size of the plot, on the home's page | The size that the ad gives | The public map of the land registry |
| **Postcodes with their outlines** | Where a daily search looks | No daily search: it refuses a postcode that it doesn't know | [Make them from OpenStreetMap](../site/postcodes/SOURCE.md), as Belgium's were |
| **A property site that may be read** | The ads for a daily search | You copy the ads yourself, for one home at a time | Nothing. [Many sites forbid it](#ads) |

The judges never see the maps of noise, floods and plots. If you look one of them up, write what it says in `notes.md`, beside your wishes, and name the home that it is about. Run gives that file to the judges of every home in the folder that is outside Flanders and Brussels.

## Three kinds of country

### Open laser heights

Roofs, trees and ground were measured from the air, and everybody may use the result. France, the Netherlands, North Rhine-Westphalia, Switzerland and New York City [were tried](#six-regions-that-were-tried). Austria, Czechia, England, Estonia, Japan, Norway, Poland, Spain and the other German states seem to have most of it, but nobody has tried them. In Denmark, Finland and Sweden it is there behind a free key or an account.

To use these maps for sunlight estimates, [start here](#how-to-begin). What isn't open can come from OpenStreetMap. In Leeds, for instance, that is the outlines of the buildings.

### Buildings, but no heights

This is most of Italy, Ireland, Australia and the United States. OpenStreetMap has buildings there, and for some of them a height or a number of floors. How many differs a lot. Within 2 km of the centre, on 29 December 2026, it was 90 in 100 in Warsaw, 81 in Vienna, 79 in Sydney, 62 in Barcelona, 38 in Milan, 33 in Denver, 27 in Dublin, 14 in Leeds and 1 in Mechelen.

Open House has no command for this yet. For a home that you like, count the floors of the buildings that stand before the windows. Take 3 metres for each and 2 for the roof, and give them to [`house.sun.hours`](parts.md#hours-of-sun), with the trees. Heights matter most in winter: with the sun at 15 degrees, one floor more makes a shadow 11 metres longer.

Your city may have more than your country. Denver gives [the outlines of its buildings with their heights](https://services1.arcgis.com/zdB7qR0BtYrg0Xpl/arcgis/rest/services/ODC_PROP_BUILDINGOUTLINES_A/FeatureServer/111/query?f=geojson&geometry=-104.9918,39.7383,-104.9890,39.7403&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=*), in feet. For nearly the whole world there is the [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas), for non-commercial use. Its makers found its heights 1.5 to 8.9 metres off.

### Neither

Grading a home and Run work as everywhere, without the sun. Hold a compass before each window at the visit, and look at what stands to the south, or to the north if you live south of the equator. Start with those two or three buildings. Anything you leave out casts no shadow in `house.sun.hours`.

## Six regions that were tried

These services were asked for one public building each on 29 December 2026, without a key or an account. [The requests themselves](#the-requests) are at the end of this page.

| | Address | Outlines | Surface | Ground | What is left to do |
|---|---|---|---|---|---|
| **France** | yes | with heights | yes | yes | All four answered, from one provider. It looks like the least work of the six. Its buildings are blocks without a roof shape |
| **The Netherlands** | yes | with heights and roofs | yes | yes | The ground has holes under the buildings, to be filled in from around them |
| **North Rhine-Westphalia** | yes | yes | yes | yes | The outlines have no height: take the surface minus the ground |
| **New York City** | yes | with heights | a file of 36 MB | yes | The surface comes as laser points, to be made into a grid. Heights of buildings are in feet |
| **Switzerland** | yes | canton of Zürich | a file of 14 MB | a file of 16 MB | Outlines for the whole country come in a large 3D file, which was not opened |
| **Wallonia** | yes | yes | no | yes | The surface: its official grid is a download of 58 GB or more. Without it there is no sun |

Read the terms of a service before you use it, and its limits: [France](https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/limites-d-usage/), [the Dutch buildings](https://docs.3dbag.nl/en/copyright/), [North Rhine-Westphalia](https://www.govdata.de/dl-de/zero-2-0), [Switzerland](https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices), [Wallonia](https://geoportail.wallonie.be/files/documents/ConditionsSPW/LicServicesSPW.pdf).

## How to begin

There is no single place in the code yet where a region plugs in. The addresses of the Belgian services stand in the files below, and all the sums are in metres on Belgium's own grid, [Lambert 72](../house/sun/lambert.py). The first new region will make that place. [Open an issue](https://github.com/bahadirgezer/open-house/issues/new?template=1-region.yml) before you start, so that we agree on its shape.

- **An address** becomes a point on the building in [`house/registers.py`](../house/registers.py).
- **The outlines** of the buildings and streets round that point, as polygons in metres, are asked for in [`house/sun/maps.py`](../house/sun/maps.py). So are **the surface,** which is how high the roofs and trees are on a grid of about a metre, and **the ground,** where a grid of four metres is enough.
- **For the rooms,** [`house/sun/orient.py`](../house/sun/orient.py) asks for a photo from the air, and [`house/sun/views.py`](../house/sun/views.py) for the names of the streets.

### Notes on buying or renting

The skill and [`open-house rank`](parts.md#score-and-rank-your-listings) have [local notes](../plugins/open-house/skills/open-house/notes) for Belgium, the Netherlands, Germany, France, the United Kingdom and the United States. They use the file for the country where the home is. `open-house rank` goes by the `country` column of your list, and by `--country us` for homes that have none. For a condo in Ohio, the US notes explain why association dues usually come on top of the mortgage payment.

[Each rule has an official source](notes-sources.md). You can [add a rule or a country](../CONTRIBUTING.md#notes-on-buying-or-renting-where-you-live). For your own list, `--notes FILE` gives every home the same file, so keep the list to homes it applies to.

### Ads

A reader takes the ads from one property site. [The included readers](../house/sources) show the shape, and [the property sites](sources.md) says how a reader has to behave. Read the terms of the site first. Many forbid automated reading, and then you copy the ads yourself.

The daily search also needs the postcodes of the region with their outlines ([how Belgium's were made](../site/postcodes)), and its own bounds where the code now says that a place has to be in Belgium.

### What else is Belgian

- **The energy label.** Flanders and Brussels each have their own scale ([`house/judge.py`](../house/judge.py)). A label means nothing without the scale of its region.
- **VAT.** The judge is asked about VAT only when a live ad mentions it. The rates in [`house/vat.py`](../house/vat.py) are Belgian and don’t change with the country of the ad. Elsewhere, let `names` in that file return `False` before your first run, and VAT stays out of the price, and leave `only_home` in `config/my.toml` as it is. Other rates also need a change in the site, its table and the judge’s schema.
- **Words in the ads** for parking, extra costs and what a home has ([`house/parking.py`](../house/parking.py), [`house/words.py`](../house/words.py)). The price parser handles euro prices in Dutch, French and English, and some garage terms in German, Italian, Portuguese and Spanish. The file ranker calculates a euro total for Dutch, French and English only. The judges read an ad in any language that the model knows.
- **Money and time.** The site writes euros and square metres, and it keeps alerts back at night by the clock in Brussels.

## The requests

- **France:** [address](https://data.geopf.fr/geocodage/search?q=1+Place+de+la+Com%C3%A9die+Lyon&limit=1), [outlines](https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment&OUTPUTFORMAT=application/json&SRSNAME=EPSG:2154&BBOX=842561,6520247,842761,6520447,EPSG:2154), [surface](https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&CRS=EPSG:2154&BBOX=842561,6520247,842761,6520447&WIDTH=256&HEIGHT=256&FORMAT=image/geotiff&STYLES=&LAYERS=IGNF_LIDAR-HD_MNS_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93), [ground](https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&CRS=EPSG:2154&BBOX=842561,6520247,842761,6520447&WIDTH=256&HEIGHT=256&FORMAT=image/geotiff&STYLES=&LAYERS=IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93)
- **The Netherlands:** [address](https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=Museumstraat+1+Amsterdam&fq=type:adres&rows=1), [outlines](https://api.3dbag.nl/latest/features/collections/pand/items?bbox=120716,485801,120916,486001&limit=20), [surface](https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff&coverageId=dsm_05m&subset=x%28120716,120916%29&subset=y%28485801,486001%29&scalesize=x%28256%29,y%28256%29), [ground](https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff&coverageId=dtm_05m&subset=x%28120716,120916%29&subset=y%28485801,486001%29&scalesize=x%28256%29,y%28256%29)
- **North Rhine-Westphalia:** [address](https://ogc-api.nrw.de/gebref/v1/collections/gebref/items?f=json&gmd=K%C3%B6ln&str=Rathausplatz&hnr=2&crs=http://www.opengis.net/def/crs/EPSG/0/25832), [outlines](https://ogc-api.nrw.de/lika/v1/collections/gebaeude_bauwerk/items?f=json&bbox=356505,5644828,356705,5645028&bbox-crs=http://www.opengis.net/def/crs/EPSG/0/25832&crs=http://www.opengis.net/def/crs/EPSG/0/25832&limit=500), [surface](https://www.wcs.nrw.de/geobasis/wcs_nw_dom?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=nw_dom&FORMAT=image/tiff&SUBSET=x%28356505,356705%29&SUBSET=y%285644828,5645028%29&SCALESIZE=x%28256%29,y%28256%29), [ground](https://www.wcs.nrw.de/geobasis/wcs_nw_dgm?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=nw_dgm&FORMAT=image/tiff&SUBSET=x%28356505,356705%29&SUBSET=y%285644828,5645028%29&SCALESIZE=x%28256%29,y%28256%29)
- **New York City:** [address](https://geosearch.planninglabs.nyc/v2/search?text=476+5th+Avenue+New+York&size=1), [outlines](https://data.cityofnewyork.us/resource/5zhs-2jue.geojson?$where=within_box%28the_geom,40.75410,-73.98344,40.75230,-73.98106%29&$limit=500), [surface](https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/NY_New_York_CMGP_SANDY_LiDAR_15/NY_CMPG_2013/LAZ/USGS_LPC_NY_New_York_CMGP_SANDY_LiDAR_15_18TWL850105.laz), [ground](https://elevation.its.ny.gov/arcgis/rest/services/NYC_TopoBathymetric_2017_1_meter/ImageServer/exportImage?bbox=585813,4511759,586013,4511959&bboxSR=26918&imageSR=26918&size=256,256&format=tiff&pixelType=F32&f=image)
- **Switzerland:** [address](https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=Bahnhofplatz+15+8001+Zurich&type=locations&origins=address&limit=1&sr=2056), [outlines](https://maps.zh.ch/wfs/OGDZHWFS?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:ogd-0401_arv_basis_avzh_bodenbedeckung_f&SRSNAME=urn:ogc:def:crs:EPSG::2056&BBOX=2683081,1247871,2683281,1248071,urn:ogc:def:crs:EPSG::2056&OUTPUTFORMAT=application/json;%20subtype=geojson), [surface](https://data.geo.admin.ch/ch.swisstopo.swisssurface3d-raster/swisssurface3d-raster_2024_2683-1247/swisssurface3d-raster_2024_2683-1247_0.5_2056_5728.tif), [ground](https://data.geo.admin.ch/ch.swisstopo.swissalti3d/swissalti3d_2026_2683-1247/swissalti3d_2026_2683-1247_0.5_2056_5728.tif)
- **Wallonia:** [address](https://geoservices.wallonie.be/arcgis/rest/services/DONNEES_BASE/ICAR_ADR_PT/MapServer/1/query?where=ADR_NUMERO%3D%272%27+AND+RUE_NM%3D%27Place+du+March%C3%A9%27+AND+CODE_POSTAL%3D%274000%27&outFields=RUE_NM,ADR_NUMERO,CODE_POSTAL&outSR=31370&f=json), [outlines](https://geoservices.wallonie.be/arcgis/rest/services/TOPOGRAPHIE/PICC_VDIFF/MapServer/11/query?f=json&geometry=235256,148902,235456,149102&geometryType=esriGeometryEnvelope&inSR=31370&outSR=31370&spatialRel=esriSpatialRelIntersects&outFields=*&returnZ=true), [ground](https://tiles.mapterhorn.com/17/67566/44084.webp)
