// Share on every home: in the home's top bar,
// beside Mark as unread and outside what it redraws, the street, town and price and the bare link,
// which never carries a hint. The page's script shows it where the phone can share or copy. And a hint
// from another hunt: a link with a `c` that names none of your hunts draws your own
// view, and one line says so, the same words whatever `c` is.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** p_1 is Modelsesteenweg 15 in Hombeek, at € 315.000; Mom in Mom & Dad's, for herself. */
async function world(): Promise<Made> {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'opportunity', 78, T0], ['p_2', 'maybe', 55, T0]]);
  made.raw.exec(`UPDATE properties SET street = 'Modelsesteenweg', number = '15', postcode = '2811', price = 315000 WHERE id = 'p_1'`);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [OWNER, false, 2]] });
  return made;
}
const page = async (env: Env, path: string, person = OWNER, headers: Record<string, string> = {}) =>
  (await browse(env, path, { headers: { cookie: await session(env, person), ...headers } })).text();

const SHARE = '<button type="button" class="link share" aria-label="Share this home" data-share="Modelsesteenweg 15, Hombeek · € 315.000" data-url="https://house.test/p/p_1" hidden>';
const shares = (html: string) => [...html.matchAll(/<button type="button" class="link share"[^>]*>/g)].map((m) => m[0]);
const HINT = '<p class="elsewhere">This link was shared from someone else’s house hunt. You see your own.</p>';
const scriptOf = (html: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;

test('every home has Share, with the street, town and price, and the bare link', async () => {
  const { env } = await world();
  for (const [path, person] of [['/p/p_1', OWNER], ['/?p=p_1', OWNER], ['/all?p=p_1', OWNER], ['/p/p_1', MOM]] as const) {
    const html = await page(env, path, person);
    assert.deepEqual(shares(html), [SHARE], `${path}, as ${person}`);
    assert.match(html, /data-url="https:\/\/house\.test\/p\/p_1" hidden><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Share<\/button>/, 'its icon, then its word');
  }
  // Opened in place over a list, by the page's script: Share comes with the home.
  assert.deepEqual(shares(await page(env, '/?p=p_1', OWNER, { 'x-live': '1' })), [SHARE]);
});

test('Share\'s link carries no hint, even on a page opened with one', async () => {
  const { env } = await world();
  for (const q of [`?c=${OWNER_HUNT}`, '?c=h_nobody00000', '?via=push']) assert.deepEqual(shares(await page(env, `/p/p_1${q}`, MOM)), [SHARE], q);
});

test('Share is still there after Mark as unread', async () => {
  const { env } = await world();
  const html = await page(env, '/p/p_1');
  const acts = /<span class="acts" id="rd-p_1"[^>]*>[\s\S]*?<\/form><\/span>/.exec(html)![0];
  assert.ok(!acts.includes('data-share'), 'outside what Mark as unread redraws');
  const cookie = await session(env, OWNER);
  const live = await browse(env, '/p/p_1/read', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ to: 'unread', back: '/p/p_1', home: 'p_1', hunt: OWNER_HUNT }),
    headers: { cookie, 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  const parts = await live.text();
  assert.match(parts, /id="rd-p_1"/, 'its part is redrawn');
  assert.ok(!parts.includes('data-share'), 'and Share is not in it, so it stays as the script showed it');
  const plain = await browse(env, '/p/p_1/read', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ to: 'read', back: '/p/p_1', home: 'p_1', hunt: OWNER_HUNT }),
    headers: { cookie, 'sec-fetch-site': 'same-origin' } });
  assert.equal(plain.status, 303);
  assert.deepEqual(shares(await page(env, plain.headers.get('location')!)), [SHARE], 'and on the page after a plain post');
});

test('the script shares, or copies and says Link copied', async () => {
  const { env } = await world();
  const js = scriptOf(await page(env, '/p/p_1'));
  assert.match(js, /if\(!\(navigator\.share\|\|navigator\.clipboard\)\)return;/, 'shown only where the phone can share or copy');
  assert.match(js, /navigator\.share\(\{text:b\.dataset\.share,url\}\)/);
  assert.match(js, /navigator\.clipboard\.writeText\(url\)\.then\(\(\)=>document\.dispatchEvent\(new CustomEvent\('say',\{detail:'Link copied'\}\)\)/);
  assert.match(js, /new URL\(b\.dataset\.url,location\.href\)\.href/, 'the bare link, whole');
});

test('a hint for a hunt you aren\'t in draws your own view, and says so', async () => {
  const { env } = await world();
  const html = await page(env, `/p/p_1?c=${OWNER_HUNT}`, MOM);
  assert.ok(html.includes(HINT));
  assert.match(html, /<main class="main" data-hunt="h_mom0000000"/, 'her own hunt, not the one the link names');
  assert.ok(html.indexOf(HINT) > html.indexOf('<h1>Modelsesteenweg 15</h1>'), 'after the address');
});

test('the same words for an unknown and a real other hunt', async () => {
  const { env } = await world();
  for (const c of [OWNER_HUNT, 'h_nobody00000', '%3Cb%3E', '']) {
    const html = await page(env, `/p/p_1?c=${c}`, MOM);
    assert.equal(html.split(HINT).length - 1, 1, `c=${c}`);
  }
});

test('your own hunt\'s hint adds nothing', async () => {
  const { env } = await world();
  assert.ok(!(await page(env, `/p/p_1?c=${MOMS}`, MOM)).includes('class="elsewhere"'));
  assert.ok(!(await page(env, `/p/p_1?c=${OWNER_HUNT}`, OWNER)).includes('class="elsewhere"'));
  assert.ok(!(await page(env, '/p/p_1', MOM)).includes('class="elsewhere"'), 'no c, no line');
});
