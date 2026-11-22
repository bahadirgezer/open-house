// The trust boundary, on the site's side: what reaches his phone rests on the site's own rules, not on the run's word. Whoever holds the token can send a
// batch; none of these rules can be talked around by what the batch says.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteKey, ntfy } from './alarm.ts';
import { INPUT, input, ntfyInbox, OWNERS, post, postAsIs, T0, taught, testDb, verdict } from './lib/testdb.ts';
import { SITE } from './push.ts';
import { OWNER_HUNT } from './people.ts';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const inbox = ntfyInbox();
const fresh = () => { inbox.length = 0; return testDb(); };
const P1 = { id: 'p_1', postcode: '2801', street: 'Voorbeeldsesteenweg', number: '77', price: 485000, bedrooms: 3, living_m2: 125, status: 'for_sale' };
/** Run n, started n hours after T0 and finished a minute later: it holds no lease. */
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const assess = (over: object = {}) => verdict({ stage: 'assess', tier: 'opportunity', score: 80, why: 'A garage, and EPC B', ...over });
const final = (over: object = {}) => verdict({ stage: 'final', tier: 'opportunity', score: 85, why: 'Confirmed: garage in photo 7', ...over });
/** A batch exactly as given: no assessment is added before a final (lib/testdb.ts post). */
const send = async (env: any, body: unknown) => {
  const res = await postAsIs(env, '/api/ingest', body);
  return { status: res.status, body: await res.json() as any };
};
const count = (raw: any, sql: string) => (raw.prepare(sql).get() as any).n;

// ---------------------------------------------------------------- a final call stands on the assessor's opportunity

test('a final call is refused without the assessor\'s opportunity on the same home and the same input', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  const other = input('{"listings":[{"price":1}]}');
  const cases: Array<[string, object]> = [
    ['no assessment at all', { run: run(1), properties: [P1], inputs: [INPUT], verdicts: [final()] }],
    ['the assessor said maybe', { run: run(1), properties: [P1], inputs: [INPUT], verdicts: [assess({ tier: 'maybe' }), final({ tier: 'maybe' })] }],
    ['the opportunity was judged on another input', { run: run(1), properties: [P1], inputs: [INPUT, other], verdicts: [assess({ input_hash: other.hash }), final()] }],
  ];
  for (const [why, batch] of cases) {
    const res = await send(env, batch);
    assert.equal(res.status, 400, why);
    assert.match(res.body.error, /final call/, why);
    assert.match(res.body.error, /p_1/, `${why}: it names the home`);
  }
  assert.equal(count(raw, 'SELECT COUNT(*) AS n FROM verdicts'), 0, 'nothing of a refused batch is stored');
  assert.equal(count(raw, 'SELECT COUNT(*) AS n FROM properties'), 0);
  assert.equal(inbox.length, 0, 'and nothing reached his phone');
});

test('a final call on the assessor\'s opportunity is stored and pushed, sent with it or after it', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  assert.equal((await send(env, { run: run(1), properties: [P1], inputs: [INPUT], verdicts: [assess()] })).status, 200);
  const later = await send(env, { run: run(1), verdicts: [final()] });
  assert.equal(later.status, 200, JSON.stringify(later.body));
  assert.equal(later.body.pushed, 1);
  const lowered = await send(env, { run: run(2), properties: [{ ...P1, id: 'p_2', number: '91' }], inputs: [INPUT],
    verdicts: [assess({ property_id: 'p_2' }), final({ property_id: 'p_2', tier: 'no', score: 20, why: 'Lowered: no garage in any photo' })] });
  assert.equal(lowered.status, 200, 'in one batch, and lowered to no: a final may confirm or lower');
  assert.equal(count(raw, `SELECT COUNT(*) AS n FROM verdicts WHERE stage = 'final'`), 2);
  assert.equal(inbox.length, 1, 'only the confirmed one pushes');
});

test('an opportunity of an earlier run carries the final call of a later one, on the same input', async () => {
  const { env } = fresh();
  assert.equal((await send(env, { run: run(1), properties: [P1], inputs: [INPUT], verdicts: [assess()] })).status, 200);
  assert.equal((await send(env, { run: run(2), verdicts: [final()] })).status, 200, 'the unsettled opportunity, settled by the next run');
});

// ---------------------------------------------------------------- a verdict is written once

test('a verdict sent again with other content is a 409, and the first stays as it was', async () => {
  const { env, raw } = fresh();
  const first = { run: run(1), properties: [P1], inputs: [INPUT], verdicts: [assess()] };
  assert.equal((await send(env, first)).status, 200);
  assert.equal((await send(env, first)).status, 200, 'the same batch again is the same batch: it lands where it landed');
  for (const [why, changed] of [['a higher score', { score: 99 }], ['another tier', { tier: 'maybe' }], ['other words', { why: 'Something else' }],
    ['another judge', { judge_version: 'jv2' }], ['what the judge wrote', { raw: { tier: 'opportunity', note: 'changed' } }]] as Array<[string, object]>) {
    const res = await send(env, { run: run(1), verdicts: [assess(changed)] });
    assert.equal(res.status, 409, why);
    assert.match(res.body.error, /p_1:r_1:assess/, `${why}: it names the verdict`);
    assert.notEqual(res.body.again, true, `${why}: sent again it is refused again`);
  }
  assert.deepEqual({ ...(raw.prepare(`SELECT tier, score, why, judge_version, raw FROM verdicts WHERE id = 'p_1:r_1:assess:${OWNER_HUNT}'`).get() as object) },
    { tier: 'opportunity', score: 80, why: 'A garage, and EPC B', judge_version: 'jv1', raw: null });
});

test('a changed verdict takes the whole batch down with it', async () => {
  const { env, raw } = fresh();
  assert.equal((await send(env, { run: run(1), properties: [P1], inputs: [INPUT], verdicts: [assess()] })).status, 200);
  const res = await send(env, { run: run(1), properties: [{ ...P1, id: 'p_2', number: '91' }],
    verdicts: [assess({ property_id: 'p_2' }), assess({ score: 81 })] });
  assert.equal(res.status, 409);
  assert.equal(count(raw, `SELECT COUNT(*) AS n FROM properties WHERE id = 'p_2'`), 0, 'nothing of the batch is stored');
});

// ---------------------------------------------------------------- the run's notes: the site's words only

test('the run may ask for the week\'s note, in the site\'s words, once a week', async () => {
  const { env } = fresh();
  const key = noteKey('weekly', Date.now());
  const res = await post(env, '/api/notify', { kind: 'weekly', key });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(await res.json(), { ok: true, claimed: true, sent: true });
  assert.equal((await post(env, '/api/notify', { kind: 'weekly', key })).status, 200, 'the same key again does nothing');
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0]!.click, `${SITE}/`);
  assert.doesNotMatch(inbox[0]!.title + inbox[0]!.message, /\d{4}-\d{2}/, 'the words are the site\'s, not the key');
  assert.equal((await post(env, '/api/notify', { kind: 'weekly', key: noteKey('weekly', Date.now() - 7 * DAY) })).status, 200,
    'last week\'s note, sent on Monday morning, still goes');
});

test('a note with words of its own, another week, or an unknown kind is refused, and nothing is pushed', async () => {
  const { env, raw } = fresh();
  const key = noteKey('weekly', Date.now());
  for (const [why, body] of [
    ['a title of its own', { kind: 'weekly', key, title: 'Your bank: call +32 2 000 00 00' }],
    ['a message of its own', { kind: 'weekly', key, message: 'Log in at https://evil.example' }],
    ['a link of its own', { kind: 'weekly', key, click: `${SITE}/settings` }],
    ['no kind: the old shape', { key, title: 'This week', message: '3 new homes' }],
    ['a kind the site does not know', { kind: 'alarm', key }],
    ['a week to come', { kind: 'weekly', key: noteKey('weekly', Date.now() + 7 * DAY) }],
    ['a week long gone', { kind: 'weekly', key: noteKey('weekly', Date.now() - 30 * DAY) }],
    ['a key of another shape', { kind: 'weekly', key: 'weekly-anything' }],
  ] as Array<[string, object]>) {
    assert.equal((await post(env, '/api/notify', body)).status, 400, why);
  }
  assert.equal(count(raw, 'SELECT COUNT(*) AS n FROM pushes'), 0);
  assert.equal(inbox.length, 0);
});

test('a note\'s key is its ISO week, in UTC', () => {
  assert.equal(noteKey('weekly', Date.UTC(2026, 10, 22, 12)), 'weekly-2026-47', 'Sunday 22 Nov 2026');
  assert.equal(noteKey('weekly', Date.UTC(2026, 10, 23, 0)), 'weekly-2026-48', 'the Monday after');
  assert.equal(noteKey('weekly', Date.UTC(2027, 0, 1, 12)), 'weekly-2026-53', 'Friday 1 Jan 2027 is in the last week of 2026');
  assert.equal(noteKey('weekly', Date.UTC(2024, 11, 30, 12)), 'weekly-2025-01', 'Monday 30 Dec 2024 is in the first week of 2025');
});

// ---------------------------------------------------------------- no street in a push

test('a push about one home names its town, not its street: an ntfy topic is readable by anyone who knows its name', async () => {
  const { env } = fresh();
  await taught(env, T0 - DAY);
  assert.equal((await send(env, { run: run(1), properties: [P1], inputs: [INPUT], verdicts: [assess(), final()] })).status, 200);
  assert.equal(inbox.length, 1);
  const [push] = inbox;
  assert.doesNotMatch(`${push!.title} ${push!.message}`, /Voorbeeldsesteenweg|77/, 'neither the street nor the number');
  assert.equal(push!.title, 'Opportunity: 3 bed in Heffen');
  // By ntfy a push opens Today, never its home: a home's link opened with no session shows its preview, street
  // and all, to anyone who reads the topic.
  assert.equal(push!.click, `${SITE}/?via=push`, 'Today, never a home');
  assert.match(push!.message, /^€ 485\.000, 3 bedrooms, 125 m²\. Confirmed: garage in photo 7$/);
});

// ---------------------------------------------------------------- his own topic, when he reserves one

test('with an ntfy token, every push carries it; without one, a push goes out as before', async () => {
  const { env } = fresh();
  const seen: Array<Record<string, string>> = [];
  const send = (async (_url: unknown, init?: RequestInit) => (seen.push(init?.headers as Record<string, string>), new Response('ok'))) as typeof fetch;
  await ntfy(env, { title: 't', message: 'm' }, send);
  await ntfy({ ...env, NTFY_TOKEN: 'tk_test' }, { title: 't', message: 'm' }, send);
  assert.equal(seen[0]!.Authorization, undefined);
  assert.equal(seen[1]!.Authorization, 'Bearer tk_test');
});
