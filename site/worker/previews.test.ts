// What a home's link shows anyone holding it: the bare /p/<id> with no session is the sign-in page a link opens, with the home's photo,
// street, town and price in its head for a link preview, and nothing of any hunt. One statement of
// `properties` reads it, 30 an hour from each network; past that, and for an id that names no home,
// the plain page. Any path under it, or any other way, is today's way to sign in.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { browse, INPUT, seedHunt, seedPerson, seedVerdicts, T0, testDb, waited } from './lib/testdb.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { addNote, addReaction } from './store.ts';
import { shareText } from './previews.ts';
import { siteName } from './lib/site-address.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
const PHOTO = 'https://img.test/p_1.jpg';
const ZOHO = { ZOHO_CLIENT_ID: 'client-id', ZOHO_CLIENT_SECRET: 'client-secret', ZOHO_REFRESH_TOKEN: 'refresh-token', ZOHO_ACCOUNT_ID: '12345' };
type Made = ReturnType<typeof testDb>;

/** p_1, Modelsesteenweg 15 in Hombeek at € 315.000, judged in his hunt and in Mom & Dad's, and
 *  answered and noted in both; p_2, merged into p_1. */
async function world(): Promise<Made> {
  const made = testDb();
  Object.assign(made.env, ZOHO);   // mail set up, as live
  await seedVerdicts(made.env, [['p_1', 'opportunity', 78, T0], ['p_2', 'maybe', 55, T0]]);
  made.raw.exec(`UPDATE properties SET street = 'Modelsesteenweg', number = '15', postcode = '2811', price = 315000, main_photo = '${PHOTO}' WHERE id = 'p_1'`);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [OWNER, false, 2]] });
  made.raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, current)
                    VALUES ('p_1:r_1:final:moms', ?, 'p_1', 'r_1', ?, 'final', 'maybe', 61, 'seeded', ?, 'jv', 'test', 1)`).run(MOMS, T0, INPUT.hash);
  for (const [person, hunt, note] of [[OWNER, OWNER_HUNT, 'The roof needs work'], [MOM, MOMS, 'Close to the bakery']] as const) {
    assert.equal(await addReaction(made.env, { person, hunt }, 'p_1', 1, null, null, Date.now() - 60_000, null, '/p/p_1', { shortlist: true }), true);
    assert.equal(await addNote(made.env, { person, hunt }, 'p_1', note, Date.now() - 30_000), true);
  }
  return made;
}

/** A request with no session, from a network. */
const anon = (made: Made, path: string, init: RequestInit & { ip?: string } = {}) =>
  browse(made.env, path, { redirect: 'manual', ...init, headers: { 'cf-connecting-ip': init.ip ?? '198.51.100.7', ...(init.headers as Record<string, string> | undefined) } });
/** The link preview's tags in a page's head. */
const tags = (html: string) => Object.fromEntries([...html.matchAll(/<meta property="(og:[a-z]+)" content="([^"]*)">/g)].map((m) => [m[1]!, m[2]!.replace(/&amp;/g, '&')]));
/** What a page says, without its styles and script. */
const said = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script[^>]*>[\s\S]*?<\/script>/g, '');
const TAGS = { 'og:title': 'Modelsesteenweg 15, Hombeek · € 315.000', 'og:image': PHOTO, 'og:url': 'https://house.test/p/p_1', 'og:type': 'website' };

test('shareText: the street, the town and the price', () => {
  assert.equal(shareText({ street: 'Modelsesteenweg', number: '15', postcode: '2811', price: 315000 }), 'Modelsesteenweg 15, Hombeek · € 315.000');
  assert.equal(shareText({ street: null, postcode: '2811', price: 315000 }), 'Hombeek · € 315.000');
  assert.equal(shareText({ street: 'Modelsesteenweg', number: '15', postcode: '2811', price: null }), 'Modelsesteenweg 15, Hombeek');
});

test('someone not signed in gets the sign-in page with the home\'s photo, street, town and price', async () => {
  const made = await world();
  const res = await anon(made, '/p/p_1');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.deepEqual(tags(html), TAGS);
  assert.ok(html.includes(`<title>A home on ${siteName()}</title>`));
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/, 'noindex stays');
  assert.match(html, /<h1>Sign in to open the home you were sent\.<\/h1>/);
  assert.match(html, /action="\/login\/">[^]*?<input type="hidden" name="next" value="\/p\/p_1">/, 'next kept');
});

test('the preview carries nothing of any hunt', async () => {
  const made = await world();
  const html = said(await (await anon(made, '/p/p_1')).text());
  for (const word of ['Opportunity', '78', 'Maybe', '61', 'Mom', 'Worth a visit', OWNER_HUNT, MOMS, 'Mom &amp; Dad', 'roof', 'bakery', OWNER]) {
    assert.ok(!html.includes(word), `nothing of a hunt: ${word}`);
  }
});

test('a home merged away previews the home it became', async () => {
  const made = await world();
  made.raw.exec(`UPDATE properties SET merged_into = 'p_1' WHERE id = 'p_2'`);
  const html = await (await anon(made, '/p/p_2')).text();
  assert.deepEqual(tags(html), TAGS);
  assert.match(html, /<input type="hidden" name="next" value="\/p\/p_2">/, 'signing in goes where the link went, which leads on to it');
});

test('an id that names nothing gets the plain sign-in page', async () => {
  const made = await world();
  const res = await anon(made, '/p/p_nothing');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.deepEqual(tags(html), {});
  assert.match(html, /<h1>Sign in to open the home you were sent\.<\/h1>[^]*<input type="hidden" name="next" value="\/p\/p_nothing">/);
});

test('only the bare /p/<id> previews', async () => {
  const made = await world();
  for (const path of ['/p/p_1/map', '/p/p_1/others', '/p/p_1/', '/', '/all?p=p_1']) {
    const res = await anon(made, path);
    assert.equal(res.status, 303, path);
    assert.match(res.headers.get('location') ?? '', /^\/login\//, path);
  }
  const post = await anon(made, '/p/p_1/react', { method: 'POST', body: new URLSearchParams({ thumb: '1' }), headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal(post.status, 303);
  assert.equal(post.headers.get('location'), '/login/');
  const posted = await anon(made, '/p/p_1', { method: 'POST', body: new URLSearchParams({}), headers: { 'sec-fetch-site': 'same-origin' } });
  assert.equal(posted.status, 303, 'a post to the bare link is no preview');
});

test('any query leaves the preview\'s tags unchanged', async () => {
  const made = await world();
  for (const q of ['?c=h_mom0000000', '?c=nonsense&via=push', '?utm_source=whatsapp']) {
    const html = await (await anon(made, `/p/p_1${q}`)).text();
    assert.deepEqual(tags(html), TAGS, q);
    assert.ok(html.includes(`<input type="hidden" name="next" value="/p/p_1${q.replace(/&/g, '&amp;')}">`), `${q}: next as loginUrl keeps it`);
  }
});

test('past 30 an hour from one network, the plain page', async () => {
  const made = await world();
  for (let k = 0; k < 30; k++) assert.equal(tags(await (await anon(made, '/p/p_1')).text())['og:title'], TAGS['og:title'], `preview ${k + 1}`);
  const past = await anon(made, '/p/p_1');
  assert.equal(past.status, 200);
  const html = await past.text();
  assert.deepEqual(tags(html), {}, 'the 31st: the plain page');
  assert.match(html, /<input type="hidden" name="next" value="\/p\/p_1">/);
  assert.deepEqual(tags(await (await anon(made, '/p/p_1', { ip: '203.0.113.5' })).text()), TAGS, 'another network has its own 30');
});

test('with no mail set up the page is the owner\'s password form, with the same tags', async () => {
  const made = await world();
  for (const name of Object.keys(ZOHO)) delete (made.env as Record<string, unknown>)[name];
  const html = await (await anon(made, '/p/p_1')).text();
  assert.deepEqual(tags(html), TAGS);
  assert.match(html, /action="\/login\/password\?next=%2Fp%2Fp_1"/);
});

test('HEAD gets the same headers', async () => {
  const made = await world();
  const [get, head] = [await anon(made, '/p/p_1'), await anon(made, '/p/p_1', { method: 'HEAD' })];
  assert.equal(head.status, get.status);
  for (const h of ['content-type', 'cache-control']) assert.equal(head.headers.get(h), get.headers.get(h), h);
  assert.match(head.headers.get('content-security-policy') ?? '', /script-src 'nonce-/);
});

test('signing in from it lands on the home', async (t: TestContext) => {
  const made = await world();
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://accounts.zoho.eu/')) return Response.json({ access_token: 'access-token', expires_in: 3600 });
    if (u.startsWith('https://mail.zoho.eu/')) { sent.push((JSON.parse(String(init?.body)) as { content: string }).content); return Response.json({ status: { code: 200 } }); }
    throw new Error(`a test reaches nothing else: ${u}`);
  });
  const next = /<input type="hidden" name="next" value="([^"]*)">/.exec(await (await anon(made, '/p/p_1')).text())![1]!;
  const form = (fields: Record<string, string>, cookie = '') => ({ method: 'POST', body: new URLSearchParams(fields), headers: { 'sec-fetch-site': 'same-origin', ...(cookie ? { cookie } : {}) } });
  const asked = await browse(made.env, '/login/', form({ email: 'mom@example.com', next }));
  const jar = asked.headers.getSetCookie().map((c) => c.split(';')[0]!).join('; ');
  await waited();
  const code = /Your code: (\d{6})/.exec(sent[0]!)![1]!;
  const done = await browse(made.env, '/login/code', form({ code }, jar));
  assert.equal(done.status, 303);
  assert.equal(done.headers.get('location'), '/p/p_1');
});
