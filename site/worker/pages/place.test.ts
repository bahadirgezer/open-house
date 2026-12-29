// The place, drawn: the figure on a home's page, the compare page and the opened map, from the
// place table, on real SQL. What is drawn must be true; what was not read says so.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browse, INPUT, post, session, setStep, setSteps, testDb, verdict } from '../lib/testdb.ts';
import { metresPerPixel, noiseRead, othersOf, placeOf, readings, scaleBar } from '../lib/place.ts';
import { centreOf } from './place.ts';
import { OWNER_HUNT } from '../people.ts';
import { PLACE_CSS } from '../lib/place-style.ts';
import { COVERS } from '../map/cover.ts';

type Env = Parameters<typeof browse>[0];
const T = 1_790_000_000_000;
const RUN = { id: 'r_1', kind: 'normal', started: T, finished: null, summary: null };
const VOOR = { id: 'p_voor', postcode: '2800', street: 'Voorbeeldsesteenweg', number: '12', lat: 51.04, lon: 4.47, price: 485000, status: 'for_sale', type: 'house' };
const RING = [[51.03979, 4.47009], [51.039805, 4.470135], [51.03994, 4.470061], [51.04007, 4.46999], [51.040055, 4.469945], [51.03979, 4.47009]];
/** Where a home's place was read, and whose maps cover it. */
const at = (h: { lat: number | null; lon: number | null }, region: string | null = 'be-vl') => ({ read_lat: h.lat, read_lon: h.lon, region });
const PLACE = {
  property_id: 'p_voor', looked_up_at: T - 60_000, ...at(VOOR), precision: 'exact', parcel_capakey: '12345A0001/00A000', parcel_ring: RING, parcel_m2: 110,
  parcel_source: 'Digitaal Vlaanderen, Adpf', garden_lat: 51.03988, garden_lon: 4.47007, noise_front: 'Lden7074', noise_garden: 'Lden5559',
  noise_source: 'Departement Omgeving, 2021', flood_plot: 0, flood_near: 2, flood_source: 'VMM, pluviaal 2023',
};
const MODEL = { ...VOOR, id: 'p_model', postcode: '2801', street: 'Modelsesteenweg', number: '34', lat: 51.027, lon: 4.501, price: 430000 };
const MODEL_PLACE = { ...PLACE, property_id: 'p_model', ...at(MODEL), garden_lat: 51.02696, garden_lon: 4.50067, noise_front: 'Lden5559', noise_garden: null, flood_plot: 0, flood_near: 3,
  parcel_ring: [[51.02697, 4.50082], [51.02699, 4.50109], [51.02703, 4.50108], [51.02698, 4.50048], [51.02694, 4.50049], [51.02697, 4.50082]] };
const GP = { ...VOOR, id: 'p_gp', postcode: '1000', street: 'Grand-Place', number: '1', lat: 50.84675, lon: 4.35246, price: 900000 };
const GP_PLACE = { property_id: 'p_gp', looked_up_at: T - 60_000, ...at(GP, 'be-bru'), precision: 'exact', noise_front: 'Lden0040', noise_source: 'Bruxelles Environnement, 2016' };
const KLAD = { ...VOOR, id: 'p_klad', postcode: '2800', street: 'Kladstraat', number: '5', lat: 51.0424, lon: 4.4987, price: 340000 };
const KLAD_PLACE = { property_id: 'p_klad', looked_up_at: T - 60_000, ...at(KLAD), precision: 'street' };
const NOPIN = { ...VOOR, id: 'p_nopin', postcode: '2800', street: 'Zonderpuntstraat', number: '8', lat: null, lon: null, price: 315000 };
const DRY = { ...VOOR, id: 'p_dry', street: 'Droogstraat', number: '1', lat: 51.035, lon: 4.5101 };
const DRY_PLACE = { ...PLACE, property_id: 'p_dry', ...at(DRY), garden_lat: null, garden_lon: null, noise_garden: null, noise_front: 'Lden5559', flood_plot: 0, flood_near: 0, parcel_ring: null };
const FAIL = { ...VOOR, id: 'p_fail', street: 'Faalstraat', number: '3' };
const FAIL_PLACE = { property_id: 'p_fail', looked_up_at: T - 60_000, ...at(FAIL), precision: 'exact', error: 'noise: timeout' };
const NEW = { ...VOOR, id: 'p_new', street: 'Nieuwstraat', number: '5' };
/** On the Centre's own point in Mechelen, and 400 m north of its station. Neither looked up. */
const SQUARE = { ...VOOR, id: 'p_square', street: 'Pleinstraat', number: '1', lat: 51.0282, lon: 4.4803 };
const TRACKS = { ...VOOR, id: 'p_tracks', street: 'Spoorstraat', number: '2', lat: 51.0211, lon: 4.4836 };

async function seeded(): Promise<{ env: Env; raw: any }> {
  const db = testDb();
  const res = await post(db.env, '/api/ingest', {
    run: RUN, properties: [VOOR, MODEL, GP, KLAD, NOPIN, DRY, FAIL, NEW, SQUARE, TRACKS],
    places: [PLACE, MODEL_PLACE, GP_PLACE, KLAD_PLACE, DRY_PLACE, FAIL_PLACE],
  });
  assert.equal(res.status, 200, await res.text());
  setSteps(db.raw, `id IN ('p_model', 'p_klad', 'p_dry')`, 'watching', 1);
  return db;
}
/** A page as it comes, every state of its maps in it: what is shown and, in templates, what the page's script can show in place. */
const raw = async (env: Env, path: string) => {
  const res = await browse(env, path, { headers: { cookie: await session(env) } });
  assert.equal(res.status, 200, `${path}: ${res.status}`);
  return res.text();
};
/** What a page shows: without the parts that wait, inert, for another state of a map (a template is never shown),
 *  without the page's script (which draws maps too, map/place-client.ts: its words are not the page's), and without
 *  what only that script reads: the map's own description (data-map), which names every layer it can draw, and the
 *  marks on the parts it shows and hides in place (data-when, data-card). */
const html = async (env: Env, path: string) => (await raw(env, path)).replace(/<template[^>]*>[^]*?<\/template>/g, '')
  .replace(/<script[^>]*>[^]*?<\/script>/g, '<script></script>').replace(/ data-map="[^"]*"/g, '').replace(/ data-(?:when|card)="[^"]*"/g, '');
/** The figure alone, from its id to the end of its source line. */
const figure = (page: string) => {
  const at = page.indexOf('id="place"');
  assert.ok(at > 0, 'the figure is on the page');
  return page.slice(at, page.indexOf('<h2', at));
};
const text = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the scale bar is the round length that fits in 110 px, from the latitude and the zoom', () => {
  // Independently: the equator is 40 075 016.686 m round; at 51.04 N a pixel of a 256 px
  // tile at zoom 17 is 40 075 016.686 × cos(51.04°) / (256 × 2^17) = 0.750967 m.
  assert.ok(Math.abs(metresPerPixel(51.04, 17) - 0.7509672) < 1e-6);
  assert.ok(Math.abs(metresPerPixel(0, 0) - 156543.0339) < 1e-3, 'the equator at zoom 0');
  const s17 = scaleBar(51.04, 17);
  assert.deepEqual([s17.metres, s17.label], [50, '50 m'], '110 px is 82.6 m: the bar is 50 m');
  assert.ok(Math.abs(s17.px - 66.581) < 0.01, `${s17.px}`);
  const s18 = scaleBar(51.04, 18);
  assert.deepEqual([s18.metres, s18.label], [25, '25 m'], '110 px is 41.3 m at 18');
  assert.ok(Math.abs(s18.px - 66.581) < 0.01);
  const s13 = scaleBar(51.04, 13);
  assert.deepEqual([s13.metres, s13.label], [1000, '1 km'], '110 px is 1 322 m at 13');
  assert.ok(Math.abs(s13.px - 83.226) < 0.01);
  assert.ok(Math.abs(scaleBar(50.84675, 17).px - 66.304) < 0.01, 'Brussels, a little further south: a little shorter');
});

test('the figure takes the place of "From the home": the map, the switch, the noise, the rain, the door to the map', async () => {
  const { env } = await seeded();
  const page = await html(env, '/p/p_voor');
  assert.ok(!page.includes('From the home'));
  const f = figure(page);
  const words = text(f);
  assert.match(words, /Where it is 2,7 km from Mechelen station/, 'the nearest major station first');
  assert.deepEqual([...f.matchAll(/class="nt">(\d)<\/text>/g)].map((m) => m[1]), ['1', '2'], 'numbered lines to Station and Centre');
  assert.match(words, /Lines to 1, Station, and 2, Centre\./, 'the note under the map says them; their km are in How far');
  assert.match(f, /<img class="tl b" src="\/tiles\/aerial\/18\/\d+\/\d+" alt="" loading="lazy"/, 'aerial at 17, drawn from 18');
  assert.match(f, /width:128px;height:128px/);
  assert.match(f, /class="plot-h"/, 'the plot outlined');
  assert.match(f, /<clipPath id="ck-p_voor"><path d="M[^"]+Z"\/><rect /, 'the flood map clipped to the plot and the front');
  assert.match(f, /<image href="\/tiles\/flood\/17\/\d+\/\d+"/);
  assert.match(f, /Bron: Luchtopnamen Digitaal Vlaanderen, flood, Bron: VMM, Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen/);
  assert.match(f, /<text x="[\d.]+" y="13.5">50 m<\/text>/, 'the scale bar');
  for (const [layer, label] of [['aerial', 'Aerial'], ['map', 'Map'], ['area', 'Area']]) {
    assert.ok(f.includes(`<a href="/p/p_voor?place=${layer}#place"${layer === 'aerial' ? ' class="on" aria-current="true"' : ''}>${label}</a>`), layer);
  }
  assert.match(words, /Road noise 70–74 dB at the front/);
  assert.match(f, /aria-label="Road noise, front 70–74 dB, garden 55–59 dB"/);
  assert.match(f, /class="dot"\/><text [^>]+>Garden<\/text>.*class="ring"\/><text [^>]+>Front<\/text>/, 'the front a ring and the garden a dot, as on the map and in its sheet');
  assert.match(words, /Rain: the street floods, a small chance; the plot does not\./);
  assert.match(f, /<span class="sq" style="background:#2b76e3">/);
  assert.match(f, /<a class="btn2" href="\/p\/p_voor\/map">/);
  assert.match(words, /Same scale for every home; distances in a straight line\. Noise: 2021 noise map, day and night together\. Rain: VMM, 2023\./);
  assert.ok(!/NaN|undefined|Infinity/.test(f), 'every number computed');
});

test('the switch shows the open map and the wider view, without script', async () => {
  const { env } = await seeded();
  const map = figure(await html(env, '/p/p_voor?place=map'));
  assert.match(map, /src="\/tiles\/plan-grey\/17\/\d+\/\d+"/, 'close in, in Flanders, the GRB\'s grey map, for the parcels');
  assert.ok(!map.includes('/tiles/osm-be/'), 'and nothing under it: where the GRB covers all the map, the open map would not show, and is not asked for');
  assert.match(map, /width:256px/);
  // Where the GRB may stop within the map, on Flanders' edge, OpenStreetMap Belgium's map is laid under it.
  const f = COVERS.f!, i = f.cells.indexOf('1'), k = 2 ** f.z;
  const lon = ((f.x0 + (i % f.w) + 0.5) / k) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (f.y0 + Math.floor(i / f.w) + 0.5)) / k))) * 180) / Math.PI;
  const edge = figure(await html(env, `/p/p_voor?place=map&zoom=17&at=${lat.toFixed(6)},${lon.toFixed(6)}`));
  assert.match(edge, /src="\/tiles\/osm-be\/17\/\d+\/\d+"/, 'OpenStreetMap Belgium\'s map on Flanders\' edge');
  assert.match(edge, /src="\/tiles\/plan-grey\/17\/\d+\/\d+"/, 'and the GRB over it');
  assert.ok(edge.lastIndexOf('/tiles/osm-be/') < edge.indexOf('/tiles/plan-grey/'), 'the open map first, under the GRB');
  assert.match(map, /class="map base"/);
  assert.match(map, /<small class="attr">Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen, flood, Bron: VMM<\/small>/, 'in Flanders the GRB covers the open map, which is credited where it shows');
  assert.ok(map.includes('<a href="/p/p_voor?place=map#place" class="on" aria-current="true">Map</a>'));
  const area = figure(await html(env, '/p/p_voor?place=area'));
  assert.match(area, /class="map base grey"/);
  assert.match(area, /src="\/tiles\/osm-be\/13\/\d+\/\d+"/, 'the wider view is the open map, further out, in grey');
  assert.ok(!area.includes('/tiles/plan-grey/'), 'the GRB is drawn from zoom 17 in, not at 13');
  assert.ok(area.includes('<small class="attr">Map data <a href="https://www.openstreetmap.org/copyright" rel="noreferrer noopener" target="_blank">© OpenStreetMap contributors</a>, tiles by <a href="https://www.champs-libres.coop" rel="noreferrer noopener" target="_blank">Champs-Libres</a></small>'), 'only the tiles and data that show are credited');
  assert.ok(!area.includes('/tiles/flood/'), 'no flood mark at this zoom');
  assert.ok(!area.includes('plot-h'));
  assert.ok((area.match(/class="other"/g) ?? []).length >= 2, 'his other homes as small dots');
  assert.match(area, /class="nt">2<\/text>/, 'Centre\'s line, numbered, in the wider view too');
  const areaBxl = figure(await html(env, '/p/p_gp?place=area'));
  assert.match(areaBxl, /src="\/tiles\/osm-be\/13\/\d+\/\d+"/, 'the same open map for a home in Brussels');
  assert.ok(!/urbis|UrbIS/.test(areaBxl), 'UrbIS\'s grey map is gone from its server, and with it from here');
  // The GRB is Flanders' own, clear in Brussels: a home there is not drawn with it, and it is not credited.
  const mapBxl = figure(await html(env, '/p/p_gp?place=map'));
  assert.match(mapBxl, /src="\/tiles\/osm-be\/17\//);
  assert.ok(!mapBxl.includes('/tiles/plan-grey/') && !mapBxl.includes('GRB'), 'no GRB for a home in Brussels');
  // Flanders' photos cover Brussels: its Aerial has them, and the satellite's picture, which they hide there, is neither
  // laid nor credited; it is where it shows: further out than the photos are drawn, or beyond what they cover.
  const aerialBxl = figure(await html(env, '/p/p_gp'));
  assert.match(aerialBxl, /src="\/tiles\/aerial\/18\//);
  assert.ok(!aerialBxl.includes('/tiles/cloudless/'), 'nothing under the photos where they cover all the map');
  assert.match(figure(await html(env, '/p/p_voor?zoom=14&at=50.75,4.5')), /src="\/tiles\/cloudless\/14\/[^]*src="\/tiles\/aerial\/15\//,
    'where they may stop within it, the satellite under them');
  assert.match(aerialBxl, /<small class="attr">Bron: Luchtopnamen Digitaal Vlaanderen<\/small>/);
  assert.match(figure(await html(env, '/p/p_gp?zoom=12')), /<small class="attr">EOxCloudless https:\/\/cloudless\.eox\.at by EOX IT Services GmbH \(Contains modified Copernicus Sentinel data 2025\), <a href="https:\/\/creativecommons\.org\/licenses\/by-nc-sa\/4\.0\/" rel="noreferrer noopener" target="_blank">CC BY-NC-SA 4\.0<\/a><\/small>/);
  assert.match(figure(await html(env, '/p/p_voor?zoom=14&at=50.75,4.5')), /<small class="attr">EOxCloudless [^<]+, <a href="https:\/\/creativecommons\.org\/licenses\/by-nc-sa\/4\.0\/" rel="noreferrer noopener" target="_blank">CC BY-NC-SA 4\.0<\/a>, Bron: Luchtopnamen Digitaal Vlaanderen, Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen<\/small>/,
    'both, where the frame takes in Wallonia, which the photos do not cover (and no flood, which is drawn from 16 in)');
  // Beside a list, the switch keeps the list and the home.
  const beside = await html(env, '/?p=p_voor&place=map');
  assert.ok(figure(beside).includes('src="/tiles/plan-grey/17/'), 'the list page reads the layer too');
  assert.match(figure(beside), /href="\/\?p=p_voor&amp;place=area#place"/);
});

test('a dry home has no blue at all, and its source line says no more than was read', async () => {
  const { env } = await seeded();
  const f = figure(await html(env, '/p/p_dry'));
  assert.ok(!f.includes('/tiles/flood/') && !f.includes('clipPath'));
  assert.ok(!f.includes('flood, Bron: VMM'));
  assert.match(text(f), /Rain: not flood-prone, here or in the street\./);
  assert.match(f, /<span class="sq nil"><\/span>/);
  assert.ok(!f.includes('plot-h'), 'no parcel: no outline');
  assert.ok(!f.includes('Garden'), 'no garden: the front alone');
});

test('a garden under the map\'s lowest band is a dashed ring, and said so', async () => {
  const { env } = await seeded();
  const f = figure(await html(env, '/p/p_model'));
  assert.match(f, /class="mq"\/><text [^>]+>Garden<\/text>/);
  assert.match(f, /aria-label="Road noise, front 55–59 dB, garden under 55 dB or not mapped"/);
  assert.match(text(f), /Rain: the street floods, a medium chance; the plot does not\./);
  assert.match(text(f), /the garden is under 55 dB or outside the map\. Rain: VMM, 2023\./);
});

test('every empty and failed state says what it is, never a guess and never a blank box', async () => {
  const { env } = await seeded();
  const none = text(figure(await html(env, '/p/p_nopin')));
  assert.match(none, /Its exact place is not known: no map, no distances, no noise or rain\./);
  assert.ok(!(await html(env, '/p/p_nopin')).includes('/p/p_nopin/map'), 'no door to a map');

  const street = figure(await html(env, '/p/p_klad'));
  assert.match(text(street), /Where it is Location approximate/);
  assert.match(street, /class="approx"/);
  assert.ok(!street.includes('class="mk-dot"'), 'no dot where the home is not known');
  assert.match(text(street), /Not read: the location is not exact\./, 'the home has a number now');
  assert.match(text(street), /Rain: not read\./);
  assert.match(text(street), /Same scale for every home; distances in a straight line\. ?$/);

  const bxl = figure(await html(env, '/p/p_gp'));
  assert.match(text(bxl), /Where it is 21 km from Mechelen station Map/, 'the nearest of the places\' own stations, however far');
  assert.match(text(figure(await html(env, '/p/p_tracks'))), /Where it is 0,4 km from Mechelen station 0\.4 km from Mechelen station/, 'as How far writes a km, never in metres');
  assert.match(text(figure(await html(env, '/p/p_square'))), /A line to 1, Station\./, 'none to Centre: the home is on the square itself');
  assert.match(text(bxl), /40 dB or less at the front/);
  assert.match(text(bxl), /Rain: no flood map for Brussels here\./);
  assert.match(text(bxl), /Noise: Bruxelles Environnement, 2016, day and night together\./);
  assert.ok(!bxl.includes('/tiles/flood/'));
  assert.match(figure(await html(env, '/p/p_gp?place=map')), /src="\/tiles\/osm-be\/17\//, 'Brussels on the open map');

  // Not read yet, whether the last try failed or none was made: the rows wait, unseen, for a reading.
  const failed = text(figure(await html(env, '/p/p_fail')));
  assert.doesNotMatch(failed, /Road noise|Rain|Not read/);
  const fresh = text(figure(await html(env, '/p/p_new')));
  assert.doesNotMatch(fresh, /Road noise|Rain|Not read/);
  assert.match(fresh, /Where it is 2,7 km from Mechelen station 2\.7 km from Mechelen station Map of [^,]*, aerial photo 1 2 .*Lines to 1, Station, and 2, Centre\./, 'the map and the lines need no lookup');
});

test('a figure that cannot be true is not drawn', async () => {
  const { env, raw } = await seeded();
  raw.exec(`UPDATE place SET parcel_ring = '[[51.03,4.47],[51.04,4.48]]' WHERE property_id = 'p_voor'`);   // not a ring
  const f = figure(await html(env, '/p/p_voor'));
  assert.ok(!f.includes('plot-h'));
  assert.match(f, /<clipPath id="ck-p_voor"><rect /, 'the flood mark round the front only');
  raw.exec(`UPDATE properties SET lat = 48.8566, lon = 2.3522 WHERE id = 'p_voor'`);                        // Paris
  const paris = figure(await html(env, '/p/p_voor'));
  assert.ok(!paris.includes('<img') && !paris.includes('/tiles/'));
  assert.match(text(paris), /not in Belgium/);
  raw.exec(`UPDATE properties SET street = '<script>alert(1)</script>', number = NULL, lat = 51.04, lon = 4.47 WHERE id = 'p_voor'`);
  // A row that claims a reading where the location is known to the street only: the table refuses it.
  assert.throws(() => raw.exec(`UPDATE place SET precision = 'street' WHERE property_id = 'p_voor'`), /CHECK/);
  raw.exec(`DELETE FROM place WHERE property_id = 'p_voor'`);
  raw.exec(`INSERT INTO place (property_id, looked_up_at, read_lat, read_lon, region, precision) VALUES ('p_voor', ${T}, 51.04, 4.47, 'be-vl', 'street')`);
  const odd = await html(env, '/p/p_voor');
  assert.ok(!odd.includes('<script>alert'), 'escaped');
  assert.match(figure(odd), /On &lt;script&gt;alert\(1\)&lt;\/script&gt;, number not placed/);
});

test('side by side: both maps at one scale, one noise strip, a rain line each', async () => {
  const { env } = await seeded();
  const page = await html(env, '/compare?a=p_voor&b=p_model');
  const at = page.indexOf('class="wf cmp-place"');
  assert.ok(at > 0);
  const part = page.slice(at, page.indexOf('</div><h2', at) > 0 ? page.indexOf('</div><h2', at) : undefined);
  assert.match(text(part), /Both places at one scale: the bar is 50 m in each\./);
  assert.equal((part.match(/<div class="map" role="group" aria-roledescription="map"/g) ?? []).length, 2);
  assert.equal((part.match(/>50 m<\/text>/g) ?? []).length, 2, 'the same bar in each');
  assert.match(part, /aria-label="Road noise at the front, Voorbeeldsesteenweg 70–74 dB, Modelsesteenweg 55–59 dB"/);
  assert.match(part, /class="dot"\/><text [^>]+>Voorbeeldsesteenweg<\/text>/);
  assert.match(part, /class="mk2"\/><text [^>]+>Modelsesteenweg<\/text>/);
  assert.match(text(part), /Voorbeeldsesteenweg: the street floods, a small chance; the plot does not\./);
  assert.match(text(part), /Modelsesteenweg: the street floods, a medium chance; the plot does not\./);
});

test('the opened map: the switch, the toggles and the legend for what is on, each a link', async () => {
  const { env } = await seeded();
  const open = await html(env, '/p/p_voor/map');
  assert.match(open, /<a class="back" href="\/p\/p_voor#place">/);
  assert.match(open, /src="\/tiles\/aerial\/19\/\d+\/\d+"/, 'zoom 18, drawn from 19');
  assert.match(open, /class="nt">2<\/text>/, 'Centre\'s line, numbered');
  assert.ok(!open.includes('class="lgd"'), 'nothing on, no legend');
  assert.ok(open.includes('<a href="/p/p_voor/map?noise=1" aria-pressed="false"><i></i>Noise</a>'));
  assert.ok(open.includes('<a href="/p/p_voor/map?zoom=19" aria-label="Closer">+</a>'));
  assert.match(open, />25 m<\/text>/);

  const noise = await html(env, '/p/p_voor/map?place=map&noise=1');
  assert.match(noise, /src="\/tiles\/plan-grey\/18\//);
  assert.match(noise, /class="tl ov ov-noise" src="\/tiles\/noise\/18\//);
  assert.match(noise, /class="plot-k"/);
  assert.deepEqual([...noise.matchAll(/class="nlab">([^<]+)</g)].map((m) => m[1]), ['Front', 'Garden'], 'the map names its two marks');
  assert.match(text(noise), /Road noise 70–74 front, 55–59 garden dB/);
  assert.ok(!noise.includes('Flood-prone from rain'), 'the legend shows only what is on');
  assert.match(noise, /Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen, Road noise 2021: Departement Omgeving, Agentschap Wegen en Verkeer, Stad Antwerpen, Stad Brugge, Stad Gent, Stad Leuven/);
  assert.ok(noise.includes('<a href="/p/p_voor/map?place=map" class="on" aria-pressed="true"><i></i>Noise</a>'), 'tapped again, it goes off');

  const flood = await html(env, '/p/p_voor/map?place=map&flood=1');
  assert.match(flood, /src="\/tiles\/flood\/18\//);
  assert.match(text(flood), /Flood-prone from rain The street/);
  assert.match(text(flood), /A small chance, with climate change A small chance A medium chance/);
  assert.ok(!flood.includes('Road noise 70'));

  const area = await html(env, '/p/p_voor/map?place=area&tap=p_model');
  assert.match(area, /src="\/tiles\/osm-be\/12\//, 'fitted to his other homes: Modelsesteenweg 34, 2,6 km off, is in the smallest frame at 12, not at 13');
  assert.match(area, /class="other sel"/);
  assert.match(area, /class="pin sel">Modelsesteenweg 34<\/text>/);
  assert.match(area, /class="pin">€ ?[\d.,]+<\/text>/, 'the others with their price');
  assert.match(area, /<a class="card2" href="\/p\/p_model">/);
  assert.match(text(area), /Front 55–59 dB\. Rain: the street, not the plot\./);
  assert.match(area, /href="\/p\/p_voor\/map\?place=map&amp;noise=1"/, 'Noise from the wider view goes to the map');

  const bxl = await html(env, '/p/p_gp/map?flood=1');
  assert.ok(!bxl.includes('/tiles/flood/'), 'no flood map for Brussels');
  assert.match(bxl, /<span class="off" aria-disabled="true"><i><\/i>Flood<\/span>/);
  assert.match(text(bxl), /No flood map for Brussels here\./);
  assert.match(await html(env, '/p/p_gp/map?noise=1'), /src="\/tiles\/noise-bxl\/18\//);

  const street = await html(env, '/p/p_klad/map?place=map&noise=1');
  assert.ok(!street.includes('class="nlab"') && !street.includes('class="gdn"'), 'no name and no garden point where the home is not placed');
  assert.match(street, /class="approx"/);

  const near = await html(env, '/p/p_voor/map?zoom=19');
  assert.ok(near.includes('<a href="/p/p_voor/map?zoom=20" aria-label="Closer">+</a>'), 'closer than 19: Flanders\' photos go to 20');
  assert.match(near, /src="\/tiles\/aerial\/20\//, 'zoom 19, drawn from 20');
  const close = await html(env, '/p/p_voor/map?zoom=20');
  assert.match(close, /<span class="off" aria-hidden="true">\+<\/span>/, 'no closer than 20');
  assert.match(close, /src="\/tiles\/aerial\/20\//, 'as close as the photos go, drawn at their own size');
  assert.match(await html(env, '/p/p_voor/map?zoom=99'), /src="\/tiles\/aerial\/19\//, 'a zoom out of range is the default');
  // Out as far as the world: the satellite's picture of it, and the open map's, and nothing further out.
  const world = await html(env, '/p/p_voor/map?zoom=0');
  assert.match(world, /<span class="off" aria-hidden="true">−<\/span>/, 'no further out than the world');
  assert.ok(world.includes('<a href="/p/p_voor/map?zoom=1" aria-label="Closer">+</a>'));
  assert.deepEqual([...new Set([...world.matchAll(/src="\/tiles\/([a-z-]+\/\d+)\//g)].map((m) => m[1]))], ['cloudless/1'], 'the world from space, drawn from zoom 1');
  assert.ok(!world.includes('/tiles/aerial/'), 'Flanders\' photos are drawn from zoom 13 in');
  assert.match(world, /<small class="attr">EOxCloudless [^<]+, <a href="https:\/\/creativecommons\.org\/licenses\/by-nc-sa\/4\.0\/" rel="noreferrer noopener" target="_blank">CC BY-NC-SA 4\.0<\/a><\/small>/);
  const worldMap = await html(env, '/p/p_voor/map?place=map&zoom=0');
  assert.deepEqual([...new Set([...worldMap.matchAll(/src="\/tiles\/([a-z-]+\/\d+\/\d+\/\d+)"/g)].map((m) => m[1]))], ['osm-be/0/0/0'], 'the world on one tile, laid side by side round it');
  assert.match(worldMap, />5\.000 km<\/text>/, 'the scale bar in thousands');
  assert.match(text(await html(env, '/p/p_nopin/map')), /No map Its exact place is not known/);
  for (const [name, pg] of [['noise', noise], ['area', area], ['flood', flood]]) assert.ok(!/NaN|undefined|Infinity/.test(pg.slice(0, pg.indexOf('<script'))), `${name}: ${/[^]{0,200}(NaN|undefined|Infinity)[^]{0,60}/.exec(pg)?.[0]}`);
});

test('the opened map is behind the session, and follows a merged home', async () => {
  const { env } = await seeded();
  const res = await browse(env, '/p/p_voor/map');
  assert.equal(res.status, 303);
  await post(env, '/api/ingest', { run: RUN, merges: [{ from: 'p_new', into: 'p_voor' }] });
  const moved = await browse(env, '/p/p_new/map?place=map', { headers: { cookie: await session(env) } });
  assert.deepEqual([moved.status, moved.headers.get('location')], [303, '/p/p_voor/map?place=map']);
});

// A price with no room over its dot goes beside it or under it, or is left off (map/labels-clear.test.ts). Two homes at
// one point are one spot, and a second price beside it could not say which home it names: the nearer one's is drawn.
test('on the wider view, two homes on one spot draw one price; both dots stay', async () => {
  const { env, raw } = await seeded();
  await post(env, '/api/ingest', { run: RUN, properties: [{ ...MODEL, id: 'p_twin', number: '36', price: 431000 }] });
  setStep(raw, 'p_twin', 'watching', 1);
  const area = await html(env, '/p/p_voor/map?place=area');
  assert.equal((area.match(/r="5.5" class="other"/g) ?? []).length >= 3, true);
  assert.equal((area.match(/€ ?430\.000<\/text>|€ ?431\.000<\/text>/g) ?? []).length, 1, 'two homes on one spot: one price');
  const tapped = await html(env, '/p/p_voor/map?place=area&tap=p_twin');
  assert.match(tapped, /class="pin sel">Modelsesteenweg 36<\/text>/, 'the tapped one is always named');
});

// ---------------------------------------------------------------- not read is never a reading
//
// Every stored state below is one the lookup tool can write. In each, something was not read,
// and the page must say so: never "under 55 dB", "not flood-prone", "quiet" or "dry".

const NOT = /under 55|or not mapped|outside the map|not flood-prone|Not here|not here|does not|quiet/i;
const READ_NOISE = { noise_source: 'Departement Omgeving, 2021' };
const NO_FACTS = { parcel_capakey: null, parcel_ring: null, parcel_m2: null, parcel_source: null, garden_lat: null, garden_lon: null,
  noise_front: null, noise_garden: null, noise_source: null, flood_plot: null, flood_near: null, flood_source: null };
/** One home on Proefstraat with this place, read where the home stands, and 300 m north of it
 *  his other home on Buurstraat, never looked up: both on his shortlist. */
async function one(place: Record<string, unknown>, home: Record<string, unknown> = {}): Promise<Env> {
  const { env, raw } = testDb();
  const h = { ...VOOR, id: 'p_one', street: 'Proefstraat', number: '7', lat: 51.041, lon: 4.485, ...home } as typeof VOOR;
  const near = { ...h, id: 'p_near', street: 'Buurstraat', number: '1', lat: h.lat + 0.0027 };
  const row = { property_id: 'p_one', looked_up_at: T - 60_000, ...at(h), precision: 'exact', ...place, read_lat: h.lat, read_lon: h.lon };
  const res = await post(env, '/api/ingest', { run: RUN, properties: [h, near], places: [row] });
  assert.equal(res.status, 200, await res.text());
  setSteps(raw, 'true', 'watching', 1);
  return env;
}
/** The four places a home's noise and rain are said: its figure, its opened map with both layers
 *  on, its card on another home's wider view, and its side of a comparison. */
async function said(env: Env, onTheWiderView = true): Promise<{ fig: string; open: string; card: string; cmp: string; all: string }> {
  const fig = text(figure(await html(env, '/p/p_one')));
  const openPage = await html(env, '/p/p_one/map?place=map&noise=1&flood=1');
  const open = text(openPage.slice(openPage.indexOf('<div class="om"'), openPage.indexOf('<script')));
  // A home too far from its city falls off the other home's wider view, and has no card there.
  const wide = onTheWiderView ? await html(env, '/p/p_near/map?place=area&tap=p_one') : '';
  const cardAt = wide.indexOf('<a class="card2"');
  assert.ok(cardAt > 0 || !onTheWiderView, 'the tapped home has its card');
  const card = onTheWiderView ? text(wide.slice(cardAt, wide.indexOf('</a>', cardAt))) : '';
  const page = await html(env, '/compare?a=p_one&b=p_near');
  const from = page.indexOf('class="wf cmp-place"');
  const cmpHtml = page.slice(from, page.indexOf('</div><h2', from) > 0 ? page.indexOf('</div><h2', from) : undefined);
  // From the noise strip on, without the maps; the other home, never looked up, says only "not read".
  // A row neither home has a reading for yet is not drawn: then this says nothing of it.
  const first = ['Road noise at the front</span>', 'Rain</span>'].map((h) => cmpHtml.indexOf(h)).find((i) => i >= 0);
  const tail = first === undefined ? '' : cmpHtml.slice(first);
  const cmp = `${/aria-label="(Road noise at the front[^"]*)"/.exec(cmpHtml)?.[1] ?? ''} ${text(tail.slice(0, tail.indexOf('</div>')))}`
    .replace(/Not read for Buurstraat\.|Buurstraat: not read yet\./g, '');
  return { fig, open, card, cmp, all: [fig, open, card, cmp].join(' | ') };
}

for (const [name, street, precision, head, reason, number = null] of [
  ['a street without a number', 'Proefstraat', 'street', 'On Proefstraat, number not placed', 'the agency gives the street, not the home'],
  ['only a town', null, 'street', 'No street given', 'the ad gives no street'],
  ['a blank street', '  ', 'street', 'No street given', 'the ad gives no street'],
  ['a hidden street', 'non communiquée', 'street', 'No street given', 'the ad gives no street'],
  ['no precision and no street', null, 'none', 'No street given', 'the ad gives no street'],
  ['a number since the lookup', 'Proefstraat', 'street', 'Location approximate', 'the location is not exact', '7'],
  ['no precision with a street', 'Proefstraat', 'none', 'Location approximate', 'the location is not exact'],
] as const) {
  test(`${name}: the figure, overlay, card and comparison say what is known`, async () => {
    const s = await said(await one({ precision }, { street, number }));
    assert.ok(s.fig.includes(`Where it is ${head}`));
    assert.ok(s.fig.includes(`Road noise Not read: ${reason}. Rain: not read.`));
    assert.ok(s.open.includes(`${reason[0]!.toUpperCase()}${reason.slice(1)}: nothing is read at the point.`));
    assert.ok(s.card.includes(`Not read: ${reason}.`));
    assert.match(s.open, /Flood-prone from rain Not read/);
    assert.match(s.cmp, /Rain (Proefstraat|The first home): not read\./);
    assert.doesNotMatch(s.cmp, /same reason/);
    assert.match(s.fig, /drawn as a ring of 90 m/);
    if (head.startsWith('On ')) assert.match(s.fig, /the location known to the street only/);
    else assert.doesNotMatch(s.all, /known to the street|number not placed|agency gives the street/);
  });
}

test('the home kept its street but its current ad gives none', async () => {
  const env = await one({ precision: 'street' }, { number: null });
  const ad = { property_id: 'p_one', key: 'site-a:1', source: 'site-a', source_id: '1', url: 'https://portal.test/1', data: { street: null } };
  const res = await post(env, '/api/ingest', { run: RUN, listings: [ad] });
  assert.equal(res.status, 200, await res.text());
  const s = await said(env);
  assert.match(s.fig, /Not read: the ad gives no street\. Rain: not read\./);
  assert.match(s.open, /The ad gives no street: nothing is read at the point\./);
  assert.match(s.card, /Proefstraat Not read: the ad gives no street\./);
  assert.doesNotMatch(s.all, /agency gives the street/);
  const named = { ...ad, key: 'site-a:2', source_id: '2', url: 'https://portal.test/2', data: { street: 'Proefstraat' } };
  const again = await post(env, '/api/ingest', { run: RUN, listings: [named] });
  assert.equal(again.status, 200, await again.text());
  assert.match((await said(env)).fig, /Not read: the agency gives the street, not the home\./);
});

test('the front timed out and the garden answered: noise was not read, and nothing says "under 55"', async () => {
  const s = await said(await one({ ...PLACE, property_id: 'p_one', parcel_ring: null, garden_lat: 51.04095, garden_lon: 4.48505, noise_front: null, noise_garden: 'Lden5559', noise_source: null,
    error: 'noise at the front: no answer (no answer in 30 s)' }));
  assert.doesNotMatch(s.all.replace(/the plot does not/g, ''), NOT);
  assert.doesNotMatch(s.fig, /Road noise/, 'not read yet: no row until there is a reading');
  assert.doesNotMatch(s.fig, /Noise: 2021 noise map/, 'no source line for a map that was not read');
  assert.match(s.open, /Road noise Not read/);
  assert.doesNotMatch(s.open, /Front|Garden/, 'no mark is named: nothing was read at either');
  assert.match(s.card, /Noise not read\./);
  assert.doesNotMatch(s.cmp, /Road noise|Not read for/, 'side by side, neither home has a noise yet: no row');
});

test('the front answered and the garden timed out: the garden is not "under 55"', async () => {
  const s = await said(await one({ ...PLACE, property_id: 'p_one', parcel_ring: null, garden_lat: 51.04095, garden_lon: 4.48505, noise_front: 'Lden7074', noise_garden: null, noise_source: null,
    error: 'noise in the garden: no answer (no answer in 30 s)' }));
  assert.doesNotMatch(s.all.replace(/the plot does not/g, ''), NOT);
  assert.doesNotMatch(s.fig, /Road noise/, 'not read yet: no row until there is a reading');
  assert.doesNotMatch(s.open, /Garden /);
  assert.match(s.open, /Road noise Not read/);
});

test('a home outside Flanders and Brussels: no noise or flood map covers it, and the page says so; the open map and the satellite do', async () => {
  const env = await one({ ...NO_FACTS, region: null }, { postcode: '1300', lat: 50.717, lon: 4.608 });   // Wavre
  const s = await said(env, false);
  assert.doesNotMatch(s.all, NOT);
  assert.doesNotMatch(s.all, /noise map,|Bruxelles Environnement|VMM/, 'no source is named for what no source covers');
  assert.match(s.fig, /No noise or flood map covers this place: it is outside Flanders and Brussels\./);
  assert.match(s.fig, /Rain: no flood map covers this place\./);
  assert.match(s.open, /No noise or flood map covers this place\./);
  assert.match(s.cmp, /No noise map covers Proefstraat\./);
  assert.match(s.cmp, /Proefstraat: no flood map covers this place\./);
  assert.doesNotMatch(s.fig, /Not read yet/, 'it was looked at: there is nothing to read');
  // Neither layer can be laid over it, and neither is asked for, whatever the address says: on the Map view or on the Aerial one.
  const open = await html(env, '/p/p_one/map?place=map&noise=1&flood=1');
  const photo = await html(env, '/p/p_one/map?noise=1&flood=1');
  for (const pg of [open, photo]) assert.ok(!/\/tiles\/(noise|flood)/.test(pg), 'no noise or flood tile is asked for');
  assert.ok(!photo.includes('class="lgd"') && !photo.includes('class="hatch"'), 'and no legend of a layer that cannot be on');
  assert.match(open, /<span class="off" aria-disabled="true"><i><\/i>Noise<\/span><span class="off" aria-disabled="true"><i><\/i>Flood<\/span>/);
  // What covers it is drawn: the open map, and the satellite's picture, since no photo of Flanders' reaches it. Neither the photos nor
  // the GRB are asked for, being clear here, nor credited; and the Aerial says what it is instead.
  const tiles = (pg: string) => [...new Set([...pg.matchAll(/src="\/tiles\/([a-z-]+\/\d+)\//g)].map((m) => m[1]))];
  // The opened map's wider view at the zoom that fits his other homes round it (KIT.fitZoom), the figure's at 13.
  for (const [layer, fig, opened] of [['aerial', 'cloudless/14', 'cloudless/14'], ['map', 'osm-be/17', 'osm-be/18'], ['area', 'osm-be/13', 'osm-be/15']]) {
    const f = figure(await html(env, `/p/p_one?place=${layer}`));
    assert.deepEqual(tiles(f), [fig], `${layer}: the figure's tiles`);
    const o = await html(env, `/p/p_one/map?place=${layer}`);
    assert.deepEqual(tiles(o), [opened], `${layer}: the opened map's`);
    for (const pg of [f, o]) {
      assert.doesNotMatch(pg, /Digitaal Vlaanderen/, `${layer}: nothing of Flanders' is credited`);
      assert.equal(/No aerial photo reaches here: the Aerial is a satellite(&#39;|')s picture, 10 m to a pixel\./.test(text(pg)), layer === 'aerial', `${layer}: what the Aerial is, said on it alone`);
    }
  }
  const plain = figure(await html(env, '/p/p_one'));
  assert.match(plain, /src="\/tiles\/cloudless\/14\//, 'the figure as it opens, with no layer named');
  assert.match(text(plain), /Where it is 35 km from Mechelen station/, 'where it is, in a straight line, is said as ever');
  assert.ok(!/NaN|undefined|Infinity/.test(plain));
  // Side by side, its half is drawn the same way, and the other home's, 300 m from it, never looked up: what covers a
  // place is the map's own (map/cover.ts), not what was read there.
  const cmp = await html(env, '/compare?a=p_one&b=p_near');
  const [, mine, theirs] = cmp.slice(cmp.indexOf('class="wf cmp-place"')).split('<p class="sig-h">');
  assert.deepEqual(tiles(mine!), ['cloudless/14']);
  assert.deepEqual(tiles(theirs!), ['cloudless/14']);
  // On another home's wider view its card says the same (a row the run stored as in neither region, drawn near enough to be on that view).
  const near = await said(await one({ ...NO_FACTS, region: null }));
  assert.match(near.card, /No noise or flood map covers this place\./);
  assert.doesNotMatch(near.card, NOT);
});

test('no plot read and a dry street: the street is said, the plot is "not read", never "not flood-prone here"', async () => {
  const s = await said(await one({ ...NO_FACTS, ...READ_NOISE, noise_front: 'Lden5559', flood_near: 0, flood_source: 'VMM, pluviaal 2023' }));
  assert.doesNotMatch(s.all, /not flood-prone, here|Not here|not here/);
  assert.match(s.fig, /Rain: the street is not flood-prone; the plot was not read\./);
  assert.match(s.open, /Flood-prone from rain Not in the street; the plot not read/);
  assert.match(s.card, /Rain: not in the street; the plot not read\./);
  assert.match(s.cmp, /Proefstraat: the street is not flood-prone; the plot was not read\./);
});

test('no plot read and a street that floods: the plot is "not read", never "does not"', async () => {
  const s = await said(await one({ ...NO_FACTS, ...READ_NOISE, noise_front: 'Lden5559', flood_near: 2, flood_source: 'VMM, pluviaal 2023' }));
  assert.doesNotMatch(s.all, /the plot does not|not the plot/);
  assert.match(s.fig, /Rain: the street floods, a small chance; the plot was not read\./);
  assert.match(s.open, /Flood-prone from rain The street; the plot not read/);
  assert.match(s.card, /Rain: the street; the plot not read\./);
});

test('a dry plot and a street lookup that failed: the street is "not read"', async () => {
  const s = await said(await one({ ...PLACE, property_id: 'p_one', parcel_ring: null, garden_lat: null, garden_lon: null, noise_garden: null, flood_plot: 0, flood_near: null,
    error: 'flood in the street: no answer (HTTP 503)' }));
  assert.doesNotMatch(s.all, /here or in the street|Not here|not here/);
  assert.match(s.fig, /Rain: the plot is not flood-prone; the street was not read\./);
  assert.match(s.open, /Flood-prone from rain Not on the plot; the street not read/);
  assert.match(s.card, /Rain: not on the plot; the street not read\./);
});

test('a plot that floods and a street not read: the plot is said, the street is "not read"', async () => {
  const s = await said(await one({ ...PLACE, property_id: 'p_one', parcel_ring: null, garden_lat: null, garden_lon: null, noise_garden: null, flood_plot: 3, flood_near: null,
    error: 'flood in the street: no answer (HTTP 503)' }));
  assert.match(s.fig, /Rain: part of the plot is flood-prone, a medium chance; the street was not read\./);
  assert.match(s.open, /Flood-prone from rain Part of the plot; the street not read/);
});

test('every lookup failed: the opened map says not read; the figure, the card and side by side wait for a reading', async () => {
  const s = await said(await one({ ...NO_FACTS, error: 'the plot: no answer (no answer in 30 s); noise at the front: no answer (no answer in 30 s); flood in the street: no answer (no answer in 30 s)' }));
  assert.doesNotMatch(s.all, NOT);
  assert.doesNotMatch(s.fig, /Road noise|Rain/, 'nothing read yet: no row for either until there is a reading');
  assert.match(s.open, /Road noise Not read/);
  assert.match(s.open, /Flood-prone from rain Not read/);
  assert.doesNotMatch(s.open, /Front /, 'no "Front under 55" beside the home');
  assert.doesNotMatch(s.card, /Not read|Front|Rain/, 'the card names the home and says nothing it has not read');
  assert.equal(s.cmp.trim(), '', 'side by side, neither home has a reading: neither row');
});

test('what was read is still said: a quiet front on Flanders\' map is "under 55 dB or not mapped", a dry home is dry', async () => {
  const s = await said(await one({ ...NO_FACTS, ...READ_NOISE, parcel_capakey: '12345A0001/00A001', parcel_source: 'Adpf', flood_plot: 0, flood_near: 0, flood_source: 'VMM, pluviaal 2023' }));
  assert.match(s.fig, /Road noise Under 55 dB or not mapped at the front/);
  assert.match(s.fig, /the front is under 55 dB or outside the map/);
  assert.match(s.fig, /Rain: not flood-prone, here or in the street\./);
  assert.match(s.open, /Road noise Front under 55 dB or not mapped /, 'the legend');
  assert.match(s.open, / Front \+ −/, 'and the map names the mark, with no reading beside it');
  assert.doesNotMatch(s.all, /under 55(?! dB or (not mapped|outside the map))/i);
  assert.match(s.open, /Flood-prone from rain Not here/);
  assert.match(s.card, /Front under 55 dB or not mapped\. Rain: not here\./);
});

test('Brussels: its own words for a point its map has no value at, and never a flood reading', async () => {
  const gp = { postcode: '1000', street: 'Kleerkopersstraat', number: '2', lat: 50.84712, lon: 4.35312 };
  const s = await said(await one({ ...NO_FACTS, region: 'be-bru', noise_source: 'Bruxelles Environnement, 2016' }, gp));
  assert.doesNotMatch(s.all, /under 55|55 dB/, 'Brussels\' map starts far below 55: no value is not "under 55"');
  assert.match(s.fig, /Road noise The noise map has no value at this point\./);
  assert.match(s.fig, /Rain: no flood map for Brussels here\./);
  assert.match(s.card, /Front: no value on the map\. No flood map here\./);
});

test('side by side, a home whose noise was not read is not on the strip, and is named as not read', async () => {
  const { env } = await seeded();
  const page = await html(env, '/compare?a=p_voor&b=p_fail');
  const part = page.slice(page.indexOf('class="wf cmp-place"'));
  assert.match(part, /aria-label="Road noise at the front, Voorbeeldsesteenweg 70–74 dB"/, 'the strip names only the home that was read');
  assert.ok(!/class="mk2"/.test(part.slice(0, part.indexOf('<p class="srow"><span>Rain'))), 'no ring for the home that was not');
  assert.match(text(part), /Not read for Faalstraat\./);
  assert.match(text(part), /Faalstraat: not read yet\./);
});

test('the noise legend is the legend of the map that is drawn: Brussels\' eight bands over Brussels\' tiles, Flanders\' five over Flanders\'', async () => {
  const { env } = await seeded();
  const legend = (page: string) => /<div class="lgb[^"]*">(.*?)<\/div>/.exec(page)![1]!;
  const bands = (page: string) => [...legend(page).matchAll(/<span style="background:(#[0-9A-F]{6})"[^>]*>([^<]+)<\/span>/g)].map((m) => `${m[2]!.replace('&lt;', '<').replace('&gt;', '>')} ${m[1]}`);
  const bxl = await html(env, '/p/p_gp/map?noise=1');
  assert.match(bxl, /class="tl ov ov-noise" src="\/tiles\/noise-bxl\/18\//);
  // Bruxelles Environnement's own legend for noise_road_lden_16, top to bottom.
  assert.deepEqual(bands(bxl), ['<45 #92CC66', '45–50 #E5FF51', '50–55 #F2DE00', '55–60 #EDA137', '60–65 #DD3E36', '65–70 #4E7CB5', '70–75 #AD659B', '>75 #7D7D7D']);
  assert.match(bxl, /Road noise 2016 © Bruxelles Environnement, CC BY/);
  const vl = await html(env, '/p/p_voor/map?noise=1');
  assert.match(vl, /class="tl ov ov-noise" src="\/tiles\/noise\/18\//);
  assert.deepEqual(bands(vl), ['55–59 #FFF173', '60–64 #FFBF00', '65–69 #FF7700', '70–74 #E60000', '75+ #A80000']);
  // The stored region decides, not the postcode: a home the run found to be in Flanders under a Brussels postcode gets Flanders' map and legend.
  const { env: odd } = testDb();
  const home = { ...VOOR, id: 'p_odd', postcode: '1000', street: 'Grensstraat', number: '4' };
  await post(odd, '/api/ingest', { run: RUN, properties: [home], places: [{ ...PLACE, property_id: 'p_odd' }] });
  const page = await html(odd, '/p/p_odd/map?noise=1&flood=1');
  assert.match(page, /src="\/tiles\/noise\/18\//);
  assert.equal(bands(page).length, 5);
  assert.match(page, /src="\/tiles\/flood\/18\//, 'and its flood map');
  assert.ok(!page.includes('No flood map for Brussels'));
});

test('the legend of a layer that is on says what hatching means: that part of the map was not read', async () => {
  const { env } = await seeded();
  const key = /Hatched: not read, the map did not load there\./;
  assert.doesNotMatch(text(await html(env, '/p/p_voor/map')), key, 'nothing laid over the map: nothing to explain');
  assert.doesNotMatch(text(await html(env, '/p/p_voor/map?place=area')), key);
  for (const on of ['noise=1', 'flood=1', 'noise=1&flood=1']) {
    const page = await html(env, `/p/p_voor/map?place=map&${on}`);
    assert.equal((text(page).match(new RegExp(key, 'g')) ?? []).length, 1, `${on}: said once`);
    assert.match(page, /<p class="hatch"><i><\/i>/, 'with the hatching itself beside the words');
  }
  assert.match(text(await html(env, '/p/p_gp/map?noise=1')), key, 'Brussels too');
});

// ---------------------------------------------------------------- the wider view: his other homes

/** The other homes drawn on a home's opened wider view, by the name each dot answers to. */
const dots = (page: string) => [...page.matchAll(/<a href="[^"]*" aria-label="([^",]+)[^"]*"><circle [^>]*class="hit"/g)].map((m) => m[1]!);

test('the wider view leaves out the homes he passed on or turned down, as every other list does', async () => {
  const { env, raw } = await seeded();
  const lane = (id: string, street: string, east: number) => ({ ...VOOR, id, street, number: '1', lon: VOOR.lon + east });
  const res = await post(env, '/api/ingest', {
    run: RUN, inputs: [INPUT],
    properties: [lane('p_keep', 'Blijfstraat', 0.004), lane('p_pass', 'Passeerstraat', 0.005), lane('p_down', 'Neestraat', 0.006), lane('p_back', 'Tochstraat', 0.007),
      lane('p_cold', 'Kilstraat', 0.008)],
    verdicts: [verdict({ property_id: 'p_keep', tier: 'maybe' }), verdict({ property_id: 'p_pass', tier: 'maybe' }), verdict({ property_id: 'p_down', tier: 'opportunity' }),
      verdict({ property_id: 'p_back', tier: 'opportunity' }), verdict({ property_id: 'p_cold', tier: 'no' })],
  });
  assert.equal(res.status, 200, await res.text());
  setStep(raw, 'p_pass', 'passed', 2);
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_down', 5, -1)`);
  // He said no and took it back: the answer that stands is none, and the home is still his to see.
  raw.exec(`INSERT INTO reactions (property_id, at, thumb, undone_at) VALUES ('p_back', 5, -1, 6)`);
  // A home on his shortlist he then turned down is not one of "his other homes" either.
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_dry', 5, -1)`);
  const shown = dots(await html(env, '/p/p_voor/map?place=area'));
  assert.deepEqual([...shown].sort(), ['Modelsesteenweg 34', 'Kladstraat 5', 'Blijfstraat 1', 'Tochstraat 1'].sort(),
    'the shortlist and the homes judged worth a look; not the passed, the turned down, the judged "no"');
  assert.equal((figure(await html(env, '/p/p_voor?place=area')).match(/class="other"/g) ?? []).length, 4, 'the same homes in the figure');
  const tapped = await html(env, '/p/p_voor/map?place=area&tap=p_pass');
  assert.ok(!tapped.includes('class="card2"'), 'a home he passed on cannot be tapped into view by its id');
});

// With one dot a flat, the flats at one address would sit on each other and only the top one could be
// tapped. The lists fold them into one row an address (lib/fold.ts); the map does as they do.
test('on the wider view, the flats at one address are one dot, named by the address and counted, and a tap on it shows each of them', async () => {
  const { env, raw } = await seeded();
  const flat = (id: string, box: string, price: number) => ({ ...VOOR, id, type: 'apartment', street: 'Blokstraat', number: '7', box, lon: VOOR.lon + 0.004, price });
  const res = await post(env, '/api/ingest', { run: RUN, properties: [flat('p_f1', '1', 300000), flat('p_f2', '2', 280000), flat('p_f3', '3', 310000)] });
  assert.equal(res.status, 200, await res.text());
  setSteps(raw, `id IN ('p_f1', 'p_f2', 'p_f3')`, 'watching', 1);
  const page = await html(env, '/p/p_voor/map?place=area');
  const at = [...page.matchAll(/<a href="([^"]*)" aria-label="(Blokstraat 7[^"]*)"/g)];
  assert.equal(at.length, 1, 'one dot for the address');
  assert.match(at[0]![2]!, /^Blokstraat 7, 3 homes, from € ?280\.000$/, 'named by its street and number, its homes counted, the lowest price "from"');
  assert.match(page, /class="cnt">3<\/text>/, 'the count on the dot');
  assert.deepEqual(dots(page).filter((d) => d.startsWith('Blokstraat')), ['Blokstraat 7'], 'and the flats are not drawn one by one under it');
  const tap = /[?&]tap=([A-Za-z0-9_]+)/.exec(at[0]![1]!.replace(/&amp;/g, '&'))![1]!;
  const tapped = await html(env, `/p/p_voor/map?place=area&tap=${tap}`);
  assert.match(text(tapped), /3 flats at Blokstraat 7/, 'a tap says what is there');
  for (const id of ['p_f1', 'p_f2', 'p_f3']) assert.ok(tapped.includes(`class="card2" href="/p/${id}"`), `and shows ${id}, each a card of its own`);
  const one = await html(env, '/p/p_voor/map?place=area');
  assert.match(one, /aria-label="Modelsesteenweg 34, € ?430\.000"/, 'a home alone at its address is a dot as before');
});

test('the wider view draws the nearest homes first, and says so when there are more than it draws', async () => {
  const { env, raw } = testDb();
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...VOOR, id: `p_n${99 - i}`, street: 'Verstraat', number: String(i + 1), lon: VOOR.lon + (i + 1) * 0.0007 }));
  const send = async (homes: unknown[]) => {
    for (let i = 0; i < homes.length; i += 40) assert.equal((await post(env, '/api/ingest', { run: RUN, properties: homes.slice(i, i + 40) })).status, 200);
    setSteps(raw, `id <> 'p_voor'`, 'watching', 1);
  };
  // Forty other homes: all drawn, and nothing said about a count.
  await send([VOOR, ...many(40)]);
  const all = await html(env, '/p/p_voor/map?place=area');
  assert.equal(dots(all).length, 40);
  assert.doesNotMatch(text(all) + text(figure(await html(env, '/p/p_voor?place=area'))), /nearest of/);
  // Forty-five: the forty nearest are drawn, whatever their ids (here the nearest have the last ids), and the page says how many there are.
  await send(many(45).slice(40));
  const cut = await html(env, '/p/p_voor/map?place=area');
  assert.deepEqual(dots(cut).sort((a, b) => Number(a.split(' ')[1]) - Number(b.split(' ')[1])), Array.from({ length: 40 }, (_, i) => `Verstraat ${i + 1}`), 'numbers 1 to 40 are the nearest');
  assert.match(text(cut), /The 40 nearest of 45 other homes are drawn\./);
  assert.match(text(figure(await html(env, '/p/p_voor?place=area'))), /The 40 nearest of 45 other homes are drawn\./, 'in the figure too');
  assert.doesNotMatch(text(await html(env, '/p/p_voor/map')), /nearest of/, 'only where they are drawn');
});

// Side by side, the noise strip is 358 px wide and outside the figure's .inst, whose rule lets a strip shrink: on a phone
// 320 px wide the compare page was 374 px and scrolled sideways.
test('side by side, the noise strip shrinks to the screen, so a phone 320 px wide does not scroll sideways', () => {
  assert.match(PLACE_CSS, /\.cmp-place svg\.db\{[^}]*max-width:100%;[^}]*height:auto[^}]*\}/);
});

// ---------------------------------------------------------------- the rows the lookup tool writes

// tests/fixtures/place/rows.json holds one row for every state `python -m house place` can leave a
// home in, made by its own code from the services' saved answers and pinned there by its own
// tests that hold it. Each is stored through the ingest and read back from the pages.
const WRITTEN: Record<string, { lat: number; lon: number; type?: string; number?: string | null; row: Record<string, unknown> }> =
  JSON.parse(readFileSync(new URL('../../../tests/fixtures/place/rows.json', import.meta.url), 'utf8'));

test('every row the lookup tool can write is taken by the site, and no page says of it what was not read', async () => {
  assert.ok(Object.keys(WRITTEN).length >= 21, 'every row the tool\'s tests name is here');
  assert.ok(Object.values(WRITTEN).some(({ row }) => row.region === 'be-vl' && row.noise_source !== null && row.noise_front === null && row.garden_lat !== null && row.noise_garden === null),
    'among them the ordinary quiet street: Flanders, noise read, no band at the front or in the garden');
  for (const [name, { lat, lon, type, number, row }] of Object.entries(WRITTEN)) {
    const env = await one(row, { lat, lon, ...(type ? { type } : {}), ...(number === null ? { number: null } : {}) });   // refuses, and fails here, if the site does not take the row
    const s = await said(env, name !== 'outside');
    const exact = row.precision === 'exact', vl = row.region === 'be-vl';
    // Noise: read only when the tool named the map it read.
    if (row.noise_source === null) {
      assert.doesNotMatch(s.all, /under 55|or not mapped|outside the map|no value|dB at the front|Front:? (\d|under|no)|Garden (\d|under|no)/, `${name}: noise was not read`);
      if (row.region !== null) assert.match(s.open, /Road noise Not read/, name);
    } else {
      assert.match(s.fig, row.noise_front === null ? (vl ? /Road noise Under 55 dB or not mapped at the front/ : /The noise map has no value at this point\./) : /dB( or less| or more)? at the front/, name);
      if (row.garden_lat !== null) assert.match(s.fig, row.noise_garden === null ? /the garden (is|are) under 55 dB or outside the map/ : /Garden Front/, name);
      if (row.garden_lat !== null && row.noise_garden !== null) assert.match(s.open, /garden \d\d–\d\d dB|\d\d–\d\d garden dB/, `${name}: the garden's band in the opened map's sheet`);
      // The opened map says of a point with no band what the figure says: on Flanders' maps, "under 55 dB or not mapped".
      if (vl && row.noise_front === null) assert.match(s.open, /Front under 55 dB or not mapped/, `${name}: the front, in the sheet`);
      if (vl && row.garden_lat !== null && row.noise_garden === null) assert.match(s.open, /Garden under 55 dB or not mapped/, `${name}: the garden, in the sheet, on a line of its own with the map's word for it`);
    }
    // "Under 55" is never said alone: the map does not say whether a point with no band is quiet or outside what it covers.
    assert.doesNotMatch(s.all, /under 55(?! dB or (not mapped|outside the map))/i, `${name}: "under 55" without "or not mapped"`);
    assert.doesNotMatch(s.all, /dB dB|dB or (less|more) (front|garden)? ?dB|not mapped (front|garden)? ?dB/, `${name}: a legend that reads`);
    // A band with one end is said in its own words in the legend, never squeezed into the short form: "0–40 front dB" is no band.
    if (row.noise_source !== null && row.noise_front === 'Lden0040') assert.match(s.open, /Road noise Front 40 dB or less /, `${name}: Brussels' quietest band in the legend`);
    assert.doesNotMatch(s.open, /\b0–\d\d (front|garden)|–null/, `${name}: no band from nought in the legend`);
    if (row.garden_lat === null) assert.doesNotMatch(s.all, /garden/i, `${name}: no garden point, so no word about a garden`);
    // Rain: each part said only when it was read.
    if (row.flood_plot === null) assert.doesNotMatch(s.all, /the plot does not|plot is not flood-prone|part of the plot|here or in the street|not here|not the plot|not on the plot/i, `${name}: the plot was not read`);
    if (row.flood_near === null) assert.doesNotMatch(s.all, /the street floods|street is not flood-prone|here or in the street|[Nn]ot here|[Nn]ot in the street|rain The street|Rain: the street[,;]/, `${name}: the street was not read`);
    if (vl && exact) {
      const [plot, near] = [row.flood_plot, row.flood_near];
      if (plot === null && near === null && row.error) assert.doesNotMatch(s.fig, /Rain/, `${name}: a rain not read yet has no row until it is read`);
      else assert.match(s.fig, plot === null && near === null ? /Rain: not read\./ : plot === null ? /; the plot was not read\./ : near === null ? /; the street was not read\./
        : plot ? /Rain: part of the plot is flood-prone/ : near ? /Rain: the street floods, [a-z, ]+; the plot does not\./ : /Rain: not flood-prone, here or in the street\./, name);
    }
    if (row.region === 'be-bru') assert.match(s.fig, /Rain: no flood map for Brussels here\./, name);
    if (row.region === null) assert.match(s.fig, /No noise or flood map covers this place/, name);
    if (!exact) assert.match(s.fig, /Not read: the agency gives the street, not the home\./, name);
    assert.ok(!/NaN|undefined|Infinity|\[object/.test(s.all), `${name}: every word and number made`);
  }
});

// ---------------------------------------------------------------- how many tiles a phone is sent for

// A browser fetches a lazy image long before it is in view: measured at 390 by 844,
// one opened map fetched every tile laid out for the Mac's pane, 120 of them. So the opened map
// lays its tiles out twice, for a phone and for anything wider, and CSS shows one: a lazy image
// in a box that is not displayed is not fetched (measured).
test('the opened map lays out a phone\'s tiles apart from the wide pane\'s, few enough to fetch', async () => {
  const { env } = await seeded();
  const canvases = (page: string) => {
    const map = page.slice(page.indexOf('<div class="om-map'), page.indexOf('<svg class="draw"'));
    const [, wide, phone] = map.split(/<div class="cv (?:cvw|cvn)">/);
    assert.ok(wide !== undefined && phone !== undefined && /<div class="cv cvw">.*<div class="cv cvn">/s.test(map), 'two canvases, the wide one first');
    return { wide: wide.match(/<img /g) ?? [], phone: phone.match(/<img /g) ?? [], all: map.match(/<img [^>]*>/g) ?? [], phoneHtml: phone };
  };
  /** The tiles of a canvas, layer by layer: where each goes from the middle of the map, in CSS pixels, and its size. */
  const layersOf = (canvas: string) => {
    const out = new Map<string, Array<[number, number, number]>>();
    for (const m of canvas.matchAll(/src="\/tiles\/([a-z-]+)\/[^"]+"[^>]*left:calc\(50% \+ (-?[\d.]+)px\);top:calc\(50% \+ (-?[\d.]+)px\);width:([\d.]+)px/g)) {
      out.set(m[1]!, [...(out.get(m[1]!) ?? []), [Number(m[2]), Number(m[3]), Number(m[4])]]);
    }
    return out;
  };
  /** How far tiles reach from the middle of the map: [left, right, top, bottom]. */
  const reach = (at: Array<[number, number, number]>) =>
    [Math.min(...at.map(([x]) => x)), Math.max(...at.map(([x, , w]) => x + w)), Math.min(...at.map(([, y]) => y)), Math.max(...at.map(([, y, w]) => y + w))] as const;
  // A layer's tiles over the phone's canvas, 440 by 804 px, are as many as its size takes: 15 of 256 px (3 by 5), 40 of a
  // photo's 128 (5 by 8), and 4 at most of the satellite's, drawn far larger than its own pixels close in.
  const most = (size: number) => (Math.ceil(440 / size) + 1) * (Math.ceil(804 / size) + 1);
  // What shows round these homes, all inside what Flanders' layers cover: the photos alone on Aerial, the GRB alone close
  // in on Map in Flanders (the layer under each would not show, and is not asked for), the open map in Brussels and further out.
  const STACKS: Record<string, { vl: string[]; bxl: string[] }> = {
    aerial: { vl: ['aerial'], bxl: ['aerial'] }, map: { vl: ['plan-grey'], bxl: ['osm-be'] }, area: { vl: ['osm-be'], bxl: ['osm-be'] },
  };
  for (const query of ['', '?zoom=19', '?zoom=16', '?zoom=17.5', '?place=map', '?place=map&noise=1&flood=1', '?place=area', '?place=area&zoom=15']) {
    for (const id of ['p_voor', 'p_model', 'p_gp']) {
      if (id === 'p_gp' && query.includes('flood')) continue;
      const c = canvases(await html(env, `/p/${id}/map${query}`));
      const layer = /place=(map|area)/.exec(query)?.[1] ?? 'aerial';
      const bxl = id === 'p_gp';
      const want = [...STACKS[layer]![bxl ? 'bxl' : 'vl'], ...(query.includes('noise') ? [bxl ? 'noise-bxl' : 'noise'] : []), ...(query.includes('flood') ? ['flood'] : [])];
      const phone = layersOf(c.phoneHtml);
      assert.deepEqual([...phone.keys()], want, `${id}${query}: the layers drawn, bottom first`);
      for (const [name, at] of phone) {
        const size = at[0]![2];
        assert.ok(at.every(([, , w]) => w === size), `${id}${query}: ${name}'s tiles are all one size`);
        assert.ok(at.length <= most(size), `${id}${query}: ${at.length} of ${name}'s tiles of ${size} px for a phone, at most ${most(size)}`);
        // The phone's canvas reaches 220 px to each side of the middle and 402 px above and below it, in every layer.
        const [left, right, top, bottom] = reach(at);
        assert.ok(left <= -220 && right >= 220, `${id}${query}: ${name} is 440 px wide`);
        assert.ok(top <= -402 && bottom >= 402, `${id}${query}: ${name} is 804 px tall`);
      }
      assert.ok(c.phone.length <= 64, `${id}${query}: ${c.phone.length} tiles for a phone in all`);
      assert.ok(c.wide.length >= 2 * c.phone.length, `${id}${query}: the wide pane has its own set, twice the phone's at least`);
      assert.ok(c.all.every((img) => img.includes(' loading="lazy"')), 'every tile lazy: one not lazy is fetched even where it is not displayed');
    }
  }
  const page = await html(env, '/p/p_voor/map');
  assert.match(page, /\.map \.cvn\{display:none\}/, 'the phone\'s canvas is not displayed by default');
  // The phone's set is shown only where it covers the frame: a window no wider than 440 px and no taller than 960. A narrow window
  // taller than any phone (430 by 1300, measured) had blank bands above and below the map.
  const shown = /@media \(max-width:(\d+)px\) and \(max-height:(\d+)px\)\{\.map \.cvw\{display:none\}\.map \.cvn\{display:block\}\}/.exec(page);
  assert.deepEqual(shown?.slice(1), ['440', '960'], 'the phone\'s canvas takes the wide one\'s place in a window that small, and in no other');
  assert.ok(!/@media \(max-width:440px\)\{/.test(page), 'no rule shows it by width alone');
  // In the tallest such window the map's frame is 960 px less the bar and the sheet at their smallest, 156 px together (measured):
  // 804 px. The canvas reaches that far wherever the tile edges fall: the home is moved a pixel at a time through a whole tile.
  const frame = Number(shown![2]) - 156;
  const step = 0.377 / 110_574;   // a CSS pixel of the opened map at zoom 18, in degrees of latitude
  const walk = Array.from({ length: 132 }, (_, i) => ({ ...VOOR, id: `p_w${i}`, street: 'Stapstraat', number: String(i + 1), lat: VOOR.lat + i * step }));
  for (let i = 0; i < walk.length; i += 40) assert.equal((await post(env, '/api/ingest', { run: RUN, properties: walk.slice(i, i + 40) })).status, 200);
  for (const h of walk) {
    for (const [query, sharp] of [['', ['aerial']], ['?place=map', ['plan-grey']]] as Array<[string, string[]]>) {
      const phone = layersOf(canvases(await html(env, `/p/${h.id}/map${query}`)).phoneHtml);
      for (const name of sharp) {
        const [left, right, top, bottom] = reach(phone.get(name) ?? []);
        assert.ok(top <= -frame / 2 && bottom >= frame / 2, `${h.id}${query}: ${name}'s tiles reach ${-top} px up and ${bottom} px down, the frame ${frame / 2}`);
        assert.ok(left <= -220 && right >= 220, `${h.id}${query}: and 220 px to each side`);
      }
    }
  }
  // Classes of the map's own. `.ph` is a photo's box elsewhere in the stylesheet: used here, it gave the phone's canvas a photo's 72 px
  // and every tile hung from its corner (seen in a browser, and not by any assertion above).
  const css = page.slice(page.indexOf('<style>') + 7, page.indexOf('</style>'));
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.split(',')).map((sel) => sel.trim());
  const styling = (cls: string) => selectors.filter((sel) => new RegExp(`\\.${cls}(?![A-Za-z0-9_-])`).test(sel));
  for (const cls of ['cv', 'cvw', 'cvn']) assert.ok(styling(cls).length > 0 && styling(cls).every((sel) => sel.startsWith('.map .cv')), `.${cls} is styled by the map alone: ${styling(cls)}`);
  assert.ok(styling('ph').some((sel) => !sel.startsWith('.map')), 'the check sees a class that is styled elsewhere');
});

test('the flood map is drawn in the figure only where it was read: the plot if the plot was, the front if the street was', async () => {
  const clip = async (name: string) => {
    const { lat, lon, row } = WRITTEN[name]!;
    const f = figure(await html(await one(row, { lat, lon }), '/p/p_one'));
    return /<clipPath id="ck-p_one">(.*?)<\/clipPath>/.exec(f)?.[1] ?? null;
  };
  assert.match((await clip('whole'))!, /^<path d="M[^"]+Z"\/><rect [^>]+\/>$/, 'both read, the street floods: the plot and the front');
  assert.match((await clip('plot_flood_silent'))!, /^<rect [^>]+\/>$/, 'the plot was not read: no blue is drawn on it, though its outline is known');
  assert.match((await clip('wet_plot_street_silent'))!, /^<path d="M[^"]+Z"\/>$/, 'the street was not read: the plot alone');
  assert.equal(await clip('dry'), null, 'nothing floods: no flood map at all');
  assert.equal(await clip('all_silent'), null);
  assert.equal(await clip('brussels'), null);
});

test('the one rule for whether noise was read, on its own', () => {
  const row = { precision: 'exact', region: 'be-vl', noise_source: 'Departement Omgeving, 2021', noise_front: 'Lden7074', noise_garden: null, garden_lat: 51.03988, garden_lon: 4.47007 };
  assert.deepEqual(noiseRead(row), { front: [70, 74], garden: null }, 'read: a band at the front, and a garden the map has no band at');
  assert.deepEqual(noiseRead({ ...row, garden_lat: null, garden_lon: null }), { front: [70, 74], garden: undefined }, 'no garden point: no garden reading, of any kind');
  assert.deepEqual(noiseRead({ ...row, noise_front: null }), { front: null, garden: null }, 'read, and no band at either: the only place a null is a reading');
  assert.deepEqual(noiseRead({ ...row, region: 'be-bru' })?.front, [70, 74]);
  // Not read, whatever bands the row carries.
  for (const [why, change] of [
    ['the run did not name the map: a point it asked did not answer', { noise_source: null }],
    ['an empty name is no name', { noise_source: '' }],
    ['a name that is no text', { noise_source: 1 }],
    ['the location is known to the street only', { precision: 'street' }],
    ['no precision that the site knows', { precision: 'none' }],
    ['no map covers the home', { region: null }],
    ['a region the site does not know', { region: 'wallonia' }],
    ['a row that does not say its region', { region: undefined }],
  ] as Array<[string, Record<string, unknown>]>) {
    assert.equal(noiseRead({ ...row, ...change }), null, why);
  }
});

// ---------------------------------------------------------------- a reading belongs to its point

// A later listing can place a home somewhere else (the ingest takes the newer coordinates). What
// was read at the old point is then another place's: no page shows it beside the new pin. The
// home reads "not read yet" until the lookup tool has been there.

/** Metres north and east of a home, as degrees. */
const off = (h: { lat: number; lon: number }, north: number, east: number) => ({ lat: h.lat + north / 110_574, lon: h.lon + east / (111_320 * Math.cos((h.lat * Math.PI) / 180)) });
const OLD = /55–59|Lden|a medium chance|the street floods|VMM|2021 noise map|not flood-prone|under 55/;

test('a home that moved shows nothing read at its old point: not on its page, its map, its card or its side of a comparison', async () => {
  const { env } = await seeded();
  const place = async (h: Record<string, unknown>) => assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [h] })).status, 200);
  const everywhere = async () => {
    const fig = figure(await html(env, '/p/p_model'));
    const openPage = await html(env, '/p/p_model/map?place=map&noise=1&flood=1');
    const open = openPage.slice(openPage.indexOf('<div class="om"'), openPage.indexOf('<script'));
    const wide = await html(env, '/p/p_voor/map?place=area&tap=p_model');
    const card = wide.slice(wide.indexOf('<a class="card2"'), wide.indexOf('</a>', wide.indexOf('<a class="card2"')));
    const page = await html(env, '/compare?a=p_voor&b=p_model');
    const cmp = page.slice(page.indexOf('class="wf cmp-place"'), page.indexOf('<h2', page.indexOf('class="wf cmp-place"')));
    return { fig, open, card, cmp };
  };
  // Where it was read: everything is said.
  const before = await everywhere();
  assert.match(text(before.fig), /Road noise 55–59 dB at the front/);
  assert.match(before.fig, /class="plot-h"/);
  assert.match(text(before.card), /Front 55–59 dB\. Rain: the street, not the plot\./);
  assert.match(before.cmp, /Modelsesteenweg 55–59 dB/);

  // 400 m east: the plot, the noise and the rain of the old point are not this home's.
  await place({ ...MODEL, ...off(MODEL, 0, 400) });
  const moved = await everywhere();
  assert.doesNotMatch(text(moved.fig), /Road noise|Rain/, 'not read at its new point yet: no row until it is');
  assert.ok(!moved.fig.includes('plot-h') && !moved.fig.includes('clipPath') && !moved.fig.includes('/tiles/flood/'), 'no outline and no flood mark of another point');
  assert.doesNotMatch(text(moved.fig), OLD);
  assert.ok(!moved.open.includes('plot-k') && !moved.open.includes('class="gdn"') && !moved.open.includes('class="nlab"'), 'no plot, garden point or label on the opened map');
  assert.doesNotMatch(text(moved.open), OLD, 'and no reading, legend or credit of a layer');
  assert.doesNotMatch(text(moved.card), /Not read|Front|Rain/, 'its card says nothing it has not read at the new point');
  assert.doesNotMatch(text(moved.card), OLD);
  assert.match(text(moved.cmp), /Not read for Modelsesteenweg\./);
  assert.match(text(moved.cmp), /Modelsesteenweg: not read yet\./);
  assert.doesNotMatch(moved.cmp, /Modelsesteenweg 55–59 dB|class="mk2"/, 'not on the strip');
  assert.match(moved.cmp, /Voorbeeldsesteenweg 70–74 dB/, 'the home that did not move is still said');

  // 6 m off is another point; 4 m is a portal's rounding, and the reading stands.
  await place({ ...MODEL, ...off(MODEL, 6, 0) });
  assert.doesNotMatch(text(figure(await html(env, '/p/p_model'))), /Road noise/, '6 m: another point, not read yet');
  await place({ ...MODEL, ...off(MODEL, 0, 4) });
  const back = await everywhere();
  assert.match(text(back.fig), /Road noise 55–59 dB at the front/, '4 m');
  assert.match(back.fig, /class="plot-h"/);
  assert.match(text(back.card), /Front 55–59 dB\. Rain: the street, not the plot\./);
  assert.match(back.cmp, /Modelsesteenweg 55–59 dB/);
});

test('a Flemish reading does not follow a home into Brussels, and a home with no coordinates now has no reading', async () => {
  const { env, raw } = await seeded();
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...VOOR, lat: GP.lat, lon: GP.lon }] })).status, 200);
  const f = text(figure(await html(env, '/p/p_voor')));
  assert.match(f, /Where it is 21 km from Mechelen station Map/);
  assert.doesNotMatch(f, /Road noise|Rain/, 'not read at its new point yet: no row until it is');
  assert.doesNotMatch(f, /70–74|VMM|2021 noise map|floods/, 'no Flemish noise or rain on the Grand-Place');
  assert.ok(!figure(await html(env, '/p/p_voor')).includes('/tiles/flood/'));
  // Without coordinates the home stands nowhere a place could have been read.
  raw.exec(`UPDATE properties SET lat = NULL, lon = NULL WHERE id = 'p_model'`);
  const page = await html(env, '/compare?a=p_dry&b=p_model');
  const cmp = text(page.slice(page.indexOf('class="wf cmp-place"'), page.indexOf('<h2', page.indexOf('class="wf cmp-place"'))));
  assert.match(cmp, /Not read for Modelsesteenweg\./);
  assert.doesNotMatch(cmp, /Modelsesteenweg 55–59|Modelsesteenweg: the street floods/);
});

// ---------------------------------------------------------------- nothing over a home not looked up

// A clear overlay reads as quiet and dry. Before a home's place is stored for the point it stands
// at, nobody has said which region's maps cover it, and nothing was read: so nothing is laid over it.

const OFF = /<span class="off" aria-disabled="true"><i><\/i>Noise<\/span><span class="off" aria-disabled="true"><i><\/i>Flood<\/span>/;
const NOT_YET = /This place has not been looked up yet: no noise or flood map is laid over it\./;

test('before a home is looked up nothing is laid over it: both switches are off and no noise or flood tile is asked for', async () => {
  const { env } = await seeded();
  for (const q of ['?noise=1', '?place=map&flood=1', '?place=map&noise=1&flood=1', '?noise=1&flood=1&zoom=19']) {
    const page = await html(env, `/p/p_new/map${q}`);
    assert.ok(!page.includes('/tiles/noise') && !page.includes('/tiles/flood/'), `${q}: no overlay tile`);
    assert.match(page, OFF, `${q}: both switches off, and neither is a link`);
    assert.ok(!page.includes('class="lgd"') && !page.includes('class="hatch"'), `${q}: no legend of a layer that is not on`);
    assert.doesNotMatch(page, /Road noise 20\d\d ©|Flood-prone from rain 2023 ©/, `${q}: and no credit for one`);
    assert.doesNotMatch(page, /noise=1|flood=1/, `${q}: no link on the page carries a layer on`);
    assert.match(text(page), NOT_YET, q);
  }
  // The picture under the home is still drawn, and the wider view offers no way round.
  assert.match(await html(env, '/p/p_new/map?place=map'), /src="\/tiles\/plan-grey\/18\//);
  assert.match(await html(env, '/p/p_new/map'), /src="\/tiles\/aerial\/19\//);
  const wide = await html(env, '/p/p_new/map?place=area');
  assert.match(wide, OFF);
  assert.doesNotMatch(wide, /noise=1|flood=1/);

  // A postcode outside both regions, never looked up. No Flemish overlay is picked for it from its postcode.
  const { env: far } = testDb();
  await post(far, '/api/ingest', { run: RUN, properties: [{ ...VOOR, id: 'p_wavre', postcode: '1300', street: 'Rue Haute', number: '3', lat: 50.717, lon: 4.608 },
    { ...GP, id: 'p_bxl', street: 'Kleerkopersstraat', number: '2' }] });
  const wavre = await html(far, '/p/p_wavre/map?place=map&noise=1&flood=1');
  assert.ok(!wavre.includes('/tiles/noise') && !wavre.includes('/tiles/flood/'));
  assert.match(wavre, OFF);
  // A Brussels postcode is not yet a home in Brussels: its noise map is not drawn, and nothing is said of its flood map.
  const bxl = await html(far, '/p/p_bxl/map?noise=1');
  assert.ok(!bxl.includes('/tiles/noise-bxl/'));
  assert.match(bxl, OFF);
  assert.doesNotMatch(text(bxl), /No flood map for Brussels here/);
  assert.match(text(bxl), NOT_YET);

  // Looked up: the switches work. Moved since: they are off again, though a row is stored.
  const on = await html(env, '/p/p_voor/map?place=map&noise=1&flood=1');
  assert.match(on, /\/tiles\/noise\/18\//);
  assert.match(on, /\/tiles\/flood\/18\//);
  assert.doesNotMatch(text(on), NOT_YET);
  assert.doesNotMatch(text(await html(env, '/p/p_fail/map?noise=1')), NOT_YET, 'a look that failed is a look: the layer can be on, and its legend says "Not read"');
  assert.match(await html(env, '/p/p_fail/map?noise=1'), /\/tiles\/noise\/18\//);
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...VOOR, ...off(VOOR, 300, 0) }] })).status, 200);
  const moved = await html(env, '/p/p_voor/map?place=map&noise=1&flood=1');
  assert.ok(!moved.includes('/tiles/noise') && !moved.includes('/tiles/flood/'), 'a home that moved has not been looked up where it stands');
  assert.match(moved, OFF);
  assert.match(text(moved), NOT_YET);
});

// ---------------------------------------------------------------- the names of the two marks

// The opened map names its two marks, "Front" at the ring and "Garden" at the dot, and says nothing else beside them:
// the readings are in the sheet. A name starts 9 px to the right of its mark's middle, with its baseline 15 px above
// the middle or 24 px below it, and is never moved: it is drawn with the marks and goes where its mark goes.
const namesOf = (page: string) => [...page.matchAll(/<text x="(-?[\d.]+)" y="(-?[\d.]+)" class="nlab">([^<]*)<\/text>/g)].map((m) => ({ word: m[3]!, x: Number(m[1]), y: Number(m[2]) }));
const marksOf = (page: string) => ({
  home: /<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="9" class="mk-ring"\/>/.exec(page)!.slice(1).map(Number) as [number, number],
  garden: /<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="6" class="gdn"\/>/.exec(page)?.slice(1).map(Number) as [number, number] | undefined,
});
const tenth = (v: number) => Math.round(v * 10) / 10;
/** A home in Mechelen read as a house, its garden point this many metres east and north of its front, and the bands read at the two. */
const gardenAt = (east: number, north: number, front: string | null = null, garden: string | null = null) => {
  const [lat, lon] = [51.041, 4.485];
  return one({ ...NO_FACTS, ...READ_NOISE, garden_lat: lat + north / 110_574, garden_lon: lon + east / (111_320 * Math.cos((lat * Math.PI) / 180)), noise_front: front, noise_garden: garden },
    { lat, lon });
};

test('the opened map names its two marks, "Front" and "Garden", each at the same place beside its own mark', async () => {
  const QUERIES = ['?noise=1', '?noise=1&zoom=19', '?place=map&noise=1', '?place=map&noise=1&flood=1&zoom=16', '?place=map&noise=1&flood=1&zoom=19'];
  // The garden below the front on the screen: "Front" above its mark, "Garden" below its own.
  for (const [east, north] of [[0, -20], [18, -24], [-30, -5], [80, -1]]) {
    const env = await gardenAt(east!, north!, 'Lden7074', 'Lden5559');
    for (const query of QUERIES) {
      const page = await html(env, `/p/p_one/map${query}`);
      const { home, garden } = marksOf(page);
      assert.ok(garden![1] > home[1], `${east}, ${north}${query}: the garden is below the front`);
      assert.deepEqual(namesOf(page), [{ word: 'Front', x: tenth(home[0] + 9), y: tenth(home[1] - 15) }, { word: 'Garden', x: tenth(garden![0] + 9), y: tenth(garden![1] + 24) }], `${east}, ${north}${query}`);
    }
  }
  // The garden above the front: the other way round.
  for (const [east, north] of [[0, 20], [-14, 22], [80, 1]]) {
    const env = await gardenAt(east!, north!, 'Lden7074', 'Lden5559');
    for (const query of QUERIES) {
      const page = await html(env, `/p/p_one/map${query}`);
      const { home, garden } = marksOf(page);
      assert.ok(garden![1] < home[1], `${east}, ${north}${query}: the garden is above the front`);
      assert.deepEqual(namesOf(page), [{ word: 'Front', x: tenth(home[0] + 9), y: tenth(home[1] + 24) }, { word: 'Garden', x: tenth(garden![0] + 9), y: tenth(garden![1] - 15) }], `${east}, ${north}${query}`);
    }
  }
  // A name is never moved, wherever its mark is: 80 m east at 19 the garden's mark is off every phone, and its name with it.
  const far = await html(await gardenAt(80, -1), '/p/p_one/map?noise=1&zoom=19');
  assert.ok(marksOf(far).garden![0] > 400);
  assert.deepEqual(namesOf(far)[1], { word: 'Garden', x: tenth(marksOf(far).garden![0] + 9), y: tenth(marksOf(far).garden![1] + 24) });
  // The names are in the marks' own drawing, after the marks: there is no layer of their own, and no rule that shows or hides one by width.
  const drawing = /<svg class="draw"[^>]*>(.*?)<\/svg>/s.exec(far)![1]!;
  assert.match(drawing, /class="mk-ring"\/>.*class="gdn"\/>.*class="nlab">Front<\/text><text [^>]*class="nlab">Garden<\/text>$/s);
  assert.equal((far.match(/<svg class="draw"/g) ?? []).length, 1, 'one drawing over the map');
  assert.doesNotMatch(far, /class="labs"|\.labs\{|\.nlab\.w\d|nlab w\d/);
  // No noise laid over the map, no names: the marks are named for what the sheet then says of them.
  assert.deepEqual(namesOf(await html(await gardenAt(0, -20), '/p/p_one/map')), []);
  assert.deepEqual(namesOf(await html(await gardenAt(0, -20), '/p/p_one/map?place=map&flood=1')), []);
});

test('a name on the map is a word, never a reading: no digit and no "dB" beside a mark, whatever was read there', async () => {
  for (const [name, { lat, lon, type, number, row }] of Object.entries(WRITTEN)) {
    const env = await one(row, { lat, lon, ...(type ? { type } : {}), ...(number === null ? { number: null } : {}) });
    for (const query of ['?noise=1', '?place=map&noise=1&flood=1&zoom=19']) {
      const page = await html(env, `/p/p_one/map${query}`);
      const words = namesOf(page).map((l) => l.word);
      const read = noiseRead({ ...row, home_type: type ?? 'house' });
      assert.deepEqual(words, !read ? [] : read.garden === undefined ? ['Front'] : ['Front', 'Garden'], `${name}${query}: a name for each point that was read, and no other`);
      assert.equal((page.match(/class="nlab"/g) ?? []).length, words.length, `${name}${query}: every name is one of the two words`);
      for (const w of words) assert.doesNotMatch(w, /\d|dB/, `${name}${query}`);
    }
  }
});

// ---------------------------------------------------------------- the home is always on the screen

// The server does not know the frame, so the map is centred on the front point: the home is in the middle of whatever
// frame there is. Only when the front and the garden both fit, with their names, in the smallest frame the page is
// drawn for is it centred between the two. That frame is 360 px wide and 265 tall (266.6 measured at 360 by 640),
// and a mark with its name must stay 60 px inside its sides and 72 inside its top and bottom: so the two marks
// may be 110 px apart across and 67 px up and down.
test('the map is centred between the front and the garden only when both fit in the smallest frame; otherwise on the front', () => {
  const front: [number, number] = [51.041, 4.485];
  const garden = (east: number, north: number): [number, number] => [front[0] + north / 110_574, front[1] + east / (111_320 * Math.cos((front[0] * Math.PI) / 180))];
  const between = (g: [number, number]) => [(front[0] + g[0]) / 2, (front[1] + g[1]) / 2];
  // Both fit: an ordinary plot, the garden 20 m south, 53 px apart at 18; or 18 m east and 24 m south, 48 px across and 64
  // down; or 12 m south at 19, 64 px.
  assert.deepEqual(centreOf(front, garden(0, -20), 18), between(garden(0, -20)));
  assert.deepEqual(centreOf(front, garden(18, -24), 18), between(garden(18, -24)));
  assert.deepEqual(centreOf(front, garden(0, -12), 19), between(garden(0, -12)));
  // The garden too far east: 80 m is 212 px at 18. Centred between, the garden's name would run off a 360 px screen.
  assert.deepEqual(centreOf(front, garden(80, 0), 18), front);
  assert.deepEqual(centreOf(front, garden(-80, 0), 18), front, 'or too far west');
  // The garden too far south: 80 m is 212 px, and the frame is 265 px tall.
  assert.deepEqual(centreOf(front, garden(0, -80), 18), front);
  assert.deepEqual(centreOf(front, garden(0, 80), 18), front, 'or too far north');
  // Far in one direction is enough, and the zoom counts: the same 80 m is 53 px at 16; 20 m south is 106 px at 19.
  assert.deepEqual(centreOf(front, garden(80, -20), 18), front);
  assert.deepEqual(centreOf(front, garden(80, 0), 16), between(garden(80, 0)));
  assert.deepEqual(centreOf(front, garden(0, -20), 19), front, '20 m south fits at 18 and not at 19');
  assert.deepEqual(centreOf(front, garden(0, -40), 18), front, '40 m south is 106 px at 18');
  assert.deepEqual(centreOf(front, garden(0, -40), 17), between(garden(0, -40)), 'and 53 px at 17');
  // No garden point: the front.
  assert.deepEqual(centreOf(front, null, 18), front);
  // Where the line is, in pixels: 110 across, 67 up and down.
  const m = metresPerPixel(front[0], 18);
  assert.deepEqual(centreOf(front, garden(108 * m, 0), 18), between(garden(108 * m, 0)));
  assert.deepEqual(centreOf(front, garden(112 * m, 0), 18), front);
  assert.deepEqual(centreOf(front, garden(0, -65 * m), 18), between(garden(0, -65 * m)));
  assert.deepEqual(centreOf(front, garden(0, -69 * m), 18), front);
});

// The smallest frame is a phone 360 px wide. On a narrower one the credit, beside the scale bar, would wrap to five lines
// in the map's corner, where the marks are: "Front" was measured under it for a third of the gardens at
// 320 by 640. Under the bar, across the map, it takes two lines (308 by 30 px there), and "Front" was hidden for none at
// zooms 16 to 18 (the sweep again, 56 gardens, both layers, the tallest sheet). What is left: at zoom 19 "Front" touches
// the scale bar for 2 of the 56, and at 18 the ring's edge does for 1, by 3 px.
test('on a phone narrower than 360 px the credit goes under the scale bar, across the map; on a wider one beside it', () => {
  assert.match(PLACE_CSS, /@media \(max-width:359px\)\{\.map \.mfoot\{flex-direction:column;align-items:flex-start;gap:3px\}\.map \.mfoot \.attr\{max-width:100%;[^}]*\}\}/);
  assert.match(PLACE_CSS, /\.map \.mfoot \.attr\{[^}]*text-align:right;[^}]*max-width:72%\}/, 'beside the bar, on the right');
});

test('the home is always on the screen: its mark and the word "Front" are in the middle of the map, or both marks are well inside the smallest frame', async () => {
  const QUERIES = ['?noise=1', '?noise=1&zoom=19', '?noise=1&zoom=16', '?noise=1&flood=1', '?noise=1&flood=1&zoom=19', '?place=map&noise=1',
    '?place=map&noise=1&flood=1&zoom=16', '?place=map&noise=1&flood=1&zoom=19', '?place=map', '?place=map&flood=1'];
  for (const [east, north] of [[0, -20], [18, -24], [80, 0], [-80, 0], [0, -80], [0, 80], [150, -110], [-14, 22]]) {
    const env = await gardenAt(east!, north!);
    for (const query of QUERIES) {
      const page = await html(env, `/p/p_one/map${query}`);
      const { home, garden } = marksOf(page);
      const why = `${east}, ${north}${query}: the front at ${home}`;
      if (home[0] === 0 && home[1] === 0) continue;     // the middle of the map, which every frame shows
      // Centred between the two, on Aerial as on Map: 180 px to each side of the middle, less 60,
      // and 132.5 above and below it, less 72.
      for (const { word, x, y } of namesOf(page)) assert.ok(x >= -120 && x + 56 <= 120 && y - 12 >= -60.5 && y + 3 <= 60.5, `${why}: "${word}" at ${x}, ${y}`);
      for (const mark of garden ? [home, garden] : [home]) assert.ok(Math.abs(mark[0]) + 12 <= 120 && Math.abs(mark[1]) + 12 <= 60.5, `${why}: a mark at ${mark}`);
    }
  }
  // The garden 80 m east, and 80 m south, on Map with both layers. The home is in the middle.
  for (const [east, north] of [[80, 0], [0, -80]]) assert.deepEqual(marksOf(await html(await gardenAt(east!, north!), '/p/p_one/map?place=map&noise=1&flood=1')).home, [0, 0]);
  // An ordinary plot, on Map and on Aerial alike: between the two.
  assert.notDeepEqual(marksOf(await html(await gardenAt(0, -20), '/p/p_one/map?place=map&noise=1')).home, [0, 0]);
  assert.notDeepEqual(marksOf(await html(await gardenAt(0, -20), '/p/p_one/map?noise=1')).home, [0, 0], 'Aerial, the layer a map opens on');
});

test('Brussels\' loudest band, as the tool stores it, is worded as an open top band: "75 dB or more"', async () => {
  // The row is the tool's own for a top band with no upper end (the shape of that answer is assumed).
  const { lat, lon, row } = WRITTEN.brussels_loudest!;
  assert.deepEqual([row.region, row.noise_front, row.error], ['be-bru', 'Lden75', null]);
  const s = await said(await one(row, { lat, lon, postcode: '1000' }));
  assert.match(s.fig, /Road noise 75 dB or more at the front/);
  assert.match(s.fig, /Noise: Bruxelles Environnement, 2016/);
  assert.match(s.open, /Road noise Front 75 dB or more /, 'the legend');
  assert.match(s.open, / Front \+ −/, 'the map names the mark and no more');
  assert.match(s.card, /Front 75 dB or more\. No flood map here\./);
  assert.match(s.cmp, /Proefstraat 75 dB or more/);
  assert.doesNotMatch(s.all, /Not read|under 55|75–/);
});

// On the strip a point with no band is drawn at "quiet", so on a quiet street the front and the garden are drawn at one
// place; so are two points in one band. Their words printed over each other ("Gfarodnetn"): the
// later one goes a line lower, and the strip is a line taller.
test('on the noise strip, two points drawn at one place are named one above the other, not over each other', async () => {
  const quiet = WRITTEN.quiet_street!, whole = WRITTEN.whole!;
  const strips = async (env: Env) => [...figure(await html(env, '/p/p_one')).matchAll(/<svg class="db[^"]*"[^>]*height="(\d+)"[\s\S]*?<\/svg>/g)];
  const oneBand = { ...whole.row, noise_garden: whole.row.noise_front };
  for (const env of [await one(quiet.row, { lat: quiet.lat, lon: quiet.lon }), await one(oneBand, { lat: whole.lat, lon: whole.lon })]) {
    const found = await strips(env);
    assert.equal(found.length, 2, "the phone's strip and the wide one");
    for (const [svg, height] of found) {
      const words = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" text-anchor="\w+" class="dv">(\w+)<\/text>/g)].map(([, x, y, w]) => ({ x: Number(x), y: Number(y), w }));
      assert.deepEqual(words.map((w) => w.w), ['Garden', 'Front']);
      assert.equal(words[0]!.x, words[1]!.x, 'one place');
      assert.deepEqual(words.map((w) => w.y), [50, 66], 'the garden on the first line, the front under it');
      assert.equal(Number(height), 72, 'the strip is a line taller, so the second is inside it');
    }
  }
  // Two points far apart keep one line: the front 70–74, the garden 55–59.
  for (const [svg, height] of await strips(await one(whole.row, { lat: whole.lat, lon: whole.lon }))) {
    assert.deepEqual([...svg.matchAll(/y="(\d+)" text-anchor="\w+" class="dv"/g)].map((m) => m[1]), ['50', '50']);
    assert.equal(Number(height), 56);
  }
});

// ---------------------------------------------------------------- an apartment has no garden

// The garden point is made from the plot's shape, and the yard behind a block is not a flat's
// garden. The tool makes none for an apartment. A home read as a house that a later listing calls
// an apartment keeps its stored row: the pages leave the garden out, and nothing is asked again.
test('an apartment has no garden point: a place read when it was a house shows no garden reading anywhere', async () => {
  const { env, raw } = testDb();
  const HOUSE = { ...VOOR, id: 'p_one', street: 'Proefstraat', number: '7' };
  const NEAR = { ...VOOR, id: 'p_near', street: 'Buurstraat', number: '1', lat: VOOR.lat + 0.0027 };
  const QUIET = { ...VOOR, id: 'p_quiet', street: 'Stilstraat', number: '3' };
  const send = async (body: Record<string, unknown>) => { const res = await post(env, '/api/ingest', { run: RUN, ...body }); assert.equal(res.status, 200, await res.text()); };
  await send({ properties: [HOUSE, NEAR, QUIET], places: [{ ...PLACE, property_id: 'p_one' }, { ...PLACE, property_id: 'p_quiet', noise_garden: null }] });
  setSteps(raw, 'true', 'watching', 1);
  const open = async (id: string, query: string) => { const page = await html(env, `/p/${id}/map${query}`); return page.slice(page.indexOf('<div class="om"'), page.indexOf('<script')); };

  // As a house: the garden on the strip, its point and its band on the opened map, both in the legend.
  const house = await said(env);
  assert.match(house.fig, /Garden Front/);
  assert.match(figure(await html(env, '/p/p_one')), /aria-label="Road noise, front 70–74 dB, garden 55–59 dB"/);
  const houseMap = await open('p_one', '?place=map&noise=1');
  assert.ok(houseMap.includes('class="gdn"') && /class="nlab">Garden</.test(houseMap));
  assert.match(text(houseMap), /Road noise 70–74 front, 55–59 garden dB/);
  // In the sheet each reading has the symbol of the mark it was read at: the ring of the front, the dot of the garden.
  const sheetNoise = (map: string) => /<p class="row"><span>Road noise<\/span><b>(.*?)<\/b><\/p>/.exec(map)?.[1] ?? '';
  const RING = '<i class="sy sy-f" aria-hidden="true"></i>', DOT = '<i class="sy sy-g" aria-hidden="true"></i>';
  assert.equal(sheetNoise(houseMap), `<span class="pt">${RING}70–74 front,</span> <span class="pt">${DOT}55–59 garden dB</span>`,
    'each point with its symbol is one unit, so a line can only break between the two, and "dB" stays with the last');
  assert.match(PLACE_CSS, /\.sy-f\{[^}]*border:[^}]*\}/, 'the front is a ring, as on the map');
  assert.match(PLACE_CSS, /\.sy-g\{[^}]*background:[^}]*\}/, 'the garden is a dot, as on the map');
  assert.match(PLACE_CSS, /\.lgd \.row b \.pt\{white-space:nowrap\}/);
  // The label's grey and its one line are the label's only: a rule for every span in the row
  // also reached the readings in the value, which then showed in grey and could not wrap.
  assert.doesNotMatch(PLACE_CSS, /\.lgd \.row span\{/, 'no rule for every span of a row');
  assert.match(PLACE_CSS, /\.lgd \.row>span\{color:var\(--soft\);white-space:nowrap\}/, 'the label, and only the label');
  // On the map the garden is a dot, as in the sheet: a dark disc with a white edge, light on the dark map.
  assert.match(PLACE_CSS, /\.gdn\{fill:#14181f;stroke:#fff;stroke-width:2\}/);
  assert.match(PLACE_CSS, /@media \(prefers-color-scheme:dark\)\{[^@]*\.map\.base \.gdn\{fill:#e9ebef;stroke:#14181f\}/);
  // In its own words (a point without a band of two ends), each point has a line of its own, its symbol bound to its first word.
  const quietMap = await open('p_one', '?place=map&noise=1');
  raw.exec(`UPDATE place SET noise_front = NULL WHERE property_id = 'p_one'`);
  const ownWords = sheetNoise(await open('p_one', '?place=map&noise=1'));
  assert.equal(ownWords, `<span class="pl"><span class="nw">${RING}Front</span> under 55 dB or not mapped</span>`
    + `<span class="pl"><span class="nw">${DOT}Garden</span> 55–59 dB</span>`);
  assert.match(PLACE_CSS, /\.lgd \.row b \.pl\{display:block\}/);
  assert.match(PLACE_CSS, /\.lgd \.row b \.nw\{white-space:nowrap\}/);
  raw.exec(`UPDATE place SET noise_front = 'Lden7074' WHERE property_id = 'p_one'`);
  assert.equal(sheetNoise(await open('p_one', '?place=map&noise=1')), sheetNoise(quietMap), 'and back as it was');
  assert.match(text(figure(await html(env, '/p/p_quiet'))), /the garden is under 55 dB or outside the map/);

  // A later listing calls both apartments.
  await send({ properties: [{ ...HOUSE, type: 'apartment' }, { ...QUIET, type: 'apartment' }] });
  const flat = await said(env);
  assert.doesNotMatch(flat.all, /garden/i, 'not on its figure, its opened map, its card or its side of a comparison');
  assert.match(figure(await html(env, '/p/p_one')), /aria-label="Road noise, front 70–74 dB"/, 'the strip has the front alone');
  assert.match(flat.fig, /Road noise 70–74 dB at the front/);
  for (const query of ['?place=map&noise=1', '?noise=1', '?place=map&noise=1&flood=1&zoom=19']) {
    const map = await open('p_one', query);
    assert.ok(!map.includes('class="gdn"'), `${query}: no garden point on the opened map`);
    assert.deepEqual([...map.matchAll(/class="nlab">([^<]+)</g)].map((m) => m[1]), ['Front'], `${query}: one mark is named, the front`);
    assert.match(text(map), /Road noise 70–74 front dB/, `${query}: the legend has the front alone`);
    assert.equal(sheetNoise(map), `<span class="pt">${RING}70–74 front dB</span>`, `${query}: with the ring of the front, and no dot`);
  }
  // With a garden point, Map is centred between the home and the garden; without one, on the home.
  assert.deepEqual(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="9" class="mk-ring"\/>/.exec(await open('p_one', '?place=map&noise=1'))!.slice(1).map(Number), [0, 0], 'the map is centred on the home');
  assert.notDeepEqual(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="9" class="mk-ring"\/>/.exec(houseMap)!.slice(1).map(Number), [0, 0]);
  // The quiet garden is not said to be "under 55 dB" either: nothing is said of a garden that is not the home's.
  const quiet = text(figure(await html(env, '/p/p_quiet')));
  assert.doesNotMatch(quiet, /garden/i);
  assert.match(quiet, /Noise: 2021 noise map, day and night together\./);
  // What was read at the front and on the plot is said as before.
  assert.match(flat.fig, /Rain: the street floods, a small chance; the plot does not\./);
  assert.match(flat.card, /Front 70–74 dB\. Rain: the street, not the plot\./);
  assert.match(flat.cmp, /Proefstraat 70–74 dB/);
  // One reading of a place, wherever it is read from: the home's own pages, and its dot on another home's wider view.
  assert.deepEqual([(await placeOf(env, 'p_one'))!.gardenAt, (await placeOf(env, 'p_one'))!.noise], [null, { front: [70, 74], garden: undefined }]);
  const dot = (await othersOf(env, OWNER_HUNT, 'p_near')).homes.find((o) => o.id === 'p_one')!.place!;
  assert.deepEqual([dot.gardenAt, dot.noise], [null, { front: [70, 74], garden: undefined }]);
  // The stored row is as it was read: nothing is rewritten, and so nothing has to be asked again.
  const row = raw.prepare(`SELECT garden_lat, garden_lon, noise_garden, noise_front FROM place WHERE property_id = 'p_one'`).get()!;
  assert.deepEqual([row.garden_lat, row.garden_lon, row.noise_garden, row.noise_front], [51.03988, 4.47007, 'Lden5559', 'Lden7074']);
  // Called a house again, it has its garden again.
  await send({ properties: [HOUSE] });
  assert.ok((await open('p_one', '?place=map&noise=1')).includes('class="gdn"'));
});

test('the one rule for a garden: none for an apartment, whatever its row holds', () => {
  const row = { precision: 'exact', region: 'be-vl', noise_source: 'Departement Omgeving, 2021', noise_front: 'Lden7074', noise_garden: 'Lden5559', garden_lat: 51.03988, garden_lon: 4.47007 };
  assert.deepEqual(noiseRead(row), { front: [70, 74], garden: [55, 59] });
  assert.deepEqual(noiseRead({ ...row, home_type: 'house' }), { front: [70, 74], garden: [55, 59] });
  assert.deepEqual(noiseRead({ ...row, home_type: null }), { front: [70, 74], garden: [55, 59] }, 'a home of no known type is not taken for an apartment');
  assert.deepEqual(noiseRead({ ...row, home_type: 'apartment' }), { front: [70, 74], garden: undefined }, 'undefined: no garden point, which is not "no band in the garden"');
  const read = readings({ ...row, looked_up_at: T, home_type: 'apartment' })!;
  assert.deepEqual([read.gardenAt, read.noise], [null, { front: [70, 74], garden: undefined }]);
  assert.deepEqual(readings({ ...row, looked_up_at: T })!.gardenAt, [51.03988, 4.47007]);
});
