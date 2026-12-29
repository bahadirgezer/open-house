// What .github/workflows/linux.yml asks of a site, whichever way it runs. It is for a new site with the two made-up homes of bench/example_collect.py in it.
//
//   node deploy/proof.mjs fill      signs in, and saves a search and wishes by the forms of the pages
//   node deploy/proof.mjs see       signs in, and finds the homes, the search and the wishes, and the pages that they lead to
//   node deploy/proof.mjs judged    the same, and an opportunity among them, as the judges said
//
// SITE_URL, SITE_PASSWORD and INGEST_TOKEN come from the environment, as they stand in site.env.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { SITE_URL: at, SITE_PASSWORD: password, INGEST_TOKEN: token } = process.env;
const WISHES = 'Light, and a place for two bicycles. 380,000 euros is the most we can pay.';
const TOWNS = ['2800', '2801', '2811', '2812', '1000', '1020', '1030', '1040', '1050', '1060', '1210'];

let cookie = '';
const ask = (path, init = {}) => fetch(new URL(path, at), { redirect: 'manual', ...init, headers: { 'sec-fetch-site': 'same-origin', ...(cookie && { cookie }), ...init.headers } });
const post = (path, fields, headers) => ask(path, { method: 'POST', body: new URLSearchParams(fields), headers });
const page = async (path) => { const r = await ask(path); assert.equal(r.status, 200, `${path} answers ${r.status}`); return r.text(); };

async function signIn() {
  const shut = await ask('/all');
  assert.equal(shut.status, 303, 'somebody who is not signed in is sent to the sign-in');
  assert.match(shut.headers.get('location'), /^\/login\//);
  assert.equal((await ask('/api/state?kind=meta')).status, 401, 'the run needs its token');
  const wrong = await post('/login/password', { password: 'not this one' });
  assert.ok(wrong.status !== 303 && !wrong.headers.get('set-cookie'), 'a wrong password lets nobody in');
  const right = await post('/login/password', { password });
  assert.equal(right.status, 303, 'the password lets in');
  const [kept] = right.headers.getSetCookie();
  for (const word of ['Secure', 'HttpOnly']) assert.ok(kept.includes(word), `the cookie is ${word}`);
  cookie = kept.split(';')[0];
}

const base = async (path, name) => new RegExp(`name="${name}" value="(\\d+)"`).exec(await page(path))[1];

async function fill() {
  const [, name, lat, lon] = /^ *\["(\w+)", ([\d.]+), ([\d.]+)\]/m.exec(readFileSync(new URL('../examples/hunt.toml', import.meta.url), 'utf8'));
  const station = [{ id: null, name: 'Station', limit: '4', points: [{ name, lat, lon }] }];
  const search = [...['type', 'price', 'where', 'places'].map((p) => ['part', p]), ['type', 'house'], ['type', 'apartment'], ['price_max', '380000'], ['beds', '2'], ...TOWNS.map((t) => ['postcode', t]),
    ['places', JSON.stringify(station)], ['base', await base('/search', 'base')], ['placed', await base('/search', 'placed')]];
  const said = await post('/search', search, { 'x-live': '1' });
  assert.equal(said.status, 200, `the search was not taken: ${await said.text()}`);
  assert.equal((await post('/guidance', { text: WISHES, base: await base('/guidance', 'base') })).status, 303, 'the wishes were not taken');
}

async function see(judged) {
  const { rows } = await (await ask('/api/state?kind=properties', { headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(rows.length, 2, `the run is told of ${rows.length} homes`);
  assert.equal((await (await ask('/search/homes')).json()).homes.length, 2, 'both fit the search');
  for (const { id, street } of rows) assert.ok((await page(`/p/${id}`)).includes(street), `the page of the home in ${street}`);
  const best = (await page('/all?tier=opportunity')).match(/id="r-p_[0-9a-f]+"/g) ?? [];
  assert.ok(judged ? best.length : !best.length, `the list of opportunities has ${best.length}`);
  assert.ok((await page('/guidance')).includes(WISHES), 'the wishes are there');
  const search = await page('/search');
  assert.match(search, /name="price_max" value="380/);
  for (const town of TOWNS) assert.match(search, new RegExp(`"?${town}"?`));
  const next = ['/', '/all', '/all/map', '/health', '/judges', '/settings', ...rows.map(({ id }) => `/p/${id}`)], seen = new Set();
  while (next.length && seen.size < 80) {
    const path = next.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const r = await ask(path), text = await r.text();
    assert.ok([200, 303].includes(r.status), `${path} answers ${r.status}`);
    if (/html/.test(r.headers.get('content-type') ?? '')) for (const [, to] of text.matchAll(/href="(\/[^"#]*)"/g)) if (!/^\/(?:log|tiles)|[^\x21-\x7e]/.test(to)) next.push(to.replaceAll('&amp;', '&'));
  }
  console.log(`Two homes, ${judged ? `${best.length} of them an opportunity, ` : ''}the search and the wishes are there, and ${seen.size} pages answer.`);
}

await signIn();
await { fill, see: () => see(false), judged: () => see(true) }[process.argv[2]]();
