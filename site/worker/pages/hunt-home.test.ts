// A home's page is drawn for one house hunt: its
// answer, marks, notes, step, verdict and History are that hunt's alone. The link stays the same for
// everyone; each person sees their own hunt's view of the home.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, get, INPUT, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';

/** Inserts `row`'s keys and values into `table`. */
function addRow(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}

/** p_1 with the owner's own verdict, and Mom's hunt holding an answer, a mark, a note, a step, a
 *  verdict of its own and the click in its log, each on p_1. */
async function twoHunts() {
  const made = testDb();
  const { env, raw } = made;
  await seedVerdicts(env, [['p_1', 'maybe', 60, T0]]);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  addRow(raw, 'verdicts', { id: 'p_1:r_1:final:moms', hunt_id: MOMS, property_id: 'p_1', run_id: 'r_1', at: T0 + 1, stage: 'final', tier: 'opportunity',
    score: 91, why: 'MOMS-VERDICT', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  addRow(raw, 'reactions', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', verdict_id: 'p_1:r_1:final:moms', at: T0 + 2, thumb: 1 });
  addRow(raw, 'marks', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', category: 'light', value: 1, at: T0 + 3 });
  addRow(raw, 'notes', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', at: T0 + 4, body: 'MOMS-NOTE' });
  addRow(raw, 'steps', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', step: 'visiting', at: T0 + 5 });
  addRow(raw, 'actions', { hunt_id: MOMS, person_id: MOM, at: T0 + 2, kind: 'react', property_id: 'p_1', verdict_id: 'p_1:r_1:final:moms',
    data: '{"thumb":1,"because":"MOMS-CLICK","reason":null}', asked: 2, screen: '/p/p_1' });
  return made;
}

/** Lit controls in the page's markup: its script names the attribute too, in the selectors that find them. */
const pressed = (html: string) => (html.replace(/<script[\s\S]*?<\/script>/g, '').match(/aria-pressed="true"/g) ?? []).length;

test('a home shows only its hunt\'s answer, marks, notes, step, verdict and History', async () => {
  const { env } = await twoHunts();
  const html = await (await browse(env, '/p/p_1', { headers: { cookie: await session(env) } })).text();
  assert.match(html, /seeded/, 'the owner\'s own verdict');
  for (const theirs of ['MOMS-NOTE', 'MOMS-VERDICT', 'MOMS-CLICK']) assert.doesNotMatch(html, new RegExp(theirs), theirs);
  assert.equal(pressed(html), 0, 'no answer, mark or step of the owner\'s is lit');   // the step under his own yes: hunt-stands.test.ts
});

test('the same link drawn for Mom is her hunt\'s view of the home', async () => {
  const { env } = await twoHunts();
  const html = await (await browse(env, '/p/p_1', { headers: { cookie: await session(env, MOM) } })).text();
  for (const hers of ['MOMS-NOTE', 'MOMS-VERDICT']) assert.match(html, new RegExp(hers), hers);
  assert.doesNotMatch(html, /\bseeded\b/, 'not the owner\'s verdict');
  assert.match(html, /aria-pressed="true"[^>]*>Worth a visit/, 'her answer is lit');
  assert.match(html, /aria-pressed="true"[^>]*><i aria-hidden="true"><\/i>Visiting/, 'her step follows her yes');
});

test('the panel a tap redraws in place is the hunt\'s too', async () => {
  const { env } = await twoHunts();
  const html = await (await browse(env, '/p/p_1', { headers: { cookie: await session(env), 'x-live': '1' } })).text();
  assert.doesNotMatch(html, /MOMS-/);
  assert.equal(pressed(html), 0);
});

test('what the run reads of a home for the owner\'s hunt is that hunt\'s alone', async () => {
  const { env } = await twoHunts();
  const home = (await (await get(env, `/api/state?kind=home&id=p_1&hunt=${OWNER_HUNT}`)).json()) as Record<string, any>;
  assert.doesNotMatch(JSON.stringify(home), /moms|MOMS/i, 'nothing of Mom\'s hunt');
  assert.equal(home.verdict.id, 'p_1:r_1:final', 'the owner\'s current verdict');
  assert.deepEqual(home.answers, [], 'the owner never answered');
  assert.equal(home.property.user_status, null, 'and set no step');
});

test('Mom\'s rows name her hunt and her, never the owner\'s: the seed is what it says', async () => {
  const { raw } = await twoHunts();
  for (const t of ['reactions', 'marks', 'notes', 'steps', 'actions']) {
    assert.deepEqual(raw.prepare(`SELECT DISTINCT hunt_id, person_id FROM ${t}`).all().map((r) => ({ ...(r as object) })), [{ hunt_id: MOMS, person_id: MOM }], t);
  }
  assert.notEqual(MOMS, OWNER_HUNT);
  assert.notEqual(MOM, OWNER);
});

// ---------------------------------------------------------------- the step, the hunt's alone

test('every way a step changes writes the hunt\'s step, at the moment of the tap', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_1', 'maybe', 60, T0]]);
  const send = async (path: string, fields: Record<string, string>) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    const res = await browse(env, path, { method: 'POST', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
    assert.equal(res.status, 200, `${path} ${JSON.stringify(fields)}: ${(await res.text()).slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 2));   // each tap its own millisecond
  };
  // Each stage's step, and a time later than the stage before's: each tap is its own millisecond.
  let last = 0;
  const both = (what: string, step: string | null = null) => {
    const now = raw.prepare(`SELECT step, at FROM steps WHERE hunt_id = ? AND property_id = 'p_1'`).get(OWNER_HUNT) as { step: string | null; at: number } | undefined;
    if (what === 'nothing yet') return assert.equal(now, undefined, what);
    assert.equal(now?.step, step, what);
    assert.ok(now!.at > last, `${what}: at the moment of its tap`);
    last = now!.at;
  };
  const answer = () => (raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_1' AND undone_at IS NULL ORDER BY at DESC LIMIT 1`).get() as { at: number } | undefined)?.at;
  both('nothing yet');
  await send('/p/p_1/react', { thumb: '1', home: 'p_1' }); both('a yes: watching', 'watching');
  await send('/p/p_1/status', { user_status: 'visiting', home: 'p_1' }); both('visiting', 'visiting');
  await send('/p/p_1/status', { user_status: 'offer', home: 'p_1' }); both('an offer', 'offer');
  await send('/p/p_1/react', { thumb: '-1', home: 'p_1' }); both('a no in place of the yes: passed', 'passed');
  await send('/p/p_1/undo', { at: String(answer()), home: 'p_1' }); both('its Undo: the offer back', 'offer');
  await send('/p/p_1/react', { thumb: '0', home: 'p_1' }); both('the yes taken back: no step, and when', null);
  assert.equal((raw.prepare(`SELECT step FROM steps WHERE hunt_id = ? AND property_id = 'p_1'`).get(OWNER_HUNT) as { step: unknown }).step, null,
    'a step taken away keeps its row and its time');
});
