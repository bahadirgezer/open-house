// Settings, Account:
// the owner sets his own email here, the address his sign-in codes go to; anyone else sees theirs.
// Sign out everywhere ends every sign-in of yours, on every device, this one included.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { COOKIE } from '../auth.ts';
import { signPersonSession } from '../lib/session.ts';
import { browse, seedHunt, seedPerson, session, testDb } from '../lib/testdb.ts';
import { askCode, OWNER } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'mom@example.com';
type Env = ReturnType<typeof testDb>['env'];

function seeded() {
  const made = testDb();
  seedPerson(made.raw, { id: MOM, email: MOMS, name: 'Mom' });
  seedHunt(made.raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [[MOM, true, 1]] });
  return made;
}
const emailOf = (raw: DatabaseSync, id: string) => (raw.prepare(`SELECT email FROM people WHERE id = ?`).get(id) as { email: string | null }).email;
const post = async (env: Env, person: string, path: string, fields: Record<string, string> = {}) =>
  browse(env, path, { method: 'POST', body: new URLSearchParams(fields), headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
const settings = async (env: Env, person: string) => (await browse(env, '/settings', { headers: { cookie: await session(env, person) } })).text();
/** Settings' Account group. */
const account = (html: string) => html.split('<div class="group" id="account">')[1]?.split('<div class="group">')[0] ?? '';
const TAKEN = '<p class="bad" role="alert" id="email-said">That address is taken or isn’t an address.</p>';

test('Settings has an Account group: your email, and Sign out everywhere with its line', async () => {
  const { env } = seeded();
  for (const person of [OWNER, MOM]) {
    const html = await settings(env, person);
    const group = account(html);
    assert.match(group, /^<h2>Account<\/h2>/, person);
    assert.match(group, /<form method="post" action="\/settings\/sign-out-everywhere"><button class="item out"><span class="txt">Sign out everywhere<small>Ends every sign-in of yours, on every device, this one included\.<\/small><\/span><\/button><\/form>/, person);
    const logOut = html.indexOf('<div class="group"><form method="post" action="/logout">');   // the page's own, not the rail's
    assert.ok(logOut > 0 && html.indexOf('id="account"') < logOut, 'before Log out');
  }
});

test('setting the owner\'s email saves it, normalised, and his codes go to it', async () => {
  const { env, raw } = seeded();
  assert.equal(emailOf(raw, OWNER), null, 'the migration leaves it to Settings');
  assert.match(account(await settings(env, OWNER)), /<label for="email">Your email<\/label>[^]*?<input id="email" name="email" type="email" autocomplete="email"[^>]* value="" required>/);
  const saved = await post(env, OWNER, '/settings/email', { email: '  Lena@Example.COM ', password: 'pw' });
  assert.equal(saved.status, 303);
  assert.equal(saved.headers.get('location'), '/settings');
  assert.equal(emailOf(raw, OWNER), 'lena@example.com');
  assert.match(account(await settings(env, OWNER)), /value="lena@example\.com" required>/);
  assert.equal((await post(env, OWNER, '/settings/email', { email: 'lena@example.com', password: 'pw' })).status, 303, 'his own address again');
  const asked = await askCode(env, 'lena@example.com', '203.0.113.7', Date.now());
  assert.ok(typeof asked === 'object', 'a code for it is mailed');
  assert.deepEqual({ ...asked.mail, code: '' }, { to: 'lena@example.com', code: '', hunts: [{ hunt: 'Lena&Tom', inviter: null }] });
});

test('a taken address is refused, and so is one that isn\'t an address; nothing changes', async () => {
  const { env, raw } = seeded();
  for (const typed of [MOMS, ' MOM@Example.com', 'not an address', 'mom@example', '']) {
    const res = await post(env, OWNER, '/settings/email', { email: typed, password: 'pw' });
    assert.equal(res.status, 400, typed);
    const group = account(await res.text());
    assert.ok(group.includes(TAKEN), typed);
    assert.ok(group.includes(`value="${typed}" required aria-describedby="email-said">`), `${typed}: what he typed stays`);
  }
  assert.equal(emailOf(raw, OWNER), null);
  assert.equal(emailOf(raw, MOM), MOMS);
});

test('his email asks for his password: a wrong one, or none, changes nothing and says so', async () => {
  const { env, raw } = seeded();
  for (const password of ['not it', '']) {
    const res = await post(env, OWNER, '/settings/email', { email: 'lena@example.com', password });
    assert.equal(res.status, 400, password);
    const group = account(await res.text());
    assert.ok(group.includes('That password isn’t right.'), password);
    assert.ok(group.includes('value="lena@example.com" required aria-describedby="email-said">'), 'what he typed stays');
    assert.ok(!group.includes('value="not it"'), 'the password is never drawn back');
  }
  assert.equal(emailOf(raw, OWNER), null);
});

test('only the owner changes an email here, and only his own; anyone else sees theirs', async () => {
  const { env, raw } = seeded();
  const group = account(await settings(env, MOM));
  assert.match(group, /<div class="item static"><span class="txt">Your email<small>mom@example\.com<\/small><\/span><\/div>/);
  assert.doesNotMatch(group, /action="\/settings\/email"/);
  assert.equal((await post(env, MOM, '/settings/email', { email: 'mum@example.com' })).status, 403);
  assert.equal(emailOf(raw, MOM), MOMS);
  assert.equal((await browse(env, '/settings/email', { headers: { cookie: await session(env, OWNER) } })).status, 405);
});

test('"Sign out everywhere" ends this cookie too, and the next request redirects to /login/', async () => {
  const { env } = seeded();
  const earlier = Date.now() - 60_000;
  const signedIn = async (person: string) => `${COOKIE}=${await signPersonSession(env.SESSION_SECRET, { person, signedInAt: earlier, renewedAt: earlier })}`;
  const [here, phone, his] = [await signedIn(MOM), await signedIn(MOM), await signedIn(OWNER)];
  const res = await browse(env, '/settings/sign-out-everywhere', { method: 'POST', headers: { cookie: here, 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/login/');
  assert.deepEqual(res.headers.getSetCookie(), ['house_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0', '__Host-house_hunt=; Path=/; Max-Age=0; SameSite=Lax; Secure',
    'house_all=; Path=/all; Max-Age=0; HttpOnly; Secure; SameSite=Lax', 'house_map=; Path=/all/map; Max-Age=0; SameSite=Lax; Secure'], 'this device at once, its choice of hunt and the filters it last had');
  for (const [cookie, which] of [[here, 'this cookie'], [phone, 'her other device']]) {
    const next = await browse(env, '/', { headers: { cookie } });
    assert.equal(next.status, 303, which);
    assert.equal(next.headers.get('location'), '/login/', which);
  }
  assert.equal((await browse(env, '/', { headers: { cookie: his } })).status, 200, 'his sign-ins stand');
});
