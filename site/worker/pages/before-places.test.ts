// What the pages say to a hunt from before places (lib/places.ts fromBefore) and to no other, on a made-up one: the ride mark of a row, the km to the
// centre in Compare, a line under the price that names the nearest station, and the addresses of then. What is said to any other hunt is in the
// tests of each page.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, get, holdingEveryHome, INPUT, seedPlaces, session, spokenText, testDb } from '../lib/testdb.ts';
import { BEFORE, CENTRE, FIXTURE, STATION } from '../lib/before-fixture.ts';
import { PAIR } from '../lib/places-fixture.ts';
import { distances, kmTo, spoken } from '../lib/places.ts';
import { markWords } from '../lib/draw.ts';
import { addressKey } from '../lib/address.ts';
import { OWNER_HUNT } from '../people.ts';

const SEEN = Date.now() - 10 * 86_400_000;
type Env = Parameters<typeof browse>[0];
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
/** The made-up hunt from before places, its lists holding every home wherever it stands. */
async function older() {
  const made = testDb();
  await seedPlaces(made.env, OWNER_HUNT, BEFORE);
  holdingEveryHome(made.raw, OWNER_HUNT, ['2000', '2018', '2800']);
  return made;
}
type Spot = { lat: number; lon: number };
/** `km` north of Mechelen's station, the first of Station's. */
const MECHELEN = STATION.points[0]!, north = (km: number): Spot => ({ lat: MECHELEN.lat + km / 111.19492664455873, lon: MECHELEN.lon });
function home(raw: DatabaseSync, id: string, at: Spot | null, o: { postcode?: string; box?: string } = {}) {
  const postcode = o.postcode ?? '2800', street = o.box ? 'Teststraat-Zuid' : 'Teststraat', number = o.box ? '60' : id.slice(2);
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, price, living_m2, lat, lon, status, first_seen, last_seen, address_key)
               VALUES (?, ?, ?, ?, ?, 'apartment', 2, 400000, 100, ?, ?, 'for_sale', ?, ?, ?)`)
    .run(id, postcode, street, number, o.box ?? null, at?.lat ?? null, at?.lon ?? null, SEEN, SEEN, o.box ? addressKey(postcode, street, number, o.box) : null);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
               VALUES (?, ?, 'site-a', ?, ?, '{"photos":[]}', 'h', 'r', 400000, ?, ?)`).run(`site-a:${id}`, id, id, `https://x/${id}`, SEEN, SEEN);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, 'r_0', ?, 'final', 'maybe', 70, 'seeded', ?, 'jv', 't')`).run(`${id}:r_0:final`, id, SEEN, INPUT.hash);
}
const rowOf = (page: string, id: string) => {
  const row = new RegExp(`<li class="row[^"]*"><a href="/(?:all)?\\?(?:[^"]*?&amp;)?p=${id}"[\\s\\S]*?</li>`).exec(page)?.[0];
  assert.ok(row, `a row for ${id}`);
  return row;
};
const order = (page: string) => [...page.split('<section class="detail')[0]!.matchAll(/<li class="row[^"]*"><a href="\/all\?(?:[^"]*?&amp;)?p=(p_\w+)"/g)].map((m) => m[1]!);
const kmLine = (row: string) => spokenText(/<span class="kml">(?:[^<]|<span[^>]*>[^<]*<\/span>)*<\/span>/.exec(row)?.[0] ?? '');

test('the ride: to the nearest station of Station, on a line of 0 to 5 km; with no pin, no mark', async () => {
  const { env, raw } = await older();
  const east = { lat: MECHELEN.lat, lon: MECHELEN.lon + 0.11 };
  home(raw, 'p_near', north(1.3)); home(raw, 'p_far', east); home(raw, 'p_nowhere', null);
  const page = await html(env, '/all'), near = rowOf(page, 'p_near'), far = rowOf(page, 'p_far');
  assert.match(near, /<span class="rmark ride" role="img" aria-label="1\.3 km in a straight line to Mechelen station">/, 'said the English way');
  assert.match(near, /<span>1,3 km Mechelen<\/span>/);
  assert.match(far, /<span class="rmark ride over" role="img" aria-label="7\.7 km in a straight line to Mechelen station, farther than 5 km">/, 'past the line: said, and a ring at its end');
  assert.match(far, /class="ring"/);
  assert.equal(distances(east.lat, east.lon, STATION.points as Array<{ name: string } & Spot>)!.station!.km.toFixed(1), '7.7');
  assert.ok(!page.includes(', past ') && !far.includes('class="kml"'), 'the ride says it, no km line');
  assert.ok(!rowOf(page, 'p_nowhere').includes('rmark ride'), 'no coordinates: no ride, not 0 km');
  const key = /<p class="markkey">([^<]*)<\/p>/.exec(page)![1]!;
  assert.match(key, /the ride to the nearest major station, 0 to 5 km in a straight line; .*\. By road it is farther\.$/);
  assert.doesNotMatch(key, /Each distance/, 'the ride\'s own words say it');
});

test('the ride says its km rounded once, and rings a home only past the edge the lists keep', async () => {
  // Rounded to 0,01 first and then to 0,1, 5,053 km would read "5,0 km"; and a ring from 5 km on would be worn at 5,03.
  const { env, raw } = await older();
  home(raw, 'p_left', north(5.053)); home(raw, 'p_kept', north(5.031));
  for (const box of ['1', '2']) home(raw, `p_w${box}`, north(5.053), { postcode: '2000', box });
  const page = await html(env, '/all'), left = rowOf(page, 'p_left'), kept = rowOf(page, 'p_kept');
  assert.match(left, /<span>5,1 km Mechelen<\/span>/, 'rounded once: 5,053 is 5,1, never 5,05 and then 5,0');
  assert.match(left, /<span class="rmark ride over" role="img" aria-label="5\.1 km in a straight line to Mechelen station, farther than 5 km">/);
  assert.match(kept, /<span class="rmark ride" role="img" aria-label="5 km in a straight line to Mechelen station">/, 'within the edge: no ring, and no limit said');
  assert.match(kept, /<span>5,0 km Mechelen<\/span>/);
  assert.match(kept, /class="me"/);
  const address = await html(env, '/address/2000/teststraat-zuid/60?from=all');
  assert.match(address, /<span class="rmark ride over" role="img" aria-label="5\.1 km in a straight line to Mechelen station, farther than 5 km">/, 'as a row does');
  assert.match(address, /<span>5,1 km Mechelen<\/span>/);
});

test('sorted by Centre, or with Centre first, a row says the km to it beside the ride; unsorted or by Station, the ride mark alone', async () => {
  const { env, raw } = await older(), at = north(1.8);
  home(raw, 'p_a', at); home(raw, 'p_e', null);
  const centre = `${spoken(kmTo(CENTRE, at.lat, at.lon).km, 'km')} to Centre`, byCentre = await html(env, '/all?sort=near.pl_centre');
  assert.equal(kmLine(rowOf(byCentre, 'p_a')), centre);
  assert.ok(rowOf(byCentre, 'p_a').includes('rmark ride'), 'beside the ride mark');
  assert.equal(kmLine(rowOf(byCentre, 'p_e')), 'No location known');
  for (const path of ['/all', '/all?sort=near.pl_station']) assert.ok(!(await html(env, path)).split('<section class="detail')[0]!.includes('class="kml"'), `${path}: the ride says it`);
  await seedPlaces(env, OWNER_HUNT, [CENTRE, STATION]);
  const a = rowOf(await html(env, '/all'), 'p_a');
  assert.equal(kmLine(a), centre, 'as the Save bar says');
  assert.ok(a.includes('rmark ride'), 'the ride to the station stays');
  assert.ok(!(await html(env, '/all?sort=near.pl_station')).split('<section class="detail')[0]!.includes('class="kml"'), 'sorted by Station, the ride says it');
});

test('an address from before places reads as Station\'s: its sort, and how far from it', async () => {
  const { env, raw } = await older();
  home(raw, 'p_mid', north(3.5)); home(raw, 'p_far', north(8.2)); home(raw, 'p_near', north(1)); home(raw, 'p_none', null);
  assert.deepEqual(order(await html(env, '/all?sort=station')), ['p_near', 'p_mid', 'p_far', 'p_none']);
  assert.deepEqual(order(await html(env, '/all?sort=near.pl_station')), ['p_near', 'p_mid', 'p_far', 'p_none']);
  for (const [km, want] of [[2, ['p_near', 'p_none']], [4, ['p_mid', 'p_near', 'p_none']]] as const) assert.deepEqual(order(await html(env, `/all?station=${km}`)).sort(), want, `${km} km`);
  assert.match(await html(env, '/all?station=3&beds=2'), /<a class="fpill" href="\/all\?near\.pl_station=3" aria-label="Remove 2\+ bedrooms">/, 'written as a place\'s from then on');
});

test('the ride is drawn against Station\'s limit', async () => {
  const { env, raw } = await older();
  await seedPlaces(env, OWNER_HUNT, [STATION, CENTRE]);
  home(raw, 'p_mid', north(3));
  const all = await html(env, '/all');
  assert.match(all, /aria-label="3 km in a straight line to Mechelen station">/);
  assert.ok(all.includes(markWords(5).slice(0, markWords(5).indexOf(';', markWords(5).indexOf('ride')) + 1)), 'the key: 0 to 5 km');
});

test('Compare measures to the centre, and says when two homes have not the same one', async () => {
  const { env, raw } = await older(), a = { lat: 51.0400, lon: 4.4700 }, b = { lat: 51.0290, lon: 4.4840 };
  home(raw, 'p_a', a); home(raw, 'p_b', b); home(raw, 'p_x', { lat: 51.2180, lon: 4.4230 }, { postcode: '2018' });
  const page = await html(env, '/compare?a=p_a&b=p_b');
  assert.match(page, /<p class="l"><span>To Grote Markt<\/span><\/p>/);
  assert.match(page, /aria-label="1\.5 km against 0\.3 km to the Grote Markt, in a straight line"/, 'said the English way');
  const two = await html(env, '/compare?a=p_a&b=p_x');
  assert.ok(!two.includes('not known'));
  assert.match(spokenText(two), /Measured to different cities: Mechelen and Antwerp\./);
});

test('a home\'s page leads with the nearest station, and How far names the nearest of each place', async () => {
  const { env, raw } = await older(), at = north(1.8);
  home(raw, 'p_a', at);
  const page = await html(env, '/p/p_a');
  assert.match(page, /<p class="near"><span aria-hidden="true"><b>1,8 km<\/b> from Mechelen station, in a straight line\.<\/span><span class="vh">1\.8 km from Mechelen station, in a straight line\.<\/span><\/p>/);
  const rows = [.../<section class="hf"[^]*?<\/section>/.exec(page)![0].matchAll(/<li[^>]*>[^]*?<\/li>/g)].map((m) => spokenText(m[0]));
  assert.equal(rows[0], '1st, Station, 1.8 km, Mechelen station; no limit.', 'the lists\' tests lift every limit');
  assert.equal(rows[1], '2nd, Centre, 0.7 km, Mechelen’s Grote Markt; no limit.');
  assert.match(page, /Lines to 1, Station, and 2, Centre\./);
});

test('kind=hunts sends the shape as stations and ride_km too, by added, and any other as none', async () => {
  const { env } = testDb();
  const legacy = async () => { const { rows } = await (await get(env, '/api/state?kind=hunts')).json() as any; return [rows[0].numbers.stations, rows[0].numbers.ride_km]; };
  const stations = FIXTURE.places.STATION.points.map(({ name, lat, lon }) => ({ name, lat, lon }));
  await seedPlaces(env, OWNER_HUNT, [CENTRE, STATION]);   // Centre first in importance
  assert.deepEqual(await legacy(), [stations, 5], 'by added: Station is still the first added');
  await seedPlaces(env, OWNER_HUNT, [{ ...STATION, limitKm: null }, CENTRE]);
  assert.deepEqual(await legacy(), [stations, 1000], 'no limit: as far as a ride goes');
  await seedPlaces(env, OWNER_HUNT, PAIR);
  assert.deepEqual(await legacy(), [[], 1000], 'the same places under other ids: none, so a run from before places skips the hunt');
});
