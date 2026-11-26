// Every tap answers in place, and every page comes back as it was left: Back shows the very place
// someone was at. What the server does for it: the list alone for a sort, a filter or a page chosen in
// place; the next hundred with the home beside still open; the home-screen app opened again on the screen
// it was on. What the page's one script does is checked in a browser; here, that it is there and whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedVerdicts, session, testDb } from '../lib/testdb.ts';
import { LAST_COOKIE, reopenTo } from '../lib/app.ts';
import { SITE } from '../push.ts';

const setup = async (n = 3) => {
  const made = testDb();
  await seedVerdicts(made.env, Array.from({ length: n }, (_, i) => [`p_${String(i).padStart(3, '0')}`, ['opportunity', 'maybe', 'no'][i % 3]!, 90 - (i % 50), 1000 + i] as [string, string, number, number]));
  return { ...made, cookie: await session(made.env) };
};
const opens = (raw: ReturnType<typeof testDb>['raw']) => Number((raw.prepare('SELECT COUNT(*) AS n FROM opens').get() as { n: number }).n);

test('a sort, a filter or a page chosen in place is answered with the list alone, and is remembered as the list he looks at', async () => {
  const { env, raw, cookie } = await setup();
  const res = await browse(env, '/all?sort=price_asc&p=p_001', { headers: { cookie, 'x-live': 'list' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-live'), '1', 'the answer says it is a part, as every answer his page puts in place does');
  const body = await res.text();
  assert.match(body, /^<section class="list" aria-label="All homes">/, 'the list, and nothing before it');
  assert.ok(body.trimEnd().endsWith('</section>'), 'and nothing after it');
  assert.ok(!body.includes('<nav class="tabs"') && !body.includes('class="detail') && !body.includes('<script'), 'no tab bar, no home, no script');
  assert.match(body, /class="row sel"/, 'the home open beside the list is still the one marked in it');
  const line = res.headers.getSetCookie().find((c) => c.startsWith('house_all='));
  assert.equal(decodeURIComponent(line!.split(';')[0]!.slice('house_all='.length)), 'sort=price_asc', 'the All homes tab leads to this list');
  assert.equal(opens(raw), 0, 'the home beside it was opened before; the list alone is no new open of it');
  await browse(env, '/all?sort=price_asc&p=p_001', { headers: { cookie } });
  assert.equal(opens(raw), 1, 'the page itself is an open of the home it shows');
});

test('a home opened in place is still the home alone, whatever list it is opened from', async () => {
  const { env, cookie } = await setup();
  const res = await browse(env, '/all?sort=price_asc&p=p_001', { headers: { cookie, 'x-live': '1' } });
  const body = await res.text();
  assert.match(body, /<section class="detail/, 'x-live: 1 is the home, as before');
});

test('the next and the previous hundred keep the home open beside the list', async () => {
  const { env, cookie } = await setup(105);
  const first = await (await browse(env, '/all?p=p_004', { headers: { cookie } })).text();
  const more = /<nav class="more" aria-label="Pages">([\s\S]*?)<\/nav>/.exec(first)?.[1] ?? '';
  assert.match(more, /href="\/all\?page=2&amp;p=p_004">Next 5</, 'Next keeps the home he has open');
  const second = await (await browse(env, '/all?page=2&p=p_004', { headers: { cookie, 'x-live': 'list' } })).text();
  assert.match(second, /href="\/all\?p=p_004">Previous 100</, 'and Previous');
  const plain = await (await browse(env, '/all', { headers: { cookie } })).text();
  assert.match(plain, /href="\/all\?page=2">Next 5</, 'with no home open, the plain page');
});

const launch = (cookie: string | null, more: Record<string, string> = {}) => new Request(`${SITE}/`, {
  headers: { ...(cookie === null ? {} : { cookie }), 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', ...more },
});
const last = (to: string) => `${LAST_COOKIE}=${encodeURIComponent(to)}`;

test('the home-screen app opened again goes to the screen it was on, and only to one of the site\'s own screens', () => {
  for (const to of ['/p/p_001', '/all?sort=price_asc&p=p_001', '/all?tier=no&page=2', '/address/2800/teststraat/1?from=all', '/same', '/same/12', '/same/answers',
    '/compare?a=p_1&b=p_2', '/settings', '/health', '/judges', '/guidance', '/guidance/v/5', '/guidance/s/pr_1', '/search', '/search/v/7', '/search/s/pr_2', '/taste?skip=p_1',
    '/p/p_001/map?place=area&zoom=17', '/p/p_001/rooms', '/p/p_001/rooms?room=r1', '/p/p_001/rooms#r5', '/p/p_001#ph-3', '/?p=p_001', '/?p=p_001#ph-2']) {
    assert.equal(reopenTo(launch(`a=1; ${last(to)}; b=2`)), to, to);
  }
  for (const to of ['/', '/login/', '/logout', '/api/state', '/all/count', '//evil.example/', '/\\evil.example', 'https://evil.example/', '/p/p_1<script>', '/all\r\nSet-Cookie: x=1',
    '/allx', '/p/', '/p/p_001/react', '/p/p_001/others', '/p/p_001/roomsx', '/p/p_001/rooms/x', '/same/0', '/same/answers/x', '/address/2800/teststraat', '/taste/finish', '/guidance/v/x', `/all?${'x'.repeat(1700)}`, '',
    '/?p=', '/?q=1', '/?p=p_001&x=1', '/?p=p_1<b>', '//?p=p_001']) {
    assert.equal(reopenTo(launch(last(to))), null, JSON.stringify(to.slice(0, 40)));
  }
  assert.equal(reopenTo(launch(`${LAST_COOKIE}=%E0%A4%A`)), null, 'a cookie that is not words');
  assert.equal(reopenTo(launch(null)), null, 'nothing noted: Today');
  // Only a launch: what he typed or the system opened, a whole page.
  for (const [h, v] of [['sec-fetch-site', 'same-origin'], ['sec-fetch-site', 'cross-site'], ['sec-fetch-mode', 'cors'], ['sec-fetch-dest', 'iframe']]) {
    assert.equal(reopenTo(launch(last('/p/p_001'), { [h]: v })), null, `${h}: ${v}`);
  }
  assert.equal(reopenTo(new Request(`${SITE}/`, { headers: { cookie: last('/p/p_001') } })), null, 'a browser that does not say where a request is from: Today');
});

test('Today, asked for as a launch, is the screen the app was on; asked for from the site, a link or with words in its address, Today', async () => {
  const { env, cookie } = await setup();
  const res = await browse(env, '/', { headers: { cookie: `${cookie}; ${last('/all?sort=price_asc&p=p_001')}`, 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } });
  assert.deepEqual([res.status, res.headers.get('location')], [303, '/all?sort=price_asc&p=p_001']);
  assert.match(res.headers.get('set-cookie') ?? '', new RegExp(`^${LAST_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure$`), 'and spends the cookie: one launch, one way there');
  for (const [path, site] of [['/', 'same-origin'], ['/', 'cross-site'], ['/?p=p_001', 'none']]) {
    const today = await browse(env, path, { headers: { cookie: `${cookie}; ${last('/p/p_001')}`, 'sec-fetch-site': site, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } });
    assert.equal(today.status, 200, `${path} from ${site}`);
  }
  const out = await browse(env, '/', { headers: { cookie: last('/p/p_001'), 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' } });
  assert.equal(out.status, 303);
  assert.match(out.headers.get('location')!, /^\/login\//, 'logged out: the login, as ever, never the screen');
});

test('the page\'s one script keeps the place, answers in place, and notes the screen only in the home-screen app', async () => {
  const { env, cookie } = await setup();
  const page = await (await browse(env, '/all', { headers: { cookie } })).text();
  const scripts = [...page.matchAll(/<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  assert.equal(scripts.length, 1, 'one script, by its nonce');
  const js = scripts[0]!;
  assert.doesNotThrow(() => new Function(js), 'and it is whole');
  assert.match(js, /function last\(was\)\{if\(!app\(\)\)return;/, 'the screen is noted for a launch in the app alone');
  assert.equal(js.split('house_last=').length, 2, 'in one place');
  // Only while the app is put away: a Back or a reload in the app may say Sec-Fetch-Site none, as a launch does.
  assert.equal(js.split('jar(encodeURIComponent(').length, 2, 'the address is written in one place');
  assert.match(js, /if\(document\.visibilityState==='hidden'\)jar\(encodeURIComponent\(h\)\)/, 'and only when the app is hidden');
  assert.match(js, /;if\(app\(\)\)jar\(''\);/, 'each page of the app clears it as it runs');
  assert.match(js, /else if\(app\(\)\)jar\(''\)\}\);/, 'and as it is shown again');
  assert.match(js, /if\(!e\.persisted\)return;if\(app\(\)\)jar\(''\);/, 'and as Back brings it from the cache');
  assert.match(js, /headers:\{'x-live':split\?'list':'map'\}/, 'a list\'s controls ask for the list alone, the map\'s for its own');
  assert.match(js, /document\.addEventListener\('homeback'/, 'a home come back to by Back or Forward comes back at its place');
  assert.match(js, /d\.body\.dataset\.tab!=='taste'/, 'the next home to teach it is put in place only from the taste screen itself');
  assert.match(js, /body\.set\('tap',id\)/, 'with a tap id, so sending it again is the same tap');
  // An answer in place that never comes (the network, or his tap elsewhere first, which WebKit cancels it for) leaves
  // the page as it was: the plain link then would take him from where he went. A home, a list, the next home to teach it.
  assert.equal(js.split('},lost).then(').length, 4, 'each of the three answers in place lets a lost one go');
});

test('teach it your taste: Skip and an answer, sent as his page sends them, land on the next home of the same screen', async () => {
  const { env, raw, cookie } = await setup();
  const first = await (await browse(env, '/taste', { headers: { cookie } })).text();
  const skip = /<a class="btn line" href="([^"]+)">Skip<\/a>/.exec(first)![1]!.replace(/&amp;/g, '&');
  assert.match(skip, /^\/taste\?skip=p_\d{3}$/);
  const next = await browse(env, skip, { headers: { cookie } });
  assert.equal(next.status, 200);
  assert.match(await next.text(), /<body class="[^"]*" data-tab="taste">/, 'the page his script takes the next home from says it is the taste screen');
  const form = /<form class="ans" method="post" action="(\/p\/[^"]+\/react)"([^>]*)>([\s\S]*?)<\/form>/.exec(first)!;
  assert.ok(!/data-live/.test(form[2]!), 'the form stays the plain form, which his script sends whole');
  const body = new URLSearchParams();
  for (const m of form[3]!.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) body.append(m[1]!, m[2]!.replace(/&amp;/g, '&'));
  body.set('thumb', '-1');
  body.set('tap', '1b4e28ba-2fa1-11d2-883f-0016d3cca427');
  const send = () => browse(env, form[1]!, { method: 'POST', body, redirect: 'manual', headers: { cookie, 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' } });
  const res = await send();
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location')!, /^\/taste/, 'back to the screen, for the next home');
  const again = await send();
  assert.equal(again.status, 303, 'the same tap sent again (his page fell back to the plain form) is the same answer');
  assert.equal(Number((raw.prepare(`SELECT COUNT(*) AS n FROM reactions`).get() as { n: number }).n), 1, 'kept once');
});
