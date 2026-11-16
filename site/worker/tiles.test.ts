// Map tiles come from the site itself: fetched from the official sources, served behind the
// login. A reader's browser asks no map provider anything, so none sees the device or its address.
// (What a provider does see, beyond what the relay sends, is in tiles.ts beside AGENT: Cloudflare
// names the site's domain in a `cf-worker` header on every request. No test here can show that:
// it is added by the runtime, outside the code.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inflateSync } from 'node:zlib';
import { toThisMachine } from './lib/loopback.ts';   // first: it keeps the real fetch, for a stand-in source on this machine
import { browse, session, testDb } from './lib/testdb.ts';
import { AGENT, bounds, jpegSize, LAYERS, MAX_BYTES, mayKeep, PATIENCE, servable, tile as relay, tileOf } from './tiles.ts';

type Env = Parameters<typeof browse>[0];
/** The last twelve bytes of every PNG: the IEND chunk, empty, with its checksum. */
const IEND = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
/** The two ends of a PNG that says it is `w` by `h` pixels: the signature and the IHDR chunk, then `middle` bytes, then IEND. */
const pngOf = (w: number, h: number, middle = 0): Uint8Array => {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0, 1, 2, 3, 4];
  const png = new Uint8Array(head.length + middle + IEND.length);
  png.set(head);
  png.set(IEND, head.length + middle);
  new DataView(png.buffer).setUint32(16, w);
  new DataView(png.buffer).setUint32(20, h);
  return png;
};
// What a source answers in these tests: the two ends of a tile. The relay passes on no PNG that does not start and end as one.
const PNG = pngOf(256, 256);
const asked: Array<{ url: string; agent: string | null; referer: string | null }> = [];
let upstream: () => Response = () => new Response(PNG, { headers: { 'content-type': 'image/png' } });
globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
  asked.push({ url: String(url), agent: new Headers(init?.headers).get('user-agent'), referer: new Headers(init?.headers).get('referer') });
  return upstream();
}) as typeof fetch;
const fresh = () => { asked.length = 0; upstream = () => new Response(PNG, { headers: { 'content-type': 'image/png' } }); return testDb(); };
const tile = async (env: Env, path: string, init: RequestInit = {}) => browse(env, path, { ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });

// The Grote Markt of Mechelen, a public square: 51.0281 N, 4.4803 E.
const MARKET = [51.0281, 4.4803] as const;
const [X, Y] = tileOf(...MARKET, 19);

test('a tile is let through by the cookie\'s own signature, without a call to the database: it says nothing of anyone', async () => {
  const made = fresh();
  const cookie = await session(made.env);
  made.calls();
  const res = await browse(made.env, `/tiles/aerial/19/${X}/${Y}`, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.equal(made.calls(), 0, 'one map view asks for dozens of tiles');
  const forged = await browse(made.env, `/tiles/aerial/19/${X}/${Y}`, { headers: { cookie: cookie.replace(/.$/, (c) => (c === '0' ? '1' : '0')) } });
  assert.equal(forged.status, 303, 'a cookie the site did not sign is sent to sign in');
});

test('a tile is served from the site, fetched from the source with an honest name', async () => {
  const { env } = fresh();
  assert.deepEqual([X, Y], [268668, 175454], 'the tile numbers are the standard ones');
  const res = await tile(env, `/tiles/aerial/19/${X}/${Y}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG);
  assert.equal(asked.length, 1);
  assert.equal(asked[0]!.url, `https://geo.api.vlaanderen.be/OMWRGBMRVL/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=omwrgbmrvl&STYLE=&FORMAT=image/png&TILEMATRIXSET=GoogleMapsVL&TILEMATRIX=19&TILEROW=${Y}&TILECOL=${X}`);
  assert.equal(asked[0]!.agent, AGENT);
  assert.equal(res.headers.get('cache-control'), 'private, max-age=604800', 'the reader\'s browser may keep a tile; nobody else may');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff', 'a tile is a picture and nothing else, whatever its bytes');
  assert.equal(res.headers.get('content-security-policy'), "default-src 'none'");
});

test('every layer asks its own source, in that source\'s own order of row and column', async () => {
  const { env } = fresh();
  const [x, y] = tileOf(...MARKET, 17);
  const url: Record<string, string> = {};
  const ask = async (layer: string, path: string) => { asked.length = 0; assert.equal((await tile(env, path)).status, 200, path); url[layer] = asked[0]!.url; };
  for (const layer of ['aerial', 'plan-grey', 'osm-be', 'noise', 'noise-bxl', 'flood']) await ask(layer, `/tiles/${layer}/17/${x}/${y}`);
  await ask('cloudless', `/tiles/cloudless/14/${x >> 3}/${y >> 3}`);
  const b = bounds(17, x, y).join(',');
  assert.equal(url.aerial, `https://geo.api.vlaanderen.be/OMWRGBMRVL/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=omwrgbmrvl&STYLE=&FORMAT=image/png&TILEMATRIXSET=GoogleMapsVL&TILEMATRIX=17&TILEROW=${y}&TILECOL=${x}`);
  assert.match(url['plan-grey']!, /\/GRB\/wmts\?.*LAYER=grb_bsk_grijs&.*TILEMATRIX=17&TILEROW=\d+&TILECOL=\d+$/);
  assert.equal(url['osm-be'], `https://tile.openstreetmap.be/osmbe/17/${x}/${y}.png`, 'column before row');
  assert.equal(url.cloudless, `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/14/${y >> 3}/${x >> 3}.jpg`, 'row before column, a JPEG');
  // Road noise in Flanders is two maps: every road inside an agglomeration, and the major roads
  // everywhere. The stored reading uses both, so the picture over the map shows both: with the
  // first alone, a home by a motorway in the open country had "75+" in its legend over a map with no noise on it.
  assert.equal(url.noise, `https://www.mercator.vlaanderen.be/raadpleegdienstenmercatorpubliek/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=hh:hh_agglo_weg_lden_2021_c,hh:hh_weg_aan_lden_2021_c&STYLES=&CRS=EPSG:3857&BBOX=${b}&WIDTH=256&HEIGHT=256&FORMAT=image/png&TRANSPARENT=true`);
  assert.equal(url['noise-bxl'], `https://ows.environnement.brussels/noise?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=noise_road_lden_16&STYLES=&CRS=EPSG:3857&BBOX=${b}&WIDTH=256&HEIGHT=256&FORMAT=image/png&TRANSPARENT=true`);
  assert.equal(url.flood, `https://inspirepub.waterinfo.be/arcgis/rest/services/watertoets/watertoets_pluviaal/MapServer/export?bbox=${b}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image`);
  // Further out, the whole world: from space, and on the open map.
  await ask('world', '/tiles/cloudless/0/0/0');
  assert.equal(url.world, 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/0/0/0.jpg');
  await ask('world', '/tiles/osm-be/1/1/0');
  assert.equal(url.world, 'https://tile.openstreetmap.be/osmbe/1/1/0.png');
  for (const layer of Object.values(LAYERS)) assert.ok(layer.credit.length > 5 && layer.name.length > 2, 'every layer says whose it is');
  assert.ok(Object.keys(LAYERS).every((k) => servable(k, LAYERS[k]!.max, ...tileOf(...MARKET, LAYERS[k]!.max))), 'every layer serves Mechelen at its closest zoom');
});

test('a tile\'s bounds are those of the Web Mercator grid', () => {
  const R = 20037508.342789244;   // the half-width of the world in EPSG:3857, as every source states it
  assert.deepEqual(bounds(0, 0, 0), [-R, -R, R, R], 'the whole world');
  assert.deepEqual(bounds(1, 1, 0), [0, 0, R, R], 'the north-east quarter');
  bounds(2, 0, 3).forEach((v, i) => assert.ok(Math.abs(v - [-R, -R, -R / 2, -R / 2][i]!) < 1e-6, 'the south-west corner tile'));
  // The tile over a point at 17 holds it: 51.04 N and 4.47 E are 497 598.12 m east and 6 628 372.31 m north
  // (the numbers the noise lookup asks with: tests/test_noise.py).
  const [w, s, e, n] = bounds(17, ...tileOf(51.04, 4.47, 17));
  assert.ok(w <= 497598.12 && e >= 497598.12 && s <= 6628372.31 && n >= 6628372.31, `${w} ${s} ${e} ${n}`);
  assert.ok(Math.abs(e - w - 305.748) < 0.001, 'a tile at 17 is 305.75 m of the projection wide');
});

test('OpenStreetMap\'s own tile servers are not a source: their policy asks a relay for a contactable name and the Referer, and none is sent', async () => {
  const { env } = fresh();
  const [ox, oy] = tileOf(...MARKET, 13);
  assert.equal((await tile(env, `/tiles/osm/13/${ox}/${oy}`)).status, 404, 'no layer of that name');
  assert.equal(asked.length, 0);
  assert.ok(!Object.keys(LAYERS).includes('osm'));
  // Nor the servers of OSM France or OSM Germany, whose policies follow the Foundation's.
  for (const layer of Object.values(LAYERS)) assert.doesNotMatch(new URL(layer.url(13, ox, oy)).hostname, /(^|\.)openstreetmap\.(org|fr|de)$/);
  // The open map is OpenStreetMap Belgium's, drawn by Champs-Libres. Its policy asks for its two credits on the map, and nothing else.
  assert.match(LAYERS['osm-be']!.credit, /© OpenStreetMap contributors/);
  assert.match(LAYERS['osm-be']!.credit, /Champs-Libres/);
  for (const layer of Object.keys(LAYERS)) {
    const z = Math.min(17, LAYERS[layer]!.max);
    assert.equal((await tile(env, `/tiles/${layer}/${z}/${X >> (19 - z)}/${Y >> (19 - z)}`)).status, 200, layer);
  }
  assert.equal(asked.length, Object.keys(LAYERS).length);
  assert.ok(asked.every((a) => a.referer === null), 'no source is told where the request came from');
  assert.match(AGENT, /^[a-z-]+\/[\d.]+ \([a-z ,]+\)$/);
  assert.ok(asked.every((a) => a.agent === AGENT), 'and none is given a contact by the relay: that is the owner\'s to add');
});

test('a tile is only for who is signed in, and only by GET', async () => {
  const { env } = fresh();
  const res = await browse(env, `/tiles/aerial/19/${X}/${Y}`);
  assert.deepEqual([res.status, res.headers.get('location')], [303, `/login/?next=${encodeURIComponent(`/tiles/aerial/19/${X}/${Y}`)}`]);
  assert.equal((await tile(env, `/tiles/aerial/19/${X}/${Y}`, { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' } })).status, 405);
  assert.equal(asked.length, 0);
});

test('nothing but a real tile, of the world far out and of Belgium closer in, in a layer that exists, is ever asked for', async () => {
  const { env } = fresh();
  const at = (lat: number, lon: number, z: number) => tileOf(lat, lon, z).join('/');
  const [paris, madrid, newYork, namur, lille] = [[48.8566, 2.3522], [40.4168, -3.7038], [40.7128, -74.006], [50.4669, 4.8675], [50.6292, 3.0573]] as Array<[number, number]>;
  const bad = [
    `/tiles/satellite/19/${X}/${Y}`,                     // no such layer
    `/tiles/topo/15/${X >> 4}/${Y >> 4}`,                // the NGI's map is not served
    `/tiles/plan/17/${X >> 2}/${Y >> 2}`,                // nor the colour GRB
    `/tiles/osm/13/${X >> 6}/${Y >> 6}`,                 // OpenStreetMap's own servers are not a source
    `/tiles/urbis-grey/17/${X >> 2}/${Y >> 2}`,          // nor UrbIS, which no longer serves its grey map
    `/tiles/plan-grey/16/${X >> 3}/${Y >> 3}`,           // nor the grey map further out than it is drawn
    `/tiles/noise/15/${X >> 4}/${Y >> 4}`,               // nor an overlay further out than it is drawn
    `/tiles/constructor/17/${X >> 2}/${Y >> 2}`,         // a name every object has is not a layer
    `/tiles/valueof/17/${X >> 2}/${Y >> 2}`, `/tiles/hasownproperty/17/${X >> 2}/${Y >> 2}`,
    `/tiles/aerial/13/${X >> 6}/${Y >> 6}`,              // nor the photos further out than they are drawn: the satellite's there
    `/tiles/aerial/21/${X * 4}/${Y * 4}`, `/tiles/aerial/22/${X * 8}/${Y * 8}`,   // deeper than the photos are drawn
    `/tiles/cloudless/15/${X >> 4}/${Y >> 4}`,           // deeper than the satellite's own pixels
    `/tiles/osm-be/19/${X}/${Y}`,                        // deeper than the open map is drawn
    `/tiles/aerial/5/16/10`,                             // the whole of Europe from Flanders' photos: not what this is for
    `/tiles/aerial/19/${X}.5/${Y}`, `/tiles/aerial/19/-1/${Y}`, `/tiles/aerial/19/${X}/${Y}/extra`, `/tiles/aerial/19/${X}`,
    `/tiles/aerial/19/${2 ** 19}/${Y}`,                  // off the edge of the world
    `/tiles/aerial/17/${at(...paris, 17)}`,              // a real tile, of somewhere else
    `/tiles/aerial/14/${at(...namur, 14)}`,              // Namur: in Belgium, and no photo of Flanders' covers it
    `/tiles/aerial/17/${at(50.717, 4.608, 17)}`,         // Wavre: inside the box their capabilities give, and clear (map/cover.ts)
    `/tiles/plan-grey/17/${at(50.84675, 4.35246, 17)}`,  // the GRB in the middle of Brussels: Flanders' map, clear there
    `/tiles/noise/17/${at(...paris, 17)}`,
    `/tiles/cloudless/11/${at(...madrid, 11)}`,          // closer in than the world's zooms, far from Belgium
    `/tiles/osm-be/14/${at(...newYork, 14)}`,
    `/tiles/osm-be/11/${at(54.5, 4.5, 11)}`,             // north of Belgium's margin
    `/tiles/cloudless/12/${at(50.9, 10.2, 12)}`,         // east of it
    `/tiles/aerial/019/${X}/${Y}`, `/tiles/aerial/19/0x41A7E/${Y}`,
  ];
  for (const path of bad) assert.equal((await tile(env, path)).status, 404, path);
  assert.equal(asked.length, 0, 'the sources were never troubled');
  // What is served: the world from space and on the open map, out to zoom 10; closer in, Belgium with a margin round it.
  const good = ['/tiles/cloudless/0/0/0', '/tiles/osm-be/0/0/0', `/tiles/cloudless/10/${at(...madrid, 10)}`, `/tiles/osm-be/10/${at(...newYork, 10)}`,
    `/tiles/osm-be/14/${at(...lille, 14)}`, `/tiles/cloudless/14/${at(...paris, 14)}`, `/tiles/osm-be/18/${at(...namur, 18)}`, `/tiles/cloudless/13/${at(...namur, 13)}`,
    `/tiles/aerial/14/${X >> 5}/${Y >> 5}`, `/tiles/aerial/20/${X * 2}/${Y * 2}`, `/tiles/plan-grey/20/${X * 2}/${Y * 2}`, `/tiles/noise/19/${X}/${Y}`,
    `/tiles/aerial/17/${at(50.84675, 4.35246, 17)}`];   // Flanders' photos of the Grand-Place: they cover Brussels
  for (const path of good) assert.equal((await tile(env, path)).status, 200, path);
  assert.equal(asked.length, good.length);
});

test('a source that fails or answers with something that is not a picture gives an empty tile, and none of its words', async () => {
  const { env } = fresh();
  for (const answer of [
    () => new Response('<html>secret upstream error page</html>', { status: 500, headers: { 'content-type': 'text/html' } }),
    () => new Response('<ExceptionReport>TileOutOfRange</ExceptionReport>', { status: 400, headers: { 'content-type': 'text/xml' } }),
    () => new Response('<html>a login page</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    () => { throw new Error('connection reset'); },
  ]) {
    upstream = answer;
    const res = await tile(env, `/tiles/aerial/19/${X}/${Y}`);
    assert.equal(res.status, 200, 'a picture, so the map keeps its frame and shows no broken image');
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('x-tile'), 'missing');
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a PNG');
    assert.deepEqual([...bytes.slice(16, 24)], [0, 0, 1, 0, 0, 0, 1, 0], '256 by 256');
    assert.ok(!/secret|Exception|login page|reset/.test(new TextDecoder().decode(bytes)));
    assert.equal(res.headers.get('cache-control'), 'private, max-age=300', 'kept five minutes, then asked again');
  }
});

test('a name every object has is not a layer: refused before anything is run', async () => {
  const { env } = fresh();
  const logged: unknown[] = [];
  const error = console.error;
  console.error = (...a: unknown[]) => { logged.push(a); };
  try {
    for (const name of ['constructor', 'toString', 'tostring', 'valueOf', 'isPrototypeOf', '__proto__', 'hasOwnProperty']) {
      const res = await tile(env, `/tiles/${name}/17/${X >> 2}/${Y >> 2}`);
      assert.equal(res.status, 404, name);
      assert.equal(servable(name, 17, X >> 2, Y >> 2), false, `${name}: no page draws it either`);
    }
  } finally {
    console.error = error;
  }
  assert.deepEqual(logged, [], 'nothing was thrown along the way');
  assert.equal(asked.length, 0);
});

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

test('only a PNG is relayed: by what the source calls it and by what it is', async () => {
  const { env } = fresh();
  const send = (body: Uint8Array, type: string) => { upstream = () => new Response(body, { headers: { 'content-type': type } }); return tile(env, `/tiles/aerial/19/${X}/${Y}`); };
  const png = await send(PNG, 'IMAGE/PNG; charset=binary');
  assert.deepEqual([png.headers.get('content-type'), png.headers.get('x-tile')], ['image/png', null], 'the type that is told is the one type, not the source\'s words');
  assert.deepEqual(new Uint8Array(await png.arrayBuffer()), PNG);
  for (const [body, type, why] of [
    [SVG, 'image/svg+xml', 'an SVG can carry script, and would run at the site\'s own address'],
    [SVG, 'image/png', 'an SVG called a PNG'],
    [PNG, 'image/gif', 'a picture of another kind'],
    [PNG, 'image/x-png', 'a type that only looks like one'],
    [JPEG, 'image/jpeg', 'a JPEG, from a source that sends PNG: and twelve bytes are no JPEG'],
    [JPEG, 'image/png', 'a JPEG called a PNG'],
    [PNG, 'image/jpeg', 'a PNG called a JPEG'],
    [new Uint8Array(0), 'image/png', 'nothing at all'],
    [new TextEncoder().encode('<html>'), 'image/jpeg', 'a page called a JPEG'],
  ] as Array<[Uint8Array, string, string]>) {
    const res = await send(body, type);
    assert.equal(res.headers.get('x-tile'), 'missing', why);
    assert.equal(res.headers.get('content-type'), 'image/png', why);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', why);
    assert.equal(res.headers.get('content-security-policy'), "default-src 'none'", why);
    assert.ok(!new TextDecoder().decode(await res.arrayBuffer()).includes('script'), why);
  }
});

/** A JPEG that says it is `w` by `h`: its markers and segments in order, a few bytes of picture, and its end. `sof`: the kind of frame. */
const jpegOf = (w: number, h: number, { sof = 0xc0, end = true, scanFirst = false, pad = 0 } = {}): Uint8Array => {
  const seg = (m: number, body: number[]) => [0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  const frame = seg(sof, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
  const scan = seg(0xda, [1, 1, 0, 0, 63, 0]);
  return new Uint8Array([0xff, 0xd8, ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...seg(0xdb, [0, ...Array<number>(64).fill(1)]),
    ...(scanFirst ? [] : frame), ...seg(0xc4, [0, ...Array<number>(16).fill(0)]), ...scan, ...(scanFirst ? frame : []), 1, 2, 3, 4, ...Array<number>(pad).fill(7), ...(end ? [0xff, 0xd9] : [])]);
};

test('a JPEG is relayed only for the source that sends JPEG, and only whole: 256 by 256, and ending as a JPEG ends', async () => {
  const photo = new Uint8Array(readFileSync(new URL('../../tests/fixtures/tiles/cloudless-12-2098-1370.jpg', import.meta.url)));
  assert.deepEqual(jpegSize(photo), [256, 256], 'the satellite\'s tile says 256 by 256 in its frame header');
  assert.deepEqual(jpegSize(jpegOf(300, 200)), [300, 200], 'width, then height');
  assert.equal(jpegSize(jpegOf(256, 256, { scanFirst: true })), null, 'no frame header before the picture data: no size');
  const cache = cacheHere();
  try {
    let next = 0;   // each picture at a tile of its own: one the site kept is not asked of its source again
    const path = () => `/tiles/cloudless/14/${(X >> 5) + next++}/${Y >> 5}`;
    const from = (body: Uint8Array, type: string) => (async () => new Response(body, { headers: { 'content-type': type, 'cache-control': 'max-age=604800' } })) as typeof fetch;
    for (const [body, type, why] of [
      [photo, 'image/jpeg', 'the satellite\'s tile'],
      [jpegOf(256, 256), 'IMAGE/JPEG; charset=binary', 'the type is read as the source writes it'],
      [jpegOf(256, 256, { sof: 0xc2 }), 'image/jpeg', 'a progressive JPEG is a JPEG'],
    ] as Array<[Uint8Array, string, string]>) {
      const res = await relay(path(), NOW, from(body, type));
      assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('x-tile')], [200, 'image/jpeg', null], why);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', why);
      assert.deepEqual(new Uint8Array(await res.arrayBuffer()), body, why);
    }
    assert.equal(cache.puts.length, 3, 'each kept, as its source allows');
    for (const [body, type, why] of [
      [jpegOf(512, 512), 'image/jpeg', 'a picture four times a tile'],
      [jpegOf(256, 255), 'image/jpeg', 'one row too few'],
      [jpegOf(257, 256), 'image/jpeg', 'one column too many'],
      [jpegOf(256, 256, { end: false }), 'image/jpeg', 'no end: cut short, it would draw grey where it stopped'],
      [photo.slice(0, -1), 'image/jpeg', 'the satellite\'s tile one byte short'],
      [new Uint8Array([...photo, 0]), 'image/jpeg', 'the satellite\'s tile with a byte after its end'],
      [jpegOf(256, 256, { scanFirst: true }), 'image/jpeg', 'the picture data before the frame header'],
      [jpegOf(256, 256), 'image/png', 'a JPEG called a PNG'],
      [PNG, 'image/png', 'a PNG, from the source that sends JPEG'],
      [PNG, 'image/jpeg', 'a PNG called a JPEG'],
      [SVG, 'image/jpeg', 'an SVG called a JPEG'],
      [photo.slice(0, 3), 'image/jpeg', 'three bytes that start like a JPEG'],
      [jpegOf(256, 256, { pad: MAX_BYTES }), 'image/jpeg', 'a JPEG over 1 MB'],
    ] as Array<[Uint8Array, string, string]>) {
      const res = await relay(path(), NOW, from(body, type));
      assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('x-tile'), res.headers.get('cache-control')], [200, 'image/png', 'missing', 'private, max-age=300'], why);
      assert.equal(pixels(new Uint8Array(await res.arrayBuffer())).w, 256, `${why}: what comes is a tile made here, clear`);
    }
    // And the other way: the JPEG from a source that sends PNG.
    const wrong = await relay(`/tiles/aerial/18/${X >> 1}/${Y >> 1}`, NOW, from(photo, 'image/jpeg'));
    assert.equal(wrong.headers.get('x-tile'), 'missing', 'Flanders\' photos come as PNG: a JPEG from there is not passed on');
    assert.equal(cache.puts.length, 3, 'none of these is kept');
  } finally {
    cache.clear();
  }
});

/** A PNG's pixels as [r, g, b, a], for the pictures the relay makes itself: palette or RGBA, rows unfiltered. */
function pixels(bytes: Uint8Array): { w: number; h: number; at: (x: number, y: number) => [number, number, number, number] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Record<string, Uint8Array[]> = {};
  for (let at = 8; at < bytes.length;) {
    const n = view.getUint32(at);
    (chunks[new TextDecoder().decode(bytes.slice(at + 4, at + 8))] ??= []).push(bytes.slice(at + 8, at + 8 + n));
    at += 12 + n;
  }
  const ihdr = chunks.IHDR![0]!;
  const head = new DataView(ihdr.buffer, ihdr.byteOffset, ihdr.byteLength);
  const [w, h, depth, kind] = [head.getUint32(0), head.getUint32(4), head.getUint8(8), head.getUint8(9)];
  const raw = inflateSync(Buffer.concat(chunks.IDAT!));
  const bits = kind === 3 ? depth : kind === 6 ? 32 : 16;
  const stride = Math.ceil((w * bits) / 8) + 1;
  const plte = chunks.PLTE?.[0], trns = chunks.tRNS?.[0];
  return {
    w, h,
    at: (x, y) => {
      assert.equal(raw[y * stride], 0, 'rows unfiltered');
      const row = y * stride + 1;
      if (kind === 6) return [raw[row + x * 4]!, raw[row + x * 4 + 1]!, raw[row + x * 4 + 2]!, raw[row + x * 4 + 3]!];
      if (kind === 4) return [raw[row + x * 2]!, raw[row + x * 2]!, raw[row + x * 2]!, raw[row + x * 2 + 1]!];
      const i = (raw[row + ((x * depth) >> 3)]! >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
      return [plte![i * 3]!, plte![i * 3 + 1]!, plte![i * 3 + 2]!, trns && i < trns.length ? trns[i]! : 255];
    },
  };
}

test('a noise or flood tile that could not be had is hatched "not read", never clear: clear reads as quiet, or dry', async () => {
  const { env } = fresh();
  const [x, y] = tileOf(...MARKET, 17);
  for (const layer of ['noise', 'noise-bxl', 'flood']) {
    for (const answer of [
      () => new Response('<ServiceExceptionReport/>', { status: 200, headers: { 'content-type': 'text/xml' } }),
      () => new Response('down', { status: 503 }),
      () => { throw new Error('timed out'); },
    ]) {
      upstream = answer;
      const res = await tile(env, `/tiles/${layer}/17/${x}/${y}`);
      assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('x-tile')], [200, 'image/png', 'unread'], layer);
      assert.equal(res.headers.get('cache-control'), 'private, max-age=300', 'kept five minutes, then asked again');
      const p = pixels(new Uint8Array(await res.arrayBuffer()));
      assert.deepEqual([p.w, p.h], [256, 256]);
      let clear = 0, dark = 0, light = 0;
      for (let py = 0; py < 256; py++) {
        for (let px = 0; px < 256; px++) {
          const [r, g, b, a] = p.at(px, py);
          if (a === 0) clear++;
          else if (a >= 200 && r + g + b < 150) dark++;
          else if (a >= 200 && r + g + b > 600) light++;
        }
      }
      assert.equal(clear, 0, `${layer}: no pixel is clear, so no part of it can be read as "nothing here"`);
      assert.ok(dark > 4000 && light > 4000, `${layer}: dark and light lines, so it shows on a photo and on a grey map (${dark}, ${light})`);
      assert.ok(dark + light < 256 * 256 / 2, `${layer}: lines, not a slab: the map under it still shows`);
      // The lines run on from tile to tile: the left edge meets the right, the top the bottom.
      for (let i = 0; i < 256; i++) {
        assert.deepEqual(p.at(0, i), p.at(255, (i + 1) % 256), 'across');
        assert.deepEqual(p.at(i, 0), p.at((i + 1) % 256, 255), 'down');
      }
    }
  }
  // A tile of the picture under the map that could not be had stays clear: the frame shows, and nothing is claimed.
  upstream = () => new Response('down', { status: 503 });
  for (const [layer, path] of [['aerial', `/tiles/aerial/17/${x}/${y}`], ['plan-grey', `/tiles/plan-grey/17/${x}/${y}`], ['osm-be', `/tiles/osm-be/17/${x}/${y}`],
    ['cloudless', `/tiles/cloudless/14/${x >> 3}/${y >> 3}`]] as Array<[string, string]>) {
    const res = await tile(env, path);
    assert.equal(res.headers.get('x-tile'), 'missing', layer);
    const p = pixels(new Uint8Array(await res.arrayBuffer()));
    assert.deepEqual([p.w, p.h], [256, 256]);
    for (let i = 0; i < 256; i += 5) for (let j = 0; j < 256; j += 5) assert.equal(p.at(i, j)[3], 0, `${layer}: clear all over`);
  }
});

// ---------------------------------------------------------------- keeping a tile

const NOW = 1_790_000_000_000;
const HOUR = 3600, WEEK = 604_800, MONTH = 2_592_000;
interface Kept { url: string; cacheControl: string | null; until: string | null }
/** Cloudflare's cache at one location, as the relay uses it: what was put, and what a match finds. */
function cacheHere(): { puts: Kept[]; clear: () => void } {
  const store = new Map<string, Response>();
  const puts: Kept[] = [];
  (globalThis as { caches?: unknown }).caches = {
    default: {
      match: async (req: Request) => store.get(req.url)?.clone(),
      put: async (req: Request, res: Response) => {
        puts.push({ url: req.url, cacheControl: res.headers.get('cache-control'), until: res.headers.get('x-until') });
        store.set(req.url, res);
      },
    },
  };
  return { puts, clear: () => { delete (globalThis as { caches?: unknown }).caches; } };
}
const source = (cacheControl: string | null) => {
  let asks = 0;
  const send = (async () => { asks++; return new Response(PNG, { headers: { 'content-type': 'image/png', ...(cacheControl === null ? {} : { 'cache-control': cacheControl }) } }); }) as typeof fetch;
  return { send, asks: () => asks };
};
const PATH = `/tiles/plan-grey/17/${X >> 2}/${Y >> 2}`;

test('how long a tile may be kept is what its source says, a month at most', () => {
  const said = (cacheControl: string | null) => mayKeep(new Headers(cacheControl === null ? {} : { 'cache-control': cacheControl }), NOW);
  assert.equal(said(null), MONTH, 'a source that says nothing forbids nothing: a month');
  assert.equal(said('max-age=86400, must-revalidate'), 86_400, 'UrbIS, as it answers: a day');
  assert.equal(said('public, max-age=31536000, immutable'), MONTH, 'a year: still a month');
  assert.equal(said('public, s-maxage=600, max-age=86400'), 600, 'what it says to a cache that is not the reader\'s browser comes first');
  assert.equal(said('public'), MONTH);
  for (const never of ['no-store, must-revalidate, no-cache', 'no-store', 'no-cache', 'private, max-age=600', 'No-Store', 'max-age=3600, private', 'no-cache="set-cookie"',
    'max-age=0', 'must-revalidate,max-age=0,public', 'max-age=soon', 'max-age=-5', 'max-age=1.5']) {
    assert.equal(said(never), 0, `${never}: not kept at all`);
  }
});

test('the site keeps a tile only as its source allows; a source that says no-store is asked every time', async () => {
  for (const [said, kept, browser, why] of [
    ['no-store, must-revalidate, no-cache', null, HOUR, 'GRB, as it answers: not kept by the site; an hour in the reader\'s own browser'],
    ['no-cache', null, HOUR, 'no-cache'],
    ['private, max-age=86400', null, HOUR, 'private: for one browser, and the site is not one'],
    ['max-age=86400, must-revalidate', 86_400, 86_400, 'UrbIS: a day, here and in the browser'],
    ['max-age=31536000', MONTH, WEEK, 'a year: a month here, a week in the browser'],
    [null, MONTH, WEEK, 'no word from the source'],
    ['max-age=600', 600, HOUR, 'ten minutes here; the browser never under an hour'],
  ] as Array<[string | null, number | null, number, string]>) {
    const cache = cacheHere();
    try {
      const from = source(said);
      const res = await relay(PATH, NOW, from.send);
      assert.equal(res.headers.get('cache-control'), `private, max-age=${browser}`, why);
      assert.deepEqual(cache.puts, kept === null ? [] : [{ url: `https://tiles.house.internal/plan-grey/17/${X >> 2}/${Y >> 2}`, cacheControl: `public, max-age=${kept}`, until: String(NOW + kept * 1000) }], why);
      // Asked again a minute later: from the site's own copy when it kept one, from the source when it did not.
      const again = await relay(PATH, NOW + 60_000, from.send);
      assert.equal(from.asks(), kept === null ? 2 : 1, why);
      assert.deepEqual(new Uint8Array(await again.arrayBuffer()), PNG);
      assert.equal(again.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(again.headers.get('content-security-policy'), "default-src 'none'");
    } finally {
      cache.clear();
    }
  }
});

test('the browser is told no longer than the source still allows, and never under an hour', async () => {
  const cache = cacheHere();
  try {
    const from = source('max-age=86400');
    await relay(PATH, NOW, from.send);
    const after = async (seconds: number) => (await relay(PATH, NOW + seconds * 1000, from.send)).headers.get('cache-control');
    assert.equal(await after(0), 'private, max-age=86400');
    assert.equal(await after(80_000), 'private, max-age=6400', 'what is left of the day');
    assert.equal(await after(86_000), 'private, max-age=3600', 'the hour that is the least it is told');
    assert.equal(from.asks(), 1);
    // A failed tile is never kept by the site, hatched or clear.
    const down = (async () => new Response('down', { status: 503 })) as typeof fetch;
    await relay(`/tiles/noise/17/${X >> 2}/${Y >> 2}`, NOW, down);
    await relay(`/tiles/aerial/17/${X >> 2}/${Y >> 2}`, NOW, down);
    assert.equal(cache.puts.length, 1);
  } finally {
    cache.clear();
  }
});

// ---------------------------------------------------------------- a source that cannot be trusted to answer well

test('a PNG is passed on only when its header says it is a tile: 256 by 256', async () => {
  const cache = cacheHere();
  try {
    const from = (body: Uint8Array) => (async () => new Response(body, { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=86400' } })) as typeof fetch;
    const good = await relay(PATH, NOW, from(PNG));
    assert.deepEqual([good.headers.get('content-type'), good.headers.get('x-tile')], ['image/png', null]);
    assert.deepEqual(new Uint8Array(await good.arrayBuffer()), PNG);
    assert.equal(cache.puts.length, 1, 'a tile is kept');
    const chunk = (name: string, length: number) => { const b = pngOf(256, 256); new DataView(b.buffer).setUint32(8, length); b.set([...name].map((c) => c.charCodeAt(0)), 12); return b; };
    for (const [body, why] of [
      [PNG.slice(0, 8), 'the eight bytes every PNG starts with, and nothing after them'],
      [new Uint8Array([...PNG.slice(0, 8), 1, 2, 3]), 'a signature and three bytes'],
      [PNG.slice(0, 23), 'a header cut off one byte short of its height'],
      [pngOf(512, 512), 'a picture four times a tile'],
      [pngOf(256, 257), 'one row too many'],
      [pngOf(255, 256), 'one column too few'],
      [pngOf(1, 1), 'a single pixel'],
      [pngOf(0, 0), 'no pixels'],
      [pngOf(256 + 65536, 256), '256 in its low bytes only'],
      [pngOf(256, 256 + 16777216), '256 in its low bytes only, the other way'],
      [chunk('tEXt', 13), 'a first chunk that is not the header'],
      [chunk('IHDR', 14), 'a header of the wrong length'],
    ] as Array<[Uint8Array, string]>) {
      for (const [path, tag] of [[`/tiles/aerial/17/${X >> 2}/${Y >> 2}`, 'missing'], [`/tiles/flood/17/${X >> 2}/${Y >> 2}`, 'unread']]) {
        const res = await relay(path!, NOW, from(body));
        assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('x-tile')], [200, 'image/png', tag], why);
        assert.equal(res.headers.get('cache-control'), 'private, max-age=300', `${why}: asked again in five minutes`);
        assert.deepEqual(pixels(new Uint8Array(await res.arrayBuffer())).w, 256, `${why}: what comes is a tile made here`);
      }
    }
    assert.equal(cache.puts.length, 1, 'and none of them is kept, whatever its source allows');
  } finally {
    cache.clear();
  }
});

// Eleven tiles in the kind, the size and the manner of each of the seven sources, drawn by tests/made_tiles.py.
const DRAWN = readdirSync(new URL('../../tests/fixtures/tiles/', import.meta.url)).filter((f) => /\.(png|jpg)$/.test(f)).sort()
  .map((file) => {
    const m = /^([a-z-]+)-(\d+)-(\d+)-(\d+)\.(png|jpg)$/.exec(file)!;
    return { file, layer: m[1]!, path: `/tiles/${m[1]}/${m[2]}/${m[3]}/${m[4]}`, type: m[5] === 'jpg' ? 'image/jpeg' : 'image/png',
      bytes: new Uint8Array(readFileSync(new URL(`../../tests/fixtures/tiles/${file}`, import.meta.url))) };
  });
const answering = (body: Uint8Array, headers: Record<string, string> = {}, type = 'image/png') => (async () => new Response(body, { headers: { 'content-type': type, ...headers } })) as typeof fetch;
/** What the relay gives for a tile that could not be had: made here, kept five minutes, hatched over the map and clear under it. */
const refused = async (res: Response, layer: string, why: string) => {
  assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('x-tile'), res.headers.get('cache-control')],
    [200, 'image/png', LAYERS[layer]!.overlay ? 'unread' : 'missing', 'private, max-age=300'], why);
  assert.equal(pixels(new Uint8Array(await res.arrayBuffer())).w, 256, `${why}: what comes is a tile made here`);
};

test('a tile of every source is passed on, byte for byte', async () => {
  assert.equal(DRAWN.length, 11);
  assert.deepEqual([...new Set(DRAWN.map((t) => t.layer))].sort(), Object.keys(LAYERS).sort(), 'at least one of each of the seven sources');
  assert.deepEqual(DRAWN.filter((t) => t.type === 'image/jpeg').map((t) => t.layer), ['cloudless'], 'the one source that sends JPEG');
  const cache = cacheHere();
  try {
    for (const t of DRAWN) {
      const res = await relay(t.path, NOW, answering(t.bytes, {}, t.type));
      assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('x-tile')], [200, t.type, null], t.file);
      assert.deepEqual(new Uint8Array(await res.arrayBuffer()), t.bytes, t.file);
      assert.ok(t.bytes.length < MAX_BYTES / 10, `${t.file}: ${t.bytes.length} bytes, far under the most a tile may weigh`);
    }
    assert.equal(cache.puts.length, 11, 'and each is kept');
  } finally {
    cache.clear();
  }
});

test('a picture cut short is not a tile: it must end as a PNG or a JPEG ends, or the part that is missing would draw clear', async () => {
  const cache = cacheHere();
  try {
    // A Brussels noise tile cut to 60% of its bytes drew its top, and left the loud road at the bottom clear.
    const noise = DRAWN.find((t) => t.file === 'noise-bxl-16-33560-21984.png')!;
    const cut = noise.bytes.slice(0, Math.floor(noise.bytes.length * 0.6));
    assert.deepEqual([noise.bytes.length, cut.length], [2799, 1679]);
    await refused(await relay(noise.path, NOW, answering(cut, { 'cache-control': 'max-age=86400' })), 'noise-bxl', 'a noise tile cut to 60%');
    for (const t of DRAWN) {
      for (const [keep, why] of [[0.1, 'a tenth'], [0.6, '60%'], [0.99, 'all but a hundredth']] as Array<[number, string]>) {
        await refused(await relay(t.path, NOW, answering(t.bytes.slice(0, Math.floor(t.bytes.length * keep)), {}, t.type)), t.layer, `${t.file} cut to ${why}`);
      }
      await refused(await relay(t.path, NOW, answering(t.bytes.slice(0, -1), {}, t.type)), t.layer, `${t.file} one byte short`);
      await refused(await relay(t.path, NOW, answering(t.bytes.slice(0, -12), {}, t.type)), t.layer, `${t.file} with everything but its end`);
      await refused(await relay(t.path, NOW, answering(new Uint8Array([...t.bytes, 0]), {}, t.type)), t.layer, `${t.file} with a byte after its end`);
    }
    for (const [body, why] of [
      [noise.bytes.slice(0, 24), 'a header and nothing else: 24 bytes'],
      [noise.bytes.slice(0, 33), 'the header chunk whole, and nothing else: 33 bytes'],
      [new Uint8Array([...noise.bytes.slice(0, 24), ...IEND]), 'a header cut before its checksum, and an end: no room for both chunks'],
      [new Uint8Array([...noise.bytes.slice(0, 33), ...IEND.slice(1)]), 'an end one byte short'],
      [new Uint8Array([...noise.bytes.slice(0, -12), ...IEND.slice(0, 8), 0, 0, 0, 0]), 'an end chunk with another checksum'],
    ] as Array<[Uint8Array, string]>) {
      await refused(await relay(noise.path, NOW, answering(body, { 'cache-control': 'max-age=86400' })), 'noise-bxl', why);
      await refused(await relay(`/tiles/aerial/18/${X >> 1}/${Y >> 1}`, NOW, answering(body)), 'aerial', why);
    }
    assert.equal(cache.puts.length, 0, 'none of them is kept, whatever its source allows');
    // The same tile whole: passed on, and kept.
    const whole = await relay(noise.path, NOW, answering(noise.bytes, { 'cache-control': 'max-age=86400' }));
    assert.equal(whole.headers.get('x-tile'), null);
    assert.equal(cache.puts.length, 1);
  } finally {
    cache.clear();
  }
});

test('a copy the site kept is passed on only whole too: one kept cut short is asked of its source again', async () => {
  const noise = DRAWN.find((t) => t.file === 'noise-bxl-16-33560-21984.png')!;
  const key = `https://tiles.house.internal/${noise.path.slice('/tiles/'.length)}`;
  const cache = cacheHere();
  try {
    // Kept by an earlier version of the relay, which looked at the first 24 bytes only.
    await (globalThis as unknown as { caches: { default: Cache } }).caches.default.put(new Request(key),
      new Response(noise.bytes.slice(0, 1679), { headers: { 'content-type': 'image/png', 'x-until': String(NOW + 86_400_000) } }));
    let asks = 0;
    const send = (async () => { asks++; return new Response(noise.bytes, { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=86400' } }); }) as typeof fetch;
    const res = await relay(noise.path, NOW, send);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), noise.bytes, 'the whole tile, from its source');
    assert.equal(asks, 1);
    const again = await relay(noise.path, NOW + 60_000, send);
    assert.deepEqual(new Uint8Array(await again.arrayBuffer()), noise.bytes);
    assert.equal(asks, 1, 'and the whole one is the copy kept now');
  } finally {
    cache.clear();
  }
});

/** A source's answer whose body comes a piece at a time: how much of it was taken, and whether the relay hung up. */
function dribble(pieces: Uint8Array[], headers: Record<string, string> = {}) {
  const seen = { taken: 0, hungUp: false };
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) { if (i < pieces.length) { seen.taken += pieces[i]!.length; c.enqueue(pieces[i++]!); } else c.close(); },
    cancel() { seen.hungUp = true; },
  }, { highWaterMark: 0 });
  return { seen, send: (async () => new Response(body, { headers: { 'content-type': 'image/png', ...headers } })) as typeof fetch };
}

test('a body over 1 MB is not a tile: refused unread where the source states its length, and after 1 MB at most where it does not', async () => {
  assert.equal(MAX_BYTES, 1_048_576);
  const PIECE = 65_536;
  const head = PNG.slice(0, 33), zeros = new Uint8Array(PIECE);
  const cache = cacheHere();
  try {
    // 300 MB called a PNG, its length stated. Nothing of it is read.
    const stated = dribble([head, ...Array.from({ length: 64 }, () => zeros)], { 'content-length': String(300 * 1_048_576), 'cache-control': 'max-age=86400' });
    await refused(await relay(PATH, NOW, stated.send), 'plan-grey', 'a stated length over the limit');
    assert.deepEqual(stated.seen, { taken: 0, hungUp: true }, 'refused on the source\'s word, before a byte of the body is taken');
    // The same with no length stated: read until it is over the limit, and no further.
    const endless = dribble([head, ...Array.from({ length: 4600 }, () => zeros)], { 'cache-control': 'max-age=86400' });
    await refused(await relay(`/tiles/flood/17/${X >> 2}/${Y >> 2}`, NOW, endless.send), 'flood', 'no length stated, and no end in sight');
    assert.ok(endless.seen.taken > MAX_BYTES && endless.seen.taken <= MAX_BYTES + PIECE, `${endless.seen.taken} bytes taken of 301 million: the piece that passed the limit was the last`);
    assert.equal(endless.seen.hungUp, true, 'and the source is hung up on');
    // A length stated as under the limit is no promise: the body is still counted.
    const lying = dribble([head, ...Array.from({ length: 40 }, () => zeros)], { 'content-length': '1000' });
    await refused(await relay(PATH, NOW, lying.send), 'plan-grey', 'more than it said');
    assert.ok(lying.seen.taken <= MAX_BYTES + PIECE);
    // One byte over, in one piece and whole in every other way.
    await refused(await relay(PATH, NOW, answering(pngOf(256, 256, MAX_BYTES + 1 - PNG.length), { 'cache-control': 'max-age=86400' })), 'plan-grey', 'one byte over');
    assert.equal(cache.puts.length, 0, 'none of them is kept');
    // Exactly 1 MB, whole: a tile, if a heavy one. And the same in pieces.
    const heavy = pngOf(256, 256, MAX_BYTES - PNG.length);
    assert.equal(heavy.length, MAX_BYTES);
    const whole = await relay(PATH, NOW, answering(heavy, { 'content-length': String(MAX_BYTES) }));
    assert.equal(whole.headers.get('x-tile'), null, 'stated as exactly the limit, and so it is');
    assert.equal((await whole.arrayBuffer()).byteLength, MAX_BYTES);
    const noise = DRAWN.find((t) => t.file === 'noise-17-67167-43863.png')!;   // the source that states no length: it answers in chunks
    const pieces = dribble([noise.bytes.slice(0, 100), noise.bytes.slice(100, 2000), noise.bytes.slice(2000)]);
    const joined = await relay(noise.path, NOW, pieces.send);
    assert.deepEqual(new Uint8Array(await joined.arrayBuffer()), noise.bytes, 'a tile that came in pieces is put together as it was');
    assert.equal(pieces.seen.hungUp, false);
  } finally {
    cache.clear();
  }
});

/** A stand-in for a source, on this machine: what it was asked, and the relay's own request sent to it for real. */
async function standIn(answer: (path: string, res: import('node:http').ServerResponse, later: (ms: number, then: () => void) => void) => void) {
  const hits: string[] = [];
  const timers = new Set<NodeJS.Timeout>();
  const later = (ms: number, then: () => void) => { const t = setTimeout(() => { timers.delete(t); then(); }, ms); timers.add(t); };
  const server = createServer((req, res) => { hits.push(req.url ?? ''); answer(req.url ?? '', res, later); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    hits,
    /** A `fetch` that sends the relay's request, with everything the relay set on it, to this path of the stand-in. */
    at: (path: string) => toThisMachine(port, path),
    close: async () => { for (const t of timers) clearTimeout(t); server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
}

test('a redirect from a source is not followed: the tile could not be had', async () => {
  const source = await standIn((path, res) => {
    if (path === '/moved') { res.writeHead(302, { location: '/elsewhere' }); res.end(); return; }
    if (path === '/moved-for-good') { res.writeHead(301, { location: 'http://127.0.0.1:1/other-host' }); res.end(); return; }
    res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG);
  });
  const cache = cacheHere();
  try {
    const direct = await relay(PATH, NOW, source.at('/elsewhere'));
    assert.deepEqual(new Uint8Array(await direct.arrayBuffer()), PNG, 'the stand-in serves a tile when asked for it by its own address');
    for (const path of ['/moved', '/moved-for-good']) {
      const over = await relay(`/tiles/noise/17/${X >> 2}/${Y >> 2}`, NOW, source.at(path));
      assert.deepEqual([over.status, over.headers.get('x-tile'), over.headers.get('cache-control')], [200, 'unread', 'private, max-age=300'], `${path}: hatched over the map`);
      const under = await relay(`/tiles/aerial/17/${X >> 2}/${Y >> 2}`, NOW, source.at(path));
      assert.equal(under.headers.get('x-tile'), 'missing', `${path}: clear under it`);
      assert.equal(under.headers.get('location'), null, 'and the reader is not sent on either');
    }
    assert.deepEqual(source.hits, ['/elsewhere', '/moved', '/moved', '/moved-for-good', '/moved-for-good'], 'where the source pointed was never asked');
    assert.equal(cache.puts.length, 1, 'only the tile that came from where it was asked for is kept');
    // How it is asked matters: Node takes `redirect: 'error'` too, but workerd, which the site runs on, throws on that word
    // ("must be one of follow or manual"), and every tile would fail there while every test here passed.
    let mode: unknown;
    await relay(`/tiles/osm-be/17/${X >> 2}/${Y >> 2}`, NOW, (async (_url: unknown, init?: RequestInit) => { mode = init?.redirect; return new Response(PNG, { headers: { 'content-type': 'image/png' } }); }) as typeof fetch);
    assert.equal(mode, 'manual');
  } finally {
    cache.clear();
    await source.close();
  }
});

test('a source gets ten seconds: one that answers later, or stops halfway, is a tile that could not be had', async () => {
  assert.equal(PATIENCE, 10_000);
  // Late on purpose: the stand-in answers a second and a half after it is asked. The relay is given 50 ms here, not ten seconds.
  const source = await standIn((path, res, later) => {
    if (path === '/late') { later(1500, () => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); }); return; }
    if (path === '/halfway') { res.writeHead(200, { 'content-type': 'image/png' }); res.write(PNG.slice(0, 16)); later(1500, () => res.end(PNG.slice(16))); return; }
    res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG);
  });
  const cache = cacheHere();
  const logged: unknown[] = [];
  const error = console.error;
  console.error = (...a: unknown[]) => { logged.push(a); };
  try {
    for (const path of ['/late', '/halfway']) {
      const over = await relay(`/tiles/flood/17/${X >> 2}/${Y >> 2}`, NOW, source.at(path), 50);
      assert.deepEqual([over.status, over.headers.get('x-tile'), over.headers.get('cache-control')], [200, 'unread', 'private, max-age=300'],
        `${path}: hatched over the map, never left pending: a pending overlay is clear, and clear reads as dry`);
      const under = await relay(`/tiles/plan-grey/17/${X >> 2}/${Y >> 2}`, NOW, source.at(path), 50);
      assert.equal(under.headers.get('x-tile'), 'missing', `${path}: clear under it`);
    }
    assert.equal(cache.puts.length, 0, 'nothing of it is kept');
    assert.equal(logged.length, 4, 'each is noted in the log');
    // In time: the same stand-in, asked for a tile it gives at once, with the patience the site runs with.
    const prompt = await relay(PATH, NOW, source.at('/now'));
    assert.deepEqual(new Uint8Array(await prompt.arrayBuffer()), PNG);
  } finally {
    console.error = error;
    cache.clear();
    await source.close();
  }
});

/** A time as HTTP writes it: "Tue, 17 Nov 2026 23:19:34 GMT". */
const httpDate = (ms: number) => new Date(ms).toUTCString();

test('a source that says Pragma: no-cache, or whose Expires has passed, is not kept by the site', async () => {
  const DAY = 86_400;
  for (const [said, kept, why] of [
    [{ pragma: 'no-cache' }, 0, 'Pragma: no-cache, and nothing else'],
    [{ pragma: 'No-Cache' }, 0, 'in any case'],
    [{ expires: '0' }, 0, 'Expires: 0, which HTTP reads as a time that has passed'],
    [{ expires: '-1' }, 0, 'Expires: -1'],
    [{ expires: 'Thu, 01 Jan 1970 00:00:00 GMT' }, 0, 'the first second there was'],
    [{ expires: httpDate(NOW - 1000) }, 0, 'a second ago'],
    [{ expires: httpDate(NOW) }, 0, 'this very second'],
    [{ 'cache-control': 'max-age=600', expires: httpDate(NOW) }, 0, 'this very second, beside an age: it has passed, and the no is taken'],
    [{ expires: 'tomorrow' }, 0, 'a date that cannot be read has passed'],
    [{ expires: '2027' }, 0, 'a year alone is no HTTP date'],
    [{ 'cache-control': 'no-store, must-revalidate, no-cache', expires: '0', pragma: 'no-cache' }, 0, 'the GRB, with everything it answers'],
    [{ 'cache-control': 'max-age=86400', pragma: 'no-cache' }, 0, 'Pragma: no-cache beside an age: the no is taken'],
    [{ 'cache-control': 'max-age=86400', expires: '0' }, 0, 'an Expires that has passed beside an age: the no is taken'],
    [{ 'cache-control': 'public', expires: httpDate(NOW - DAY * 1000) }, 0, 'public, and expired yesterday'],
    // What still allows keeping: an Expires yet to come, and a Pragma that says something else.
    [{ expires: httpDate(NOW + DAY * 1000) }, DAY, 'kept until its Expires'],
    [{ expires: httpDate(NOW + 400 * DAY * 1000) }, MONTH, 'a month at most'],
    [{ 'cache-control': 'public', expires: httpDate(NOW + 3600_000) }, 3600, 'cache-control gives no age: Expires does'],
    [{ 'cache-control': 'max-age=86400, must-revalidate', expires: httpDate(NOW + 2 * DAY * 1000) }, DAY, 'UrbIS: where cache-control gives an age, that is the age'],
    [{ 'cache-control': 'max-age=600', expires: httpDate(NOW + DAY * 1000) }, 600, 'the age, not the later Expires'],
    [{ pragma: 'x-other' }, MONTH, 'a Pragma that does not say no-cache'],
    [{}, MONTH, 'no word at all'],
  ] as Array<[Record<string, string>, number, string]>) {
    assert.equal(mayKeep(new Headers(said), NOW), kept, why);
    // And through the relay: put in the site's cache, or not, and asked of the source again, or not.
    const cache = cacheHere();
    try {
      let asks = 0;
      const send = (async () => { asks++; return new Response(PNG, { headers: { 'content-type': 'image/png', ...said } }); }) as typeof fetch;
      const res = await relay(PATH, NOW, send);
      assert.deepEqual(cache.puts.map((p) => p.cacheControl), kept ? [`public, max-age=${kept}`] : [], why);
      assert.equal(res.headers.get('cache-control'), `private, max-age=${Math.min(WEEK, Math.max(HOUR, kept))}`, `${why}: the reader\'s own browser, an hour at least`);
      await relay(PATH, NOW + 60_000, send);
      assert.equal(asks, kept ? 1 : 2, `${why}: ${kept ? 'served from the site\'s copy' : 'asked of its source every time'}`);
    } finally {
      cache.clear();
    }
  }
});
