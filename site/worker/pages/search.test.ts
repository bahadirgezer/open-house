// The search's postcodes (/search/where): a list of checkboxes by the city they are around, which the map mirrors, a table
// that says which the watcher can search (only those can be added), and a cap of 60. Without script the form does all
// of it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, session, testDb } from '../lib/testdb.ts';
import { PLACES, placesFor, searchable } from '../lib/places.ts';
import { currentScope, MAX_POSTCODES, saveScope } from '../store.ts';
import { OWNER_HUNT } from '../people.ts';

type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/, '');
function form(fields: Array<[string, string]>): FormData {
  const f = new FormData();
  for (const [k, v] of fields) f.append(k, v);
  return f;
}
const send = (env: Env, fields: Array<[string, string]>) => as(env, '/search', { method: 'POST', body: form(fields) });
/** A version saved before the table of searchable postcodes was kept, as it is stored: no save today may make one. */
const legacy = (env: Env, version: number, scope: object) =>
  env.DB.prepare(`INSERT INTO scopes (version, at, author, json, proposal_id) VALUES (?, 123, 'him', ?, NULL)`).bind(version, JSON.stringify(scope)).run();
/** The rows of the list as he reads them: postcode, checked, and what the label says. */
const rows = (page: string) => [...strip(page).matchAll(/<li><label class="pc"><input type="checkbox" name="postcode" value="(\d{4})"( checked)?>([\s\S]*?)<\/label><\/li>/g)]
  .map((m) => [m[1], !!m[2], m[3]!.replace(/<[^>]+>/g, '')]);

test('the list is one checkbox per postcode, named with its town, under the city it is around', async () => {
  const { env } = testDb();
  const page = strip(await html(env, '/search/where'));
  assert.deepEqual(rows(page), [['2000', true, 'Antwerp, 2000'], ['2800', true, 'Mechelen, 2800'], ['2801', true, 'Heffen, 2801']]);
  assert.match(page, /<span>Around Mechelen<\/span>[\s\S]*2 postcodes<span class="vh"> around Mechelen<\/span>/);
  assert.match(page, /<span>Around Antwerp<\/span>[\s\S]*1 postcode<span class="vh"> around Antwerp<\/span>/);
  assert.match(page, /<p id="wsum">3 postcodes\.<\/p>/);
  // Unchecked, a postcode is taken out on Save; the form sends only what is checked, and leaves the rest of the search.
  let res = await send(env, [['part', 'where'], ['postcode', '2800'], ['add', 'Hombeek']]);
  assert.equal(res.headers.get('location'), '/search/where?saved=2');
  assert.deepEqual((await currentScope(env, OWNER_HUNT)).scope, { types: ['house', 'apartment'], postcodes: ['2800', '2811'], price_min: null, price_max: 510000, bedrooms_min: null });
  // A save that is not taken shows what he set over what is saved now: added, and taken out.
  res = await send(env, [['part', 'where'], ['postcode', '2811'], ['postcode', '2812'], ['base', '1']]);
  assert.equal(res.status, 409);
  assert.deepEqual(rows(await res.text()), [['2800', false, 'Mechelen, 2800'], ['2811', true, 'Hombeek, 2811'], ['2812', true, 'Muizen, 2812']]);
});

test('each part of the search saves alone, and a page from before the parts saves all it asks', async () => {
  const { env } = testDb();
  await send(env, [['part', 'type'], ['type', 'house'], ['part', 'price'], ['price_min', '175.000'], ['price_max', '€ 410 000'], ['beds', '']]);
  assert.deepEqual((await currentScope(env, OWNER_HUNT)).scope, { types: ['house'], postcodes: ['2000', '2800', '2801'], price_min: 175000, price_max: 410000, bedrooms_min: null });
  // What is stored is read back wherever the search is written: its form, Settings' line, its version's page.
  assert.match(strip(await html(env, '/search')), /<input[^>]+name="price_min"[^>]+value="175\.000"/);
  assert.match(strip(await html(env, '/settings')), /The search<small>Antwerp, Mechelen and Heffen, houses only, € 175\.000 to € 410\.000<\/small>/);
  const res = await send(env, [['type', 'apartment'], ['postcode', '2811'], ['price_max', '410000'], ['beds', '2'], ['add', '']]);
  assert.equal(res.headers.get('location'), '/search?saved=3');
  assert.deepEqual((await currentScope(env, OWNER_HUNT)).scope, { types: ['apartment'], postcodes: ['2811'], price_min: null, price_max: 410000, bedrooms_min: 2 });
  assert.match(strip(await html(env, '/settings')), /The search<small>Hombeek, apartments only, up to € 410\.000, 2\+ bedrooms<\/small>/);
  assert.match(strip(await html(env, '/search/v/2')), /<li>€ 175\.000 to € 410\.000<\/li><li>Any number of bedrooms<\/li>/);
  assert.match(strip(await html(env, '/search/v/3')), /<li>Up to € 410\.000<\/li><li>2\+ bedrooms<\/li>/);
  assert.equal((await send(env, [['part', 'everything'], ['type', 'house']])).status, 400);
});

test('one table says which postcodes the watcher can search, and only those can be added', async () => {
  const { env, raw } = testDb();
  assert.equal(PLACES.length, 541, 'every postcode of Flanders and Brussels');
  for (const pc of ['1000', '1620', '2000', '2800', '3000', '3500', '8000', '8500', '9000']) assert.ok(searchable(pc), pc);
  for (const [pc] of PLACES) assert.ok(searchable(pc), pc);
  for (const pc of ['1300', '4000', '9999', 'toString', '']) assert.ok(!searchable(pc), pc);
  // A postcode outside it is refused, typed or sent, and nothing is saved.
  for (const fields of [[['add', '1300']], [['add', '1300 Wavre']], [['postcode', '1300']]] as Array<Array<[string, string]>>) {
    const res = await send(env, [['type', 'house'], ['postcode', '2800'], ...fields]);
    assert.equal(res.status, 400, JSON.stringify(fields));
    assert.ok((await res.text()).includes('1300 can’t be searched yet.'), JSON.stringify(fields));
  }
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM scopes').get()!.n, 1);
  assert.deepEqual(placesFor('hombeek'), ['2811']);
  assert.deepEqual([placesFor('Bruges'), placesFor('brugge'), placesFor('Damme')], [['8000'], ['8000'], ['8340']], 'by either name');
  // One already in his search (a version from before the table, as stored) stays, and says it is not searched; he may keep it or take it out.
  await legacy(env, 2, { types: ['house'], postcodes: ['1300', '2800'], price_min: null, price_max: null, bedrooms_min: null });
  assert.deepEqual(rows(await html(env, '/search/where')).sort(), [['1300', true, '1300, 1300Not searched yet'], ['2800', true, 'Mechelen, 2800']]);
  let res = await send(env, [['type', 'house'], ['postcode', '1300'], ['postcode', '2800'], ['add', '2801']]);
  assert.equal(res.headers.get('location'), '/search?saved=3');
  res = await send(env, [['type', 'house'], ['postcode', '2800'], ['postcode', '2801']]);
  assert.equal(res.headers.get('location'), '/search?saved=4');
  res = await send(env, [['type', 'house'], ['postcode', '2800'], ['postcode', '1300']]);
  assert.equal(res.status, 400, 'once out, it cannot come back until the table has it');
});

test('the search holds 60 postcodes at most, and says how many to take out', async () => {
  const { env } = testDb();
  assert.equal(MAX_POSTCODES, 60);
  const west = PLACES.map(([pc]) => pc).filter((pc) => pc.startsWith('8'));
  const sixty = west.slice(0, 60), more = west.slice(60, 62);
  assert.equal(new Set([...sixty, ...more]).size, 62);
  await legacy(env, 2, { types: ['house'], postcodes: sixty, price_min: null, price_max: null, bedrooms_min: null });
  let res = await send(env, [['type', 'apartment'], ...sixty.map((pc): [string, string] => ['postcode', pc])]);
  assert.equal(res.headers.get('location'), '/search?saved=3', 'sixty is allowed');
  res = await send(env, [['type', 'apartment'], ...[...sixty, ...more].map((pc): [string, string] => ['postcode', pc])]);
  assert.equal(res.status, 400);
  const page = await res.text();
  assert.ok(page.includes('A search holds 60 postcodes at most: take out 2.'), page.slice(0, 2000));
  assert.equal((await currentScope(env, OWNER_HUNT)).version, 3);
});

// ---------------------------------------------------------------- a suggestion, decided at Save

const log = (raw: any) => raw.prepare('SELECT kind, data FROM actions ORDER BY id').all().map((r: any) => [r.kind, JSON.parse(r.data)]);
function propose(raw: any, id: string, scope: object, base: number) {
  raw.prepare(`INSERT INTO proposals (id, at, diff, rationale, kind, text, base_version) VALUES (?, 123, '+ x', 'Three gaps', 'scope', ?, ?)`)
    .run(id, JSON.stringify({ types: ['house', 'apartment'], postcodes: [], price_min: null, price_max: 410000, bedrooms_min: 2, ...scope }), base);
}
/** The fields of a search as the form sends them. */
const fields = (s: { types?: string[]; postcodes: string[]; price_max?: string; beds?: string }): Array<[string, string]> => [
  ...(s.types ?? ['house', 'apartment']).map((x): [string, string] => ['type', x]), ...s.postcodes.map((pc): [string, string] => ['postcode', pc]),
  ['price_min', ''], ['price_max', s.price_max ?? '410.000'], ['beds', s.beds ?? '2']];
const decision = (raw: any, id: string) => raw.prepare('SELECT decision FROM proposals WHERE id = ?').get(id).decision;

test('saved equal to the suggestion in every field, it is accepted; any other change makes it his, from a suggestion', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_a', { postcodes: ['2800', '2801', '2811'] }, 1);
  let res = await send(env, [...fields({ postcodes: ['2800', '2801', '2811'] }), ['proposal', 'pr_a']]);
  assert.equal(res.headers.get('location'), '/search?saved=2');
  let v = await currentScope(env, OWNER_HUNT);
  assert.deepEqual([v.version, v.author, v.proposal_id, decision(raw, 'pr_a')], [2, 'accepted', 'pr_a', 'accepted']);
  assert.match(strip(await html(env, '/search')), /Version 2<span class="now">In use<\/span><\/span><span class="who">Suggestion you accepted, /);
  // The same postcodes with a price of his own: his version, from that suggestion.
  propose(raw, 'pr_b', { postcodes: ['2800', '2811'] }, 2);
  res = await send(env, [...fields({ postcodes: ['2800', '2811'], price_max: '450.000' }), ['proposal', 'pr_b']]);
  v = await currentScope(env, OWNER_HUNT);
  assert.deepEqual([v.version, v.author, v.proposal_id, decision(raw, 'pr_b')], [3, 'him', 'pr_b', 'edited']);
  assert.match(strip(await html(env, '/search')), /Version 3<span class="now">In use<\/span><\/span><span class="who">You, from a suggestion, /);
  assert.match(strip(await html(env, '/search')), /Version 3, set by you from a suggestion, /, 'the line above the versions says it the same way');
  // Written for an older version, it is never accepted whole: taking it would undo what he saved since.
  propose(raw, 'pr_c', { postcodes: ['2800', '2812'] }, 1);
  await send(env, [...fields({ postcodes: ['2800', '2812'] }), ['proposal', 'pr_c']]);
  v = await currentScope(env, OWNER_HUNT);
  assert.deepEqual([v.version, v.author, v.proposal_id, decision(raw, 'pr_c')], [4, 'him', null, 'edited']);
  assert.deepEqual(log(raw), [['decide', { proposal_id: 'pr_a', decision: 'accepted' }], ['scope', { version: 2 }],
    ['decide', { proposal_id: 'pr_b', decision: 'edited' }], ['scope', { version: 3 }], ['decide', { proposal_id: 'pr_c', decision: 'edited' }], ['scope', { version: 4 }]]);
});

test('Edit it first and Save with nothing changed is the suggestion accepted', async () => {
  const { env, raw } = testDb();
  propose(raw, 'pr_a', { postcodes: ['2800', '2811'], bedrooms_min: 3 }, 1);
  propose(raw, 'pr_b', { postcodes: ['2800'], price_min: 175000 }, 1);
  const said = strip(await html(env, '/search/s/pr_a')), other = strip(await html(env, '/search/s/pr_b'));
  assert.match(said, /Up to: € 410\.000, now € 510\.000/);
  assert.match(said, /Bedrooms, at least: 3, now any/);
  assert.ok(!said.includes('From: ') && other.includes('From: € 175.000, now any price'), 'the lowest price of the one that asks one');
  const page = strip(await html(env, '/search?from=pr_a'));
  assert.match(page, /<input type="hidden" name="proposal" value="pr_a">/);
  await send(env, [...fields({ postcodes: ['2800', '2811'], beds: '3' }), ['proposal', 'pr_a']]);
  const v = await currentScope(env, OWNER_HUNT);
  assert.deepEqual([v.version, v.author, v.proposal_id, decision(raw, 'pr_a')], [2, 'accepted', 'pr_a', 'accepted']);
});
