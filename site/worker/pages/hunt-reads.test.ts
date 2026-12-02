// What is read is per person, home and hunt: one person's open, Mark
// as unread or Mark all read never reads or unreads a home for anyone else; opening a home reads it
// in each of the person's hunts; Mark all read clears only its own hunt. Today's Unread draws each
// home as its hunt sees it. A link from another site opens a home without reading it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, seedHunt, seedPerson, session, testDb } from '../lib/testdb.ts';
import { unreadMarks, unreadOf } from '../store.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const NOW = Date.now();
const H = 3_600_000;
const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Env = Parameters<typeof browse>[0];

/** p_1, judged an opportunity for the owner's hunt ten days ago, its opportunity claimed an hour
 *  ago in each hunt of `hunts`; and Mom, in a hunt of her own (the owner in it too with `helps`). */
function seeded(hunts: string[], helps = false) {
  const made = testDb();
  const { raw } = made;
  const seen = NOW - 10 * 24 * H;
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES ('p_1', '2800', 'Teststraat', '1', 'apartment', 2, 400000, 95, 'for_sale', ?, ?)`).run(seen, seen);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES ('p_1:r_0:final', 'p_1', 'r_0', ?, 'final', 'opportunity', 80, 'why', ?, 'jv', 't')`).run(seen, INPUT.hash);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], ...(helps ? [[OWNER, false, 2] as [string, boolean, number]] : [])] });
  for (const hunt of hunts) {
    raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click) VALUES (?, 'opportunity', 'p_1', ?, ?, 'Opportunity', 'pushed', '/p/p_1?via=push')`)
      .run(hunt, NOW - H, NOW - H);
  }
  return made;
}

const as = async (env: Env, person: string, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
/** The homes Today shows `person` as unread: each row with its dot. */
const unreadToday = async (env: Env, person: string) =>
  [...new Set([...(await (await as(env, person, '/')).text()).matchAll(/id="rm-(p_[a-z0-9_]+)" data-part data-home="[^"]*"><i class="udot"/g)].map((m) => m[1]!))];
const post = (env: Env, person: string, path: string, fields: Record<string, string>) =>
  as(env, person, path, { method: 'POST', body: new URLSearchParams(fields) });
const opensOf = (raw: DatabaseSync) => raw.prepare(`SELECT person_id, hunt_id FROM opens ORDER BY person_id, hunt_id`).all().map((r) => ({ ...(r as object) }));

test('Mom opening a home leaves it unread for the owner', async () => {
  const { env } = seeded([OWNER_HUNT, MOMS]);
  assert.deepEqual(await unreadToday(env, OWNER), ['p_1']);
  assert.deepEqual(await unreadToday(env, MOM), ['p_1'], 'her own hunt\'s opportunity');
  assert.equal((await as(env, MOM, '/p/p_1')).status, 200);
  assert.deepEqual(await unreadToday(env, MOM), [], 'read, for her');
  assert.deepEqual(await unreadToday(env, OWNER), ['p_1'], 'still unread for the owner');
});

test('opening a home reads it in each of the person\'s hunts, for them alone', async () => {
  const { env, raw } = seeded([OWNER_HUNT, MOMS], true);
  assert.equal((await as(env, OWNER, '/p/p_1')).status, 200);
  assert.deepEqual(opensOf(raw), [{ person_id: OWNER, hunt_id: MOMS }, { person_id: OWNER, hunt_id: OWNER_HUNT }], 'one open for each of his hunts');
  for (const hunt of [OWNER_HUNT, MOMS]) {
    assert.deepEqual(unreadOf(await unreadMarks(env, { person: OWNER, hunt }, NOW), NOW).map((u) => u.id), [], `read in ${hunt}`);
  }
  assert.deepEqual(unreadOf(await unreadMarks(env, { person: MOM, hunt: MOMS }, NOW), NOW).map((u) => u.id), ['p_1'], 'still unread for Mom');
});

test('Mark all read clears only its own hunt and person; Mark as unread is the person\'s own', async () => {
  const { env } = seeded([OWNER_HUNT, MOMS]);
  assert.equal((await post(env, MOM, '/read-all', { through: String(NOW), back: '/' })).status, 303);
  assert.deepEqual(await unreadToday(env, MOM), [], 'all read, for her');
  assert.deepEqual(await unreadToday(env, OWNER), ['p_1'], 'nothing read for the owner');
  assert.equal((await as(env, OWNER, '/p/p_1')).status, 200);
  assert.deepEqual(await unreadToday(env, OWNER), [], 'he read it');
  assert.equal((await post(env, MOM, '/p/p_1/read', { to: 'unread', home: 'p_1' })).status, 303);
  assert.deepEqual(await unreadToday(env, MOM), ['p_1'], 'her Mark as unread');
  assert.deepEqual(await unreadToday(env, OWNER), [], 'not his');
});

test('what is read keeps each unread home as its hunt sees it: its verdict and its step', async () => {
  const { env, raw } = seeded([MOMS]);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES ('p_1:r_0:final:moms', ?, 'p_1', 'r_0', ?, 'final', 'maybe', 55, 'hers', ?, 'jv', 't')`).run(MOMS, NOW - 2 * H, INPUT.hash);
  raw.prepare(`INSERT INTO steps (hunt_id, property_id, step, person_id, at) VALUES (?, 'p_1', 'visiting', ?, ?)`).run(MOMS, MOM, NOW - 2 * H);
  const [u] = unreadOf(await unreadMarks(env, { person: MOM, hunt: MOMS }, NOW), NOW);
  assert.deepEqual([u?.id, u?.card.tier, u?.card.user_status], ['p_1', 'maybe', 'visiting'], 'her verdict and her step');
  assert.deepEqual(unreadOf(await unreadMarks(env, { person: OWNER, hunt: OWNER_HUNT }, NOW), NOW), [], 'nothing of hers is news to the owner');
});

test('a link from another site opens a home without reading it; a push, a typed address or a tap here reads it', async () => {
  const { env, raw } = seeded([OWNER_HUNT]);
  assert.equal((await as(env, OWNER, '/p/p_1', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 200);
  assert.deepEqual(opensOf(raw), [], 'no open from another site');
  assert.deepEqual(await unreadToday(env, OWNER), ['p_1']);
  assert.equal((await as(env, OWNER, '/p/p_1?via=push', { headers: { 'sec-fetch-site': 'none' } })).status, 200);
  assert.deepEqual(opensOf(raw), [{ person_id: OWNER, hunt_id: OWNER_HUNT }]);
  assert.deepEqual(await unreadToday(env, OWNER), []);
});

test('two people in one hunt: each one\'s open, Mark as unread and Mark all read are their own', async () => {
  const DAD = 'u_dad0000000';
  const { env, raw } = seeded([MOMS]);
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  raw.prepare(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES (?, ?, 1, ?, 3)`).run(MOMS, DAD, OWNER);
  const both = async () => [await unreadToday(env, MOM), await unreadToday(env, DAD)];
  // Each step meets the other person with the home in the state the step must not change: unread
  // through the hunt's push alone, read by their own open, or read by their own Mark all read.
  assert.deepEqual(await both(), [['p_1'], ['p_1']]);
  assert.equal((await post(env, MOM, '/read-all', { through: String(NOW), back: '/' })).status, 303);
  assert.deepEqual(await both(), [[], ['p_1']], 'her Mark all read is hers alone');
  assert.equal((await as(env, DAD, '/p/p_1')).status, 200);
  assert.deepEqual(await both(), [[], []]);
  assert.equal((await post(env, DAD, '/p/p_1/read', { to: 'unread', home: 'p_1' })).status, 303);
  assert.deepEqual(await both(), [[], ['p_1']], 'his Mark as unread is his alone');
  assert.equal((await post(env, MOM, '/p/p_1/read', { to: 'unread', home: 'p_1' })).status, 303);
  assert.deepEqual(await both(), [['p_1'], ['p_1']]);
  assert.equal((await as(env, DAD, '/p/p_1')).status, 200);
  assert.deepEqual(await both(), [['p_1'], []], 'his open reads it for him alone');
});
