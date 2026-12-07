// A pinned place is the owner's alone: a member's pages say its name and each
// home's km to it, never where it is. School and the homes are made up; no home shares its digits.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, INPUT, seedHunt, seedPerson, seedPlaces, session, T0, testDb } from '../lib/testdb.ts';
import { add } from '../lib/hunts-fixture.ts';
import { OWNER } from '../people.ts';
import { SCHOOL } from '../lib/places-fixture.ts';

const MOM = 'u_mom0000000', DAD = 'u_dad0000000', MOMS = 'h_mom0000000';

test('a pinned place is in no page of a member\'s', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  raw.prepare(`UPDATE people SET welcomed_at = ? WHERE id = ?`).run(T0, MOM);   // signed in before: her Today has the card, not the welcome
  await seedPlaces(env, MOMS, [SCHOOL]);
  assert.deepEqual([SCHOOL.points[0]!.lat, SCHOOL.points[0]!.lon], [51.0146, 4.4745]);
  // Homes of Mom & Dad's, judged there, 1.8 to 2.5 km from School, so all of them in their lists.
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_n', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  for (const [i, n] of [0, 2, 7, 12, 20].entries()) {
    const id = `p_${n}`;
    add(raw, 'properties', { id, postcode: '2800', street: 'Straat', number: String(n + 1), price: 300_000 + n * 1_000, living_m2: 100, bedrooms: 3, type: 'house',
      lat: 51.0301 + i * 0.0013, lon: 4.4823 + i * 0.0017, status: 'for_sale', merged_into: null, first_seen: T0, last_seen: T0 });
    add(raw, 'verdicts', { id: `${id}:r_n:final:${MOMS}`, hunt_id: MOMS, property_id: id, run_id: 'r_n', at: T0, stage: 'final', tier: i % 2 ? 'maybe' : 'opportunity',
      score: 80 - i, why: 'seeded', input_hash: INPUT.hash, judge_version: 'jv', models: 't', raw: null });
  }
  // Today's card: Lena moved School.
  raw.prepare(`INSERT INTO place_changes (hunt_id, version, by, at, what, left_search, came_in) VALUES (?, 2, ?, ?, ?, 2, 1)`)
    .run(MOMS, OWNER, T0, JSON.stringify([{ kind: 'moved', place: SCHOOL.id }]));
  raw.prepare(`UPDATE hunts SET places_version = 2, places_moved = 2 WHERE id = ?`).run(MOMS);
  const cookie = await session(env, MOM);
  const pages: Array<[string, Record<string, string>]> = [
    // budget.test.ts's pages, as Mom.
    ['/', {}], ['/?p=p_0', { 'x-live': '1' }], ['/p/p_0', {}], ['/p/p_0?back=%2F%3Fp%3Dp_0', { 'x-live': '1' }], ['/p/p_7', {}], ['/all', {}],
    ['/all?tier=opportunity&tier=maybe&type=house&type=apartment&postcode=2800&postcode=2801&min_price=100000&max_price=900000&beds=2&sort=price_asc', {}],
    ['/all?last=1', {}], ['/all/count?tier=no', {}], ['/all/map', {}],
    ['/all/map?tier=opportunity&tier=maybe&type=house&postcode=2800&min_price=100000&max_price=900000&beds=2&where=mechelen&station=3&kwh=250&zoom=13&at=51.02,4.47&best=1&tap=p_0', {}],
    ['/all/map?tier=opportunity&zoom=13&at=51.02,4.47', { 'x-live': 'map' }], ['/all/map?last=1', {}], ['/all/map/count?tier=no', {}],
    ['/all/map/home/p_0?n=2', {}], ['/all/map/rows?id=p_0&id=p_2&id=p_7', {}], ['/all/map/towns?town=2800', {}], ['/all/map?zoom=13&at=51.02,4.47&town=2800', {}],
    ['/all/map?sun=now', {}], ['/all/map?sun=172-2000&zoom=13&at=51.02,4.47&tap=p_0&lay=p', {}], ['/all/map?sun=now&zoom=13&at=51.02,4.47', { 'x-live': 'map' }], ['/all/map/sun', {}], ['/all/map/sun?id=p_0', {}],
    ['/all?where=mechelen&station=3&kwh=250&condition=ready', {}], ['/all?sort=per_m2', {}], ['/all?sort=longest', {}], ['/all/count?where=around_mechelen&station=4&kwh=200', {}],
    ['/compare?a=p_0&b=p_2', {}], ['/settings', {}], ['/guidance', {}], ['/search', {}], ['/?p=p_12', { 'x-live': '1' }], ['/p/p_20', {}],
    ['/all?sort=price_asc&p=p_0', { 'x-live': 'list' }], ['/all?page=2&p=p_0', { 'x-live': 'list' }],
    // And the place's own pages, Mom & Dad's settings, the places, and a guidance suggestion for School.
    ['/p/p_0/map?place=area', {}], ['/p/p_0/others', {}], [`/settings/hunt/${MOMS}`, {}], ['/places', {}], [`/guidance?suggest=${SCHOOL.id}`, {}],
  ];
  let drawn = 0;
  for (const [path, extra] of pages) {
    const res = await browse(env, path, { headers: { cookie, 'sec-fetch-site': 'same-origin', ...extra } });
    const body = await res.text();
    if (res.status === 200) drawn++;
    for (const digits of ['51.0146', '4.4745', '51,0146', '4,4745']) assert.ok(!body.includes(digits), `${path} (${res.status}) holds ${digits}`);
  }
  assert.ok(drawn >= 25, `${drawn} of ${pages.length} pages drawn for Mom`);
  const listed = await (await browse(env, '/all', { headers: { cookie } })).text();
  for (const n of [0, 2, 7, 12, 20]) assert.match(listed, new RegExp(`href="[^"]*p_${n}["&?]`), `p_${n} is on her list, with its km to School`);
  const today = await (await browse(env, '/', { headers: { cookie } })).text();
  assert.match(today, /Lena changed where School is on the map/, 'Today with its card');
});
