// Contract 2's reads: the run reads every hunt it
// may read, with its members, guidance, search and numbers (kind=hunts); each home with every
// hunt's current verdict; one home, the answers and the notes of one hunt at a time; and what
// everyone did, each row naming its hunt and person. A key names the hunts it may read: the run's
// token may read all of them, and a key of one hunt that hunt alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { get, INPUT, post, seedHunt, seedPerson, seedPlaces, T0, testDb, verdict } from './lib/testdb.ts';
import type { Place } from './lib/places.ts';
import { PAIR, SCHOOL, STATION4 } from './lib/places-fixture.ts';
import { actionsAfter, knownHunt, Refused, stateHunts, stateProperties } from './store.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const AUNT = 'u_aunt000000';
const MOMS = 'h_mom0000000';
const HOUR = 3_600_000;

function add(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}
const json = async (res: Response) => res.json() as Promise<any>;
const home = (id: string) => ({ id, postcode: '2800', price: 400000, bedrooms: 2, living_m2: 90, status: 'for_sale' });

/** Mom and Dad in a hunt for themselves, the owner helping, and Aunt, who helped and was removed.
 *  The run's batch judged p_1 in the owner's hunt; Mom's hunt judged p_1 and p_3; p_2 has no verdict. */
async function seeded() {
  const made = testDb();
  const { env, raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedPerson(raw, { id: AUNT, email: 'aunt@example.com', name: 'Aunt' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3], [AUNT, false, 4]] });
  raw.prepare(`UPDATE members SET removed_at = 5 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, AUNT);
  const res = await post(env, '/api/ingest', { run: { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 60_000 },
    properties: [home('p_1'), home('p_2'), home('p_3')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_1', stage: 'assess', tier: 'maybe', score: 61, judge_version: 'jv-owner' })] });
  assert.equal(res.status, 200, await res.clone().text());
  add(raw, 'runs', { id: 'r_m', kind: 'normal', started: T0 + HOUR, finished: T0 + HOUR, status: 'done' });
  for (const [id, tier, score] of [['p_1', 'opportunity', 81], ['p_3', 'no', 20]] as const) {
    add(raw, 'verdicts', { id: `${id}:r_m:assess:${MOMS}`, hunt_id: MOMS, property_id: id, run_id: 'r_m', at: T0 + HOUR, stage: 'assess', tier, score,
      why: 'hers', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  }
  return made;
}

test('kind=meta says contract 2', async () => {
  const { env } = await seeded();
  assert.equal((await json(await get(env, '/api/state?kind=meta'))).contract, 2);
});

test('kind=hunts lists every hunt with its members, guidance, search and numbers', async () => {
  const { env } = await seeded();
  const { rows } = await json(await get(env, '/api/state?kind=hunts'));
  assert.deepEqual(rows.map((h: any) => h.id), [OWNER_HUNT, MOMS], 'the oldest hunt first');
  const [owners, moms] = rows;
  assert.equal(owners.name, 'Lena&Tom');
  assert.deepEqual(owners.members, [{ id: OWNER, name: 'Lena', for_them: true, removed: false }]);
  assert.equal(owners.guidance.version, 2);
  assert.deepEqual(Object.keys(owners.guidance), ['version', 'at', 'author', 'text']);
  assert.deepEqual(Object.keys(owners.search), ['version', 'at', 'author', 'scope']);
  const { places, places_version, ...numbers } = owners.numbers;
  assert.deepEqual(numbers, { stations: [], ride_km: 1000, price_centre: 320000, price_per_km: 20000, share: 100, alert_floor: 77 }, 'and its floor');
  assert.deepEqual([places.map((p: any) => p.name), places_version], [['Station', 'Centre'], 1], 'the seed\'s Station and Centre');
  assert.equal(moms.name, 'Mom & Dad');
  assert.equal(typeof moms.made_at, 'number');
  assert.deepEqual(moms.members, [
    { id: MOM, name: 'Mom', for_them: true, removed: false }, { id: DAD, name: 'Dad', for_them: true, removed: false },
    { id: OWNER, name: 'Lena', for_them: false, removed: false }, { id: AUNT, name: 'Aunt', for_them: false, removed: true },
  ], 'everyone who was ever a member, by when they joined');
  assert.deepEqual(Object.keys(moms), ['id', 'name', 'made_at', 'members', 'guidance', 'search', 'numbers']);
});

// The run reads this very answer (tests/test_hunts.py reads the sample with house/hunts.py): the two
// sides of contract 2 are held to one text. UPDATE_SAMPLES=1 writes it anew from the site's answer.
const SAMPLE = new URL('../../tests/fixtures/contract2/kind-hunts.json', import.meta.url);
test('kind=hunts is the sample the run reads', async () => {
  const { env, raw } = await seeded();
  // Fix the creation order and initial guidance time so the sample is independent of the database clock.
  raw.prepare(`UPDATE hunts SET made_at = ? + 60000 * (id = ?)`).run(Date.UTC(2024, 0, 1), MOMS);
  const answer = await json(await get(env, '/api/state?kind=hunts'));
  answer.rows[0].guidance.at = Date.UTC(2024, 0, 1, 1);
  if (process.env.UPDATE_SAMPLES) writeFileSync(SAMPLE, JSON.stringify(answer, null, 2) + '\n');
  assert.deepEqual(answer, JSON.parse(readFileSync(SAMPLE, 'utf8')), 'the site answers as the sample says; UPDATE_SAMPLES=1 writes it anew');
});

test('kind=hunts sends each hunt\'s floor', async () => {
  // The run reads it (house/hunts.py, numbers.alert_floor), and its eval measures by it; nothing a judge reads.
  const { env, raw } = await seeded();
  raw.prepare(`UPDATE hunts SET alert_floor = 80 WHERE id = ?`).run(MOMS);
  const rows = (await json(await get(env, '/api/state?kind=hunts'))).rows as Array<{ id: string; numbers: { alert_floor: number } }>;
  assert.deepEqual(rows.map((r) => [r.id, r.numbers.alert_floor]), [[OWNER_HUNT, 77], [MOMS, 80]]);
});

test('a hunt with no guidance or search yet', async () => {
  const { env } = await seeded();
  const moms = (await json(await get(env, '/api/state?kind=hunts'))).rows[1];
  assert.deepEqual(moms.guidance, { version: 0, at: 0, author: 'start', text: '' });
  assert.equal(moms.search, null);
  assert.deepEqual(moms.numbers, { stations: [], ride_km: 1000, price_centre: 350000, price_per_km: 20000, share: 0, places: [], places_version: 0, alert_floor: 77 },
    'no places yet: no stations, so a run from before places skips the hunt');
});

test('kind=hunts sends each hunt\'s places in their order, with their version', async () => {
  const { env } = await seeded();
  const moved: Place = { ...SCHOOL, movedIn: 1, was: [{ name: null, lat: 51.0172, lon: 4.4834 }] };
  await seedPlaces(env, MOMS, [moved, STATION4]);
  const moms = (await json(await get(env, '/api/state?kind=hunts'))).rows[1];
  assert.equal(moms.numbers.places_version, 1);
  assert.deepEqual(moms.numbers.places, [
    { id: SCHOOL.id, name: 'School', limit_km: 3, added: 1, points: [{ name: null, lat: 51.0146, lon: 4.4745 }] },
    { id: STATION4.id, name: 'Station', limit_km: 4, added: 2, points: STATION4.points },
  ], 'in their order of importance, in the wire\'s shape, with no `was` and no `movedIn`');
});

test('a hunt\'s places are not sent as stations and a ride too, but for a hunt from before places', async () => {
  const { env } = await seeded();
  await seedPlaces(env, MOMS, [SCHOOL, STATION4]);
  const { rows } = await json(await get(env, '/api/state?kind=hunts'));
  for (const h of rows) assert.deepEqual([h.numbers.stations, h.numbers.ride_km], [[], 1000], `${h.id}: none, so a run from before places skips the hunt`);
  assert.equal(rows.length, 2);
});

test('kind=properties gives each hunt\'s current verdict', async () => {
  const { env } = await seeded();
  const { rows } = await json(await get(env, '/api/state?kind=properties'));
  const of = (id: string) => rows.find((r: any) => r.id === id);
  assert.deepEqual(of('p_1').verdicts, {
    [OWNER_HUNT]: { stage: 'assess', tier: 'maybe', score: 61, input_hash: INPUT.hash, judge_version: 'jv-owner' },
    [MOMS]: { stage: 'assess', tier: 'opportunity', score: 81, input_hash: INPUT.hash, judge_version: 'jv-moms' },
  });
  assert.deepEqual(of('p_2').verdicts, {});
  assert.deepEqual(Object.keys(of('p_3').verdicts), [MOMS]);
  assert.equal('verdict' in of('p_1'), false, 'contract 1\'s one verdict is gone');
});

test('a page is 500 homes, however many hunts judged them', async () => {
  const { env, raw } = await seeded();
  const ids = Array.from({ length: 498 }, (_, i) => `p_${String(i + 10).padStart(4, '0')}`);
  for (const id of ids) {
    add(raw, 'properties', { id, postcode: '2800', price: 400000, status: 'for_sale', first_seen: T0, last_seen: T0 });
    for (const hunt of [OWNER_HUNT, MOMS]) {
      add(raw, 'verdicts', { id: `${id}:r_m:assess:${hunt}`, hunt_id: hunt, property_id: id, run_id: 'r_m', at: T0 + HOUR, stage: 'assess', tier: 'maybe',
        score: 50, why: 'both', input_hash: INPUT.hash, judge_version: 'jv', models: 'test' });
    }
  }
  const all = ['p_1', 'p_2', 'p_3', ...ids].sort();
  assert.equal(all.length, 501);
  const one = await json(await get(env, '/api/state?kind=properties'));
  assert.equal(one.rows.length, 500);
  assert.equal(one.next, all[499]);
  assert.deepEqual(one.rows.map((r: any) => r.id), all.slice(0, 500), 'one row a home');
  const two = await json(await get(env, `/api/state?kind=properties&after=${one.next}`));
  assert.deepEqual(two.rows.map((r: any) => r.id), [all[500]]);
  assert.equal(two.next, null);
});

test('kind=home needs a hunt and holds only that hunt\'s', async () => {
  const { env, raw } = await seeded();
  add(raw, 'properties', { id: 'p_9', postcode: '2800', price: 400000, status: 'for_sale', first_seen: T0, last_seen: T0, merged_into: 'p_1' });
  add(raw, 'reactions', { property_id: 'p_1', at: T0 + 2 * HOUR, thumb: 1, reason: 'the garden', hunt_id: MOMS, person_id: MOM });
  add(raw, 'reactions', { property_id: 'p_1', at: T0 + 2 * HOUR, thumb: -1, reason: 'too far', hunt_id: OWNER_HUNT, person_id: OWNER });
  add(raw, 'notes', { property_id: 'p_1', at: T0 + 3 * HOUR, body: 'Ask about the roof.', hunt_id: MOMS, person_id: DAD });
  add(raw, 'notes', { property_id: 'p_9', at: T0 + 4 * HOUR, body: 'The older ad had a cellar.', hunt_id: MOMS, person_id: DAD });
  add(raw, 'notes', { property_id: 'p_1', at: T0 + 5 * HOUR, body: 'Taken back.', hunt_id: MOMS, person_id: DAD, removed_at: T0 + 6 * HOUR });
  add(raw, 'notes', { property_id: 'p_1', at: T0 + 3 * HOUR, body: 'The owner\'s own note.', hunt_id: OWNER_HUNT, person_id: OWNER });

  const none = await get(env, '/api/state?kind=home&id=p_1');
  assert.equal(none.status, 400);
  for (const hunt of ['h_nope0000000', 'h_nope000000']) {   // one the site could never make, and one it does not hold
    const nope = await get(env, `/api/state?kind=home&id=p_1&hunt=${hunt}`);
    assert.equal(nope.status, 400);
    assert.equal((await nope.json() as any).error, `no hunt ${hunt}`);
  }

  const hers = await json(await get(env, `/api/state?kind=home&id=p_1&hunt=${MOMS}`));
  assert.deepEqual(hers.verdict && { tier: hers.verdict.tier, score: hers.verdict.score, judge_version: hers.verdict.judge_version }, { tier: 'opportunity', score: 81, judge_version: 'jv-moms' });
  assert.deepEqual(hers.answers, [{ at: T0 + 2 * HOUR, thumb: 1, reason: 'the garden', because: null, by: MOM }]);
  assert.deepEqual(hers.notes, [
    { at: T0 + 3 * HOUR, by: DAD, text: 'Ask about the roof.' },
    { at: T0 + 4 * HOUR, by: DAD, text: 'The older ad had a cellar.' },
  ], 'oldest first, the joined home\'s too, never a removed one');
  assert.doesNotMatch(JSON.stringify(hers), /too far|owner's own note|jv-owner/, 'nothing of the owner\'s hunt');

  const his = await json(await get(env, `/api/state?kind=home&id=p_1&hunt=${OWNER_HUNT}`));
  assert.deepEqual(his.notes, [{ at: T0 + 3 * HOUR, by: OWNER, text: 'The owner\'s own note.' }]);
  assert.equal(his.verdict.judge_version, 'jv-owner');
});

test('kind=answers needs a hunt and says who answered', async () => {
  const { env, raw } = await seeded();
  add(raw, 'reactions', { property_id: 'p_3', at: T0 + 2 * HOUR, thumb: -1, reason: 'no light', hunt_id: MOMS, person_id: DAD, verdict_id: `p_3:r_m:assess:${MOMS}` });
  assert.equal((await get(env, '/api/state?kind=answers')).status, 400);
  const { rows } = await json(await get(env, `/api/state?kind=answers&hunt=${MOMS}`));
  assert.deepEqual(rows.map((r: any) => [r.property_id, r.answer.thumb, r.answer.by, r.verdict?.judge_version]), [['p_3', -1, DAD, 'jv-moms']]);
  assert.deepEqual((await json(await get(env, `/api/state?kind=answers&hunt=${OWNER_HUNT}`))).rows, []);
});

test('the actions carry their hunt and person, both hunts\' rows, past one cursor', async () => {
  const { env, raw } = await seeded();
  const act = (id: number, hunt: string, person: string) =>
    add(raw, 'actions', { id, at: T0 + id, kind: 'react', property_id: 'p_1', data: '{"thumb":1}', asked: 1, hunt_id: hunt, person_id: person });
  act(1, OWNER_HUNT, OWNER);
  act(2, MOMS, MOM);
  act(3, MOMS, DAD);
  const all = await json(await get(env, '/api/actions?after=0'));
  assert.deepEqual(all.rows.map((r: any) => [r.id, r.hunt, r.person]), [[1, OWNER_HUNT, OWNER], [2, MOMS, MOM], [3, MOMS, DAD]]);
  const past = await json(await get(env, '/api/actions?after=1'));
  assert.deepEqual(past.rows.map((r: any) => [r.id, r.hunt, r.person]), [[2, MOMS, MOM], [3, MOMS, DAD]]);
});

test('kind=preferences and kind=scope are gone', async () => {
  const { env } = await seeded();
  for (const kind of ['preferences', 'scope']) {
    const res = await get(env, `/api/state?kind=${kind}`);
    assert.equal(res.status, 400, kind);
    assert.equal((await res.json() as any).error, 'contract 2: read kind=hunts');
  }
});

test('a key for one hunt reads that hunt alone', async () => {
  const { env, raw } = await seeded();
  add(raw, 'actions', { id: 1, at: T0 + 1, kind: 'react', property_id: 'p_1', data: '{}', asked: 1, hunt_id: OWNER_HUNT, person_id: OWNER });
  add(raw, 'actions', { id: 2, at: T0 + 2, kind: 'react', property_id: 'p_1', data: '{}', asked: 1, hunt_id: MOMS, person_id: MOM });
  const hers = { hunts: [MOMS] };
  assert.deepEqual((await stateHunts(env, hers)).rows.map((h) => h.id), [MOMS]);
  const homes = (await stateProperties(env, hers, '')).rows;
  assert.deepEqual(homes.map((h) => Object.keys(h.verdicts as object)), [[MOMS], [], [MOMS]]);
  assert.deepEqual((await actionsAfter(env, hers, 0)).rows.map((r) => r.id), [2]);
  await assert.rejects(knownHunt(env, hers, OWNER_HUNT), (e: unknown) => e instanceof Refused && e.status === 400 && e.message === `no hunt ${OWNER_HUNT}`);
  assert.equal(await knownHunt(env, hers, MOMS), MOMS);
  assert.equal(await knownHunt(env, { hunts: 'all' }, OWNER_HUNT), OWNER_HUNT);
});
