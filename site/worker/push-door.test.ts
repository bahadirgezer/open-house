// The door: which way each message goes, chosen when it is sent.
// By the app when a device of his is proven, else by ntfy as before; what is pushed, and when,
// stays push.ts's and is not touched (push-moments.test.ts, alarms.test.ts). A message that may
// have arrived is never sent the other way too; one that cannot go by the app goes by ntfy in the
// same pass, so he never gets fewer pushes than before. Every message taken is written down
// (`sends`), in the same call to the database that marks its pushes sent.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as push from './push.ts';
import { claimPush, claimPushes } from './store.ts';
import { seedVerdicts, testDb } from './lib/testdb.ts';
import { readMessage, siteKey, testDevice, type TestDevice } from './lib/testpush.ts';
import type { Env } from './env.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { SITE } from './push.ts';
import { ALARM } from './lib/site-address.ts';

const MIN = 60_000;
const T = Date.UTC(2026, 10, 26, 13, 0);   // a Thursday, 14:00 in Brussels: his day
const WAIT = 50;                           // ms a send may take here: a device that hangs is given up quickly

/** The push services and ntfy, as the Worker reaches them: each device answers with its status,
 *  or hangs until the send is given up. Returns what each was sent. */
function wire(answers: Map<string, number | 'hang'>) {
  const app: Array<{ endpoint: string; body: Uint8Array; headers: Record<string, string> }> = [];
  const ntfy: Array<{ title: string; message: string; click: string | undefined }> = [];
  const send = (async (url: unknown, init?: RequestInit) => {
    const to = String(url);
    if (to === 'https://ntfy.sh/topic') {
      const h = init!.headers as Record<string, string>;
      ntfy.push({ title: h.Title!, message: String(init!.body), click: h.Click });
      return new Response('ok');
    }
    const answer = answers.get(to);
    if (answer === undefined) throw new Error(`a test tried to reach ${to}`);
    if (answer === 'hang') {
      // Node does not stay up for AbortSignal.timeout alone (its timer is unref'd); a Worker does.
      const awake = setInterval(() => {}, 10);
      return new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => (clearInterval(awake), reject(init!.signal!.reason))));
    }
    app.push({ endpoint: to, body: new Uint8Array(init!.body as Uint8Array), headers: init!.headers as Record<string, string> });
    return new Response(answer === 201 ? null : '{"reason":"Said"}', { status: answer });
  }) as typeof fetch;
  return { send, app, ntfy };
}

/** A database with the site's key set, as VAPID_KEY holds it live. */
async function keyed(): Promise<ReturnType<typeof testDb>> {
  const made = testDb();
  (made.env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  return made;
}

/** A device of his that took the site's pushes; proven unless said. */
async function device(made: ReturnType<typeof testDb>, name: string, { proven = true } = {}): Promise<TestDevice> {
  const d = await testDevice(`https://web.push.apple.com/${name}-device-token`);
  made.raw.prepare(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at, proven_at) VALUES (?, ?, ?, 'iPhone', ?, ?)`)
    .run(d.endpoint, d.p256dh, d.auth, T - 60 * MIN, proven ? T - 59 * MIN : null);
  return d;
}

/** One alarm due: a source that needs a look, claimed at `at`. */
async function alarm(env: Env, source = 'site-e', at = T - 10 * MIN): Promise<void> {
  await claimPush(env, { kind: 'source', key: source, title: `${ALARM}${source} needs a look`, message: 'No alert mail from it was read for 3 days.', click: `${SITE}/health` }, at);
}

type Row = Record<string, unknown>;
const sends = (made: ReturnType<typeof testDb>) => made.raw.prepare(`SELECT * FROM sends ORDER BY at, id`).all().map((r) => ({ ...(r as Row) }));
const pushRow = (made: ReturnType<typeof testDb>, key: string) => ({ ...(made.raw.prepare(`SELECT sent_at, sending_until FROM pushes WHERE key = ?`).get(key) as Row) });
const goneAt = (made: ReturnType<typeof testDb>, d: TestDevice) => (made.raw.prepare(`SELECT gone_at FROM subscriptions WHERE endpoint = ?`).get(d.endpoint) as Row).gone_at;
const quiet = (t: TestContext) => t.mock.method(console, 'error', () => {});

// ---------------------------------------------------------------- which way

test('with no device proven, a push goes by ntfy as before, and what was sent is written down', async (t) => {
  const made = await keyed();
  await device(made, 'waiting', { proven: false });   // its test not seen yet
  await alarm(made.env);
  const w = wire(new Map());
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.equal(w.app.length, 0, 'nothing by the app');
  assert.deepEqual(w.ntfy, [{ title: `${ALARM}site-e needs a look`, message: 'No alert mail from it was read for 3 days.', click: `${SITE}/health` }]);
  const [row] = sends(made);
  assert.ok(typeof row!.id === 'string' && (row!.id as string).length >= 16);
  assert.deepEqual({ ...row, id: 'x' }, {
    id: 'x', at: T, kind: 'source', title: `${ALARM}site-e needs a look`, message: 'No alert mail from it was read for 3 days.',
    click: `${SITE}/health`, via: 'ntfy', found: T - 10 * MIN, items: 1, endpoint: null, seen_at: null, person_id: OWNER,
  });
  assert.deepEqual(pushRow(made, 'site-e'), { sent_at: T, sending_until: null });
});

test('without the key the site sends nothing by the app, even to a proven device', async () => {
  const made = testDb();
  await device(made, 'proven');
  await alarm(made.env);
  const w = wire(new Map());
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.equal(w.app.length, 0);
  assert.equal(w.ntfy.length, 1);
  assert.equal(sends(made)[0]!.via, 'ntfy');
});

test('a key that is not a P-256 key: ntfy carries everything, and the log says so without a word of the key', async (t) => {
  const made = testDb();
  (made.env as { VAPID_KEY?: string }).VAPID_KEY = '{"kty":"EC","crv":"P-256","d":"secret-part",';   // cut short
  await device(made, 'proven');
  await alarm(made.env);
  const logged = quiet(t);
  const w = wire(new Map());
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.deepEqual([w.app.length, w.ntfy.length], [0, 1]);
  const said = JSON.stringify(logged.mock.calls.map((c) => c.arguments));
  assert.match(said, /VAPID_KEY/);
  assert.ok(!said.includes('secret-part'), 'never a piece of the key');
});

/** The same without an ntfy topic: a site whose owner never set ntfy up. */
async function noNtfy(): Promise<ReturnType<typeof testDb>> {
  const made = await keyed();
  delete (made.env as { NTFY_TOPIC?: string }).NTFY_TOPIC;
  return made;
}

test('without ntfy and with no device yet, nothing is posted anywhere: an alarm waits, and goes by the app once a device is proven', async () => {
  const made = await noNtfy();
  await device(made, 'waiting', { proven: false });
  await alarm(made.env);
  const w = wire(new Map());
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 0, failed: 0 }, 'no failure: the hourly job would throw on one');
  assert.deepEqual([w.app.length, w.ntfy.length], [0, 0]);
  assert.deepEqual(pushRow(made, 'site-e'), { sent_at: null, sending_until: null });
  const d = await device(made, 'iphone'), then = wire(new Map([[d.endpoint, 201]]));
  assert.deepEqual(await push.sendDue(made.env, T + MIN, push.ROOM, then.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.deepEqual([then.app.length, then.ntfy.length, sends(made)[0]!.via], [1, 0, 'app']);
});

test('without ntfy the owner is told of a home as anyone else is: by the app, or, with no device, not at all', async () => {
  for (const reachable of [true, false]) {
    const made = await noNtfy();
    await seedVerdicts(made.env, [['p_1', 'opportunity', 90, T - 30 * MIN]]);
    await claimPushes(made.env, [{ hunt: OWNER_HUNT, kind: 'opportunity', key: 'p_1', title: 'Opportunity: a home', message: 'm', click: `${SITE}/p/p_1?via=push` }], T);
    const d = reachable ? await device(made, 'iphone') : null, w = wire(new Map(d ? [[d.endpoint, 201]] : []));
    assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: reachable ? 1 : 0, failed: 0 });
    assert.deepEqual([w.app.length, w.ntfy.length], [reachable ? 1 : 0, 0]);
    assert.equal(pushRow(made, 'p_1').sent_at, reachable ? T : null, 'its claim stays, sent or not');
    assert.equal((made.raw.prepare(`SELECT COUNT(*) AS n FROM deliveries`).get() as { n: number }).n, 0, 'and nobody is owed it any more');
  }
});

test('with a device proven, a push goes by the app alone: the device reads its words, and a tap leads to its page', async () => {
  const made = await keyed();
  const d = await device(made, 'iphone');
  await alarm(made.env);
  const w = wire(new Map([[d.endpoint, 201]]));
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.equal(w.ntfy.length, 0, 'not by ntfy too');
  assert.equal(w.app.length, 1);
  const [row] = sends(made);
  assert.deepEqual(await readMessage(w.app[0]!.body, d), { id: row!.id, title: `${ALARM}site-e needs a look`, body: 'No alert mail from it was read for 3 days.', url: '/health' });
  assert.deepEqual({ ...row, id: 'x' }, {
    id: 'x', at: T, kind: 'source', title: `${ALARM}site-e needs a look`, message: 'No alert mail from it was read for 3 days.',
    click: `${SITE}/health`, via: 'app', found: T - 10 * MIN, items: 1, endpoint: null, seen_at: null, person_id: OWNER,
  });
  assert.deepEqual(pushRow(made, 'site-e'), { sent_at: T, sending_until: null });
});

test('two devices, one taking it: sent by the app, and the other is kept', async (t) => {
  quiet(t);
  const made = await keyed();
  const [a, b] = [await device(made, 'iphone'), await device(made, 'mac')];
  await alarm(made.env);
  const w = wire(new Map<string, number | 'hang'>([[a.endpoint, 503], [b.endpoint, 201]]));
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.deepEqual([w.app.length, w.ntfy.length], [2, 0]);
  assert.equal(sends(made)[0]!.via, 'app');
  assert.deepEqual([goneAt(made, a), goneAt(made, b)], [null, null]);
});

// ---------------------------------------------------------------- what the push service answered

test('410 or 404: the device is gone and never tried again; with none left, the same pass sends by ntfy', async (t) => {
  quiet(t);
  for (const status of [410, 404]) {
    const made = await keyed();
    const d = await device(made, 'old');
    await alarm(made.env, 'site-e', T - 20 * MIN);
    await alarm(made.env, 'site-a', T - 10 * MIN);
    const w = wire(new Map([[d.endpoint, status]]));
    assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 2, failed: 0 }, `${status}`);
    assert.equal(w.app.length, 1, `${status}: the second alarm is not tried by the app: the device is gone`);
    assert.deepEqual(w.ntfy.map((m) => m.title), [`${ALARM}site-e needs a look`, `${ALARM}site-a needs a look`]);
    assert.deepEqual(sends(made).map((r) => r.via), ['ntfy', 'ntfy']);
    assert.equal(goneAt(made, d), T);
    await alarm(made.env, 'site-f', T + MIN);
    await push.sendDue(made.env, T + 2 * MIN, push.ROOM, w.send, { waitMs: WAIT });
    assert.equal(w.app.length, 1, `${status}: never tried again`);
    assert.equal(w.ntfy.length, 3);
  }
});

test('429, 5xx or no answer: it stays due, and nothing goes by ntfy, since it may have arrived', async (t) => {
  for (const answer of [429, 500, 503, 'hang'] as const) {
    const logged = quiet(t);
    const made = await keyed();
    const d = await device(made, 'iphone');
    await alarm(made.env);
    const w = wire(new Map([[d.endpoint, answer]]));
    assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 0, failed: 1 }, `${answer}`);
    assert.equal(w.ntfy.length, 0, `${answer}: not by ntfy`);
    assert.deepEqual(sends(made), [], `${answer}: nothing written as sent`);
    assert.deepEqual(pushRow(made, 'site-e'), { sent_at: null, sending_until: null }, `${answer}: due, and free to be tried again at once`);
    assert.equal(goneAt(made, d), null);
    const said = JSON.stringify(logged.mock.calls.map((c) => c.arguments));
    assert.match(said, /web\.push\.apple\.com/, `${answer}: the log says which push service`);
    assert.ok(!said.includes('device-token') && !said.includes(d.p256dh) && !said.includes(d.auth), `${answer}: never the device's address or keys`);
    logged.mock.restore();
  }
});

test('refused for good (403, 413): the same pass sends by ntfy, and the device is kept', async (t) => {
  quiet(t);
  for (const status of [403, 413]) {
    const made = await keyed();
    const d = await device(made, 'iphone');
    await alarm(made.env);
    const w = wire(new Map([[d.endpoint, status]]));
    assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 }, `${status}`);
    assert.equal(w.ntfy.length, 1, `${status}`);
    assert.equal(sends(made)[0]!.via, 'ntfy');
    assert.equal(goneAt(made, d), null, `${status}: kept: a refusal is the site's to fix, not the device's`);
  }
});

test('ntfy down as well, after the app could not: it stays due, and the gone device stays gone', async (t) => {
  quiet(t);
  const made = await keyed();
  const d = await device(made, 'old');
  await alarm(made.env);
  const down = (async (url: unknown) => (String(url) === d.endpoint ? new Response(null, { status: 410 }) : new Response('no', { status: 500 }))) as typeof fetch;
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, down, { waitMs: WAIT }), { sent: 0, failed: 1 });
  assert.deepEqual(sends(made), []);
  assert.equal(pushRow(made, 'site-e').sent_at, null);
  assert.equal(goneAt(made, d), T);
});

// ---------------------------------------------------------------- the homes of one moment

async function homes(made: ReturnType<typeof testDb>): Promise<void> {
  await seedVerdicts(made.env, [['p_1', 'opportunity', 88, T - 30 * MIN], ['p_2', 'opportunity', 80, T - 30 * MIN], ['p_3', 'opportunity', 79, T - 30 * MIN]]);
  for (const [i, at] of [[1, T - 25 * MIN], [2, T - 26 * MIN], [3, T - 5 * MIN]] as const) {
    await claimPushes(made.env, [{ hunt: OWNER_HUNT, kind: 'opportunity', key: `p_${i}`, title: `Opportunity: p_${i}`, message: 'm', click: `${SITE}/p/p_${i}?via=push` }], at);
  }
}

test('the homes of one moment are one message by the app: it tells how many, from the earliest claim, and opens Today', async () => {
  const made = await keyed();
  const d = await device(made, 'iphone');
  await homes(made);
  const w = wire(new Map([[d.endpoint, 201]]));
  assert.deepEqual(await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.equal(w.app.length, 1);
  const said = await readMessage(w.app[0]!.body, d);
  assert.equal(said.title, '3 new opportunities');
  assert.equal(said.url, '/?via=push', 'Today, never / alone, which a launch takes back to the last screen');
  const [row] = sends(made);
  assert.deepEqual([row!.kind, row!.title, row!.click, row!.via, row!.found, row!.items], ['opportunity', '3 new opportunities', `${SITE}/?via=push`, 'app', T - 26 * MIN, 3]);
  assert.equal(made.raw.prepare(`SELECT COUNT(*) AS n FROM pushes WHERE sent_at = ?`).get(T)!.n, 3, 'every home it told of is marked sent');
});

test('a home alone is its own message, and a tap opens it', async () => {
  const made = await keyed();
  const d = await device(made, 'iphone');
  await seedVerdicts(made.env, [['p_1', 'opportunity', 88, T - 30 * MIN]]);
  await claimPushes(made.env, [{ hunt: OWNER_HUNT, kind: 'opportunity', key: 'p_1', title: 'Opportunity: 2 bed in Heffen', message: '€ 379.000', click: `${SITE}/p/p_1?via=push` }], T - 25 * MIN);
  const w = wire(new Map([[d.endpoint, 201]]));
  await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT });
  // In the home's words as it is when it goes, not its claim's: seeded in Mechelen at € 410.000, its
  // judges' line "seeded". It opens on its hunt's panel.
  assert.deepEqual(await readMessage(w.app[0]!.body, d), { id: sends(made)[0]!.id, title: 'Opportunity: Mechelen', body: '€ 410.000. seeded', url: `/p/p_1?c=${OWNER_HUNT}&via=push` });
  assert.equal(sends(made)[0]!.items, 1);
});

test('by ntfy too, the homes of one moment open Today by its own address', async () => {
  const made = testDb();
  await homes(made);
  const w = wire(new Map());
  await push.sendDue(made.env, T, push.ROOM, w.send, { waitMs: WAIT });
  assert.deepEqual(w.ntfy.map((m) => [m.title, m.click]), [['3 new opportunities', `${SITE}/?via=push`]]);
});

test('where a tap leads in the app: the path of its link on the site, and never / alone', () => {
  assert.equal(push.tapPath(`${SITE}/health`), '/health');
  assert.equal(push.tapPath(`${SITE}/p/p_1?via=push`), '/p/p_1?via=push');
  assert.equal(push.tapPath(`${SITE}/`), '/?via=push', "the week's note");
  assert.equal(push.tapPath(null), '/?via=push');
  assert.equal(push.tapPath('https://elsewhere.example/x'), '/?via=push', 'never another site');
});

// ---------------------------------------------------------------- what it costs

test('the app costs no call to the database more than ntfy: the devices are read with what is due, and written with what was sent', async (t) => {
  quiet(t);
  const count = async (made: ReturnType<typeof testDb>, answers: Map<string, number | 'hang'>) => {
    await alarm(made.env, 'site-e', T - 20 * MIN);
    await alarm(made.env, 'site-a', T - 10 * MIN);
    await homes(made);
    made.calls();
    const res = await push.sendDue(made.env, T, push.ROOM, wire(answers).send, { waitMs: WAIT });
    return { calls: made.calls(), ...res };
  };
  const plain = await count(testDb(), new Map());
  const made = await keyed();
  const [a, b] = [await device(made, 'iphone'), await device(made, 'gone')];
  const app = await count(made, new Map([[a.endpoint, 201], [b.endpoint, 410]]));
  assert.deepEqual(plain, { calls: plain.calls, sent: 3, failed: 0 });
  assert.deepEqual(app, plain, 'the same calls, the same pushes');
});
