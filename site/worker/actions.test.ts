// Everything he does on the site is kept as he did it: one row per click, never changed, never
// deleted, each pointing at the verdict he was looking at. The run learns from this log and from
// nothing else.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cron } from './push.ts';
import { browse, get, INPUT, ntfyInbox, OWNERS, post, seedVerdicts, session, stepNow, T0, testDb, verdict } from './lib/testdb.ts';
import { ASKED, CONTRACT, markCalibrated, reactedCount } from './store.ts';
import { OWNER_HUNT } from './people.ts';

type Env = Parameters<typeof browse>[0];
const inbox = ntfyInbox();
const click = async (env: Env, path: string, fields: Record<string, string> = {}) => browse(env, path, {
  method: 'POST', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' }, body: new URLSearchParams(fields) });
const see = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const log = async (env: Env, after = 0) => (await (await get(env, `/api/actions?after=${after}`)).json()) as { rows: any[]; next: number | null; asked: number };
const V = 'p_a:r_1:final';

test('every click is one row in the log, with the verdict he was looking at', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000]]);
  raw.exec(`INSERT INTO proposals (id, at, diff, rationale, base_version) VALUES ('pr_1', 1, '+ a garage matters', 'three homes', 2)`);

  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', verdict_id: V, back: '/' })).status, 303);
  const no = (raw.prepare('SELECT at FROM reactions').get() as any).at;
  await click(env, '/p/p_a/reason', { reason: 'price' });
  await click(env, '/p/p_a/undo', { at: String(no) });
  await click(env, '/p/p_a/react', { thumb: '1', because: 'the light', verdict_id: V });
  const yes = (raw.prepare('SELECT at FROM reactions WHERE thumb = 1').get() as any).at;
  await click(env, '/p/p_a/status', { user_status: 'visiting' });
  await click(env, '/p/p_a/note', { body: 'call the agent on Monday' });
  await click(env, '/preferences/pr_1', { decision: 'accepted' });
  await click(env, '/calibrate/finish');
  await click(env, '/calibrate/finish');                                    // pressed twice: said once

  const { rows, asked } = await log(env);
  assert.equal(asked, ASKED);
  assert.deepEqual(rows.map((r) => [r.kind, r.property_id, r.verdict_id, r.data]), [
    ['react', 'p_a', V, { thumb: -1, because: null, reason: null }],
    ['reason', 'p_a', V, { reason: 'price', reaction_at: no }],
    ['undo', 'p_a', V, { reaction_at: no, how: 'undo', restores: null }],
    ['react', 'p_a', V, { thumb: 1, because: 'the light', reason: null }],
    ['status', 'p_a', V, { from: null, to: 'watching', cause: 'worth_a_visit' }],
    ['status', 'p_a', V, { from: 'watching', to: 'visiting', cause: 'chosen' }],
    ['note', 'p_a', V, { body: 'call the agent on Monday' }],
    ['decide', null, null, { proposal_id: 'pr_1', decision: 'accepted' }],
    ['calibrated', null, null, { reacted: 1 }],
  ]);
  assert.ok(rows.every((r, i) => r.asked === ASKED && r.at > 0 && (i === 0 || r.id > rows[i - 1].id)), 'in order, each with the version of the questions');
  assert.equal(rows[0].screen, '/', 'where he was');
  assert.equal(yes > 0, true);

  // The run reads on from where it stopped: nothing twice, nothing missed.
  const rest = await log(env, rows[5].id);
  assert.deepEqual(rest.rows.map((r) => r.kind), ['note', 'decide', 'calibrated']);
  assert.equal(rest.next, null);
  assert.equal((await browse(env, '/api/actions?after=0')).status, 401, 'the run\'s door, not his');
  assert.equal((await get(env, '/api/actions?after=x')).status, 400);
  assert.equal((await get(env, '/api/reactions?since=0')).status, 404, 'the log replaced it');
});

test('the log cannot be changed or emptied, and what the run sends never touches it or what he set', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  await click(env, '/p/p_a/react', { thumb: '1', verdict_id: V });
  await click(env, '/p/p_a/note', { body: 'mine' });
  assert.throws(() => raw.exec(`UPDATE actions SET data = '{}'`), /never changed/);
  assert.throws(() => raw.exec(`DELETE FROM actions`), /never deleted/);
  const before = JSON.stringify(raw.prepare('SELECT * FROM actions ORDER BY id').all());

  // A newer run rewrites the home, judges it again and finds it is the same home as another.
  const run = { id: 'r_9', kind: 'normal', started: T0, finished: T0 + 1 };
  const res = await post(env, '/api/ingest', { run, properties: [{ id: 'p_a', price: 1, street: 'Elsewhere', status: 'under_option' }],
    inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'no', score: 5, why: 'the judge changed its mind' })] });
  assert.equal(res.status, 200, await res.clone().text());
  // The home he answered on is the one that stays: a merge that would take it away is not made, and the run is told.
  const away = await post(env, '/api/ingest', { run: { ...run, id: 'r_10', started: T0 + 5, finished: T0 + 6 }, merges: [{ from: 'p_a', into: 'p_b' }] });
  assert.equal(away.status, 200);
  const held = ((await away.json()) as { held: Array<{ kind: string; his: string; reason: string }> }).held;
  assert.deepEqual(held.map((h) => [h.kind, h.his]), [['merge', 'acted']]);
  assert.match(held[0]!.reason, /must be the one that stays/);
  assert.equal((raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_a'`).get() as { merged_into: string | null }).merged_into, null);
  // The other home merged into it: nothing he did moves, since it was all done on the home that stays.
  const into = await post(env, '/api/ingest', { run: { ...run, id: 'r_10', started: T0 + 5, finished: T0 + 6 }, merges: [{ from: 'p_b', into: 'p_a' }] });
  assert.equal(into.status, 200, await into.clone().text());

  assert.equal(JSON.stringify(raw.prepare('SELECT * FROM actions ORDER BY id').all()), before, 'the log still says p_a, as he saw it');
  const kept = raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_a'`).get() as any;
  assert.deepEqual([stepNow(raw, 'p_a'), kept.merged_into], ['watching', null], 'his status is where he set it');
  assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM reactions WHERE property_id = 'p_a' AND thumb = 1`).get() as any).n, 1);
  assert.equal((raw.prepare(`SELECT body FROM notes WHERE property_id = 'p_a'`).get() as any).body, 'mine');
});

test('an Undo and a reason given later both reach the run, and an undone answer counts nowhere', async () => {
  const { env, raw } = testDb();
  inbox.length = 0;
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000]]);
  await markCalibrated(env, OWNERS, 500);                                           // before anything: nothing is marked as told
  raw.exec(`DELETE FROM pushes`);
  await click(env, '/p/p_a/react', { thumb: '-1', verdict_id: V });
  const at = (raw.prepare('SELECT at FROM reactions').get() as any).at;
  const read = await log(env);                                              // the run reads: one "no"
  const cursor = read.rows.at(-1).id;
  assert.equal(await reactedCount(env, OWNER_HUNT), 1);
  assert.ok(!(await see(env, '/')).includes('p=p_a'), 'off his home screen');
  const told = () => inbox.filter((m) => m.title.startsWith('Opportunity')).length;
  await cron(env, T0);
  assert.equal(told(), 0, 'a home he turned down is not pushed');

  await click(env, '/p/p_a/reason', { reason: 'location' });               // days later, a reason
  assert.deepEqual((await log(env, cursor)).rows.map((r) => [r.kind, r.data.reason]), [['reason', 'location']]);
  await click(env, '/p/p_a/undo', { at: String(at) });                      // and then he takes it back
  await click(env, '/p/p_a/undo', { at: String(at) });                      // twice
  assert.deepEqual((await log(env, cursor)).rows.map((r) => r.kind), ['reason', 'undo'], 'the run hears of the undo, once');

  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM reactions').get() as any).n, 1, 'the answer is kept, marked undone');
  assert.equal(await reactedCount(env, OWNER_HUNT), 0);
  const page = await see(env, '/p/p_a');
  assert.ok(page.includes('Not for me') && !page.includes('Not for you'), 'the question is open again');
  assert.ok((await see(env, '/')).includes('p=p_a'), 'back on his home screen');
  assert.equal((await click(env, '/p/p_a/reason', { reason: 'price' })).status, 400, 'no answer to give a reason for');
  await cron(env, T0);
  assert.equal(told(), 1, 'and now it may be pushed');
});

test('a reason must fit the answer it explains', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', reason: 'garden' })).status, 400, 'a garden is not a reason against');
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', reason: 'too_small' })).status, 303);
  assert.equal((await click(env, '/p/p_a/reason', { reason: 'light' })).status, 400);
  assert.equal((await click(env, '/p/p_a/reason', { reason: 'price' })).status, 303);
  assert.equal((await click(env, '/p/p_a/react', { thumb: '1' })).status, 303);
  assert.equal((await click(env, '/p/p_a/reason', { reason: 'too_small' })).status, 400);
  assert.equal((await click(env, '/p/p_a/reason', { reason: 'light' })).status, 303);
  assert.equal((await click(env, '/p/p_a/status', { user_status: 'dreaming' })).status, 400);
  assert.deepEqual((await log(env)).rows.map((r) => [r.kind, r.kind === 'status' ? r.data.to : r.data.reason]),
    // A yes in place of the no takes the no back in the same tap: a home has one answer at most.
    [['react', 'too_small'], ['reason', 'price'], ['undo', undefined], ['react', null], ['status', 'watching'], ['reason', 'light']], 'a refused click leaves no row');
});

test('the site and the run agree on a contract version, or the batch is refused', async () => {
  const { env } = testDb();
  const meta = await (await get(env, '/api/state?kind=meta')).json() as any;
  assert.equal(meta.contract, CONTRACT);
  const run = { id: 'r_1', kind: 'normal', started: T0, finished: T0 };
  assert.equal((await post(env, '/api/ingest', { contract: CONTRACT, run })).status, 200);
  const old = await post(env, '/api/ingest', { contract: CONTRACT + 1, run });
  assert.equal(old.status, 400);
  assert.match(((await old.json()) as any).error, /contract/);
});
