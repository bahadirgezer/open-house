// The code mail: from
// the site's own address, in plain text with no link, its words exact, through Zoho Mail's
// API: the refresh token traded for an access token, then the mail. A mail that cannot go is
// false, never an error: it goes out after the reply, where nobody waits for it. Without all four
// Zoho secrets, sign-in by email isn't set up, and nothing is sent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAIL_FROM, siteName } from './lib/site-address.ts';
import { codeMailText, forgetMailToken, mailReady, sendMail } from './mail.ts';
import { testDb } from './lib/testdb.ts';

const ZOHO = { ZOHO_CLIENT_ID: 'client-id', ZOHO_CLIENT_SECRET: 'client-secret', ZOHO_REFRESH_TOKEN: 'refresh-token', ZOHO_ACCOUNT_ID: '12345' };
type Env = ReturnType<typeof testDb>['env'];
const zoho = (): Env => Object.assign(testDb().env, ZOHO);
const MAIL = { to: 'mom@example.com', subject: `123456 is your code for ${siteName()}`, body: 'Your code: 123456' };

/** Zoho, as the Worker reaches it: the token call, then the send, each answering as `answer` says. */
function zohoAt(answer: (url: string) => Response | 'throw' = () => new Response(null)) {
  forgetMailToken(); // Each test starts with no access token held.
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const f = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const a = answer(String(url));
    if (a === 'throw') throw new TypeError('network connection lost');
    if (a.status !== 200 || a.body !== null) return a;
    return String(url).startsWith('https://accounts.zoho.eu/') ? Response.json({ access_token: 'access-token', expires_in: 3600 })
      : Response.json({ status: { code: 200, description: 'success' } });
  }) as typeof fetch;
  return { calls, f };
}

test('the code mail\'s subject and words, exactly; the inviter\'s line only when someone invited them', () => {
  assert.deepEqual(codeMailText({ code: '123456', hunts: [{ hunt: 'Mom & Dad', inviter: 'Lena' }] }), {
    subject: `123456 is your code for ${siteName()}`,
    body: `Lena added you to Mom & Dad’s house hunt on ${siteName()}.\n\nYour code: 123456\n\n`
      + `It works for 15 minutes. Nobody from ${siteName()} will ever ask you for it.\nIf you didn't ask for a code, ignore this mail.`,
  });
  assert.deepEqual(codeMailText({ code: '000123', hunts: [{ hunt: 'Lena&Tom', inviter: null }] }), {
    subject: `000123 is your code for ${siteName()}`,
    body: `Your code: 000123\n\nIt works for 15 minutes. Nobody from ${siteName()} will ever ask you for it.\nIf you didn't ask for a code, ignore this mail.`,
  });
  assert.doesNotMatch(codeMailText({ code: '123456', hunts: [{ hunt: 'Mom & Dad', inviter: 'Lena' }] }).body, /http/i, 'no link');
});

test('a mail goes from house@, plain text, no receipt asked: the refresh token traded first, in the body, never in an address', async () => {
  const { calls, f } = zohoAt();
  assert.equal(await sendMail(zoho(), MAIL, f), true);
  assert.equal(calls.length, 2);
  const [token, send] = calls as [typeof calls[0], typeof calls[0]];
  assert.equal(token.url, 'https://accounts.zoho.eu/oauth/v2/token');
  assert.equal(token.init.method, 'POST');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(String(token.init.body))),
    { grant_type: 'refresh_token', refresh_token: 'refresh-token', client_id: 'client-id', client_secret: 'client-secret' });
  assert.equal(send.url, 'https://mail.zoho.eu/api/accounts/12345/messages');
  assert.equal(send.init.method, 'POST');
  assert.equal(new Headers(send.init.headers).get('authorization'), 'Zoho-oauthtoken access-token');
  assert.deepEqual(JSON.parse(String(send.init.body)),
    { fromAddress: MAIL_FROM, toAddress: 'mom@example.com', subject: MAIL.subject, content: MAIL.body, mailFormat: 'plaintext', askReceipt: 'no' });
  for (const c of calls) assert.doesNotMatch(c.url, /refresh-token|client-secret|access-token|mom@/, 'no secret and no address in a URL');
});

test('a mail that cannot go is false, never thrown', async () => {
  const cases: Array<[string, (url: string) => Response | 'throw']> = [
    ['the token call answers 500', (u) => (u.includes('accounts.zoho') ? new Response('no', { status: 500 }) : new Response(null))],
    ['the token call throws', (u) => (u.includes('accounts.zoho') ? 'throw' : new Response(null))],
    ['the token call gives no token', (u) => (u.includes('accounts.zoho') ? Response.json({ error: 'invalid_code' }) : new Response(null))],
    ['the send answers 500', (u) => (u.includes('mail.zoho') ? new Response('no', { status: 500 }) : new Response(null))],
    ['the send throws', (u) => (u.includes('mail.zoho') ? 'throw' : new Response(null))],
  ];
  for (const [why, answer] of cases) {
    const { f } = zohoAt(answer);
    assert.equal(await sendMail(zoho(), MAIL, f), false, why);
  }
});

test('sign-in by email is set up only with all four Zoho secrets; without them nothing is sent', async () => {
  assert.equal(mailReady(zoho()), true);
  for (const name of Object.keys(ZOHO)) {
    for (const value of [undefined, '', '   ']) {
      const env = zoho();
      (env as Record<string, unknown>)[name] = value;
      assert.equal(mailReady(env), false, `${name}=${JSON.stringify(value)}`);
      const { calls, f } = zohoAt();
      assert.equal(await sendMail(env, MAIL, f), false);
      assert.equal(calls.length, 0, 'Zoho is not called');
    }
  }
});

test('an access token is reused for its hour, less five minutes: Zoho takes 10 token requests in 10 minutes', async () => {
  const { calls, f } = zohoAt();
  let now = 1_000_000;
  const clock = () => now;
  for (let i = 0; i < 12; i++) assert.equal(await sendMail(zoho(), MAIL, f, clock), true);
  assert.equal(calls.filter((c) => c.url.includes('accounts.zoho')).length, 1, 'one token for twelve mails');
  now += 54 * 60_000;
  await sendMail(zoho(), MAIL, f, clock);
  assert.equal(calls.filter((c) => c.url.includes('accounts.zoho')).length, 1, 'still held at 54 minutes');
  now += 2 * 60_000;
  await sendMail(zoho(), MAIL, f, clock);
  assert.equal(calls.filter((c) => c.url.includes('accounts.zoho')).length, 2, 'a new one at 56 minutes');
});

test('a held token Zoho refuses is dropped, and the mail is sent once more with a new one', async () => {
  let refuse = true;
  const { calls, f } = zohoAt((u) => (u.includes('mail.zoho') && refuse ? ((refuse = false), new Response('{}', { status: 401 })) : new Response(null)));
  assert.equal(await sendMail(zoho(), MAIL, f), true);
  assert.deepEqual(calls.map((c) => (c.url.includes('accounts.zoho') ? 'token' : 'send')), ['token', 'send', 'token', 'send']);
  const again = zohoAt((u) => (u.includes('mail.zoho') ? new Response('{}', { status: 401 }) : new Response(null)));
  assert.equal(await sendMail(zoho(), MAIL, again.f), false, 'refused twice: not sent');
  assert.equal(again.calls.length, 4, 'and not tried a third time');
});

test('a token held for one set of secrets is not used with another', async () => {
  const { calls, f } = zohoAt();
  await sendMail(zoho(), MAIL, f);
  await sendMail(Object.assign(zoho(), { ZOHO_REFRESH_TOKEN: 'rotated-token' }), MAIL, f);
  assert.equal(calls.filter((c) => c.url.includes('accounts.zoho')).length, 2);
});

test('mails sent at once by a fresh isolate share one token request', async () => {
  const { calls, f } = zohoAt();
  const sent = await Promise.all([sendMail(zoho(), MAIL, f), sendMail(zoho(), MAIL, f), sendMail(zoho(), MAIL, f)]);
  assert.deepEqual(sent, [true, true, true]);
  assert.equal(calls.filter((c) => c.url.includes('accounts.zoho')).length, 1);
});

test('a token is never held past an hour, whatever Zoho says it lasts', async () => {
  const { calls, f } = zohoAt((u) => (u.includes('accounts.zoho') ? Response.json({ access_token: 'access-token', expires_in: 3_600_000 }) : new Response(null)));
  let now = 0;
  await sendMail(zoho(), MAIL, f, () => now);
  now = 56 * 60_000;
  await sendMail(zoho(), MAIL, f, () => now);
  assert.equal(calls.filter((c) => c.url.includes('accounts.zoho')).length, 2);
});
