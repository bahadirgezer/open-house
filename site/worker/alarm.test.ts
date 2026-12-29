import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntfy } from './alarm.ts';
import { checkRuns, cron, SITE } from './push.ts';
import { ntfyInbox, post, testDb } from './lib/testdb.ts';
import { runMarks } from './store.ts';
import { ALARM } from './lib/site-address.ts';

const DAY = 86_400_000;
const inbox = ntfyInbox();

test('no alarm before the first run, or while runs are fresh', async () => {
  const { env, raw } = testDb();
  assert.equal(await checkRuns(env, 5 * DAY), 'never-ran');
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', ${DAY}, ${DAY + 60_000}, 'done')`);
  assert.equal((await cron(env, 2 * DAY)).silence, 'quiet');
  assert.equal(inbox.length, 0);
});

test('24 hours without a finished run pushes once per silence', async () => {
  const { env, raw } = testDb();
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', ${DAY}, ${DAY}, 'done')`);
  assert.equal((await cron(env, 2 * DAY + 1)).silence, 'alarmed');
  assert.equal(inbox[0]!.title, `${ALARM}no run finished for 24 h`);
  assert.equal(inbox[0]!.click, `${SITE}/health`);
  assert.equal((await cron(env, 3 * DAY)).silence, 'already');
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_2', 'normal', ${3 * DAY}, ${3 * DAY}, 'done')`);
  assert.equal((await cron(env, 5 * DAY)).silence, 'alarmed', 'a new silence alarms again');
  assert.equal(inbox.length, 2);
});

test('a pass by hand from the Mac is no run of the schedule: it neither ends the silence nor hides it', async () => {
  const { env, raw } = testDb();
  const run = (id: string, kind: string, at: number, status = 'done') => raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('${id}', '${kind}', ${at}, ${status === 'done' ? at : 'NULL'}, '${status}')`);
  run('r_mac0', 'mac', DAY);
  assert.equal(await checkRuns(env, 5 * DAY), 'never-ran', 'the schedule has not run yet');
  run('r_1', 'normal', 6 * DAY);
  run('r_mac1', 'mac', 7 * DAY);
  run('r_mac2', 'mac', 7 * DAY + 1000, 'failed');
  const before = inbox.length;
  assert.equal((await cron(env, 7 * DAY + 2000)).silence, 'alarmed', 'a pass two seconds ago, the last run a day and more');
  assert.equal(inbox.length, before + 1);
  assert.match(inbox.at(-1)!.message, /The last run to finish ended 1970-01-07 00:00 UTC\. Nothing has been checked since\.$/, 'and the pass is not named as a run that did not finish');
  run('r_mac3', 'mac', 8 * DAY);
  assert.equal((await cron(env, 8 * DAY + 1000)).silence, 'already', 'another pass starts no new silence');
  run('r_2', 'normal', 9 * DAY);
  assert.equal((await cron(env, 9 * DAY + 1000)).silence, 'quiet');
});

test('a pass from the Mac under way still holds the site', async () => {
  const { env, raw } = testDb();
  raw.exec(`INSERT INTO runs (id, kind, started, status, lease_until) VALUES ('r_mac', 'mac', ${2 * DAY}, 'running', ${2 * DAY + 60_000})`);
  assert.equal((await runMarks(env)).held, 2 * DAY + 60_000, 'with no run of the schedule yet');
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', ${DAY}, ${DAY}, 'done')`);
  const marks = await runMarks(env);
  assert.deepEqual([marks.held, marks.newest?.id, marks.done?.id], [2 * DAY + 60_000, 'r_1', 'r_1']);
});

test('pushes go to ntfy.sh unless another ntfy server is named', async () => {
  const { env } = testDb();
  const asked: string[] = [];
  const send = (async (url: unknown) => (asked.push(String(url)), new Response('ok'))) as typeof fetch;
  await ntfy(env, { title: 't', message: 'm' }, send);
  await ntfy({ ...env, NTFY_URL: 'http://localhost:8813/' }, { title: 't', message: 'm' }, send);
  assert.deepEqual(asked, ['https://ntfy.sh/topic', 'http://localhost:8813/topic']);
});

// ntfy's own answer to a refused publish (its docs, "Limitations"): what the log must carry.
const LIMITED = '{"code":42901,"http":429,"error":"limit reached: too many requests","link":"https://ntfy.sh/docs/publish/#limitations"}';

test('a push ntfy refuses says why in the log: its status, Retry-After and the start of its answer', async (t) => {
  const { env } = testDb();
  const logged = t.mock.method(console, 'error', () => {});
  const send = (async () => new Response(`${LIMITED}\n\n   ${'x'.repeat(300)}`, { status: 429, headers: { 'Retry-After': '120' } })) as typeof fetch;
  assert.equal(await ntfy(env, { title: 't', message: 'm' }, send), false);
  assert.deepEqual(logged.mock.calls.map((c) => c.arguments), [[{
    message: 'ntfy refused a push', status: 429, retry_after: '120', body: `${LIMITED} ${'x'.repeat(300)}`.slice(0, 200),
  }]]);
});

test('the log of a refusal never holds the topic or the token, even where ntfy repeats them', async (t) => {
  const { env } = testDb();
  const logged = t.mock.method(console, 'error', () => {});
  const his = { ...env, NTFY_TOPIC: 'his-own-topic', NTFY_TOKEN: 'tk_0123456789abcdef' };
  // The second topic starts at the 194th character: cut before it is hidden, the log would keep "his-own".
  const answer = `forbidden: tk_0123456789abcdef may not publish to his-own-topic`;
  const send = (async () => new Response(`${answer}${'.'.repeat(193 - answer.length)}his-own-topic`, { status: 403 })) as typeof fetch;
  assert.equal(await ntfy(his, { title: 't', message: 'm' }, send), false);
  const said = JSON.stringify(logged.mock.calls.map((c) => c.arguments));
  assert.match(said, /"status":403/);
  assert.match(said, /"retry_after":null/);
  assert.doesNotMatch(said, /his-own|tk_0123/);
});

test('a refusal whose answer cannot be read still says its status', async (t) => {
  const { env } = testDb();
  const logged = t.mock.method(console, 'error', () => {});
  const cut = new ReadableStream({ start: (c) => c.error(new Error('Network connection lost.')) });
  const send = (async () => new Response(cut, { status: 502 })) as typeof fetch;
  assert.equal(await ntfy(env, { title: 't', message: 'm' }, send), false);
  assert.deepEqual(logged.mock.calls.map((c) => c.arguments), [[{
    message: 'ntfy refused a push', status: 502, retry_after: null, body: '(not read: Network connection lost.)',
  }]]);
});

test('a push ntfy takes logs nothing', async (t) => {
  const { env } = testDb();
  const logged = t.mock.method(console, 'error', () => {});
  assert.equal(await ntfy(env, { title: 't', message: 'm' }, (async () => new Response('{"id":"x"}')) as typeof fetch), true);
  assert.equal(logged.mock.callCount(), 0);
});

test('the run pushes through the site, so the topic lives in one place', async () => {
  const { env } = testDb();
  assert.equal((await post(env, '/api/notify', { key: 'k', title: 't', message: 'm' }, 'wrong')).status, 401);
  assert.equal((await post(env, '/api/notify', { key: 'k', title: 't' })).status, 400);
});
