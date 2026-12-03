// Each page names its hunt, and each tap carries it: the page
// draws its hunt on <main>, and its script sends that hunt with every tap, beside the home, so the
// write lands in the hunt the page was drawn for (people.ts hereOf), never in another. A form the
// browser posts itself (a guidance or a search saved, a version used, a suggestion decided, an answer
// while teaching it his taste) carries it too. A page drawn for nobody names no hunt.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Env = Parameters<typeof browse>[0];

async function seeded() {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'opportunity', 80, T0], ['p_2', 'maybe', 60, T0]]);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  return made;
}

const as = async (env: Env, person: string | null, path: string) =>
  browse(env, path, { redirect: 'manual', headers: person ? { cookie: await session(env, person) } : {} });
const named = (hunt: string) => new RegExp(`<main[^>]*\\sdata-hunt="${hunt}"`);
const script = (page: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;

/** The pages a signed-in person draws: Today, the lists, a home, its map, and each page of Settings. */
const PAGES = ['/', '/all', '/p/p_1', '/p/p_1/map', '/all/map', '/settings', '/guidance', '/search', '/taste', '/judges', '/health', '/notifications'];

test('every signed-in page names its hunt', async () => {
  const { env } = await seeded();
  for (const path of PAGES) {
    const res = await as(env, OWNER, path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), named(OWNER_HUNT), path);
  }
});

test('Mom\'s pages name her hunt, not the owner\'s', async () => {
  const { env } = await seeded();
  for (const path of ['/', '/all', '/p/p_1', '/settings']) {
    const html = await (await as(env, MOM, path)).text();
    assert.match(html, named(MOMS), path);
    assert.doesNotMatch(html, new RegExp(OWNER_HUNT), path);
  }
});

test('a page drawn for nobody names no hunt', async () => {
  const { env } = await seeded();
  const out = await as(env, null, '/');
  assert.equal(out.status, 303);
  const html = await (await as(env, null, out.headers.get('location')!)).text();   // the sign-in page
  assert.match(html, /<main/);
  assert.doesNotMatch(html, /<main[^>]*data-hunt/);
});

test('the page script sends the page\'s hunt beside the home, and with every form the browser posts', async () => {
  const { env } = await seeded();
  const js = script(await (await as(env, OWNER, '/')).text());
  assert.doesNotThrow(() => new Function(js));
  // A tap: the hunt of the page, unless its form names one.
  assert.match(js, /body\.set\('home',[^;]*\);const mh=document\.querySelector\('main\[data-hunt\]'\);if\(mh&&!body\.has\('hunt'\)\)body\.set\('hunt',mh\.dataset\.hunt\)/);
  // A post the browser sends itself: stamped as it is sent, before any other script reads the form.
  assert.match(js, /document\.addEventListener\('submit',e=>\{const f=e\.target,m=document\.querySelector\('main\[data-hunt\]'\);if\(!m\|\|!f\|\|!f\.matches\|\|!f\.matches\('form\[method=post\]:not\(\[data-live\]\)'\)\)return;const put=\(n,v\)=>\{if\(!v\|\|f\.querySelector\('input\[name='\+n\+'\]'\)\)return;[^}]*i\.name=n;i\.value=v;f\.append\(i\)\};put\('hunt',m\.dataset\.hunt\);put\('person',m\.dataset\.person\)\},true\)/);
});
