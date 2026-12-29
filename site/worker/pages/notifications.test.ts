// Notifications from the site, as he turns them on: the
// device his browser subscribes, the test it is sent, its receipt, and the page that says what
// was sent and how late. The way each push goes is push-door.test.ts's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { reopenTo } from '../lib/app.ts';
import { b64u } from '../webpush.ts';
import { browse, session, testDb } from '../lib/testdb.ts';
import { readMessage, siteKey, testDevice, type TestDevice } from '../lib/testpush.ts';
import type { Env } from '../env.ts';
import { OWNER } from '../people.ts';
import { SITE } from '../push.ts';
import { ALARM } from '../lib/site-address.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const MIN = 60_000;
const HOUR = 60 * MIN;
type Made = ReturnType<typeof testDb>;
type Row = Record<string, unknown>;

async function keyed(): Promise<Made> {
  const made = testDb();
  (made.env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  return made;
}

/** The push services, standing in for the network for this test: each endpoint answers with its
 *  status (201 unless said). Returns what each was sent. */
function services(t: TestContext, answers: Record<string, number> = {}): Array<{ endpoint: string; body: Uint8Array }> {
  const got: Array<{ endpoint: string; body: Uint8Array }> = [];
  const before = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const to = String(url);
    if (!/^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com)\//.test(to)) throw new Error(`a test tried to reach ${to}`);
    got.push({ endpoint: to, body: new Uint8Array(init!.body as Uint8Array) });
    const status = answers[to] ?? 201;
    return new Response(status === 201 ? null : '{"reason":"Said"}', { status });
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = before; });
  return got;
}

/** A request from his page: his session, his iPhone, from the site itself. */
async function his(env: Env, path: string, init: RequestInit & { site?: string; cookie?: boolean } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'user-agent': IPHONE, 'sec-fetch-site': init.site ?? 'same-origin', ...(init.headers as Record<string, string> ?? {}) };
  if (init.cookie !== false) headers.cookie = await session(env);
  return browse(env, path, { ...init, headers });
}
const send = (env: Env, path: string, body: unknown, more: { site?: string; cookie?: boolean } = {}) =>
  his(env, path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json' }, ...more });
const subscribe = (d: TestDevice) => ({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } });

const devices = (made: Made) => made.raw.prepare(`SELECT * FROM subscriptions ORDER BY at, endpoint`).all().map((r) => ({ ...(r as Row) }));
const sends = (made: Made) => made.raw.prepare(`SELECT * FROM sends ORDER BY at, id`).all().map((r) => ({ ...(r as Row) }));
const html = async (env: Env, path: string) => (await his(env, path)).text();
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/g, '');
const settingsLine = async (env: Env) => /Notifications<small[^>]*>([^<]*)<\/small>/.exec(strip(await html(env, '/settings')))?.[1];

function clock(t: TestContext, at: number): void {
  t.mock.method(Date, 'now', () => at);
}

// ---------------------------------------------------------------- without the key

test('without the site’s key Settings offers nothing, the page says so, and every tap is refused', async (t) => {
  const { env } = testDb();
  const got = services(t);
  const settings = strip(await html(env, '/settings'));
  assert.ok(!settings.includes('/notifications'), 'no row in Settings');
  const res = await his(env, '/notifications');
  assert.equal(res.status, 200);
  assert.match(strip(await res.text()), /not set up on this site[^<]*ntfy/);
  for (const what of ['on', 'test', 'off', 'seen']) assert.equal((await send(env, `/notifications/${what}`, {})).status, 404, what);
  assert.equal(got.length, 0);
});

// ---------------------------------------------------------------- turning it on

test('on keeps a device of a known push service and sends it the test, by the app alone', async (t) => {
  const made = await keyed();
  const got = services(t);
  const now = Date.UTC(2026, 10, 26, 10, 42);
  clock(t, now);
  const d = await testDevice();
  const res = await send(made.env, '/notifications/on', subscribe(d));
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(await res.json(), { kept: true, test: 'taken' });
  assert.deepEqual(devices(made), [{ endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth, label: 'iPhone', at: now, proven_at: null, gone_at: null, person_id: OWNER }]);
  assert.equal(got.length, 1);
  const [row] = sends(made);
  assert.deepEqual(await readMessage(got[0]!.body, d), {
    id: row!.id, title: 'Notifications are on', body: 'A home the judges call an opportunity will come like this.', url: '/notifications',
  });
  assert.deepEqual({ ...row, id: 'x' }, {
    id: 'x', at: now, kind: 'test', title: 'Notifications are on', message: 'A home the judges call an opportunity will come like this.',
    click: `${SITE}/notifications`, via: 'app', found: now, items: 0, endpoint: d.endpoint, seen_at: null, person_id: OWNER,
  });
});

test('keys written with base64 padding, as a browser may write them, are kept without it', async (t) => {
  const made = await keyed();
  services(t);
  const d = await testDevice();
  const res = await send(made.env, '/notifications/on', { endpoint: d.endpoint, keys: { p256dh: `${d.p256dh}=`, auth: `${d.auth}==` } });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(devices(made).map((r) => [r.p256dh, r.auth]), [[d.p256dh, d.auth]]);
});

test('on again from the same device keeps one row, proven still while its keys are the same', async (t) => {
  const made = await keyed();
  services(t);
  const d = await testDevice();
  await send(made.env, '/notifications/on', subscribe(d));
  made.raw.prepare(`UPDATE subscriptions SET proven_at = 5`).run();
  assert.equal((await send(made.env, '/notifications/on', subscribe(d))).status, 200);
  assert.deepEqual(devices(made).map((r) => [r.endpoint, r.proven_at]), [[d.endpoint, 5]]);
  const other = await testDevice(d.endpoint);   // the same address, new keys: a new subscription, to be proven again
  assert.equal((await send(made.env, '/notifications/on', subscribe(other))).status, 200);
  assert.deepEqual(devices(made).map((r) => [r.p256dh, r.proven_at]), [[other.p256dh, null]]);
});

test('on refuses an unknown push service, keys of the wrong size or on no curve, a sixth device, no session and another site', async (t) => {
  const made = await keyed();
  const got = services(t);
  const d = await testDevice();
  const bad = async (body: unknown, status: number, why: string, more: { site?: string; cookie?: boolean } = {}) => {
    const res = await send(made.env, '/notifications/on', body, more);
    assert.equal(res.status, status, `${why}: ${(await res.clone().text()).slice(0, 120)}`);
  };
  for (const endpoint of ['https://evil.example/x', 'http://web.push.apple.com/x', 'https://web.push.apple.com.evil.example/x', 'https://u@web.push.apple.com/x',
    'https://web.push.apple.com:8443/x', `https://web.push.apple.com/${'a'.repeat(2000)}`, 'web.push.apple.com/x', 42]) {
    await bad({ ...subscribe(d), endpoint }, 400, `endpoint ${String(endpoint).slice(0, 60)}`);
  }
  await bad({ ...subscribe(d), keys: { p256dh: b64u.enc(b64u.dec(d.p256dh).slice(0, 64)), auth: d.auth } }, 400, 'a key of 64 bytes');
  await bad({ ...subscribe(d), keys: { p256dh: b64u.enc(new Uint8Array([3, ...b64u.dec(d.p256dh).slice(1)])), auth: d.auth } }, 400, 'a key that does not start 0x04');
  await bad({ ...subscribe(d), keys: { p256dh: b64u.enc(new Uint8Array([4, ...new Uint8Array(64).fill(7)])), auth: d.auth } }, 400, 'a key on no curve');
  await bad({ ...subscribe(d), keys: { p256dh: d.p256dh, auth: b64u.enc(new Uint8Array(15)) } }, 400, 'a secret of 15 bytes');
  await bad({ endpoint: d.endpoint }, 400, 'no keys');
  await bad('{"endpoint":', 400, 'not JSON');
  await bad(subscribe(d), 303, 'no session', { cookie: false });
  await bad(subscribe(d), 403, 'another site', { site: 'cross-site' });
  await bad(subscribe(d), 403, 'another subdomain beside this one', { site: 'same-site' });
  assert.deepEqual([devices(made), got.length], [[], 0], 'nothing kept, nothing sent');
  for (let i = 0; i < 5; i++) assert.equal((await send(made.env, '/notifications/on', subscribe(await testDevice(`https://web.push.apple.com/d${i}`)))).status, 200);
  await bad(subscribe(await testDevice('https://web.push.apple.com/d5')), 409, 'a sixth device');
  assert.equal((await send(made.env, '/notifications/on', subscribe(await testDevice('https://web.push.apple.com/d0')))).status, 200, 'one of the five, again, is no sixth');
  made.raw.prepare(`UPDATE subscriptions SET gone_at = 1 WHERE endpoint = 'https://web.push.apple.com/d1'`).run();
  assert.equal((await send(made.env, '/notifications/on', subscribe(await testDevice('https://fcm.googleapis.com/fcm/send/d6')))).status, 200, 'a gone one does not count');
});

// ---------------------------------------------------------------- the test, the receipt, off

test('seen sets seen_at once and proves only the device the test went to; an unknown id or another device’s does nothing', async (t) => {
  const made = await keyed();
  services(t);
  const [a, b] = [await testDevice('https://web.push.apple.com/a-device'), await testDevice('https://web.push.apple.com/b-device')];
  await send(made.env, '/notifications/on', subscribe(a));
  await send(made.env, '/notifications/on', subscribe(b));
  const [toA] = sends(made).filter((s) => s.endpoint === a.endpoint);
  const seen = async (id: unknown, endpoint: string, at: number) => {
    t.mock.method(Date, 'now', () => at);
    const res = await send(made.env, '/notifications/seen', { id, endpoint });
    assert.equal(res.status, 204, 'the same answer whatever it did: it says nothing about what is kept');
    (Date.now as unknown as { mock: { restore: () => void } }).mock.restore();
  };
  const T = Date.now();
  await seen(toA!.id, b.endpoint, T + 1_000);
  // A test to A sent after B was kept: B's receipt of it still proves nothing.
  t.mock.method(Date, 'now', () => T + 500);
  await send(made.env, '/notifications/test', { endpoint: a.endpoint });
  (Date.now as unknown as { mock: { restore: () => void } }).mock.restore();
  const later = sends(made).find((s) => s.endpoint === a.endpoint && s.at === T + 500)!;
  await seen(later.id, b.endpoint, T + 1_500);
  await seen('nope', a.endpoint, T + 2_000);
  await seen(42, a.endpoint, T + 2_500);
  assert.deepEqual(devices(made).map((r) => r.proven_at), [null, null], 'nobody proven');
  assert.deepEqual(sends(made).map((r) => r.seen_at), [null, null, null]);
  await seen(toA!.id, a.endpoint, T + 3_000);
  await seen(toA!.id, a.endpoint, T + 9_000);
  assert.deepEqual(devices(made).map((r) => [r.endpoint, r.proven_at]), [[a.endpoint, T + 3_000], [b.endpoint, null]]);
  assert.equal(sends(made).find((s) => s.id === toA!.id)!.seen_at, T + 3_000, 'once');
  // A push by the app went to every proven device, and names none: a proven device's receipt is
  // its seen; an unproven one's is nothing, and proves nothing. Nothing by ntfy is ever seen.
  made.raw.prepare(`INSERT INTO sends (id, at, kind, title, message, via, found, items) VALUES ('app1', 1, 'source', 't', 'm', 'app', 1, 1), ('ntfy1', 1, 'source', 't', 'm', 'ntfy', 1, 1)`).run();
  await seen('app1', b.endpoint, T + 10_000);
  await seen('ntfy1', a.endpoint, T + 10_000);
  assert.deepEqual(sends(made).filter((s) => s.kind !== 'test').map((r) => [r.id, r.seen_at]), [['app1', null], ['ntfy1', null]]);
  await seen('app1', a.endpoint, T + 11_000);
  assert.equal(sends(made).find((s) => s.id === 'app1')!.seen_at, T + 11_000);
  assert.equal(devices(made).find((r) => r.endpoint === b.endpoint)!.proven_at, null);
});

test('a test goes to one kept device, as he asks; off forgets it, and nothing goes to it again', async (t) => {
  const made = await keyed();
  const got = services(t, { 'https://web.push.apple.com/gone-device': 410 });
  const d = await testDevice();
  await send(made.env, '/notifications/on', subscribe(d));
  const again = await send(made.env, '/notifications/test', { endpoint: d.endpoint });
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { test: 'taken' });
  assert.deepEqual(got.map((g) => g.endpoint), [d.endpoint, d.endpoint]);
  assert.equal((await send(made.env, '/notifications/test', { endpoint: 'https://web.push.apple.com/unknown' })).status, 404, 'no test to a device it does not keep');
  const gone = await testDevice('https://web.push.apple.com/gone-device');
  const said = await (await send(made.env, '/notifications/on', subscribe(gone))).json();
  assert.deepEqual(said, { kept: true, test: 'gone' });
  assert.ok(devices(made).find((r) => r.endpoint === gone.endpoint)!.gone_at, 'its push service said it is gone');
  assert.equal((await send(made.env, '/notifications/test', { endpoint: gone.endpoint })).status, 404, 'a gone device is never tried again');
  const off = await send(made.env, '/notifications/off', { endpoint: d.endpoint });
  assert.equal(off.status, 200);
  assert.deepEqual(await off.json(), { off: true });
  assert.ok(!devices(made).some((r) => r.endpoint === d.endpoint));
  assert.equal((await send(made.env, '/notifications/off', { endpoint: d.endpoint })).status, 200, 'off twice is off');
  assert.equal((await send(made.env, '/notifications/test', { endpoint: d.endpoint })).status, 404);
  assert.equal(got.length, 3);
});

// ---------------------------------------------------------------- Settings, and the page

test('Settings says, in one line, where pushes go: off, waiting for the test, on for your iPhone, on for 2 devices', async (t) => {
  const made = await keyed();
  services(t);
  assert.equal(await settingsLine(made.env), 'Off. Through ntfy, sometimes late');
  const watcher = strip(await html(made.env, '/settings')).split('<h2>The watcher</h2>')[1]!.split('</div>')[0]!;
  assert.deepEqual([...watcher.matchAll(/<a class="item" href="([^"]+)">/g)].map((m) => m[1]), ['/notifications', '/judges'], 'first in the watcher');
  const [a, b] = [await testDevice('https://web.push.apple.com/a'), await testDevice('https://fcm.googleapis.com/fcm/send/b')];
  await send(made.env, '/notifications/on', subscribe(a));
  assert.equal(await settingsLine(made.env), 'Waiting for the test');
  made.raw.prepare(`UPDATE subscriptions SET proven_at = 1 WHERE endpoint = ?`).run(a.endpoint);
  assert.equal(await settingsLine(made.env), 'On for your iPhone');
  await his(made.env, '/notifications/on', { method: 'POST', body: JSON.stringify(subscribe(b)), headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36' } });
  made.raw.prepare(`UPDATE subscriptions SET proven_at = 1`).run();
  assert.equal(await settingsLine(made.env), 'On for 2 devices');
  made.raw.prepare(`UPDATE subscriptions SET gone_at = 2 WHERE endpoint = ?`).run(a.endpoint);
  assert.equal(await settingsLine(made.env), 'On for a browser', 'a gone one is not counted');
  const rail = (await html(made.env, '/settings')).split('<div class="foot">')[1]!.split('</div>')[0]!;
  assert.match(rail, /<a href="\/notifications"[^>]*>Notifications</, 'and the rail names it, as Settings does');
});

test('the page: what this device can do for the script to show, the site’s key, and what was sent, how late, and by which way', async (t) => {
  const made = await keyed();
  delete (made.env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // his night, for what was held through it
  const now = Date.UTC(2026, 10, 26, 11, 0);                    // Thursday 26 Nov, 12:00 in Brussels
  clock(t, now);
  const row = (id: string, at: number, kind: string, title: string, via: string, found: number, items = 1, seen: number | null = null, endpoint: string | null = null) =>
    made.raw.prepare(`INSERT INTO sends (id, at, kind, title, message, click, via, found, items, endpoint, seen_at) VALUES (?, ?, ?, ?, 'm', NULL, ?, ?, ?, ?, ?)`)
      .run(id, at, kind, title, via, found, items, endpoint, seen);
  const d = await testDevice();
  made.raw.prepare(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at, proven_at) VALUES (?, ?, ?, 'iPhone', ?, ?)`).run(d.endpoint, d.p256dh, d.auth, now - HOUR, now - 50 * MIN);
  row('s1', Date.UTC(2026, 10, 26, 9, 17), 'opportunity', 'Opportunity: 1 bed in Brussels', 'ntfy', Date.UTC(2026, 10, 26, 7, 40));      // found 08:40, sent 10:17
  row('s2', Date.UTC(2026, 10, 23, 17, 17), 'silence', `${ALARM}nothing collected for 36 h`, 'ntfy', Date.UTC(2026, 10, 23, 2, 0));  // found in his night: from 08:00
  row('s3', Date.UTC(2026, 10, 22, 13, 17), 'silence', `${ALARM}no run finished for 24 h`, 'ntfy', Date.UTC(2026, 10, 22, 13, 17));  // at once
  row('s4', now - 50 * MIN, 'test', 'Notifications are on', 'app', now - 50 * MIN, 0, now - 50 * MIN, d.endpoint);
  row('s5', now - 20 * MIN, 'opportunity', '3 new opportunities', 'app', now - 21 * MIN, 3, now - 19 * MIN);
  made.raw.prepare(`INSERT INTO pushes (kind, key, at, title, message) VALUES ('source', 'site-e', ?, '${ALARM}Site E needs a look', 'm')`).run(Date.UTC(2026, 10, 26, 7, 40));
  const page = await html(made.env, '/notifications');
  const text = strip(page);
  assert.match(text, /<a class="back[^"]*" href="\/settings">/);
  assert.match(text, /<h1 class="title">Notifications<\/h1>/);
  assert.match(text, /New homes among the best 3%, and the watcher’s alarms\. Quiet from 22:00 to 08:00\./);
  assert.match(text, /<h2>This iPhone<\/h2>/);
  assert.match(text, /data-key="B[A-Za-z0-9_-]{86}"/, 'the site’s public key, for the subscription');
  for (const state of ['unsupported', 'denied', 'off', 'waiting', 'on', 'failed']) assert.match(text, new RegExp(`data-show="${state}"`), state);
  assert.match(text, /Notifications come to the house app on your Home Screen\. In Safari, tap Share, then Add to Home Screen, and open house from there\./);
  assert.match(text, /To allow them: iOS Settings, Notifications, house\. Pushes keep coming through ntfy\./);
  assert.match(text, /Off\. Pushes come through ntfy, sometimes hours late\./);
  const sent = text.split('<h2>What was sent</h2>')[1]!;
  const rows = [...sent.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, ''));
  assert.deepEqual(rows, [
    'Alarm: Site E needs a look|Waiting|Waiting since 08:40',
    '3 new opportunities|1 min late|Today, found 11:39, through the app at 11:40, seen',
    'Test|At once|Today 11:10, through the app, seen',
    '1 bed in Brussels|1 h 37 late|Today, found 08:40, through ntfy at 10:17',
    'Alarm: nothing collected for 36 h|10 h 17 late|Monday, held for the night, through ntfy at 18:17',
    'Alarm: no run finished for 24 h|At once|Sunday 14:17, through ntfy',
  ]);
  const bars = [...sent.matchAll(/<i class="late" style="width:(\d+)%"><\/i>/g)].map((m) => Number(m[1]));
  assert.deepEqual(bars, [1, 27, 100], 'a bar for each that was late: six hours or more fills it');
});

test('the page is a screen like the others: behind the session, in the rail, a launch of the app lands on it', async () => {
  const made = await keyed();
  const res = await browse(made.env, '/notifications');
  assert.equal(res.status, 303);
  assert.ok(res.headers.get('location')!.startsWith('/login/'));
  const page = await html(made.env, '/notifications');
  assert.match(page, /<body class="nav" data-tab="notify">/);
  assert.match(page, /<a href="\/notifications" class="on" aria-current="page" data-tab="notify">Notifications/, 'lit in the rail');
  const launch = new Request(`${SITE}/`, { headers: { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', cookie: 'house_last=%2Fnotifications' } });
  assert.equal(reopenTo(launch), '/notifications');
});

test('its policy lets the page register the service worker, from this site alone', async () => {
  const made = await keyed();
  const res = await his(made.env, '/notifications');
  assert.match(res.headers.get('content-security-policy')!, /(^|; )worker-src 'self'(;|$)/);
});

test('/sw.js is public, a script, and never kept: it says nothing about him', async () => {
  const { env } = testDb();
  const res = await browse(env, '/sw.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type')!, /^text\/javascript/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  assert.match(body, /addEventListener\('push'/);
  assert.match(body, /addEventListener\('notificationclick'/);
  assert.ok(!/addEventListener\('fetch'/.test(body), 'no fetch handler: no page is kept offline');
});
