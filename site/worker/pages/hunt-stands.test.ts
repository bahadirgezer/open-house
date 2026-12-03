// What stands on a home, and what speaks for it, is its hunt's alone: the times a tap names (store.ts STANDS), the step lit under an answer, the verdict, and the
// answers of an ad joined into the home. Another hunt's rows on the same home are there in every
// test below, including what they took back, which STANDS reads too.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, get, INPUT, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { answersThatCount } from '../store.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';

function addRow(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}

/** p_1, judged for the owner's hunt; Mom in a hunt of her own with its verdict on p_1, her answer,
 *  mark, note, step and click, and what she took back: an answer, and a mark (an action, no row). */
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
  addRow(raw, 'reactions', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', at: T0 + 1, thumb: -1, undone_at: T0 + 7, undone_by: 'answer' });
  addRow(raw, 'actions', { hunt_id: MOMS, person_id: MOM, at: T0 + 6, kind: 'mark', property_id: 'p_1', data: '{"category":"outdoor","value":0}', asked: 2, screen: '/p/p_1' });
  return made;
}

/** The owner's page of p_1, or with x-live, the panel a tap redraws. */
const owner = async (env: Parameters<typeof session>[0], extra: Record<string, string> = {}) =>
  (await browse(env, '/p/p_1', { headers: { cookie: await session(env), ...extra } })).text();

test('the panel a tap redraws in place shows no other hunt\'s step', async () => {
  const { env } = await twoHunts();
  assert.match(await owner(env, { 'x-live': '1' }), /<span id="mine-p_1" data-part data-home="p_1" hidden><\/span>/);
});

test('the owner\'s forms name only what stands in the owner\'s hunt', async () => {
  const { env } = await twoHunts();
  for (const html of [await owner(env), await owner(env, { 'x-live': '1' })]) {
    const was = [...html.matchAll(/name="was" value="([^"]*)"/g)].map((m) => m[1]);
    assert.ok(was.length >= 9, `the answer and the eight sides each name what stands: ${was.length}`);
    assert.deepEqual(was.filter(Boolean), [], 'nothing stands for the owner');
  }
});

test('under the owner\'s own yes, the step lit and named is the owner\'s', async () => {
  const { env, raw } = await twoHunts();
  addRow(raw, 'reactions', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', verdict_id: 'p_1:r_1:final', at: T0 + 8, thumb: 1 });
  addRow(raw, 'steps', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', step: 'watching', at: T0 + 8 });
  raw.prepare(`UPDATE steps SET step = 'offer', at = ? WHERE hunt_id = ?`).run(T0 + 9, MOMS);   // Mom's step, later than the owner's
  const then = (await owner(env)).match(/<form class="then"[\s\S]*?<\/form>/)?.[0] ?? '';
  assert.match(then, /aria-pressed="false"[^>]*><i aria-hidden="true"><\/i>Visiting/);
  assert.match(then, /aria-pressed="false"[^>]*><i aria-hidden="true"><\/i>Offer made/);
  assert.match(then, new RegExp(`name="was" value="${T0 + 8}"`), 'what stands for the owner\'s step is the owner\'s own time');
});

test('a tap of the owner\'s naming nothing is applied whatever another hunt holds on the home', async () => {
  const { env, raw } = await twoHunts();
  const cookie = await session(env);
  // The step first: once the owner has answered, a step naming nothing is stale by design (STANDS.step).
  for (const [path, fields] of [['/p/p_1/status', { user_status: 'offer' }], ['/p/p_1/react', { thumb: '-1' }], ['/p/p_1/mark/light', { value: '-1' }],
    ['/p/p_1/mark/outdoor', { value: '1' }]] as const) {
    const body = new FormData();
    for (const [k, v] of Object.entries({ ...fields, home: 'p_1', was: '', hunt: OWNER_HUNT })) body.append(k, v);
    assert.equal((await browse(env, path, { method: 'POST', body, headers: { cookie, 'sec-fetch-site': 'same-origin', 'x-live': '1' } })).status, 200, path);
  }
  const own = (sql: string) => raw.prepare(sql).all(OWNER_HUNT).map((r) => ({ ...(r as object) }));
  assert.deepEqual(own(`SELECT step FROM steps WHERE hunt_id = ?`), [{ step: 'offer' }], 'the step');
  assert.deepEqual(own(`SELECT thumb FROM reactions WHERE hunt_id = ? AND undone_at IS NULL`), [{ thumb: -1 }], 'the answer');
  assert.deepEqual(own(`SELECT category, value FROM marks WHERE hunt_id = ? ORDER BY category`), [{ category: 'light', value: -1 }, { category: 'outdoor', value: 1 }], 'the marks');
});

test('where only another hunt has a current verdict, the owner\'s page and the run see none', async () => {
  const { env, raw } = await twoHunts();
  raw.prepare(`UPDATE verdicts SET current = 0 WHERE hunt_id = ?`).run(OWNER_HUNT);
  const home = (await (await get(env, `/api/state?kind=home&id=p_1&hunt=${OWNER_HUNT}`)).json()) as Record<string, any>;
  assert.equal(home.verdict, null);
  const html = await owner(env);
  assert.match(html, /Not judged yet/);
  assert.doesNotMatch(html, /MOMS-VERDICT/);
});

test('the verdict an answer was given under is the hunt\'s own', async () => {
  const { env, raw } = await twoHunts();
  addRow(raw, 'verdicts', { id: 'p_1:r_0:final:moms', hunt_id: MOMS, property_id: 'p_1', run_id: 'r_1', at: T0, stage: 'final', tier: 'opportunity',
    score: 93, why: 'old', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test', current: 0 });
  addRow(raw, 'reactions', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', verdict_id: 'p_1:r_0:final:moms', at: T0 + 8, thumb: 1 });
  assert.doesNotMatch(await owner(env), /Judged again since your answer/);
});

/** p_2 joined into p_1 at T0+20 (an ad found to be the same home). */
async function joined() {
  const made = await twoHunts();
  await seedVerdicts(made.env, [['p_2', 'maybe', 55, T0]]);
  made.raw.prepare(`UPDATE properties SET merged_into = 'p_1' WHERE id = 'p_2'`).run();
  made.raw.exec(`INSERT INTO joins (at, kind, kept, absorbed, who, listings) VALUES (${T0 + 20}, 'join', 'p_1', 'p_2', 'him', '[]')`);
  return made;
}
const said = (raw: DatabaseSync, hunt: string, home: string, at: number, thumb: number) =>
  addRow(raw, 'reactions', { hunt_id: hunt, person_id: hunt === MOMS ? MOM : OWNER, property_id: home, at, thumb });

test('another hunt\'s answer on a joined ad is not the owner\'s, and does not speak for the owner\'s', async () => {
  const { env, raw } = await joined();
  said(raw, OWNER_HUNT, 'p_2', T0 + 10, 1);   // the owner, on the ad before the join
  said(raw, MOMS, 'p_2', T0 + 15, -1);        // Mom, on the same ad
  said(raw, MOMS, 'p_1', T0 + 30, -1);        // Mom, on the home after the join
  assert.deepEqual(await answersThatCount(env, OWNER_HUNT, 'p_1'), [{ id: 'p_2', thumb: 1 }]);
  assert.match(await owner(env), /you answered worth a visit: that answer stands for this home/);
});

test('another hunt\'s last word on a joined ad does not bring the owner\'s back', async () => {
  const { env, raw } = await joined();
  said(raw, OWNER_HUNT, 'p_2', T0 + 10, -1);  // the owner, on the ad before the join
  said(raw, OWNER_HUNT, 'p_1', T0 + 30, 1);   // the owner, on the home after: it speaks for the ad
  said(raw, MOMS, 'p_2', T0 + 40, 1);         // Mom, on the ad itself, later still
  assert.deepEqual(await answersThatCount(env, OWNER_HUNT, 'p_1'), [{ id: 'p_1', thumb: 1 }]);
});

test('another hunt\'s note on a joined ad is not in the owner\'s History', async () => {
  const { env, raw } = await joined();
  addRow(raw, 'actions', { hunt_id: MOMS, person_id: MOM, at: T0 + 25, kind: 'note', property_id: 'p_2', data: '{"body":"MOMS-AD-NOTE"}', asked: 2, screen: '/p/p_2' });
  assert.doesNotMatch(await owner(env), /MOMS-AD-NOTE/);
});

test('the run reads the owner\'s step from steps', async () => {
  const { env, raw } = await twoHunts();
  addRow(raw, 'steps', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', step: 'offer', at: T0 + 9 });
  const home = (await (await get(env, `/api/state?kind=home&id=p_1&hunt=${OWNER_HUNT}`)).json()) as Record<string, any>;
  assert.equal(home.property.user_status, 'offer');
});
