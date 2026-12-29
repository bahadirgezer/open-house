// Every member is told: of every hunt they are in, while they are in it
// with its pushes on, on each of their own devices kept since their last sign-out everywhere. Someone who
// cannot be told when a home is claimed gets no delivery of it, and so nothing to catch up on later. The
// alarms, and ntfy, stay the owner's: ntfy carries a message of every hunt the owner is in, and opens Today.
// The night stays everyone's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { CRON_ROOM, morning, ROOM, sendDue, SITE } from './push.ts';
import { claimPush, claimPushes, tidyPushes } from './store.ts';
import { INPUT, ntfyInbox, post, testDb } from './lib/testdb.ts';
import { readMessage, testDevice, type TestDevice } from './lib/testpush.ts';
import { add, DAD, LISA, MOM, MOMS, pushHunts } from './lib/hunts-fixture.ts';
import { signOutEverywhere } from './auth.ts';
import { addMember, removePerson } from './admin.ts';
import { noteKey } from './alarm.ts';
import type { Env } from './env.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { ALARM } from './lib/site-address.ts';

ntfyInbox();   // a send that should have gone to `wire` reaches no network

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T = Date.UTC(2026, 10, 26, 12, 0);          // Thursday 26 November, 13:00 in Brussels: the day
const LATE = Date.UTC(2026, 10, 25, 22, 0);       // 23:00 the night before
const SMALL = Date.UTC(2026, 10, 26, 2, 0);       // 03:00
const DAWN = Date.UTC(2026, 10, 26, 5, 30);       // 06:30
const MORNING = Date.UTC(2026, 10, 26, 7, 0);     // 08:00
const WAIT = 200;

type Row = Record<string, unknown>;
const rows = (raw: DatabaseSync, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...(args as never[])).map((r) => ({ ...(r as Row) }));
const owedTo = (raw: DatabaseSync, person: string) => rows(raw, `SELECT hunt_id, key FROM deliveries WHERE person_id = ? ORDER BY hunt_id, key`, person);
const sendsOf = (raw: DatabaseSync) => rows(raw, `SELECT person_id, title, click, via, items FROM sends WHERE kind = 'opportunity' ORDER BY person_id, at, id`);

/** The push services and ntfy, as the Worker reaches them: each device answers 201, or the status `answers`
 *  gives its person. What each device and ntfy were sent. */
function wire(devices: Map<string, TestDevice>, answers: Map<string, number> = new Map()) {
  const app: Array<{ person: string; body: Uint8Array }> = [];
  const ntfy: Array<{ title: string; message: string; click: string | undefined }> = [];
  const owner = new Map([...devices].map(([person, d]) => [d.endpoint, person]));
  const send = (async (url: unknown, init?: RequestInit) => {
    const to = String(url);
    if (to === 'https://ntfy.sh/topic') {
      const h = init!.headers as Record<string, string>;
      ntfy.push({ title: h.Title!, message: String(init!.body), click: h.Click });
      return new Response('ok');
    }
    const person = owner.get(to);
    if (person === undefined) throw new Error(`a test tried to reach ${to}`);
    app.push({ person, body: new Uint8Array(init!.body as Uint8Array) });
    return new Response(null, { status: answers.get(person) ?? 201 });
  }) as typeof fetch;
  return { send, app, ntfy };
}

/** A home the hunt would tell of: a final opportunity at 80 of that hunt, for sale. */
function worth(raw: DatabaseSync, id: string, hunt: string): void {
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT OR IGNORE INTO properties (id, postcode, street, number, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2811', 'Teststraat', '1', 2, 379000, 90, 'for_sale', 1000, 1000)`).run(id);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, 'r_0', 1000, 'final', 'opportunity', 80, ?, ?, 'jv', 'test')`).run(`${id}:${hunt}`, hunt, id, `why ${id}`, INPUT.hash);
}

/** The hunt's claim of `key` at `at`, as claimOpportunities makes it. */
async function claim(env: Env, hunt: string, key: string, at: number): Promise<number> {
  return claimPushes(env, [{ hunt, kind: 'opportunity', key, title: `Opportunity: ${key}`, message: `said of ${key}`, click: `${SITE}/p/${key}?via=push` }], at);
}

/** Who each device push went to, and what it said. */
async function read(w: ReturnType<typeof wire>, devices: Map<string, TestDevice>): Promise<Array<[string, string]>> {
  const out: Array<[string, string]> = [];
  for (const m of w.app) out.push([m.person, (await readMessage(m.body, devices.get(m.person)!)).title]);
  return out.sort();
}

/** Who each device push went to, and what it opens: the home's key for a push of one home (a push says the
 *  home as it is now, so the key, not the words, tells two homes apart), else where it leads. */
async function opened(w: ReturnType<typeof wire>, devices: Map<string, TestDevice>): Promise<Array<[string, string]>> {
  const out: Array<[string, string]> = [];
  for (const m of w.app) {
    const url = (await readMessage(m.body, devices.get(m.person)!)).url;
    out.push([m.person, /^\/p\/(p_\w+)\?/.exec(url)?.[1] ?? url]);
  }
  return out.sort();
}

const helping = (raw: DatabaseSync, person: string, hunt: string, pushes = 1) =>
  add(raw, 'members', { hunt_id: hunt, person_id: person, for_them: 0, pushes_on: pushes, added_by: OWNER, joined: 5 });

// ---------------------------------------------------------------- who is told

test('a home reaches every member with pushes on, each on their own devices', async () => {
  const { env, raw, devices } = await pushHunts();
  helping(raw, MOM, OWNER_HUNT);
  helping(raw, DAD, OWNER_HUNT, 0);   // that hunt's pushes off
  worth(raw, 'p_10', OWNER_HUNT);
  await claim(env, OWNER_HUNT, 'p_10', T - 10 * MIN);
  const w = wire(devices);
  assert.deepEqual(await sendDue(env, T, ROOM, w.send, { waitMs: WAIT }), { sent: 2, failed: 0 });
  assert.deepEqual(await opened(w, devices), [[MOM, 'p_10'], [OWNER, 'p_10']].sort(), 'the owner\'s and Mom\'s devices read it; Dad\'s nothing');
  assert.deepEqual(sendsOf(raw).map((s) => [s.person_id, s.via, s.items]), [[MOM, 'app', 1], [OWNER, 'app', 1]].sort(), 'two sends, one each');
  assert.deepEqual(w.ntfy, []);
});

test('the night holds everyone\'s, and the morning tells each once', async () => {
  const made = await pushHunts();
  const { env, raw, devices } = made;
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // the night, as live
  worth(raw, 'p_20', MOMS);
  worth(raw, 'p_21', MOMS);
  await claim(env, MOMS, 'p_20', LATE);
  await claim(env, MOMS, 'p_21', DAWN);
  const w = wire(devices);
  made.calls();
  assert.deepEqual(await sendDue(env, SMALL, ROOM, w.send, { waitMs: WAIT }), { sent: 0, failed: 0 });
  assert.equal(made.calls(), 0, 'a pass at 03:00 makes no call to the database');
  assert.deepEqual(await morning(env, MORNING, w.send), { sent: 3, failed: 0 });
  assert.deepEqual(await read(w, devices), [[DAD, '2 new opportunities'], [MOM, '2 new opportunities'], [OWNER, 'Mom & Dad: 2 new opportunities']].sort(),
    'one push each, at 08:00, the owner\'s naming its hunt');
  assert.deepEqual(rows(raw, `SELECT COUNT(*) AS n FROM deliveries`), [{ n: 0 }]);
});

test('someone who cannot be told gets nothing to catch up on', async () => {
  const { env, raw, devices } = await pushHunts({ dad: false });
  worth(raw, 'p_30', MOMS);
  worth(raw, 'p_31', MOMS);
  await claim(env, MOMS, 'p_30', T);
  assert.deepEqual(owedTo(raw, DAD), [], 'Dad has no device: no delivery');
  const later = await testDevice('https://web.push.apple.com/dad-later-token');   // a week later Dad's device is proven
  add(raw, 'subscriptions', { endpoint: later.endpoint, p256dh: later.p256dh, auth: later.auth, label: 'iPhone', at: T + 7 * DAY, proven_at: T + 7 * DAY, person_id: DAD });
  devices.set(DAD, later);
  await claim(env, MOMS, 'p_31', T + 7 * DAY + HOUR);
  const w = wire(devices);
  await sendDue(env, T + 7 * DAY + 2 * HOUR, ROOM, w.send, { waitMs: WAIT });
  assert.deepEqual((await opened(w, devices)).filter(([p]) => p === DAD), [[DAD, 'p_31']], 'p_31 reaches Dad; p_30 never does');
});

test('the alarms reach the owner alone', async () => {
  const { env, raw, devices } = await pushHunts();
  helping(raw, MOM, OWNER_HUNT);
  await claimPush(env, { kind: 'source', key: 'site-e', title: `${ALARM}Site E needs a look`, message: 'No alert mail from it was read for 3 days.', click: `${SITE}/health` }, T - MIN);
  const w = wire(devices);
  await sendDue(env, T, ROOM, w.send, { waitMs: WAIT });
  assert.deepEqual(await read(w, devices), [[OWNER, `${ALARM}Site E needs a look`]], 'the owner\'s device alone');
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;
  await claimPush(env, { kind: 'silence', key: 'r_9', title: `${ALARM}no run finished for 24 h`, message: 'm', click: `${SITE}/health` }, LATE);
  const night = wire(devices);
  assert.deepEqual(await sendDue(env, LATE + 30 * MIN, ROOM, night.send, { waitMs: WAIT }), { sent: 0, failed: 0 }, 'raised at night, held');
  await morning(env, MORNING, night.send);
  assert.deepEqual(await read(night, devices), [[OWNER, `${ALARM}no run finished for 24 h`]], 'until 08:00, to the owner alone');
});

test('an alarm the owner\'s devices answer later ends the alarms of that pass, so everyone else is still told', async (t) => {
  t.mock.method(console, 'error', () => {});   // each 503 is logged
  // Alarms go first, and one that may yet arrive stays due. The rest would wait on the
  // same devices: tried in every pass, four of them filled the hourly room, and nobody else was told until 08:00.
  const { env, raw, devices } = await pushHunts();
  for (const k of ['a', 'b', 'c', 'd']) await claimPush(env, { kind: 'source', key: k, title: `Source ${k}`, message: 'm', click: `${SITE}/health` }, T - 10 * MIN);
  worth(raw, 'p_70', MOMS);
  await claim(env, MOMS, 'p_70', T - 5 * MIN);
  const w = wire(devices, new Map([[OWNER, 503]]));   // the owner's push service: try again later
  await sendDue(env, T, CRON_ROOM, w.send, { waitMs: WAIT });
  assert.equal(w.app.filter((m) => m.person === OWNER).length, 2, 'one alarm, then the owner\'s own group');
  assert.deepEqual((await opened(w, devices)).filter(([p]) => p !== OWNER), [[DAD, 'p_70'], [MOM, 'p_70']]);
  assert.deepEqual(owedTo(raw, OWNER), [{ hunt_id: MOMS, key: 'p_70' }], 'the owner\'s waits for their device');
  assert.equal(rows(raw, `SELECT key FROM pushes WHERE kind = 'source' AND sent_at IS NULL`).length, 4, 'every alarm still due, none by ntfy');
});

test('the run\'s note is the owner\'s alone: its pass sends the alarms, and its answer is whether the note went', async (t) => {
  // A member's group that failed in the same pass is never read as the note's failure.
  const { env, raw, devices } = await pushHunts();
  worth(raw, 'p_71', MOMS);
  await claim(env, MOMS, 'p_71', Date.now() - MIN);
  const w = wire(devices, new Map([[DAD, 503]]));
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', w.send);   // the route's pass reaches the network by the global fetch
  const res = await post(env, '/api/notify', { kind: 'weekly', key: noteKey('weekly', Date.now()) });
  assert.deepEqual(await res.json(), { ok: true, claimed: true, sent: true }, 'the note went to the owner\'s device');
  assert.deepEqual(await read(w, devices), [[OWNER, "The week's note"]], 'and nothing else went in its pass');
  assert.deepEqual(rows(raw, `SELECT person_id FROM deliveries WHERE key = 'p_71' ORDER BY person_id`).map((r) => r.person_id), [DAD, OWNER, MOM].sort(),
    'every group of homes waits for a pass of its own');
});

// ---------------------------------------------------------------- ntfy, and what nobody may get

test('ntfy carries the owner\'s alone, for every hunt the owner is in', async (t) => {
  t.mock.method(console, 'error', () => {});
  {
    // Mom's only device answers 410: nothing goes by ntfy, Mom's delivery goes, and the device is gone.
    const { env, raw, devices } = await pushHunts();
    worth(raw, 'p_40', MOMS);
    await claim(env, MOMS, 'p_40', T - MIN);
    const w = wire(devices, new Map([[MOM, 410]]));
    await sendDue(env, T, ROOM, w.send, { waitMs: WAIT });
    assert.deepEqual(w.ntfy, [], 'nothing of Mom\'s by ntfy');
    assert.deepEqual(owedTo(raw, MOM), [], 'Mom\'s delivery went');
    assert.deepEqual(rows(raw, `SELECT gone_at FROM subscriptions WHERE person_id = ?`, MOM), [{ gone_at: T }], 'and her device is gone');
    assert.deepEqual(sendsOf(raw).map((s) => s.person_id), [DAD, OWNER], 'nothing written down for her');
  }
  {
    // The owner's only device answers 410 to a home of Mom & Dad's: the same pass sends by ntfy, and it opens Today.
    const { env, raw, devices } = await pushHunts();
    worth(raw, 'p_41', MOMS);
    await claim(env, MOMS, 'p_41', T - MIN);
    const w = wire(devices, new Map([[OWNER, 410]]));
    await sendDue(env, T, ROOM, w.send, { waitMs: WAIT });
    assert.deepEqual(w.ntfy.map((m) => [m.title, m.click]), [['Mom & Dad: 2 bed in Hombeek', `${SITE}/?via=push`]], 'by ntfy, opening Today, never a home');
    assert.deepEqual(sendsOf(raw).filter((s) => s.person_id === OWNER).map((s) => [s.via, s.click]), [['ntfy', `${SITE}/?via=push`]]);
  }
  for (const key of [undefined, '{"kty":"EC","crv":"P-256","d":"cut-short",']) {
    // With no key, and with a key that is not one: the owner's Mom & Dad home goes by ntfy; Mom's and Dad's are dropped.
    const { env, raw, devices } = await pushHunts();
    worth(raw, 'p_42', MOMS);
    await claim(env, MOMS, 'p_42', T - MIN);   // claimed while the site had its key
    if (key === undefined) delete (env as { VAPID_KEY?: string }).VAPID_KEY;
    else (env as { VAPID_KEY?: string }).VAPID_KEY = key;
    const w = wire(devices);
    await sendDue(env, T, ROOM, w.send, { waitMs: WAIT });
    assert.deepEqual([w.app.length, w.ntfy.map((m) => m.click)], [0, [`${SITE}/?via=push`]], `${key ? 'a key that is not one' : 'no key'}: the owner's by ntfy`);
    assert.deepEqual(rows(raw, `SELECT COUNT(*) AS n FROM deliveries`), [{ n: 0 }], 'Mom\'s and Dad\'s dropped');
    assert.deepEqual(sendsOf(raw).map((s) => s.person_id), [OWNER]);
  }
});

test('without the site\'s key only the owner is told, by ntfy', async () => {
  const { env, raw, devices } = await pushHunts();
  delete (env as { VAPID_KEY?: string }).VAPID_KEY;
  helping(raw, MOM, OWNER_HUNT);
  worth(raw, 'p_70', OWNER_HUNT);
  worth(raw, 'p_71', MOMS);
  await claim(env, OWNER_HUNT, 'p_70', T - 2 * MIN);
  await claim(env, MOMS, 'p_71', T - MIN);
  assert.deepEqual(rows(raw, `SELECT DISTINCT person_id FROM deliveries`), [{ person_id: OWNER }], 'nobody else can be told: no delivery');
  const w = wire(devices);
  assert.deepEqual(await sendDue(env, T, ROOM, w.send, { waitMs: WAIT }), { sent: 2, failed: 0 });
  assert.deepEqual([w.app.length, w.ntfy.map((m) => [m.title, m.click])], [0, [['Yours: 2 bed in Hombeek', `${SITE}/?via=push`], ['Mom & Dad: 2 bed in Hombeek', `${SITE}/?via=push`]]],
    'a push of each hunt the owner is in, by ntfy, each naming its hunt');
});

test('a failed ntfy is logged by its error\'s name alone', async (t) => {
  const { env } = testDb();
  (env as { NTFY_TOPIC?: string }).NTFY_TOPIC = 'hidden-topic-4f2';
  await claimPush(env, { kind: 'source', key: 'site-e', title: `${ALARM}Site E needs a look`, message: 'm', click: `${SITE}/health` }, T - MIN);
  const logged = t.mock.method(console, 'error', () => {});
  const send = (async () => { throw new TypeError('fetch failed: https://ntfy.sh/hidden-topic-4f2'); }) as typeof fetch;
  assert.deepEqual(await sendDue(env, T, ROOM, send, { waitMs: WAIT }), { sent: 0, failed: 1 });
  const said = logged.mock.calls.map((c) => c.arguments.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : JSON.stringify(a))).join(' ')).join('\n');
  assert.match(said, /TypeError/, 'its name');
  assert.ok(!said.includes('hidden-topic-4f2'), `never the topic: ${said}`);
});

// ---------------------------------------------------------------- who may no longer hear

test('a member removed, or with pushes turned off, while a home waits for them hears nothing of it', async () => {
  const { env, raw, devices } = await pushHunts();
  worth(raw, 'p_50', MOMS);
  await claim(env, MOMS, 'p_50', T - MIN);
  assert.deepEqual(rows(raw, `SELECT person_id FROM deliveries ORDER BY person_id`), [{ person_id: DAD }, { person_id: OWNER }, { person_id: MOM }], 'one each');
  raw.prepare(`UPDATE members SET removed_at = ? WHERE hunt_id = ? AND person_id = ?`).run(T - 30 * 1000, MOMS, MOM);
  raw.prepare(`UPDATE members SET pushes_on = 0 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, DAD);
  const w = wire(devices);
  await sendDue(env, T, ROOM, w.send, { waitMs: WAIT });
  assert.deepEqual((await read(w, devices)).map(([p]) => p), [OWNER], 'the owner alone hears of it');
  await tidyPushes(env, T + 17 * MIN);
  assert.deepEqual(rows(raw, `SELECT COUNT(*) AS n FROM deliveries`), [{ n: 0 }], 'and the tidy drops what waited for them');
});

test('signing out everywhere ends a device\'s pushes', async () => {
  const { env, raw, devices } = await pushHunts();
  for (const k of [60, 61, 62, 63]) worth(raw, `p_${k}`, MOMS);
  // Dad signed out everywhere: no delivery, and no web push to the device Dad kept before.
  await claim(env, MOMS, 'p_60', T - 2 * HOUR);
  await signOutEverywhere(env, DAD, T - HOUR);
  await claim(env, MOMS, 'p_61', T - 30 * MIN);
  assert.deepEqual(owedTo(raw, DAD), [{ hunt_id: MOMS, key: 'p_60' }], 'nothing new for Dad');
  const w = wire(devices);
  await sendDue(env, T, ROOM, w.send, { waitMs: WAIT });
  assert.ok(!w.app.some((m) => m.person === DAD), 'no web push to the device Dad kept before');
  assert.deepEqual(owedTo(raw, DAD), [], 'what waited for Dad is dropped');
  // The same for Lisa, removed from the site and added back.
  const lisa = await testDevice('https://web.push.apple.com/lisa-token');
  raw.prepare(`INSERT INTO people (id, email, name, owner, created) VALUES (?, 'lisa@example.com', 'Lisa', 0, 0)`).run(LISA);
  helping(raw, LISA, MOMS);
  add(raw, 'subscriptions', { endpoint: lisa.endpoint, p256dh: lisa.p256dh, auth: lisa.auth, label: 'iPhone', at: T, proven_at: T, person_id: LISA });
  devices.set(LISA, lisa);
  assert.equal(await removePerson(env, OWNER, LISA, T + HOUR), 'removed');
  assert.equal(await addMember(env, OWNER, MOMS, { email: 'lisa@example.com', name: 'Lisa', forThem: false, pushes: true }, T + 2 * HOUR), 'added');
  await claim(env, MOMS, 'p_62', T + 3 * HOUR);
  assert.deepEqual(owedTo(raw, LISA), [], 'her device was kept before she was added back');
  // A device Dad turns on again once signed in is told of what is claimed after.
  const again = await testDevice('https://web.push.apple.com/dad-again-token');
  add(raw, 'subscriptions', { endpoint: again.endpoint, p256dh: again.p256dh, auth: again.auth, label: 'iPhone', at: T + 4 * HOUR, proven_at: T + 4 * HOUR, person_id: DAD });
  const old = devices.get(DAD)!;
  devices.set(DAD, again);
  await claim(env, MOMS, 'p_63', T + 5 * HOUR);
  const after = wire(new Map([...devices, ['old-dad', old]]));
  await sendDue(env, T + 6 * HOUR, ROOM, after.send, { waitMs: WAIT });
  assert.deepEqual((await opened(after, new Map([...devices, ['old-dad', old]]))).filter(([p]) => p === DAD || p === 'old-dad'), [[DAD, 'p_63']],
    'the device turned on again, of what was claimed after; the old one nothing');
  assert.ok(!after.app.some((m) => m.person === LISA), 'nothing to Lisa\'s old device');
});
