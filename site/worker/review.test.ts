// What the site must hold whatever is sent to it: batches, pushes, posts and hostile text.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteKey } from './alarm.ts';
import { handleApi } from './api.ts';
import { browse, get, INPUT, ntfyInbox, post, seedVerdicts, session, testDb, verdict } from './lib/testdb.ts';
import { cron, SITE } from './push.ts';
import { calibrationNext } from './store.ts';
import { OWNER_HUNT } from './people.ts';

const NOW = Date.now();
const RUN = { id: 'r_1', kind: 'normal', started: NOW - 7_200_000, finished: null, summary: null };
const PROP = { id: 'p_1', postcode: '2801', street: 'Voorbeeldsesteenweg', number: '57', price: 512000, status: 'for_sale' };
const LISTING = { key: 'site-a:1', property_id: 'p_1', source: 'site-a', source_id: '1', url: 'https://x/1',
  data: {}, hash: 'h1', row_hash: 'r1', price: 512000, status: 'for_sale', missed_runs: 0, gone: false };
const VERDICT = verdict();
const EVENT = { property_id: 'p_1', listing_key: 'site-a:1', at: RUN.started, kind: 'new', old: null, new: '512000' };
const BATCH = { run: RUN, properties: [PROP], listings: [LISTING], events: [EVENT], inputs: [INPUT], verdicts: [VERDICT],
  health: [{ source: 'site-a', requests: 1, results: 1, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' }],
  proposals: [{ id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, base_version: 1, text: 'x', diff: '+ x', rationale: 'r' }] };
const TABLES = ['runs', 'properties', 'listings', 'events', 'verdicts', 'source_health', 'proposals'];
// A retry does move one thing, on purpose: the run's lease, which every write renews.
const dump = (raw: any) => TABLES.map((t) => JSON.stringify(raw.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all(),
  (key, value) => (key === 'lease_until' ? undefined : value)));

// ---------------------------------------------------------------- ingest

test('a retried batch leaves every row exactly as it was', async () => {
  const { env, raw } = testDb();
  await post(env, '/api/ingest', BATCH);
  const before = dump(raw);
  assert.equal((await post(env, '/api/ingest', BATCH)).status, 200);
  assert.deepEqual(dump(raw), before);
});

test('an older batch arriving late does not undo a newer run', async () => {
  const { env, raw } = testDb();
  await post(env, '/api/ingest', { ...BATCH, run: { ...RUN, finished: NOW - 7_000_000 } });   // the first run ended
  const run2 = { ...RUN, id: 'r_2', started: NOW - 3_600_000, finished: NOW - 3_500_000 };
  await post(env, '/api/ingest', { run: run2, properties: [{ ...PROP, price: 480000 }],
    listings: [{ ...LISTING, price: 480000, hash: 'h2' }], verdicts: [{ ...VERDICT, tier: 'opportunity', score: 88 }] });
  await post(env, '/api/ingest', { ...BATCH, run: { ...RUN, finished: NOW - 7_000_000 } });
  assert.deepEqual(raw.prepare('SELECT id FROM verdicts WHERE current = 1').all().map((r: any) => r.id), [`p_1:r_2:final:${OWNER_HUNT}`]);
  const p = raw.prepare('SELECT price, last_seen FROM properties').get();
  assert.deepEqual([p.price, p.last_seen], [480000, run2.started]);
  assert.equal(raw.prepare('SELECT hash FROM listings').get().hash, 'h2');
  assert.equal(raw.prepare(`SELECT finished FROM runs WHERE id = 'r_2'`).get().finished, run2.finished);
});

test('a property can have one current verdict only', () => {
  const { raw } = testDb();
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_1', 1, 1);
            INSERT INTO runs (id, kind, started) VALUES ('r_1', 'normal', 1), ('r_2', 'normal', 2);
            INSERT INTO inputs (hash, json, at) VALUES ('h', '{}', 1);
            INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
              VALUES ('a', 'p_1', 'r_1', 1, 'final', 'no', 1, 'w', 'h', 'j', 'm')`);
  assert.throws(() => raw.exec(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
              VALUES ('b', 'p_1', 'r_2', 2, 'final', 'no', 1, 'w', 'h', 'j', 'm')`), /UNIQUE/);
});

test('a malformed batch is a 400, never a crash or a silent nothing', async () => {
  const { env, raw } = testDb();
  const bad: Array<[string, unknown]> = [
    ['a null row', { run: RUN, listings: [null] }],
    ['a list that is not a list', { run: RUN, properties: 'x' }],
    ['an id the routes cannot carry', { run: RUN, properties: [{ ...PROP, id: 'p x/y?z' }] }],
    ['a key that is not source:source_id', { run: RUN, properties: [PROP], listings: [{ ...LISTING, key: 'site-a:2' }] }],
    ['a run time in microseconds', { run: { ...RUN, started: NOW * 1000 }, properties: [PROP] }],
    ['no run at all', { properties: [PROP] }],
    ['a body that is a list', [PROP]],
  ];
  for (const [what, body] of bad) {
    const res = await post(env, '/api/ingest', body);
    assert.equal(res.status, 400, what);
    assert.equal(typeof (await res.json()).error, 'string', what);
  }
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM properties').get().n, 0);
});

test('an unexpected failure is a 500 that still says it is private', async () => {
  const { env } = testDb();
  (env as any).DB = { prepare() { throw new Error('the database is on fire'); } };
  for (const res of [await get(env, '/api/state?kind=meta'), await browse(env, '/', { headers: { cookie: await session(env) } })]) {
    assert.equal(res.status, 500);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.ok(!(await res.text()).includes('on fire'), 'the error text stays in the logs');
  }
});

// ---------------------------------------------------------------- pushes

const request = (body: unknown) => new Request('https://house.test/api/notify', {
  method: 'POST', headers: { authorization: 'Bearer tok', 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('a note is relayed, and one ntfy refused is kept and sent later', async () => {
  const { env } = testDb();
  const sent: string[] = [];
  const ok = (async (url: any) => (sent.push(String(url)), new Response('ok'))) as typeof fetch;
  const down = (async () => new Response('no', { status: 500 })) as typeof fetch;
  const msg = { kind: 'weekly', key: noteKey('weekly', Date.now() - 7 * 86_400_000) };   // last week's, sent late
  assert.deepEqual(await (await handleApi(request(msg), env, ok)).json(), { ok: true, claimed: true, sent: true });
  assert.deepEqual(sent, ['https://ntfy.sh/topic']);
  assert.deepEqual(await (await handleApi(request({ ...msg, key: noteKey('weekly', Date.now()) }), env, down)).json(), { ok: true, claimed: true, sent: false });
  assert.equal((await cron(env, Date.now(), ok)).sent, 1, 'the cron sends what ntfy refused');
  assert.equal(sent.length, 2);
});

test('a note that names a link of its own is refused, whatever the link: the site writes the link', async () => {
  const { env } = testDb();
  const never = (async () => { throw new Error('must not be called'); }) as typeof fetch;
  for (const click of [`${SITE}/p/x\r\nX-Evil: 1`, `${SITE}/p/é`, 'https://evil.example/', `${SITE}.evil.example/`])
    assert.equal((await handleApi(request({ kind: 'weekly', key: noteKey('weekly', Date.now()), click }), env, never)).status, 400, click);
});

test('an alarm that could not be sent is tried again', async () => {
  const { env, raw } = testDb();
  const DAY = 86_400_000;
  raw.exec(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', ${DAY}, ${DAY}, 'done')`);
  const down = (async () => new Response('no', { status: 500 })) as typeof fetch;
  const sent: unknown[] = [];
  const ok = (async (...a: unknown[]) => (sent.push(a), new Response('ok'))) as typeof fetch;
  assert.deepEqual(await cron(env, 3 * DAY, down), { silence: 'alarmed', collect: 'never', sources: [], run: [], tidy: 'ok', sent: 0, failed: 1 });
  assert.deepEqual(await cron(env, 3 * DAY + 1, ok), { silence: 'already', collect: 'never', sources: [], run: [], tidy: 'ok', sent: 1, failed: 0 });
  assert.equal(sent.length, 1);
});

// ---------------------------------------------------------------- his side

test('a post from another origin is refused, even with his cookie', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  const cookie = await session(env);
  const note = (headers: Record<string, string>) => browse(env, '/p/p_a/note', {
    method: 'POST', headers: { cookie, ...headers }, body: new URLSearchParams({ body: 'hello' }) });
  assert.equal((await note({ origin: 'https://trip.house.test' })).status, 403);
  assert.equal((await note({ 'sec-fetch-site': 'same-site' })).status, 403);
  assert.equal((await note({ origin: 'https://house.test', 'sec-fetch-site': 'same-origin' })).status, 303);
  assert.equal((await note({})).status, 303, 'no Origin header: the SameSite cookie is the guard');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 2);
});

test('a form posted by a real browser from this site is accepted', async () => {
  // What Chrome and Safari actually send. Every page carries Referrer-Policy: no-referrer, and
  // under that policy the browser serialises the Origin of a form post as the string "null".
  // The first version of the check refused it, so no form on the site worked, the login included.
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  const cookie = await session(env);
  const browser = { origin: 'null', 'sec-fetch-site': 'same-origin' };
  const note = (headers: Record<string, string>) => browse(env, '/p/p_a/note', {
    method: 'POST', headers: { cookie, ...headers }, body: new URLSearchParams({ body: 'hello' }) });
  assert.equal((await note(browser)).status, 303);
  const login = await browse(env, '/login/password', { method: 'POST', headers: browser, body: new URLSearchParams({ password: 'pw' }) });
  assert.equal(login.status, 303);
  assert.ok(login.headers.get('set-cookie'));
  // "null" proves nothing by itself: a page on another subdomain can make its browser send it.
  assert.equal((await note({ origin: 'null', 'sec-fetch-site': 'same-site' })).status, 403);
  assert.equal((await note({ origin: 'null' })).status, 403, 'an old browser that sends no Sec-Fetch-Site');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 1);
});

test('after logging in he lands on the page he asked for', async () => {
  const { env } = testDb();
  Object.assign(env, { ZOHO_CLIENT_ID: 'a', ZOHO_CLIENT_SECRET: 'b', ZOHO_REFRESH_TOKEN: 'c', ZOHO_ACCOUNT_ID: '1' });   // mail set up, as live: without it the page is the password's (signin.test.ts)
  // A home's bare link draws the sign-in page and keeps where it went in its form (previews.ts); any
  // other page sends him to it, keeping where he was going in its address.
  assert.match(await (await browse(env, '/p/p_1?x=1')).text(), /<input type="hidden" name="next" value="\/p\/p_1\?x=1">/);
  const asked = await browse(env, '/p/p_1/map?x=1');
  assert.equal(asked.headers.get('location'), '/login/?next=%2Fp%2Fp_1%2Fmap%3Fx%3D1');
  assert.equal((await browse(env, '/')).headers.get('location'), '/login/');
  const login = (next: string) => browse(env, `/login/password?next=${encodeURIComponent(next)}`, { method: 'POST', body: new URLSearchParams({ password: 'pw' }) });
  assert.equal((await login('/p/p_1?x=1')).headers.get('location'), '/p/p_1?x=1');
  for (const evil of ['//evil.example/', 'https://evil.example/', '/\\evil.example', 'p/p_1'])
    assert.equal((await login(evil)).headers.get('location'), '/', evil);
  assert.match(await (await browse(env, '/login/password?next=%2Fp%2Fp_1')).text(), /action="\/login\/password\?next=%2Fp%2Fp_1"/);
});

// ---------------------------------------------------------------- since you last looked

async function homeWithPriceDrop() {
  const db = testDb();
  await seedVerdicts(db.env, [['p_a', 'opportunity', 90, 1000]]);
  db.raw.exec(`INSERT INTO settings (key, value) VALUES ('looked_at', '1500');
               INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES ('p_a', 'site-a:a', 1800, 'price', '500000', '480000')`);
  return { ...db, cookie: await session(db.env) };
}
const DROP = 'Price down from € 500.000 to € 480.000';

test('a change is still there when he reloads or comes back', async () => {
  const { env, cookie } = await homeWithPriceDrop();
  assert.ok((await (await browse(env, '/', { headers: { cookie } })).text()).includes(DROP));
  assert.ok((await (await browse(env, '/', { headers: { cookie } })).text()).includes(DROP), 'second look, minutes later');
});

test('a HEAD request does not count as looking', async () => {
  const { env, raw, cookie } = await homeWithPriceDrop();
  await browse(env, '/', { method: 'HEAD', headers: { cookie } });
  assert.equal(raw.prepare(`SELECT value FROM settings WHERE key = 'looked_at'`).get().value, '1500');
});

test('a change on a shown home is not crowded out by changes elsewhere', async () => {
  const { env, raw, cookie } = await homeWithPriceDrop();
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_other', 1, 1)`);
  const ins = raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind) VALUES ('p_other', ?, ?, 'photos')`);
  for (let i = 0; i < 250; i++) ins.run(`s:${i}`, 2000 + i);
  assert.ok((await (await browse(env, '/', { headers: { cookie } })).text()).includes(DROP));
});

test('a change stamped before his look but stored after it is shown', async () => {
  const db = testDb();
  await seedVerdicts(db.env, [['p_a', 'opportunity', 90, 1000]]);
  const looked = NOW - 3_600_000;                      // he looked an hour ago, while a run was in progress
  db.raw.exec(`INSERT INTO settings (key, value) VALUES ('looked_at', '${looked}');
               INSERT INTO events (property_id, listing_key, at, ingested_at, kind, old, new)
               VALUES ('p_a', 'site-a:a', ${looked - 600_000}, ${looked + 60_000}, 'price', '500000', '480000')`);
  assert.ok((await (await browse(db.env, '/', { headers: { cookie: await session(db.env) } })).text()).includes(DROP));
});

// ---------------------------------------------------------------- calibrate

test('calibration never offers a home that is gone, and falls back to the best of any tier', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_gone', 'maybe', 50, 1000], ['p_live', 'maybe', 70, 1000], ['p_low', 'no', 10, 1000]]);
  raw.exec(`UPDATE properties SET status = 'gone' WHERE id = 'p_gone'`);
  assert.equal(await calibrationNext(env, OWNER_HUNT, 0), 'p_live');
  assert.equal(await calibrationNext(env, OWNER_HUNT, 0, ['p_live']), 'p_low', 'skipped homes are passed over');
  assert.equal(await calibrationNext(env, OWNER_HUNT, 0, ['p_live', 'p_low']), null);
});

// ---------------------------------------------------------------- every screen

test('hostile text is shown as text on every screen, and a thin home renders on all of them', async () => {
  const { env, raw } = testDb();
  const X = '<script>alert(1)</script>';
  await seedVerdicts(env, [['p_a', 'opportunity', 90, NOW], ['p_n', 'no', 5, NOW]]);
  raw.prepare(`UPDATE properties SET street = ?, number = ?, postcode = ?`).run(X, X, X);
  raw.prepare(`UPDATE verdicts SET why = ?, energy = ?`).run(X, X);
  raw.prepare(`INSERT INTO properties (id, postcode, first_seen, last_seen) VALUES ('p_thin', '2800', ?, ?)`).run(NOW, NOW);
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, summary) VALUES ('r_x', 'normal', ?, ?, ?)`).run(NOW, NOW, X);
  raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome, detail) VALUES ('r_x', ?, 0, 0, 0, 0, ?, ?)`).run(X, X, X);
  raw.prepare(`INSERT INTO proposals (id, at, diff, rationale) VALUES ('pr_x', ?, ?, ?)`).run(NOW, `+ ${X}`, X);
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES ('p_a', 'site-a:a', ?, 'status', ?, ?)`).run(NOW, X, X);
  raw.exec(`INSERT INTO settings (key, value) VALUES ('looked_at', '1')`);
  const cookie = await session(env);
  for (const path of ['/', '/all', '/all?tier=none', '/all?tier=no', '/taste', '/guidance', '/guidance/s/pr_x', '/search', '/settings', '/health', '/judges', '/p/p_a', '/p/p_thin']) {
    const res = await browse(env, path, { headers: { cookie } });
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.ok(!html.includes('<script>alert(1)'), `${path} lets markup through`);
  }
  const all = await (await browse(env, '/all?tier=none', { headers: { cookie } })).text();
  assert.ok(all.includes('p=p_thin"'));
});
