// What of the site's own set-up stands in the way, on Health: said there because nothing else would say it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OWNER } from '../people.ts';
import { browse, seedHunt, seedPerson, session, testDb } from '../lib/testdb.ts';
import { siteKey, testDevice } from '../lib/testpush.ts';

type Made = ReturnType<typeof testDb>;
/** Health's set-up table, empty when the page has none. */
async function setUp({ env }: Made): Promise<string> {
  const res = await browse(env, '/health', { headers: { cookie: await session(env) } });
  assert.equal(res.status, 200);
  return /<h2>Set-up<\/h2>([^]*?)<\/section>/.exec(await res.text())?.[1] ?? '';
}
const MAIL = { ZOHO_CLIENT_ID: 'id-value', ZOHO_CLIENT_SECRET: 'secret-value', ZOHO_REFRESH_TOKEN: 'token-value', ZOHO_ACCOUNT_ID: 'account-value' };

test('mail half set up stands on Health, by the names of what is missing; none set, or all, says nothing', async () => {
  const made = testDb();
  assert.equal(await setUp(made), '', 'none');
  Object.assign(made.env, MAIL);
  assert.equal(await setUp(made), '', 'all four');
  Object.assign(made.env, { ZOHO_CLIENT_SECRET: '' });
  const said = await setUp(made);
  assert.match(said, /Sign-in by email[^]*ZOHO_CLIENT_SECRET is missing or empty/);
  assert.doesNotMatch(said, /-value/);
});

test('no way to the owner is said on Health, before a first run too: no topic, and no device that showed a test', async () => {
  const made = testDb();
  const env = made.env as { NTFY_TOPIC?: string; VAPID_KEY?: string };
  assert.equal(await setUp(made), '', 'ntfy is set');
  delete env.NTFY_TOPIC;
  assert.match(await setUp(made), /No phone is set up: nothing can be pushed\.[^]*VAPID_KEY/, 'nor a key: what is missing');
  env.VAPID_KEY = (await siteKey()).secret;
  assert.match(await setUp(made), /No phone is set up: nothing can be pushed\.[^]*Settings, Notifications/);
  const d = await testDevice('https://web.push.apple.com/one'), now = Date.now();
  made.raw.prepare(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at) VALUES (?, ?, ?, 'iPhone', ?)`).run(d.endpoint, d.p256dh, d.auth, now);
  assert.match(await setUp(made), /Your phone has not shown its test yet: nothing can be pushed\.[^]*Send it again/, 'its test was not seen yet');
  made.raw.exec(`UPDATE subscriptions SET proven_at = ${now}`);
  assert.equal(await setUp(made), '', 'one that showed a test');
  made.raw.exec(`UPDATE subscriptions SET gone_at = ${now}`);
  assert.match(await setUp(made), /No phone is set up/, 'one that is gone');
  made.raw.exec(`UPDATE subscriptions SET gone_at = NULL, at = ${now - 60_000}`);
  made.raw.prepare(`UPDATE people SET signed_out_before = ? WHERE id = ?`).run(now - 30_000, OWNER);
  assert.match(await setUp(made), /No phone is set up/, 'one kept before the last sign-out everywhere is told nothing');
});

test('with a phone of someone else in a hunt, only what does not reach the owner is said', async () => {
  const made = testDb();
  const env = made.env as { NTFY_TOPIC?: string; VAPID_KEY?: string };
  delete env.NTFY_TOPIC;
  const mom = 'u_mom0000000', d = await testDevice('https://web.push.apple.com/mom'), now = Date.now();
  seedPerson(made.raw, { id: mom, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: 'h_mom0000000', name: 'Mom', members: [[mom, true, 1], [OWNER, false, 2]] });
  made.raw.prepare(`INSERT INTO subscriptions (endpoint, p256dh, auth, label, at, proven_at, person_id) VALUES (?, ?, ?, 'iPhone', ?, ?, ?)`).run(d.endpoint, d.p256dh, d.auth, now, now, mom);
  assert.match(await setUp(made), /nothing can be pushed/, 'no key: nobody gets any');
  env.VAPID_KEY = (await siteKey()).secret;
  const said = await setUp(made);
  assert.match(said, /No phone of yours is set up: nothing can be pushed to you\./);
  assert.match(said, /Someone else’s phone still gets the homes of their house hunts/);
  made.raw.exec(`UPDATE members SET pushes_on = 0 WHERE person_id = '${mom}'`);
  assert.match(await setUp(made), /No phone is set up: nothing can be pushed\./, 'their pushes are off');
});
