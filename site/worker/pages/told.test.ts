// Told once: a change of places that moved homes out of a member's search or into it is told once, on Today, to each member but the one who made it. School and Work are made up
// (tests/fixtures/places.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, INPUT, seedHunt, seedPerson, seedPlaces, session, T0, testDb } from '../lib/testdb.ts';
import { add } from '../lib/hunts-fixture.ts';
import { draftOf } from '../numbers.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { RIDE_LINE } from '../store.ts';
import { SCHOOL, WORK } from '../lib/places-fixture.ts';
import { km } from '../lib/places.ts';

const MOM = 'u_mom0000000', DAD = 'u_dad0000000', LISA = 'u_lisa000000', MOMS = 'h_mom0000000';
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];
type Raw = Made['raw'];

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 10);   // 20 Dec, 11:00 in Brussels
const SCHOOL_AT = { lat: 51.0146, lon: 4.4745 }, WORK_AT = { lat: 51.0172, lon: 4.4834 };

/** The owner; Mom and Dad in a hunt of their own, where the owner helps; School in its first place, 3 km, at version 1. */
async function seeded(): Promise<Made> {
  const made = testDb();
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  welcomed(made.raw, MOM, DAD);
  await seedPlaces(made.env, MOMS, [SCHOOL]);
  return made;
}
/** People who have signed in before: their welcome is behind them, and a change of places is told to them. */
function welcomed(raw: Raw, ...people: string[]): void {
  for (const id of people) raw.prepare(`UPDATE people SET welcomed_at = ? WHERE id = ?`).run(T0, id);
}

/** A Save of Mom & Dad's places, written as Save writes it (numbers.ts savePlaces): the next version, by whom, when, what
 *  changed (a list, or any text for a row that isn't one), how many homes left the search and came in, and, when any
 *  did, the hunt's newest Save that moved homes. */
function changed(made: Made, c: { by?: string | null; at?: number; what: unknown; left: number; came: number }, hunt = MOMS): number {
  const version = Number((made.raw.prepare(`SELECT places_version AS v FROM hunts WHERE id = ?`).get(hunt) as { v: number }).v) + 1;
  made.raw.prepare(`INSERT INTO place_changes (hunt_id, version, by, at, what, left_search, came_in) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(hunt, version, c.by === undefined ? OWNER : c.by, c.at ?? NOW, typeof c.what === 'string' ? c.what : JSON.stringify(c.what), c.left, c.came);
  made.raw.prepare(`UPDATE hunts SET places_version = ?1, places_moved = CASE WHEN ?2 THEN ?1 ELSE places_moved END WHERE id = ?3`).run(version, c.left + c.came > 0 ? 1 : 0, hunt);
  return version;
}
const MOVED = [{ kind: 'moved', place: SCHOOL.id }];

async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
async function send(env: Env, person: string, path: string, fields: Record<string, string>, live = false): Promise<Response> {
  return browse(env, path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields),
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
/** The card's words as the screen shows them, or null with no card: a card is a .hello whose OK posts to /told. */
function toldOf(html: string): string | null {
  const m = /<div class="hello"><p>((?:(?!<\/p>)[\s\S])*)<\/p>(?:(?!<\/div>)[\s\S])*?<form method="post" action="\/told" data-seen>/.exec(html);
  return m ? m[1]!.replace(/<span class="vh">[\s\S]*?<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, '\'') : null;
}
const known = (made: Made, person: string, hunt = MOMS) =>
  Number((made.raw.prepare(`SELECT known_places AS k FROM members WHERE hunt_id = ? AND person_id = ?`).get(hunt, person) as { k: number }).k);

/** A home for sale in Mechelen, at `at`. */
function home(raw: Raw, id: string, at: { lat: number; lon: number }, o: { price?: number } = {}) {
  add(raw, 'properties', { id, postcode: '2800', price: o.price ?? 400_000, living_m2: 100, bedrooms: 3, type: 'house', lat: at.lat, lon: at.lon,
    status: 'for_sale', merged_into: null, first_seen: T0, last_seen: T0 });
}
/** `k` km east of `from` (west for a negative k), on its parallel, `i` steps of about 55 m north of it. */
const along = (from: { lat: number; lon: number }, k: number, i = 0) =>
  ({ lat: from.lat + i * 0.0005, lon: from.lon + k / (111.19492664455873 * Math.cos((from.lat * Math.PI) / 180)) });

test('Mom is told once on Today when Lena moves School', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const made = await seeded();
  // Nine homes within 3 km of School as it was and past it from where it goes; twelve the other way round.
  for (let i = 0; i < 9; i++) home(made.raw, `p_w${i}`, along(SCHOOL_AT, -2.8, i));
  for (let i = 0; i < 12; i++) home(made.raw, `p_e${i}`, along(WORK_AT, 2.8, i));
  const at = (id: string) => made.raw.prepare(`SELECT lat, lon FROM properties WHERE id = ?`).get(id) as { lat: number; lon: number };
  for (const id of ['p_w0', 'p_w8']) assert.ok(km([at(id).lat, at(id).lon], [SCHOOL_AT.lat, SCHOOL_AT.lon]) < 2.9 && km([at(id).lat, at(id).lon], [WORK_AT.lat, WORK_AT.lon]) > 3.2);
  for (const id of ['p_e0', 'p_e11']) assert.ok(km([at(id).lat, at(id).lon], [WORK_AT.lat, WORK_AT.lon]) < 2.9 && km([at(id).lat, at(id).lon], [SCHOOL_AT.lat, SCHOOL_AT.lon]) > 3.2);
  // Lena moves School to where Work stands, as The search's script saves it.
  const saved = await browse(made.env, '/search', { method: 'POST', body: new URLSearchParams({ hunt: MOMS, part: 'places', placed: '1',
    places: JSON.stringify([{ ...draftOf(SCHOOL), points: [{ lat: '51.0172', lon: '4.4834' }] }]) }),
    headers: { cookie: await session(made.env, OWNER), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  assert.equal(saved.status, 200);
  const words = 'Lena changed where School is on the map, on 20 Dec: 9 homes left your search and 12 came in. Your answers stay.';
  const today = await html(made.env, MOM, '/');
  assert.equal(toldOf(today), words);
  assert.ok(today.indexOf('</h1>') < today.indexOf('action="/told"') && today.indexOf('action="/told"') < today.indexOf('<p class="quiet">'),
    'after the h1, as the welcome is, before the sources line');
  assert.equal(toldOf(await html(made.env, DAD, '/')), words, 'Dad too');
  assert.equal(toldOf(await html(made.env, MOM, '/all')), null, 'on Today alone');
  // OK, with the page's script: the card goes, on every device, and Dad, who has not said OK, still has his.
  assert.equal((await send(made.env, MOM, '/told', { hunt: MOMS, version: '2' }, true)).status, 204);
  assert.equal(toldOf(await html(made.env, MOM, '/')), null, 'told once');
  assert.equal(toldOf(await html(made.env, DAD, '/')), words);
});

test('OK with script answers 204, and the card\'s form carries data-seen', async () => {
  const made = await seeded();
  changed(made, { what: MOVED, left: 9, came: 12 });
  const today = await html(made.env, MOM, '/');
  assert.match(today, /<form method="post" action="\/told" data-seen><input type="hidden" name="version" value="2"><button type="submit" class="btn">OK<\/button><input type="hidden" name="hunt" value="h_mom0000000"><\/form><\/div>/);
  assert.equal((await send(made.env, MOM, '/told', { hunt: MOMS, version: '2' }, true)).status, 204);
  assert.equal(known(made, MOM), 2);
  const plain = await send(made.env, DAD, '/told', { hunt: MOMS, version: '2' });
  assert.equal(plain.status, 303);
  assert.equal(plain.headers.get('location'), '/', 'without script, back to Today');
  // Someone in two hunts comes back to Today on the hunt they were told of: Lena, told of a change Dad made.
  changed(made, { by: DAD, what: MOVED, left: 1, came: 0 });
  assert.equal(toldOf(await html(made.env, OWNER, '/?c=h_mom0000000')), 'Dad changed where School is on the map, on 20 Dec: 1 home left Mom & Dad’s search. Your answers stay.');
  assert.equal(toldOf(await html(made.env, OWNER, `/?c=${OWNER_HUNT}`)), null, 'never on another hunt\'s Today');
  const two = await send(made.env, OWNER, '/told', { hunt: MOMS, version: '3' });
  assert.equal(two.headers.get('location'), '/?c=h_mom0000000');
});

test('the one who changed the places is not told', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const made = await seeded();
  home(made.raw, 'p_w0', along(SCHOOL_AT, -2.8));
  const saved = await browse(made.env, '/search', { method: 'POST', body: new URLSearchParams({ hunt: MOMS, part: 'places', placed: '1',
    places: JSON.stringify([{ ...draftOf(SCHOOL), points: [{ lat: '51.0172', lon: '4.4834' }] }]) }),
    headers: { cookie: await session(made.env, OWNER), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  assert.equal(saved.status, 200);
  assert.equal(toldOf(await html(made.env, OWNER, '/?c=h_mom0000000')), null);
  assert.equal(known(made, OWNER), 2, 'his own Save is known to him: his pages read nothing of it again');
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena changed where School is on the map, on 20 Dec: 1 home left your search. Your answers stay.');
});

test('a change that moved no home tells nobody', async () => {
  const made = await seeded();
  changed(made, { what: [{ kind: 'order', place: SCHOOL.id }, { kind: 'order', place: WORK.id }], left: 0, came: 0 });
  changed(made, { what: [{ kind: 'renamed', place: SCHOOL.id, name: 'Lycée' }], left: 0, came: 0 });
  // And a Save of Lena's that moved none, a rename: the hunt's newest Save that moved homes stays none, so nobody's
  // pages look for one.
  home(made.raw, 'p_w0', along(SCHOOL_AT, -2.8));
  const saved = await browse(made.env, '/search', { method: 'POST', body: new URLSearchParams({ hunt: MOMS, part: 'places', placed: '3',
    places: JSON.stringify([{ ...draftOf(SCHOOL), name: 'Lycée' }]) }), headers: { cookie: await session(made.env, OWNER), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  assert.equal(saved.status, 200);
  assert.deepEqual({ ...(made.raw.prepare(`SELECT places_version AS v, places_moved AS m FROM hunts WHERE id = ?`).get(MOMS) as object) }, { v: 4, m: 0 });
  for (const one of [MOM, DAD]) assert.equal(toldOf(await html(made.env, one, '/')), null);
});

test('each change since, that moved homes, is told, oldest first, and a limit is said as it is now', async () => {
  const made = await seeded();
  changed(made, { what: MOVED, left: 9, came: 12 });
  changed(made, { at: NOW + DAY, what: [{ kind: 'limit', place: SCHOOL.id }], left: 2, came: 0 });
  changed(made, { at: NOW + DAY, what: [{ kind: 'order', place: SCHOOL.id }], left: 0, came: 0 });
  const last = changed(made, { at: NOW + 2 * DAY, what: [{ kind: 'limit', place: SCHOOL.id }], left: 0, came: 1 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena changed where School is on the map, on 20 Dec: 9 homes left your search and 12 came in. '
    + 'Lena changed School’s limit, on 21 Dec: 2 homes left your search. Lena changed School’s limit to 3 km, on 22 Dec: 1 home came into your search. '
    + 'Your answers stay.');
  // Several kinds in one Save, of those that move homes: the places.
  made.raw.prepare(`UPDATE hunts SET places = ? WHERE id = ?`).run(JSON.stringify([SCHOOL, { ...WORK, limitKm: 2 }]), MOMS);
  assert.equal((await send(made.env, MOM, '/told', { hunt: MOMS, version: String(last) }, true)).status, 204);
  changed(made, { what: [{ kind: 'added', place: WORK.id }, { kind: 'limit', place: SCHOOL.id }, { kind: 'order', place: WORK.id }], left: 4, came: 0 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena changed the places, on 20 Dec: 4 homes left your search. Your answers stay.');
});

test('one home is one home, and none is left unsaid', async () => {
  const made = await seeded();
  const v = changed(made, { what: [{ kind: 'limit', place: SCHOOL.id }], left: 1, came: 0 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena changed School’s limit to 3 km, on 20 Dec: 1 home left your search. Your answers stay.');
  await send(made.env, MOM, '/told', { hunt: MOMS, version: String(v) }, true);
  changed(made, { what: [{ kind: 'limit', place: SCHOOL.id }], left: 2, came: 1 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena changed School’s limit to 3 km, on 20 Dec: 2 homes left your search and 1 came in. Your answers stay.');
  // A limit taken away lets homes in, said in tenths, and said as a screen reader reads them.
  made.raw.prepare(`UPDATE hunts SET places = ? WHERE id = ?`).run(JSON.stringify([{ ...SCHOOL, limitKm: null }, { ...WORK, limitKm: 2.5 }]), MOMS);
  await send(made.env, MOM, '/told', { hunt: MOMS, version: '3' }, true);
  changed(made, { what: [{ kind: 'limit', place: SCHOOL.id }], left: 0, came: 2_400 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena took away School’s limit, on 20 Dec: 2.400 homes came into your search. Your answers stay.');
  await send(made.env, MOM, '/told', { hunt: MOMS, version: '4' }, true);
  changed(made, { what: [{ kind: 'limit', place: WORK.id }], left: 3, came: 0 });
  const today = await html(made.env, MOM, '/');
  assert.equal(toldOf(today), 'Lena changed Work’s limit to 2,5 km, on 20 Dec: 3 homes left your search. Your answers stay.');
  assert.match(today, /<span class="vh">Lena changed Work’s limit to 2\.5 km, on 20 Dec: 3 homes left your search\. Your answers stay\.<\/span>/);
});

test('a removed place is named by the change\'s own row', async () => {
  const made = await seeded();
  made.raw.prepare(`UPDATE hunts SET places = '[]' WHERE id = ?`).run(MOMS);
  changed(made, { what: [{ kind: 'removed', place: SCHOOL.id, name: 'School' }], left: 0, came: 4 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena removed School, on 20 Dec: 4 homes came into your search. Your answers stay.');
});

test('a member who joins later is not told of what changed before', async () => {
  const made = await seeded();
  changed(made, { what: MOVED, left: 9, came: 12 });
  seedPerson(made.raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  welcomed(made.raw, LISA);   // on the site before, so it is the trigger that keeps her card away, not her welcome
  add(made.raw, 'members', { hunt_id: MOMS, person_id: LISA, for_them: 0, added_by: OWNER, joined: 10 });
  assert.equal(known(made, LISA), 2, '0037\'s trigger: she knows the places as they are when she joins');
  assert.equal(toldOf(await html(made.env, LISA, '/')), null);
  assert.notEqual(toldOf(await html(made.env, MOM, '/')), null, 'Mom, in it before, is told');
});

test('a member not yet welcomed is welcomed, not told: OK on the welcome puts away every Save before it', async (t) => {
  // Mom, in Mom & Dad's hunt since before 0037 and never signed in (known_places 0), met the
  // welcome and under it a card of each Save that set their places up, of a search she had never seen; and OK on the
  // welcome left the card. Welcomed, she knows the places as they are then, as she knows the hunt's name.
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const made = await seeded();
  made.raw.prepare(`UPDATE people SET welcomed_at = NULL WHERE id = ?`).run(MOM);
  changed(made, { what: MOVED, left: 9, came: 12 });
  changed(made, { what: [{ kind: 'limit', place: SCHOOL.id }], left: 3, came: 0 });
  const first = await html(made.env, MOM, '/');
  assert.match(first, /Welcome, Mom\./);
  assert.equal(toldOf(first), null, 'the welcome, alone');
  assert.equal((await send(made.env, MOM, '/welcome', { hunt: MOMS, back: '/' }, true)).status, 204);
  assert.equal(known(made, MOM), 3, 'welcomed, she knows the places as they are');
  assert.equal(toldOf(await html(made.env, MOM, '/')), null, 'and nothing from before is told after');
  assert.equal(toldOf(await html(made.env, DAD, '/')), 'Lena changed where School is on the map, on 20 Dec: 9 homes left your search and 12 came in. '
    + 'Lena changed School’s limit to 3 km, on 20 Dec: 3 homes left your search. Your answers stay.', 'Dad, welcomed before, is told of both');
  changed(made, { what: MOVED, left: 1, came: 0 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena changed where School is on the map, on 20 Dec: 1 home left your search. Your answers stay.',
    'a Save after her welcome is told');
});

test('POST /told writes only the caller\'s own row, and never past the hunt\'s version', async () => {
  const made = await seeded();
  changed(made, { what: MOVED, left: 9, came: 12 });
  const other = await send(made.env, DAD, '/told', { hunt: MOMS, version: '2', person: MOM });
  assert.equal(other.status, 409, 'a page drawn for Mom, on a device Dad signed in on since');
  assert.deepEqual([known(made, MOM), known(made, DAD)], [0, 0]);
  assert.equal((await send(made.env, DAD, '/told', { hunt: OWNER_HUNT, version: '2' })).status, 403, 'a hunt he isn\'t in');
  assert.equal(known(made, OWNER, OWNER_HUNT), 1, 'as it was');
  assert.equal((await send(made.env, MOM, '/told', { hunt: MOMS, version: '99' }, true)).status, 204);
  assert.deepEqual([known(made, MOM), known(made, DAD)], [2, 0], 'the hunt\'s version, hers alone');
  await send(made.env, MOM, '/told', { hunt: MOMS, version: '1' }, true);
  assert.equal(known(made, MOM), 2, 'an OK from an older page never tells her again');
  assert.equal((await send(made.env, MOM, '/told', { hunt: MOMS, version: 'x' }, true)).status, 400);
  assert.equal((await browse(made.env, '/told', { headers: { cookie: await session(made.env, MOM) } })).status, 405);
});

test('a bad row of changes tells nothing, and nothing reaches the logs', async (t) => {
  const logged = [t.mock.method(console, 'error'), t.mock.method(console, 'warn'), t.mock.method(console, 'log')];
  const made = await seeded();
  changed(made, { what: 'x', left: 9, came: 12 });
  changed(made, { what: '{"kind":"moved","place":"pl_aschool"}', left: 9, came: 12 });
  changed(made, { what: [{ kind: 'zzz', place: SCHOOL.id }, 'x', null], left: 9, came: 12 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), null);
  changed(made, { what: MOVED, left: 1, came: 0 });
  assert.equal(toldOf(await html(made.env, MOM, '/')), 'Lena changed where School is on the map, on 20 Dec: 1 home left your search. Your answers stay.',
    'a good row after them is told alone');
  for (const m of logged) assert.equal(m.mock.callCount(), 0);
});
