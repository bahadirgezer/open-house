// The floor: only a final opportunity that scores 77 or more reaches his phone, and his answers agree with the judges by the same line.
// schema/alert-rule.json holds the floor and its cases; house eval reads the same file
// (tests/test_eval.py).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as store from './store.ts';
import * as judges from './judges.ts';
import * as push from './push.ts';
import { renderJudges } from './pages/judges.ts';
import { byHand, INPUT, ntfyInbox, post, seedVerdicts, taught, testDb, verdict, whoOf } from './lib/testdb.ts';
import { OWNER_HUNT } from './people.ts';
import type { Env } from './env.ts';

type Tier = 'opportunity' | 'maybe' | 'no';
const RULE = JSON.parse(readFileSync(new URL('../../schema/alert-rule.json', import.meta.url), 'utf8')) as {
  floor: number; cases: Array<{ tier: Tier; from_floor: number; alerted: boolean }>;
};
const FLOOR = RULE.floor;

const MIN = 60_000;
const HOUR = 3_600_000;
const AT = Date.UTC(2026, 10, 26, 13, 0);   // Thursday 26 November, 14:00 in Brussels

let up = true;
const inbox = ntfyInbox(() => up);

function fresh(): ReturnType<typeof testDb> {
  inbox.length = 0;
  up = true;
  return testDb();
}

/** The site's clock reads `at` from here on in this test: an ingest takes its time from it. */
function clock(t: TestContext, at: number): void {
  if ((Date.now as { mock?: unknown }).mock) (Date.now as unknown as { mock: { mockImplementation: (f: () => number) => void } }).mock.mockImplementation(() => at);
  else t.mock.method(Date, 'now', () => at);
}

let runs = 0;
/** One batch as the run sends it: these homes, each judged a final opportunity at its score. */
async function judged(env: Env, at: number, homes: Array<{ id: string; score: number }>): Promise<void> {
  const res = await post(env, '/api/ingest', {
    run: { id: `r_${++runs}`, kind: 'normal', started: at - MIN, finished: at },
    inputs: [INPUT],
    properties: homes.map((h, i) => ({ id: h.id, postcode: '2801', street: 'Teststraat', number: String(i + 1), price: 350000 + i * 1000, bedrooms: 2, living_m2: 90, status: 'for_sale' })),
    verdicts: homes.map((h) => verdict({ property_id: h.id, tier: 'opportunity', score: h.score, why: `why ${h.id}` })),
  });
  assert.equal(res.status, 200, await res.text());
}

const claimed = (raw: ReturnType<typeof testDb>['raw']) =>
  (raw.prepare(`SELECT key FROM pushes WHERE kind = 'opportunity' ORDER BY key`).all() as Array<{ key: string }>).map((r) => r.key);

// ---------------------------------------------------------------- one rule, the shared file's

test('the site keeps the floor that schema/alert-rule.json names', () => {
  // Every hunt starts at it: the default of its column, and a hunt's row.
  assert.equal((store as Record<string, unknown>).ALERT_FLOOR, FLOOR);
  const { raw } = testDb();
  assert.equal((raw.prepare(`SELECT dflt_value AS floor FROM pragma_table_info('hunts') WHERE name = 'alert_floor'`).get() as { floor: string }).floor, String(FLOOR));
  assert.deepEqual({ ...raw.prepare(`SELECT alert_floor FROM hunts WHERE id = ?`).get(OWNER_HUNT) }, { alert_floor: FLOOR });
});

test('what reaches his phone, case by case, as the shared file says', () => {
  const alerted = (judges as Record<string, unknown>).alerted as ((tier: Tier, score: number, floor: number) => boolean) | undefined;
  assert.equal(typeof alerted, 'function', 'judges.ts says what is alerted');
  for (const c of RULE.cases) assert.equal(alerted!(c.tier, FLOOR + c.from_floor, FLOOR), c.alerted, JSON.stringify(c));
});

// ---------------------------------------------------------------- the push, through the Worker

test('through the Worker: a final opportunity under the floor is never claimed, one at it or over is pushed once', async (t) => {
  const { env, raw } = fresh();
  await taught(env, AT - HOUR);
  clock(t, AT);
  const cases = RULE.cases.filter((c) => c.tier === 'opportunity');
  const homes = cases.map((c, i) => ({ id: `p_${i + 1}`, score: FLOOR + c.from_floor }));
  const told = homes.filter((_, i) => cases[i]!.alerted).map((h) => h.id);
  assert.ok(told.length >= 2 && told.length < homes.length, 'the cases hold homes on both sides of the floor');
  await judged(env, AT, homes);
  assert.deepEqual(claimed(raw), told);
  assert.equal(inbox.length, 1, 'one moment, one push');
  assert.equal(inbox[0]!.title, `${told.length} new opportunities`, 'it tells of the homes at the floor or over, and of no other');
  clock(t, AT + HOUR);
  await push.cron(env, AT + HOUR);
  assert.deepEqual(claimed(raw), told, 'the hourly check claims none under the floor either');
  assert.equal(inbox.length, 1);
});

test('a home under the floor is not pushed while it stays under, and is pushed once when its final call reaches it', async (t) => {
  const { env, raw } = fresh();
  await taught(env, AT - HOUR);
  clock(t, AT);
  await judged(env, AT, [{ id: 'p_1', score: FLOOR - 1 }]);
  assert.deepEqual([inbox.length, claimed(raw).length], [0, 0]);
  clock(t, AT + 2 * HOUR);
  await judged(env, AT + 2 * HOUR, [{ id: 'p_1', score: FLOOR }]);
  assert.deepEqual(claimed(raw), ['p_1']);
  assert.deepEqual(inbox.map((m) => m.title), ['Opportunity: 2 bed in Heffen']);
});

test('a waiting push for a home whose final score fell under the floor is dropped, not sent', async (t) => {
  const { env, raw } = fresh();
  await taught(env, AT - HOUR);
  clock(t, AT);
  up = false;   // ntfy does not take it: the claim waits
  await judged(env, AT, [{ id: 'p_1', score: FLOOR + 1 }]);
  assert.deepEqual(claimed(raw), ['p_1']);
  clock(t, AT + 10 * MIN);
  await judged(env, AT + 10 * MIN, [{ id: 'p_1', score: FLOOR - 1 }]);   // the next final call is lower
  up = true;
  clock(t, AT + HOUR);
  await push.cron(env, AT + HOUR);
  assert.equal(inbox.length, 0, 'nothing reaches his phone');
  assert.deepEqual(claimed(raw), [], 'and the claim is gone, so it can be claimed afresh');
});

// ---------------------------------------------------------------- his answers, by the same line

const T = AT - 7 * 24 * HOUR;

async function answer(env: Env, property: string, thumb: 1 | -1, at: number): Promise<void> {
  await byHand(env).prepare(`INSERT INTO reactions (property_id, verdict_id, at, thumb) VALUES (?, ?, ?, ?)`)
    .bind(property, `${property}:r_1:final`, at, thumb).run();
}

/** Six answers on final verdicts: an opportunity over the floor he would visit, one under it he
 *  would visit and two he would not, one at the floor he would not, and a maybe he would not. By
 *  the line of every opportunity, 3 agree (p_1, p_2, p_5); by the floor's, 4 (p_1, p_3, p_5, p_6). */
async function sixAnswers(env: Env): Promise<void> {
  await seedVerdicts(env, [['p_1', 'opportunity', FLOOR + 1, T], ['p_2', 'opportunity', FLOOR - 1, T], ['p_3', 'opportunity', FLOOR - 1, T],
    ['p_4', 'opportunity', FLOOR, T], ['p_5', 'maybe', 60, T], ['p_6', 'opportunity', FLOOR - 2, T]]);
  await answer(env, 'p_1', 1, T + HOUR);
  await answer(env, 'p_2', 1, T + HOUR);
  await answer(env, 'p_3', -1, T + HOUR);
  await answer(env, 'p_4', -1, T + HOUR);
  await answer(env, 'p_5', -1, T + HOUR);
  await answer(env, 'p_6', -1, T + HOUR);
}

test('his answers agree with the judges by the line of what is pushed', async () => {
  const { env } = fresh();
  await sixAnswers(env);
  const a = await judges.agreement(env, OWNER_HUNT, FLOOR);
  assert.equal(a.answers, 6);
  assert.equal(a.agree, 4, 'the one over the floor he would visit, the two under it he would not, and the maybe');
  assert.deepEqual(a.tiers.opportunity, { up: 1, down: 1 }, 'the opportunities that are pushed');
  assert.deepEqual((a as unknown as Record<string, unknown>).under, { up: 1, down: 2 }, 'the opportunities held back under the floor');
  assert.deepEqual(a.tiers.maybe, { up: 0, down: 1 });
  assert.deepEqual(a.final, { up: 1, down: 1 }, "the final call's opportunities that reach his phone");
  assert.equal(a.versions[0]!.agree, 4);
});

test('an agreement kept by the line before the floor is never read again: the deploy changes no answer', async () => {
  const { env } = fresh();
  await sixAnswers(env);
  // At the counters that still stand: every opportunity on the pushed side.
  const kept = { answers: 6, agree: 3, final: { up: 2, down: 3 }, versions: [{ judge_version: 'jv1', first: T + HOUR, last: T + HOUR, answers: 6, agree: 3 }],
    tiers: { opportunity: { up: 2, down: 3 }, maybe: { up: 0, down: 1 }, no: { up: 0, down: 0 } } };
  const c = await env.DB.prepare(`SELECT data, answers FROM data_version WHERE one = 1`).first<{ data: number; answers: number }>();
  await env.DB.prepare(`INSERT INTO cached (key, version, value, at) VALUES ('judges.agreement', ?, ?, 0)`)
    .bind(`d${c!.data}a${c!.answers}`, JSON.stringify(kept)).run();
  const a = await judges.agreement(env, OWNER_HUNT, FLOOR);
  assert.equal(a.agree, 4, 'worked out by the floor');
  assert.deepEqual((a as unknown as Record<string, unknown>).under, { up: 1, down: 2 });
});

test('the judges page: an answer on an opportunity under the floor has a row of its own', async () => {
  const { env } = fresh();
  await sixAnswers(env);
  const page = await (await renderJudges(env, await whoOf(env), AT)).text();
  const answers = page.slice(page.indexOf('<h2 id="j-answers">'), page.indexOf('</section>', page.indexOf('<h2 id="j-answers">')));
  assert.match(answers, /<p class="jbig"><b class="g">4 of 6<\/b><span>agree with the judges<\/span><\/p>/);
  const row = (th: string) => answers.slice(answers.indexOf(`<th scope="row">${th}</th>`), answers.indexOf('</tr>', answers.indexOf(`<th scope="row">${th}</th>`)) + 5);
  assert.equal(row(`Opportunity<small>${FLOOR} or more</small>`),
    `<th scope="row">Opportunity<small>${FLOOR} or more</small></th><td class="ok"><b>1</b><span>agree</span></td><td class="miss"><b>1</b><span>alerted, not wanted</span></td></tr>`);
  assert.equal(row(`Opportunity<small>under ${FLOOR}</small>`),
    `<th scope="row">Opportunity<small>under ${FLOOR}</small></th><td class="miss"><b>1</b><span>held back, wanted</span></td><td class="ok"><b>2</b><span>agree</span></td></tr>`);
  assert.ok(answers.indexOf(`under ${FLOOR}`) > answers.indexOf(`${FLOOR} or more`), 'under the opportunities that are pushed');
  assert.match(answers, /<p class="cap">The final call: you’d visit 1 of its 2 opportunities\. Measured with pushes from a score of 77, as now\.<\/p>/);
});
