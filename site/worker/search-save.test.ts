// The search's one Save and its Undo: what it asks and its places land together or not at all; the homes a change of places moves are counted in the search as saved with it; and
// Undo puts back the whole list of before, until a run starts. School is made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, post, seedHunt, seedPerson, T0, testDb } from './lib/testdb.ts';
import { add } from './lib/hunts-fixture.ts';
import { countsFor } from './lib/counts.ts';
import { CENTRE, SCHOOL, STATION } from './lib/places-fixture.ts';
import { cleanPlaces, draftOf, PlacesMoved, saveSearch, searchHomes, undoSearch, type DraftPlace, type SearchSave } from './numbers.ts';
import { OWNER, OWNER_HUNT, placesOfHunt, whoIs } from './people.ts';
import { currentScope, Newer, tidyPushes, type Scope } from './store.ts';
import { byAdded, fromBefore, type Place } from './lib/places.ts';

type Made = ReturnType<typeof testDb>;
const NOW = Date.UTC(2026, 11, 23, 13);
const HERE = { person: OWNER, hunt: OWNER_HUNT };
const MECHELEN = { lat: 51.0175, lon: 4.4836 };
/** A point `k` km east of Mechelen's station, on its parallel. */
const east = (k: number) => ({ lat: MECHELEN.lat, lon: MECHELEN.lon + k / (111.19492664455873 * Math.cos((MECHELEN.lat * Math.PI) / 180)) });
function home(made: Made, id: string, km: number | null, o: { pc?: string; price?: number; tier?: string } = {}) {
  add(made.raw, 'properties', { id, postcode: o.pc ?? '2800', price: o.price ?? 300_000, living_m2: 100, bedrooms: 3, type: 'house', lat: km === null ? null : east(km).lat,
    lon: km === null ? null : east(km).lon, status: 'for_sale', merged_into: null, first_seen: T0, last_seen: T0 });
  made.raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_n', 'normal', 1000, 1000, 'done')`).run();
  made.raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  add(made.raw, 'verdicts', { id: `${id}:r_n:final:${OWNER_HUNT}`, hunt_id: OWNER_HUNT, property_id: id, run_id: 'r_n', at: T0, stage: 'final', tier: o.tier ?? 'maybe', score: 70, why: 'seeded',
    input_hash: INPUT.hash, judge_version: 'jv', models: 't', raw: null });
}
/** The owner's: four homes in 2800 within Station's 5 km, one of them an opportunity, one with no pin, and one in 2801. */
function seeded(): Made {
  const made = testDb();
  for (const [id, km] of [['p_1', 1], ['p_3', 3], ['p_5', 5]] as const) home(made, id, km);
  home(made, 'p_45', 4.5, { tier: 'opportunity' });
  home(made, 'p_none', null);
  home(made, 'p_east', 4.8, { pc: '2801' });
  return made;
}
/** The owner's places as a Save sends them, `edit`ed. */
async function placed(env: Made['env'], edit: (draft: DraftPlace[]) => DraftPlace[]): Promise<NonNullable<SearchSave['places']>> {
  const { places, version } = await placesOfHunt(env, OWNER_HUNT);
  const clean = cleanPlaces(edit(places.map(draftOf)), places, version);
  if ('refused' in clean) throw new Error(clean.refused);
  return { list: clean.places, what: clean.what, version };
}
const within = (limit: string) => (draft: DraftPlace[]) => draft.map((p, i) => (i === 0 ? { ...p, limit } : p));
const changes = (made: Made) => made.raw.prepare(`SELECT version, left_search, came_in, again, before IS NOT NULL AS keeps FROM place_changes ORDER BY version`).all().map((r) => ({ ...(r as object) }));
const asked = async (env: Made['env']) => (await currentScope(env, OWNER_HUNT));
const only2800 = (s: Scope): Scope => ({ ...s, postcodes: ['2800'] });

test('one Save: the search and the places, each with its version, and the homes counted in the search as saved', async () => {
  const made = seeded(), { env } = made, before = await asked(env);
  const did = await saveSearch(env, HERE, { scope: only2800(before.scope), places: await placed(env, within('4')) }, { base: before.version }, NOW);
  assert.deepEqual([did.scope, did.placed, did.again], [before.version + 1, 2, 0], 'a tighter limit has nobody judged again');
  assert.deepEqual((await asked(env)).scope.postcodes, ['2800']);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).places[0]!.limitKm, 4);
  // Past 4 km: p_45 and p_5, and p_east, which the postcodes took out: the limit took out two.
  assert.deepEqual(changes(made), [{ version: 2, left_search: 2, came_in: 0, again: 0, keeps: 1 }]);
});

test('places saved meanwhile: nothing of the Save lands, the search neither', async () => {
  const made = seeded(), { env } = made, before = await asked(env);
  const late = { scope: only2800(before.scope), places: await placed(env, within('4')) };
  made.between(/INSERT INTO scopes/, async () => saveSearch(env, HERE, { places: await placed(env, within('3')) }, {}, NOW));
  await assert.rejects(saveSearch(env, HERE, late, { base: before.version }, NOW + 1), PlacesMoved);
  assert.equal((await asked(env)).version, before.version, 'the search is as it was');
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).places[0]!.limitKm, 3, 'and the places as the other Save left them');
  await assert.rejects(saveSearch(env, HERE, late, { base: before.version }, NOW + 2), PlacesMoved, 'known before the batch, as well');
  assert.equal((await asked(env)).version, before.version);
});

test('a search saved meanwhile: nothing of the Save lands, the places neither', async () => {
  const made = seeded(), { env } = made, before = await asked(env);
  const late = { scope: only2800(before.scope), places: await placed(env, within('4')) };
  const other = { ...before.scope, bedrooms_min: 3 };
  made.between(/INSERT INTO scopes/, () => saveSearch(env, HERE, { scope: other }, { base: before.version }, NOW));
  await assert.rejects(saveSearch(env, HERE, late, { base: before.version }, NOW + 1), Newer);
  assert.deepEqual((await asked(env)).scope, other);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).version, 1, 'the places are as they were');
  assert.deepEqual(changes(made), []);
});

test('a Save of the places alone keeps the homes the page counts: the next view works nothing out again', async () => {
  const made = seeded(), { env } = made, search = await asked(env);
  await searchHomes(env, OWNER_HUNT, search);
  await saveSearch(env, HERE, { places: await placed(env, within('4')) }, {}, NOW);
  made.calls();
  assert.equal((await searchHomes(env, OWNER_HUNT, search)).length, 6);
  assert.equal(made.calls(), 1, 'one read of the kept list');
});

test('a place added at the locations of one removed in the same Save keeps its id; by a later Save, or beside it, it is new, in a hunt with ids by lot', async () => {
  const { env } = testDb(), { places } = await placesOfHunt(env, OWNER_HUNT), [station, centre] = places as [Place, Place];
  const anew = (name: string): DraftPlace => ({ ...draftOf(centre), id: null, name });
  const got = cleanPlaces([draftOf(station), anew('Town')], places, 1);
  assert.deepEqual(got, { places: [station, { ...centre, name: 'Town' }], what: [{ kind: 'renamed', place: centre.id, name: 'Centre' }] });
  assert.deepEqual(cleanPlaces([draftOf(station), anew('Centre')], places, 1), { places, what: [] }, 'under its old name nothing changed');
  const later = cleanPlaces([draftOf(station), anew('Centre')], [station], 2) as { places: Place[] };
  assert.notEqual(later.places[1]!.id, centre.id);
  assert.equal(later.places[1]!.added, 2);
  const beside = cleanPlaces([anew('Town'), draftOf(station), draftOf(centre)], places, 1) as { places: Place[] };
  assert.deepEqual(beside.places.slice(1), places, 'the hunt\'s own keeps its id, whichever comes first');
  assert.ok(!places.some((p) => p.id === beside.places[0]!.id));
  assert.equal(beside.places[0]!.added, 3);
});

test('of the two places of a hunt from before places, one missing beside the other comes back as itself, and nothing else does', () => {
  const station = { ...STATION, id: 'pl_station', added: 1 }, centre = { ...CENTRE, id: 'pl_centre', added: 2 }, both = [station, centre];
  assert.ok(fromBefore(both));
  const anew = (p: Place, points = p.points): DraftPlace => ({ ...draftOf({ ...p, points }), id: null });
  const saved = (draft: DraftPlace[], was: Place[], version: number) => (cleanPlaces(draft, was, version) as { places: Place[] }).places;
  // Removed and added in one Save; without one of its cities; and removed, saved, added, saved: as they are without script.
  assert.deepEqual(saved([draftOf(station), anew(centre)], both, 1), both);
  const fewer = saved([draftOf(station), anew(centre, centre.points.slice(0, -1))], both, 1);
  assert.ok(fromBefore(fewer));
  assert.deepEqual([fewer[1]!.id, fewer[1]!.added, fewer[1]!.was], ['pl_centre', 2, centre.points], 'a move of Centre');
  for (const [stays, goes] of [[station, centre], [centre, station]] as const) {
    const one = saved([draftOf(stays)], both, 1), again = saved([draftOf(stays), anew(goes)], one, 2);
    assert.deepEqual([one.length, fromBefore(one), fromBefore(again)], [1, false, true], goes.name);
    assert.deepEqual(byAdded(again).map((p) => [p.id, p.added]), [['pl_station', 1], ['pl_centre', 2]]);
  }
  // Named otherwise it is new, in one Save or in two, and the judges are to read its name.
  for (const [stays, goes, name] of [[station, centre, 'Work'], [centre, station, 'Mum']] as const) for (const was of [both, saved([draftOf(stays)], both, 1)]) {
    const got = saved([draftOf(stays), { ...anew(goes, goes.points.slice(0, 1)), name }], was, 2);
    assert.deepEqual([fromBefore(got), got[1]!.name, /^pl_[a-z]{8}$/.test(got[1]!.id)], [false, name, true]);
  }
  // The name it had goes for it, not the one it was made with; at its very locations a new name is a rename.
  const trains = [{ ...station, name: 'Trains' }, centre], less = station.points.slice(1);
  assert.deepEqual(['Trains', 'Station'].map((name) => fromBefore(saved([{ ...anew(station, less), name }, draftOf(centre)], trains, 1))), [true, false]);
  assert.deepEqual(saved([{ ...anew(station), name: 'Mum' }, draftOf(centre)], both, 1), [{ ...station, name: 'Mum' }, centre]);
  // Beside neither of the two, of another kind, a second of the kind, or in a hunt that never had them: an id by lot.
  assert.ok(!fromBefore(saved([anew(station), anew(centre)], [], 3)), 'both gone: they are new');
  assert.ok(!fromBefore(saved([anew(station)], [station], 2)) && saved([anew(centre, centre.points.slice(0, 1))], [centre], 2)[0]!.id !== 'pl_station');
  assert.ok(!['pl_station', 'pl_centre'].includes(saved([draftOf(station), anew(SCHOOL)], [station], 2)[1]!.id));
  const twice = saved([draftOf(station), anew(centre), { ...anew(centre, centre.points.slice(0, 1)), name: 'Town' }], [station], 2);
  assert.deepEqual([twice[1]!.id, twice[2]!.id === 'pl_centre'], ['pl_centre', false]);
  assert.ok(!fromBefore(saved([draftOf({ ...station, id: 'pl_abcdefgh' }), anew(centre)], [{ ...station, id: 'pl_abcdefgh' }], 2)));
});

test('Undo puts a removed place back under its own id, so nobody is judged again', async () => {
  const made = seeded(), { env } = made, before = await placesOfHunt(env, OWNER_HUNT), search = await asked(env);
  const did = await saveSearch(env, HERE, { places: await placed(env, (d) => [d[1]!]) }, {}, NOW);   // Station is removed
  assert.ok(did.again > 0 && did.until! > NOW, 'a place less is in every home\'s input: they are judged again');
  assert.deepEqual(changes(made).map((c) => (c as { again: number }).again), [did.again]);
  const undone = await undoSearch(env, HERE, { scope: null, placed: did.placed }, NOW + 60_000);
  assert.deepEqual(undone, { scope: search.version, made: false, placed: 3, again: 0, until: null });
  const now = await placesOfHunt(env, OWNER_HUNT);
  assert.deepEqual([now.places, now.version], [before.places, 3]);
  const homes = await searchHomes(env, OWNER_HUNT, search);
  assert.deepEqual(countsFor(homes, { search: search.scope, places: before.places }, { search: search.scope, places: now.places }).judgedAgain, []);
  assert.equal(await undoSearch(env, HERE, { scope: null, placed: 3 }, NOW + 61_000), 'late', 'an Undo has none of its own');
});

test('Undo puts back what no run had read yet of a moved place', async () => {
  const { env } = seeded();
  const moved = { lat: '51.1', lon: '4.6' };
  await saveSearch(env, HERE, { places: await placed(env, (d) => [...d, { id: null, name: 'School', limit: '', points: draftOf(SCHOOL).points }]) }, {}, NOW);
  await saveSearch(env, HERE, { places: await placed(env, (d) => d.map((p) => (p.name === 'School' ? { ...p, points: [moved] } : p))) }, {}, NOW + 1);
  const before = (await placesOfHunt(env, OWNER_HUNT)).places;
  assert.ok(before[2]!.was, 'moved, and not read yet');
  const did = await saveSearch(env, HERE, { places: await placed(env, (d) => d.slice(0, 2)) }, {}, NOW + 2);
  await undoSearch(env, HERE, { scope: null, placed: did.placed }, NOW + 3);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).places, before);
});

test('Undo takes the search and the places back together, as a version of its own', async () => {
  const made = seeded(), { env } = made, before = await asked(env);
  const did = await saveSearch(env, HERE, { scope: only2800(before.scope), places: await placed(env, within('4')) }, { base: before.version }, NOW);
  const undone = await undoSearch(env, HERE, { scope: did.scope, placed: did.placed }, NOW + 1);
  assert.deepEqual(undone, { scope: did.scope + 1, made: true, placed: 3, again: 0, until: null });
  assert.deepEqual((await asked(env)).scope, before.scope);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).places[0]!.limitKm, 5);
});

test('a run that starts ends Undo, and the site forgets what the places were', async () => {
  const made = seeded(), { env } = made, before = await asked(env);
  const did = await saveSearch(env, HERE, { scope: only2800(before.scope), places: await placed(env, within('4')) }, { base: before.version }, NOW);
  assert.deepEqual(changes(made).map((c) => (c as { keeps: number }).keeps), [1]);
  assert.equal((await post(env, '/api/run/start', { id: 'r_next', kind: 'normal', started: NOW + 1000, hunts: [] })).status, 200);
  assert.deepEqual(changes(made).map((c) => (c as { keeps: number }).keeps), [0]);
  assert.equal(await undoSearch(env, HERE, { scope: did.scope, placed: did.placed }, NOW + 2000), 'run');
  assert.equal(await undoSearch(env, HERE, { scope: did.scope, placed: null }, NOW + 2000), 'run', 'the search alone, too');
  assert.deepEqual((await asked(env)).scope.postcodes, ['2800'], 'nothing is taken back');
});

test('a run already under way read the places at its start: renewing its lease ends no Undo', async () => {
  const made = seeded(), { env } = made, before = await placesOfHunt(env, OWNER_HUNT);
  const start = () => post(env, '/api/run/start', { id: 'r_now', kind: 'normal', started: NOW - 1000, hunts: [] });
  assert.equal((await start()).status, 200);
  const did = await saveSearch(env, HERE, { places: await placed(env, (d) => [d[1]!]) }, {}, NOW);
  assert.equal((await start()).status, 200, 'it renews');
  assert.equal(((await undoSearch(env, HERE, { scope: null, placed: did.placed }, NOW + 1)) as { placed: number }).placed, 3);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).places, before.places, 'Station is back under its own id');
});

test('where no run comes, the hourly job forgets what the places were after two days', async () => {
  const made = seeded(), { env } = made;
  await saveSearch(env, HERE, { places: await placed(env, within('4')) }, {}, NOW);
  const keeps = () => changes(made).map((c) => (c as { keeps: number }).keeps);
  await tidyPushes(env, NOW + 47 * 3_600_000);
  assert.deepEqual(keeps(), [1]);
  await tidyPushes(env, NOW + 49 * 3_600_000);
  assert.deepEqual(keeps(), [0]);
});

test('a move a run has read meanwhile is read, also after an Undo', async () => {
  const made = seeded(), { env, raw } = made;
  await saveSearch(env, HERE, { places: await placed(env, (d) => [...d, { id: null, name: 'School', limit: '', points: draftOf(SCHOOL).points }]) }, {}, NOW);
  await saveSearch(env, HERE, { places: await placed(env, (d) => d.map((p) => (p.name === 'School' ? { ...p, points: [{ lat: '51.1', lon: '4.6' }] } : p))) }, {}, NOW + 1);
  const did = await saveSearch(env, HERE, { places: await placed(env, (d) => d.slice(0, 2)) }, {}, NOW + 2);   // School is removed
  // The run under way had read version 3, the move, and says so before the Undo.
  raw.prepare(`INSERT INTO run_reports (run_id, hunt_id, judged, new, waiting, unchecked, places_version, only, at) VALUES ('r_n', ?, 1, 1, 0, 0, 3, 0, ?)`).run(OWNER_HUNT, NOW + 3);
  await undoSearch(env, HERE, { scope: null, placed: did.placed }, NOW + 4);
  const school = (await placesOfHunt(env, OWNER_HUNT)).places[2]!;
  assert.deepEqual([school.name, school.was, school.movedIn], ['School', undefined, 3]);
});

test('Undo puts back a postcode the watcher has no location for, as it was in force', async () => {
  const made = seeded(), { env, raw } = made, before = await asked(env);
  raw.prepare(`INSERT INTO scopes (version, at, author, json, hunt_id, person_id) VALUES (90, 1000, 'him', ?, ?, ?)`).run(JSON.stringify({ ...before.scope, postcodes: ['2800', '4000'] }), OWNER_HUNT, OWNER);
  const did = await saveSearch(env, HERE, { scope: only2800(before.scope) }, { base: 90 }, NOW);
  await undoSearch(env, HERE, { scope: did.scope, placed: null }, NOW + 1);
  assert.deepEqual((await asked(env)).scope.postcodes, ['2800', '4000']);
});

test('a Save makes a version or finds it made, and Undo takes back one\'s own alone', async () => {
  const MOM = 'u_mom0000000', made = seeded(), { env, raw } = made, before = await asked(env);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  add(raw, 'members', { hunt_id: OWNER_HUNT, person_id: MOM, for_them: 0, added_by: OWNER, joined: 1 });
  const hers = await saveSearch(env, { person: MOM, hunt: OWNER_HUNT }, { scope: only2800(before.scope) }, { base: before.version }, NOW);
  assert.equal(hers.made, true);
  assert.deepEqual([(await saveSearch(env, HERE, { scope: only2800(before.scope) }, { base: before.version }, NOW + 1)).made], [false], 'the very search she saved');
  assert.equal(await undoSearch(env, HERE, { scope: hers.scope, placed: null }, NOW + 2), 'since', 'hers to take back');
  const both = await saveSearch(env, HERE, { scope: before.scope, places: await placed(env, within('4')) }, { base: hers.scope }, NOW + 3);
  assert.equal(await undoSearch(env, { person: MOM, hunt: OWNER_HUNT }, { scope: both.scope, placed: null }, NOW + 4), 'since', 'half of a Save that held the places');
});

test('the same search saved by another in the same moment is not a Save that held places', async () => {
  const MOM = 'u_mom0000000', made = seeded(), { env, raw } = made, before = await asked(env);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  add(raw, 'members', { hunt_id: OWNER_HUNT, person_id: MOM, for_them: 0, added_by: OWNER, joined: 1 });
  const his = { scope: only2800(before.scope), places: await placed(env, within('4')) };
  made.between(/INSERT INTO scopes/, () => saveSearch(env, { person: MOM, hunt: OWNER_HUNT }, { scope: only2800(before.scope) }, { base: before.version }, NOW));
  await assert.rejects(saveSearch(env, HERE, his, { base: before.version }, NOW + 1), Newer);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).places[0]!.limitKm, 5, 'and nothing says it is');
  // The search alone: it is as he asked, and hers.
  made.between(/INSERT INTO scopes/, () => saveSearch(env, { person: MOM, hunt: OWNER_HUNT }, { scope: before.scope }, {}, NOW + 2));
  assert.equal((await saveSearch(env, HERE, { scope: before.scope }, {}, NOW + 3)).made, false);
});

test('one list of homes is kept a hunt, whatever its search has been', async () => {
  const made = seeded(), { env, raw } = made, before = await asked(env);
  await searchHomes(env, OWNER_HUNT, before);
  await saveSearch(env, HERE, { scope: only2800(before.scope) }, { base: before.version }, NOW);
  const now = await asked(env);
  assert.equal((await searchHomes(env, OWNER_HUNT, now)).length, 5, 'without 2801\'s');
  made.calls();
  assert.equal((await searchHomes(env, OWNER_HUNT, now)).length, 5);
  assert.equal(made.calls(), 1);
  assert.deepEqual(raw.prepare(`SELECT key FROM cached WHERE value LIKE '%"homes":%'`).all().map((r) => r.key), [`h:${OWNER_HUNT}:search`]);
});

test('Undo of anything but the last Save is refused, and one Save keeps what was before', async () => {
  const made = seeded(), { env } = made;
  const first = await saveSearch(env, HERE, { places: await placed(env, within('4')) }, {}, NOW);
  const second = await saveSearch(env, HERE, { places: await placed(env, within('3')) }, {}, NOW + 1);
  assert.deepEqual(changes(made).map((c) => (c as { keeps: number }).keeps), [0, 1]);
  assert.equal(await undoSearch(env, HERE, { scope: null, placed: first.placed }, NOW + 2), 'since');
  made.between(/UPDATE hunts SET places/, async () => saveSearch(env, HERE, { places: await placed(env, within('7')) }, {}, NOW + 3));
  assert.equal(await undoSearch(env, HERE, { scope: null, placed: second.placed }, NOW + 4), 'since', 'a Save between its look and its write');
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).places[0]!.limitKm, 7);
});

test('a member who read of neither the Save nor its Undo is told of neither; one who read of the Save hears it was taken back', async () => {
  const MOM = 'u_mom0000000', DAD = 'u_dad0000000', MOMS = 'h_mom0000000';
  const made = seeded(), { env, raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  const here = { person: OWNER, hunt: MOMS };
  const list = (limitKm: number): Place[] => [{ ...STATION, limitKm }];
  const save = async (limitKm: number, at: number) => {
    const { places, version } = await placesOfHunt(env, MOMS);
    const clean = cleanPlaces(list(limitKm).map((p) => ({ ...draftOf(p), id: places[0]?.id ?? null })), places, version);
    if ('refused' in clean) throw new Error(clean.refused);
    return saveSearch(env, here, { places: { list: clean.places, what: clean.what, version } }, {}, at);
  };
  const untold = async (person: string) => (await whoIs(env, person))!.hunts.find((h) => h.hunt === MOMS)!.untold.map((u) => [u.version, u.left, u.came]);
  await save(6, NOW);
  raw.prepare(`UPDATE members SET known_places = 1 WHERE hunt_id = ?`).run(MOMS);
  const did = await save(4, NOW + 1);
  assert.deepEqual(await untold(MOM), [[2, 3, 0]]);
  await undoSearch(env, here, { scope: null, placed: did.placed }, NOW + 2);
  assert.deepEqual([await untold(MOM), await untold(DAD)], [[], []], 'it came and went before anyone looked');
  const again = await save(4, NOW + 3);
  raw.prepare(`UPDATE members SET known_places = ? WHERE hunt_id = ? AND person_id = ?`).run(again.placed!, MOMS, MOM);
  await undoSearch(env, here, { scope: null, placed: again.placed }, NOW + 4);
  assert.deepEqual(await untold(MOM), [[5, 0, 3]], 'Mom read that they left: they came back');
});
