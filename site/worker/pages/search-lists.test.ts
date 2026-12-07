// A hunt's lists hold its search: its five checks and its places'
// limits, in the lists' SQL, by the rule inside.ts outside says for one home, so Today, All homes, the Map
// and the filter's count list the same homes a home's page says are in. A home on the shortlist stays on
// Today, and its page says why it left. A No the ride rule left is no judge's: it shows
// as "Not judged yet". School is made up (tests/fixtures/places.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { add, DAD, HOUR, MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, INPUT, seedPlaces, session, T0, testDb, type Made } from '../lib/testdb.ts';
import { FIXTURE as PLACES_FIXTURE, SCHOOL, STATION4 } from '../lib/places-fixture.ts';
import { kmTo, type Place } from '../lib/places.ts';
import { ALL, readFilters, type Filters } from '../lib/filters.ts';
import { outside } from '../inside.ts';
import { isRideNo, listHomes, RIDE_LINE, saveScope, type ListQuery, type Scope } from '../store.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

type Env = Made['env'];
const SEARCH: Scope = { types: ['house', 'apartment'], postcodes: ['2800', '2801'], price_min: 200_000, price_max: 400_000, bedrooms_min: null };
/** A point about `km` north of School, 170 m east of its meridian, so that no page that draws a home writes School's own
 *  coordinates, or a float that starts with them. */
const north = (km: number) => ({ lat: 51.0146 + km / 111.19492664455873, lon: 4.4769 });
const NOV_9 = Date.UTC(2026, 10, 9, 10);
const NOV_20 = Date.UTC(2026, 10, 20, 10);

/** A home of Mom & Dad's for sale in 2800, a house of three bedrooms, and their judge's Maybe on it unless `judged` is false. */
function home(made: Made, id: string, o: { at?: { lat: number; lon: number } | null; price?: number | null; judged?: boolean; tier?: string; score?: number; when?: number }) {
  const at = o.at === undefined ? north(2) : o.at;
  add(made.raw, 'properties', { id, postcode: '2800', price: o.price === undefined ? 300_000 : o.price, bedrooms: 3, type: 'house', status: 'for_sale',
    lat: at?.lat ?? null, lon: at?.lon ?? null, first_seen: T0 - HOUR, last_seen: T0 - HOUR });
  if (o.judged === false) return;
  add(made.raw, 'verdicts', { id: `${id}:r_m:assess:moms`, hunt_id: MOMS, property_id: id, run_id: 'r_m', at: o.when ?? T0 - HOUR, stage: 'assess',
    tier: o.tier ?? 'maybe', score: o.score ?? 60, why: 'MOMS', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
}

/** twoHunts, with Mom & Dad's places (School within 3 km, then Station within 4 km) and their search, €200.000 to €400.000:
 *  p_in 2 km from School, p_far 3,5 km, p_dear €450.000, p_nopin with no pin and p_noprice with no price. twoHunts' p_1 to
 *  p_3 (no pin, €400.000) are in it too. */
async function world(): Promise<Made> {
  const made = await twoHunts();
  home(made, 'p_in', {});
  home(made, 'p_far', { at: north(3.5) });
  home(made, 'p_dear', { price: 450_000 });
  home(made, 'p_nopin', { at: null });
  home(made, 'p_noprice', { price: null });
  await seedPlaces(made.env, MOMS, [SCHOOL, STATION4]);
  add(made.raw, 'scopes', { at: T0, author: 'him', json: JSON.stringify(SEARCH), hunt_id: MOMS, person_id: MOM });
  return made;
}
const IN = ['p_1', 'p_2', 'p_3', 'p_in', 'p_nopin', 'p_noprice'];

async function get(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
/** What a page says, its tags taken out. */
const said = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
/** The homes of a list page's rows, before the home drawn beside it. */
const rows = (html: string) => [...new Set([...html.split('<section class="detail')[0]!.matchAll(/<li class="row[^"]*"><a href="[^"]*" id="r-(p_[a-z0-9_]+)"/g)].map((m) => m[1]!))].sort();
/** The homes the Map draws at a point, and how many each town's badge holds (map/place-kit.ts Spot and Town: a letter a home). */
const mapped = (html: string) => JSON.parse(/<script type="application\/json" class="tm-pts">([^<]*)<\/script>/.exec(html)![1]!).map((s: [string]) => s[0]).sort() as string[];
const badges = (html: string) => Object.fromEntries((JSON.parse(/<script type="application\/json" class="tm-towns">([^<]*)<\/script>/.exec(html)?.[1] ?? '[]') as Array<[string, string, number, number, string]>)
  .map((t) => [t[0], t[4].length]));
const counted = async (env: Env, person: string, query = '') => (JSON.parse(await get(env, person, `/all/count?${query}`)) as { n: number }).n;

test('the lists hold only the homes in the hunt\'s search', async () => {
  const { env } = await world();
  assert.deepEqual(rows(await get(env, MOM, '/all')), IN, 'All homes');
  assert.deepEqual(rows(await get(env, MOM, '/')), IN, 'Today: their Maybes, every one in the search');
  const map = await get(env, MOM, '/all/map');
  assert.deepEqual(mapped(map), ['p_in', 'p_noprice'], 'the Map: the homes in the search at a point');
  assert.deepEqual(badges(map), { 2800: 4 }, 'and 2800\'s badge, for p_1 to p_3 and p_nopin, which have none');
  assert.equal(await counted(env, MOM), IN.length, 'the filter\'s count');
  assert.equal(await counted(env, MOM, 'tier=maybe'), IN.length - 1, 'and by verdict: p_3 is their opportunity');
});

test('a hunt whose search was never set keeps every home but those past a limit', async () => {
  const made = await twoHunts();
  home(made, 'p_in', {});
  home(made, 'p_far', { at: north(3.5) });
  home(made, 'p_dear', { price: 9_000_000 });
  await seedPlaces(made.env, MOMS, [SCHOOL]);
  assert.deepEqual(rows(await get(made.env, MOM, '/all')), ['p_1', 'p_2', 'p_3', 'p_dear', 'p_in'], 'no price, area or type at version 0; School\'s 3 km all the same');
});

test('every home of search.json and of places.json, by the lists\' SQL', async () => {
  const { env, raw } = testDb();
  const cases = (JSON.parse(readFileSync(new URL('../../../tests/fixtures/search.json', import.meta.url), 'utf8')) as {
    cases: Array<{ name: string; search: Scope; home: { postcode?: string | null; price?: number | null; bedrooms?: number | null; type?: string | null }; outside: unknown }> }).cases;
  const query = (search: { version: number; scope: Scope }, places: Place[]): ListQuery =>
    ({ ...(readFilters(new URLSearchParams(''), ALL) as Filters), status: [], hunt: OWNER_HUNT, stations: [], search, places, page: 1 });
  cases.forEach((c, i) => raw.prepare(`INSERT INTO properties (id, postcode, price, bedrooms, type, status, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, 'for_sale', 1, 1)`)
    .run(`p_c${i}`, c.home.postcode ?? null, c.home.price ?? null, c.home.bedrooms ?? null, c.home.type ?? null));
  for (const [i, c] of cases.entries()) {
    const search = { version: i + 1, scope: c.search };
    const listed = (await listHomes(env, query(search, []))).cards.some((card) => card.id === `p_c${i}`);
    const facts = { postcode: c.home.postcode ?? null, price: c.home.price ?? null, bedrooms: c.home.bedrooms ?? null, type: c.home.type ?? null, lat: null, lon: null };
    assert.equal(listed, outside(facts, search, []) === null, c.name);
  }
  PLACES_FIXTURE.homes.forEach((h, i) => raw.prepare(`INSERT INTO properties (id, lat, lon, status, first_seen, last_seen) VALUES (?, ?, ?, 'for_sale', 1, 1)`).run(`p_h${i}`, h.lat, h.lon));
  const cards = (await listHomes(env, query({ version: 0, scope: cases[0]!.search }, [SCHOOL]))).cards.map((c) => c.id);
  PLACES_FIXTURE.homes.forEach((h, i) => assert.equal(cards.includes(`p_h${i}`), !h.past, h.name));
});

/** world, with p_moved 3,4 km from School, judged Maybe 71 on 9 Nov, and School moved by the owner on 20 Nov (version 2). */
async function moved(answer: string): Promise<Made> {
  const made = await world();
  home(made, 'p_moved', { at: north(3.4), score: 71, when: NOV_9 });
  add(made.raw, 'place_changes', { hunt_id: MOMS, version: 2, by: OWNER, at: NOV_20, what: JSON.stringify([{ kind: 'moved', place: SCHOOL.id }]), left_search: 1, came_in: 0 });
  add(made.raw, 'reactions', { hunt_id: MOMS, person_id: answer, property_id: 'p_moved', verdict_id: 'p_moved:r_m:assess:moms', at: NOV_9 + HOUR, thumb: 1 });
  add(made.raw, 'steps', { hunt_id: MOMS, person_id: answer, property_id: 'p_moved', step: 'watching', at: NOV_9 + HOUR });
  return made;
}

test('a home on the shortlist stays on Today, and its page says why it left', async () => {
  const { env } = await moved(MOM);
  const today = await get(env, MOM, '/');
  assert.ok(rows(today).includes('p_moved'), 'Today keeps it, on their shortlist');
  assert.ok(!rows(await get(env, MOM, '/all')).includes('p_moved'), 'All homes doesn\'t');
  assert.ok(!mapped(await get(env, MOM, '/all/map')).includes('p_moved'), 'nor the Map');
  const page = await get(env, MOM, '/p/p_moved');
  assert.match(page, /<p class="stays">Your answer stays: Worth a visit\.<\/p><p class="whyout"><span aria-hidden="true">Not in your search since 20 Nov: 3,4 km from School, farther than its 3 km limit, since Lena changed where School is on the map\.<\/span><span class="vh">Not in your search since 20 Nov: 3\.4 km from School, farther than its 3 km limit, since Lena changed where School is on the map\.<\/span><\/p><p class="before">Before, your judge said Maybe, 71 of 100, on 9 Nov\.<\/p>/);
  assert.doesNotMatch(page, /<p class="tierline">/, 'no tier line: the verdict is from before');
});

test('the change the line names is the place\'s latest move or limit, and with none the line says no date', async () => {
  const { env, raw } = await moved(MOM);
  add(raw, 'place_changes', { hunt_id: MOMS, version: 3, by: OWNER, at: NOV_20 + 24 * HOUR, what: JSON.stringify([{ kind: 'limit', place: SCHOOL.id }]), left_search: 0, came_in: 0 });
  add(raw, 'place_changes', { hunt_id: MOMS, version: 4, by: OWNER, at: NOV_20 + 48 * HOUR, what: JSON.stringify([{ kind: 'renamed', place: SCHOOL.id }, { kind: 'moved', place: STATION4.id }]), left_search: 0, came_in: 0 });
  add(raw, 'place_changes', { hunt_id: MOMS, version: 5, by: OWNER, at: NOV_20 + 72 * HOUR, what: '{not json', left_search: 0, came_in: 0 });
  assert.ok(said(await get(env, MOM, '/p/p_moved')).includes('Not in your search since 21 Nov: 3,4 km from School, farther than its 3 km limit, since Lena changed School’s limit.'));
  raw.prepare(`DELETE FROM place_changes`).run();
  const bare = said(await get(env, MOM, '/p/p_moved'));
  assert.ok(bare.includes('Not in your search: 3,4 km from School, farther than its 3 km limit. Not in your search: 3.4 km from School, farther than its 3 km limit. Before, your judge said Maybe, 71 of 100, on 9 Nov.'), 'no change is known yet: on screen, then said');
});

test('Mom\'s page shows no answer when only Dad gave one', async () => {
  const { env } = await moved(DAD);
  const page = await get(env, MOM, '/p/p_moved');
  assert.doesNotMatch(page, /Your answer stays/);
  assert.match(page, /<p class="whyout"><span aria-hidden="true">Not in your search since 20 Nov: /);
  assert.ok(rows(await get(env, MOM, '/')).includes('p_moved'), 'on their shortlist all the same: Dad\'s Watching');
});

test('a home far from School with no verdict says that the judge didn\'t look at it', async () => {
  const made = await world();
  const ghent = { lat: 51.0538, lon: 3.7250 };
  home(made, 'p_ghent', { at: ghent, judged: false });
  const km = Math.round(kmTo(SCHOOL, ghent.lat, ghent.lon).km);
  const page = await get(made.env, MOM, '/p/p_ghent');
  assert.match(page, /<p class="tierline"><span class="t none">Not in your search<\/span><\/p>/);
  assert.ok(said(page).includes(`${km} km from School, farther than its 3 km limit. It is not in your search, so your judge didn’t look at it. You can still answer.`));
  assert.doesNotMatch(page, /Not judged yet|Before, your judge said/);
  // From the owner's side, helping: their search, their judge.
  const theirs = said(await get(made.env, OWNER, `/p/p_ghent?c=${MOMS}`));
  assert.ok(theirs.includes(`${km} km from School, farther than its 3 km limit. It is not in Mom & Dad’s search, so Mom & Dad’s judge didn’t look at it. You can still answer.`));
});

test('the ride rule\'s No shows as Not judged yet, and the No filter doesn\'t count it', async () => {
  const made = await world();
  const { env, raw } = made;
  home(made, 'p_ride', { judged: false });
  const ride = { tier: 'no', score: 0, why: '7.2 km from the nearest major station (Mechelen): more than a 6 km ride', tradeoffs: [], unknowns: [], red_flags: [], energy: null,
    rule: RIDE_LINE, evidence: 'Mechelen 7.2 km in a straight line' };
  add(raw, 'verdicts', { id: 'p_ride:r_m:screen:moms', hunt_id: MOMS, property_id: 'p_ride', run_id: 'r_m', at: T0 - HOUR, stage: 'screen', tier: 'no', score: 0,
    why: ride.why, input_hash: INPUT.hash, judge_version: 'rv', models: 'rules', raw: JSON.stringify(ride) });
  assert.equal(isRideNo({ stage: 'screen', models: 'rules', raw: JSON.stringify(ride) }), true);
  assert.equal(isRideNo({ stage: 'screen', models: 'rules', raw: JSON.stringify({ ...ride, rule: 'A home to live in ourselves' }) }), false, 'the other rule\'s No is a No');
  assert.equal(isRideNo({ stage: 'screen', models: 'claude', raw: JSON.stringify(ride) }), false, 'a screener\'s No');
  const all = await get(env, MOM, '/all');
  assert.match(all, /id="r-p_ride"[^]*?<span class="tw none">Not judged<\/span>/, 'its row');
  assert.equal(await counted(env, MOM, 'tier=no'), 0, 'Judged as: No');
  assert.equal(await counted(env, MOM, 'tier=none'), 1, 'Not judged');
  const page = await get(env, MOM, '/p/p_ride');
  assert.match(page, /<span class="t none">Not judged yet<\/span>/);
  assert.doesNotMatch(page, /more than a 6 km ride|class="t no"/);
  // The ride line, word for word as the run's rule held it: house/rules.py keeps it in RETIRED since the rule went.
  assert.ok(readFileSync(new URL('../../../house/rules.py', import.meta.url), 'utf8').includes(`Rule("ride", "${RIDE_LINE}")`));
});

test('the lists read the search with whoIs, and a new search is a new key', async () => {
  const { env, between } = await world();
  let asked = 0;
  between(/FROM scopes WHERE hunt_id = \? ORDER BY version DESC LIMIT 1/, async () => { asked += 1; });
  for (const path of ['/', '/all', '/all/map', '/all/count']) await get(env, MOM, path);
  assert.equal(asked, 0, 'no list page asks the search again: whoIs read it');
  let worked = 0;
  const watch = () => between(/ AS fold FROM properties p\b/, async () => { worked += 1; });
  watch();
  await get(env, MOM, '/all');
  assert.equal(worked, 0, 'kept');
  await saveScope(env, { person: MOM, hunt: MOMS }, { ...SEARCH, price_max: 500_000 }, T0 + HOUR);
  const after = await get(env, MOM, '/all');
  assert.equal(worked, 1, 'a new search is a new list, though its Save moves no counter');
  assert.ok(rows(after).includes('p_dear'), '€450.000 is in it now');
});

test('a pinned place\'s coordinates are in no list\'s HTML', async () => {
  const { env } = await moved(MOM);
  for (const path of ['/', '/all', '/all/map', '/?p=p_moved', '/all?p=p_in', '/p/p_moved']) {
    const html = await get(env, MOM, path);
    assert.ok(!html.includes('51.0146') && !html.includes('4.4745'), path);
  }
});
