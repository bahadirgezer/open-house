// The search page with its map: what the server draws for the map's script to bring to life,
// the one script that does it, and a save made from the map, which is the form's own save.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, session, testDb } from '../lib/testdb.ts';
import { PLACES } from '../lib/places.ts';
import { currentScope } from '../store.ts';
import { shapesPath } from './shapes.ts';
import { MAP_STYLE } from './style.ts';
import { OWNER_HUNT } from '../people.ts';

type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const script = (page: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/, '');
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (page: string, name: string) => unesc(new RegExp(`<div class="pcmap live" id="pcmap"[^>]*\\s${name}="([^"]*)"`).exec(page)?.[1] ?? '');

test('the page draws the map\'s frame, which only a script shows, with what the script needs and nothing from outside', async () => {
  const { env } = testDb();
  const res = await as(env, '/search');
  const page = await res.text();
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.match(csp, /default-src 'none'; script-src 'nonce-[0-9a-f]+'/);
  assert.match(csp, /connect-src 'self'/, 'the script fetches the shapes, the homes and the facts from the site itself');
  assert.equal([...page.matchAll(/<script\b/g)].length, 1, 'one script');
  assert.match(page, /<div class="pcmap live" id="pcmap" /, 'without script, no empty map');
  assert.match(MAP_STYLE, /@media \(scripting:none\)\{\.srch \.live[^}]*\{display:none!important\}\}/);
  assert.deepEqual([attr(page, 'data-shapes'), attr(page, 'data-homes'), attr(page, 'data-facts')], [await shapesPath(), '/search/homes', '/search/facts']);
  const shown = strip(page);
  assert.match(shown, /© <a href="https:\/\/www\.openstreetmap\.org\/copyright" rel="noreferrer noopener" target="_blank">OpenStreetMap<\/a>/);
  assert.match(shown, /<div class="mv" tabindex="0" role="group" aria-roledescription="map" aria-label="Map" aria-describedby="pcmap-note">/, 'a map with a name, and keys that are said');
  assert.match(shown, /Arrow keys move the map, plus and minus zoom, and 0 shows it all again\./);
  for (const label of ['Zoom in', 'Zoom out', 'Show it all again']) assert.ok(shown.includes(`aria-label="${label}"`), label);
  assert.match(shown, /Not used yet: the runs still search as they were set up\./, 'and the line that says so stays');
  assert.ok(!/will be collected|will collect/i.test(shown), 'the map never says homes will be collected');
});

test('the one script carries the map, runs, and cannot close its own tag', async () => {
  const { env } = testDb();
  const js = script(await html(env, '/search'));
  assert.doesNotThrow(() => new Function(js), 'it parses');
  assert.match(js, /getElementById\('pcmap'\)/, 'the map\'s code is in it');
  assert.ok(js.includes(JSON.stringify([PLACES[0]![0], PLACES[0]![1]]).slice(0, -1)) && js.includes('"key":"ghent-sint-pieters"'), 'the towns it can search, and the site\'s own stations');
  assert.ok(!/<\/script|<!--/i.test(js), 'nothing in it ends the script early');
  assert.ok(!/https?:\/\//.test(js.replaceAll('http://www.w3.org/2000/svg', '')), 'and it asks nothing of another site (the SVG namespace is a name)');
  const other = script(await html(env, '/settings'));
  assert.ok(!/getElementById\('pcmap'\)/.test(other), 'other pages do not carry it');
});

test('a save from the map is the form\'s own save: the same fields, the same version, and kept once', async () => {
  const { env, raw } = testDb();
  // What the map's script sends: the form as it stands (checked postcodes, type, price, bedrooms,
  // base), with the id of the tap.
  const fields: Array<[string, string]> = [['base', '1'], ['type', 'house'], ['postcode', '2800'], ['postcode', '2811'], ['postcode', '2812'], ['add', ''],
    ['price_min', ''], ['price_max', '450.000'], ['beds', '2']];
  const send = (extra: Array<[string, string]>) => { const f = new FormData(); for (const [k, v] of [...fields, ...extra]) f.append(k, v); return as(env, '/search', { method: 'POST', body: f }); };
  let res = await send([['tap', 'm-00000001']]);
  assert.equal(res.headers.get('location'), '/search?saved=2');
  const byMap = await currentScope(env, OWNER_HUNT);
  // The plain form, without the tap, for the same search: nothing new to save.
  res = await send([]);
  assert.equal(res.headers.get('location'), '/search?saved=2');
  assert.deepEqual(byMap.scope, { types: ['house'], postcodes: ['2800', '2811', '2812'], price_min: null, price_max: 450000, bedrooms_min: 2 });
  // The same tap again (its answer lost on the way back) saves nothing more, even after a change.
  fields[2] = ['type', 'apartment'];
  res = await send([['tap', 'm-00000001']]);
  assert.equal(res.headers.get('location'), '/search?saved=2');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM scopes').get()!.n, 2);
  // And against a version saved since, the site's usual answer.
  fields[0] = ['base', '1'];
  res = await send([['tap', 'm-00000002']]);
  assert.equal(res.status, 409);
  assert.match(await res.text(), /Not saved: the search was changed since this page was opened\./);
});
