// Alarms that are not true, and answers that wait on the push service: a source is missed only in a run
// that read others, an alarm whose reason is gone is dropped, and a service that hangs holds up no answer.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_WAIT, pushWait } from './alarm.ts';
import { CRON_BUDGET, CRON_WAIT, cron, HOLD, ROOM, sendDue, sourceReport } from './push.ts';
import { INPUT, ntfyInbox, OWNERS, post, T0, taught, testDb, verdict } from './lib/testdb.ts';
import { ALARM } from './lib/site-address.ts';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const done = (n: number, hours: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + hours * HOUR, finished: T0 + hours * HOUR + MIN });
const health = (source: string, over: object = {}) => ({ source, requests: 5, results: 20, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '',
  seen: 20, read: 10, fill: { price: 1 }, ...over });
const send = async (env: any, body: unknown) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return JSON.parse(text);
};
const P1 = { id: 'p_1', postcode: '2801', street: 'Voorbeeldsesteenweg', number: '77', price: 485000, bedrooms: 3, living_m2: 125, status: 'for_sale' };
const queued = (raw: any) => (raw.prepare(`SELECT key FROM pushes WHERE sent_at IS NULL ORDER BY key`).all() as any[]).map((r) => r.key);

/** A push service that takes the connection and never answers, as ntfy did. */
function hangingNtfy(): { calls: number } {
  const seen = { calls: 0 };
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    seen.calls++;
    return new Promise<Response>((_resolve, reject) => {
      // Node lets the process end while only a give-up timer is pending; this keeps it awake.
      const awake = setTimeout(() => reject(new Error('the send was never given up')), 5000);
      init?.signal?.addEventListener('abort', () => { clearTimeout(awake); reject(init.signal!.reason); });
    });
  }) as typeof fetch;
  return seen;
}

test('a run that only judged does not make every source look missing', async () => {
  const inbox = ntfyInbox();
  const { env, raw } = testDb();
  await send(env, { run: done(1, 0), health: [health('site-a'), health('site-b'), health('site-e', { outcome: 'no_alert_mail' })] });
  await send(env, { run: { ...done(2, 6), summary: 'judged 26 (9 opportunity, 17 maybe)' } });      // no source read, none reported
  const report = await sourceReport(env, T0 + 7 * HOUR);
  assert.deepEqual(report.sources.map((s) => [s.source, s.problem]), [['site-a', null], ['site-b', null], ['site-e', null]]);
  await cron(env, T0 + 7 * HOUR);
  assert.deepEqual(inbox, []);
  assert.deepEqual(queued(raw), []);
});

test('a source missing from a run in which others reported is still missed', async () => {
  const inbox = ntfyInbox();
  const { env } = testDb();
  await send(env, { run: done(1, 0), health: [health('site-a'), health('site-b')] });
  await send(env, { run: done(2, 6), health: [health('site-b')] });
  await send(env, { run: done(3, 7) });                                                            // and then a run that only judged
  await cron(env, T0 + 8 * HOUR);
  assert.deepEqual(inbox.map((m) => [m.title, m.message]), [[`${ALARM}Site A needs a look`, 'It did not report in the last run.']]);
});

test('an alarm queued for a reason that is gone is dropped, not sent', async () => {
  const inbox = ntfyInbox();
  const { env, raw } = testDb();
  await send(env, { run: done(1, 0), health: [health('site-a'), health('site-e', { outcome: 'no_alert_mail' })] });
  // Claimed when a source that was not read counted as missing, and never sent.
  for (const key of ['site-a', 'site-e']) {
    raw.prepare(`INSERT INTO pushes (kind, key, at, title, message) VALUES ('source', ?, ?, ?, 'It did not report in the last run.')`)
      .run(key, T0 + HOUR, `${ALARM}${key} needs a look`);
  }
  await cron(env, T0 + 2 * HOUR);
  assert.deepEqual(queued(raw), [], 'Site E too, though its last answer was not OK: one quiet mail day is no problem');
  assert.deepEqual(inbox, []);
});

test('the answer to a batch does not wait for a push service that hangs', async () => {
  const { env, raw } = testDb();
  (env as any).NTFY_WAIT_MS = '40';
  await taught(env, T0 - DAY);
  const ntfy = hangingNtfy();
  const started = Date.now();
  const res = await send(env, { run: done(1, 0), properties: [P1], inputs: [INPUT], verdicts: [verdict({ tier: 'opportunity', score: 85 })] });
  assert.ok(Date.now() - started < 1000, `answered in ${Date.now() - started} ms`);
  assert.equal(ntfy.calls, 1);
  assert.equal(res.pushed, 0);
  assert.deepEqual(queued(raw), ['p_1'], 'the push is still due');
  const inbox = ntfyInbox();
  assert.equal((await cron(env, T0 + HOUR)).sent, 1);
  assert.equal(inbox.length, 1, 'and goes out once the service answers');
});

test('with many pushes due and a service that hangs, a batch gives up after its time, not after all of them', async () => {
  const { env, raw } = testDb();
  (env as any).NTFY_WAIT_MS = '40';
  for (let i = 1; i <= 5; i++) {
    raw.prepare(`INSERT INTO pushes (kind, key, at, title, message) VALUES ('note', ?, ?, 'A note', 'text')`).run(`k${i}`, T0 + i);
  }
  const ntfy = hangingNtfy();
  const started = Date.now();
  const got = await sendDue(env, T0 + HOUR, ROOM, fetch, { budgetMs: 60 });
  assert.ok(Date.now() - started < 400, `gave up after ${Date.now() - started} ms`);
  assert.ok(ntfy.calls >= 1 && ntfy.calls <= 2, `${ntfy.calls} sends were started`);
  assert.equal(got.sent, 0);
  assert.equal(queued(raw).length, 5, 'all five are still due');
  assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE sending_until IS NOT NULL`).get() as any).n, 0, 'and none is left held');
});

// ---------------------------------------------------------------- silence, one breakage and one alarm, and how long a send may take

test('when nothing has been collected for 36 hours it says so, once, though runs keep finishing', async () => {
  const inbox = ntfyInbox();
  const { env } = testDb();
  await send(env, { run: done(1, 0), health: [health('site-a'), health('site-b')] });
  for (let i = 2; i <= 8; i++) {                                     // seven runs that only judged, six hours apart
    await send(env, { run: done(i, (i - 1) * 6) });
    await cron(env, T0 + (i - 1) * 6 * HOUR + 10 * MIN);
  }
  assert.deepEqual(inbox.map((m) => m.title), [`${ALARM}nothing collected for 36 h`]);
  assert.match(inbox[0]!.message, /read a source/);
  await send(env, { run: done(9, 48), health: [health('site-a'), health('site-b')] });     // collecting again
  await cron(env, T0 + 49 * HOUR);
  for (let i = 10; i <= 17; i++) {
    await send(env, { run: done(i, 48 + (i - 9) * 6) });
    await cron(env, T0 + (48 + (i - 9) * 6) * HOUR + 10 * MIN);
  }
  assert.equal(inbox.length, 2, 'a second silence is said again');
  assert.equal(inbox.filter((m) => /needs a look/.test(m.title)).length, 0, 'and no source is blamed for a run that read none');
});

test('one breakage is one alarm: missing from a run, then blocked twice', async () => {
  const inbox = ntfyInbox();
  const { env } = testDb();
  const blocked = health('site-a', { outcome: 'blocked', detail: '403' });
  const run = async (i: number, rows: object[]) => { await send(env, { run: done(i, i * 6), health: rows }); await cron(env, T0 + i * 6 * HOUR + 10 * MIN); };
  await run(1, [health('site-a'), health('site-b')]);
  await run(2, [health('site-b')]);                                // Site A wrote no row
  assert.deepEqual(inbox.map((m) => m.message), ['It did not report in the last run.']);
  await run(3, [blocked, health('site-b')]);                       // bad once: not a problem by itself, and not a recovery
  await run(4, [blocked, health('site-b')]);
  assert.equal(inbox.length, 1, 'still the same breakage');
  await run(5, [health('site-a'), health('site-b')]);             // well again
  await run(6, [blocked, health('site-b')]);
  await run(7, [blocked, health('site-b')]);
  assert.equal(inbox.length, 2, 'a new breakage after it recovered is said again');
});

test('a quiet mail day between two failures does not make Site E alarm twice', async () => {
  const inbox = ntfyInbox();
  const { env } = testDb();
  const bad = health('site-e', { outcome: 'parse_error', detail: 'no listing link' });
  const run = async (i: number, rows: object[]) => { await send(env, { run: done(i, i * 6), health: rows }); await cron(env, T0 + i * 6 * HOUR + 10 * MIN); };
  await run(1, [health('site-e')]);
  await run(2, [bad]);
  await run(3, [bad]);
  assert.equal(inbox.length, 1);
  await run(4, [health('site-e', { outcome: 'no_alert_mail' })]);
  await run(5, [bad]);
  await run(6, [bad]);
  assert.equal(inbox.length, 1, 'it never answered OK in between');
});

test('how long a batch waits for a push is a whole number of milliseconds up to ten seconds, or the default', () => {
  const wait = (v?: string) => pushWait({ NTFY_WAIT_MS: v } as any);
  assert.deepEqual(['40', '10000'].map(wait), [40, 10000]);
  for (const v of [undefined, '', 'abc', '-1', '0', '0.5', '10001', '1e12', 'Infinity', '4294967296']) assert.equal(wait(v), 4000, String(v));
});

test('a push service that is slow but alive gets the time it needs from the hourly check', async () => {
  const { env, raw } = testDb();
  (env as any).NTFY_WAIT_MS = '40';
  await taught(env, T0 - DAY);
  let calls = 0;
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    calls++;
    const answer = setTimeout(() => resolve(new Response('ok')), 120);        // it answers, in three times a batch's patience
    init?.signal?.addEventListener('abort', () => { clearTimeout(answer); reject(init.signal!.reason); });
  })) as typeof fetch;
  const res = await send(env, { run: done(1, 0), properties: [P1], inputs: [INPUT], verdicts: [verdict({ tier: 'opportunity', score: 85 })] });
  assert.equal(res.pushed, 0, 'the batch did not wait for it');
  assert.deepEqual(await cron(env, T0 + HOUR).then((r) => [r.sent, r.failed]), [1, 0], 'the hourly check did');
  assert.deepEqual(queued(raw), []);
  const tries = calls;        // two, or one where the computer was so busy that the batch's patience was over before its first try
  await cron(env, T0 + 2 * HOUR);
  assert.equal(calls, tries, 'and it is not sent again');
});

test('no send can outlast the hold on its push, so nobody else takes a push while it is being sent', () => {
  assert.ok(CRON_BUDGET + CRON_WAIT <= HOLD, 'the hourly check: its last send starts before the budget ends and takes at most its wait');
  assert.ok(1.5 * MAX_WAIT + MAX_WAIT <= HOLD, 'a batch, with the longest wait that may be set');
});

test('a home under option is no news: no push for it, even as a final opportunity', async () => {
  const { env, raw } = testDb();
  await taught(env, T0 - DAY);
  const inbox = ntfyInbox();
  await send(env, { run: done(1, 0), properties: [{ ...P1, status: 'under_option' }], inputs: [INPUT], verdicts: [verdict({ tier: 'opportunity', score: 85 })] });
  assert.deepEqual(queued(raw), [], 'no push is due');
  await cron(env, T0 + HOUR);
  assert.equal(inbox.length, 0);
});
