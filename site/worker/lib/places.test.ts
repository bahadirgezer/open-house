// A hunt's places: the public list, the judges' km to a place and a limit's
// edge, the SQL that measures the same way with one parameter for every place, and the fixture both
// suites read (tests/fixtures/places.json; the run's side is tests/hunt_places_fixture.py).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOWN_AT } from '../map/towns.ts';
import {
  byAdded, kmSql, kmTo, MOST_POINTS, newPlaceId, ordinal, outlineOf, pastLimit, placesArg, placesIn, pointTyped, PUBLIC, cityAround, spoken, spotWords, fromBefore, withinSql, type Place,
} from './places.ts';
import { PAIR, FIXTURE, fromWire, PLACE, SCHOOL } from './places-fixture.ts';
import { testDb } from './testdb.ts';

test('the public list holds the stations and the centres that hunts have, and the run\'s own coordinates', () => {
  const by = Object.fromEntries(PUBLIC.map((p) => [p.key, p]));
  const at = (keys: string[]) => keys.map((k) => [by[k].name, by[k].lat, by[k].lon, by[k].from]);
  // names and coordinates to the last digit: a hunt's saved places keep the judges' input
  assert.deepEqual(at(['mechelen', 'antwerp-central', 'bruges', 'hasselt']), [
    ['Mechelen', 51.0175, 4.4836, 'station'], ['Antwerp-Central', 51.2172, 4.4211, 'station'], ['Bruges', 51.1972, 3.2167, 'station'], ['Hasselt', 50.9308, 5.3276, 'station']]);
  assert.deepEqual(at(['mechelen-centre', 'antwerp-centre']), [['Mechelen, Grote Markt', 51.0282, 4.4803, 'centre'], ['Antwerp, Grote Markt', 51.2213, 4.3997, 'centre']]);
  for (const p of PUBLIC) assert.match(p.key, /^[a-z]+(?:-[a-z]+)*$/, p.key);
  assert.equal(new Set(PUBLIC.map((p) => p.key)).size, PUBLIC.length);
});

test('every shape of the fixture', () => {
  for (const c of FIXTURE.shapes) assert.equal(fromBefore(c.places.map(fromWire)), c.before, c.name);
  assert.equal(fromBefore(PAIR), false);
  // The two ids that the hunt from before places has are nobody else's: a place made since has eight letters by lot.
  for (const p of FIXTURE.shapes.flatMap((c) => c.places)) assert.ok(!['pl_station', 'pl_centre'].includes(p.id), p.id);
});

test('every home of the fixture: its km, and whether a limit leaves it out', () => {
  for (const h of FIXTURE.homes.filter((h) => h.lat !== null)) {
    const { km } = kmTo(PLACE[h.place], h.lat!, h.lon!);
    assert.equal(Math.round(km * 10) / 10, h.km, h.name);
    assert.equal(pastLimit(km, PLACE[h.place].limitKm), h.past, h.name);
  }
  assert.equal(pastLimit(99, null), false);
});

test('a place\'s km is to its nearest location, and a tie goes to the one listed first', () => {
  const two: Place = { ...SCHOOL, points: [{ name: 'A', lat: 50.0, lon: 4.0 }, { name: 'B', lat: 50.0, lon: 4.0 }] };
  assert.equal(kmTo(two, 50.1, 4.0).nearest.name, 'A');
  const station = PLACE.STATION;
  assert.equal(kmTo(station, 51.0190, 4.4780).nearest.key, 'mechelen');
});

test('the SQL measures as the judges do, with one parameter for every place', async () => {
  const { env } = testDb();
  for (const h of FIXTURE.homes) {
    const place = PLACE[h.place];
    const n = place.points.length;
    const row = await env.DB.prepare(`SELECT ${kmSql('?1', 0, n, '?2', '?3')} AS km, ${withinSql('?1', 0, n, '?2', '?3')} AS within`)
      .bind(placesArg([place]), h.lat, h.lon).first<{ km: number | null; within: number }>();
    if (h.lat === null) {
      assert.equal(row!.km, null, h.name);
      assert.equal(row!.within, 1, `${h.name}: a home with no pin is never left out`);
      continue;
    }
    assert.ok(Math.abs(row!.km! - kmTo(place, h.lat, h.lon!).km) < 1e-9, h.name);
    assert.equal(row!.within === 1, !h.past, h.name);
  }
  // 8 places of 8 locations each: one bound parameter for all of them, and each measured as kmTo does
  const letters = 'abcdefgh';
  const many: Place[] = [...letters].map((c, i) => ({
    id: `pl_place${c}x`, name: `P${c}`, limitKm: i % 2 ? null : 2.5, added: i + 1,
    points: Array.from({ length: MOST_POINTS }, (_, j) => ({ name: null, lat: 50.95 + i * 0.013, lon: 4.40 + j * 0.017 })),
  }));
  const sql = `SELECT ${many.map((_, k) => `${kmSql('?1', k, MOST_POINTS, '?2', '?3')} AS k${k}, ${withinSql('?1', k, MOST_POINTS, '?2', '?3')} AS w${k}`).join(', ')}`;
  assert.equal(new Set(sql.match(/\?\d+/g)).size, 3);
  const r = await env.DB.prepare(sql).bind(placesArg(many), 51.03, 4.48).first<Record<string, number>>();
  many.forEach((p, k) => {
    const { km } = kmTo(p, 51.03, 4.48);
    assert.ok(Math.abs(r![`k${k}`] - km) < 1e-9, p.name);
    assert.equal(r![`w${k}`] === 1, !pastLimit(km, p.limitKm), p.name);
  });
});

test('a place of one location is measured without min(), which SQLite reads as the aggregate', () =>
  assert.doesNotMatch(kmSql('?1', 0, 1, 'p.lat', 'p.lon'), /min\(/i));

test('the test database refuses what D1 refuses', async () => {
  const { env } = testDb();
  const values = Array.from({ length: 101 }, (_, i) => i);
  const refused = /variable number must be between \?1 and \?100/;
  await assert.rejects(env.DB.prepare(`SELECT ${values.map(() => '?').join(' + ')} AS n`).bind(...values).first(), refused);
  await assert.rejects(env.DB.prepare('SELECT ?101 AS n').bind(1).first(), refused);
  await assert.rejects(env.DB.batch([env.DB.prepare(`SELECT ${values.map(() => '?').join(' + ')} AS n`).bind(...values)]), refused);
  const hundred = values.slice(1);
  assert.equal(await env.DB.prepare(`SELECT ${hundred.map(() => '?').join(' + ')} AS n`).bind(...hundred).first('n'), 5050);
  assert.equal(await env.DB.prepare(`SELECT '?' || ? AS n`).bind('x').first('n'), '?x');   // a ? in a string is no parameter
});

test('a stored list is read, `was` only when asked, and a malformed place is dropped', () => {
  assert.deepEqual(placesIn(null), []);
  assert.deepEqual(placesIn('not json'), []);
  assert.deepEqual(placesIn('{"places": []}'), []);
  const moved: Place = { ...SCHOOL, movedIn: 3, was: [{ name: null, lat: 51.0172, lon: 4.4834 }] };
  const stored = JSON.stringify([moved, PLACE.STATION4]);
  assert.deepEqual(placesIn(stored), [{ ...SCHOOL, movedIn: 3 }, PLACE.STATION4]);
  assert.deepEqual(placesIn(stored, 'was'), [moved, PLACE.STATION4]);
  const bad: unknown[] = [
    { ...SCHOOL, id: 'pl_nopoint', name: 'No point', points: [] },
    { ...SCHOOL, id: 'pl_toolong', name: 'Twentyone characters.' },
    { ...SCHOOL, id: 'pl_TOOLONG', name: 'Shape' },
    { ...SCHOOL, id: 'school', name: 'Other shape' },
    { ...SCHOOL, id: 'pl_limitxx', name: 'Limit', limitKm: 3.05 },
    { ...SCHOOL, id: 'pl_farawayx', name: 'Far', points: [{ name: null, lat: 48.0, lon: 4.7 }] },
    { ...SCHOOL, id: 'pl_ninexxx', name: 'Nine', points: Array.from({ length: 9 }, () => SCHOOL.points[0]) },
    { ...SCHOOL, id: 'pl_dupname', name: 'SCHOOL' },
  ];
  assert.deepEqual(placesIn(JSON.stringify([SCHOOL, ...bad])), [SCHOOL]);
  // A location whose key the list no longer has keeps its place, where the judges read it: pinned.
  const gone = { ...SCHOOL, points: [{ name: 'Gone', lat: 51.03, lon: 4.51, from: 'station', key: 'no-such-key' }] };
  assert.deepEqual(placesIn(JSON.stringify([gone]))[0].points, [{ name: 'Gone', lat: 51.03, lon: 4.51 }]);
  const nine = Array.from({ length: 9 }, (_, i) => ({ ...SCHOOL, id: `pl_place${'abcdefghi'[i]}x`, name: `P${i}`, added: i + 1 }));
  assert.equal(placesIn(JSON.stringify(nine)).length, 8);
  assert.deepEqual(byAdded([PLACE.CENTRE, PLACE.STATION]).map((p) => p.name), ['Station', 'Centre']);
});

test('numbers are spoken the English way', () => {
  assert.equal(spoken(2116, 'homes'), '2,116 homes'); assert.equal(spoken(329000, 'euro'), '€329,000');
  assert.equal(spoken(1.8, 'km'), '1.8 km'); assert.equal(spoken(2048, 'count'), '2,048');
  assert.equal(spoken(12, 'km'), '12 km'); assert.equal(spoken(1, 'homes'), '1 home');
  assert.equal(spoken(61.7, 'km'), '62 km', 'whole km from 10 km, as the screen writes them (lib/draw.ts kmWords)');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});

test('a new id is pl_ and 8 letters', () => assert.match(newPlaceId(), /^pl_[a-z]{8}$/));

test('a location in words: a station as the site names it, a centre by its city, a city in s taking a bare apostrophe', async () => {
  const { pointWords } = await import('./places.ts');
  assert.equal(pointWords({ name: 'Mechelen', lat: 51.0175, lon: 4.4836, from: 'station', key: 'mechelen' }), 'Mechelen station');
  assert.equal(pointWords({ name: 'Antwerp-Central', lat: 51.2172, lon: 4.4211, from: 'station', key: 'antwerp-central' }), 'Antwerp-Central');
  assert.equal(pointWords({ name: 'Mechelen, Grote Markt', lat: 51.0282, lon: 4.4803, from: 'centre', key: 'mechelen-centre' }), 'Mechelen’s Grote Markt');
  assert.equal(pointWords({ name: 'Bruges, Markt', lat: 51.2085, lon: 3.2247, from: 'centre', key: 'bruges-centre' }), 'Bruges’ Markt');
  assert.equal(pointWords({ name: null, lat: 51.0146, lon: 4.4745 }), null, 'a pinned spot with no name');
});

test('a spot of one\'s own is said by its town, from the site\'s own outlines, never a street', () => {
  assert.equal(spotWords(51.0146, 4.4745), 'A spot in Mechelen');
  assert.equal(spotWords(...TOWN_AT['2801']!.at), 'Heffen', 'a town picked by its name is that town');
  assert.match(spotWords(...TOWN_AT['3742']!.at), /^[A-Z]/, 'and one wholly inside another is its own');
  assert.equal(spotWords(50.7, 4.8), 'A spot of yours', 'Wallonia, which the site has no towns of');
});

test('what someone types names a point: a station, a square, a town, a postcode, or two coordinates', () => {
  assert.deepEqual([pointTyped('Mechelen'), pointTyped('mechelen station'), pointTyped('Hasselt, Grote Markt')], [{ key: 'mechelen' }, { key: 'mechelen' }, { key: 'hasselt-centre' }]);
  const [lat, lon] = TOWN_AT['2811']!.at;
  assert.deepEqual([pointTyped('Hombeek'), pointTyped(' 2811 ')], [{ lat: String(lat), lon: String(lon) }, { lat: String(lat), lon: String(lon) }]);
  assert.deepEqual([pointTyped('51.0146, 4.4745'), pointTyped('51,0146 4,4745')], [{ lat: '51.0146', lon: '4.4745' }, { lat: '51.0146', lon: '4.4745' }]);
  for (const nothing of ['', 'Atlantis', '1300', '12']) assert.equal(pointTyped(nothing), null, nothing);
});

test('each postcode is around the nearest of the site\'s cities', () => {
  assert.deepEqual(['1050', '1970', '2000', '2800', '2820', '3000', '3500', '8000', '8500', '9000'].map((pc) => cityAround(pc).name),
    ['Brussels', 'Brussels', 'Antwerp', 'Mechelen', 'Mechelen', 'Leuven', 'Hasselt', 'Bruges', 'Kortrijk', 'Ghent']);
  assert.ok(outlineOf('2800').length > 5 && outlineOf('2800').every((p) => p.length === 2 && p.every(Number.isFinite)));
  assert.deepEqual(outlineOf('1300'), []);
});
