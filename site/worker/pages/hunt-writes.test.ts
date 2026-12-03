// Every write names its hunt and its person. A tap says which
// hunt it is for (the page's). One for a hunt the person is not in is refused and saves
// nothing: never rerouted. One queued by an older page, with no hunt, goes to the person's only hunt,
// and is refused with "Tap again" when they are in two. A removed person's queued
// taps are refused. And one hunt's writes never change another hunt's rows.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { agreement } from '../judges.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Env = Parameters<typeof browse>[0];

/** p_1 and p_2, judged for the owner's hunt; Mom in a hunt of her own (the owner in it too with `helps`). */
async function seeded(o: { helps?: boolean } = {}) {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'opportunity', 80, T0], ['p_2', 'maybe', 60, T0]]);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], ...(o.helps ? [[OWNER, false, 2] as [string, boolean, number]] : [])] });
  return made;
}

let taps = 0;
/** A tap of `person`'s page, as its script sends it (x-live), with its own id. */
const click = async (env: Env, person: string, path: string, fields: Record<string, string>) =>
  browse(env, path, { method: 'POST', body: new URLSearchParams({ tap: `tap-${String(++taps).padStart(8, '0')}`, ...fields }), redirect: 'manual',
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
const count = (raw: DatabaseSync, table: string, where = '1') => (raw.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n;
const owners = (raw: DatabaseSync, table: string) => raw.prepare(`SELECT DISTINCT hunt_id, person_id FROM ${table} ORDER BY 1, 2`).all().map((r) => ({ ...(r as object) }));

test('a write for a hunt the person isn\'t in is refused and saves nothing', async () => {
  const { env, raw } = await seeded();
  const r = await click(env, OWNER, '/p/p_1/react', { thumb: '1', hunt: MOMS, home: 'p_1' });
  assert.equal(r.status, 403);
  assert.match(await r.text(), /This house hunt isn't yours\./);
  for (const t of ['reactions', 'actions', 'steps', 'taps']) assert.equal(count(raw, t), 0, t);
});

test('a write is saved with its hunt and its person', async () => {
  const { env, raw } = await seeded();
  assert.equal((await click(env, MOM, '/p/p_1/react', { thumb: '1', hunt: MOMS, home: 'p_1' })).status, 200);
  assert.equal((await click(env, MOM, '/p/p_1/mark/light', { value: '1', hunt: MOMS, home: 'p_1' })).status, 200);
  assert.equal((await click(env, MOM, '/p/p_1/note', { body: 'Sunny kitchen', hunt: MOMS, home: 'p_1' })).status, 200);
  assert.equal((await click(env, MOM, '/p/p_1/status', { user_status: 'visiting', hunt: MOMS, home: 'p_1' })).status, 200);
  for (const t of ['reactions', 'marks', 'notes', 'steps', 'actions']) assert.deepEqual(owners(raw, t), [{ hunt_id: MOMS, person_id: MOM }], t);
  assert.throws(() => raw.prepare(`SELECT user_status FROM properties`), /no such column/, 'the home\'s old column is no one\'s step: renamed, nothing reads or writes it');
});

test('a queued tap with no hunt goes to the person\'s only hunt; with two hunts it is refused, nothing saved', async () => {
  const { env, raw } = await seeded({ helps: true });
  assert.equal((await click(env, MOM, '/p/p_1/react', { thumb: '1', home: 'p_1' })).status, 200);
  assert.deepEqual(owners(raw, 'reactions'), [{ hunt_id: MOMS, person_id: MOM }], 'Mom is in one hunt: hers');
  const r = await click(env, OWNER, '/p/p_2/react', { thumb: '-1', home: 'p_2' });
  assert.equal(r.status, 409);
  assert.match(await r.text(), /Reload this page: it is older than your house hunts\./);
  assert.equal(count(raw, 'reactions', `person_id = '${OWNER}'`), 0, 'the owner is in two hunts: nothing of his is saved');
});

test('a removed person\'s queued tap is refused, nothing saved', async () => {
  const { env, raw } = await seeded();
  raw.prepare(`UPDATE people SET removed_at = ? WHERE id = ?`).run(T0, MOM);
  const r = await click(env, MOM, '/p/p_1/react', { thumb: '1', hunt: MOMS, home: 'p_1' });
  assert.equal(r.status, 303, 'signed out');
  for (const t of ['reactions', 'actions', 'steps', 'taps']) assert.equal(count(raw, t), 0, t);
});

test('the owner\'s writes on a home leave another hunt\'s rows on it as they were', async () => {
  const { env, raw } = await seeded();
  // Mom's answer, mark, note, step and its click on p_1, in her hunt: written as her own taps would write them.
  const add = (table: string, row: Record<string, string | number>) =>
    raw.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row));
  add('reactions', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', verdict_id: 'p_1:r_1:final', at: T0 + 10, thumb: 1 });
  add('marks', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', category: 'light', value: -1, at: T0 + 11 });
  add('notes', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', at: T0 + 12, body: 'Hers' });
  add('steps', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', step: 'visiting', at: T0 + 13 });
  add('actions', { hunt_id: MOMS, person_id: MOM, at: T0 + 10, kind: 'react', property_id: 'p_1', data: '{"thumb":1,"because":null,"reason":null}', asked: 2, screen: '/p/p_1' });
  const hers = () => Object.fromEntries(['reactions', 'marks', 'notes', 'steps', 'actions'].map((t) =>
    [t, raw.prepare(`SELECT * FROM ${t} WHERE hunt_id = ? ORDER BY 1, 2, 3`).all(MOMS).map((r) => ({ ...(r as object) }))]));
  const before = hers();
  assert.ok(Object.values(before).every((rows) => rows.length === 1), 'Mom has one of each');
  const mine = (path: string, fields: Record<string, string>) => click(env, OWNER, path, { ...fields, hunt: OWNER_HUNT, home: 'p_1' });
  assert.equal((await mine('/p/p_1/react', { thumb: '1' })).status, 200);
  assert.equal((await mine('/p/p_1/mark/light', { value: '1' })).status, 200);
  assert.equal((await mine('/p/p_1/mark/light', { value: '0' })).status, 200, 'his mark taken away');
  assert.equal((await mine('/p/p_1/note', { body: 'His' })).status, 200);
  const at = (raw.prepare(`SELECT at FROM notes WHERE hunt_id = ? ORDER BY id DESC LIMIT 1`).get(OWNER_HUNT) as { at: number }).at;
  assert.equal((await mine('/p/p_1/unnote', { note_at: String(at) })).status, 200);
  assert.equal((await mine('/p/p_1/status', { user_status: 'offer' })).status, 200);
  assert.equal((await mine('/p/p_1/reason', { reason: 'price' })).status, 200);
  assert.equal((await mine('/p/p_1/react', { thumb: '-1' })).status, 200);
  const no = (raw.prepare(`SELECT at FROM reactions WHERE hunt_id = ? ORDER BY id DESC LIMIT 1`).get(OWNER_HUNT) as { at: number }).at;
  assert.equal((await mine('/p/p_1/undo', { at: String(no) })).status, 200, 'his no undone: his yes back');
  assert.equal((await mine('/p/p_1/react', { thumb: '0' })).status, 200, 'his answer taken back');
  assert.deepEqual(hers(), before, 'Mom\'s answer, mark, note, step and log are as they were');
});

// A tap names the verdict that was in front of whoever tapped (property.ts, verdict_id), and How the
// judges do counts each answer on it (judges.ts agreement). A verdict id is guessable (home:run:stage).
const HIS = 'p_1:r_1:final';   // the owner's hunt's verdict on p_1 (seedVerdicts)

test('a verdict a tap names is kept only when it is its hunt\'s own', async () => {
  const { env, raw } = await seeded();
  assert.equal(count(raw, 'verdicts', `id = '${HIS}' AND hunt_id = '${OWNER_HUNT}'`), 1);
  const named = (table: string) => raw.prepare(`SELECT verdict_id FROM ${table} WHERE hunt_id = ? ORDER BY id`).all(MOMS).map((r) => (r as { verdict_id: string | null }).verdict_id);
  // Mom's hunt has no verdict on p_1: the owner's, named with her answer and her mark, is none of hers.
  assert.equal((await click(env, MOM, '/p/p_1/react', { thumb: '1', hunt: MOMS, home: 'p_1', verdict_id: HIS })).status, 200);
  assert.equal((await click(env, MOM, '/p/p_1/mark/light', { value: '1', hunt: MOMS, home: 'p_1', verdict_id: HIS })).status, 200);
  assert.deepEqual(named('reactions'), [null], 'her answer is on no verdict');
  const clicks = named('actions');   // the answer, the step it took (watching), the mark
  assert.ok(clicks.length >= 2);
  assert.deepEqual(clicks, clicks.map(() => null), 'nor are her clicks');
  assert.equal((await agreement(env, MOMS)).answers, 0, 'and How the judges do counts nothing for her hunt');
  // Her hunt's own verdict, named, is kept; the owner's, named once hers is current, gives way to hers.
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES ('p_1:r_1:final:moms', ?, 'p_1', 'r_1', ?, 'final', 'maybe', 55, 'hers', ?, 'jv-moms', 'test')`).run(MOMS, T0 + 1, INPUT.hash);
  assert.equal((await click(env, MOM, '/p/p_1/react', { thumb: '-1', hunt: MOMS, home: 'p_1', verdict_id: 'p_1:r_1:final:moms' })).status, 200);
  assert.equal((await click(env, MOM, '/p/p_1/mark/outdoor', { value: '1', hunt: MOMS, home: 'p_1', verdict_id: HIS })).status, 200);
  assert.deepEqual(named('reactions'), [null, 'p_1:r_1:final:moms']);
  const since = named('actions').slice(clicks.length);
  assert.ok(since.length >= 2);
  assert.deepEqual(since, since.map(() => 'p_1:r_1:final:moms'), 'her clicks since are on her hunt\'s verdict: the one named, or the current one');
});

// A tap on a page drawn for a home the matcher has since merged away is saved on the home it became
// (property.ts postProperty); the verdict that page showed is the hunt's own on the merged-away home.
test('a tap on a page whose home has since been merged keeps the verdict it named', async () => {
  const { env, raw } = await seeded();
  raw.prepare(`UPDATE properties SET merged_into = 'p_2' WHERE id = 'p_1'`).run();
  assert.equal((await click(env, OWNER, '/p/p_1/react', { thumb: '1', hunt: OWNER_HUNT, home: 'p_1', verdict_id: HIS })).status, 200);
  assert.equal((await click(env, OWNER, '/p/p_1/mark/light', { value: '1', hunt: OWNER_HUNT, home: 'p_1', verdict_id: HIS })).status, 200);
  assert.deepEqual(raw.prepare(`SELECT property_id, verdict_id FROM reactions`).all().map((r) => ({ ...(r as object) })),
    [{ property_id: 'p_2', verdict_id: HIS }], 'on the home it became, with the verdict he saw');
  const clicks = raw.prepare(`SELECT kind, property_id, verdict_id FROM actions WHERE kind IN ('react', 'mark') ORDER BY id`).all().map((r) => ({ ...(r as object) }));
  assert.deepEqual(clicks, [{ kind: 'react', property_id: 'p_2', verdict_id: HIS }, { kind: 'mark', property_id: 'p_2', verdict_id: HIS }]);
  assert.equal((await agreement(env, OWNER_HUNT)).answers, 1, 'and How the judges do counts it');
});

test('a verdict a tap names on another home than the one it is written to is not kept', async () => {
  const { env, raw } = await seeded();
  const theirs = (raw.prepare(`SELECT id FROM verdicts WHERE property_id = 'p_2' AND hunt_id = ? AND current = 1`).get(OWNER_HUNT) as { id: string }).id;
  assert.equal((await click(env, OWNER, '/p/p_2/react', { thumb: '1', hunt: OWNER_HUNT, home: 'p_2', verdict_id: HIS })).status, 200);
  assert.deepEqual(raw.prepare(`SELECT property_id, verdict_id FROM reactions`).all().map((r) => ({ ...(r as object) })), [{ property_id: 'p_2', verdict_id: null }]);
  assert.equal((raw.prepare(`SELECT verdict_id FROM actions WHERE kind = 'react'`).get() as { verdict_id: string }).verdict_id, theirs, 'the click is on the verdict p_2 shows');
});

test('an answer stored on another hunt\'s verdict is not counted in this hunt\'s How the judges do', async () => {
  const { env, raw } = await seeded();
  raw.prepare(`INSERT INTO reactions (hunt_id, person_id, property_id, verdict_id, at, thumb) VALUES (?, ?, 'p_1', ?, ?, 1)`).run(MOMS, MOM, HIS, T0 + 5);
  assert.equal((await agreement(env, MOMS)).answers, 0);
  assert.equal((await agreement(env, OWNER_HUNT)).answers, 0, 'nor in the owner\'s: the answer is not his hunt\'s');
});
