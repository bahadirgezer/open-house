// One request may call the database 50 times on Cloudflare's free plan (a batch is one call,
// however many statements it holds). Past that the request fails. So what every page, every
// tap and every message from the run costs is counted here, on a database that holds homes,
// his answers, marks, notes and suggestions that wait, and held well under the limit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, claimed, GATE, get, INPUT, ntfyInbox, post, postAsIs, seedHunt, seedPerson, seedPlaces, session, T0, testDb, verdict } from './lib/testdb.ts';
import { claimPushes } from './store.ts';
import { PAIR, CENTRE, SCHOOL, STATION4 } from './lib/places-fixture.ts';
import { draftOf } from './numbers.ts';
import { CONTRACT } from './store.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { DAD, fiveHunts, LISA, MOM, MOMS, twoHunts } from './lib/hunts-fixture.ts';
import { addressKey, addressParts } from './lib/address.ts';
import { addressPath, buildingOf } from './lib/fold.ts';
import { claimOpportunities, cron, CRON_MOST, CRON_ROOM, INGEST_ROOM, morning, MOST_HOMES, MOST_PUSHED, MOST_TOLD, ROOM } from './push.ts';
import { siteKey, testDevice } from './lib/testpush.ts';
import { FX, GARDEN, seedSun } from './lib/sun-fixture.ts';
import { keyOf } from './lib/sun.ts';
import { ALARM } from './lib/site-address.ts';

const LIMIT = 50;      // D1, free plan: queries per Worker invocation
const BUDGET = 30;     // ours, for the run's messages and the hourly job, which use the database as it is
const HIS = 20;        // and for his pages' and taps' own work, whose reads asked together are one call (lib/db.ts),
                       // and every one of them first makes the GATE's call, to read who is signed in (auth.ts signedIn)
// The homes: two batches of them, 24. The counts are the same at 12 and at 60: nothing is asked once a home.

type Made = ReturnType<typeof testDb>;
const tiers = ['opportunity', 'maybe', 'no'];
const home = (i: number) => ({ id: `p_${i}`, postcode: i % 2 ? '2800' : '2801', street: 'Teststraat', number: String(10 + i), box: null,
  lat: 51.0065 + i / 1000, lon: 4.4486 + i / 1000, type: i % 3 ? 'apartment' : 'house', bedrooms: 2 + (i % 3), living_m2: 80 + i, plot_m2: null,
  price: 300000 + i * 10000, status: 'for_sale', main_photo: `https://x/${i}.jpg` });
const listing = (i: number) => ({ key: `site-a:${i}`, property_id: `p_${i}`, source: 'site-a', source_id: String(i), url: `https://x/${i}`,
  data: { price: 300000 + i * 10000, photos: [`https://x/${i}.jpg`] }, hash: `h${i}`, row_hash: `r${i}`, price: 300000 + i * 10000, status: 'for_sale', missed_runs: 0, gone: false });
const sources = ['site-a', 'site-b', 'site-c', 'site-d', 'site-e'];

/** What the request cost: the calls it made, with its status so a refused request is not mistaken for a cheap one. */
async function cost(made: Made, what: () => Promise<Response>, ok: number[] = [200]): Promise<number> {
  made.calls();
  const res = await what();
  assert.ok(ok.includes(res.status), `${res.status} ${(await res.clone().text()).slice(0, 200)}`);
  return made.calls();
}

async function filled(HOMES = 24, tierOf = (i: number) => tiers[i % 3]!, scoreOf = (i: number) => 95 - (i % 19) * 5): Promise<{ made: Made; cookie: string; spent: Record<string, number> }> {
  const made = testDb();
  const { env } = made;
  const spent: Record<string, number> = {};
  const ids = Array.from({ length: HOMES }, (_, i) => i);
  const run = { id: 'r_1', kind: 'normal', started: T0, summary: null };
  spent['run: start'] = await cost(made, () => post(env, '/api/run/start', run));
  const worst = (what: string, calls: number) => { spent[what] = Math.max(spent[what] ?? 0, calls); };
  for (let from = 0; from < HOMES; from += 12) {      // a batch takes fifty rows: twelve homes with their ads and events fill one
    const part = ids.slice(from, from + 12);
    worst('run: a batch of homes, ads and events', await cost(made, () => post(env, '/api/ingest', { run, inputs: from ? [] : [INPUT],
      properties: part.map(home), listings: part.map(listing),
      events: part.map((i) => ({ property_id: `p_${i}`, listing_key: `site-a:${i}`, at: T0, kind: 'new', old: null, new: String(300000 + i * 10000) })),
      health: from ? [] : sources.map((source) => ({ source, requests: 3, results: 9, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' })) })));
  }
  for (let from = 0; from < HOMES; from += 20) {   // each final call goes with the assessor's opportunity it stands on: 40 rows
    const last = from + 20 >= HOMES;
    worst('run: a batch of verdicts and suggestions', await cost(made, () => post(env, '/api/ingest', { run: last ? { ...run, finished: T0 + 60_000 } : run,
      verdicts: ids.slice(from, from + 20).map((i) => verdict({ property_id: `p_${i}`, tier: tierOf(i), score: scoreOf(i), why: 'seeded', tradeoffs: ['no garage'], unknowns: ['garage?'] })),
      proposals: from ? [] : [
        { id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, base_version: 1, text: 'A garage outweighs 500 m.', diff: '+ A garage outweighs 500 m', rationale: 'three thumbs down' },
        { id: 'pr_2', kind: 'scope', hunt: OWNER_HUNT, base_version: 1, text: JSON.stringify({ types: ['house'], postcodes: ['2800', '2801', '2811'], price_min: null, price_max: 520000, bedrooms_min: 2 }),
          diff: '+ 2811 Hombeek', rationale: 'Three of his last five yeses were just outside' }] })));
  }
  return { made, cookie: await session(env), spent };
}

test('no page, no tap and no message from the run comes near the 50 calls a request may make', async () => {
  const { made, cookie, spent } = await filled();
  const { env } = made;
  const see = (path: string, extra: Record<string, string> = {}) => () => browse(env, path, { redirect: 'manual', headers: { cookie, ...extra } });
  let n = 0;
  const tapId = () => `b-${String(++n).padStart(8, '0')}`;
  const tap = (path: string, fields: Record<string, string>, live = true, more: Array<[string, string]> = []) => () => {
    const body = new FormData();
    for (const [k, v] of [...Object.entries({ ...fields, tap: tapId() }), ...more]) body.append(k, v);
    return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie, 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
  };

  // What he does on homes, each counted, and leaving the database as full as it gets.
  for (const i of [0, 1, 2, 3]) {
    spent[`tap: an answer (home ${i})`] = await cost(made, tap(`/p/p_${i}/react`, { thumb: i % 2 ? '-1' : '1', home: `p_${i}` }));
    for (const side of ['location', 'space', 'light', 'energy', 'condition', 'outdoor', 'price']) {
      spent['tap: a mark'] = Math.max(spent['tap: a mark'] ?? 0, await cost(made, tap(`/p/p_${i}/mark/${side}`, { value: side === 'light' ? '-1' : '1', home: `p_${i}` })));
    }
    spent['tap: a note'] = Math.max(spent['tap: a note'] ?? 0, await cost(made, tap(`/p/p_${i}/note`, { body: `a thought about home ${i}`, home: `p_${i}` })));
  }
  // browse() fills in what each of these names as standing, as a page drawn at that moment would (lib/testdb.ts).
  spent['tap: a step after a yes'] = await cost(made, tap('/p/p_0/status', { user_status: 'visiting', home: 'p_0' }));
  spent['tap: an answer in place of the other'] = await cost(made, tap('/p/p_1/react', { thumb: '1', home: 'p_1' }));
  spent['tap: an answer taken back'] = await cost(made, tap('/p/p_3/react', { thumb: '0', home: 'p_3' }));
  const answered = String(made.raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_2' AND undone_at IS NULL`).get()!.at);
  spent['tap: Undo beside a fresh answer'] = await cost(made, tap('/p/p_2/undo', { at: answered, home: 'p_2' }));
  spent['tap: an answer, without script'] = await cost(made, tap('/p/p_5/react', { thumb: '1', home: 'p_5' }, false), [303]);
  // An answer he changed his mind on many times: taking it back costs what it costs the first time.
  for (let i = 0; i < 13; i++) await tap('/p/p_12/react', { thumb: i % 2 ? '-1' : '1', home: 'p_12' })();
  spent['tap: an answer taken back after 13 flips'] = await cost(made, tap('/p/p_12/react', { thumb: '0', home: 'p_12' }));
  for (let i = 0; i < 12; i++) await tap('/p/p_13/react', { thumb: i % 2 ? '-1' : '1', home: 'p_13' })();
  const flipped = String(made.raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_13' AND undone_at IS NULL`).get()!.at);
  spent['tap: Undo after 12 flips'] = await cost(made, tap('/p/p_13/undo', { at: flipped, home: 'p_13' }));
  // Taps that name what no longer stands: nothing is stored, and the answer is the panel as it is.
  const stale = async (name: string, path: string, fields: Record<string, string>) => {
    made.calls();
    const res = await tap(path, fields)();
    assert.equal(res.headers.get('x-stale'), '1', `${name}: ${res.status}`);
    spent[name] = made.calls();
  };
  await stale('tap: an answer that names what no longer stands', '/p/p_0/react', { thumb: '-1', home: 'p_0', was: '' });
  await stale('tap: a mark that names what no longer stands', '/p/p_0/mark/light', { value: '1', home: 'p_0', was: '' });
  await stale('tap: a step that names what no longer stands', '/p/p_0/status', { user_status: 'offer', home: 'p_0', was: '' });
  await stale('tap: an answer that names a tap never kept', '/p/p_0/react', { thumb: '0', home: 'p_0', after: 'b-99999999' });
  await stale('tap: Undo of an answer another has replaced', '/p/p_1/undo', { at: '5', home: 'p_1' });
  const note = String(made.raw.prepare(`SELECT at FROM notes WHERE property_id = 'p_0'`).get()!.at);
  spent['tap: a note removed'] = await cost(made, tap('/p/p_0/unnote', { note_at: note, home: 'p_0' }));
  spent['tap: a note removed, again'] = await cost(made, tap('/p/p_0/unnote', { note_at: note, home: 'p_0' }));
  spent['save: guidance'] = await cost(made, tap('/guidance', { text: 'Ground floor or a lift. No busy road.' }));
  await stale('save: guidance typed against an older version', '/guidance', { text: 'From a page that was open all week.', base: '1' });
  spent['save: guidance typed against an older version, without script'] = await cost(made, tap('/guidance', { text: 'From a page that was open all week.', base: '1' }, false), [409]);
  spent['save: guidance, an old version used again'] = await cost(made, tap('/guidance/v/1', {}, false), [303]);
  spent['save: the search'] = await cost(made, tap('/search', { type: 'house', postcode: '2800' }, false), [303]);
  spent['save: the search set against an older version'] = await cost(made, tap('/search', { type: 'apartment', postcode: '2801', base: '1' }, false), [409]);
  spent['save: the search, an old version used again'] = await cost(made, tap('/search/v/1', {}, false), [303]);
  // One Save of what it asks and its places, as its script sends it and is answered; and its Undo.
  const placed = JSON.stringify([draftOf({ ...PAIR[0]!, limitKm: 4 }), draftOf(PAIR[1]!)]);
  const base = String((made.raw.prepare('SELECT MAX(version) AS v FROM scopes').get() as { v: number }).v);
  spent['save: the search and its places'] = await cost(made, tap('/search', { base, part: 'where', postcode: '2801', placed: '1', places: placed }, true, [['part', 'places']]));
  spent['save: undo of both'] = await cost(made, tap('/search/undo', { scope: String(Number(base) + 1), placed: '2' }, true));

  // Same home? One home in ten pairs, eight he was not sure of and two that wait; and one more
  // pair on which he does everything a pair lets him do, with script and without.
  const later = [12, 13, 14, 15, 16, 17, 18, 19], open = [20, 21];
  const counted = (i: number) => ({ distance_m: 10 + i, floor: { p_0: 1, [`p_${i}`]: 1, from: 'text' }, same_files: [['https://x/0.jpg', `https://x/${i}.jpg`]] });
  const run3 = { id: 'r_3', kind: 'normal', started: T0 + 70_000 };
  spent['run: a batch of pairs it could not settle'] = await cost(made, () => post(env, '/api/ingest', { run: run3,
    candidates: [...later, ...open].map((i) => ({ a: 'p_0', b: `p_${i}`, reason: 'same place', evidence: counted(i) })).concat([{ a: 'p_22', b: 'p_23', reason: 'same building', evidence: counted(23) }]) }));
  const pairOf = (a: string, b: string) => Number((made.raw.prepare('SELECT id FROM match_candidates WHERE a = ? AND b = ?').get(a, b) as { id: number }).id);
  for (const i of later) {
    const id = pairOf('p_0', `p_${i}`);
    spent['tap: not sure about a pair'] = Math.max(spent['tap: not sure about a pair'] ?? 0, await cost(made, tap(`/same/${id}`, { answer: 'later', pair: String(id) })));
  }
  spent['run: a batch of homes and ads in pairs he was not sure of'] = await cost(made, () => post(env, '/api/ingest', { run: { ...run3, finished: T0 + 80_000 },
    properties: later.map(home), listings: later.map((i) => ({ ...listing(i), data: { ...listing(i).data, description: 'rewritten' }, hash: `h2${i}` })),
    candidates: later.map((i) => ({ a: 'p_0', b: `p_${i}`, reason: 'same place', evidence: counted(i) })) }));
  assert.equal(Number((made.raw.prepare('SELECT COUNT(*) AS n FROM match_candidates WHERE later_at IS NOT NULL AND later_facts = facts').get() as { n: number }).n), 8, 'eight pairs he was not sure of, unchanged');
  const pair = pairOf('p_22', 'p_23');
  const lastClick = () => String((made.raw.prepare(`SELECT MAX(id) AS id FROM actions WHERE kind = 'same'`).get() as { id: number }).id);
  const on = (answer: string, extra: Record<string, string> = {}) => ({ answer, pair: String(pair), ...extra });
  spent['tap: Same home'] = await cost(made, tap(`/same/${pair}`, on('same')));
  spent['tap: Undo of Same home'] = await cost(made, tap(`/same/${pair}`, on('undo', { undoes: lastClick() })));
  spent['tap: Two homes'] = await cost(made, tap(`/same/${pair}`, on('different')));
  spent['tap: Same home, in place of Two homes'] = await cost(made, tap(`/same/${pair}`, on('same')));
  spent['tap: Two homes, taking a join apart'] = await cost(made, tap(`/same/${pair}`, on('different')));
  spent['tap: Undo of Two homes, joining again'] = await cost(made, tap(`/same/${pair}`, on('undo', { undoes: lastClick() })));
  spent['tap: Not sure, on a joined pair'] = await cost(made, tap(`/same/${pair}`, on('later')));
  spent['tap: Not this home'] = await cost(made, tap('/p/p_22/separate', { listing: 'site-a:23', home: 'p_22' }));
  spent['tap: Not this home, a second time'] = await cost(made, tap('/p/p_22/separate', { listing: 'site-a:23', home: 'p_22' }));
  spent['tap: Undo of Not this home, on the home'] = await cost(made, tap(`/same/${pair}`, on('undo', { undoes: lastClick(), from: 'home', home: 'p_22' })));
  spent['tap: Not this home, without script'] = await cost(made, tap('/p/p_22/separate', { listing: 'site-a:23', home: 'p_22' }, false), [303]);
  spent['tap: Same home, without script'] = await cost(made, tap(`/same/${pair}`, on('same'), false), [303]);
  spent['tap: Two homes, without script'] = await cost(made, tap(`/same/${pair}`, on('different'), false), [303]);
  spent['tap: Not sure, without script'] = await cost(made, tap(`/same/${pair}`, on('later'), false), [303]);
  spent['tap: Undo, without script'] = await cost(made, tap(`/same/${pair}`, on('undo', { undoes: lastClick() }), false), [303]);
  spent['run: a listing row that moves an ad to another home'] = await cost(made, () => post(env, '/api/ingest', { run: { id: 'r_4', kind: 'normal', started: T0 + 90_000, finished: T0 + 91_000 },
    listings: [{ ...listing(21), property_id: 'p_20' }] }));
  const heldRow = await post(env, '/api/ingest', { run: { id: 'r_5', kind: 'normal', started: T0 + 95_000, finished: T0 + 96_000 }, listings: [{ ...listing(23), property_id: 'p_22' }] });
  assert.equal(((await heldRow.clone().json()) as { held: unknown[] }).held.length, 1, 'the row goes against his Not this home: held');
  spent['run: a listing row that would undo his answer, held'] = await cost(made, () => post(env, '/api/ingest', { run: { id: 'r_5', kind: 'normal', started: T0 + 95_000, finished: T0 + 96_000 },
    listings: [{ ...listing(23), property_id: 'p_22' }] }));
  assert.equal(Number((made.raw.prepare(`SELECT COUNT(*) AS n FROM match_candidates m WHERE m.a = 'p_0' AND m.decided IS NULL AND m.later_at IS NULL`).get() as { n: number }).n), 2, 'two pairs wait');

  // Two homes of Mechelen whose ads hide the address (no street, no point): the map's towns (pages/map.ts). Two the search
  // in force holds (its version 1 used again above: up to € 500.000), since the map draws only those.
  made.raw.exec(`UPDATE properties SET street = NULL, number = NULL, box = NULL, lat = NULL, lon = NULL, address_key = NULL WHERE id IN ('p_1', 'p_3')`);
  // The rooms of a home whose sun is worked out (pages/rooms.ts): a touch, one that a phone kept from before the page (pages/sun.ts), Undo, and the
  // page; its part is on the home's page.
  seedSun(made.raw, 'p_0');
  const side = keyOf(FX.row.sides[GARDEN]!);
  spent['tap: a room on a side'] = await cost(made, tap('/p/p_0/rooms', { do: 'sides', room: 'living', sides: side }));
  spent['tap: another room, without script'] = await cost(made, tap('/p/p_0/rooms', { do: 'sides', room: 'terrace', sides: side }, false), [303]);
  spent['tap: a room on a side, kept since before the page of rooms'] = await cost(made, tap('/p/p_0/sides', { room: 'kitchen', side, on: '1' }));
  spent['tap: the floor of a home'] = await cost(made, tap('/p/p_0/rooms', { do: 'floor', floor: '2' }));
  const setAt = String((made.raw.prepare(`SELECT at FROM sun_set WHERE property_id = 'p_0'`).get() as { at: number }).at);
  spent['tap: Undo on the page of rooms'] = await cost(made, tap('/p/p_0/rooms', { do: 'undo', undo: setAt }));
  for (const [name, path, extra] of [
    ['page: the rooms of a home', '/p/p_0/rooms', {}], ['page: its rooms as data, asked again', '/p/p_0/rooms', { 'x-live': '1' }], ['page: how a home was worked out', '/p/p_0/trail', {}], ['page: which building a home is', '/p/p_0/rooms?building=', {}],
    ['page: Opportunities', '/', {}], ['page: a home opened in place', '/?p=p_0', { 'x-live': '1' }], ['page: a home', '/p/p_0', {}],
    ['page: the panel of a home alone, after a refused tap', '/p/p_0?back=%2F%3Fp%3Dp_0', { 'x-live': '1' }],
    ['page: a home he has not answered', '/p/p_7', {}], ['page: All homes', '/all', {}],
    ['page: All homes, every filter', '/all?tier=opportunity&tier=maybe&type=house&type=apartment&postcode=2800&postcode=2801&min_price=100000&max_price=900000&beds=2&sort=price_asc', {}],
    ['page: All homes, the remembered filters', '/all?last=1', {}], ['page: the count for the Filters sheet', '/all/count?tier=no', {}],
    // The map tab (pages/map.ts): the page, every filter with Best here and a card, the filters and panel alone, the tab's
    // way back, the sheet's count, a card alone and the rows of the best in view.
    ['page: the Map tab', '/all/map', {}],
    ['page: the Map tab, every filter, Best here and a card', '/all/map?tier=opportunity&tier=maybe&type=house&postcode=2800&min_price=100000&max_price=900000&beds=2&where=mechelen&station=3&kwh=250&zoom=13&at=51.02,4.47&best=1&tap=p_0', {}],
    ['page: the Map tab, its filters and panel alone', '/all/map?tier=opportunity&zoom=13&at=51.02,4.47', { 'x-live': 'map' }],
    ['page: the Map tab, the remembered filters', '/all/map?last=1', {}], ['page: the count for the map\'s Filters sheet', '/all/map/count?tier=no', {}],
    ['page: a home\'s card on the map', '/all/map/home/p_0?n=2', {}], ['page: the rows of the best in view on the map', '/all/map/rows?id=p_0&id=p_2&id=p_7', {}],
    ['page: the homes of a town whose ads hide the address, on the map', '/all/map/towns?town=2800', {}],
    ['page: the Map tab, a town\'s list open', '/all/map?zoom=13&at=51.02,4.47&town=2800', {}],
    // Its other side, the sun (pages/map-sun.ts): the page, a home picked in it, its filters alone, and what its script asks for.
    ['page: the Map tab in the sun', '/all/map?sun=now', {}], ['page: the Map tab in the sun, a home picked', '/all/map?sun=172-2000&zoom=18&at=51.02,4.47&tap=p_0&back=1', {}],
    ['page: the Map tab in the sun, its filters alone', '/all/map?tier=opportunity&sun=now&zoom=13&at=51.02,4.47', { 'x-live': 'map' }],
    ['page: the dots of the sun map', '/all/map/sun', {}], ['page: one home of the sun map', '/all/map/sun?id=p_0', {}],
    ['page: All homes, its filters', '/all?where=mechelen&station=3&kwh=250&condition=ready', {}],
    ['page: All homes, Most sun', '/all?sort=sun', {}], ['page: All homes, the sun at least 60', '/all?min_sun=60', {}],
    ['page: All homes, Cheapest per m² for its postcode', '/all?sort=per_m2', {}], ['page: All homes, Longest on the market', '/all?sort=longest', {}],
    ['page: the count for the Filters sheet', '/all/count?where=around_mechelen&station=4&kwh=200', {}],
    ['page: two homes side by side', '/compare?a=p_0&b=p_2', {}], ['page: Settings', '/settings', {}], ['page: Guidance', '/guidance', {}],
    ['page: a suggestion for his guidance', '/guidance/s/pr_1', {}], ['page: The search', '/search', {}], ['page: Where, on The search', '/search/where', {}], ['page: one place of The search', '/search/place/pl_ourtrain', {}], ['page: the homes The search counts', '/search/homes', {}], ['page: the facts per postcode for its map', '/search/facts', {}], ['page: a suggestion for his search', '/search/s/pr_2', {}],
    ['page: Teach it your taste', '/taste', {}], ['page: Health', '/health', {}], ['page: How the judges do', '/judges', {}],
    ['page: Same home?, the first pair that waits', '/same', {}], ['page: Same home?, a pair he was not sure of', `/same/${pairOf('p_0', 'p_12')}`, {}],
    ['page: Same home?, his answers', '/same/answers', {}], ['page: a home in a pair, opened in place', '/?p=p_12', { 'x-live': '1' }], ['page: a home in a pair', '/p/p_20', {}],
    // Chosen in place (pages/list.ts, listed): the list alone, the home beside it left as it is; and the next home to teach it.
    ['page: All homes, the list alone, a sort chosen beside an open home', '/all?sort=price_asc&p=p_0', { 'x-live': 'list' }],
    ['page: All homes, the list alone, every filter', '/all?tier=opportunity&tier=maybe&type=house&postcode=2800&min_price=100000&max_price=900000&beds=2&where=mechelen&station=3&kwh=250&sort=per_m2', { 'x-live': 'list' }],
    ['page: All homes, the list alone, the next hundred', '/all?page=2&p=p_0', { 'x-live': 'list' }],
    ['page: Teach it your taste, the next home after Skip', '/taste?skip=p_0', {}],
    // The home-screen app launched again (lib/app.ts reopenTo): Today answers with the screen it was on.
    ['page: Today, asked for by the app launched again', '/', { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', cookie: `${cookie}; house_last=%2Fp%2Fp_0` }],
  ] as Array<[string, string, Record<string, string>]>) spent[name] = await cost(made, see(path, extra), [200, 303]);
  // A home's link opened by someone not signed in: its preview, before the gate.
  spent['page: a home\'s link, not signed in: its preview'] = await cost(made, see('/p/p_0', { cookie: '' }));
  // Notifications from the site (pages/notifications.ts), with the site's key set as it is live: his
  // taps, each sending the test to a push service that takes it, the receipt of a push his device
  // showed, and the page, also drawn anew in place.
  (env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  const device = await testDevice();
  const offline = globalThis.fetch;
  globalThis.fetch = (async (url: unknown) => {
    if (String(url) !== device.endpoint) throw new Error(`a test tried to reach ${url}`);
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  const says = (path: string, body: unknown) => () => browse(env, path, { method: 'POST', redirect: 'manual', body: JSON.stringify(body),
    headers: { cookie, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } });
  spent['tap: Turn on notifications, and its test'] = await cost(made, says('/notifications/on', { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }));
  const tested = String(made.raw.prepare(`SELECT id FROM sends WHERE kind = 'test'`).get()!.id);
  spent['tap: the receipt of a push his device showed'] = await cost(made, says('/notifications/seen', { id: tested, endpoint: device.endpoint }), [204]);
  spent['page: Notifications'] = await cost(made, see('/notifications'));
  spent['page: Notifications, drawn anew in place'] = await cost(made, see('/notifications', { 'x-live': '1' }));
  spent['page: Settings, with notifications on'] = await cost(made, see('/settings'));
  spent['tap: Send a test'] = await cost(made, says('/notifications/test', { endpoint: device.endpoint }));
  spent['tap: Turn off notifications'] = await cost(made, says('/notifications/off', { endpoint: device.endpoint }));
  globalThis.fetch = offline;
  // What he has read (pages/read.ts): his marks, each answered with every part it changed.
  spent['page: a home from a push’s own link'] = await cost(made, see('/p/p_3?via=push'));
  spent['tap: Mark as unread'] = await cost(made, tap('/p/p_3/read', { to: 'unread', back: '/?p=p_3', home: 'p_3' }));
  spent['tap: Mark as read, a swipe on its row'] = await cost(made, tap('/p/p_3/read', { to: 'read', back: '/', home: 'p_3' }));
  spent['tap: Mark as unread, without script'] = await cost(made, tap('/p/p_3/read', { to: 'unread', back: '/?p=p_3', home: 'p_3' }, false), [303]);
  spent['tap: Mark all read'] = await cost(made, tap('/read-all', { through: String(Date.now()), back: '/' }));
  spent['tap: Mark all read, without script'] = await cost(made, tap('/read-all', { through: String(Date.now()), back: '/' }, false), [303]);

  for (const kind of ['meta', 'hunts', 'listings', 'properties', 'skipped', 'mail', 'candidates']) {
    spent['run: a read of the state'] = Math.max(spent['run: a read of the state'] ?? 0, await cost(made, () => get(env, `/api/state?kind=${kind}`)));
  }
  spent['run: a read of one home'] = await cost(made, () => get(env, `/api/state?kind=home&id=p_0&hunt=${OWNER_HUNT}`));
  spent['run: a read of his clicks'] = await cost(made, () => get(env, '/api/actions?after=0'));
  spent['run: a batch of four merges'] = await cost(made, () => post(env, '/api/ingest', { run: { id: 'r_2', kind: 'mac', started: T0 + 120_000, finished: T0 + 130_000 },
    merges: [{ from: 'p_8', into: 'p_9' }, { from: 'p_10', into: 'p_11' }, { from: 'p_6', into: 'p_7' }, { from: 'p_4', into: 'p_5' }] }));
  ntfyInbox();      // the seeded run is old, so the job also raises its alarm and sends it: its costliest hour
  made.calls();
  await cron(env, Date.now());
  spent['the hourly job'] = made.calls();

  // A flat of six homes at one address, with the 15 pairs the rules raised between them, answered
  // from the address (pages/address.ts): four pairs a step, which his page sends one after another;
  // without script, each tap sends one and the page comes back with the next. Every step of One
  // flat, with script and without, and of Not the same, and every page in between.
  const most = (what: string, calls: number) => { spent[what] = Math.max(spent[what] ?? 0, calls); };
  const flatAt = async (n: number, number: string) => {
    const at = Array.from({ length: 6 }, (_, k) => 100 + n * 10 + k);
    const res = await post(env, '/api/ingest', { run: { id: `r_f${n}`, kind: 'normal', started: T0 + 200_000 + n * 1000, finished: T0 + 200_500 + n * 1000 },
      properties: at.map((i, k) => ({ ...home(i), postcode: '2800', street: 'Flatstraat', number, box: String(k + 1), price: 410000 })), listings: at.map(listing),
      candidates: at.flatMap((a, k) => at.slice(k + 1).map((b) => ({ a: `p_${a}`, b: `p_${b}`, reason: 'same building', evidence: null }))) });
    assert.equal(res.status, 200);
    return addressPath(buildingOf(addressKey('2800', ...addressParts('Flatstraat', number, '1'))!))!;
  };
  const formIn = (page: string, step: boolean, answer?: string): URLSearchParams | null => {
    const form = (step ? /<form class="one"[^>]* data-step>([\s\S]*?)<\/form>/ : /<form class="one"[^>]*>([\s\S]*?)<\/form>/).exec(page)?.[1];
    if (!form) return null;
    const body = new URLSearchParams();
    for (const m of form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) body.append(m[1]!, m[2]!.replace(/&amp;/g, '&'));
    body.set('answer', answer ?? /<button class="btn" name="answer" value="([a-z]+)">/.exec(form)![1]!);
    body.set('tap', tapId());
    return body;
  };
  for (const [n, number, answer, live] of [[1, '7', 'same', true], [2, '8', 'same', false], [3, '9', 'different', true]] as Array<[number, string, string, boolean]>) {
    const path = await flatAt(n, number);
    made.calls();
    let page = await (await browse(env, path, { headers: { cookie } })).text();
    most('page: an address, a flat of six homes', made.calls());
    let body = formIn(page, false, answer);
    assert.equal(body?.getAll('pair').length, 15, `${path}: one flat, 15 pairs`);
    let steps = 0;
    for (; body; steps++) {
      made.calls();
      const res = await browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie, 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
      assert.equal(res.status, live ? 200 : 303, (await res.clone().text()).slice(0, 200));
      most(`tap: ${answer === 'same' ? 'One flat' : 'Not the same'}, six homes and 15 pairs: each step${live ? '' : ', without script'}`, made.calls());
      if (live) page = await res.text();
      else {
        page = await (await browse(env, res.headers.get('location')!, { headers: { cookie } })).text();
        most('page: an address, an answer partway, without script', made.calls());
      }
      body = formIn(page, true);
    }
    assert.equal(steps, 4, `${path}: four steps of at most four pairs`);
  }

  // The preview: the network's count and one statement of properties, nothing else.
  assert.ok(spent['page: a home\'s link, not signed in: its preview']! <= 2, `a home's preview made ${spent['page: a home\'s link, not signed in: its preview']} calls`);
  // Every hunt's marks are read together (store.ts huntsMarks), at most three calls,
  // each the page's own. Today, the first view after the run: held at 17. Each step of
  // an address's answer: held at 19.
  assert.ok(spent['page: Opportunities']! <= 17, `Today made ${spent['page: Opportunities']} calls`);
  // A home's extras ask its hunt's search with their other reads (pages/property.ts extrasFor),
  // so a page that draws a home makes no call for it: held as measured.
  for (const [what, most] of [['page: a home', 7], ['page: a home opened in place', 7], ['page: a home he has not answered', 7],
    ['page: Teach it your taste', 8], ['tap: an answer (home 1)', 11]] as const) {
    assert.ok(spent[what]! <= most, `${what}: ${spent[what]} calls, held at ${most}`);
  }
  for (const what of ['tap: One flat, six homes and 15 pairs: each step', 'tap: Not the same, six homes and 15 pairs: each step']) {
    assert.ok(spent[what]! <= 19, `${what}: ${spent[what]} calls`);
  }
  const table = Object.entries(spent).sort((a, b) => b[1] - a[1]);
  if (process.env.SHOW_BUDGET) console.log(table.map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  const over = table.filter(([what, calls]) => calls > (/^(page|tap|save):/.test(what) ? HIS + GATE : BUDGET));
  assert.deepEqual(over, [], `over ${HIS} calls of its own (and the gate's ${GATE}) for a page or a tap, or ${BUDGET} for the run or the hourly job (the limit is ${LIMIT}): ask for things together`);
  assert.ok(HIS + GATE <= BUDGET && BUDGET < LIMIT);
});

test('no page about pairs asks the database once a pair: it costs the same with eleven pairs as with three', async () => {
  const { made, cookie } = await filled();
  const { env } = made;
  const see = (path: string, extra: Record<string, string> = {}) => () => browse(env, path, { redirect: 'manual', headers: { cookie, ...extra } });
  let n = 0;
  const later = (id: number) => () => {
    const body = new FormData();
    for (const [k, v] of Object.entries({ answer: 'later', pair: String(id), tap: `g-${String(++n).padStart(8, '0')}` })) body.append(k, v);
    return browse(env, `/same/${id}`, { method: 'POST', redirect: 'manual', body, headers: { cookie, 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  };
  const pairOf = (i: number) => Number((made.raw.prepare('SELECT id FROM match_candidates WHERE a = ? AND b = ?').get('p_0', `p_${i}`) as { id: number }).id);
  /** Pairs of p_0 with each of these homes: the first `wait` are left waiting, the rest he is not sure of. */
  const add = async (run: number, homes: number[], wait: number) => {
    assert.equal((await post(env, '/api/ingest', { run: { id: `r_g${run}`, kind: 'normal', started: T0 + run * 70_000, finished: T0 + run * 70_000 + 1000 },
      candidates: homes.map((i) => ({ a: 'p_0', b: `p_${i}`, reason: 'same place', evidence: { distance_m: i } })) })).status, 200);
    for (const i of homes.slice(wait)) assert.equal((await later(pairOf(i))()).status, 200);
  };
  const measure = async () => {
    const spent: Record<string, number> = {};
    const pages = [['Opportunities', '/', {}], ['a home in every pair', '/p/p_0', {}], ['that home, opened in place', '/?p=p_0', { 'x-live': '1' }],
      ['the first pair that waits', '/same', {}], ['a pair he was not sure of', `/same/${pairOf(13)}`, {}], ['his answers', '/same/answers', {}], ['Settings', '/settings', {}],
    ] as Array<[string, string, Record<string, string>]>;
    // Each page once first: what it keeps once per change (lib/cache.ts) is worked out then, and
    // each page below is measured as every page after the first is. The first look after a
    // write costs more, and stays under the ceiling too (the test above).
    for (const [, path, extra] of pages) await see(path, extra)();
    for (const [name, path, extra] of pages) spent[name] = await cost(made, see(path, extra));
    spent['a tap: not sure, again'] = await cost(made, later(pairOf(13)));
    return spent;
  };
  await add(2, [12, 13, 14], 1);                       // one waits, two he is not sure of
  await see('/')();                                    // the first look at Opportunities also notes that he looked: not what is measured
  const few = await measure();
  await add(3, [15, 16, 17, 18, 19, 20, 21, 22], 2);   // eleven pairs: three wait, eight he is not sure of
  assert.equal(Number((made.raw.prepare('SELECT COUNT(*) AS n FROM match_candidates WHERE later_at IS NOT NULL').get() as { n: number }).n), 8);
  assert.deepEqual(await measure(), few);
});

// What the test above does not count: a home deep in a tree of joins and in
// many pairs, a tap that has to read again because the run or another tab came between, and one
// batch of the run with everything in it. Counted here on the same ceilings.
test('the costly corners of Same home? stay under the same ceilings: a deep tree, a tap that reads again, a batch with everything in it', async () => {
  ntfyInbox();
  const spent: Record<string, number> = {};
  const HOUR = 3_600_000;
  const run = (n: number) => ({ id: `r_c${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
  const place = (id: string, over: object = {}) => ({ id, postcode: '2801', street: 'Voorbeeldsesteenweg', number: null, box: null, lat: 50.9966, lon: 4.4487,
    type: 'apartment', bedrooms: 2, living_m2: 98, price: 463000, status: 'for_sale', ...over });
  const adOf = (key: string, property_id: string, data: object = {}, over: object = {}) => {
    const [source, source_id] = key.split(':') as [string, string];
    return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data, hash: `h-${key}`, row_hash: 'r', price: 463000, status: 'for_sale', missed_runs: 0, gone: false, ...over };
  };
  const portal = ['site-a', 'site-e', 'site-b', 'site-c', 'site-f', 'site-d'];
  const seeded = async (made: Made, ids: string[], pairs: Array<[string, string]>, over: Record<string, object> = {}) => {
    const sent = async (body: unknown) => { const res = await post(made.env, '/api/ingest', body); assert.equal(res.status, 200, await res.clone().text()); };
    await sent({ run: run(1), properties: ids.map((x, i) => place(`p_${x}`, { lat: 50.9966 + i / 100000, ...(over[x] ?? {}) })), listings: ids.map((x, i) => adOf(`${portal[i]}:${x}`, `p_${x}`)) });
    if (pairs.length) await sent({ run: run(2), candidates: pairs.map(([a, b]) => ({ a: `p_${a}`, b: `p_${b}`, reason: 'same place', evidence: { distance_m: 10 } })) });
    return sent;
  };
  let n = 0;
  const tapOn = (made: Made, cookie: string) => (path: string, fields: Record<string, string>, live = true) => () => {
    const body = new FormData();
    for (const [k, v] of Object.entries({ tap: `c-${String(++n).padStart(8, '0')}`, ...fields })) body.append(k, v);
    return browse(made.env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie, 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
  };
  const pairOf = (made: Made, a: string, b: string) => Number((made.raw.prepare('SELECT id FROM match_candidates WHERE a = ? AND b = ?').get(...[a, b].sort()) as { id: number }).id);
  const lastClick = (made: Made) => String((made.raw.prepare(`SELECT MAX(id) AS id FROM actions`).get() as { id: number }).id);
  /** A tap that another request comes between: what the tap itself cost, without the other request. */
  const raced = async (made: Made, other: () => Promise<unknown>, what: () => Promise<Response>): Promise<number> => {
    let first = 0;
    made.between(/INSERT INTO taps/, async () => { first = made.calls(); await other(); made.calls(); });
    made.calls();
    const res = await what();
    assert.equal(res.status, 200, await res.clone().text());
    return first + made.calls();
  };

  { // The run merges a third home into one side while he says Same home: no ad of the pair moved, so his tap joins all three.
    const made = testDb();
    const sent = await seeded(made, ['a', 'b', 'c'], [['a', 'b']]);
    const tap = tapOn(made, await session(made.env));
    const pair = pairOf(made, 'p_a', 'p_b');
    spent['tap: Same home, while the run merged a third home into one side'] = await raced(made, () => sent({ run: run(4), merges: [{ from: 'p_c', into: 'p_b', rule: 'address' }] }),
      tap(`/same/${pair}`, { answer: 'same', pair: String(pair) }));
    assert.equal((made.raw.prepare(`SELECT decided FROM match_candidates WHERE id = ?`).get(pair) as { decided: string }).decided, 'same');
  }
  { // Another tab says Same home while he says Two homes: read again, his later answer takes that join apart.
    const made = testDb();
    await seeded(made, ['a', 'b'], [['a', 'b']]);
    const tap = tapOn(made, await session(made.env));
    const pair = pairOf(made, 'p_a', 'p_b');
    spent['tap: Two homes, read again after another tab said Same home'] = await raced(made, tap(`/same/${pair}`, { answer: 'same', pair: String(pair) }),
      tap(`/same/${pair}`, { answer: 'different', pair: String(pair) }));
    assert.equal((made.raw.prepare(`SELECT decided FROM match_candidates WHERE id = ?`).get(pair) as { decided: string }).decided, 'different');
  }

  // One home of six ads through five joins, one of which lent it its address, in twelve pairs: eight he was not sure of.
  const made = testDb();
  const { env } = made;
  const sent = await seeded(made, ['a', 'b', 'c', 'd', 'e', 'f'], [], { b: { street: 'Voorbeeldsesteenweg', number: '425', box: '0101' } });
  const cookie = await session(env);
  const tap = tapOn(made, cookie);
  const see = (path: string, extra: Record<string, string> = {}) => () => browse(env, path, { redirect: 'manual', headers: { cookie, ...extra } });
  await sent({ run: run(2), properties: Array.from({ length: 12 }, (_, i) => place(`p_x${i}`, { lat: 51.0365 + i / 1000 })), listings: Array.from({ length: 12 }, (_, i) => adOf(`site-a:x${i}`, `p_x${i}`)) });
  for (const [i, [from, into]] of ([['b', 'a'], ['a', 'c'], ['c', 'd'], ['d', 'e'], ['e', 'f']] as Array<[string, string]>).entries()) {
    await sent({ run: run(3 + i), merges: [{ from: `p_${from}`, into: `p_${into}`, rule: 'address' }] });
  }
  await sent({ run: run(8), candidates: Array.from({ length: 12 }, (_, i) => ({ a: 'p_f', b: `p_x${i}`, reason: 'same place' })) });
  for (let i = 0; i < 8; i++) { const id = pairOf(made, 'p_f', `p_x${i}`); assert.equal((await tap(`/same/${id}`, { answer: 'later', pair: String(id) })()).status, 200); }
  spent['page: a home of six ads through five joins, in twelve pairs'] = await cost(made, see('/p/p_f'));
  spent['page: that home, opened in place'] = await cost(made, see('/?p=p_f', { 'x-live': '1' }));
  spent['tap: Not this home, five joins deep, an address given back, eight pairs printed again'] = await cost(made, tap('/p/p_f/separate', { listing: 'site-e:b', home: 'p_f' }));
  assert.equal((made.raw.prepare(`SELECT property_id FROM listings WHERE key = 'site-e:b'`).get() as { property_id: string }).property_id, 'p_b');
  spent['tap: Undo of that Not this home'] = await cost(made, tap(`/same/${pairOf(made, 'p_a', 'p_b')}`, { answer: 'undo', undoes: lastClick(made), from: 'home', home: 'p_f' }));
  assert.equal((made.raw.prepare(`SELECT property_id FROM listings WHERE key = 'site-e:b'`).get() as { property_id: string }).property_id, 'p_f');
  made.calls();
  const moved = await tap('/p/p_f/separate', { listing: 'site-a:a', home: 'p_f' }, false)();
  assert.equal(moved.status, 303);
  spent['tap: Not this home in that home, without script'] = made.calls();
  spent['page: the home that tap lands on'] = await cost(made, see(moved.headers.get('location')!.split('#')[0]!));
  spent['page: a home told that an ad is not part of it'] = await cost(made, see(`/p/p_f?said=out&ad=${encodeURIComponent('site-a:a')}&t=${Date.now()}`));
  spent['page: a home that was merged away'] = await cost(made, see('/p/p_e'), [303]);
  spent['tap: an answer for a pair that is not there'] = await cost(made, tap('/same/99999', { answer: 'same', pair: '99999' }), [404]);
  const nine = pairOf(made, 'p_f', 'p_x9');
  assert.equal((await tap(`/same/${nine}`, { answer: 'different', pair: String(nine), tap: 'c-again-00001' })()).status, 200);
  spent['tap: the same tap a second time'] = await cost(made, tap(`/same/${nine}`, { answer: 'different', pair: String(nine), tap: 'c-again-00001' }));
  const ten = pairOf(made, 'p_f', 'p_x10');
  spent['tap: Two homes that states a second home at the address'] = await cost(made, tap(`/same/${ten}`, { answer: 'different', pair: String(ten) }));

  // The run: one batch with everything in it, among homes his answers are about.
  const HASH = '44136fa355b3678a1146ad16f7e8649e';
  made.calls();
  const big = await post(env, '/api/ingest', { run: run(20),
    merges: [{ from: 'p_x0', into: 'p_x1', rule: 'address' }, { from: 'p_x2', into: 'p_x3', rule: 'address' }, { from: 'p_x4', into: 'p_x5', rule: 'address' }, { from: 'p_x6', into: 'p_x7', rule: 'address' }],
    properties: [1, 3, 5, 7, 8, 9, 10, 11].map((i) => place(`p_x${i}`, { lat: 51.0365 + i / 1000, price: 400000 + i })).concat([place('p_f'), place('p_n1', { lat: 51.1365 }), place('p_n2', { lat: 51.2365 }), place('p_n3', { lat: 51.3365 })]),
    listings: [1, 3, 5, 7, 8, 9].map((i) => adOf(`site-a:x${i}`, `p_x${i}`, { photos: ['https://img.test/new.jpg'] }, { price: 1 }))
      .concat([adOf('site-a:x10', 'p_x11'), adOf('site-a:x11', 'p_x9'), adOf('site-a:x8b', 'p_n1'), adOf('site-a:n2', 'p_n2'), adOf('site-a:n3', 'p_n3'), adOf('site-a:n4', 'p_n3')]),
    candidates: [8, 11].map((i) => ({ a: 'p_f', b: `p_x${i}`, reason: 'same place', evidence: { distance_m: i } }))
      .concat([{ a: 'p_n1', b: 'p_n2', reason: 'same place', evidence: { distance_m: 1 } }, { a: 'p_n2', b: 'p_n3', reason: 'same place', evidence: { distance_m: 2 } },
        { a: 'p_x9', b: 'p_x11', reason: 'same place', evidence: { distance_m: 3 } }, { a: 'p_x8', b: 'p_x9', reason: 'same place', evidence: { distance_m: 4 } }]),
    inputs: [{ hash: HASH, json: '{}' }],
    verdicts: ['p_f', 'p_x1', 'p_x3', 'p_x5', 'p_n1', 'p_n2'].map((id) => verdict({ property_id: id, input_hash: HASH, tier: 'opportunity', score: 80, why: 'near' })),
    events: [1, 3, 5].map((i) => ({ property_id: `p_x${i}`, listing_key: `site-a:x${i}`, at: T0 + 20 * HOUR, kind: 'price', old: '2', new: '1' })) });
  spent['run: one batch of four merges, twelve homes, twelve ads, six pairs, six verdicts and events'] = made.calls();
  assert.equal(big.status, 200, await big.clone().text());
  // A merge of two homes he called two homes: held, and answered with a yes.
  const eleven = pairOf(made, 'p_f', 'p_x11');
  assert.equal((await tap(`/same/${eleven}`, { answer: 'different', pair: String(eleven) })()).status, 200);
  made.calls();
  const held = await post(env, '/api/ingest', { run: run(21), merges: [{ from: 'p_x11', into: 'p_f', rule: 'address' }] });
  spent['run: a merge his answer holds'] = made.calls();
  assert.deepEqual([held.status, ((await held.clone().json()) as { held: unknown[] }).held.length], [200, 1]);
  // A batch that loses a race to his tap: refused whole, to be sent again.
  const eight = pairOf(made, 'p_f', 'p_x8');
  let first = 0;
  made.between(/INSERT INTO joins/, async () => { first = made.calls(); assert.equal((await tap(`/same/${eight}`, { answer: 'different', pair: String(eight) })()).status, 200); made.calls(); });
  made.calls();
  const lost = await post(env, '/api/ingest', { run: run(22), merges: [{ from: 'p_x8', into: 'p_f', rule: 'address' }] });
  spent['run: a batch that lost to his tap and is to be sent again'] = first + made.calls();
  assert.deepEqual([lost.status, ((await lost.clone().json()) as { again: boolean }).again], [409, true]);
  spent['run: the pairs as it reads them'] = await cost(made, () => get(env, '/api/state?kind=candidates'));

  const table = Object.entries(spent).sort((a, b) => b[1] - a[1]);
  if (process.env.SHOW_BUDGET) console.log(table.map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  const over = table.filter(([what, calls]) => calls > (/^(page|tap|save):/.test(what) ? HIS + GATE : BUDGET));
  assert.deepEqual(over, [], `over ${HIS} calls of its own (and the gate's ${GATE}) for a page or a tap, or ${BUDGET} for the run (the limit is ${LIMIT})`);
});

// What the sender may spend: a request may make 50 subrequests, the database's calls (a
// batch is one) and the network's fetches together, so each pass is given its room by its caller (push.ts
// ROOM, CRON_ROOM, INGEST_ROOM) and starts no message that would not fit; what is left waits for the next
// pass. Every number below counts both: the calls, and a fetch for each push to a device or to ntfy.
const SPARE = 8;

/** The network as the Worker reaches it: ntfy (the inbox ntfyInbox keeps), and every device answering its
 *  push with `status`: 201, taken; 403, refused for good (as after a change of the site's key), when the
 *  owner's go by ntfy in the same pass and anyone else's are dropped. Counts each fetch. */
function network(status = 201): { send: typeof fetch; fetches: () => number } {
  let n = 0;
  const ntfy = globalThis.fetch;   // ntfyInbox's, as it stands now
  const send = (async (url: unknown, init?: RequestInit) => {
    n += 1;
    return String(url) === 'https://ntfy.sh/topic' ? ntfy(String(url), init) : new Response(null, { status });
  }) as typeof fetch;
  return { send, fetches: () => { const k = n; n = 0; return k; } };
}

/** Mom & Dad's hunt, taught: Mom and Dad in it for themselves, Lisa helping with its pushes off, and a home
 *  worth telling them (p_1, a final opportunity of their hunt) claimed for it, so that it is owed to Mom and
 *  to Dad and not to Lisa (store.ts REACH): with the owner's homes, three people to tell in two hunts. The
 *  owner and each of them with two devices, proven; the site's key set. */
async function threeToTell(made: Made): Promise<void> {
  const { env, raw } = made;
  (env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedPerson(raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [LISA, false, 3]] });
  raw.prepare(`UPDATE members SET pushes_on = 0 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, LISA);
  raw.prepare(`UPDATE hunts SET calibrated_at = 1 WHERE id = ?`).run(MOMS);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES ('p_1:r_1:final:moms', ?, 'p_1', 'r_1', ?, 'final', 'opportunity', 80, 'theirs', ?, 'jv', 'test')`).run(MOMS, T0, INPUT.hash);
  for (const person of [OWNER, MOM, DAD, LISA]) {
    for (const k of [1, 2]) {
      const d = await testDevice(`https://web.push.apple.com/${person}-${k}-token`);
      raw.prepare(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at, proven_at, person_id) VALUES (?, ?, ?, 'iPhone', ?, ?, ?)`)
        .run(d.endpoint, d.p256dh, d.auth, T0, T0, person);
    }
  }
  await claimPushes(env, [{ hunt: MOMS, kind: 'opportunity', key: 'p_1', title: 'Opportunity: theirs', message: 'theirs', click: null }], T0);
}

const DAY_AT = Date.UTC(2031, 0, 15, 12, 0);       // 13:00 in Brussels, years after the one run
const NIGHT_AT = Date.UTC(2031, 0, 15, 2, 0);      // 03:00: the same hour's work, and no pass
const DAWN_AT = Date.UTC(2031, 0, 15, 7, 0);       // 08:00: the morning

// The hourly job's calls grow with the alarms it has to send (and with the sources it checks: five
// here). The homes are not counted one by one: those it claims are one call however many, and each
// group due is held with the rest in one call and settled in one more (push.ts sendDue). Every hour
// here comes years after the one run, so both alarms for silence are raised, and so does Site E: no alert mail read
// since. The last is the costliest hour there is: every source broken as well, homes to claim and
// homes waiting, and a home whose address is still to tidy. Each hour is measured twice, on databases
// built alike: by day, everything, calls and fetches together; and at night, when the pass sends
// nothing and reads nothing, what the job takes outside its pass. CRON_ROOM is ROOM less the most of
// that, so no hour passes ROOM, 8 under the limit: one call too many fails the job half-way, and a push
// that went out but was not marked sent goes again an hour later.
test('the hourly job stays well under the 50 calls and fetches a request may make, however much waits', async () => {
  const outside: number[] = [];
  const counted: Array<[string, { day: number; outside: number }, { day: number; outside: number }]> = [];
  for (const [name, fresh, waiting, measured, worst, refusing] of [
    // Measured, since every fault of a source or a run is claimed in one call: by day three alarms by app, two devices each, each counted with
    // the fetch ntfy may take, then the oldest group that fits after them; the rest wait for the next pass, which
    // an hour with no alarm tells (the test after this one). The claims are their read and one batch; before them, the
    // push line's read and, as here, the batch that keeps the pool it counted (push-line.ts).
    ['8 new opportunities', 8, 0, { day: 34, outside: 18 }],
    ['13 pushes already waiting', 0, 13, { day: 33, outside: 17 }],
    ['20 new opportunities and 20 pushes already waiting', 20, 20, { day: 34, outside: 18 }],
    ['20 of each, every alarm, and an address to tidy', 20, 20, { day: 33, outside: 20 }, true],
    // Every device refusing for good, so that each of the owner's alarms goes by ntfy
    // too in the same pass, a fetch more, and everyone else's group is dropped.
    ['the costliest hour, every device refusing its pushes for good', 20, 20, { day: 36, outside: 20 }, true, true],
  ] as Array<[string, number, number, { day: number; outside: number }, boolean?, boolean?]>) {
    const hour = async (at: number) => {
      const { made } = await filled(fresh + waiting, () => 'opportunity', (i) => 80 + (i % 19));   // each pushed: over the floor
      const { env, raw } = made;
      raw.exec(`UPDATE hunts SET calibrated_at = 1 WHERE id = '${OWNER_HUNT}'`);   // his taste taught: the push gate
      if (at === NIGHT_AT) delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // his night, as live
      if (worst) {
        raw.exec(`UPDATE properties SET identity_version = NULL WHERE id = 'p_0'`);
        for (let r = 0; r < 4; r++) {   // four finished runs, five hours apart, in which every source was blocked
          raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(`r_b${r}`, T0 + (r + 1) * 5 * 3_600_000, T0 + (r + 1) * 5 * 3_600_000 + 60_000);
          for (const s of sources) raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome, detail) VALUES (?, ?, 3, 0, 0, 3, 'blocked', '')`).run(`r_b${r}`, s);
        }
      }
      for (let i = 0; i < waiting; i++) claimed(raw, { key: `p_${i}`, at: T0 + i });   // claimed while ntfy was down, with the owner's delivery
      await threeToTell(made);
      const inbox = ntfyInbox();
      const net = network(refusing ? 403 : 201);
      made.calls();
      const res = await cron(env, at, net.send);
      return { made, res, inbox, calls: made.calls(), fetches: net.fetches() };
    };
    const day = await hour(DAY_AT);
    const night = await hour(NIGHT_AT);
    const spent = day.calls + day.fetches;
    if (process.env.SHOW_BUDGET) console.log(`${String(spent).padStart(4)}  the hourly job: ${name} (${day.calls} calls, ${day.fetches} fetches; ${night.calls} outside its pass; sent ${day.res.sent})`);
    if (worst) assert.deepEqual([day.res.silence, day.res.collect, day.res.sources.length, day.res.tidy], ['alarmed', 'alarmed', sources.length, 'ok'], `${name}: every alarm fired`);
    assert.equal(night.res.sent + night.res.failed + night.fetches, 0, `${name}: at night the pass sends nothing`);
    assert.ok(spent <= LIMIT - SPARE, `${name}: ${spent} calls and fetches leave less than ${SPARE} to spare under ${LIMIT}`);
    counted.push([name, { day: spent, outside: night.calls }, measured]);
    outside.push(night.calls);
    const { raw } = day.made;
    const sent = raw.prepare(`SELECT person_id, kind, title, items, via FROM sends ORDER BY at, id`).all() as Array<{ person_id: string; kind: string; title: string; items: number; via: string }>;
    assert.equal(day.res.sent, sent.length, name);
    assert.deepEqual(day.inbox.length, refusing ? sent.length : 0, `${name}: ${refusing ? 'the owner\'s by ntfy, every device having refused them' : 'every message by the app: each reader has devices'}`);
    assert.ok(sent.every((m) => m.via === (refusing ? 'ntfy' : 'app') && (!refusing || m.person_id === OWNER)), `${name}: which way each went`);
    const alarms = sent.filter((m) => m.kind !== 'opportunity');
    const told = sent.filter((m) => m.kind === 'opportunity');
    assert.ok(alarms.length <= CRON_MOST, `${name}: ${alarms.length} alarms sent in one run`);
    assert.ok(told.length <= MOST_TOLD, `${name}: ${told.length} groups told in one run`);
    assert.ok(day.fetches - day.inbox.length <= MOST_PUSHED, `${name}: ${day.fetches - day.inbox.length} web pushes`);
    assert.ok(fresh + waiting <= MOST_HOMES);
    // Each group is told whole, in one push, or waits whole for the next pass: the oldest claims first. Lisa,
    // with that hunt's pushes off, is owed nothing.
    const homes = (person: string) => (person === OWNER ? fresh + waiting : 1);
    const left = (raw.prepare(`SELECT person_id AS person, COUNT(*) AS n FROM deliveries GROUP BY person_id`).all() as Array<{ person: string; n: number }>).map((r) => ({ ...r }));
    assert.deepEqual([...told.map((m) => m.person_id), ...left.map((r) => r.person)].sort(), [OWNER, MOM, DAD].sort(), `${name}: each group told once, or waiting`);
    for (const m of told) assert.equal(m.items, homes(m.person_id), `${name}: one push tells ${m.person_id} of every home owed`);
    for (const r of left) assert.equal(r.n, homes(r.person), `${name}: ${r.person}'s homes wait whole`);
  }
  for (const [name, got, measured] of counted) assert.deepEqual(got, measured, `${name}: the measured counts`);
  assert.equal(CRON_ROOM, ROOM - Math.max(...outside), `CRON_ROOM is ROOM less the most the hourly job takes outside its pass (${outside.join(', ')})`);
});

// The hour after: every alarm said once in the hour before, so the pass is the groups'
// alone. Over the two hours each of the three is told once, whichever hour has room for it; with every device refusing
// for good, the owner's by ntfy, and Mom's and Dad's dropped, since nobody may get them now. Measured: the hour
// after, 24 calls and fetches by app and 25 refusing.
test('an hour with no alarm due tells every group: by app, or with every device refusing, the owner\'s by ntfy', async () => {
  for (const [refusing, measured] of [[false, 24], [true, 25]] as const) {
    const { made } = await filled(8, () => 'opportunity', (i) => 80 + (i % 19));
    const { env, raw } = made;
    raw.exec(`UPDATE hunts SET calibrated_at = 1 WHERE id = '${OWNER_HUNT}'`);
    await threeToTell(made);
    // A note more to say, so that the hour's alarms leave no room for every group: with the three it has of its own there is.
    for (const key of ['a']) raw.prepare(`INSERT INTO pushes (kind, key, at, title, message) VALUES ('note', ?, ?, 'A note', 'text')`).run(key, T0);
    const inbox = ntfyInbox();
    const net = network(refusing ? 403 : 201);
    await cron(env, DAY_AT, net.send);   // the alarms of the hour, each said once, and the oldest group that fits after them
    const before = (raw.prepare(`SELECT COUNT(*) AS n FROM sends`).get() as { n: number }).n;
    made.calls();
    net.fetches();
    const res = await cron(env, DAY_AT + 3_600_000, net.send);
    const spent = made.calls() + net.fetches();
    const name = refusing ? 'every device refusing' : 'by app';
    if (process.env.SHOW_BUDGET) console.log(`${String(spent).padStart(4)}  the hourly job, the hour after its alarms: ${name}`);
    const all = raw.prepare(`SELECT person_id, kind, items, via FROM sends ORDER BY at, id`).all() as Array<{ person_id: string; kind: string; items: number; via: string }>;
    const after = all.slice(before);
    assert.ok(after.every((m) => m.kind === 'opportunity'), `${name}: no alarm is due`);
    assert.ok(after.length > 0, `${name}: the hour after tells someone`);
    assert.equal(res.sent, after.length, name);
    const told = all.filter((m) => m.kind === 'opportunity').map((m) => [m.person_id, m.via, m.items]).sort();
    if (refusing) {
      assert.deepEqual(told, [[OWNER, 'ntfy', 8]], `${name}: the owner's by ntfy, every home in one push; Mom's and Dad's dropped`);
      assert.equal(inbox.filter((m) => m.title === '8 new opportunities').length, 1);
    } else {
      assert.deepEqual(told, [[DAD, 'app', 1], [MOM, 'app', 1], [OWNER, 'app', 8]].sort() as never, `${name}: each told once`);
      assert.equal(inbox.length, 0, `${name}: nothing by ntfy`);
    }
    assert.deepEqual(raw.prepare(`SELECT person_id FROM deliveries`).all(), [], `${name}: nothing owed is left: told, or dropped`);
    assert.ok(spent <= LIMIT - SPARE, `${name}: ${spent} calls and fetches`);
    assert.equal(spent, measured, `${name}: the measured count`);
  }
});

// A claim pass: its read, every taught hunt's homes at that hunt's floor in one statement, and one batch
// of the claims and their deliveries, which D1 counts as one query (its limits page), however many hunts are taught.
test('a claim pass is three calls however many hunts are taught: the line\'s read, its own, and one batch', async () => {
  const made = await twoHunts();
  const { env, raw } = made;
  raw.prepare(`UPDATE hunts SET calibrated_at = 1 WHERE id IN (?, ?)`).run(OWNER_HUNT, MOMS);
  made.calls();
  assert.equal(await claimOpportunities(env, T0 + 7_200_000), 0, 'nothing new in either hunt');
  assert.equal(made.calls(), 3, 'the first pass counts each hunt\'s homes, and keeps how many');
  assert.equal(await claimOpportunities(env, T0 + 7_200_000), 0);
  assert.equal(made.calls(), 2, 'with nothing to claim, the two reads alone');
  raw.prepare(`INSERT INTO properties (id, postcode, price, status, first_seen, last_seen) VALUES ('p_50', '2800', 400000, 'for_sale', ?1, ?1)`).run(T0);
  for (const hunt of [OWNER_HUNT, MOMS]) {
    raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                 VALUES (?, ?, 'p_50', 'r_1', ?, 'final', 'opportunity', 90, 'both', ?, 'jv', 'test')`).run(`p_50:${hunt}`, hunt, T0, INPUT.hash);
  }
  made.calls();
  assert.equal(await claimOpportunities(env, T0 + 7_200_000), 2, 'a claim in each hunt');
  assert.equal(made.calls(), 3);
});

test('the morning, with three people to tell in two hunts, stays within its room', async () => {
  const { made } = await filled(20, () => 'opportunity', (i) => 80 + (i % 19));
  const { env, raw } = made;
  for (let i = 0; i < 20; i++) claimed(raw, { key: `p_${i}`, at: T0 + i });   // what the night held, with the owner's delivery
  await threeToTell(made);
  const net = network();
  made.calls();
  const res = await morning(env, DAWN_AT, net.send);
  const [calls, fetches] = [made.calls(), net.fetches()];
  if (process.env.SHOW_BUDGET) console.log(`${String(calls + fetches).padStart(4)}  the morning, three to tell (${calls} calls, ${fetches} fetches; sent ${res.sent})`);
  assert.equal(res.sent, 3, 'each told');
  assert.ok(calls + fetches <= ROOM, `the morning: ${calls} calls and ${fetches} fetches`);
});

test('a batch of verdicts with two taught hunts, five alarms and three to tell stays within the limit, and its own work within BUDGET', async (t) => {
  const batch = async (at: number) => {
    const { made } = await filled(24, () => 'opportunity', (i) => 80 + (i % 19));
    const { env, raw } = made;
    raw.exec(`UPDATE hunts SET calibrated_at = 1 WHERE id = '${OWNER_HUNT}'`);
    await threeToTell(made);   // Mom & Dad's hunt taught too
    for (const key of ['site-a', 'site-b', 'site-c', 'site-d', 'site-e']) {
      raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, title, message, click) VALUES (?, 'source', ?, ?, ?, 'm', '/health')`).run(OWNER_HUNT, key, T0, `${ALARM}${key} needs a look`);
    }
    if (at === NIGHT_AT) delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;
    ntfyInbox();
    const net = network();
    t.mock.method(globalThis, 'fetch', net.send);   // the ingest sends by the global fetch
    t.mock.method(Date, 'now', () => at);
    made.calls();
    const res = await post(env, '/api/ingest', { run: { id: 'r_9', kind: 'normal', started: at - 60_000, finished: at }, inputs: [INPUT],
      verdicts: Array.from({ length: 20 }, (_, i) => verdict({ property_id: `p_${i}`, tier: 'opportunity', score: 85, why: 'judged again' })) });
    const [calls, fetches] = [made.calls(), net.fetches()];
    t.mock.restoreAll();
    assert.equal(res.status, 200, await res.text());
    return { calls, fetches };
  };
  const day = await batch(DAY_AT);
  const night = await batch(NIGHT_AT);
  if (process.env.SHOW_BUDGET) console.log(`${String(day.calls + day.fetches).padStart(4)}  run: a batch of verdicts, two taught hunts, five alarms and three to tell (${day.calls} calls, ${day.fetches} fetches; ${night.calls} its own)`);
  assert.ok(day.calls + day.fetches <= ROOM, `the batch: ${day.calls} calls and ${day.fetches} fetches`);
  assert.ok(night.calls <= BUDGET, `its own work: ${night.calls} calls`);
  assert.ok(day.calls + day.fetches - night.calls <= INGEST_ROOM, `its pass spent ${day.calls + day.fetches - night.calls}, its room ${INGEST_ROOM}`);
});

test('the owner\'s page of house hunts, and each of its writes, stay within a page\'s calls; a batch of the run that judges 8 hunts within its own', async () => {
  // His hunt and six more, someone in each for them; his seventh make is the eighth hunt.
  const { made, cookie } = await filled();
  const { env, raw } = made;
  for (let k = 1; k <= 6; k++) {
    seedPerson(raw, { id: `u_p${k}00000000`, email: `p${k}@example.com`, name: `P${k}` });
    seedHunt(raw, { id: `h_h${k}00000000`, name: `Hunt ${k}`, members: [[`u_p${k}00000000`, true, k]] });
  }
  const write = (fields: Record<string, string>) => () => browse(env, '/hunts', { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields),
    headers: { cookie, 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': '203.0.113.9' } });
  const spent: Record<string, number> = {};
  // The rail's numbers, kept as any page leaves them (lib/cache.ts): a first view after the data moved
  // works them out again, three calls more, on every page alike. Making a hunt keeps them.
  await browse(env, '/hunts', { headers: { cookie } });
  spent['tap: make a house hunt'] = await cost(made, write({ do: 'make', name: 'Lisa', role: 'help', password: 'pw' }), [303]);
  // He helps in the hunt he made: its marks, his Unread there (store.ts huntsMarks), are worked out on
  // the first page after, two calls more, once. The page is measured as it stands.
  spent['page: House hunts and people, 8 hunts, the first view in a new hunt'] = await cost(made, () => browse(env, '/hunts', { headers: { cookie } }));
  spent['page: House hunts and people, 8 hunts'] = await cost(made, () => browse(env, '/hunts', { headers: { cookie } }));
  // The switch, now that he is in two: who he is, and the hunt last chosen, written.
  spent['tap: switch to another house hunt'] = await cost(made, () => browse(env, '/switch', { method: 'POST', redirect: 'manual',
    body: new URLSearchParams({ hunt: (raw.prepare(`SELECT id FROM hunts WHERE name = 'Lisa'`).get() as { id: string }).id, back: '/all', where: 'tab' }),
    headers: { cookie, 'sec-fetch-site': 'same-origin' } }), [303]);
  spent['tap: add someone to a house hunt'] = await cost(made, write({ do: 'add', hunt: 'h_h100000000', email: 'mom@example.com', name: 'Mom', role: 'help', pushes: 'on', password: 'pw' }), [303]);
  spent['tap: change someone\'s address'] = await cost(made, write({ do: 'email', member: 'u_p100000000', email: 'p1b@example.com', password: 'pw' }), [303]);
  spent['tap: sign someone out everywhere'] = await cost(made, write({ do: 'sign-out', member: 'u_p200000000' }), [303]);
  spent['tap: take someone out of a house hunt'] = await cost(made, write({ do: 'leave', hunt: 'h_h300000000', member: 'u_p300000000' }), [303]);
  spent['tap: remove someone from the site'] = await cost(made, write({ do: 'remove', member: 'u_p400000000' }), [303]);
  spent['tap: a wrong password, refused'] = await cost(made, write({ do: 'make', name: 'Ann', role: 'help', password: 'not it' }), [400]);
  spent['tap: a ninth hunt, refused'] = await cost(made, write({ do: 'make', name: 'Ann', role: 'help', password: 'pw' }), [400]);
  // A batch of the run that names all 8 hunts and judges a home in each (about 12 calls, and two a hunt).
  const hunts = (raw.prepare(`SELECT id FROM hunts ORDER BY id`).all() as Array<{ id: string }>).map((h) => h.id);
  assert.equal(hunts.length, 8);
  raw.exec(`UPDATE hunts SET calibrated_at = 1`);   // every one taught, so each may claim: its pass within the same BUDGET
  spent['run: a batch that judges a home in each of 8 hunts'] = await cost(made, () => postAsIs(env, '/api/ingest', { contract: CONTRACT,
    run: { id: 'r_8', kind: 'normal', started: T0 + 9 * 3_600_000, finished: T0 + 9 * 3_600_000 + 60_000, hunts: hunts.map((hunt) => ({ hunt, judge_version: 'a1b2c3d4e5f6' })) },
    inputs: [INPUT], verdicts: hunts.map((hunt) => verdict({ property_id: 'p_0', stage: 'assess', tier: 'maybe', score: 50, hunt })) }));
  if (process.env.SHOW_BUDGET) console.log(Object.entries(spent).map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  assert.ok(spent['page: House hunts and people, 8 hunts']! <= 4, `/hunts made ${spent['page: House hunts and people, 8 hunts']} calls, the gate's among them`);
  assert.ok(spent['tap: switch to another house hunt']! <= 2, `the switch made ${spent['tap: switch to another house hunt']} calls, the gate's among them`);
  for (const [what, calls] of Object.entries(spent)) {
    assert.ok(calls <= (what.startsWith('run:') ? BUDGET : HIS + GATE), `${what}: ${calls} calls`);
  }
});

test('someone else\'s answer: the question, the take-back and the give-back stay within a tap\'s calls', async () => {
  // Mom and Dad in a hunt of their own, on the full database; Mom's "Worth a visit" on p_6.
  const { made } = await filled();
  const { env, raw } = made;
  const MOM = 'u_mom0000000', DAD = 'u_dad0000000', MOMS = 'h_mom0000000';
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2]] });
  const [mom, dad] = [await session(env, MOM), await session(env, DAD)];
  let n = 0;
  const tap = (cookie: string, path: string, fields: Record<string, string>, live = true) => () => {
    const body = new FormData();
    for (const [k, v] of Object.entries({ ...fields, hunt: MOMS, tap: `g-${String(++n).padStart(8, '0')}` })) body.append(k, v);
    return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie, 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
  };
  assert.equal((await tap(mom, '/p/p_6/react', { thumb: '1', home: 'p_6' })()).status, 200);
  const hers = String(raw.prepare(`SELECT at FROM reactions WHERE hunt_id = ? AND property_id = 'p_6'`).get(MOMS)!.at);
  const spent: Record<string, number> = {};
  spent['tap: someone else\'s answer, the question asked'] = await cost(made, tap(dad, '/p/p_6/react', { thumb: '0', home: 'p_6' }), [409]);
  spent['tap: someone else\'s answer, the question asked, without script'] = await cost(made, tap(dad, '/p/p_6/react', { thumb: '0', home: 'p_6' }, false), [303]);
  spent['tap: someone else\'s answer taken back'] = await cost(made, tap(dad, '/p/p_6/react', { thumb: '0', over: MOM, home: 'p_6' }));
  spent['tap: someone else\'s answer given back'] = await cost(made, tap(dad, '/p/p_6/giveback', { at: hers, home: 'p_6' }));
  made.calls();
  assert.equal((await tap(dad, '/p/p_6/giveback', { at: hers, home: 'p_6' })()).headers.get('x-stale'), '1');
  spent['tap: a give-back of what no longer stands'] = made.calls();
  spent['tap: made by someone else on this device, refused'] = await cost(made, tap(dad, '/p/p_6/react', { thumb: '-1', home: 'p_6', person: MOM }), [409]);
  if (process.env.SHOW_BUDGET) console.log(Object.entries(spent).map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  for (const [what, calls] of Object.entries(spent)) assert.ok(calls <= HIS + GATE, `${what}: ${calls} calls`);
});

test('the welcome costs Today and a home nothing, and OK is a tap', async () => {
  // Mom, added and not yet welcomed, in a hunt with the owner helping.
  const { made } = await filled();
  const { env, raw } = made;
  const MOM = 'u_mom0000000', MOMS = 'h_mom0000000';
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  const mom = await session(env, MOM);
  const see = (path: string) => () => browse(env, path, { redirect: 'manual', headers: { cookie: mom } });
  const ok = (live: boolean) => () => browse(env, '/welcome', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ back: '/', person: MOM }),
    headers: { cookie: mom, 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
  for (const path of ['/', '/p/p_6']) assert.equal((await see(path)()).status, 200);   // the kept numbers, as any page leaves them
  const spent: Record<string, number> = {};
  spent['page: Today, with the welcome'] = await cost(made, see('/'));
  spent['page: a home, with the welcome'] = await cost(made, see('/p/p_6'));
  spent['tap: OK on the welcome'] = await cost(made, ok(true), [204]);
  spent['tap: OK on the welcome, without script'] = await cost(made, ok(false), [303]);
  assert.equal(raw.prepare(`SELECT welcomed_at IS NOT NULL AS w FROM people WHERE id = ?`).get(MOM)!.w, 1);
  spent['page: Today, after it'] = await cost(made, see('/'));
  spent['page: a home, after it'] = await cost(made, see('/p/p_6'));
  if (process.env.SHOW_BUDGET) console.log(Object.entries(spent).map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  assert.equal(spent['page: Today, with the welcome'], spent['page: Today, after it'], 'the card reads nothing of its own');
  assert.equal(spent['page: a home, with the welcome'], spent['page: a home, after it'], 'the card reads nothing of its own');
  assert.ok(spent['tap: OK on the welcome']! <= GATE + 1, `OK: ${spent['tap: OK on the welcome']} calls`);
  for (const [what, calls] of Object.entries(spent)) assert.ok(calls <= HIS + GATE, `${what}: ${calls} calls`);
});

test('a home\'s page for someone in two hunts: no call more with its c, and one more without', async () => {
  // The owner's home page in their one hunt; then helping in Mom & Dad's too. With a c
  // that names one of their hunts, the panel's hunt is known before anything is read, and what each hunt
  // holds of the home is asked with the page's reads (pages/strip.ts huntsOfHome). Without one, it is
  // read first, to choose the panel's hunt (homeHunt): one call more.
  const { made, cookie } = await filled();
  const { env, raw } = made;
  const MOM = 'u_mom0000000', MOMS = 'h_mom0000000';
  const see = (path: string) => () => browse(env, path, { headers: { cookie } });
  await see('/p/p_0')();
  const spent: Record<string, number> = {};
  spent['page: a home, in one hunt'] = await cost(made, see('/p/p_0'));
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [OWNER, false, 2]] });
  await see('/p/p_0')();   // Mom & Dad's marks, worked out and kept
  spent['page: a home, in two hunts, its c on it'] = await cost(made, see(`/p/p_0?c=${OWNER_HUNT}`));
  spent['page: a home, in two hunts, a bare link'] = await cost(made, see('/p/p_0'));
  // Mom & Dad's panel, the owner's hunt shown: the other hunt's reads, the same in number.
  spent['page: a home, in two hunts, the other hunt\'s c'] = await cost(made, see(`/p/p_0?c=${MOMS}`));
  if (process.env.SHOW_BUDGET) console.log(Object.entries(spent).map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  assert.ok(spent['page: a home, in two hunts, its c on it']! <= spent['page: a home, in one hunt']!, `with its c: ${spent['page: a home, in two hunts, its c on it']} calls, ${spent['page: a home, in one hunt']} in one hunt`);
  assert.ok(spent['page: a home, in two hunts, a bare link']! <= spent['page: a home, in one hunt']! + 1, `a bare link: ${spent['page: a home, in two hunts, a bare link']} calls`);
  assert.ok(spent['page: a home, in two hunts, the other hunt\'s c']! <= spent['page: a home, in one hunt']!, `the other hunt's c: ${spent['page: a home, in two hunts, the other hunt\'s c']} calls`);
});

test('a tap\'s reply for someone in two hunts makes no call more', async () => {
  // The reply's panel names both sides from what each hunt holds of the home,
  // asked with the panel's other reads (pages/property.ts extrasFor).
  const { made, cookie } = await filled();
  const { env, raw } = made;
  const MOM = 'u_mom0000000', MOMS = 'h_mom0000000';
  const answer = (id: string) => () => browse(env, `/p/${id}/react`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ thumb: '1', home: id, hunt: OWNER_HUNT, was: '' }),
    headers: { cookie, 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  const spent: Record<string, number> = {};
  spent['tap: an answer, in one hunt'] = await cost(made, answer('p_4'));
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [OWNER, false, 2]] });
  spent['tap: an answer, in two hunts'] = await cost(made, answer('p_7'));
  // On Mom & Dad's panel, the owner's hunt shown.
  spent['tap: an answer, in two hunts, the other hunt'] = await cost(made, () => browse(env, '/p/p_12/react', { method: 'POST', redirect: 'manual',
    body: new URLSearchParams({ thumb: '1', home: 'p_12', hunt: MOMS, was: '' }), headers: { cookie, 'sec-fetch-site': 'same-origin', 'x-live': '1' } }));
  if (process.env.SHOW_BUDGET) console.log(Object.entries(spent).map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  assert.ok(spent['tap: an answer, in two hunts']! <= spent['tap: an answer, in one hunt']!, `${spent['tap: an answer, in two hunts']} calls, ${spent['tap: an answer, in one hunt']} in one hunt`);
  assert.ok(spent['tap: an answer, in two hunts, the other hunt']! <= spent['tap: an answer, in one hunt']!, `the other hunt: ${spent['tap: an answer, in two hunts, the other hunt']} calls`);
});

test('the switch page, with five hunts, stays within 6 calls', async () => {
  // Every hunt's marks, kept; their crews in one statement; the rail. A loop over the
  // hunts could not pass. The first view works each hunt's marks out, and keeps them.
  const made = await fiveHunts();
  const { env } = made;
  const cookie = await session(env, OWNER);
  const first = await cost(made, () => browse(env, '/switch?back=%2F', { headers: { cookie } }));
  const calls = await cost(made, () => browse(env, '/switch?back=%2F', { headers: { cookie } }));
  if (process.env.SHOW_BUDGET) console.log(`${String(first).padStart(4)}  page: Switch house hunt, 5 hunts, the first view\n${String(calls).padStart(4)}  page: Switch house hunt, 5 hunts`);
  assert.ok(calls <= 6, `/switch made ${calls} calls, the gate's among them`);
  assert.ok(first <= HIS + GATE, `/switch's first view made ${first} calls`);
});

test('a hunt\'s own settings and OK on a rename stay within their calls, and the card costs Today and Settings none', async () => {
  // /settings/hunt/<id> is the gate's call and the page's reads with the rail's; OK on the card is
  // the gate's call and its one write. Whom a rename is told to, and by whom, whoIs reads in its one statement.
  const made = await twoHunts();
  const { env, raw } = made;
  const cookie = await session(env, OWNER);
  const see = (path: string) => () => browse(env, path, { headers: { cookie } });
  const spent: Record<string, number> = {};
  await see(`/settings/hunt/${MOMS}`)();
  spent['page: a hunt\'s own settings'] = await cost(made, see(`/settings/hunt/${MOMS}`));
  const pages = ['/', '/settings'];
  for (const at of pages) {
    await see(`${at}?c=${MOMS}`)();
    spent[`page: ${at}, nothing to tell`] = await cost(made, see(`${at}?c=${MOMS}`));
  }
  // A write by hand is a change to everything here (lib/testdb.ts), so each page is seen once first: a rename moves no
  // version on the site (it has no trigger), and the card is drawn from what whoIs reads.
  raw.prepare(`UPDATE hunts SET name = 'M & D', renamed_by = ? WHERE id = ?`).run(MOM, MOMS);
  for (const at of pages) {
    await see(`${at}?c=${MOMS}`)();
    spent[`page: ${at}, a rename to tell`] = await cost(made, see(`${at}?c=${MOMS}`));
  }
  assert.match(await (await see(`/settings?c=${MOMS}`)()).text(), /Mom renamed this house hunt/, 'the card is there to tell');
  spent['tap: OK on a rename'] = await cost(made, () => browse(env, `/settings/hunt/${MOMS}/renamed`, { method: 'POST', redirect: 'manual',
    body: new URLSearchParams({ name: 'M & D', back: '/', hunt: MOMS }), headers: { cookie, 'sec-fetch-site': 'same-origin', 'x-live': '1' } }), [204]);
  if (process.env.SHOW_BUDGET) console.log(Object.entries(spent).map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  assert.ok(spent['page: a hunt\'s own settings']! <= 3, `a hunt's own settings made ${spent['page: a hunt\'s own settings']} calls, the gate's among them`);
  assert.ok(spent['tap: OK on a rename']! <= 2, `OK on a rename made ${spent['tap: OK on a rename']} calls, the gate's among them`);
  for (const at of pages) assert.equal(spent[`page: ${at}, a rename to tell`], spent[`page: ${at}, nothing to tell`], `${at}: the card made a call`);
});

test('a member\'s Places page stays within 21 calls', async () => {
  // Its hunt's places come with whoIs; its crew, its guidance and the rail are asked together.
  const made = await twoHunts();
  await seedPlaces(made.env, MOMS, [SCHOOL, STATION4, CENTRE]);
  const cookie = await session(made.env, MOM);
  const calls = await cost(made, () => browse(made.env, '/places', { redirect: 'manual', headers: { cookie } }));
  if (process.env.SHOW_BUDGET) console.log(`${calls} calls: a member's Places page`);
  assert.ok(calls <= 21, `the Places page made ${calls} calls`);
});
