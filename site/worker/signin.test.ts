// Signing in with a code from your email. Every address gets the same reply, in
// its words and its time: the mail goes out after it. The address, and where to go after, travel in a
// signed cookie for /login/ alone, never in a URL. The owner's password stays, at /login/password,
// behind the same limit on wrong tries as a code.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { codeHash, signSignin } from './lib/session.ts';
import { browse, seedHunt, seedPerson, testDb, waited } from './lib/testdb.ts';
import { forgetMailToken } from './mail.ts';
import { OWNER } from './people.ts';
import { siteName } from './lib/site-address.ts';

const MOM = 'u_mom0000000';
const MOMS = 'mom@example.com';
const MIN = 60_000;
const ZOHO = { ZOHO_CLIENT_ID: 'client-id', ZOHO_CLIENT_SECRET: 'client-secret', ZOHO_REFRESH_TOKEN: 'refresh-token', ZOHO_ACCOUNT_ID: '12345' };
const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  // On an iPhone, with Safari's version and token too: another browser all the same.
  iphoneDuckDuckGo: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15',
  // Safari's token without its version: a browser this site doesn't know.
  iphoneUnknown: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1',
};
type Env = ReturnType<typeof testDb>['env'];
type Mail = { to: string; content: string };

/** Zoho, as the Worker reaches it: every mail it took, in `sent`. */
function zoho(t: TestContext): Mail[] {
  const sent: Mail[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://accounts.zoho.eu/')) return Response.json({ access_token: 'access-token', expires_in: 3600 });
    if (u.startsWith('https://mail.zoho.eu/')) {
      const m = JSON.parse(String(init?.body)) as { toAddress: string; content: string };
      sent.push({ to: m.toAddress, content: m.content });
      return Response.json({ status: { code: 200, description: 'success' } });
    }
    throw new Error(`a test reaches nothing else: ${u}`);
  });
  return sent;
}

/** Mom, in a hunt the owner added her to, with the mail set up. */
function seeded(t: TestContext) {
  const made = testDb();
  Object.assign(made.env, ZOHO);
  seedPerson(made.raw, { id: MOM, email: MOMS, name: 'Mom' });
  seedHunt(made.raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [[MOM, true, 1]] });
  return { ...made, sent: zoho(t) };
}

/** A form, as this site's own page posts it. */
const form = (fields: Record<string, string>, headers: Record<string, string> = {}): RequestInit =>
  ({ method: 'POST', body: new URLSearchParams(fields), headers: { 'sec-fetch-site': 'same-origin', ...headers } });
/** The Cookie header a browser sends back after `res`. */
const jar = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]!).join('; ');
const signIn = (env: Env, email: string, next?: string, headers: Record<string, string> = {}) =>
  browse(env, '/login/', form({ email, ...(next ? { next } : {}) }, headers));
const codePage = async (env: Env, asked: Response, headers: Record<string, string> = {}) =>
  (await browse(env, '/login/code', { headers: { cookie: jar(asked), ...headers } })).text();
/** What a page shows: its main part, without the head and the script. */
const shown = (html: string) => /<main[^>]*>([^]*)<\/main>/.exec(html)?.[1] ?? '';
const codeIn = (m: Mail) => /Your code: (\d{6})/.exec(m.content)![1]!;
const other = (code: string) => (code === '000000' ? '000001' : '000000');

test('an invited and an uninvited address get the same reply', async (t) => {
  const { env, sent } = seeded(t);
  const a = await signIn(env, MOMS), b = await signIn(env, 'nobody@example.com');
  for (const res of [a, b]) {
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/login/code');
  }
  const page = async (res: Response) => (await codePage(env, res)).replace(/nonce="[^"]*"/, '');
  assert.equal(await page(a), (await page(b)).replace('nobody@example.com', MOMS));
  await waited();
  assert.deepEqual(sent.map((m) => m.to), [MOMS], 'the fake waitUntil ran one send, for Mom');
});

test('the right code signs in and lands on the home that was sent', async (t) => {
  const { env, sent } = seeded(t);
  assert.match(await (await browse(env, '/login/?next=%2Fp%2Fp_1')).text(), /action="\/login\/">[^]*?<input type="hidden" name="next" value="\/p\/p_1">/);
  const asked = await signIn(env, '  Mom@Example.COM ', '/p/p_1');
  assert.match(shown(await codePage(env, asked)), /<h1>Your code is on its way to <b>mom@example\.com<\/b>\.<\/h1>/, 'her address, as it is kept');
  await waited();
  const code = codeIn(sent[0]!);
  const done = await browse(env, '/login/code', form({ code: `${code.slice(0, 3)} ${code.slice(3)}` }, { cookie: jar(asked) }));
  assert.equal(done.status, 303);
  assert.equal(done.headers.get('location'), '/p/p_1');
  const [session, gone] = done.headers.getSetCookie();
  assert.match(session!, /^house_session=2\.u_mom0000000\.\d+\.\d+\.[0-9a-f]{64}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=7776000$/);
  assert.equal(gone, 'house_signin=; HttpOnly; Secure; SameSite=Lax; Path=/login/; Max-Age=0', 'the sign-in cookie is done with');
  assert.equal((await browse(env, '/', { headers: { cookie: session!.split(';')[0]! } })).status, 200, 'signed in, as Mom');
});

test('the address never appears in a URL', async (t) => {
  const { env, sent } = seeded(t);
  const seen: string[] = [];
  const keep = async (res: Response) => {
    seen.push(res.headers.get('location') ?? '');
    for (const m of (await res.text()).matchAll(/(?:action|href)="([^"]*)"/g)) seen.push(m[1]!);
  };
  await keep(await browse(env, '/login/?next=%2Fp%2Fp_1'));
  const asked = await signIn(env, MOMS, '/p/p_1');
  const cookie = jar(asked);
  await keep(asked);
  await keep(await browse(env, '/login/code', { headers: { cookie } }));
  await keep(await browse(env, '/login/again', form({}, { cookie })));
  await waited();
  const code = codeIn(sent.at(-1)!);
  await keep(await browse(env, '/login/code', form({ code: other(code) }, { cookie })));
  await keep(await browse(env, '/login/code', form({ code }, { cookie })));
  assert.ok(seen.filter((u) => u.startsWith('/login/') || u.startsWith('/p/')).length >= 8, seen.join(' '));
  for (const url of seen) assert.doesNotMatch(url, /@|%40|mom/i, url);
});

test('the owner\'s password still signs in, as the owner, behind the network limit', async (t) => {
  const { env } = seeded(t);
  const from = (ip: string, password: string) => browse(env, '/login/password?next=%2Fall', form({ password }, { 'cf-connecting-ip': ip }));
  assert.match(await (await browse(env, '/login/password?next=%2Fall')).text(), /<form class="login" method="post" action="\/login\/password\?next=%2Fall">/);
  const ok = await from('198.51.100.1', 'pw');
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/all');
  assert.match(ok.headers.get('set-cookie')!, new RegExp(String.raw`^house_session=2\.${OWNER}\.`), 'as the owner');
  // 30 wrong tries an hour from one network, passwords and codes alike: then even the right password waits.
  for (let i = 0; i < 25; i++) assert.equal((await from('203.0.113.9', 'nope')).status, 401);
  const asked = await signIn(env, 'nobody@example.com', undefined, { 'cf-connecting-ip': '203.0.113.9' });
  for (let i = 0; i < 5; i++) {
    assert.equal((await browse(env, '/login/code', form({ code: '123456' }, { cookie: jar(asked), 'cf-connecting-ip': '203.0.113.9' }))).status, 401);
  }
  const held = await from('203.0.113.9', 'pw');
  assert.equal(held.status, 429);
  assert.equal(held.headers.get('set-cookie'), null);
  assert.match(shown(await held.text()), /<p class="bad" role="alert">Too many tries\. Wait a few minutes, then try again\.<\/p>/);
  assert.equal((await from('2001:db8:1:2::1', 'pw')).status, 303, 'from another network it works');
});

test('the email page says what the link opens, and nothing of it; Safari, or the app, only on an iPhone', async (t) => {
  const { env } = seeded(t);
  const at = async (ua: string, path = '/login/?next=%2Fp%2Fp_1') => (await browse(env, path, { headers: { 'user-agent': ua } })).text();
  const safari = await at(UA.iphoneSafari);
  assert.ok(safari.includes(`<title>A home on ${siteName()}</title>`), 'the title a link card shows');
  assert.match(shown(safari), /<h1>Sign in to open the home you were sent\.<\/h1>/);
  assert.match(shown(safari), /<p class="soft">Safari doesn’t know you yet\. No password: a code by email\.<\/p>/);
  assert.match(shown(safari), /<label>Your email<input type="email" name="email" autocomplete="email"[^>]*><\/label>/);
  assert.match(shown(safari), /<button class="btn">Send me a code<\/button>/);
  assert.match(shown(safari), /<p class="soft">This browser stays signed in\.<\/p>/);
  const app = shown(await at(UA.iphoneApp));
  assert.match(app, /<p class="soft">This app doesn’t know you yet\. No password: a code by email\.<\/p>/);
  assert.match(app, /<p class="soft">This app keeps its own sign-in\.<\/p>/);
  assert.doesNotMatch(app, /Safari|This browser/);
  for (const ua of [UA.android, UA.mac, UA.iphoneChrome, UA.iphoneDuckDuckGo, UA.iphoneUnknown, '']) {
    const page = shown(await at(ua));
    assert.match(page, /<p class="soft">This browser doesn’t know you yet\. No password: a code by email\.<\/p>/, ua);
    assert.match(page, /<p class="soft">This browser stays signed in\.<\/p>/, ua);
    assert.doesNotMatch(page, /Safari|This app/, ua);
  }
  const plain = await at(UA.mac, '/login/');
  assert.match(plain, /<title>house<\/title>/);
  assert.match(shown(plain), /<h1>Sign in<\/h1>/);
  assert.doesNotMatch(shown(plain), /name="next"/);
});

test('the code page: the address shown back, the same small words for all, one field that never sends itself, and two ways out', async (t) => {
  const { env } = seeded(t);
  const asked = await signIn(env, MOMS, '/p/p_1');
  const page = shown(await codePage(env, asked, { 'user-agent': UA.iphoneSafari }));
  assert.match(page, /<h1>Your code is on its way to <b>mom@example\.com<\/b>\.<\/h1>/);
  assert.match(page, /<p class="soft">Only invited addresses get one\. No code in 5 minutes\? Look in Spam, or ask the person who sent you the link\.<\/p>/);
  assert.match(page, /<label for="code">The 6-digit code from the email<\/label><small class="soft" id="hint">Type or paste it\.<\/small>/);
  assert.match(page, /<input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" autofocus required aria-describedby="hint">/);
  assert.match(page, /<button class="btn">Open the home<\/button>/);
  assert.match(page, /<form method="post" action="\/login\/code"><input type="hidden" name="next" value="\/p\/p_1">/, 'a code posted late keeps the home');
  assert.match(page, /<form method="post" action="\/login\/again">[^]*?<button class="link">Send a new code<\/button><\/form><a href="\/login\/">Use another email<\/a>/);
  assert.doesNotMatch(page, /Copy it from the email/, 'Android alone');
  assert.match(shown(await codePage(env, asked, { 'user-agent': UA.android })), /<p class="soft">Copy it from the email and come back\. This page waits for you\.<\/p>/);
  assert.match(shown(await codePage(env, await signIn(env, 'dad@example.com'))), /<button class="btn">Sign in<\/button>/, 'no home was sent');
  assert.match(shown(await (await browse(env, '/login/', { headers: { cookie: jar(asked) } })).text()),
    /<h1>Sign in to open the home you were sent\.<\/h1>[^]*name="next" value="\/p\/p_1"/, '"Use another email" keeps the home');
});

test('a wrong code, a used or late one, and too many asks each say so, in the same words for every address', async (t) => {
  const { env, sent } = seeded(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const said = async (res: Response) => /<p class="bad" role="alert"(?: id="said")?>([^<]*)<\/p>/.exec(shown(await res.text()))?.[1];
  for (const who of [MOMS, 'nobody@example.com']) {
    const asked = await signIn(env, who, '/p/p_1');
    const post = (code: string, cookie = jar(asked)) => browse(env, '/login/code', form({ code }, { cookie }));
    await waited();
    const right = who === MOMS ? codeIn(sent.at(-1)!) : '123456';
    const wrong = await post(other(right));
    assert.equal(wrong.status, 401, who);
    assert.equal(await said(wrong), 'That code isn’t right. Check the newest mail.', who);
    if (who === MOMS) {
      assert.equal((await post(right)).status, 303);
      const again = await post(right);
      assert.equal(again.status, 401);
      assert.equal(await said(again), 'That code has run out. Send a new code.', 'used');
    }
    t.mock.timers.tick(15 * MIN + 1);
    // Late, the browser has dropped the cookie; the form still says where the link went.
    const late = await browse(env, '/login/code', form({ code: right, next: '/p/p_1' }));
    assert.equal(late.status, 401, who);
    const page = shown(await late.text());
    assert.match(page, /<p class="bad" role="alert" id="said">That code has run out\. Send a new code\.<\/p>/, `${who}: late`);
    assert.match(page, /<h1>Sign in to open the home you were sent\.<\/h1>[^]*name="next" value="\/p\/p_1"/, 'the email page again, for the same home');
  }
  // Three codes in 15 minutes an address: the fourth ask waits, for an address held or not.
  for (const who of ['dad@example.com', MOMS]) {
    const asked = await signIn(env, who);
    for (let i = 0; i < 2; i++) assert.equal((await browse(env, '/login/again', form({}, { cookie: jar(asked) }))).headers.get('location'), '/login/code');
    const waits = await browse(env, '/login/again', form({}, { cookie: jar(asked) }));
    assert.equal(waits.headers.get('location'), '/login/code', 'a GET after the POST, as always');
    assert.match(shown(await codePage(env, waits)), /<h1>Too many tries\. Wait a few minutes, then send a new code\.<\/h1>/, who);
  }
});

test('"Send a new code" tapped twice, quickly: only the newest code works, each ask counts, and no error page', async (t) => {
  const { env, raw, sent } = seeded(t);
  const asked = await signIn(env, MOMS);
  const cookie = jar(asked);
  const both = await Promise.all([browse(env, '/login/again', form({}, { cookie })), browse(env, '/login/again', form({}, { cookie }))]);
  assert.deepEqual(both.map((r) => [r.status, r.headers.get('location')]), [[303, '/login/code'], [303, '/login/code']]);
  await waited();
  assert.equal(sent.length, 3);
  assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM limits WHERE key = ?`).get(`code:addr:${MOMS}`) as { n: number }).n, 3, 'each ask counted');
  const kept = (raw.prepare(`SELECT hash FROM codes WHERE email = ?`).get(MOMS) as { hash: string }).hash;
  const codes = sent.map(codeIn);
  // Which of the three is kept depends on which ask wrote last: the one whose keyed hash is stored.
  const hashes = await Promise.all(codes.map((c) => codeHash(env.SESSION_SECRET, MOMS, c)));
  const newest = codes[hashes.indexOf(kept)]!;
  assert.ok(newest, 'one of the mailed codes is the one kept');
  for (const old of codes.filter((c) => c !== newest)) {
    const res = await browse(env, '/login/code', form({ code: old }, { cookie }));
    assert.equal(res.status, 401, 'an older code is over');
  }
  assert.equal((await browse(env, '/login/code', form({ code: newest }, { cookie }))).headers.get('location'), '/');
});

test('without the mail\'s secrets, sign-in by email isn\'t set up: nothing is asked or sent, and the password still works', async (t) => {
  const { env, raw, sent } = seeded(t);
  for (const name of Object.keys(ZOHO)) delete (env as Record<string, unknown>)[name];
  const asked = await signIn(env, MOMS);
  assert.equal(asked.status, 200, 'an address typed on a page from before: the password form');
  assert.deepEqual(asked.headers.getSetCookie(), []);
  assert.equal((await browse(env, '/login/code')).headers.get('location'), '/login/', 'and the code page leads to it');
  await waited();
  assert.equal(sent.length, 0);
  assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM codes`).get() as { n: number }).n, 0);
  assert.equal((await browse(env, '/login/password', form({ password: 'pw' }))).status, 303);
});

test('without the mail\'s secrets the sign-in page is the owner\'s password form, and leads where the link went', async (t) => {
  const { env } = seeded(t);
  const mailed = shown(await (await browse(env, '/login/?next=%2Fall')).text());
  assert.match(mailed, /name="email"/);
  assert.doesNotMatch(mailed, /password"/, 'with mail set up: the email page, as ever');
  for (const name of Object.keys(ZOHO)) delete (env as Record<string, unknown>)[name];
  assert.equal((await browse(env, '/all')).headers.get('location'), '/login/?next=%2Fall');
  const page = await browse(env, '/login/?next=%2Fall');
  assert.equal(page.status, 200);
  const html = shown(await page.text());
  assert.match(html, /<form class="login" method="post" action="\/login\/password\?next=%2Fall">/);
  assert.doesNotMatch(html, /email/i, 'no word of a mail nobody can get');
  assert.equal(html, shown(await (await browse(env, '/login/password?next=%2Fall')).text()), 'the same form as at /login/password');
  const done = await browse(env, '/login/password?next=%2Fall', form({ password: 'pw' }));
  assert.deepEqual([done.status, done.headers.get('location')], [303, '/all']);
  // Without a session a home's link draws the sign-in page itself (previewPage).
  const home = shown(await (await browse(env, '/p/p_1')).text());
  assert.match(home, /<form class="login" method="post" action="\/login\/password\?next=%2Fp%2Fp_1">/);
  assert.doesNotMatch(home, /name="email"/);
});

test('without mail the pages a stale form or a lost cookie leads to are the password form too', async (t) => {
  const { env } = seeded(t);
  for (const name of Object.keys(ZOHO)) delete (env as Record<string, unknown>)[name];
  const tries: Array<[string, RequestInit]> = [['/login/', form({ email: '  ', next: '/p/p_1' })], ['/login/', form({ email: MOMS, next: '/p/p_1' })], ['/login/code', form({ code: '123456', next: '/p/p_1' })], ['/login/again', form({ next: '/p/p_1' })]];
  for (const [path, init] of tries) {
    const res = await browse(env, path, init);
    const html = shown(await res.text());
    assert.equal(res.status, 200, path);
    assert.match(html, /action="\/login\/password\?next=%2Fp%2Fp_1"/, path);
    assert.doesNotMatch(html, /name="email"/, path);
  }
});

test('mail half set up is said once in the log, by the names of what is missing and no value; none set, or all, says nothing', async (t) => {
  const { env } = seeded(t);
  const said = t.mock.method(console, 'error', () => {});
  await browse(env, '/login/');
  assert.equal(said.mock.callCount(), 0, 'all four');
  Object.assign(env, { ZOHO_REFRESH_TOKEN: ' ' });
  delete (env as Record<string, unknown>).ZOHO_ACCOUNT_ID;
  await browse(env, '/login/');
  await browse(env, '/p/p_1');
  assert.deepEqual(said.mock.calls.map((c) => c.arguments), [[{ message: 'sign-in by email is half set up: nobody can get a code', missing: ['ZOHO_REFRESH_TOKEN', 'ZOHO_ACCOUNT_ID'] }]]);
  for (const name of Object.keys(ZOHO)) delete (env as Record<string, unknown>)[name];
  await browse(env, '/login/');
  assert.equal(said.mock.callCount(), 1, 'none: a site without mail');
});

test('the sign-in cookie is HttpOnly, Secure and Lax, for /login/ alone, for 15 minutes; one forged, or older, starts again', async (t) => {
  const { env } = seeded(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const asked = await signIn(env, MOMS, '/p/p_1');
  const set = asked.headers.getSetCookie();
  assert.equal(set.length, 1);
  assert.match(set[0]!, /^house_signin=[A-Za-z0-9_-]+\.[0-9a-f]{64}; HttpOnly; Secure; SameSite=Lax; Path=\/login\/; Max-Age=900$/);
  const value = jar(asked).slice('house_signin='.length);
  const forged = `house_signin=${value.replace(/^./, (c) => (c === 'A' ? 'B' : 'A'))}`;
  const otherKey = `house_signin=${await signSignin('another-secret', { email: 'dad@example.com', next: '/', wait: false, at: Date.now() })}`;
  for (const cookie of [forged, otherKey, '', 'house_signin=nonsense']) {
    assert.equal((await browse(env, '/login/code', { headers: { cookie } })).headers.get('location'), '/login/', cookie);
  }
  t.mock.timers.tick(15 * MIN + 1);
  assert.equal((await browse(env, '/login/code', { headers: { cookie: jar(asked) } })).headers.get('location'), '/login/', 'older than 15 minutes');
  assert.equal((await browse(env, '/login/', form({ email: MOMS }, { 'sec-fetch-site': 'cross-site' }))).status, 403, 'a post from another site');
  assert.equal((await browse(env, '/login/again')).status, 405);
  const blank = await browse(env, '/login/', form({ email: '   ', next: '/p/p_1' }));
  assert.equal(blank.status, 400, 'nothing typed: the page again');
  assert.match(shown(await blank.text()), /name="next" value="\/p\/p_1"/);
});

test('where to go after is a path on this site, short enough to keep, or Today', async (t) => {
  const { env } = seeded(t);
  // A browser drops a tab or a line break from an address, so "/\t/evil.example/" is "//evil.example/".
  const away = ['//evil.example/', 'https://evil.example/', '/\\evil.example', 'p/p_1', `/p/${'x'.repeat(1000)}`,
    '/\t/evil.example/', '/\n/evil.example/', '/p/p_1\r\nx', '/p/é', '/ /evil.example/'];
  for (const [i, next] of away.entries()) {
    assert.doesNotMatch(shown(await (await browse(env, `/login/?next=${encodeURIComponent(next)}`)).text()), /name="next"/, next);
    const asked = await signIn(env, `n${i}@example.com`, next);
    const back = shown(await (await browse(env, '/login/', { headers: { cookie: jar(asked) } })).text());
    assert.match(back, /<h1>Sign in<\/h1>/, next);
    assert.doesNotMatch(back, /name="next"/, `${next}: Today`);
  }
});

test('after the right code, or the password, a next with a tab, a line break or a letter beyond ASCII lands on Today', async (t) => {
  const { env, sent } = seeded(t);
  const nexts = ['/\t/evil.example/', '/\t\\evil.example/', '/p/p_1\r\nx'];
  for (const next of nexts) {
    const asked = await signIn(env, MOMS, next);
    await waited();
    const done = await browse(env, '/login/code', form({ code: codeIn(sent.at(-1)!) }, { cookie: jar(asked) }));
    assert.equal(done.status, 303, JSON.stringify(next));
    assert.equal(done.headers.get('location'), '/', JSON.stringify(next));
  }
  for (const next of [...nexts, '/\n/evil.example/', '/p/é']) {
    const done = await browse(env, `/login/password?next=${encodeURIComponent(next)}`, form({ password: 'pw' }));
    assert.equal(done.status, 303, JSON.stringify(next));
    assert.equal(done.headers.get('location'), '/', JSON.stringify(next));
  }
});

test('the mail goes out after the reply: a slow mail never holds it up', { timeout: 5_000 }, async (t) => {
  const made = testDb();
  Object.assign(made.env, ZOHO);
  seedPerson(made.raw, { id: MOM, email: MOMS, name: 'Mom' });
  seedHunt(made.raw, { id: 'h_mom0000000', name: 'Mom & Dad', members: [[MOM, true, 1]] });
  forgetMailToken(); // The token call comes first, as for the first mail an isolate sends.
  let open!: () => void;
  const zohoAnswers = new Promise<void>((r) => { open = r; });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    calls.push(String(url));
    await zohoAnswers;
    return String(url).startsWith('https://accounts.zoho.eu/') ? Response.json({ access_token: 'access-token' }) : Response.json({ status: { code: 200 } });
  });
  const res = await signIn(made.env, MOMS);
  assert.equal(res.status, 303, 'the reply, while Zoho has not answered');
  assert.ok(!calls.some((u) => u.startsWith('https://mail.zoho.eu/')), 'nothing sent yet');
  open();
  await waited();
  assert.equal(calls.filter((u) => u.startsWith('https://mail.zoho.eu/')).length, 1, 'then the mail');
});
