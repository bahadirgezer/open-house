// The notifications page is each person's: what waits is the reader's own, across
// their hunts, and the owner's alarms; the lead says what comes; a line says why no push comes from a hunt, with Turn on
// pushes where they are off. ntfy and a floor are the owner's words alone. A device kept before its person's last sign-out
// everywhere is shown gone; Sign out turns this device's notifications off first; a receipt marks only the reader's own
// send. The taste page speaks to every hunt: Finish turns its pushes on.
//
// The homes here are p_7x: twoHunts' p_1 to p_3 carry claims of their own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { claimOpportunities, ROOM, sendDue } from '../push.ts';
import { PUSHES, SIGN_OUT } from '../lib/html.ts';
import { browse, INPUT, seedPerson, session, T0, testDb } from '../lib/testdb.ts';
import { siteKey, type TestDevice } from '../lib/testpush.ts';
import { add, DAD, MOM, MOMS, pushHunts, twoHunts } from '../lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { keepSubscription } from '../store.ts';
import type { Env } from '../env.ts';
import { ALARM } from '../lib/site-address.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T = Date.UTC(2026, 10, 26, 12, 0);          // Thursday 26 November, 13:00 in Brussels
const LATE = Date.UTC(2026, 10, 25, 22, 0);       // 23:00 the night before

type Row = Record<string, unknown>;
const rows = (raw: DatabaseSync, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...(args as never[])).map((r) => ({ ...(r as Row) }));

/** The hunt's current verdict on `id`: a final opportunity at `score`, judged at `at`. The home is for sale. */
function judged(raw: DatabaseSync, id: string, hunt: string, score: number, at: number): void {
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT OR IGNORE INTO properties (id, postcode, street, number, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2811', 'Proefstraat', '1', 2, 379000, 90, 'for_sale', ?, ?)`).run(id, at, at);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, 'r_0', ?, 'final', 'opportunity', ?, ?, ?, 'jv', 'test')`).run(`${id}:${hunt}:${at}`, hunt, id, at, score, `why ${id}`, INPUT.hash);
}

/** The push services, as the Worker reaches them: whose device each push went to. */
function wire(devices: Map<string, TestDevice>) {
  const app: string[] = [];
  const owner = new Map([...devices].map(([person, d]) => [d.endpoint, person]));
  const send = (async (url: unknown) => {
    const person = owner.get(String(url));
    if (person === undefined) throw new Error(`a test tried to reach ${String(url)}`);
    app.push(person);
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  return { send, app };
}

async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
async function post(env: Env, person: string, path: string, body: string, type = 'application/x-www-form-urlencoded'): Promise<Response> {
  return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env, person), 'content-type': type, 'sec-fetch-site': 'same-origin' } });
}
const keyed = async (env: Env) => { (env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret; };
/** The rows of what waits, as the page names them. */
const waitingOf = (page: string) => [...page.matchAll(/<li class="waiting"><div class="l1"><span>([^<]*)<\/span>/g)].map((m) => m[1]!.replace(/&amp;/g, '&'));
/** The page's words, without its tags, styles and script. */
const textOf = (page: string) => page.replace(/<script[^]*?<\/script>|<style[^]*?<\/style>|<[^>]*>/g, ' ');

// ---------------------------------------------------------------- what waits

test('what waits is your own, across your hunts', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // the night, as live: the homes wait for the morning
  judged(raw, 'p_71', OWNER_HUNT, 85, LATE - HOUR);
  judged(raw, 'p_72', MOMS, 85, LATE - HOUR);
  await claimOpportunities(env, LATE);
  add(raw, 'pushes', { hunt_id: OWNER_HUNT, kind: 'source', key: 'site-e', at: LATE, title: `${ALARM}Site E needs a look`, message: 'No new ads for two days' });
  assert.deepEqual(waitingOf(await html(env, OWNER, '/notifications')), ['Alarm: Site E needs a look', 'Mom & Dad: 2 bed in Hombeek', 'Yours: 2 bed in Hombeek'],
    'the owner: the alarm, and a row for each hunt, worded as it will go');
  assert.deepEqual(waitingOf(await html(env, OWNER, `/notifications?c=${MOMS}`)), ['Alarm: Site E needs a look', 'Mom & Dad: 2 bed in Hombeek', 'Yours: 2 bed in Hombeek'],
    'the page\'s c changes nothing it lists');
  assert.deepEqual(waitingOf(await html(env, MOM, '/notifications')), ['2 bed in Hombeek'], 'Mom: her one hunt\'s home, nothing of the owner\'s');
});

test('a helper in the owner\'s hunt sees no alarm', async () => {
  // Mom helping in the owner's hunt alone, as hunt-run.test.ts seeded() has Mom: today she reads the owner's alarms.
  const { env, raw } = testDb();
  await keyed(env);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  add(raw, 'members', { hunt_id: OWNER_HUNT, person_id: MOM, for_them: 0, added_by: OWNER, joined: T0 });
  add(raw, 'pushes', { hunt_id: OWNER_HUNT, kind: 'source', key: 'site-e', at: T, title: `${ALARM}Site E needs a look`, message: 'No new ads for two days' });
  assert.deepEqual(waitingOf(await html(env, MOM, '/notifications')), []);
  assert.deepEqual(waitingOf(await html(env, OWNER, '/notifications')), ['Alarm: Site E needs a look']);
});

// ---------------------------------------------------------------- the lead, and why no push comes

test('the lead says what comes: the owner\'s share and alarms, anyone else\'s opportunities', async () => {
  const { env, raw } = await pushHunts();
  assert.match(await html(env, OWNER, '/notifications'), /<p class="lead">New homes among the best 3%, and the watcher’s alarms\. Quiet from 22:00 to 08:00\.<\/p>/);
  assert.match(await html(env, MOM, '/notifications'), /<p class="lead">A push comes for each new home the judges call an opportunity\. Quiet from 22:00 to 08:00\.<\/p>/);
  raw.prepare(`UPDATE hunts SET push_share = 7 WHERE id = ?`).run(MOMS);
  assert.match(await html(env, OWNER, '/notifications'), /<p class="lead">New homes, as many as each house hunt asks for, and the watcher’s alarms\./);
});

test('why no push comes', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  raw.prepare(`UPDATE members SET pushes_on = 0 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, DAD);
  assert.match(await html(env, DAD, '/notifications'), new RegExp('<p>Pushes for your homes are off\\.</p><form method="post" action="/settings/pushes"><input type="hidden" name="hunt" value="h_mom0000000">'
    + '<input type="hidden" name="on" value="1"><input type="hidden" name="back" value="notifications"><button class="btn line">Turn on pushes</button></form>'));
  const on = await post(env, DAD, '/settings/pushes', new URLSearchParams({ hunt: MOMS, on: '1', back: 'notifications' }).toString());
  assert.deepEqual([on.status, on.headers.get('location')], [303, '/notifications'], 'Turn on pushes comes back here');
  assert.doesNotMatch(await html(env, DAD, '/notifications'), /are off\./, 'on again');

  // A hunt not taught: Mom & Dad's, in twoHunts.
  const two = await twoHunts();
  await keyed(two.env);
  assert.match(textOf(await html(two.env, MOM, '/notifications')), /Pushes start once “Teach it your taste” is done\./);
  // The owner, in two hunts, reads each line by its hunt: the owner's own not taught, and Mom & Dad's turned off.
  two.raw.prepare(`UPDATE hunts SET calibrated_at = NULL WHERE id = ?`).run(OWNER_HUNT);
  two.raw.prepare(`UPDATE hunts SET calibrated_at = ? WHERE id = ?`).run(T0, MOMS);
  two.raw.prepare(`UPDATE members SET pushes_on = 0 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, OWNER);
  const owners = textOf(await html(two.env, OWNER, '/notifications'));
  assert.match(owners, /Pushes for your homes start once “Teach it your taste” is done\./);
  assert.match(owners, /Pushes for Mom &amp; Dad are off\./);
  assert.ok(owners.indexOf('Pushes for your homes') < owners.indexOf('Pushes for Mom'), 'in the owner\'s order of hunts');
});

// ---------------------------------------------------------------- ntfy and the floor are the owner's

test('a member\'s page says nothing of ntfy or of a floor', async () => {
  const { env } = await pushHunts();
  const moms = await html(env, MOM, '/notifications');
  assert.doesNotMatch(moms, /ntfy/i, 'nowhere, its script included');
  assert.doesNotMatch(textOf(moms), /\b77\b/);
  assert.match(moms, /data-refused="The test was refused\."/);
  assert.match(moms, /<div data-show="off" hidden><p class="soft">Off\. No pushes come to this device\.<\/p>/);
  assert.match(moms, /<p class="soft">To allow them, allow notifications for this site in the settings\.<\/p>/);
  const iphone = await (await browse(env, '/notifications', { headers: { cookie: await session(env, MOM), 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' } })).text();
  assert.match(iphone, /Off\. No pushes come to this iPhone\./);
  assert.match(iphone, /To allow them, open the Settings app, tap Notifications, then house, and turn on Allow Notifications\./);
  const owners = await html(env, OWNER, '/notifications');
  assert.match(owners, /data-refused="The test was refused\. Pushes keep coming through ntfy\."/);
  assert.match(owners, /Off\. Pushes come through ntfy, sometimes hours late\./);
  assert.match(textOf(owners), /\b77\b/);
});

test('without the site\'s key, a member reads that notifications are not set up', async () => {
  const { env } = await twoHunts();
  assert.match(await html(env, MOM, '/notifications'), /<p class="lead">Notifications are not set up on this site\.<\/p>/);
  assert.match(await html(env, OWNER, '/notifications'), /<p class="lead">Notifications are not set up on this site: every push comes through ntfy\.<\/p>/, 'the owner\'s, as now');
});

test('on a site without ntfy the owner\'s pages say nothing of it either', async () => {
  const unkeyed = (await twoHunts()).env;
  delete (unkeyed as { NTFY_TOPIC?: string }).NTFY_TOPIC;
  assert.match(await html(unkeyed, OWNER, '/notifications'), /<p class="lead">Notifications are not set up on this site\.<\/p>/);
  const made = await pushHunts({ dad: false });
  delete (made.env as { NTFY_TOPIC?: string }).NTFY_TOPIC;
  made.raw.prepare(`DELETE FROM subscriptions WHERE person_id = ?`).run(OWNER);
  const page = await html(made.env, OWNER, '/notifications');
  assert.doesNotMatch(page, /ntfy/i, 'nowhere, its script included');
  assert.match(page, /data-refused="The test was refused\."/);
  assert.match(await html(made.env, OWNER, '/settings'), /<span class="txt">Notifications<small>Off<\/small>/);
});

test('Settings\' row for a member with nothing on says Off', async () => {
  const made = await pushHunts({ dad: false });
  assert.match(await html(made.env, DAD, '/settings'), /<span class="txt">Notifications<small>Off<\/small>/);
  made.raw.prepare(`DELETE FROM subscriptions WHERE person_id = ?`).run(OWNER);
  assert.match(await html(made.env, OWNER, '/settings'), /<span class="txt">Notifications<small>Off\. Through ntfy, sometimes late<\/small>/, 'the owner\'s, as now');
});

// ---------------------------------------------------------------- devices and receipts

/** The devices the page holds for its script: each endpoint, and whether it shows as gone. */
const devicesOf = (page: string) => (JSON.parse(/data-devices="([^"]*)"/.exec(page)![1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&')) as Array<{ e: string; g: number }>)
  .map((d) => [d.e, d.g]);

test('a device kept before a sign-out everywhere is shown gone, and Turn on renews it', async (t) => {
  const made = await pushHunts();
  const { env, raw } = made;
  const d = made.devices.get(MOM)!;
  for (const out of [T0, T0 + MIN]) {   // kept at T0; signed out everywhere at that very time (the sender's > reads it as before), and after
    raw.prepare(`UPDATE people SET signed_out_before = ? WHERE id = ?`).run(out, MOM);
    assert.deepEqual(devicesOf(await html(env, MOM, '/notifications')), [[d.endpoint, 1]], `shown gone (signed out ${out - T0} ms after), so Turn on makes it new`);
  }
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));   // the test's push service
  const on = await post(env, MOM, '/notifications/on', JSON.stringify({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }), 'application/json');
  assert.equal(on.status, 200, await on.clone().text());
  assert.deepEqual(devicesOf(await html(env, MOM, '/notifications')), [[d.endpoint, 0]], 'renewed');
});

test('devices kept before a sign-out everywhere leave room for new ones', async () => {
  // Such a device is shown gone, so the page drops its browser subscription and Turn on makes a new
  // endpoint, while the old row stays (the sender never tries it, so no 410 marks it gone). The limit of five counts only
  // the devices kept after the person's last sign-out everywhere, as the sender reads them.
  const { env, raw } = await pushHunts();
  const keep = (i: number, at: number) => keepSubscription(env, DAD, { endpoint: `https://web.push.apple.com/dad-${i}`, p256dh: 'k', auth: 'a', label: 'iPhone' }, at);
  for (let i = 0; i < 4; i++) assert.equal(await keep(i, T0 + i), true, `device ${i + 2}: pushHunts kept Dad's first`);
  assert.equal(await keep(9, T0 + 9), false, 'a sixth is refused');
  raw.prepare(`UPDATE people SET signed_out_before = ? WHERE id = ?`).run(T0 + HOUR, DAD);
  for (let i = 10; i < 15; i++) assert.equal(await keep(i, T0 + 2 * HOUR + i), true, `new device ${i - 9} of five, after the sign-out everywhere`);
  assert.equal(await keep(20, T0 + 3 * HOUR), false, 'and a sixth since is refused');
});

test('at the largest text a row of what waits or was sent wraps, never running off the side', async () => {
  // At html{font-size:53px} and 375px .l1 once did not wrap, so a row's "Waiting" ended past the screen
  // (WCAG 1.4.10), and the rows that name a hunt are longer ("Mom & Dad: 2 bed in …"). Its words wrap, and its label drops under them.
  const { env } = await pushHunts();
  await keyed(env);
  const page = await html(env, OWNER, '/notifications');
  assert.match(/\.notify \.sent \.l1\{([^}]*)\}/.exec(page)?.[1] ?? 'missing', /flex-wrap:wrap/);
  assert.match(/\.notify \.sent \.l1 span:first-child\{([^}]*)\}/.exec(page)?.[1] ?? 'missing', /flex:1 1 8rem;min-width:0;overflow-wrap:anywhere/);
});

test('nobody sees anyone else\'s devices', async () => {
  const made = await pushHunts();
  const mom = made.devices.get(MOM)!.endpoint;
  for (const path of ['/', '/settings', '/notifications', '/hunts', '/judges', `/settings/hunt/${MOMS}`]) {
    const page = await html(made.env, OWNER, path);
    assert.ok(!page.includes(mom) && !page.includes(mom.replace(/\//g, '\\/')), `none of Mom's devices on the owner's ${path}`);
  }
});

test('a receipt marks only the reader\'s own send', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  add(raw, 'sends', { id: 's_owner', at: T0, kind: 'opportunity', title: 'Yours: 2 bed in Hombeek', message: 'm', click: null, via: 'app', found: T0, items: 1, endpoint: null, person_id: OWNER });
  const seenOf = () => rows(raw, `SELECT seen_at FROM sends WHERE id = 's_owner'`)[0]!.seen_at;
  const mom = await post(env, MOM, '/notifications/seen', JSON.stringify({ id: 's_owner', endpoint: made.devices.get(MOM)!.endpoint }), 'application/json');
  assert.equal(mom.status, 204);
  assert.equal(seenOf(), null, 'the owner\'s send, posted with Mom\'s session and device, stays unseen');
  await post(env, OWNER, '/notifications/seen', JSON.stringify({ id: 's_owner', endpoint: made.devices.get(OWNER)!.endpoint }), 'application/json');
  assert.notEqual(seenOf(), null, 'the owner\'s own receipt marks it');
});

// ---------------------------------------------------------------- Sign out

/** SIGN_OUT in a small page of its own: a Log out form, a device with push, and what it sends, in order. */
function signingOut() {
  const submits: Array<(e: unknown) => void> = [];
  const calls: string[] = [];
  const form = { dataset: {} as Record<string, string>, getAttribute: (n: string) => (n === 'action' ? '/logout' : null), submit() { calls.push('submit'); } };
  const sub = { endpoint: 'https://web.push.apple.com/x', unsubscribe: async () => { calls.push('unsubscribe'); return true; } };
  const navigator = { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } };
  const fetch = async (u: string, i: { keepalive?: boolean }) => { calls.push(`fetch ${u}${i.keepalive ? ' keepalive' : ''}`); return {}; };
  new Function('document', 'navigator', 'window', 'fetch', SIGN_OUT)({ addEventListener: (_: string, fn: (e: unknown) => void) => submits.push(fn) },
    navigator, { PushManager: function PushManager() {} }, fetch);
  const tap = () => { const e = { target: form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; submits.forEach((f) => f(e)); return e.defaultPrevented; };
  return { tap, calls };
}
const settled = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

test('Log out goes again on a page shown again, and its device\'s off outlives the page', async () => {
  const p = signingOut();
  assert.equal(p.tap(), true);
  assert.equal(p.tap(), true, 'a second tap while it goes is held');
  await settled();
  assert.deepEqual(p.calls, ['fetch /notifications/off keepalive', 'unsubscribe', 'submit'], 'the off keeps going while the sign-out navigates');
  // The sign-out's page never came (no connection), and the browser shows this page again: Log out works again.
  assert.equal(p.tap(), true);
  await settled();
  assert.equal(p.calls.filter((c) => c === 'submit').length, 2, 'a second Log out goes');
});

test('Sign out turns this device\'s notifications off first', async () => {
  assert.doesNotThrow(() => new Function(SIGN_OUT), 'it parses alone');
  assert.match(SIGN_OUT, /f\.getAttribute\('action'\)!=='\/logout'/, 'Settings\' Log out');
  assert.match(SIGN_OUT, /pushManager\.getSubscription\(\)/, 'this device\'s subscription');
  const off = SIGN_OUT.indexOf("fetch('/notifications/off'");
  assert.ok(off > 0, 'it posts /notifications/off');
  assert.match(SIGN_OUT, /JSON\.stringify\(\{endpoint:s\.endpoint\}\)/, 'with this device\'s endpoint');
  assert.ok(off < SIGN_OUT.lastIndexOf('go()'), 'before the sign-out goes (the order itself: \'Log out goes again on a page shown again…\')');
  const { env } = await pushHunts();
  const page = await html(env, OWNER, '/settings');
  const script = /<script nonce="[^"]*">([^]*)<\/script><\/body>/.exec(page)![1]!;
  assert.ok(script.indexOf(PUSHES) < script.indexOf(SIGN_OUT), 'after PUSHES, on every page');
  assert.doesNotThrow(() => new Function(script), 'the whole script still parses');
});

// ---------------------------------------------------------------- the taste page

test('the taste page for a member: Finish turns their hunt\'s pushes on', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  raw.prepare(`UPDATE hunts SET calibrated_at = NULL WHERE id = ?`).run(MOMS);
  const before = textOf(await html(env, MOM, '/taste'));
  assert.match(before, /From then on, each of you gets a push for each new opportunity, on a phone with notifications on\./);
  assert.match(before, /Done, turn pushes on/);
  const done = await post(env, MOM, '/taste/finish', new URLSearchParams({ hunt: MOMS }).toString());
  assert.equal(done.status, 303);
  assert.match(textOf(await html(env, MOM, '/taste')), /Done, so new opportunities reach your phones\./);
  judged(raw, 'p_73', MOMS, 85, T);
  await claimOpportunities(env, T + MIN);
  const w = wire(made.devices);
  await sendDue(env, T + MIN, ROOM, w.send);
  assert.deepEqual(w.app.sort(), [DAD, MOM, OWNER].sort(), 'Mom & Dad\'s next opportunity is pushed, to each of them');
  // A hunt of one member keeps the owner's words of today, for anyone: the owner's own.
  raw.prepare(`UPDATE hunts SET calibrated_at = NULL WHERE id = ?`).run(OWNER_HUNT);
  assert.match(textOf(await html(env, OWNER, `/taste?c=${OWNER_HUNT}`)), /From then on the run sends a push to your phone for each new opportunity\./);
});
