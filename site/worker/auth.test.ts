import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COOKIE, RENEW_AFTER, SIGNED_IN_FOR, sessionCookie, signedIn, signOutEverywhere } from './auth.ts';
import { readPersonSession, signPersonSession, signSession } from './lib/session.ts';
import { browse, GATE, seedHunt, seedPerson, session, T0, testDb } from './lib/testdb.ts';
import { OWNER } from './people.ts';

/** A request carrying the cookie a Set-Cookie header sets. */
const req = (setCookie: string) => new Request('https://house.test/', { headers: { cookie: setCookie.split(';')[0]! } });
const DAY = 86_400_000;

test('every response is private', async () => {
  const { env } = testDb();
  for (const path of ['/', '/login/', '/robots.txt', '/api/state?kind=meta', '/nope']) {
    const res = await browse(env, path);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', path);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer', path);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
  }
  assert.equal(await (await browse(env, '/robots.txt')).text(), 'User-agent: *\nDisallow: /\n');
});

test('without a session every page goes to the login, and says nothing else', async () => {
  const { env } = testDb();
  Object.assign(env, { ZOHO_CLIENT_ID: 'a', ZOHO_CLIENT_SECRET: 'b', ZOHO_REFRESH_TOKEN: 'c', ZOHO_ACCOUNT_ID: '1' });   // mail set up, as live: without it the page is the password's (signin.test.ts)
  // The home-screen app's manifest and icons are the only exception: pages/polish.test.ts.
  for (const path of ['/', '/p/p_1/map', '/all', '/health', '/judges', '/nope', '/manifest.json', '/icon.png']) {
    const res = await browse(env, path);
    assert.equal(res.status, 303, path);
    assert.ok(res.headers.get('location')!.startsWith('/login/'), path);
  }
  // A home's bare link is the sign-in page itself, which a link preview reads (previews.test.ts):
  // for an id that names no home, the plain page, saying nothing else.
  const bare = await browse(env, '/p/p_1');
  assert.equal(bare.status, 200);
  const html = await bare.text();
  assert.match(html, /<h1>Sign in to open the home you were sent\.<\/h1>[^]*<input type="hidden" name="next" value="\/p\/p_1">/);
  assert.doesNotMatch(html, /og:/);
});

test('the right password gives a session, the wrong one does not', async () => {
  const { env } = testDb();
  const form = (password: string) => browse(env, '/login/password', { method: 'POST', body: new URLSearchParams({ password }) });
  const bad = await form('nope');
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get('set-cookie'), null);
  const ok = await form('pw');
  assert.equal(ok.status, 303);
  assert.match(ok.headers.getSetCookie()[0]!, new RegExp(String.raw`^house_session=2\.${OWNER}\.\d+\.\d+\.[0-9a-f]{64}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=7776000$`),
    'the password signs in as the owner');
  const cookie = ok.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await browse(env, '/', { headers: { cookie } })).status, 200);
});

test('the wrong key in the wrong door is refused', async () => {
  const { env } = testDb();
  const cookie = await session(env);
  assert.equal((await browse(env, '/api/state?kind=meta', { headers: { cookie } })).status, 401);
  assert.equal((await browse(env, '/', { headers: { authorization: 'Bearer tok' } })).status, 303);
  const expired = `house_session=${await signSession('sess', Date.now() - 1)}`;
  assert.equal((await browse(env, '/', { headers: { cookie: expired } })).status, 303);
  const forged = `house_session=${await signSession('other-secret', Date.now() + 60_000)}`;
  assert.equal((await browse(env, '/', { headers: { cookie: forged } })).status, 303);
});

test('logout clears the cookie', async () => {
  const { env } = testDb();
  const res = await browse(env, '/logout', { method: 'POST', headers: { cookie: await session(env) } });
  const [ended, hunt] = res.headers.getSetCookie();
  assert.match(ended!, /^house_session=; .*Max-Age=0$/);
  assert.equal(hunt, '__Host-house_hunt=; Path=/; Max-Age=0; SameSite=Lax; Secure', 'and this browser\'s choice of hunt');
});

// ---------------------------------------------------------------- a person's sign-in

test('a v2 cookie signs in its person, renewed at most once a day, keeping when they signed in', async () => {
  const { env } = testDb();
  const c = await sessionCookie(env, OWNER, T0, T0);
  assert.match(c, new RegExp(String.raw`^house_session=2\.${OWNER}\.\d+\.\d+\.[0-9a-f]{64}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=7776000$`));
  const soon = await signedIn(req(c), env, T0 + 3_600_000);
  assert.equal(soon!.who.person.id, OWNER);
  assert.equal(soon!.renew, null, 'not renewed within the day');
  const later = await signedIn(req(c), env, T0 + RENEW_AFTER + 1);
  assert.ok(later!.renew, 'renewed after a day');
  const token = later!.renew!.split(';')[0]!.slice(`${COOKIE}=`.length);
  assert.deepEqual(await readPersonSession(env.SESSION_SECRET, token, T0 + RENEW_AFTER + 1),
    { person: OWNER, signedInAt: T0, renewedAt: T0 + RENEW_AFTER + 1 });
});

test('a cookie unused for 90 days is refused; one used within them lasts', async () => {
  const { env } = testDb();
  const c = await sessionCookie(env, OWNER, T0, T0);
  assert.ok(await signedIn(req(c), env, T0 + SIGNED_IN_FOR - 1));
  assert.equal(await signedIn(req(c), env, T0 + SIGNED_IN_FOR + 1), null);
  const renewed = await sessionCookie(env, OWNER, T0, T0 + 80 * DAY);
  assert.ok(await signedIn(req(renewed), env, T0 + 160 * DAY), '90 days from last use, not from signing in');
});

test('sign out everywhere ends the cookies signed in before it, and only those', async () => {
  const { env } = testDb();
  const c = await sessionCookie(env, OWNER, T0, T0);
  await signOutEverywhere(env, OWNER, T0 + 5);
  assert.equal(await signedIn(req(c), env, T0 + 10), null);
  const renewed = await sessionCookie(env, OWNER, T0, T0 + 8);
  assert.equal(await signedIn(req(renewed), env, T0 + 10), null, 'renewing never dodges it: the sign-in time is kept');
  assert.ok(await signedIn(req(await sessionCookie(env, OWNER, T0 + 6, T0 + 6)), env, T0 + 10), 'a sign-in after it works');
  await signOutEverywhere(env, OWNER, T0 + 1);
  assert.equal(await signedIn(req(c), env, T0 + 10), null, 'an earlier time never brings a sign-out back');
});

test('a removed person is signed out at once, and so is one taken out of every hunt', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [['u_mom0000000', true, 1]] });
  const c = await sessionCookie(env, 'u_mom0000000', T0, T0);
  assert.equal((await signedIn(req(c), env, T0 + 1))!.who.person.id, 'u_mom0000000');
  raw.prepare(`UPDATE members SET removed_at = ? WHERE person_id = 'u_mom0000000'`).run(T0 + 2);
  assert.equal(await signedIn(req(c), env, T0 + 3), null);
  raw.prepare(`UPDATE members SET removed_at = NULL WHERE person_id = 'u_mom0000000'`).run();
  raw.prepare(`UPDATE people SET removed_at = ? WHERE id = 'u_mom0000000'`).run(T0 + 4);
  assert.equal(await signedIn(req(c), env, T0 + 5), null);
});

test('a cookie whose person or times were changed, or that another secret signed, is refused', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [['u_mom0000000', true, 1]] });
  const token = (await sessionCookie(env, 'u_mom0000000', T0, T0)).split(';')[0]!.slice(`${COOKIE}=`.length);
  const [v, person, at, renewed, sig] = token.split('.') as [string, string, string, string, string];
  const as = (t: string) => signedIn(req(`${COOKIE}=${t}`), env, T0 + 1);
  assert.ok(await as(token));
  assert.equal(await as([v, OWNER, at, renewed, sig].join('.')), null, 'another person');
  assert.equal(await as([v, person, String(T0 + 9), renewed, sig].join('.')), null, 'another sign-in time');
  assert.equal(await as([v, person, at, String(T0 + 9), sig].join('.')), null, 'another renewal');
  assert.equal(await as(await signPersonSession('other-secret', { person, signedInAt: T0, renewedAt: T0 })), null, 'another secret');
  for (const t of ['2.', `2.${person}.${at}.${renewed}`, `2.${person}.x.y.${sig}`, `2.u_a.b.${at}.${renewed}.${sig}`, `3.${person}.${at}.${renewed}.${sig}`]) {
    assert.equal(await as(t), null, t);
  }
});

test('a v1 cookie opens the site as the owner until it expires, renewed as v2 on first use', async () => {
  const { env } = testDb();
  const v1 = `${COOKIE}=${await signSession(env.SESSION_SECRET, T0 + 30 * DAY)}`;
  const s = await signedIn(req(v1), env, T0);
  assert.equal(s!.who.person.id, OWNER);
  assert.match(s!.renew!, new RegExp(String.raw`^house_session=2\.${OWNER}\.`));
  assert.equal(await signedIn(req(v1), env, T0 + 30 * DAY + 1), null, 'past its own expiry');
});

test('a page opened with a v1 cookie is drawn, and comes back with the v2 cookie; logging out renews nothing', async () => {
  const { env } = testDb();
  const v1 = `${COOKIE}=${await signSession(env.SESSION_SECRET, Date.now() + 60_000)}`;
  const res = await browse(env, '/', { headers: { cookie: v1 } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie') ?? '', new RegExp(String.raw`house_session=2\.${OWNER}\.`));
  const out = await browse(env, '/logout', { method: 'POST', headers: { cookie: v1 } });
  assert.deepEqual(out.headers.getSetCookie(), ['house_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0', '__Host-house_hunt=; Path=/; Max-Age=0; SameSite=Lax; Secure',
    'house_all=; Path=/all; Max-Age=0; HttpOnly; Secure; SameSite=Lax', 'house_map=; Path=/all/map; Max-Age=0; SameSite=Lax; Secure']);
});

test('a page signed in as someone draws for them', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: 'u_mom0000000', email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [['u_mom0000000', true, 1]] });
  assert.equal((await browse(env, '/', { headers: { cookie: await session(env, 'u_mom0000000') } })).status, 200);
  raw.prepare(`UPDATE people SET removed_at = 1 WHERE id = 'u_mom0000000'`).run();
  const gone = await browse(env, '/', { headers: { cookie: await session(env, 'u_mom0000000') } });
  assert.equal(gone.status, 303);
  assert.ok(gone.headers.get('location')!.startsWith('/login/'));
});

test('a page signed in costs the one call that reads who is signed in, before its own: a page that is not there, that one alone', async () => {
  const made = testDb();
  const cookie = await session(made.env);
  made.calls();
  assert.equal((await browse(made.env, '/nope', { headers: { cookie } })).status, 404);
  assert.equal(made.calls(), GATE);
});
