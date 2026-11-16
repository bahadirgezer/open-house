// The place, as the run sends it and reads it back: one row per home, every fact with its
// source, the point it was read at and the region whose maps cover it; nothing written from a
// batch with one malformed field. On real SQL. No two homes in one database share an address,
// and no assertion reads the clock: a time the site must judge is given to it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, testDb } from './lib/testdb.ts';
import { WITHIN_M, within } from './lib/place.ts';
import { ingest, Refused } from './store.ts';

const T = 1_790_000_000_000;
const RUN = { id: 'r_1', kind: 'normal', started: T, finished: null, summary: null };
const HOME = { id: 'p_voor', postcode: '2800', street: 'Voorbeeldsesteenweg', number: '12', lat: 51.04, lon: 4.47, price: 485000, status: 'for_sale', type: 'house' };
const RING = [[51.03979, 4.47009], [51.039805, 4.470135], [51.03994, 4.470061], [51.04007, 4.46999],
  [51.040055, 4.469945], [51.0399, 4.47003], [51.03979, 4.47009]];
const PLACE = {
  property_id: 'p_voor', looked_up_at: T - 60_000, read_lat: HOME.lat, read_lon: HOME.lon, region: 'be-vl', precision: 'exact',
  parcel_capakey: '12345A0001/00A000', parcel_ring: RING, parcel_m2: 110, parcel_source: 'Digitaal Vlaanderen, Adpf (administratieve percelen)',
  garden_lat: 51.03988, garden_lon: 4.47007,
  noise_front: 'Lden7074', noise_garden: 'Lden5559',
  noise_source: 'Departement Omgeving, strategische geluidsbelastingskaart 2021, wegverkeer agglomeraties, Lden',
  flood_plot: 0, flood_near: 2, flood_source: 'VMM, overstromingsgevoelige gebieden pluviaal 2023', error: null,
};
/** A look that failed: the point and the region are known, nothing was read. */
const FAILED = { property_id: 'p_voor', looked_up_at: T - 30_000, read_lat: HOME.lat, read_lon: HOME.lon, region: 'be-vl', precision: 'exact', error: 'noise at the front: no answer (no answer in 30 s)' };
/** Metres north and east of the home, as degrees: a degree of latitude is 110 574 m, of longitude 111 320 m × cos(latitude). */
const moved = (north: number, east: number) => ({ lat: HOME.lat + north / 110_574, lon: HOME.lon + east / (111_320 * Math.cos((HOME.lat * Math.PI) / 180)) });
const count = (raw: any, table: string) => raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const placeOf = (raw: any, id = 'p_voor') => raw.prepare('SELECT * FROM place WHERE property_id = ?').get(id);

test('the place table holds its shapes itself', () => {
  const { raw } = testDb();
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_1', 1, 1)`);
  const put = (cols: string, vals: string, region = `'be-vl'`, precision = `'exact'`, at = '51.03, 4.47') => () => {
    raw.exec(`DELETE FROM place`);
    raw.exec(`INSERT INTO place (property_id, looked_up_at, read_lat, read_lon, region, precision${cols}) VALUES ('p_1', 1, ${at}, ${region}, ${precision}${vals})`);
  };
  assert.throws(() => raw.exec(`INSERT INTO place (property_id, looked_up_at, read_lat, read_lon, region, precision) VALUES ('p_none', 1, 51.03, 4.47, 'be-vl', 'exact')`), 'a home that exists');
  assert.throws(put('', '', `'be-vl'`, `'roughly'`), 'precision is one of three');
  assert.throws(put(', flood_plot', ', 4'), 'flood classes are 0 to 3');
  assert.throws(put(', flood_near', ', -1'));
  assert.throws(put(', garden_lat, garden_lon', ', 48.85, 2.35'), 'a garden in Paris');
  assert.throws(put(', garden_lat', ', 51.03'), 'half a garden point');
  assert.throws(put(', noise_front', ", 'loud'"), 'a band as the noise map names it');
  assert.throws(put(', parcel_ring', ", 'not json'"));
  assert.doesNotThrow(put(', flood_plot, flood_near, noise_front, garden_lat, garden_lon', ", 3, NULL, 'Lden0040', 51.03, 4.47"));

  // The point a row was read at is part of the row: there is no reading of nowhere.
  assert.throws(() => raw.exec(`INSERT INTO place (property_id, looked_up_at, region, precision) VALUES ('p_1', 1, 'be-vl', 'exact')`), /NOT NULL/);
  assert.throws(() => raw.exec(`INSERT INTO place (property_id, looked_up_at, read_lon, region, precision) VALUES ('p_1', 1, 4.47, 'be-vl', 'exact')`), /NOT NULL constraint failed: place\.read_lat/);
  assert.throws(() => raw.exec(`INSERT INTO place (property_id, looked_up_at, read_lat, region, precision) VALUES ('p_1', 1, 51.03, 'be-vl', 'exact')`), /NOT NULL constraint failed: place\.read_lon/);
  assert.throws(() => raw.exec(`INSERT INTO place (property_id, looked_up_at, read_lon, precision) VALUES ('p_1', 1, 4.47, 'exact')`), /NOT NULL/, 'nor for a home in neither region');
  assert.throws(put('', '', `'be-vl'`, `'exact'`, '95.0, 4.47'), 'a latitude that is none');
  assert.throws(put('', '', `'be-vl'`, `'exact'`, '48.8566, 2.3522'), 'a point in a region is a point in Belgium');
  // The region is one of two, or none.
  assert.throws(put('', '', `'wallonia'`), 'no third region');
  assert.doesNotThrow(put('', '', `'be-bru'`));
  assert.doesNotThrow(put('', '', 'NULL', `'exact'`, '48.8566, 2.3522'), 'Paris: in neither, and that is a row');
  // What no map covers cannot be stored as read.
  for (const [cols, vals] of [[', noise_front', ", 'Lden5559'"], [', noise_source', ", 'a map'"], [', flood_near', ', 0'], [', flood_plot', ', 0'], [', parcel_m2', ', 140'], [', garden_lat, garden_lon', ', 51.03, 4.47']]) {
    assert.throws(put(cols!, vals!, 'NULL'), `outside both regions: ${cols}`);
    assert.throws(put(cols!, vals!, `'be-vl'`, `'street'`), `a location known to the street only: ${cols}`);
  }
  for (const [cols, vals] of [[', flood_near', ', 0'], [', flood_plot', ', 2'], [', flood_source', ", 'VMM'"], [', parcel_capakey', ", '12345A0001/00A000'"], [', garden_lat, garden_lon', ', 51.03, 4.47']]) {
    assert.throws(put(cols!, vals!, `'be-bru'`), `Brussels has no flood map and no Flemish plot: ${cols}`);
  }
  assert.doesNotThrow(put(', noise_front, noise_source', ", 'Lden4550', 'Bruxelles Environnement'", `'be-bru'`));
  assert.throws(put(', noise_garden', ", 'Lden5559'"), 'a garden reading with no garden point');
});

test('a place is stored with its batch, every fact with its source, its point and its region', async () => {
  const { env, raw } = testDb();
  const res = await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: [PLACE] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await res.json()).counts.places, 1);
  const p = placeOf(raw);
  assert.deepEqual(JSON.parse(p.parcel_ring), RING);
  assert.deepEqual([p.looked_up_at, p.precision, p.noise_front, p.noise_garden, p.flood_plot, p.flood_near, p.parcel_m2, p.error],
    [T - 60_000, 'exact', 'Lden7074', 'Lden5559', 0, 2, 110, null]);
  assert.deepEqual([p.read_lat, p.read_lon, p.region], [HOME.lat, HOME.lon, 'be-vl']);
  assert.equal(p.flood_source, PLACE.flood_source);
});

test('anything malformed is refused whole, naming the row and the field', async () => {
  const none = { parcel_capakey: null, parcel_ring: null, parcel_m2: null, parcel_source: null, garden_lat: null, garden_lon: null, noise_front: null,
    noise_garden: null, noise_source: null, flood_plot: null, flood_near: null, flood_source: null };
  const bad: Array<[string, Record<string, unknown>]> = [
    ['looked_up_at', { looked_up_at: '2026-11-16T22:50' }],
    ['looked_up_at', { looked_up_at: 1.5 }],
    ['precision', { precision: 'about' }],
    ['parcel_capakey', { parcel_capakey: 42 }],
    ['parcel_ring', { parcel_ring: 'POLYGON((…))' }],
    ['parcel_ring', { parcel_ring: [[51.03, 4.47], [51.04, 4.48], [51.03, 4.47]] }],                     // too few points
    ['parcel_ring', { parcel_ring: RING.slice(0, -1) }],                                                  // not closed
    ['parcel_ring', { parcel_ring: [...RING.slice(0, -1), [48.85, 2.35], RING[0]] }],                     // a corner in Paris
    ['parcel_ring', { parcel_ring: [[51.03, 4.47], [51.03, 4.47], [51.03, 4.47], [51.03, 4.47]] }],       // no area
    ['parcel_ring', { parcel_ring: [RING[0], [51.039805, 'x'], ...RING.slice(2)] }],
    ['parcel_ring', { parcel_ring: Array.from({ length: 401 }, (_, i) => (i === 400 ? RING[0] : [51.03 + i * 1e-6, 4.47 + (i % 2) * 1e-5])) }],
    ['parcel_m2', { parcel_m2: -3 }],
    ['parcel_m2', { parcel_m2: 140.5 }],
    ['garden_lat', { garden_lat: 52.4, garden_lon: 4.9 }],               // Amsterdam
    ['garden_lon', { garden_lon: null }],                                // half a point
    ['noise_front', { noise_front: '70-74' }],
    ['noise_front', { noise_front: 'Lden7470' }],                       // a band upside down
    ['noise_garden', { noise_garden: 7074 }],
    ['flood_plot', { flood_plot: 4 }],
    ['flood_near', { flood_near: '2' }],
    ['flood_source', { flood_source: 'x'.repeat(301) }],
    ['error', { error: 'x'.repeat(1001) }],
    ['colour', { colour: 'blue' }],                                       // not part of a place
    // The point it was read at, and the region whose maps cover it.
    ['read_lat', { read_lat: undefined }],                                // a row that does not say where it was read
    ['read_lat', { read_lat: '51.03' }],
    ['read_lon', { read_lon: 181 }],
    ['read_lat', { read_lat: 48.8566, read_lon: 2.3522 }],                // Paris is in no region
    ['region', { region: undefined }],                                    // left out is not "neither": it must be said
    ['region', { region: 'wallonia' }],
    ['region', { region: 'brussels' }],                                   // the tool's own word, not the wire's
    // What no map covers, and what was not asked, cannot arrive as read.
    ['noise_front', { ...none, region: null, noise_front: 'Lden5559' }],
    ['flood_near', { ...none, region: null, flood_near: 0 }],
    ['parcel_m2', { ...none, region: null, parcel_m2: 140 }],
    ['flood_plot', { ...none, region: 'be-bru', noise_front: 'Lden4550', noise_source: 'Bruxelles Environnement', flood_plot: 0 }],
    ['parcel_capakey', { ...none, region: 'be-bru', parcel_capakey: '12345A0001/00A000' }],
    ['noise_front', { ...none, precision: 'street', noise_front: 'Lden5559' }],
    ['flood_near', { ...none, precision: 'street', flood_near: 1 }],
    ['noise_garden', { garden_lat: null, garden_lon: null }],            // a garden reading with no garden point
  ];
  for (const [field, change] of bad) {
    const { env, raw } = testDb();
    const res = await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: [{ ...PLACE, ...change }] });
    assert.equal(res.status, 400, `${field} ${JSON.stringify(change).slice(0, 60)}`);
    const { error } = await res.json();
    assert.match(error, /^place 1 \(p_voor\): /, error);
    assert.ok(error.includes(`"${field}"`), error);
    assert.equal(count(raw, 'properties'), 0, 'nothing of the batch is written');
    assert.equal(count(raw, 'place'), 0);
  }
  const { env } = testDb();
  const res = await post(env, '/api/ingest', { run: RUN, places: [PLACE] });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /unknown property p_voor/);
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: { p_voor: PLACE } })).status, 400, 'a list, not an object');
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: [PLACE, PLACE] })).status, 400, 'one row per home a batch');
  // What is allowed: a home in neither region with nothing read, Brussels with its noise, a street with nothing.
  for (const ok of [{ ...none, region: null, read_lat: 48.8566, read_lon: 2.3522 }, { ...none, region: 'be-bru', noise_front: 'Lden4550', noise_source: 'Bruxelles Environnement' },
    { ...none, precision: 'street' }]) {
    const { env: e } = testDb();
    const good = await post(e, '/api/ingest', { run: RUN, properties: [HOME], places: [{ ...PLACE, ...ok }] });
    assert.equal(good.status, 200, await good.text());
  }
});

test('a time yet to come is refused, by the clock the site is given', async () => {
  const { env, raw } = testDb();
  const at = (looked_up_at: number) => ingest(env, { hunts: 'all' }, { run: RUN, properties: [HOME], places: [{ ...PLACE, looked_up_at }] }, T);   // the run's key
  await assert.rejects(at(T + 3_600_000), (err: unknown) => err instanceof Refused && err.status === 400 && /^place 1 \(p_voor\): "looked_up_at"/.test(err.message));
  assert.equal(count(raw, 'place'), 0);
  await at(T + 4 * 60_000);                                              // a clock a few minutes ahead of the site's is a clock
  assert.equal(placeOf(raw).looked_up_at, T + 4 * 60_000);
});

test('places count toward the fifty rows of a batch', async () => {
  const { env } = testDb();
  const homes = Array.from({ length: 25 }, (_, i) => ({ ...HOME, id: `p_${i}`, number: String(100 + i) }));
  const places = homes.map((h) => ({ ...PLACE, property_id: h.id }));
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: homes, places })).status, 200);
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [...homes, HOME], places })).status, 413);
});

test('a late answer that is older changes nothing; a newer one replaces the row', async () => {
  const { env, raw } = testDb();
  await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: [PLACE] });
  await post(env, '/api/ingest', { run: RUN, places: [{ ...PLACE, looked_up_at: T - 120_000, noise_front: 'Lden5559' }] });
  assert.equal(placeOf(raw).noise_front, 'Lden7074', 'an older lookup arriving late');
  await post(env, '/api/ingest', { run: RUN, places: [{ ...PLACE, noise_front: 'Lden6569' }] });
  assert.equal(placeOf(raw).noise_front, 'Lden6569', 'the same time again: the newest batch wins');
  await post(env, '/api/ingest', { run: RUN, places: [{ ...PLACE, looked_up_at: T, noise_front: null, noise_garden: null, noise_source: null }] });
  assert.deepEqual([placeOf(raw).looked_up_at, placeOf(raw).noise_front], [T, null], 'a newer complete look replaces the row, nulls and all');
});

test('a failed look never replaces a complete row for the same point', async () => {
  const { env, raw } = testDb();
  const send = async (row: Record<string, unknown>) => assert.equal((await post(env, '/api/ingest', { run: RUN, places: [row] })).status, 200);
  await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: [PLACE] });
  // The services were down when it was asked again: the facts read before stand, error and all untouched.
  await send(FAILED);
  assert.deepEqual([placeOf(raw).looked_up_at, placeOf(raw).noise_front, placeOf(raw).flood_near, placeOf(raw).error], [T - 60_000, 'Lden7074', 2, null]);
  // The same point is the point within 5 m: 4 m off is the same home, 6 m off is another place.
  const near = moved(4, 0), far = moved(0, 6);
  await send({ ...FAILED, read_lat: near.lat, read_lon: near.lon });
  assert.equal(placeOf(raw).noise_front, 'Lden7074', '4 m away: the complete row stands');
  await send({ ...FAILED, read_lat: far.lat, read_lon: far.lon });
  assert.deepEqual([placeOf(raw).noise_front, placeOf(raw).flood_near, placeOf(raw).error, placeOf(raw).read_lon], [null, null, FAILED.error, far.lon],
    '6 m away: the old facts are another point\'s, and are not kept for this one');
  // A row that failed is replaced by whatever comes next, failed or not.
  await send({ ...FAILED, looked_up_at: T - 20_000, read_lat: far.lat, read_lon: far.lon, error: 'the plot: no answer (HTTP 503)' });
  assert.equal(placeOf(raw).error, 'the plot: no answer (HTTP 503)');
  await send({ ...PLACE, looked_up_at: T - 10_000 });
  assert.deepEqual([placeOf(raw).noise_front, placeOf(raw).error, placeOf(raw).read_lon], ['Lden7074', null, HOME.lon]);
  // And a complete row replaces a complete row: a new edition of a map is a new reading.
  await send({ ...PLACE, looked_up_at: T - 5_000, noise_front: 'Lden6569' });
  assert.equal(placeOf(raw).noise_front, 'Lden6569');
});

test('"within 5 m" is the same rule in SQL as on a ruler, everywhere in Belgium', () => {
  const { raw } = testDb();
  raw.exec(`CREATE TEMP TABLE two (lat1, lon1, lat2, lon2)`);
  const ask = raw.prepare(`SELECT ${within('lat1', 'lon1', 'lat2', 'lon2')} AS near FROM two`);
  const sql = { get: (...at: Array<number | null>) => { raw.exec(`DELETE FROM two`); raw.prepare(`INSERT INTO two VALUES (?, ?, ?, ?)`).run(...at); return ask.get(); } };
  assert.equal(WITHIN_M, 5);
  for (const lat of [49.5, 50.5, 51.04, 51.5]) {
    const lon = 4.47;
    const east = (m: number) => lon + m / (111_320 * Math.cos((lat * Math.PI) / 180));
    const north = (m: number) => lat + m / 110_574;
    assert.equal((sql.get(lat, lon, lat, lon) as any).near, 1, 'a point is within 5 m of itself');
    assert.equal((sql.get(lat, lon, north(4.99), lon) as any).near, 1, `${lat}: 4.99 m north`);
    assert.equal((sql.get(lat, lon, north(5.01), lon) as any).near, 0, `${lat}: 5.01 m north`);
    assert.equal((sql.get(lat, lon, lat, east(4.99)) as any).near, 1, `${lat}: 4.99 m east`);
    assert.equal((sql.get(lat, lon, lat, east(5.01)) as any).near, 0, `${lat}: 5.01 m east`);
    assert.equal((sql.get(lat, lon, north(3), east(3.99)) as any).near, 1, `${lat}: 3 north and 3.99 east is 4.99 m`);
    assert.equal((sql.get(lat, lon, north(-3), east(-4.01)) as any).near, 0, `${lat}: 3 south and 4.01 west is 5.01 m`);
  }
  assert.equal((sql.get(51.03, 4.47, null, null) as any).near, null, 'no point to compare with: not "near"');
});

test('on a merge the place moves only to a home that has none and stands where it was read', async () => {
  const { env, raw } = testDb();
  const at4 = moved(4, 0), at9 = moved(0, 9);
  await post(env, '/api/ingest', {
    run: RUN,
    properties: [HOME, { ...HOME, id: 'p_same', number: '12A', ...at4 }, { ...HOME, id: 'p_far', number: '14', ...at9 }, { ...HOME, id: 'p_both', number: '16' },
      { ...HOME, id: 'p_old2', number: '95' }, { ...HOME, id: 'p_old3', number: '97' }, { ...HOME, id: 'p_nowhere', number: '99', lat: null, lon: null }, { ...HOME, id: 'p_old4', number: '101' }],
    places: [PLACE, { ...PLACE, property_id: 'p_both', noise_front: 'Lden5559' }, { ...PLACE, property_id: 'p_old2' }, { ...PLACE, property_id: 'p_old3' }, { ...PLACE, property_id: 'p_old4' }],
  });
  const merge = async (from: string, into: string) => assert.equal((await post(env, '/api/ingest', { run: RUN, merges: [{ from, into }] })).status, 200);
  // The kept home has no place and stands 4 m from where this one was read: the place is its own.
  await merge('p_voor', 'p_same');
  assert.equal(placeOf(raw, 'p_voor'), undefined);
  assert.deepEqual([placeOf(raw, 'p_same').noise_front, placeOf(raw, 'p_same').read_lat], ['Lden7074', HOME.lat], 'moved, and still says where it was read');
  // The kept home stands 9 m away: the plot and the noise of the old point are not drawn beside it.
  await merge('p_old2', 'p_far');
  assert.equal(placeOf(raw, 'p_old2'), undefined);
  assert.equal(placeOf(raw, 'p_far'), undefined, 'dropped: the next run looks the kept home up');
  // Both have one: the kept home's stands.
  await merge('p_old3', 'p_both');
  assert.equal(placeOf(raw, 'p_both').noise_front, 'Lden5559');
  assert.equal(placeOf(raw, 'p_old3'), undefined);
  // A kept home with no coordinates stands nowhere a place could be read.
  await merge('p_old4', 'p_nowhere');
  assert.equal(placeOf(raw, 'p_nowhere'), undefined);
  assert.equal(count(raw, 'place'), 2);
  const rows = (await (await get(env, '/api/state?kind=places')).json()).rows;
  assert.deepEqual(rows.map((r: any) => [r.property_id, r.looked_up_at]), [['p_both', T - 60_000], ['p_far', null], ['p_same', T - 60_000]]);
  // A row for an id that was merged away is refused, in a later batch and in the batch that merges it.
  const res = await post(env, '/api/ingest', { run: RUN, places: [PLACE] });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /p_voor was merged into p_same; use that id/);
  const same = await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, id: 'p_x', number: '103' }], merges: [{ from: 'p_x', into: 'p_same' }], places: [{ ...PLACE, property_id: 'p_x' }] });
  assert.equal(same.status, 400, 'nor in the batch that merges it');
});

test('the run reads what it needs to decide: the point read, the type, whether there is a number; never a home that is gone', async () => {
  const { env } = testDb();
  const there = moved(12, 0);
  await post(env, '/api/ingest', {
    run: RUN,
    properties: [HOME, { ...HOME, id: 'p_none', number: '14', lat: null, lon: null }, { ...HOME, id: 'p_new', number: '16', lat: 51.0263841, lon: 4.4671952, type: 'apartment' },
      { ...HOME, id: 'p_fail', number: '95' }, { ...HOME, id: 'p_gone', number: '97' }, { ...HOME, id: 'p_stay', number: '99' },
      { ...HOME, id: 'p_blur', street: 'Vaagstraat', number: null }, { ...HOME, id: 'p_blank', street: 'Leegstraat', number: '  ' }, { ...HOME, id: 'p_sold', number: '101', status: 'gone' },
      { ...HOME, id: 'p_moved', number: '103', ...there }],
    places: [PLACE, { ...FAILED, property_id: 'p_fail', looked_up_at: T - 1, error: 'flood: 503' }, { ...PLACE, property_id: 'p_sold' },
      { ...PLACE, property_id: 'p_moved' }],
  });
  await post(env, '/api/ingest', { run: RUN, merges: [{ from: 'p_gone', into: 'p_stay' }] });
  const res = await get(env, '/api/state?kind=places');
  assert.equal(res.status, 200);
  const at = { lat: HOME.lat, lon: HOME.lon };
  const never = { looked_up_at: null, error: null, read_lat: null, read_lon: null, precision: null };
  const read = { looked_up_at: T - 60_000, error: null, read_lat: HOME.lat, read_lon: HOME.lon, precision: 'exact' };
  assert.deepEqual(await res.json(), {
    rows: [
      { property_id: 'p_blank', ...at, type: 'house', has_number: false, ...never },
      { property_id: 'p_blur', ...at, type: 'house', has_number: false, ...never },
      { property_id: 'p_fail', ...at, type: 'house', has_number: true, ...read, looked_up_at: T - 1, error: 'flood: 503' },
      { property_id: 'p_moved', ...there, type: 'house', has_number: true, ...read },
      { property_id: 'p_new', lat: 51.0263841, lon: 4.4671952, type: 'apartment', has_number: true, ...never },
      { property_id: 'p_stay', ...at, type: 'house', has_number: true, ...never },
      { property_id: 'p_voor', ...at, type: 'house', has_number: true, ...read },
    ],
    next: null,
  }, 'no home without coordinates, none merged away, none that is gone');
  assert.deepEqual((await (await get(env, '/api/state?kind=places&after=p_stay')).json()).rows.map((r: any) => r.property_id), ['p_voor']);
  assert.equal((await get(env, '/api/state?kind=places', 'wrong')).status, 401);
});

test('a house number sent empty does not wipe the one that was known: the home stays placed to the home, and its place stands', async () => {
  const { env, raw } = testDb();
  const stored = (id = 'p_voor') => raw.prepare('SELECT number FROM properties WHERE id = ?').get(id)!.number;
  const told = async (id = 'p_voor') => (await (await get(env, '/api/state?kind=places')).json()).rows.find((r: any) => r.property_id === id);
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: [PLACE] })).status, 200);
  assert.deepEqual([stored(), (await told()).has_number, (await told()).precision], ['12', true, 'exact']);
  // A later listing of the same home, from a portal that hides the number: sent empty, blank, or not at all.
  const { number: _left_out, ...unnumbered } = HOME;
  for (const [later, why] of [
    [{ ...HOME, number: '' }, 'an empty number'],
    [{ ...HOME, number: ' ' }, 'a space'],
    [{ ...HOME, number: '   ' }, 'three spaces'],
    [{ ...HOME, number: '\t' }, 'a tab'],
    [{ ...HOME, number: ' \n' }, 'a space and a line end'],
    [{ ...HOME, number: null }, 'null'],
    [unnumbered, 'no number at all'],
  ] as Array<[Record<string, unknown>, string]>) {
    assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [later] })).status, 200, why);
    assert.equal(stored(), '12', `${why}: the number that was known is kept`);
    const row = await told();
    assert.deepEqual([row.has_number, row.precision, row.error], [true, 'exact', null], `${why}: the run is still told the home has a number, so it sends no street row over its place`);
  }
  assert.equal(placeOf(raw).noise_front, 'Lden7074', 'and the place is as it was read');
  // A number that is one replaces the one that was known, as before.
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, number: '12A' }] })).status, 200);
  assert.equal(stored(), '12A');
  // A home first seen with a blank number has none: not a number made of spaces.
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, id: 'p_blank', street: 'Leegstraat', number: ' ' }, { ...HOME, id: 'p_empty', street: 'Ledigstraat', number: '' }] })).status, 200);
  assert.deepEqual([stored('p_blank'), stored('p_empty')], [null, null]);
  assert.deepEqual([(await told('p_blank')).has_number, (await told('p_empty')).has_number], [false, false]);
  // And it gains one when a later listing gives it.
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, id: 'p_blank', street: 'Leegstraat', number: '12' }] })).status, 200);
  assert.deepEqual([stored('p_blank'), (await told('p_blank')).has_number], ['12', true]);
});

test('every other field sent empty keeps what was known too: street, postcode, box, type and photo', async () => {
  const { env, raw } = testDb();
  const FULL = { ...HOME, box: '0101', main_photo: 'https://img.example/front-1.jpg' };
  const FIELDS = ['postcode', 'street', 'box', 'type', 'main_photo'] as const;
  const stored = () => ({ ...raw.prepare(`SELECT ${FIELDS.join(', ')} FROM properties WHERE id = 'p_voor'`).get() }) as Record<string, unknown>;
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [FULL] })).status, 200);
  const known = stored();
  assert.deepEqual(known, { postcode: '2800', street: 'Voorbeeldsesteenweg', box: '0101', type: 'house', main_photo: 'https://img.example/front-1.jpg' });
  for (const field of FIELDS) {
    const { [field]: _left_out, ...without } = FULL;
    for (const [later, why] of [
      [{ ...FULL, [field]: '' }, 'empty'], [{ ...FULL, [field]: '  ' }, 'spaces'], [{ ...FULL, [field]: '\t' }, 'a tab'],
      [{ ...FULL, [field]: ' \r\n' }, 'a line end'], [{ ...FULL, [field]: null }, 'null'], [without, 'left out'],
    ] as Array<[Record<string, unknown>, string]>) {
      assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [later] })).status, 200, `${field} ${why}`);
      assert.deepEqual(stored(), known, `${field} sent ${why}: every field that was known is kept`);
    }
  }
  // A value that says something replaces the one that was known, as before.
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...FULL, box: '0102', main_photo: 'https://img.example/front-2.jpg' }] })).status, 200);
  assert.deepEqual([stored().box, stored().main_photo], ['0102', 'https://img.example/front-2.jpg']);
  // A home first seen with blank fields has none of them, not fields made of spaces.
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, id: 'p_thin', street: 'Dunstraat', box: '\t', main_photo: ' ' }] })).status, 200);
  assert.deepEqual({ ...raw.prepare(`SELECT box, main_photo FROM properties WHERE id = 'p_thin'`).get() }, { box: null, main_photo: null });
});

test('a number of blanks only, however it was stored, is no house number for the run', async () => {
  const { env, raw } = testDb();
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [HOME, { ...HOME, id: 'p_tab', street: 'Tabstraat', number: '3' }] })).status, 200);
  raw.prepare(`UPDATE properties SET number = ? WHERE id = 'p_tab'`).run('\t \r\n');   // as an older site could have stored it
  const rows = (await (await get(env, '/api/state?kind=places')).json()).rows as Array<{ property_id: string; has_number: unknown }>;
  assert.deepEqual(rows.map((r) => [r.property_id, Boolean(r.has_number)]).sort(), [['p_tab', false], ['p_voor', true]]);
});

test('a status sent empty keeps the one known, as every other field does; a new home sent with none is for sale', async () => {
  const { env, raw } = testDb();
  const send = async (row: Record<string, unknown>) => assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [row] })).status, 200);
  const stored = () => raw.prepare(`SELECT status FROM properties WHERE id = 'p_voor'`).get()!.status;
  const { status: _, ...none } = HOME as Record<string, unknown>;
  await send(none);
  assert.equal(stored(), 'for_sale');
  await send({ ...HOME, status: 'under_option' });
  for (const blank of ['', ' ', null, undefined]) {
    await send({ ...HOME, status: blank, price: 410000 });
    assert.equal(stored(), 'under_option', JSON.stringify(blank));
  }
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, status: 'sold' }] })).status, 400, 'a status that is none of them is refused');
  // Empty is null, or a text of blanks: a status that is not a text at all is a reader's mistake, refused.
  for (const odd of [true, false, 0, 1, [], {}]) {
    assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, status: odd }] })).status, 400, `a status of ${JSON.stringify(odd)} is refused`);
    assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, id: 'p_new', status: odd }] })).status, 400, `a new home with a status of ${JSON.stringify(odd)} is refused`);
  }
  assert.equal(stored(), 'under_option');
});

test('a known number is kept when a row sends it empty, blanks of any kind among them; another number is taken', async () => {
  // The ingest decides each part of an address in addressed() (store.ts), keeping what was known of it; the statement
  // writes what was decided, so that a number given up on purpose (a row naming another street and no number) can go.
  const { env, raw } = testDb();
  const send = async (number: unknown) => assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, number }] })).status, 200);
  const stored = () => raw.prepare(`SELECT number FROM properties WHERE id = 'p_voor'`).get()!.number;
  await send('12');
  // Blank is what Python's split() takes for white space (lib/address.ts, SPACE), so the run and the site agree on a key.
  for (const blank of ['', ' ', '\t \r\n', '\u00A0', '\u3000', null]) {
    await send(blank);
    assert.equal(stored(), '12', JSON.stringify(blank));
  }
  await send('91');
  assert.equal(stored(), '91', 'a number is still taken');
});

test('a failed look does replace a row of another precision: a street row holds nothing to keep', async () => {
  const { env, raw } = testDb();
  const send = async (row: Record<string, unknown>) => assert.equal((await post(env, '/api/ingest', { run: RUN, places: [row] })).status, 200);
  const STREET = { property_id: 'p_voor', looked_up_at: T - 60_000, read_lat: HOME.lat, read_lon: HOME.lon, region: 'be-vl', precision: 'street', error: null };
  await post(env, '/api/ingest', { run: RUN, properties: [HOME], places: [STREET] });
  assert.deepEqual([placeOf(raw).precision, placeOf(raw).error, placeOf(raw).parcel_m2], ['street', null, null], 'stored when the home had no number: complete, and empty');
  // The number became known and the home was looked up where it stands; the garden's noise did not answer.
  const half = { ...PLACE, looked_up_at: T - 30_000, noise_garden: null, noise_source: null, error: 'noise in the garden: no answer (no answer in 30 s)' };
  await send(half);
  const p = placeOf(raw);
  assert.deepEqual([p.precision, p.looked_up_at, p.parcel_m2, p.flood_plot, p.flood_near, p.noise_source, p.error], ['exact', T - 30_000, 110, 0, 2, null, half.error],
    'the look stands with what it read and what it did not: the plot and the rain are not thrown away, and the row says what failed');
  // The other way round the rule is the same: nothing of one precision shields a row from a look of another.
  await send({ ...PLACE, looked_up_at: T - 20_000 });
  await send({ ...STREET, looked_up_at: T - 10_000, error: 'placed to its street' });
  assert.deepEqual([placeOf(raw).precision, placeOf(raw).noise_front], ['street', null]);
  // Within one precision a failed look still takes nothing away (the test above this one's ground): exact over exact.
  await send({ ...PLACE, looked_up_at: T - 5_000 });
  await send({ ...FAILED, looked_up_at: T - 1_000 });
  assert.deepEqual([placeOf(raw).noise_front, placeOf(raw).error, placeOf(raw).looked_up_at], ['Lden7074', null, T - 5_000]);
});

test('a home whose coordinates are on no globe is refused by name: a reader\'s mistake, to be seen and not stored', async () => {
  for (const [field, change, shown] of [
    ['lat', { lat: 173000.5 }, '173000.5'],                   // a number in another projection, taken for degrees
    ['lat', { lat: 90.01 }, '90.01'],
    ['lat', { lat: -91 }, '-91'],
    ['lon', { lon: 180.5 }, '180.5'],
    ['lon', { lon: -4470000.5 }, '-4470000.5'],
    ['lat', { lat: 5104000, lon: 447000 }, '5104000'],        // both: the latitude is named first
  ] as Array<[string, Record<string, number>, string]>) {
    const { env, raw } = testDb();
    const res = await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, id: 'p_fine', number: '14' }, { ...HOME, ...change }] });
    assert.equal(res.status, 400, JSON.stringify(change));
    const { error } = await res.json();
    assert.match(error, new RegExp(`^property p_voor: "${field}" must be a ${field === 'lat' ? 'latitude, -90 to 90' : 'longitude, -180 to 180'}, not ${shown.replace('.', '\\.')}$`), error);
    assert.equal(count(raw, 'properties'), 0, 'nothing of the batch is written');
  }
  // Anywhere on the globe is a place a home can be said to stand, right or wrong; and no coordinates at all is "not known".
  for (const ok of [{ lat: 90, lon: 180 }, { lat: -90, lon: -180 }, { lat: 48.8566, lon: 2.3522 }, { lat: 0, lon: 0 }, { lat: null, lon: null }]) {
    const { env, raw } = testDb();
    assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [{ ...HOME, ...ok }] })).status, 200, JSON.stringify(ok));
    assert.equal(count(raw, 'properties'), 1);
  }
});
