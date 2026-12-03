// Each hunt's own counters, its own taste, and a welcome flag for each person. What a hunt keeps (its lists, its Unread) is worked out anew when that hunt answers, opens
// or is told, when the run writes homes, and when a home has news; an answer or an open in another
// hunt leaves it kept. Teach it your taste is each hunt's, and waits for the hunt's first verdict.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { changed, ofHunt, once } from './lib/cache.ts';
import { browse, get, INPUT, post, seedHunt, seedPerson, session, testDb } from './lib/testdb.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { claimOpportunities } from './push.ts';
import { unreadMarks, unreadOf } from './store.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** The statement that works out a list's homes (store.ts listsNow), and the one that works out Unread (store.ts UNREAD). */
const LIST = /SELECT p\.id, CASE WHEN p\.address_key IS NULL/;
const UNREAD = /\bnews AS \(/;
/** Today's row that offers to teach it the hunt's taste (pages/home.ts tasks). */
const TASTE_TASK = /<a class="task" href="\/taste">/;

function add(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}

const rows = (raw: DatabaseSync, sql: string): unknown[] => raw.prepare(sql).all().map((r) => ({ ...r }));

/** A home with one ad, judged `tier` in each of `hunts`. */
function home(raw: DatabaseSync, id: string, tier: string, score: number, hunts: string[]): void {
  add(raw, 'properties', { id, postcode: '2800', street: 'Voorbeeldstraat', number: id.slice(2), type: 'apartment', bedrooms: 2, living_m2: 80,
    price: 250_000, status: 'for_sale', first_seen: NOW - DAY, last_seen: NOW - DAY });
  add(raw, 'listings', { key: `site-a:${id}`, property_id: id, source: 'site-a', source_id: id, url: `https://x/${id}`, data: '{}',
    hash: 'h', row_hash: 'r', price: 250_000, first_seen: NOW - DAY, last_seen: NOW - DAY });
  for (const hunt of hunts) {
    add(raw, 'verdicts', { id: `${id}:r_0:final:${hunt}`, hunt_id: hunt, property_id: id, run_id: 'r_0', at: NOW - DAY, stage: 'final', tier, score,
      why: 'why', input_hash: INPUT.hash, judge_version: 'jv', models: 't' });
  }
}

/** The owner in his hunt; Mom & Dad's hunt, the two of them in it for themselves and the owner not in it.
 *  Three homes, judged in his hunt, and in theirs too when `momJudged`: p_1 an opportunity, p_2 and p_3 maybes. */
function two(o: { momJudged?: boolean } = {}): Made {
  const made = testDb();
  const { raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 1]] });
  add(raw, 'runs', { id: 'r_0', kind: 'normal', started: NOW - DAY, finished: NOW - DAY + MIN, status: 'done' });
  add(raw, 'inputs', { hash: INPUT.hash, json: INPUT.json, at: NOW - DAY });
  const hunts = o.momJudged ? [OWNER_HUNT, MOMS] : [OWNER_HUNT];
  home(raw, 'p_1', 'opportunity', 80, hunts);
  home(raw, 'p_2', 'maybe', 60, hunts);
  home(raw, 'p_3', 'maybe', 50, hunts);
  return made;
}

async function see(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person) } });
  assert.equal(res.status, 200, `${person} ${path}`);
  return res.text();
}

async function click(env: Env, person: string, path: string, fields: Record<string, string> = {}): Promise<Response> {
  return browse(env, path, { method: 'POST', redirect: 'manual', headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' },
    body: new URLSearchParams(fields) });
}

/** Whether `go` makes the database run a statement `match` names: a hook that stops counting once `go` is done. */
async function reads(made: Made, match: RegExp, go: () => Promise<unknown>): Promise<boolean> {
  const seen = { hit: false, live: true };
  made.between(match, async () => { if (seen.live) seen.hit = true; });
  await go();
  seen.live = false;
  return seen.hit;
}

const counter = (raw: DatabaseSync, hunt: string, what: 'answers' | 'unread'): number =>
  (raw.prepare(`SELECT ${what} AS n FROM hunt_versions WHERE hunt_id = ?`).get(hunt) as { n: number }).n;

const run = (id: string) => ({ id, kind: 'normal', started: NOW, finished: NOW, summary: null });

test('a hunt made later gets its counters', () => {
  const { raw } = testDb();
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  assert.deepEqual(rows(raw, `SELECT hunt_id, answers, unread FROM hunt_versions WHERE hunt_id = '${MOMS}'`), [{ hunt_id: MOMS, answers: 1, unread: 1 }]);
});

test('one hunt\'s answer leaves another hunt\'s kept lists as they are', async () => {
  const made = two({ momJudged: true });
  const { env } = made;
  await see(env, OWNER, '/all');
  assert.equal((await click(env, MOM, '/p/p_2/react', { thumb: '1', hunt: MOMS })).status, 303);
  assert.equal(await reads(made, LIST, () => see(env, OWNER, '/all')), false, 'his lists are kept through Mom\'s answer in her hunt');
  assert.equal((await click(env, OWNER, '/p/p_3/react', { thumb: '-1', hunt: OWNER_HUNT })).status, 303);
  assert.equal(await reads(made, LIST, () => see(env, OWNER, '/all')), true, 'his own answer has them worked out anew');
});

test('Mom\'s answer and Mom\'s open make her own hunt\'s lists and Unread work out anew', async () => {
  const made = two({ momJudged: true });
  const { env, raw } = made;
  // Two opportunities pushed in her hunt, which she has not answered: news to her.
  for (const id of ['p_1', 'p_3']) {
    add(raw, 'pushes', { hunt_id: MOMS, kind: 'opportunity', key: id, at: NOW - HOUR, sent_at: NOW - HOUR, title: 'Opportunity', message: '', click: `/p/${id}?via=push` });
  }
  const unread = async () => unreadOf(await unreadMarks(env, { person: MOM, hunt: MOMS }, Date.now()), Date.now()).map((u) => u.id).sort();

  await see(env, MOM, '/all');
  assert.equal(await reads(made, LIST, () => see(env, MOM, '/all')), false, 'kept while nothing changes');
  assert.deepEqual(await unread(), ['p_1', 'p_3']);
  const answers = counter(raw, MOMS, 'answers');
  assert.equal((await click(env, MOM, '/p/p_1/react', { thumb: '1', hunt: MOMS })).status, 303);
  assert.equal(counter(raw, MOMS, 'answers'), answers + 1, 'her answer moves her hunt\'s counter');
  assert.equal(await reads(made, LIST, () => see(env, MOM, '/all')), true, 'and her lists are worked out anew');
  assert.deepEqual(await unread(), ['p_3'], 'an opportunity she answered is news no more');

  const opened = counter(raw, MOMS, 'unread');
  await see(env, MOM, '/p/p_3');
  assert.equal(counter(raw, MOMS, 'unread'), opened + 1, 'her open moves her hunt\'s Unread, once for the home');
  assert.deepEqual(await unread(), [], 'and the home she opened is read');
});

test('one hunt\'s open leaves another hunt\'s Unread kept', async () => {
  const made = two({ momJudged: true });
  const { env, raw } = made;
  await see(env, OWNER, '/');
  const [his, hers] = [counter(raw, OWNER_HUNT, 'unread'), counter(raw, MOMS, 'unread')];
  await see(env, MOM, '/p/p_2');
  assert.deepEqual([counter(raw, OWNER_HUNT, 'unread'), counter(raw, MOMS, 'unread')], [his, hers + 1], 'her open is her hunt\'s alone');
  assert.equal(await reads(made, UNREAD, () => see(env, OWNER, '/')), false, 'his Unread is kept through it');
});

test('the run\'s ingest and an event on a home work out every hunt\'s numbers anew', async () => {
  const made = two({ momJudged: true });
  const { env, raw } = made;
  for (const person of [OWNER, MOM]) await see(env, person, '/all');
  assert.equal((await post(env, '/api/ingest', { run: run('r_1'), properties: [{ id: 'p_2', postcode: '2800', price: 240_000, status: 'for_sale' }] })).status, 200);
  for (const person of [OWNER, MOM]) assert.equal(await reads(made, LIST, () => see(env, person, '/all')), true, `${person}'s lists after the run wrote a home`);

  for (const person of [OWNER, MOM]) await see(env, person, '/');
  const news = () => (raw.prepare(`SELECT news FROM data_version`).get() as { news: number }).news;
  const was = news();
  const event = { property_id: 'p_2', listing_key: 'site-a:p_2', at: NOW, kind: 'price', old: '250000', new: '240000' };
  assert.equal((await post(env, '/api/ingest', { run: run('r_2'), events: [event] })).status, 200);
  assert.equal(news(), was + 1, 'news on a home moves the counter every hunt\'s Unread is kept under');
  for (const person of [OWNER, MOM]) assert.equal(await reads(made, UNREAD, () => see(env, person, '/')), true, `${person}'s Unread after news on a home`);
});

test('the old counters stand still', async () => {
  // Nothing moves data_version's answers or unread: each hunt's counters, and each reader's own, say what
  // changed. Opens and actions move a hunt's unread too, which an older Worker kept Unread under; pushes
  // move it and `pushed`.
  const made = two({ momJudged: true });
  const { env, raw } = made;
  const old = () => ({ ...(raw.prepare(`SELECT answers, unread FROM data_version`).get() as { answers: number; unread: number }) });
  const hunt = () => ({ ...(raw.prepare(`SELECT answers, unread, pushed FROM hunt_versions WHERE hunt_id = ?`).get(MOMS) as { answers: number; unread: number; pushed: number }) });
  const reader = () => (raw.prepare(`SELECT unread FROM reader_versions WHERE hunt_id = ? AND person_id = ?`).get(MOMS, MOM) as { unread: number } | undefined)?.unread ?? 0;
  const news = () => (raw.prepare(`SELECT news FROM data_version`).get() as { news: number }).news;
  const was = old();
  let h = hunt();
  let r = reader();
  assert.equal((await click(env, MOM, '/p/p_2/react', { thumb: '1', hunt: MOMS })).status, 303);
  let is = hunt();
  assert.ok(is.answers > h.answers && is.unread > h.unread && is.pushed === h.pushed && reader() - r === is.unread - h.unread,
    `an answer, and its actions: ${JSON.stringify([h, is, r, reader()])}`);
  h = is; r = reader();
  await see(env, MOM, '/p/p_3');
  assert.deepEqual([hunt(), reader()], [{ ...h, unread: h.unread + 1 }, r + 1], 'an open');
  h = hunt(); r = reader();
  add(raw, 'pushes', { hunt_id: MOMS, kind: 'opportunity', key: 'p_1', at: NOW, title: 'Opportunity', message: '', click: '/p/p_1?via=push' });
  assert.deepEqual([hunt(), reader()], [{ ...h, unread: h.unread + 1, pushed: h.pushed + 1 }, r], 'a push of an opportunity');
  h = hunt();
  const n = news();
  assert.equal((await post(env, '/api/ingest', { run: run('r_1'), events: [{ property_id: 'p_2', listing_key: 'site-a:p_2', at: NOW, kind: 'gone', old: null, new: 'missing' }] })).status, 200);
  assert.equal(news(), n + 1, 'news on a home: news alone');
  assert.deepEqual([hunt(), reader()], [h, r], 'and no hunt\'s counters');
  assert.deepEqual(old(), was, 'data_version\'s answers and unread are as they were');
});

test('Teach it your taste is each hunt\'s', async () => {
  const made = two({ momJudged: true });
  const { env, raw } = made;
  assert.match(await see(env, MOM, '/'), TASTE_TASK, 'Mom\'s Today offers to teach it her hunt\'s taste');
  assert.match(await see(env, MOM, '/taste'), /action="\/taste\/finish"/, 'and her taste page offers Finish');
  const meta = async () => (await get(env, '/api/state?kind=meta')).json();
  const his = async () => ({ meta: await meta(), gate: await claimOpportunities(env, NOW),
    pushes: rows(raw, `SELECT key, title FROM pushes WHERE hunt_id = '${OWNER_HUNT}' ORDER BY key`) });
  const before = await his();

  assert.equal((await click(env, MOM, '/taste/finish')).status, 303);
  const set = rows(raw, `SELECT id, calibrated_at FROM hunts ORDER BY id`) as Array<{ id: string; calibrated_at: number | null }>;
  assert.deepEqual(set.map((h) => [h.id, h.calibrated_at !== null]), [[MOMS, true], [OWNER_HUNT, false]], 'her hunt\'s taste is taught, and only hers');
  assert.deepEqual(rows(raw, `SELECT hunt_id, key, title FROM pushes WHERE kind = 'opportunity' ORDER BY hunt_id, key`),
    [{ hunt_id: MOMS, key: 'p_1', title: 'Seen while calibrating' }], 'what she saw as an opportunity is told in her hunt');
  assert.deepEqual(await his(), before, 'his pushes, his push gate and kind=meta are as they were');

  assert.equal((await click(env, MOM, '/taste/finish')).status, 303);
  assert.deepEqual(rows(raw, `SELECT id, calibrated_at FROM hunts ORDER BY id`), set, 'a second Finish changes nothing');
  assert.deepEqual(rows(raw, `SELECT hunt_id, person_id FROM actions WHERE kind = 'calibrated'`), [{ hunt_id: MOMS, person_id: MOM }], 'and logs nothing');
});

test('Teach it your taste waits for the hunt\'s first verdict', async () => {
  const made = two();   // Mom's hunt has judged nothing yet
  const { env, raw } = made;
  assert.doesNotMatch(await see(env, MOM, '/'), TASTE_TASK, 'nothing judged, nothing to teach');
  assert.doesNotMatch(await see(env, MOM, '/taste'), /taste\/finish/, 'and no Finish');
  assert.equal((await click(env, MOM, '/taste/finish')).status, 303);
  assert.deepEqual(rows(raw, `SELECT id, calibrated_at FROM hunts WHERE id = '${MOMS}'`), [{ id: MOMS, calibrated_at: null }], 'a Finish sent anyway changes nothing');
  assert.deepEqual(rows(raw, `SELECT kind FROM actions WHERE kind = 'calibrated'`), [], 'and logs nothing');
  assert.deepEqual(rows(raw, `SELECT key FROM pushes`), []);
});

test('a member\'s taste page speaks of pushes, to each of its people', async () => {
  // Every taught hunt is pushed, so every hunt's Finish turns its pushes on.
  const made = two({ momJudged: true });
  const { env } = made;
  const finish = /<section class="finish">[\s\S]*?<\/section>/.exec(await see(env, MOM, '/taste'))?.[0] ?? '';
  assert.match(finish, /<button class="btn line">Done, turn pushes on<\/button>/);
  assert.match(finish, /From then on, each of you gets a push for each new opportunity, on a phone with notifications on\./, 'Mom & Dad\'s is shared');
  assert.equal((await click(env, MOM, '/taste/finish')).status, 303);
  const after = await see(env, MOM, '/taste');
  assert.match(after, /reacted to so far\. Done, so new opportunities reach your phones\.<\/p>/);
  // The owner's says what it did.
  const his = await see(env, OWNER, '/taste');
  assert.match(his, /Done, turn pushes on/);
  assert.match(his, /From then on the run sends a push to your phone for each new opportunity\./);
});

test('a key of a hunt cannot be kept on data alone, and a key of no hunt on answers', async () => {
  const { env } = testDb();
  await assert.rejects(once(env, ofHunt(OWNER_HUNT, 'x'), 'data', async () => 1), /data/);
  await assert.rejects(once(env, 'x', 'answers', async () => 1), /hunt/);
  await assert.rejects(once(env, 'x', 'unread', async () => 1), /hunt/);
  assert.equal(await once(env, 'x', 'data', async () => 1), 1);
  assert.equal(await once(env, ofHunt(OWNER_HUNT, 'x'), 'answers', async () => 2), 2);
});

test('a writer that moves another hunt\'s counter fails the harness', async () => {
  const made = two({ momJudged: true });
  const { env } = made;
  let at = 0;
  const answer = (hunt: string) => env.DB.prepare(`INSERT INTO reactions (property_id, at, thumb, hunt_id, person_id) VALUES ('p_2', ?, 1, ?, ?)`).bind(++at, hunt, MOM);
  await assert.rejects(env.DB.batch([answer(MOMS), changed(env.DB, 'answers', OWNER_HUNT)]), /did not say so/, 'her answer, said as his hunt\'s');
  await env.DB.batch([answer(MOMS), changed(env.DB, 'answers', MOMS)]);
  await env.DB.batch([answer(MOMS), changed(env.DB, 'data')]);
  const stations = env.DB.prepare(`UPDATE hunts SET stations = '[]' WHERE id = ?`).bind(MOMS);
  await assert.rejects(env.DB.batch([stations, changed(env.DB, 'answers', OWNER_HUNT)]), /did not say so/, 'a hunt\'s numbers are its own');
});
