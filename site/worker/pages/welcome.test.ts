// The welcome card: after a first sign-in ever, one card on Today and on a home's page, right after the page's h1:
// whom the homes are found for, from the reader's side, and who answers together. OK puts it away on
// every device. Nobody who had signed in before 0029 sees it; someone added who never had, does.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER } from '../people.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
const LISA = 'u_lisa000000';
const TIM = 'u_tim0000000';
const ANN = 'u_ann0000000';
const LISAS = 'h_lisa000000';
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** Mom & Dad's, for them both, with Lena helping; p_1 is Modelsesteenweg 205. Mom and
 *  Dad were added since 0029 and have not been welcomed. */
async function moms(): Promise<Made> {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'opportunity', 78, T0]]);
  made.raw.exec(`UPDATE properties SET street = 'Modelsesteenweg', number = '205', postcode = '2811', price = 329000 WHERE id = 'p_1'`);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  return made;
}

const page = async (env: Env, path: string, person: string, headers: Record<string, string> = {}, cookie?: string) =>
  (await browse(env, path, { headers: { cookie: cookie ?? await session(env, person), ...headers } })).text();
/** What each welcome card on a page says. */
const cards = (html: string) => [...html.matchAll(/<div class="hello"><p>([\s\S]*?)<\/p>/g)].map((m) => m[1]!);
/** OK, as the page's script sends it (`live`) or as a plain form posts it. */
const ok = (env: Env, cookie: string, fields: Record<string, string>, live = true) => browse(env, '/welcome', { method: 'POST', redirect: 'manual',
  body: new URLSearchParams(fields), headers: { cookie, 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });

const FRAME_6 = '<b>Welcome, Mom.</b> The homes here are found for you and Dad. You, Dad and Lena answer together. Any of you can change an answer, and the others are told.';

test('Mom\'s first page welcomes her, with Dad and Lena', async () => {
  const { env } = await moms();
  const html = await page(env, '/', MOM);
  assert.deepEqual(cards(html), [FRAME_6]);
  assert.ok(html.includes(`<div class="hello"><p>${FRAME_6}</p><form method="post" action="/welcome" data-seen><input type="hidden" name="back" value="/"><button type="submit" class="btn">OK</button><input type="hidden" name="hunt" value="${MOMS}"></form></div>`),
    'its OK posts, and comes back to the page it was on');
});

test('two members, and one', async () => {
  // Lisa and Tim, for them both; Ann was in it, and was taken out.
  const two = testDb();
  for (const [id, name] of [[LISA, 'Lisa'], [TIM, 'Tim'], [ANN, 'Ann']]) seedPerson(two.raw, { id: id!, email: `${name!.toLowerCase()}@example.com`, name: name! });
  seedHunt(two.raw, { id: LISAS, name: 'Lisa', members: [[LISA, true, 1], [TIM, true, 2], [ANN, false, 3]] });
  two.raw.exec(`UPDATE members SET removed_at = 1 WHERE person_id = '${ANN}'`);
  assert.deepEqual(cards(await page(two.env, '/', LISA)),
    ['<b>Welcome, Lisa.</b> The homes here are found for you and Tim. You and Tim answer together. Either of you can change an answer, and the other is told.']);
  // Lisa alone.
  const one = testDb();
  seedPerson(one.raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  seedHunt(one.raw, { id: LISAS, name: 'Lisa', members: [[LISA, true, 1]] });
  assert.deepEqual(cards(await page(one.env, '/', LISA)), ['<b>Welcome, Lisa.</b> The homes here are found for you.']);
});

test('a helper is told whom the homes are found for', async () => {
  const made = testDb();
  seedPerson(made.raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: LISAS, name: 'Lisa', members: [[LISA, true, 1], [DAD, false, 2]] });
  assert.deepEqual(cards(await page(made.env, '/', DAD)),
    ['<b>Welcome, Dad.</b> The homes here are found for Lisa. You and Lisa answer together. Either of you can change an answer, and the other is told.']);
});

test('it is drawn once, right after the h1', async () => {
  const { env } = await moms();
  const today = await page(env, '/', MOM);
  assert.equal(cards(today).length, 1, 'Today');
  assert.match(today, /<header class="head"><h1>Today<\/h1><\/header><div class="hello">/);
  const home = await page(env, '/p/p_1', MOM);
  assert.equal(cards(home).length, 1, 'a home\'s page');
  // After the home's whole title, its name, price and town, so a screen reader says which home before
  // the welcome, right after the home's name.
  assert.match(home, /<h1 lang="nl">Modelsesteenweg 205<\/h1><span class="big">[^]*?<\/span><\/div><p class="sub1"><span class="sub">[^<]*<\/span><\/p>(?:<p class="near">[^]*?<\/p>)?<div class="hello">/, 'after the home\'s name, price, town and km');
  assert.match(home, /<input type="hidden" name="back" value="\/p\/p_1">/, 'OK comes back to the home');
  const beside = await page(env, '/?p=p_1', MOM);
  assert.equal(cards(beside).length, 1, 'Today with a home open beside the list');
  assert.ok(beside.indexOf('<div class="hello">') < beside.indexOf('<section class="detail'), 'in the list, not beside it');
  assert.equal(cards(await page(env, '/?p=p_1', MOM, { 'x-live': '1' })).length, 0, 'a home opened in place brings none');
});

test('OK puts it away on every device', async () => {
  const { env } = await moms();
  const phone = await session(env, MOM);
  assert.equal(cards(await page(env, '/', MOM, {}, phone)).length, 1);
  const res = await ok(env, phone, { back: '/', person: MOM });
  assert.equal(res.status, 204, 'the page\'s script puts the card away itself');
  await new Promise((r) => setTimeout(r, 2));
  const laptop = await session(env, MOM);
  assert.notEqual(laptop, phone);
  for (const [path, cookie] of [['/', laptop], ['/p/p_1', laptop], ['/', phone], ['/p/p_1', phone]] as const) assert.deepEqual(cards(await page(env, path, MOM, {}, cookie)), [], path);
  assert.equal(cards(await page(env, '/', DAD)).length, 1, 'Dad\'s is his own');
  // Without script: OK answers with the page it was on.
  const dad = await session(env, DAD);
  const plain = await ok(env, dad, { back: '/p/p_1' }, false);
  assert.equal(plain.status, 303);
  assert.equal(plain.headers.get('location'), '/p/p_1');
  assert.deepEqual(cards(await page(env, '/p/p_1', DAD, {}, dad)), []);
});

test('with script, OK posts, the card goes, and focus moves to the page\'s h1', async () => {
  const { env } = await moms();
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(await page(env, '/', MOM))![1]!;
  // A form[data-seen]: the welcome's, and a rename's card, each posted to its own address.
  assert.match(js, /f\.matches\('form\[data-seen\]'\)\)return;e\.preventDefault\(\);/, 'OK, and nothing else');
  assert.match(js, /fetch\(f\.getAttribute\('action'\),\{method:'POST',body:new FormData\(f\),headers:\{'x-live':'1'\},credentials:'same-origin',cache:'no-store'\}\)/);
  assert.match(js, /const c=f\.closest\('\.hello'\),s=c&&c\.parentElement\.closest\('section,article,main'\),h=s&&s\.querySelector\('h1'\);if\(c\)c\.remove\(\);if\(h\)\{h\.tabIndex=-1;h\.focus\(\)\}/,
    'the card goes, and the h1 of the part it was in, Today\'s or the home\'s, takes focus');
});

test('OK goes back only to a page of this site', async () => {
  const { env } = await moms();
  const mom = await session(env, MOM);
  for (const [back, to] of [['/?p=p_1', '/?p=p_1'], ['https://elsewhere.test/', '/'], ['//elsewhere.test', '/'], ['/p/p_1/react', '/'], ['', '/']]) {
    assert.equal((await ok(env, mom, { back }, false)).headers.get('location'), to, back);
  }
});

test('OK from a page drawn for someone else puts nobody\'s card away', async () => {
  // Mom's page left open on the iPad they share; Dad has signed in on it since.
  const { env, raw } = await moms();
  const dad = await session(env, DAD);
  assert.equal((await ok(env, dad, { back: '/', person: MOM })).status, 204);
  assert.deepEqual(raw.prepare(`SELECT id, welcomed_at FROM people WHERE id IN (?, ?) ORDER BY id`).all(DAD, MOM).map((r) => [r.id, r.welcomed_at]),
    [[DAD, null], [MOM, null]], 'neither welcomed: Dad has not seen his');
  assert.equal(cards(await page(env, '/', DAD, {}, dad)).length, 1);
});

test('names are escaped', async () => {
  const made = testDb();
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: '<i>Mo&m</i>' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'D"a\'d' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2]] });
  assert.deepEqual(cards(await page(made.env, '/', MOM)),
    ['<b>Welcome, &lt;i&gt;Mo&amp;m&lt;/i&gt;.</b> The homes here are found for you and D&quot;a&#39;d. You and D&quot;a&#39;d answer together. Either of you can change an answer, and the other is told.']);
});
