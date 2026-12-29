// What a run stores and what is pushed for it, check by check. Everything goes through
// the Worker, on real SQL, with a stand-in for ntfy.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { noteKey } from './alarm.ts';
import { cron, ROOM, sendDue, sourceReport, SITE } from './push.ts';
import { addReaction, markCalibrated, REASONS } from './store.ts';
import { browse, get, INPUT, input, ntfyInbox, OWNERS, post, session, setStep, stepNow, T0, taught, testDb, verdict } from './lib/testdb.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { ALARM } from './lib/site-address.ts';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
let up = true;
const inbox = ntfyInbox(() => up);
const fresh = () => { inbox.length = 0; up = true; return testDb(); };

const P1 = { id: 'p_1', postcode: '2801', street: 'Voorbeeldsesteenweg', number: '89', price: 489000, bedrooms: 4, living_m2: 153, status: 'for_sale' };
const P2 = { id: 'p_2', postcode: '2800', street: 'Modelstraat', number: '12', price: 410000, status: 'for_sale' };
const listing = (id: string, property_id: string, over: object = {}) => ({ key: `site-a:${id}`, property_id, source: 'site-a', source_id: id,
  url: `https://x/${id}`, data: {}, hash: 'h', row_hash: 'r', price: 489000, status: 'for_sale', missed_runs: 0, gone: false, ...over });
/** A finished run, `hours` after T0. */
const done = (n: number, hours: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + hours * HOUR, finished: T0 + hours * HOUR + MIN });
const opportunity = (over: object = {}) => verdict({ tier: 'opportunity', score: 85, why: 'A garage, and EPC B', ...over });
const send = async (env: any, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return JSON.parse(text);
};
const n = (raw: any, sql: string) => (raw.prepare(sql).get() as any).n;

// ---------------------------------------------------------------- the silence alarm

test('a run that started, wrote a batch and died does not hold off the 24 h alarm', async () => {
  const { env } = fresh();
  const health = async () => (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  await send(env, { run: done(1, 0) });
  await send(env, { run: { id: 'r_2', kind: 'normal', started: T0 + 20 * HOUR }, properties: [P1] });   // never finishes
  assert.equal((await cron(env, T0 + 23 * HOUR)).silence, 'quiet');
  assert.equal((await cron(env, T0 + 25 * HOUR)).silence, 'alarmed');
  assert.equal(inbox.length, 1);
  assert.match(inbox[0]!.title, /no run finished/);
  assert.match(inbox[0]!.message, /did not finish/, 'it says a later run started and stopped');
  assert.equal((await cron(env, T0 + 26 * HOUR)).silence, 'already');
  assert.equal(inbox.length, 1);
  assert.ok((await health()).includes('not finished'), 'Health says the last run did not finish');
  await send(env, { run: { id: 'r_2', kind: 'normal', started: T0 + 20 * HOUR, status: 'failed', summary: 'collect stopped' } });
  assert.ok((await health()).includes(', failed'), 'and says so when the run reported it failed');
});

test('runs that only ever start are a silence too, and no run at all is not', async () => {
  const { env } = fresh();
  assert.equal((await cron(env, T0)).silence, 'never-ran');
  await send(env, { run: { id: 'r_1', kind: 'sweep', started: T0 } });
  assert.equal((await cron(env, T0 + 25 * HOUR)).silence, 'alarmed');
  assert.equal(inbox.length, 1);
});

// ---------------------------------------------------------------- opportunities

test('an opportunity is pushed once, whatever is sent again', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  const batch = { run: done(1, 0), properties: [P1], listings: [listing('1', 'p_1')], inputs: [INPUT], verdicts: [opportunity()] };
  assert.equal((await send(env, batch)).pushed, 1);
  assert.deepEqual(inbox, [{ title: 'Opportunity: 4 bed in Heffen',
    message: '€ 489.000, 4 bedrooms, 153 m². A garage, and EPC B', click: `${SITE}/?via=push` }]);   // by ntfy: Today, never a home
  await send(env, batch);                                                              // the same batch, retried
  await send(env, { run: done(2, 6), inputs: [INPUT], verdicts: [opportunity({ score: 90 })] });   // judged again
  await cron(env, T0 + 7 * HOUR);
  assert.equal(inbox.length, 1);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM pushes WHERE kind = 'opportunity' AND sent_at IS NOT NULL`), 1);
});

test('nothing is pushed before he calibrated, or for what he saw while calibrating', async () => {
  const { env, raw } = fresh();
  await send(env, { run: done(1, 0), properties: [P1], inputs: [INPUT], verdicts: [opportunity()] });
  await cron(env, T0 + HOUR);
  assert.equal(inbox.length, 0, 'not calibrated');
  await markCalibrated(env, OWNERS, T0 + 2 * HOUR);
  await cron(env, T0 + 3 * HOUR);
  assert.equal(inbox.length, 0, 'judged before he calibrated');
  await send(env, { run: done(2, 6), inputs: [INPUT], verdicts: [opportunity({ judge_version: 'jv2' })] });
  assert.equal(inbox.length, 0, 'the same home judged again: he has seen it');
});

test('only a final verdict is pushed, and never a home he turned down or one that is gone', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  await send(env, { run: done(1, 0), properties: [P1, P2, { id: 'p_3', status: 'gone' }], inputs: [INPUT],
    verdicts: [opportunity({ stage: 'assess' }), opportunity({ property_id: 'p_2' }), opportunity({ property_id: 'p_3' })] });
  assert.deepEqual(inbox.map((m) => [m.title, m.click]), [['Opportunity: Mechelen', `${SITE}/?via=push`]]);   // p_2, by ntfy: Today, never a home
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_4', 1, 1);
            INSERT INTO reactions (property_id, at, thumb) VALUES ('p_4', 5, 1), ('p_4', 9, -1)`);
  await send(env, { run: done(2, 6), inputs: [INPUT], verdicts: [opportunity({ property_id: 'p_4' }), opportunity()] });
  assert.deepEqual(inbox.map((m) => [m.title, m.click]), [['Opportunity: Mechelen', `${SITE}/?via=push`], ['Opportunity: 4 bed in Heffen', `${SITE}/?via=push`]],
    'p_1 is final now; p_4 he turned down');
});

test('a home judged while he was calibrating is pushed; the ones he saw are not', async () => {
  const { env, raw } = fresh();
  await send(env, { run: done(1, 0), properties: [P1, P2], inputs: [INPUT], verdicts: [opportunity()] });     // he sees p_1 on the site
  const live = { id: 'r_2', kind: 'normal', started: T0 + 6 * HOUR };                                         // a run is under way
  await send(env, { run: live, properties: [P2] });
  await markCalibrated(env, OWNERS, T0 + 6 * HOUR + 20 * MIN);                                                        // he finishes while it runs
  await send(env, { run: live, inputs: [INPUT], verdicts: [opportunity({ property_id: 'p_2' }), opportunity({ judge_version: 'jv2' })] });
  await send(env, { run: { ...live, finished: T0 + 7 * HOUR } });                                             // its homes go out as it ends
  assert.deepEqual(inbox.map((m) => [m.title, m.click]), [['Opportunity: Mechelen', `${SITE}/?via=push`]], 'p_2 is news; p_1 he saw while calibrating');
  await send(env, { run: done(3, 12), inputs: [INPUT], verdicts: [opportunity({ judge_version: 'jv3' }), opportunity({ property_id: 'p_2', judge_version: 'jv3' })] });
  await cron(env, T0 + 13 * HOUR);
  assert.equal(inbox.length, 1);
  raw.exec(`DELETE FROM pushes WHERE key = 'p_2'`);                     // as if p_2 had not been told yet
  await markCalibrated(env, OWNERS, T0 + 14 * HOUR);                            // he presses the button a second time
  await cron(env, T0 + 15 * HOUR);
  assert.equal(inbox.length, 2, 'pressing it again does not mark news as seen');
});

test('two sends at the same moment deliver one message', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  up = false;
  await send(env, { run: done(1, 0), properties: [P1], inputs: [INPUT], verdicts: [opportunity()] });         // claimed, not sent
  up = true;
  const slow = (async (...a: Parameters<typeof fetch>) => { await new Promise((r) => setTimeout(r, 30)); return globalThis.fetch(...a); }) as typeof fetch;
  const both = await Promise.all([sendDue(env, T0, ROOM, slow), sendDue(env, T0, ROOM, slow)]);
  assert.equal(inbox.length, 1);
  assert.equal(both[0]!.sent + both[1]!.sent, 1);
  // A send that died half way holds the home's delivery for a minute, then it is tried again.
  raw.exec(`UPDATE pushes SET sent_at = NULL`);
  raw.exec(`INSERT INTO deliveries (person_id, hunt_id, key, at, sending_until) VALUES ('${OWNER}', '${OWNER_HUNT}', 'p_1', ${T0}, ${T0 + MIN})`);
  assert.equal((await sendDue(env, T0 + 1000, ROOM)).sent, 0);
  assert.equal((await sendDue(env, T0 + 2 * MIN, ROOM)).sent, 1);
});

test('a push still waiting is dropped when the home stops being one to tell him about', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  up = false;
  await send(env, { run: done(1, 0), properties: [P1, P2, { id: 'p_3' }], inputs: [INPUT],
    verdicts: [opportunity(), opportunity({ property_id: 'p_2' }), opportunity({ property_id: 'p_3' })] });
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM pushes WHERE sent_at IS NULL`), 3);
  setStep(raw, 'p_1', 'passed');                                                                         // he passed on it meanwhile
  await send(env, { run: done(2, 6), properties: [{ id: 'p_2', status: 'gone' }] });                          // and this one sold
  up = true;
  assert.equal((await cron(env, T0 + 7 * HOUR)).sent, 1);
  assert.deepEqual(inbox.map((m) => [m.title, m.click]), [['A new opportunity', `${SITE}/?via=push`]]);   // p_3
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM pushes`), 1, 'the two claims are gone, not waiting');
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_4', 1, 1)`);
  setStep(raw, 'p_4', 'passed');
  await send(env, { run: done(3, 12), inputs: [INPUT], verdicts: [opportunity({ property_id: 'p_4' })] });
  await cron(env, T0 + 13 * HOUR);
  assert.equal(inbox.length, 1, 'a home he passed on is never claimed');
});

test('a push ntfy refused is sent later, once', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  up = false;
  const res = await send(env, { run: done(1, 0), properties: [P1], inputs: [INPUT], verdicts: [opportunity()] });
  assert.equal(res.pushed, 0, 'the batch is stored all the same');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM pushes WHERE sent_at IS NULL`), 1);
  up = true;
  assert.equal((await cron(env, T0 + HOUR)).sent, 1);
  assert.equal((await cron(env, T0 + 2 * HOUR)).sent, 0);
  assert.equal(inbox.length, 1);
});

test('the run may push a note under a key, once', async () => {
  const { env } = fresh();
  const note = { kind: 'weekly', key: noteKey('weekly', Date.now()) };
  assert.equal((await post(env, '/api/notify', note)).status, 200);
  assert.equal((await post(env, '/api/notify', note)).status, 200);
  assert.equal(inbox.length, 1);
  assert.equal((await post(env, '/api/notify', { kind: 'weekly' })).status, 400, 'no key');
});

// ---------------------------------------------------------------- verdicts and inputs

test('a verdict names its stage, its input and its judge, or it is refused whole', async () => {
  const { env, raw } = fresh();
  const base = { run: done(1, 0), properties: [P1], inputs: [INPUT] };
  for (const bad of [{ stage: undefined }, { stage: 'maybe' }, { input_hash: '' }, { judge_version: '' }, { input_hash: 'f'.repeat(32) }]) {
    const res = await send(env, { ...base, verdicts: [verdict(bad)] }, 400);
    assert.match(res.error, /verdict/);
  }
  assert.equal(n(raw, 'SELECT COUNT(*) AS n FROM properties'), 0, 'nothing from a refused batch is written');
  await send(env, { ...base, verdicts: [verdict()] });
  await send(env, { run: done(2, 6), verdicts: [verdict({ tier: 'no' })] });           // its input is already stored
  assert.equal(n(raw, 'SELECT COUNT(*) AS n FROM inputs'), 1);
});

test('assess and final of one run both exist, and final is the current one', async () => {
  const { env, raw } = fresh();
  const raw_json = { tier: 'maybe', reasoning: 'the judge said so' };
  await send(env, { run: done(1, 0), properties: [P1], inputs: [INPUT],
    verdicts: [verdict({ stage: 'final', tier: 'maybe', raw: raw_json }), verdict({ stage: 'assess', tier: 'opportunity' })] });
  const rows = () => raw.prepare('SELECT id, tier, current FROM verdicts ORDER BY id').all().map((r: any) => [r.id, r.tier, r.current]);
  assert.deepEqual(rows(), [[`p_1:r_1:assess:${OWNER_HUNT}`, 'opportunity', 0], [`p_1:r_1:final:${OWNER_HUNT}`, 'maybe', 1]]);
  assert.deepEqual(JSON.parse((raw.prepare(`SELECT raw FROM verdicts WHERE stage = 'final'`).get() as any).raw), raw_json);
  await send(env, { run: done(1, 0), verdicts: [verdict({ stage: 'assess', tier: 'opportunity' })] });   // resent alone
  assert.deepEqual(rows(), [[`p_1:r_1:assess:${OWNER_HUNT}`, 'opportunity', 0], [`p_1:r_1:final:${OWNER_HUNT}`, 'maybe', 1]]);
});

test('an older run arriving late does not take the current verdict', async () => {
  const { env, raw } = fresh();
  await send(env, { run: done(2, 6), properties: [P1], inputs: [INPUT], verdicts: [verdict({ stage: 'assess', tier: 'no' })] });
  await send(env, { run: done(1, 0), verdicts: [verdict({ stage: 'final', tier: 'opportunity' })] });
  assert.equal((raw.prepare('SELECT id FROM verdicts WHERE current = 1').get() as any).id, `p_1:r_2:assess:${OWNER_HUNT}`);
});

test('an input is stored under the hash of its own text, or refused', async () => {
  const { env, raw } = fresh();
  const res = await send(env, { run: done(1, 0), inputs: [{ hash: INPUT.hash, json: '{"listings":[1]}' }] }, 400);
  assert.match(res.error, /input/);
  const other = input('{"listings":[{"price":489000}]}');
  await send(env, { run: done(1, 0), inputs: [other, other] });
  assert.equal((raw.prepare('SELECT json FROM inputs WHERE hash = ?').get(other.hash) as any).json, other.json);
});

// ---------------------------------------------------------------- one run at a time

test('a second run is refused while the first holds the lease', async () => {
  const { env, raw } = fresh();
  const start = (id: string, over: object = {}) => post(env, '/api/run/start', { id, kind: 'normal', started: T0, ...over });
  const first = await start('r_1', { sha: 'abc1234', hunts: [{ hunt: OWNER_HUNT, judge_version: 'a1b2c3d4e5f6' }] });
  assert.equal(first.status, 200);
  const body = await first.json() as any;
  assert.ok(body.lease_until > Date.now() + 40 * MIN && body.lease_until < Date.now() + 50 * MIN);
  assert.deepEqual([body.calibrated, body.last_done], [false, null]);

  const second = await start('r_2', { started: T0 + HOUR });
  assert.equal(second.status, 409);
  assert.equal(((await second.json()) as any).run.id, 'r_1');
  await send(env, { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR }, properties: [P1] }, 409);
  assert.equal(n(raw, 'SELECT COUNT(*) AS n FROM properties'), 0);

  assert.equal((await start('r_1')).status, 200, 'the holder may renew');
  await send(env, { run: { id: 'r_1', kind: 'normal', started: T0, status: 'done', finished: T0 + MIN } });
  assert.deepEqual({ ...(raw.prepare(`SELECT status, lease_until, sha, (SELECT judge_version FROM run_hunts WHERE run_id = 'r_1' AND hunt_id = '${OWNER_HUNT}') AS judge_version
    FROM runs WHERE id = 'r_1'`).get() as object) }, { status: 'done', lease_until: null, sha: 'abc1234', judge_version: 'a1b2c3d4e5f6' });
  assert.equal((await start('r_2', { started: T0 + HOUR })).status, 200, 'the first run is done');

  raw.exec(`UPDATE runs SET lease_until = 1 WHERE id = 'r_2'`);                         // r_2 died an hour ago
  assert.equal((await start('r_3', { started: T0 + 2 * HOUR, lease_minutes: 120 })).status, 200);
  await send(env, { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR }, properties: [P1] }, 409);
  await send(env, { run: { id: 'r_3', kind: 'normal', started: T0 + 2 * HOUR, status: 'failed' } });
  assert.equal((await start('r_4', { started: T0 + 3 * HOUR })).status, 200, 'a failed run lets go');
  assert.equal((await start('r_5', { started: T0 + 4 * HOUR, lease_minutes: 9999 })).status, 400);
});

test('a run keeps the lease length it asked for, and a run that ended cannot start again', async () => {
  const { env, raw } = fresh();
  const lease = () => (raw.prepare(`SELECT lease_until FROM runs WHERE id = 'r_1'`).get() as any).lease_until - Date.now();
  const run = { id: 'r_1', kind: 'normal', started: T0 };
  assert.equal((await post(env, '/api/run/start', { ...run, lease_minutes: 5 })).status, 200);
  await send(env, { run, properties: [P1] });
  assert.ok(lease() > 4 * MIN && lease() < 6 * MIN, `a write renews by the five minutes asked for, not by ${Math.round(lease() / MIN)}`);
  await send(env, { run: { ...run, status: 'done', finished: T0 + MIN } });
  const again = await post(env, '/api/run/start', run);
  assert.equal(again.status, 409);
  assert.match(((await again.json()) as any).error, /ended/);
});

test('two runs that start in the same instant: one is refused', async () => {
  const { env, raw } = fresh();
  // Both runs look for a holder, find none, and only then write: the check alone cannot stop
  // the second one. Here every write waits a moment, so both looks come first.
  const db = env.DB as any;
  const write = db.batch.bind(db);
  db.batch = async (list: unknown[]) => { await new Promise((r) => setTimeout(r, 20)); return write(list); };
  const batch = (id: string, started: number, p: object) => post(env, '/api/ingest', { run: { id, kind: 'normal', started }, properties: [p] });
  const both = await Promise.all([batch('r_1', T0, P1), batch('r_2', T0 + HOUR, P2)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal(n(raw, 'SELECT COUNT(*) AS n FROM properties'), 1, 'the refused batch wrote nothing');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM runs`), 1);
  raw.exec(`UPDATE runs SET status = 'done', lease_until = NULL`);
  const starts = await Promise.all([post(env, '/api/run/start', { id: 'r_3', kind: 'normal', started: T0 + 2 * HOUR }),
    post(env, '/api/run/start', { id: 'r_4', kind: 'normal', started: T0 + 3 * HOUR })]);
  assert.deepEqual(starts.map((r) => r.status).sort(), [200, 409], 'the same for two that announce themselves at once');
});

test('a run whose clock is ahead is refused, so it cannot freeze the runs after it', async () => {
  const { env } = fresh();
  await send(env, { run: { id: 'r_1', kind: 'normal', started: Date.now() + 10 * MIN } }, 400);
  await send(env, { run: { id: 'r_1', kind: 'normal', started: Date.now() + MIN, finished: Date.now() + MIN } });
});

test('a batch that is too heavy is refused before it is read', async () => {
  const { env } = fresh();
  await send(env, { run: done(1, 0), summary: 'x'.repeat(2_600_000) }, 413);
  await send(env, { run: done(1, 0), inputs: [input(JSON.stringify({ text: 'x'.repeat(200_001) }))] }, 400);
  const pairs = Array.from({ length: 5 }, (_, i) => ({ from: `p_a${i}`, into: `p_b${i}` }));
  await send(env, { run: done(1, 0), properties: pairs.flatMap((m) => [{ id: m.from }, { id: m.into }]), merges: pairs }, 400);
});

test('a write renews the lease, and a late batch from an old run takes none', async () => {
  const { env, raw } = fresh();
  const lease = (id: string) => (raw.prepare('SELECT lease_until FROM runs WHERE id = ?').get(id) as any).lease_until;
  await send(env, { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR }, properties: [P1] });
  raw.exec(`UPDATE runs SET lease_until = ${Date.now() + MIN} WHERE id = 'r_2'`);
  await send(env, { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR }, properties: [P2] });
  assert.ok(lease('r_2') > Date.now() + 40 * MIN);
  await send(env, { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR, finished: T0 + 2 * HOUR } });
  await send(env, { run: { id: 'r_1', kind: 'normal', started: T0 }, properties: [P1] });    // an old run's batch, late
  assert.equal(lease('r_1'), null);
  const meta = await (await get(env, '/api/state?kind=meta')).json() as any;
  assert.deepEqual(meta, { contract: 2, calibrated: false, calibrated_at: null, last_run: T0 + 2 * HOUR, running: null });
});

// ---------------------------------------------------------------- sources

const health = (source: string, over: object = {}) => ({ source, requests: 10, results: 30, seen: 40, read: 10,
  fill: { price: 1, epc_label: 0.9 }, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '', ...over });
/** Run number `i`, six hours after the one before, with these health rows; then the cron. */
const runWith = async (env: any, i: number, rows: object[]) => {
  await send(env, { run: done(i, i * 6), health: rows });
  return cron(env, T0 + i * 6 * HOUR + 10 * MIN);
};

test('a source bad twice running pushes once, and again only after it recovered', async () => {
  const { env } = fresh();
  const bad = health('site-a', { outcome: 'challenge', detail: 'the page asked for a check' });
  await runWith(env, 1, [health('site-a'), health('site-b')]);
  await runWith(env, 2, [bad, health('site-b')]);
  assert.equal(inbox.length, 0, 'once is not yet a pattern');
  await runWith(env, 3, [bad, health('site-b')]);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0]!.title, `${ALARM}Site A needs a look`);
  assert.match(inbox[0]!.message, /challenge/);
  assert.equal(inbox[0]!.click, `${SITE}/health`);
  await runWith(env, 4, [bad, health('site-b')]);
  assert.equal(inbox.length, 1, 'still broken: no second push');
  await runWith(env, 5, [health('site-a'), health('site-b')]);
  await runWith(env, 6, [bad, health('site-b')]);
  await runWith(env, 7, [bad, health('site-b')]);
  assert.equal(inbox.length, 2, 'broken again after a good run');
});

test('no alert mail is not a failure, until five days pass without one', async () => {
  const { env } = fresh();
  const none = health('site-e', { outcome: 'no_alert_mail', seen: 0, read: 0, fill: {} });
  await runWith(env, 1, [health('site-e', { seen: 4, read: 0, fill: {} })]);
  for (let i = 2; i <= 21; i++) await runWith(env, i, [none]);          // 120 hours since the last mail
  assert.equal(inbox.length, 0);
  await runWith(env, 22, [none]);
  await runWith(env, 23, [none]);
  assert.equal(inbox.length, 1);
  assert.match(inbox[0]!.message, /5 days/);
});

// A source that answers but returns far less than usual, or nothing at all: quiet-faults.test.ts.

test('a field that stops being filled pushes; a thin run proves nothing', async () => {
  const { env } = fresh();
  for (let i = 1; i <= 4; i++) await runWith(env, i, [health('site-a')]);
  await runWith(env, 5, [health('site-a', { read: 3, fill: { price: 1, epc_label: 0 } })]);
  assert.equal(inbox.length, 0, 'three listings read');
  await runWith(env, 6, [health('site-a', { read: 22, fill: { price: 1, epc_label: 0.1 } })]);
  assert.equal(inbox.length, 1);
  assert.match(inbox[0]!.message, /Of its last 22 ads 10% state an EPC label, usually 84%\./);
});

test('thin runs add up: a field gone over several small runs pushes', async () => {
  const { env } = fresh();
  for (let i = 1; i <= 4; i++) await runWith(env, i, [health('site-a')]);
  const thin = health('site-a', { read: 3, fill: { price: 1, epc_label: 0 } });
  for (let i = 5; i <= 7; i++) await runWith(env, i, [thin]);
  assert.equal(inbox.length, 0, 'nine ads without it, among ten and more with');
  for (let i = 8; i <= 11; i++) await runWith(env, i, [thin]);
  assert.equal(inbox.length, 1, 'twenty-one ads in a row without it, or nearly');
  assert.match(inbox[0]!.message, /state an EPC label, usually 90%/);
});

test('a source that stops reporting pushes', async () => {
  const { env } = fresh();
  for (let i = 1; i <= 4; i++) await runWith(env, i, [health('site-a'), health('site-d')]);
  await runWith(env, 5, [health('site-d')]);                           // Site A wrote no row at all
  assert.deepEqual(inbox.map((m) => m.title), [`${ALARM}Site A needs a look`]);
  assert.match(inbox[0]!.message, /did not report/);
  await send(env, { run: { id: 'r_mac', kind: 'mac', started: T0 + 31 * HOUR, finished: T0 + 31 * HOUR + MIN }, health: [health('site-e')] });
  await cron(env, T0 + 32 * HOUR);
  assert.equal(inbox.length, 1, 'a pass from the Mac reads one source: the others are not missing');
});

// ---------------------------------------------------------------- the failing page

test('the page a parser could not read is kept, and only he can download it', async () => {
  const { env, raw } = fresh();
  const html = '<html><script>window.classified = {broken</script></html>';
  const page = { source: 'site-a', url: 'https://www.site-a.test/en/classified/1', outcome: 'parse_error',
    detail: 'window.classified is not JSON', body: gzipSync(html).toString('base64') };
  const batch = { run: done(1, 0), health: [health('site-a', { outcome: 'parse_error', parse_failures: 1 })], pages: [page] };
  await send(env, batch);
  await send(env, batch);
  assert.equal(n(raw, 'SELECT COUNT(*) AS n FROM failed_pages'), 1);
  assert.equal((await browse(env, '/health/page/r_1/site-a')).status, 303, 'no session');
  const res = await browse(env, '/health/page/r_1/site-a', { headers: { cookie: await session(env) } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/gzip');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(gunzipSync(Buffer.from(await res.arrayBuffer())).toString(), html);
  assert.equal((await browse(env, '/health/page/r_1/site-e', { headers: { cookie: await session(env) } })).status, 404);
  const shown = await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  assert.ok(shown.includes('href="/health/page/r_1/site-a"'), 'Health links to it');
  await send(env, { run: done(1, 0), pages: [{ ...page, body: 'not base64 !!' }] }, 400);
  await send(env, { run: done(1, 0), pages: [{ ...page, body: 'A'.repeat(1_500_001) }] }, 400);
});

// ---------------------------------------------------------------- merging

test('a home merged into another takes its ads and their history with it; what he did stays under the id he did it on', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  await send(env, { run: done(1, 0), properties: [P1, P2], listings: [listing('1', 'p_1'), listing('2', 'p_2')], inputs: [INPUT],
    events: [{ property_id: 'p_1', listing_key: 'site-a:1', at: T0, kind: 'new', new: '489000' }],
    verdicts: [opportunity()] });
  assert.equal(inbox.length, 1, 'p_1 was pushed');
  raw.exec(`INSERT INTO reactions (property_id, verdict_id, at, thumb, because) VALUES ('p_1', 'p_1:r_1:final:${OWNER_HUNT}', 5, 1, 'the garden');
            INSERT INTO notes (property_id, at, body) VALUES ('p_1', 6, 'call the agent')`);
  setStep(raw, 'p_1', 'visiting', 7);

  await send(env, { run: done(2, 6), merges: [{ from: 'p_1', into: 'p_2' }], listings: [listing('1', 'p_2')],
    inputs: [INPUT], verdicts: [opportunity({ property_id: 'p_2' })] });
  for (const t of ['events', 'listings']) {
    assert.equal(n(raw, `SELECT COUNT(*) AS n FROM ${t} WHERE property_id = 'p_1'`), 0, t);
  }
  // What he did is never moved by a machine (and a home he clicked on is not merged away at
  // all: same-review.test.ts). These rows were put here without a click, as older data has them.
  for (const t of ['reactions', 'notes']) assert.equal(n(raw, `SELECT COUNT(*) AS n FROM ${t} WHERE property_id = 'p_1'`), 1, t);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM reactions WHERE property_id = 'p_2'`), 0);
  const kept = raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_2'`).get() as any;
  const step2 = raw.prepare(`SELECT step, at FROM steps WHERE property_id = 'p_2'`).get();
  assert.deepEqual([step2 ?? null, kept.merged_into], [null, null], 'the home that stays has only the steps he took on it');
  assert.equal(stepNow(raw, 'p_1'), 'visiting');
  assert.equal(inbox.length, 1, 'the same home under its new id is not pushed again');

  const cookie = await session(env);
  const old = await browse(env, '/p/p_1', { headers: { cookie } });
  assert.deepEqual([old.status, old.headers.get('location')], [303, '/p/p_2']);
  const all = await (await browse(env, '/all', { headers: { cookie } })).text();
  assert.ok(all.includes('p=p_2') && !all.includes('p=p_1'), 'the old home is not listed');
  const beside = await browse(env, '/all?type=house&p=p_1', { headers: { cookie } });
  assert.deepEqual([beside.status, beside.headers.get('location')], [303, '/all?type=house&p=p_2'], 'nor shown beside the list');
  const state = await (await get(env, '/api/state?kind=properties')).json() as any;
  assert.equal(state.rows.find((r: any) => r.id === 'p_1').merged_into, 'p_2');

  for (const bad of [{ from: 'p_2', into: 'p_2' }, { from: 'p_2', into: 'p_1' }, { from: 'p_2', into: 'p_9' }, { from: 'p_9', into: 'p_2' }]) {
    await send(env, { run: done(3, 12), merges: [bad] }, 400);
  }
});

test('rows for a home that was merged away are refused, in the same batch and after', async () => {
  const { env, raw } = fresh();
  await taught(env, T0 - DAY);
  await send(env, { run: done(1, 0), properties: [P1, P2, { id: 'p_3' }], inputs: [INPUT] });
  const merge = { from: 'p_1', into: 'p_2' };
  const rows: Array<[string, object]> = [
    ['a listing', { listings: [listing('1', 'p_1')] }],
    ['a verdict', { verdicts: [opportunity()] }],
    ['an event', { events: [{ property_id: 'p_1', at: T0, kind: 'price', old: '1', new: '2' }] }],
    ['a candidate', { candidates: [{ a: 'p_1', b: 'p_3' }] }],
  ];
  for (const [what, body] of rows) {
    const res = await send(env, { run: done(2, 6), merges: [merge], ...body }, 400);
    assert.match(res.error, /p_1 .*merged into p_2/, `${what} for the home being merged`);
  }
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE merged_into IS NOT NULL`), 0);
  await send(env, { run: done(2, 6), merges: [merge] });
  for (const [what, body] of rows) {
    const res = await send(env, { run: done(3, 12), ...body }, 400);
    assert.match(res.error, /p_1 .*merged into p_2/, `${what} for the home merged earlier`);
  }
  assert.equal(inbox.length, 0);
  await send(env, { run: done(3, 12), merges: [merge], verdicts: [opportunity({ property_id: 'p_2' })] });   // the merge again, and the right id
  assert.deepEqual(inbox.map((m) => [m.title, m.click]), [['Opportunity: Mechelen', `${SITE}/?via=push`]]);   // p_2
  await send(env, { run: done(4, 18), merges: [{ from: 'p_1', into: 'p_3' }] }, 400);                         // it already went elsewhere
});

test('merges in one batch must not lean on each other', async () => {
  const { env, raw } = fresh();
  await send(env, { run: done(1, 0), properties: [{ id: 'p_a' }, { id: 'p_b' }, { id: 'p_c' }] });
  await send(env, { run: done(2, 6), merges: [{ from: 'p_b', into: 'p_c' }, { from: 'p_a', into: 'p_b' }] }, 400);
  await send(env, { run: done(2, 6), merges: [{ from: 'p_a', into: 'p_b' }, { from: 'p_b', into: 'p_a' }] }, 400);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE merged_into IS NOT NULL`), 0);
});

test('the matcher records the pairs it is unsure of, and reads what was decided', async () => {
  const { env, raw } = fresh();
  await send(env, { run: done(1, 0), properties: [P1, P2],
    candidates: [{ a: 'p_2', b: 'p_1', reason: 'same street and price, no number' }, { a: 'p_1', b: 'p_2', reason: 'again' }] });
  // Sent twice, it is one pair; while he has said nothing about it, it reads as the rules worded it last.
  assert.equal((raw.prepare(`SELECT reason FROM match_candidates`).get() as any).reason, 'again');
  raw.exec(`UPDATE match_candidates SET decided = 'different', decided_at = 9, his_at = 9, apart = 1`);
  await send(env, { run: done(1, 0), candidates: [{ a: 'p_1', b: 'p_2', reason: 'once more' }] });
  const got = await (await get(env, '/api/state?kind=candidates')).json() as any;
  assert.deepEqual(got.rows, [{ id: 1, a: 'p_1', b: 'p_2', reason: 'again', decided: 'different', decided_at: 9, apart: true, evidence: null, settled: null, his: true, moved: false }]);
  await send(env, { run: done(1, 0), candidates: [{ a: 'p_1', b: 'p_1' }] }, 400);
});

// ---------------------------------------------------------------- what the run remembers

test('a property update with nothing in a field keeps what was known', async () => {
  const { env, raw } = fresh();
  await send(env, { run: done(1, 0), properties: [{ ...P1, lat: 51.0065, lon: 4.4486, main_photo: 'https://x/a.jpg' }] });
  await send(env, { run: done(2, 6), properties: [{ id: 'p_1', postcode: '2801', price: 480000, status: 'under_option' }] });
  const p = raw.prepare('SELECT * FROM properties').get() as any;
  assert.deepEqual([p.street, p.number, p.lat, p.bedrooms, p.main_photo, p.price, p.status],
    ['Voorbeeldsesteenweg', '89', 51.0065, 4, 'https://x/a.jpg', 480000, 'under_option']);
});

test('a listing no search returned this run keeps the time it was last seen in one', async () => {
  const { env } = fresh();
  await send(env, { run: done(1, 0), properties: [P1], listings: [listing('1', 'p_1')] });
  await send(env, { run: done(2, 6), listings: [listing('1', 'p_1', { seen: false, missed_runs: 1 })] });
  const rows = (await (await get(env, '/api/state?kind=listings')).json() as any).rows;
  assert.deepEqual([rows[0].seen_in_search, rows[0].missed_runs], [T0, 1]);
  await send(env, { run: done(3, 12), listings: [listing('1', 'p_1')] });
  const later = (await (await get(env, '/api/state?kind=listings')).json() as any).rows;
  assert.equal(later[0].seen_in_search, T0 + 12 * HOUR);
});

/** What a row was left out of the search for, as the run read it (contract 2). */
const OUT = { postcode: '4000', type: 'house', price: 950000, bedrooms: 5 };

test('rows found out of scope and mails already read come back to the next run', async () => {
  const { env } = fresh();
  await send(env, { run: done(1, 0), skipped: [{ key: 'site-b:VBD1', row_hash: 'aa', facts: OUT }, { key: 'site-c:9', row_hash: 'bb', facts: OUT }],
    mail: [{ id: '1794812400000123', source: 'site-e', outcome: 'ok', listings: 4 }] });
  await send(env, { run: done(2, 6), skipped: [{ key: 'site-b:VBD1', row_hash: 'cc', facts: OUT }],
    mail: [{ id: '1794812400000123', source: 'site-e', outcome: 'ok', listings: 4 }, { id: '1794812400000456', source: 'site-e' }] });
  const skipped = await (await get(env, '/api/state?kind=skipped')).json() as any;
  assert.deepEqual(skipped, { rows: [{ key: 'site-b:VBD1', row_hash: 'cc', facts: OUT }, { key: 'site-c:9', row_hash: 'bb', facts: OUT }], next: null });
  const mail = await (await get(env, '/api/state?kind=mail')).json() as any;
  assert.deepEqual(mail.rows.map((r: any) => r.id).sort(), ['1794812400000123', '1794812400000456']);
});

test('the state tells the run what each home was judged on', async () => {
  const { env } = fresh();
  await send(env, { run: done(1, 0), properties: [P1, P2], inputs: [INPUT], verdicts: [verdict({ stage: 'assess', tier: 'opportunity' })] });
  const rows = (await (await get(env, '/api/state?kind=properties')).json() as any).rows;
  assert.deepEqual(rows.map((r: any) => r.verdicts),
    [{ [OWNER_HUNT]: { stage: 'assess', tier: 'opportunity', score: 62, input_hash: INPUT.hash, judge_version: 'jv1' } }, {}]);
  assert.ok(!('judged' in rows[0]));
});

test('finishing calibration records when, and only the first time', async () => {
  const { env, raw } = fresh();
  // Something judged to have taught it on: before the hunt's first verdict a Finish does nothing.
  await send(env, { run: done(1, 0), properties: [P1], inputs: [INPUT], verdicts: [opportunity()] });
  const finish = async () => browse(env, '/calibrate/finish', { method: 'POST', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } });
  assert.equal((await finish()).status, 303);
  const at = () => (raw.prepare(`SELECT calibrated_at FROM hunts WHERE id = ?`).get(OWNER_HUNT) as { calibrated_at: number | null }).calibrated_at;
  assert.ok(Math.abs(at()! - Date.now()) < 5000);
  raw.exec(`UPDATE hunts SET calibrated_at = 123 WHERE id = '${OWNER_HUNT}'`);
  await finish();
  assert.equal(at(), 123);
});

// ---------------------------------------------------------------- what the screens read

test('the screens can ask how each source is doing, without that pushing anything', async () => {
  const { env, raw } = fresh();
  assert.deepEqual(await sourceReport(env, T0), { checked: null, sources: [], runsFaulty: false });
  const bad = health('site-e', { outcome: 'challenge', detail: 'asked for a check' });
  await runWith(env, 1, [health('site-a'), health('site-e')]);
  await send(env, { run: done(2, 12), health: [health('site-a'), bad] });
  await send(env, { run: done(3, 18), health: [health('site-a'), bad] });
  const report = await sourceReport(env, T0 + 19 * HOUR);
  assert.equal(report.checked, T0 + 18 * HOUR, 'when the last run that read the sources started: it read them then');
  assert.deepEqual(report.sources.map((s) => [s.source, s.problem === null, s.last_ok]),
    [['site-a', true, T0 + 18 * HOUR], ['site-e', false, T0 + 6 * HOUR]]);
  assert.match(report.sources[1]!.problem!, /challenge/);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM pushes`), 0, 'asking claims nothing');
  assert.equal(inbox.length, 0);
});

test('a reaction can carry a one-tap reason, and the run reads it', async () => {
  const { env } = fresh();
  await send(env, { run: done(1, 0), properties: [P1] });
  assert.ok(REASONS.includes('too_small') && REASONS.includes('location'));
  await addReaction(env, OWNERS, 'p_1', -1, null, null, 5000, 'too_small');
  await addReaction(env, OWNERS, 'p_1', 1, 'the light', null, 6000);
  await assert.rejects(addReaction(env, OWNERS, 'p_1', -1, null, null, 7000, 'because I said so'), /reason/);
  const got = await (await get(env, '/api/actions?after=0')).json() as any;
  assert.deepEqual(got.rows.map((r: any) => [r.data.thumb, r.data.reason, r.data.because]), [[-1, 'too_small', null], [1, null, 'the light']]);
});
