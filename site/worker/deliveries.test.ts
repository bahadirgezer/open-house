// A push reaches a person through a row of its own: the claim
// stays the hunt's (`pushes`), and a delivery (`deliveries`) is made with it for each person to tell,
// gone once a way took the message. A merge carries it along by the triggers on `pushes`; the hourly
// tidy drops what is no longer worth telling; the sender tells each person what is due to them, within
// the room its caller gives it.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import * as push from './push.ts';
import { dueAndDevices, dueStatements, holdOwed, settleOwed, tidyPushes, tidyStatements } from './store.ts';
import { claimed, INPUT, ntfyInbox, post, seedHunt, seedPerson, setStep, taught, testDb, verdict } from './lib/testdb.ts';
import { siteKey, testDevice } from './lib/testpush.ts';
import { separateAd } from './same.ts';
import type { Env } from './env.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { SITE } from './push.ts';

ntfyInbox();   // a send that should have gone to `wire` reaches no network

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T = Date.UTC(2026, 10, 26, 12, 0);          // Thursday 26 November, 13:00 in Brussels: the day
const LATE = Date.UTC(2026, 10, 25, 22, 0);       // 23:00 the night before
const SMALL = Date.UTC(2026, 10, 26, 0, 0);       // 01:00
const MORNING = Date.UTC(2026, 10, 26, 7, 0);     // 08:00
const WAIT = 200;
const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const LISA = 'u_lisa000000';
const MOMS = 'h_mom0000000';

type Made = ReturnType<typeof testDb>;
type Row = Record<string, unknown>;
const rows = (raw: DatabaseSync, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...(args as never[])).map((r) => ({ ...(r as Row) }));
const deliveries = (raw: DatabaseSync) => rows(raw, `SELECT person_id, hunt_id, key FROM deliveries ORDER BY person_id, hunt_id, key`);
const claims = (raw: DatabaseSync) => rows(raw, `SELECT hunt_id, key, sent_at FROM pushes WHERE kind = 'opportunity' ORDER BY hunt_id, key`);
const opportunitySends = (raw: DatabaseSync) => rows(raw, `SELECT person_id, title, click, via, items FROM sends WHERE kind = 'opportunity' ORDER BY at, id`);

/** The push services and ntfy, as the Worker reaches them: each device answers with its status after
 *  `slow` ms (none by default); ntfy answers 200 while `up`. What each was sent. */
function wire(answers: Map<string, number> = new Map(), { up = () => true, slow = new Map<string, number>() } = {}) {
  const app: string[] = [];
  const ntfy: Array<{ title: string; message: string; click: string | undefined }> = [];
  const send = (async (url: unknown, init?: RequestInit) => {
    const to = String(url);
    if (to === 'https://ntfy.sh/topic') {
      if (!up()) return new Response('no', { status: 500 });
      const h = init!.headers as Record<string, string>;
      ntfy.push({ title: h.Title!, message: String(init!.body), click: h.Click });
      return new Response('ok');
    }
    const answer = answers.get(to);
    if (answer === undefined) throw new Error(`a test tried to reach ${to}`);
    const ms = slow.get(to);
    if (ms) await new Promise((r) => setTimeout(r, ms));
    app.push(to);
    return new Response(null, { status: answer });
  }) as typeof fetch;
  return { send, app, ntfy };
}

/** A database with the site's key, and the night as live (testDb turns it off). */
async function keyed({ night = false } = {}): Promise<Made> {
  const made = testDb();
  (made.env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  if (night) delete (made.env as { QUIET_NIGHT?: string }).QUIET_NIGHT;
  return made;
}

/** `n` proven devices of `person`, each answering 201 on `answers`. */
async function devices(made: Made, person: string, n: number, answers: Map<string, number>): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = await testDevice(`https://web.push.apple.com/${person}-${i}-token`);
    made.raw.prepare(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at, proven_at, person_id) VALUES (?, ?, ?, 'iPhone', ?, ?, ?)`)
      .run(d.endpoint, d.p256dh, d.auth, T - 2 * HOUR, T - 2 * HOUR, person);
    answers.set(d.endpoint, 201);
    out.push(d.endpoint);
  }
  return out;
}

/** Mom & Dad's hunt, with Mom and Dad in it (and Lisa, when said), each with its pushes on. */
function momsHunt(raw: DatabaseSync, { lisa = false } = {}): void {
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  if (lisa) seedPerson(raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], ...(lisa ? [[LISA, false, 3] as [string, boolean, number]] : [])] });
}

/** A home its hunt would tell of: a final opportunity at 80 of that hunt, for sale. */
function worth(raw: DatabaseSync, id: string, hunt: string = OWNER_HUNT): void {
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT OR IGNORE INTO properties (id, postcode, street, number, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2801', 'Teststraat', '1', 2, 379000, 90, 'for_sale', 1000, 1000)`).run(id);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, 'r_0', 1000, 'final', 'opportunity', 80, ?, ?, 'jv', 'test')`).run(`${id}:${hunt}`, hunt, id, `why ${id}`, INPUT.hash);
}

let runs = 0;
const run = (at: number) => ({ id: `r_${++runs}`, kind: 'normal', started: at - MIN, finished: at });
const home = (id: string) => ({ id, postcode: '2801', street: 'Teststraat', number: id.replace(/\D/g, '') || '1', price: 379000, bedrooms: 2, living_m2: 90, status: 'for_sale' });
const ad = (id: string) => ({ key: `site-a:${id}`, property_id: id, source: 'site-a', source_id: id, url: `https://www.site-a.test/${id}`, data: {},
  hash: `h-${id}`, row_hash: 'r', price: 379000, status: 'for_sale', missed_runs: 0, gone: false });

/** One batch as the run sends it, at `at` by the site's clock. */
async function ingest(t: TestContext, env: Env, at: number, body: Record<string, unknown>): Promise<{ pushed: number }> {
  t.mock.method(Date, 'now', () => at);
  const res = await post(env, '/api/ingest', { run: run(at), inputs: [INPUT], ...body });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  t.mock.restoreAll();
  return JSON.parse(text);
}
const finals = (...ids: string[]) => ids.map((id) => verdict({ property_id: id, tier: 'opportunity', score: 80, why: `why ${id}` }));

// ---------------------------------------------------------------- a claim, its delivery, the send

test('a claim reaches the owner through a delivery, gone once sent', async (t) => {
  const made = await keyed({ night: true });
  const { env, raw } = made;
  await taught(env, LATE - HOUR);
  const answers = new Map<string, number>();
  const [phone] = await devices(made, OWNER, 1, answers);
  await ingest(t, env, LATE, { properties: [home('p_1')], listings: [ad('p_1')], verdicts: finals('p_1') });
  assert.deepEqual(claims(raw), [{ hunt_id: OWNER_HUNT, key: 'p_1', sent_at: null }], 'claimed at night, not sent');
  assert.deepEqual(deliveries(raw), [{ person_id: OWNER, hunt_id: OWNER_HUNT, key: 'p_1' }], 'one delivery: the owner\'s');
  const w = wire(answers);
  assert.deepEqual(await push.sendDue(env, MORNING, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.deepEqual(w.app, [phone], 'one message, to the owner\'s device');
  assert.deepEqual(deliveries(raw), [], 'no delivery is left');
  assert.deepEqual(claims(raw), [{ hunt_id: OWNER_HUNT, key: 'p_1', sent_at: MORNING }], 'the claim says when the hunt first told of it');
  assert.deepEqual(opportunitySends(raw).map((s) => s.person_id), [OWNER], 'one send, the owner\'s');
});

// ---------------------------------------------------------------- a merge carries it along

test('a merge carries a waiting delivery to the home that stays', async (t) => {
  const made = await keyed({ night: true });
  const { env, raw } = made;
  await taught(env, LATE - HOUR);
  const answers = new Map<string, number>();
  await devices(made, OWNER, 1, answers);
  await ingest(t, env, LATE, { properties: [home('p_1'), home('p_2')], listings: [ad('p_1'), ad('p_2')], verdicts: finals('p_1') });
  await ingest(t, env, SMALL, { merges: [{ from: 'p_1', into: 'p_2', rule: 'place and facts' }], verdicts: finals('p_2') });
  assert.deepEqual(deliveries(raw), [{ person_id: OWNER, hunt_id: OWNER_HUNT, key: 'p_2' }], 'the delivery moved with its claim');
  const w = wire(answers);
  assert.deepEqual(await push.sendDue(env, MORNING, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  const [sent] = opportunitySends(raw);
  assert.match(String(sent!.click), /\/p\/p_2\?/, 'the morning\'s push opens the home that stays');
  assert.deepEqual(deliveries(raw), []);
});

test('a merge onto a home its hunt was told of drops the waiting delivery', async (t) => {
  const made = await keyed({ night: true });
  const { env, raw } = made;
  await taught(env, LATE - HOUR);
  const answers = new Map<string, number>();
  await devices(made, OWNER, 1, answers);
  await ingest(t, env, LATE, { properties: [home('p_1'), home('p_2')], listings: [ad('p_1'), ad('p_2')], verdicts: finals('p_1') });
  // Told of p_2 that evening, before its judges' word of tonight.
  raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click) VALUES (?, 'opportunity', 'p_2', ?, ?, 'Opportunity: p_2', 'm', ?)`)
    .run(OWNER_HUNT, LATE - 2 * HOUR, LATE - 2 * HOUR, `${SITE}/p/p_2?via=push`);
  assert.deepEqual(deliveries(raw).map((d) => d.key), ['p_1']);
  await ingest(t, env, SMALL, { merges: [{ from: 'p_1', into: 'p_2', rule: 'place and facts' }] });
  assert.deepEqual(deliveries(raw), [], 'p_1\'s delivery went with its claim');
  const w = wire(answers);
  assert.deepEqual(await push.sendDue(env, MORNING, push.ROOM, w.send, { waitMs: WAIT }), { sent: 0, failed: 0 }, 'the morning sends nothing of p_1');
  assert.deepEqual(w.app, []);
});

test('taking a join apart gives a waiting delivery back with its claim', async (t) => {
  const made = await keyed({ night: true });
  const { env, raw } = made;
  await taught(env, LATE - HOUR);
  await ingest(t, env, LATE, { properties: [home('p_1'), home('p_2')], listings: [ad('p_1'), ad('p_2')], verdicts: finals('p_1') });
  await ingest(t, env, SMALL, { merges: [{ from: 'p_1', into: 'p_2', rule: 'place and facts' }] });
  assert.deepEqual(deliveries(raw).map((d) => d.key), ['p_2']);
  await separateAd(env, 'p_2', 'site-a:p_1', SMALL + HOUR, { shown: ['site-a:p_1', 'site-a:p_2'] });
  assert.deepEqual(deliveries(raw), [{ person_id: OWNER, hunt_id: OWNER_HUNT, key: 'p_1' }], 'back with its claim, on its own home');
  assert.deepEqual(claims(raw).map((c) => c.key), ['p_1']);
});

// ---------------------------------------------------------------- no longer worth telling

test('a home sold, passed on or no longer an opportunity while its push waits is told to nobody', async (t) => {
  for (const [what, change] of [
    ['sold', (raw: DatabaseSync) => raw.prepare(`UPDATE properties SET status = 'gone' WHERE id = 'p_1'`).run()],   // off the market
    ['passed on', (raw: DatabaseSync) => setStep(raw, 'p_1', 'passed')],
    ['no longer an opportunity', (raw: DatabaseSync) => raw.prepare(`UPDATE verdicts SET tier = 'maybe' WHERE property_id = 'p_1'`).run()],
  ] as Array<[string, (raw: DatabaseSync) => unknown]>) {
    const made = await keyed({ night: true });
    const { env, raw } = made;
    await taught(env, LATE - HOUR);
    const answers = new Map<string, number>();
    await devices(made, OWNER, 1, answers);
    await ingest(t, env, LATE, { properties: [home('p_1')], listings: [ad('p_1')], verdicts: finals('p_1') });
    change(raw);
    const w = wire(answers);
    assert.deepEqual(await push.sendDue(env, MORNING, push.ROOM, w.send, { waitMs: WAIT }), { sent: 0, failed: 0 }, `${what}: nobody is told`);
    await tidyPushes(env, MORNING + 17 * MIN);
    assert.deepEqual(deliveries(raw), [], `${what}: its delivery went`);
    assert.deepEqual(claims(raw), [], `${what}: its claim too, since nobody was told of it`);
    if (what === 'sold') {
      raw.prepare(`UPDATE properties SET status = 'for_sale' WHERE id = 'p_1'`).run();
      assert.equal(await push.claimOpportunities(env, MORNING + HOUR), 1, 'claimed afresh once it is worth telling again');
      assert.deepEqual(deliveries(raw).map((d) => d.key), ['p_1']);
    }
  }
});

// ---------------------------------------------------------------- the deploy

test('a claim the Worker from before made reaches the owner once', async () => {
  const made = await keyed();
  const { env, raw } = made;
  await taught(env, T - 3 * DAY);
  const from = T - 2 * HOUR;
  raw.prepare(`UPDATE settings SET value = ? WHERE key = 'deliveries_from'`).run(String(from));
  const answers = new Map<string, number>();
  await devices(made, OWNER, 1, answers);
  /** A claim as the Worker from before deliveries made it: none with it. */
  const before = (key: string, at: number, sent: number | null = null, holding: number | null = null) => {
    worth(raw, key);
    raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, sending_until, title, message, click) VALUES (?, 'opportunity', ?, ?, ?, ?, ?, 'm', ?)`)
      .run(OWNER_HUNT, key, at, sent, holding, `Opportunity: ${key}`, `${SITE}/p/${key}?via=push`);
  };
  before('p_made', from + 10 * MIN);                  // made by that Worker just after the migrations
  before('p_late', from + 90 * MIN);                  // and while the deploy waited, past the hour
  before('p_sent', from - HOUR, from - 30 * MIN);     // sent by it
  before('p_held', from + 5 * MIN, null, T + HOUR);   // being sent by it right now
  before('p_old', from - 25 * HOUR);                  // older than the deploy's day
  const w = wire(answers);
  await push.cron(env, T, w.send);                    // the new Worker's first hour
  assert.deepEqual(opportunitySends(raw).map((s) => [s.person_id, s.items]), [[OWNER, 2]], 'told once, of those two claims alone');
  assert.deepEqual(deliveries(raw), [], 'no delivery waits: not for the sent, the held or the old');
  before('p_new', T + 30 * MIN);                      // made since with no delivery (the owner's pushes off then): not that Worker's
  await push.cron(env, T + HOUR, w.send);
  assert.equal(opportunitySends(raw).length, 1, 'and never again, nor anything made since');
});

// ---------------------------------------------------------------- holds, and what no way took

test('two passes at one moment tell the owner once', async () => {
  const made = await keyed();
  const { env, raw } = made;
  const answers = new Map<string, number>();
  await devices(made, OWNER, 1, answers);
  worth(raw, 'p_1');
  claimed(raw, { key: 'p_1', at: T - 10 * MIN });
  const key = { person: OWNER, hunt: OWNER_HUNT, key: 'p_1' };
  assert.deepEqual(await holdOwed(env, [key], T, T + push.HOLD), [key], 'the first pass holds it');
  assert.deepEqual(await holdOwed(env, [key], T, T + push.HOLD), [], 'the second gets nothing');
  raw.prepare(`UPDATE deliveries SET sending_until = NULL`).run();
  const w = wire(answers);
  const [a, b] = await Promise.all([push.sendDue(env, T, push.ROOM, w.send, { waitMs: WAIT }), push.sendDue(env, T, push.ROOM, w.send, { waitMs: WAIT })]);
  assert.equal(a.sent + b.sent, 1, 'one message');
  assert.equal(w.app.length, 1);
});

test('a message no way took keeps its homes due, and the next pass sends it once', async () => {
  const made = testDb();   // no key: ntfy carries the owner's
  const { env, raw } = made;
  worth(raw, 'p_1');
  claimed(raw, { key: 'p_1', at: T - 10 * MIN });
  let up = false;
  const w = wire(new Map(), { up: () => up });
  assert.deepEqual(await push.sendDue(env, T, push.ROOM, w.send, { waitMs: WAIT }), { sent: 0, failed: 1 });
  assert.deepEqual(rows(raw, `SELECT key, sending_until FROM deliveries`), [{ key: 'p_1', sending_until: null }], 'due again at once');
  up = true;
  assert.deepEqual(await push.sendDue(env, T + MIN, push.ROOM, w.send, { waitMs: WAIT }), { sent: 1, failed: 0 });
  assert.deepEqual(await push.sendDue(env, T + 2 * MIN, push.ROOM, w.send, { waitMs: WAIT }), { sent: 0, failed: 0 });
  assert.equal(w.ntfy.length, 1, 'sent once');
});

test('a merge, or a join taken apart, while its message is in flight settles the home it moved to, once', async () => {
  for (const [from, to] of [['p_1', 'p_2'], ['p_2', 'p_1']]) {
    const made = await keyed();
    const { env, raw } = made;
    worth(raw, 'p_1');
    worth(raw, 'p_2');
    claimed(raw, { key: from, at: T - 10 * MIN });
    const answers = new Map<string, number>();
    await devices(made, OWNER, 1, answers);
    const w = wire(answers);
    // As joins.ts moves a hunt's claim to the home that stays (or back, taken apart), while the push service answers.
    const merging = (async (url: unknown, init?: RequestInit) => {
      raw.prepare(`UPDATE OR IGNORE pushes SET key = ? WHERE kind = 'opportunity' AND key = ?`).run(to, from);
      return w.send(String(url), init);
    }) as typeof fetch;
    assert.deepEqual(await push.sendDue(env, T, push.ROOM, merging, { waitMs: WAIT }), { sent: 1, failed: 0 });
    assert.deepEqual(deliveries(raw), [], `${from} to ${to}: nothing is owed any more`);
    assert.deepEqual(claims(raw), [{ hunt_id: OWNER_HUNT, key: to, sent_at: T }], `${from} to ${to}: the claim, moved, says it was told`);
    await push.sendDue(env, T + 2 * MIN, push.ROOM, w.send, { waitMs: WAIT });
    assert.equal(w.app.length, 1, `${from} to ${to}: told once`);
  }
});

test('a message nobody may get is dropped', async () => {
  const { env, raw } = testDb();
  worth(raw, 'p_1');
  claimed(raw, { key: 'p_1', at: T - 10 * MIN });
  await settleOwed(env, OWNER, OWNER_HUNT, ['p_1'], T, { sent: null, gone: [], dropped: true });
  assert.deepEqual(deliveries(raw), []);
  assert.deepEqual(rows(raw, `SELECT COUNT(*) AS n FROM sends`), [{ n: 0 }]);
  assert.deepEqual(claims(raw), [{ hunt_id: OWNER_HUNT, key: 'p_1', sent_at: null }]);
});

// ---------------------------------------------------------------- what the due read reads

test('the due read leaves out a sold home and a pile', async () => {
  const { env, raw } = testDb();
  momsHunt(raw);
  for (let i = 0; i < 60; i++) {
    const key = `p_${String(i).padStart(2, '0')}`;
    worth(raw, key);
    claimed(raw, { key, at: T - (60 - i) * MIN });
  }
  worth(raw, 'p_mom', MOMS);
  claimed(raw, { key: 'p_mom', at: T - 5 * MIN, hunt: MOMS, people: [MOM] });
  const { owed } = await dueAndDevices(env, T);
  assert.deepEqual(owed.filter((o) => o.person === MOM).map((o) => o.key), ['p_mom'], 'Mom\'s is read');
  const his = owed.filter((o) => o.person === OWNER).map((o) => o.key);
  assert.equal(his.length, push.MOST_HOMES, 'the owner\'s oldest 50');
  assert.deepEqual(his.slice(0, 2), ['p_00', 'p_01']);
  raw.prepare(`UPDATE properties SET status = 'gone' WHERE id = 'p_00'`).run();   // sold: off the market
  const after = (await dueAndDevices(env, T)).owed.filter((o) => o.person === OWNER).map((o) => o.key);
  assert.ok(!after.includes('p_00'), 'a home sold since its claim is not read, though the tidy has not run');
});

// ---------------------------------------------------------------- the room

test('a pass spends no more than its room', async () => {
  const made = await keyed();
  const { env, raw } = made;
  momsHunt(raw);
  const answers = new Map<string, number>();
  for (const p of [OWNER, MOM, DAD]) await devices(made, p, 2, answers);
  worth(raw, 'p_his');
  worth(raw, 'p_theirs', MOMS);
  claimed(raw, { key: 'p_his', at: T - 30 * MIN });
  claimed(raw, { key: 'p_theirs', at: T - 20 * MIN, hunt: MOMS, people: [MOM, DAD] });
  const w = wire(answers);
  // 3 for what is due, 1 for the holds, then a group a call and its two devices, and the owner's one more for
  // ntfy, which carries it when every device refused it for good: 3 + 1 + 4 + 3, two groups in 11.
  await push.sendDue(env, T, 11, w.send, { waitMs: WAIT });
  assert.equal(w.app.length, 4, 'two groups, two devices each');
  assert.equal(deliveries(raw).length, 1, 'the third waits');
  await push.sendDue(env, T + MIN, 11, w.send, { waitMs: WAIT });
  assert.equal(w.app.length, 6, 'the next pass sends it');
  assert.deepEqual(deliveries(raw), []);
});

test('a pass makes at most 12 web pushes', async () => {
  const made = await keyed();
  const { env, raw } = made;
  momsHunt(raw, { lisa: true });
  const answers = new Map<string, number>();
  for (const [p, n] of [[OWNER, 4], [DAD, 4], [LISA, 4], [MOM, 1]] as Array<[string, number]>) await devices(made, p, n, answers);
  worth(raw, 'p_his');
  worth(raw, 'p_theirs', MOMS);
  claimed(raw, { key: 'p_his', at: T - 30 * MIN });
  claimed(raw, { key: 'p_theirs', at: T - 20 * MIN, hunt: MOMS, people: [MOM, DAD, LISA] });
  const w = wire(answers);
  await push.sendDue(env, T, push.ROOM, w.send, { waitMs: WAIT });
  assert.equal(w.app.length, push.MOST_PUSHED, '13 devices\' worth due: 12 pushed');
  assert.deepEqual(deliveries(raw).map((d) => d.person_id), [MOM], 'Mom\'s waits for the next pass');
});

test('a pass checks the clock before each group', async () => {
  const made = await keyed();
  const { env, raw } = made;
  momsHunt(raw);
  const answers = new Map<string, number>();
  const [his] = await devices(made, OWNER, 1, answers);
  await devices(made, MOM, 1, answers);
  worth(raw, 'p_his');
  worth(raw, 'p_hers', MOMS);
  claimed(raw, { key: 'p_his', at: T - 30 * MIN });
  claimed(raw, { key: 'p_hers', at: T - 20 * MIN, hunt: MOMS, people: [MOM] });
  const w = wire(answers, { slow: new Map([[his!, 80]]) });
  await push.sendDue(env, T, push.ROOM, w.send, { budgetMs: 40, waitMs: WAIT });
  assert.deepEqual(w.app, [his], 'the first group answered after the budget');
  assert.deepEqual(deliveries(raw).map((d) => d.person_id), [MOM], 'the second was not started, and stays due');
  await push.sendDue(env, T + 2 * MIN, push.ROOM, w.send, { waitMs: WAIT });
  assert.deepEqual(deliveries(raw), [], 'and a later pass tells it');
});

// ---------------------------------------------------------------- what the tidy and the due read cost

test('the tidy and the due read read the claims not sent, by their indexes, not every claim', () => {
  const { raw } = testDb();
  const said: Array<[string, unknown[]]> = [];
  const recorder = { prepare: (sql: string) => ({ bind: (...args: unknown[]) => (said.push([sql, args]), {}) }) } as unknown as D1Database;
  dueStatements(recorder, T);
  tidyStatements(recorder, T, true);
  const plans = said.map(([sql, args]) => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail));
  const all = plans.flat().join('\n');
  assert.match(all, /pushes_unsent/, 'the claims not sent, by their own index');
  assert.match(all, /deliveries/, 'deliveries read');
  for (const [i, plan] of plans.entries()) {
    assert.ok(!plan.some((d) => /^SCAN (x|pushes)\b/.test(d)), `statement ${i} never scans every claim: ${plan.join(' | ')}`);
  }
});
