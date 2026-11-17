// Faults the search's map once had, each held by a test that failed first: a
// postcode the watcher cannot search never gets in by another door, a suggestion decided in
// another tab leaves his own changes saveable, and the map's style reaches the page. (The page script's own faults are held by browser runs.)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, OWNERS, session, testDb } from '../lib/testdb.ts';
import { currentScope, saveScope } from '../store.ts';
import { MAP_CSS } from './client.ts';
import { OWNER_HUNT } from '../people.ts';

type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
function form(fields: Array<[string, string]>): FormData {
  const f = new FormData();
  for (const [k, v] of fields) f.append(k, v);
  return f;
}
const send = (env: Env, fields: Array<[string, string]>) => as(env, '/search', { method: 'POST', body: form(fields) });
function propose(raw: any, id: string, scope: object, base: number) {
  raw.prepare(`INSERT INTO proposals (id, at, diff, rationale, kind, text, base_version) VALUES (?, 1000, '+ x', 'Made up', 'scope', ?, ?)`)
    .run(id, JSON.stringify({ types: ['house', 'apartment'], postcodes: [], price_min: null, price_max: 500000, bedrooms_min: 2, ...scope }), base);
}
const fields = (pcs: string[]): Array<[string, string]> => [['type', 'house'], ['type', 'apartment'], ...pcs.map((pc): [string, string] => ['postcode', pc]),
  ['price_min', ''], ['price_max', '500.000'], ['beds', '2']];
const decision = (raw: any, id: string) => raw.prepare('SELECT decision FROM proposals WHERE id = ?').get(id).decision;
const NOT = /1300 can’t be searched yet\./;   // 1300 Wavre: Wallonia, not in lib/town-names.ts

// ---------------------------------------------------------------- a postcode the watcher cannot search, by every door

test('"Use this" on a suggestion that adds a postcode the watcher cannot search is not offered, and its post adds nothing', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_u', { postcodes: ['1300', '2800', '2801'] }, 1);
  const pg = await (await as(env, '/search/s/pr_u')).text();
  assert.doesNotMatch(pg, /value="accepted">Use this</, 'no Use this');
  assert.match(pg, /It adds 1300, which the watcher cannot search yet: edit it first, or keep yours\./);
  for (const path of ['/search/s/pr_u', '/preferences/pr_u']) {
    const res = await as(env, path, { method: 'POST', body: form([['decision', 'accepted']]) });
    assert.equal(res.status, 409, path);
    const v = await currentScope(env, OWNER_HUNT);
    assert.equal(v.version, 1, `${path}: no new version`);
    assert.equal(decision(raw, 'pr_u'), null, `${path}: still waiting`);
  }
});

test('"Use this version again" never brings back a postcode that is neither searchable nor in force', async () => {
  const { env } = testDb();
  const base = { types: ['house'], price_min: null, price_max: null, bedrooms_min: null };
  // An old version holding a postcode outside the table, as one from before the table was kept.
  await env.DB.prepare(`INSERT INTO scopes (version, at, author, json, proposal_id) VALUES (2, 1000, 'him', ?, NULL)`).bind(JSON.stringify({ ...base, postcodes: ['1300', '2800'] })).run();
  await saveScope(env, OWNERS, { ...base, postcodes: ['2800'] }, 2000);   // he took 1300 out
  const before = (await currentScope(env, OWNER_HUNT)).version;
  const pg = await (await as(env, '/search/v/2')).text();
  assert.doesNotMatch(pg, /Use this version again/, 'not offered');
  assert.match(pg, /It holds 1300, which the watcher cannot search yet, so it cannot be used again as it is\./);
  const res = await as(env, '/search/v/2', { method: 'POST', body: form([['base', String(before)]]) });
  assert.equal(res.status, 400);
  assert.match(await res.text(), NOT);
  assert.equal((await currentScope(env, OWNER_HUNT)).version, before);
});

test('saveScope itself refuses a postcode that is neither searchable nor in force, and keeps one in force', async () => {
  const { env } = testDb();
  const s = { types: ['house'], price_min: null, price_max: null, bedrooms_min: null };
  await assert.rejects(saveScope(env, OWNERS, { ...s, postcodes: ['1300', '2800'] }, 1000), NOT);
  await env.DB.prepare(`INSERT INTO scopes (version, at, author, json, proposal_id) VALUES (2, 1000, 'start', ?, NULL)`).bind(JSON.stringify({ ...s, postcodes: ['1300', '2800'] })).run();
  assert.equal(await saveScope(env, OWNERS, { ...s, postcodes: ['1300', '2800', '2801'] }, 2000), 3, 'in force, it stays');
});

// ---------------------------------------------------------------- a suggestion decided in another tab

test('after another tab decided the suggestion, this tab is told in a page and its own changes save once it stops naming it', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_a', { postcodes: ['2800', '2801', '2811'] }, 1);
  let res = await send(env, [...fields(['2800', '2801', '2811']), ['base', '1'], ['proposal', 'pr_a'], ['tap', 'm-aaaaaaaa']]);
  assert.equal(res.headers.get('location'), '/search?saved=2');
  assert.equal(decision(raw, 'pr_a'), 'accepted');
  // The other tab, drawn at version 1, still names it: told that a newer version exists, as a page that no longer carries it.
  res = await send(env, [...fields(['2800', '2801', '2811', '2812']), ['base', '1'], ['proposal', 'pr_a'], ['tap', 'm-bbbbbbbb']]);
  assert.equal(res.status, 409);
  let pg = await res.text();
  assert.doesNotMatch(pg, /name="proposal"/, 'the page answered does not carry the decided suggestion');
  assert.match(pg, /Not saved: the search was changed since this page was opened\. What you set is kept: save again to save it\./);
  // Re-based but still naming it (a page drawn before this fix): a page in words, not a line of text.
  res = await send(env, [...fields(['2800', '2801', '2811', '2812']), ['base', '2'], ['proposal', 'pr_a'], ['tap', 'm-cccccccc']]);
  assert.equal(res.status, 409);
  assert.match(res.headers.get('content-type') ?? '', /text\/html/);
  pg = await res.text();
  assert.match(pg, /Not saved: the suggestion was decided since this page was opened\. Save again to save it as your own\./);
  assert.doesNotMatch(pg, /name="proposal"/);
  // Without it: his own change is saved.
  res = await send(env, [...fields(['2800', '2801', '2811', '2812']), ['base', '2'], ['tap', 'm-dddddddd']]);
  assert.equal(res.headers.get('location'), '/search?saved=3');
  assert.deepEqual((await currentScope(env, OWNER_HUNT)).scope.postcodes, ['2800', '2801', '2811', '2812']);
  assert.equal(decision(raw, 'pr_a'), 'accepted', 'as the other tab decided it');
});

// ---------------------------------------------------------------- the map's style reaches the page

test('the search page carries the map\'s style and script, by nonce', async () => {
  const { env } = testDb();
  const pg = await (await as(env, '/search')).text();
  const style = /<style>([\s\S]*?)<\/style>/.exec(pg)?.[1] ?? '';
  assert.ok(style.includes(MAP_CSS.trim().slice(0, 200)), 'the map\'s style is in the page');
  assert.match(pg, /<script nonce="[0-9a-f]+">[\s\S]*function PCMap\(view, data, o\)/, 'its script, by nonce');
});
