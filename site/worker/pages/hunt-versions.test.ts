// Each hunt counts its own versions. The guidance and
// the search of every hunt are numbered together in their tables, so Mom's first guidance is the
// table's 13th; her pages call it version 1, wherever a version is said, while addresses and forms
// keep the table's number, where nothing is read aloud. The owner's versions keep their numbers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedHunt, seedPerson, session, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Env = ReturnType<typeof testDb>['env'];

/** The owner's guidance at version 12 and his search at 3; Mom in Mom & Dad's, which has neither yet. */
function world() {
  const made = testDb();
  const { raw } = made;
  for (let v = 3; v <= 12; v++) raw.prepare(`INSERT INTO preferences (at, author, text, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`).run(1000 + v, `His words ${v}`, OWNER_HUNT, OWNER);
  for (let v = 2; v <= 3; v++) raw.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`)
    .run(1000 + v, JSON.stringify({ types: ['house'], postcodes: ['2800'], price_min: null, price_max: null, bedrooms_min: null }), OWNER_HUNT, OWNER);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  return made;
}

const get = async (env: Env, person: string, path: string) => browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person) } });
const text = async (env: Env, person: string, path: string) => (await get(env, person, path)).text();
const post = async (env: Env, person: string, path: string, fields: Record<string, string> | Array<[string, string]>) =>
  browse(env, path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields), headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });

/** Mom's first guidance, saved: where its answer sends her, the table's number in it. */
async function momsFirst(env: Env): Promise<string> {
  const res = await post(env, MOM, '/guidance', { text: 'Near a park, on a quiet street.', base: '0' });
  assert.equal(res.status, 303);
  return res.headers.get('location')!;
}

test('a hunt\'s first version is its version 1', async () => {
  const { env } = world();
  const back = await momsFirst(env);
  assert.equal(back, '/guidance?saved=13', 'the address keeps the table\'s number');
  const html = await text(env, MOM, back);
  assert.match(html, /Saved as version 1\. The judge reads it/);
  assert.match(html, /<b>Version 1<\/b>, written by you/);
  assert.match(html, /<a href="\/guidance\/v\/13"><span>Version 1<span class="now">In use<\/span>/);
  assert.doesNotMatch(html, /[Vv]ersion 13\b/);
  assert.match(await text(env, MOM, '/settings'), /Your words, version 1, /);
  // A save against what she saw before it says so in her numbers.
  const stale = await post(env, MOM, '/guidance', { text: 'Near a park.', base: '0' });
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /Not saved: version 1 was saved since you wrote this\./);
  // Her search is counted the same way.
  const saved = await post(env, MOM, '/search', [['type', 'house'], ['postcode', '2800'], ['base', '0']]);
  assert.equal(saved.headers.get('location'), '/search?saved=4');
  // Saved: a run has not searched with it yet, so the page says "Saved." and the version in force.
  const search = await text(env, MOM, '/search');
  assert.match(search, /Version 1, set by you, /);
  assert.match(search, /<a href="\/search\/v\/4"><span>Version 1<span class="now">In use<\/span>/);
  assert.match(await text(env, MOM, '/search/v/4'), /<h1 class="title">Version 1<\/h1>/);
});

test('the owner\'s versions keep their numbers', async () => {
  const { env } = world();
  await momsFirst(env);
  await post(env, MOM, '/guidance', { text: 'Near a park, with a garden.', base: '13' });
  const html = await text(env, OWNER, '/guidance');
  assert.match(html, /<b>Version 12<\/b>, written by you/);
  assert.match(html, /<a href="\/guidance\/v\/12"><span>Version 12<span class="now">In use<\/span>/);
  assert.match(html, /<a href="\/guidance\/v\/1"><span>Version 1</);
  assert.match(await text(env, OWNER, '/settings'), /Your words, version 12, /);
  assert.match(await text(env, OWNER, '/search'), /Version 3, set by you, /);
});

test('an address still names the table\'s number', async () => {
  const { env } = world();
  await momsFirst(env);
  await post(env, MOM, '/guidance', { text: 'Near a park, with a garden.', base: '13' });
  const first = await text(env, MOM, '/guidance/v/13');
  assert.match(first, /<title>Guidance, version 1<\/title>/);
  assert.match(first, /<h1 class="title">Version 1<\/h1>/);
  assert.match(first, /<form method="post" action="\/guidance\/v\/13"><input type="hidden" name="base" value="14">/, 'the form keeps the table\'s numbers');
  assert.equal((await get(env, OWNER, '/guidance/v/13')).status, 404, 'another hunt\'s version is none of his');
});

test('the guidance draft\'s key carries the hunt\'s number', async () => {
  const { env } = world();
  await momsFirst(env);
  assert.match(await text(env, MOM, '/guidance'), /data-draft="guidance:v1"/);
  assert.match(await text(env, OWNER, '/guidance'), /data-draft="guidance:v12"/);
});
