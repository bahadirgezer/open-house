// Pushes by share: where a share puts the line, on a made-up hunt of 2.000 homes; the step before each claim, up at
// once and down one a day, sparing what was claimed and pushing nothing old; what it reads; and the owner's choice of
// four.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { claimOpportunities, morning } from './push.ts';
import { cleanShare, lineFor, moveLines, saveShare, SHARES, step, type Pool } from './push-line.ts';
import { ALERT_FLOOR, tidyPushes } from './store.ts';
import { browse, INPUT, seedHunt, session, testDb } from './lib/testdb.ts';
import { LISAS, MOM, MOMS, pushHunts, twoHunts } from './lib/hunts-fixture.ts';
import type { Env } from './env.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T = Date.UTC(2026, 11, 23, 12);       // 23 December, 13:00 CET
const pool = (homes: number, scores: Record<number, number>): Pool => ({ homes, scores: new Map(Object.entries(scores).map(([s, n]) => [Number(s), n])) });
/** 2.000 homes for sale with their photos read; 250 opportunities at 75 or more, 160 at 76, 64 at 77, 44 at 78, 20 at 79. */
const LIVE = pool(2000, { 75: 90, 76: 96, 77: 20, 78: 24, 79: 20 });
/** The same homes scored a point higher by a new judge. */
const SHIFTED = pool(2000, { 76: 90, 77: 96, 78: 20, 79: 24, 80: 20 });

// ---------------------------------------------------------------- the rule

test('the best 3% is 77 here, and each of the four is a line of its own', () => {
  assert.equal(ALERT_FLOOR, 77);
  assert.equal(step(LIVE, 77, 3), 77, 'nothing moves');
  assert.deepEqual(SHARES.map((s) => lineFor(LIVE, 77, s)), [79, 77, 76, 0]);
  for (const s of [1, 3, 7] as const) assert.equal(step(LIVE, lineFor(LIVE, 77, s), s), lineFor(LIVE, 77, s), `the best ${s}% stays where it starts`);
});

test('judges who score higher move the line up at once, and it comes back one point at a time', () => {
  assert.equal(step(SHIFTED, 77, 3), 78, 'at 77 they would push 8%');
  assert.equal(step(pool(2000, { 80: 100, 81: 100, 82: 60 }), 77, 3), 82, 'as far as it must, in one step');
  // Back to as it was: 64 homes at 77 are 3,2%, and the line comes down to what is 3,5% at most.
  assert.equal(step(LIVE, 78, 3), 77);
  const at = (n: number) => step(pool(1_000, { 77: n - 10, 78: 10 }), 78, 3);
  assert.deepEqual([at(35), at(36)], [77, 78]);
  assert.equal(step(pool(2200, { 77: 5, 82: 30 }), 82, 3), 81, 'one point, though 77 would fit');
  assert.equal(step(pool(2200, { 82: 30 }), 82, 3), 82, 'and none when there is nothing under it');
});

test('a line far too high is silence: it comes back at once, and never stands above the highest score there is', () => {
  assert.equal(step(LIVE, 93, 3), 77, 'after an afternoon of wrong scores, put right');
  assert.equal(step(pool(2200, { 77: 5 }), 82, 3), 77);
  // The best 1% with 27 homes at 79, the top: 1,35%, over the share and a third. At 80 nothing could ever be news.
  const top = pool(2000, { 77: 20, 78: 24, 79: 27 });
  assert.deepEqual([step(top, 79, 1), lineFor(top, 77, 1), step(top, 84, 1)], [79, 79, 79]);
  assert.equal(step(pool(2000, {}), 77, 3), 77, 'with no opportunity at all it stays');
});

test('an opportunity that waits for its final call holds the line up, and never pushes it up', () => {
  // A new judge reads the best homes first: 58 of the 64 are back at the assessor.
  const again = { ...pool(2000, { 75: 90, 76: 96, 79: 6 }), waiting: new Map([[77, 38], [78, 20]]) };
  assert.equal(step(again, 77, 3), 77, 'six final calls are not all there is');
  assert.equal(lineFor(again, 77, 3), 77);
  assert.equal(step({ ...pool(2000, { 77: 40 }), waiting: new Map([[80, 300]]) }, 77, 3), 77, 'most of them will not be called at it');
});

test('between the share and a third over it the line stays: one home does not move it back and forth', () => {
  const at = (n: number) => step(pool(1_000, { 76: 300, 77: n - 1, 80: 1 }), 77, 3);
  assert.deepEqual([at(30), at(31), at(40), at(41)], [77, 77, 77, 78]);
});

test('under 500 homes the line stays, whatever the share; every opportunity needs none', () => {
  const few = pool(499, { 77: 200 });
  assert.deepEqual([step(few, 77, 3), lineFor(few, 77, 1), lineFor(few, 80, 7)], [77, 77, 80]);
  assert.deepEqual([step(few, 77, 100), lineFor(few, 77, 100)], [0, 0]);
  assert.equal(lineFor(few, 0, 3), 77, 'back from every opportunity: where each hunt starts');
  assert.equal(step(pool(500, { 77: 200, 80: 1 }), 77, 3), 78, 'from 500 on it moves');
});

test('a share is one of the four', () => {
  assert.deepEqual(['1', '3', '7', '100'].map(cleanShare), [1, 3, 7, 100]);
  for (const bad of ['', '2', '3.0', ' 3', '-1', 'all', null]) assert.equal(cleanShare(bad), null, String(bad));
});

// ---------------------------------------------------------------- the step before a claim

/** `n` homes for sale in the hunt with a judge's current verdict at `at`: the opportunities by score in `opps`, the rest a no of
 *  the assessor's; `screened` more were turned away by the screener, before any photo. */
function fill(raw: DatabaseSync, hunt: string, n: number, opps: Record<number, number>, screened = 0, at = T - 30 * DAY): void {
  raw.prepare('UPDATE verdicts SET current = 0 WHERE hunt_id = ?').run(hunt);   // the fixture's own, and its claims
  raw.prepare(`DELETE FROM pushes WHERE hunt_id = ? AND kind = 'opportunity'`).run(hunt);
  searches(raw, hunt, ['2800', '2801']);
  const scores = Object.entries(opps).flatMap(([s, k]) => Array<number>(k).fill(Number(s)));
  raw.exec('BEGIN');
  for (let i = 0; i < n + screened; i++) judged(raw, `p_f${i}`, hunt, scores[i] ?? 40, at, scores[i] === undefined ? (i < n ? 'assess' : 'screen') : 'final');
  raw.exec('COMMIT');
}
/** The hunt searches these postcodes now. */
const searches = (raw: DatabaseSync, hunt: string, postcodes: string[]) => raw.prepare(`INSERT INTO scopes (version, at, author, json, hunt_id, person_id) VALUES ((SELECT MAX(version) + 1 FROM scopes), 1, 'him', ?, ?, ?)`)
  .run(JSON.stringify({ types: ['house'], postcodes, price_min: null, price_max: null, bedrooms_min: null }), hunt, OWNER);
/** The hunt's current verdict on a home for sale: an opportunity of the final call, or a no of the stage it says. */
function judged(raw: DatabaseSync, id: string, hunt: string, score: number, at: number, stage = 'final'): void {
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1, 1, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT OR IGNORE INTO properties (id, postcode, bedrooms, price, living_m2, status, first_seen, last_seen) VALUES (?, '2801', 2, 379000, 90, 'for_sale', ?, ?)`).run(id, at, at);
  raw.prepare(`UPDATE verdicts SET current = 0 WHERE hunt_id = ? AND property_id = ? AND current = 1`).run(hunt, id);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, 'r_0', ?, ?, ?, ?, 'why', ?, 'jv', 'test')`).run(`${id}:${hunt}:${at}`, hunt, id, at, stage, stage === 'final' ? 'opportunity' : 'no', score, INPUT.hash);
}
/** The run wrote: the counter its batches move (lib/cache.ts). */
const wrote = (raw: DatabaseSync) => raw.exec('UPDATE data_version SET data = data + 1');
const lineOf = (raw: DatabaseSync, hunt: string) => ({ ...(raw.prepare('SELECT alert_floor AS line, push_share AS share, pool FROM hunts WHERE id = ?').get(hunt) as object) });
const claims = (raw: DatabaseSync, hunt: string, said = 1) => (raw.prepare(`SELECT key FROM pushes WHERE hunt_id = ? AND kind = 'opportunity' AND (message <> '') = ? ORDER BY key`).all(hunt, said) as { key: string }[]).map((r) => r.key);
/** What the fill holds, told long ago. */
const told = (raw: DatabaseSync, hunt: string) => raw.prepare(`INSERT OR IGNORE INTO pushes (hunt_id, kind, key, at, sent_at, title, message) SELECT hunt_id, 'opportunity', property_id, 1, 1, 'x', '' FROM verdicts WHERE hunt_id = ? AND tier = 'opportunity' AND current = 1`).run(hunt);

test('the step counts homes for sale whose photos were read, and claims at the line it leaves', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 600, { 76: 10, 77: 18 }, 300);
  told(raw, MOMS);
  raw.exec(`UPDATE properties SET status = 'gone' WHERE id = 'p_f599'`);
  await claimOpportunities(env, T);
  assert.deepEqual(lineOf(raw, MOMS), { line: 77, share: 3, pool: 599 }, '18 of 599 are 3%');
  // New judges: twelve of them come out at 77, and one at 78. At 77 that is 31, over 4%.
  for (let i = 0; i < 12; i++) judged(raw, `p_n${i}`, MOMS, 77, T + MIN);
  judged(raw, 'p_best', MOMS, 78, T + MIN);
  wrote(raw);
  await claimOpportunities(env, T + HOUR);
  assert.deepEqual(lineOf(raw, MOMS), { line: 78, share: 3, pool: 612 });
  assert.deepEqual(claims(raw, MOMS), ['p_best'], 'the line went up before the claim');
});

test('a line that goes up by itself spares every push already claimed; the owner\'s own choice does not', async () => {
  for (const [who, left] of [['step', ['p_waits']], ['owner', []]] as const) {
    const made = await pushHunts();
    const { env, raw } = made;
    delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // the night, as live
    fill(raw, MOMS, 600, { 77: 17, 80: 1 });
    told(raw, MOMS);
    const late = Date.UTC(2026, 11, 23, 22);   // 23:00 CET
    judged(raw, 'p_waits', MOMS, 77, late - MIN);
    await claimOpportunities(env, late);
    assert.deepEqual(claims(raw, MOMS), ['p_waits'], 'claimed at 77, waiting for the morning');
    if (who === 'step') {
      for (let i = 0; i < 10; i++) judged(raw, `p_n${i}`, MOMS, 78, late + MIN);
      told(raw, MOMS);
      wrote(raw);
      await claimOpportunities(env, late + HOUR);
      assert.deepEqual(lineOf(raw, MOMS), { line: 78, share: 3, pool: 611 });
    } else {
      await saveShare(env, MOMS, 1, late + HOUR);
      assert.equal((lineOf(raw, MOMS) as { line: number }).line, 78);
    }
    await tidyPushes(env, late + HOUR);
    assert.deepEqual(claims(raw, MOMS), left, `${who}: what the hourly job leaves`);
    const sent: string[] = [];
    await morning(env, Date.UTC(2026, 11, 24, 7), (async (url: unknown) => { sent.push(String(url)); return new Response(null, { status: 201 }); }) as typeof fetch);
    assert.equal(sent.length > 0, who === 'step', `${who}: the morning`);
  }
});

test('the line comes down one point a day at most, and pushes nothing old', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 1_000, { 78: 5, 79: 5, 80: 5, 81: 12 });
  raw.prepare('UPDATE hunts SET alert_floor = 81 WHERE id = ?').run(MOMS);
  told(raw, MOMS);
  raw.prepare(`DELETE FROM pushes WHERE hunt_id = ? AND key IN (SELECT property_id FROM verdicts WHERE hunt_id = ? AND score < 81)`).run(MOMS, MOMS);
  const at = async (now: number) => { wrote(raw); await claimOpportunities(env, now); return (lineOf(raw, MOMS) as { line: number }).line; };
  assert.deepEqual([await at(T), await at(T + HOUR), await at(T + 23 * HOUR), await at(T + 25 * HOUR), await at(T + 49 * HOUR), await at(T + 80 * HOUR)], [80, 80, 80, 79, 78, 78]);
  assert.deepEqual(claims(raw, MOMS), [], 'nobody is told of a home that was there');
  assert.equal(claims(raw, MOMS, 0).length, 27, 'each is held, saying nothing');
  judged(raw, 'p_new', MOMS, 78, T + 81 * HOUR);
  await at(T + 82 * HOUR);
  assert.deepEqual(claims(raw, MOMS), ['p_new'], 'a new home at the new line is news');
});

test('the line never comes down while a run is under way, and holds a home back at the assessor by the call it had', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 1_000, { 76: 5, 77: 11, 78: 11 });
  told(raw, MOMS);
  raw.prepare(`DELETE FROM pushes WHERE hunt_id = ? AND key IN (SELECT property_id FROM verdicts WHERE hunt_id = ? AND score = 76)`).run(MOMS, MOMS);
  // A run with a new judge has one of the five at 76 back at the assessor: a no there, and its next call is to come.
  raw.prepare(`INSERT INTO runs (id, kind, started, status, lease_until) VALUES ('r_now', 'normal', ?, 'running', ?)`).run(T, T + 2 * HOUR);
  judged(raw, 'p_f0', MOMS, 60, T, 'assess');
  wrote(raw);
  await claimOpportunities(env, T + HOUR);
  assert.equal((lineOf(raw, MOMS) as { line: number }).line, 77);
  raw.exec(`UPDATE runs SET status = 'done', lease_until = NULL WHERE id = 'r_now'`);
  await claimOpportunities(env, T + 2 * HOUR);
  assert.equal((lineOf(raw, MOMS) as { line: number }).line, 76, '27 of 1.000 pass at 76');
  assert.equal(claims(raw, MOMS, 0).length, 27, 'p_f0 is held with the other four');
  judged(raw, 'p_f0', MOMS, 76, T + 3 * HOUR);
  await claimOpportunities(env, T + 3 * HOUR);
  assert.deepEqual(claims(raw, MOMS), [], 'called at 76 again, it is no news');
});

test('a home first called in the last two days is still news when the line comes down to it', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 1_000, { 77: 5, 78: 12 });
  raw.prepare('UPDATE hunts SET alert_floor = 78 WHERE id = ?').run(MOMS);
  told(raw, MOMS);
  raw.prepare(`DELETE FROM pushes WHERE hunt_id = ? AND key IN (SELECT property_id FROM verdicts WHERE hunt_id = ? AND score = 77)`).run(MOMS, MOMS);
  judged(raw, 'p_new', MOMS, 77, T - 20 * HOUR);
  judged(raw, 'p_again', MOMS, 77, T - 9 * DAY);
  judged(raw, 'p_again', MOMS, 77, T - 20 * HOUR);
  await claimOpportunities(env, T);
  assert.equal((lineOf(raw, MOMS) as { line: number }).line, 77);
  assert.deepEqual(claims(raw, MOMS), ['p_new'], 'and one read again is not');
});

test('the pool is the postcodes the hunt searches, and is counted again before the line goes up', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 600, { 77: 19, 80: 1 });
  told(raw, MOMS);
  raw.exec(`INSERT INTO properties (id, postcode, status, first_seen, last_seen) VALUES ('p_far', '2018', 'for_sale', 1, 1)`);
  judged(raw, 'p_far', MOMS, 90, T - 30 * DAY);
  await claimOpportunities(env, T);
  assert.deepEqual(lineOf(raw, MOMS), { line: 77, share: 3, pool: 600 }, '2018 is outside this search');
  // A sweep: 400 more within the hour, 16 of them opportunities. Of 600 they would be 6%; of 1.000 they are 3,6%.
  for (let i = 0; i < 400; i++) judged(raw, `p_s${i}`, MOMS, i < 16 ? 77 : 40, T + MIN, i < 16 ? 'final' : 'assess');
  wrote(raw);
  await claimOpportunities(env, T + 2 * MIN);
  assert.deepEqual(lineOf(raw, MOMS), { line: 77, share: 3, pool: 1_000 });
  assert.equal(claims(raw, MOMS).filter((id) => id.startsWith('p_s')).length, 16);
});

test('a city taken out of the search moves no line by itself: what is left is counted first', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 1_000, { 76: 12, 77: 8, 80: 10 });   // at 76, 30 of 1.000: 3%
  raw.prepare('UPDATE hunts SET alert_floor = 77, line_down = NULL WHERE id = ?').run(MOMS);
  told(raw, MOMS);
  raw.exec(`INSERT INTO properties (id, postcode, status, first_seen, last_seen) SELECT 'p_antwerp' || value, '2018', 'for_sale', 1, 1 FROM json_each('[' || (SELECT GROUP_CONCAT(i) FROM (WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 600) SELECT i FROM c)) || ']')`);
  for (let i = 1; i <= 600; i++) judged(raw, `p_antwerp${i}`, MOMS, i <= 30 ? 76 : 40, T - 30 * DAY, i <= 30 ? 'final' : 'assess');
  searches(raw, MOMS, ['2800', '2801', '2018']);
  raw.prepare('UPDATE hunts SET line_down = ? WHERE id = ?').run(T - HOUR, MOMS);
  await claimOpportunities(env, T);
  assert.deepEqual(lineOf(raw, MOMS), { line: 77, share: 3, pool: 1600 });
  searches(raw, MOMS, ['2018']);                       // 600 homes, 30 of them at 76: 5%, though 30 of the 1.600 would fit
  await claimOpportunities(env, T + 2 * DAY);
  assert.deepEqual(lineOf(raw, MOMS), { line: 76, share: 3, pool: 600 }, 'never above the highest score there is, 76');
  assert.deepEqual(claims(raw, MOMS), []);
});

test('one home at the top that comes and goes does not flip the line by the hour', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 1_000, { 78: 13, 79: 5 });
  raw.prepare('UPDATE hunts SET push_share = 1, alert_floor = 79, line_down = ? WHERE id = ?').run(T - HOUR, MOMS);
  told(raw, MOMS);
  raw.exec(`UPDATE properties SET status = 'under_option' WHERE id IN (SELECT property_id FROM verdicts WHERE current = 1 AND score = 79)`);
  wrote(raw);
  await claimOpportunities(env, T);
  assert.equal((lineOf(raw, MOMS) as { line: number }).line, 79, 'one point is a day\'s');
  await claimOpportunities(env, T + DAY);
  assert.equal((lineOf(raw, MOMS) as { line: number }).line, 78);
});

test('every opportunity means every one, whatever moved the line meanwhile', async () => {
  const { env, raw } = await pushHunts();
  fill(raw, MOMS, 600, { 76: 3, 78: 3 });
  raw.prepare('UPDATE hunts SET push_share = 100, alert_floor = 78 WHERE id = ?').run(MOMS);
  await claimOpportunities(env, T);
  assert.equal((lineOf(raw, MOMS) as { line: number }).line, 0);
});

test('a hunt whose line is moved meanwhile keeps the owner\'s', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  fill(raw, MOMS, 600, { 77: 60 });
  made.between(/UPDATE hunts SET pool/, () => { raw.prepare('UPDATE hunts SET alert_floor = 0, push_share = 100 WHERE id = ?').run(MOMS); });
  await moveLines(env, T);
  assert.deepEqual(lineOf(raw, MOMS), { line: 0, share: 100, pool: 600 });
  assert.deepEqual(claims(raw, MOMS, 0), []);
});

test('the pool is counted after the run wrote, once an hour at most; a pass with nothing new is one call', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  raw.prepare('UPDATE hunts SET calibrated_at = NULL WHERE id <> ?').run(MOMS);
  fill(raw, MOMS, 600, { 77: 10 });
  const calls = async (now: number) => { made.calls(); await moveLines(env, now); return made.calls(); };
  assert.equal(await calls(T), 2, 'counted, and kept');
  assert.equal(await calls(T + 2 * HOUR), 1, 'nothing was written since');
  fill(raw, MOMS, 700, { 77: 10 }, 0, T);
  wrote(raw);
  assert.equal(await calls(T + 30 * MIN), 1, 'within the hour');
  assert.equal((lineOf(raw, MOMS) as { pool: number }).pool, 600);
  assert.equal(await calls(T + 61 * MIN), 2);
  assert.equal((lineOf(raw, MOMS) as { pool: number }).pool, 700);
});

test('a line that cannot be moved holds no push back', async (t) => {
  const { env, raw } = await pushHunts();
  const errors = t.mock.method(console, 'error', () => {});
  judged(raw, 'p_90', MOMS, 90, T - MIN);
  raw.exec('ALTER TABLE hunts DROP COLUMN pool_at');
  assert.equal(await claimOpportunities(env, T), 1);
  assert.equal(errors.mock.callCount(), 1, 'and says so');
});

test('the step reads the hunts first, then each one\'s verdicts by their index', async () => {
  const { raw } = testDb();
  let said = '';
  await moveLines({ DB: { prepare: (sql: string) => { said = sql; return { bind: () => ({ all: async () => ({ results: [] }) }) }; } } } as unknown as Env, T);
  const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${said}`).all(T) as Array<{ detail: string }>).map((r) => r.detail);
  assert.ok(plan.some((d) => /SEARCH v USING INDEX verdicts_current \(hunt_id=\? AND current=\? AND tier=\?\)/.test(d)), plan.join(' | '));
  assert.ok(!plan.some((d) => /^SCAN (v|p)\b/.test(d)), `no verdict and no home is read whole: ${plan.join(' | ')}`);
});

// ---------------------------------------------------------------- the owner's choice

const as = async (env: Env, person: string, path: string, body?: Record<string, string>) => browse(env, path, { redirect: 'manual', ...(body ? { method: 'POST', body: new URLSearchParams(body) } : {}),
  headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
const words = (html: string) => html.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the owner chooses one of four on Notifications, and reads what it comes to; a member reads none of it', async () => {
  const { env, raw } = await twoHunts();
  raw.prepare('UPDATE hunts SET calibrated_at = 1').run();
  fill(raw, MOMS, 600, { 75: 30, 76: 20, 77: 18, 79: 6 });
  let page = await (await as(env, OWNER, '/notifications')).text();
  assert.deepEqual([...page.matchAll(/<legend>([^<]+)<\/legend>/g)].map((m) => m[1]), ['Push of yours', 'Push of Mom &amp; Dad’s']);
  const his = page.slice(page.indexOf('Push of yours'), page.indexOf('Push of Mom'));
  assert.match(words(his), /The best 1% The best 3% The best 7% Every opportunity/);
  assert.doesNotMatch(words(page), /a week/, 'how many that is hangs on the hunt, and nobody has counted it for this one');
  assert.match(his, /value="3" checked/);

  const saved = await as(env, OWNER, '/notifications/share', { hunt: MOMS, push_share: '1' });
  assert.deepEqual([saved.status, saved.headers.get('location')], [303, `/notifications?saved=${MOMS}&c=${MOMS}`]);
  assert.deepEqual(lineOf(raw, MOMS), { line: 78, share: 1, pool: 600 }, '6 of 600 are 1%, and none of them at 78: the lowest line that holds');
  page = await (await as(env, OWNER, saved.headers.get('location')!)).text();
  assert.match(words(page), /Now that is a score of 78 or more, among the 600 homes for sale the judges have seen photos of\. The site moves that score when the judges change\. Save Saved\./);

  await as(env, OWNER, '/notifications/share', { hunt: MOMS, push_share: '100' });
  assert.deepEqual(lineOf(raw, MOMS), { line: 0, share: 100, pool: 600 });
  assert.deepEqual([claims(raw, MOMS).length, claims(raw, MOMS, 0).length], [0, 68], 'those that were there are held');
  assert.match(words(await (await as(env, OWNER, '/notifications')).text()), /Every home the judges call an opportunity, whatever it scores\./);

  // The share it has already moves nothing, whatever the line is by now.
  await as(env, OWNER, '/notifications/share', { hunt: MOMS, push_share: '3' });
  raw.prepare('UPDATE hunts SET alert_floor = 81 WHERE id = ?').run(MOMS);
  await as(env, OWNER, '/notifications/share', { hunt: MOMS, push_share: '3' });
  assert.equal((lineOf(raw, MOMS) as { line: number }).line, 81);

  assert.equal((await as(env, OWNER, '/notifications/share', { hunt: MOMS, push_share: '5' })).status, 400);
  assert.equal((await as(env, MOM, '/notifications/share', { hunt: MOMS, push_share: '7' })).status, 403);
  const hers = await (await as(env, MOM, '/notifications')).text();
  assert.doesNotMatch(hers, /push_share|The best|a score of/);
});

test('with fewer than 500 homes the page says the line stays', async () => {
  const { env, raw } = testDb();
  raw.prepare('UPDATE hunts SET calibrated_at = 1').run();
  fill(raw, OWNER_HUNT, 120, { 77: 30 });
  assert.match(words(await (await as(env, OWNER, '/notifications')).text()), /Now that is a score of 77 or more\. The site moves/, 'not counted yet');
  await claimOpportunities(env, T);
  const page = words(await (await as(env, OWNER, '/notifications')).text());
  assert.match(page, /Push me/, 'one hunt, and no name');
  assert.match(page, /A push needs a score of 77\. That stays so until the judges have seen the photos of 500 homes for sale: they have seen 120\./);
});

test('what a hunt the owner is not in pushes is chosen on House hunts and people', async () => {
  const { env, raw } = await twoHunts();
  seedHunt(raw, { id: LISAS, name: 'Lisa', members: [] });
  const page = await (await as(env, OWNER, '/hunts')).text();
  assert.equal([...page.matchAll(/name="push_share"/g)].length, 1, 'Lisa\'s alone: the others are on Notifications');
  const post = (push_share: string) => as(env, OWNER, '/hunts', { do: 'numbers', hunt: LISAS, price_centre: '350000', price_per_km: '20000', share: '0', push_share });
  assert.equal((await post('100')).status, 303);
  assert.deepEqual(lineOf(raw, LISAS), { line: 0, share: 100, pool: 0 });
  assert.equal((await post('3')).status, 303);
  assert.equal((lineOf(raw, LISAS) as { line: number }).line, 77);
});
